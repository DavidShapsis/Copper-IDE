'use strict';
// The Git window: changes, commit and sync on the left, the branches as a diagram on the right. Actions go through the built-in Git extension, reading goes straight to git.
const vscode = require('vscode');
const fs = require('fs');
const path = require('path');

const U = require('./util');
const M = require('./message');
let ctx;
let hint = {};
const QUIET = {
  GIT_TERMINAL_PROMPT: '0',
  GCM_INTERACTIVE: 'never',
  GIT_SSH_COMMAND: 'ssh -o BatchMode=yes',
  GIT_OPTIONAL_LOCKS: '0',
};
let panel;
let send = () => {};
let repo;
let watch;
let all = true;
let count = 150;
let busy = '';
let tick;
let sig;
let last;
const fetched = new Map();
const git = (args, o = {}) =>
  U.run('git', ['-c', 'core.quotepath=off', ...args], {
    cwd: repo.rootUri.fsPath,
    env: QUIET,
    ...o,
  });

async function api() {
  const e = vscode.extensions.getExtension('vscode.git');
  if (!e) {
    return;
  }
  const x = await e.activate();
  return x && x.enabled ? x.getAPI(1) : undefined;
}

/** Reads git log into commits. Fields are split by control characters, so any message is safe. */
function parse(text) {
  return text
    .split('\x1e')
    .map(r => r.replace(/^\n/, ''))
    .filter(Boolean)
    .map(r => {
      const [id, parents, name, at, refs, title] = r.split('\x1f');
      return {
        id,
        parents: parents ? parents.split(' ') : [],
        name,
        at: +at,
        title,
        head: /(^|, )HEAD( ->|,|$)/.test(refs),
        refs: (refs || '')
          .split(', ')
          .filter(x => x && x !== 'HEAD' && !/refs\/remotes\/[^/]+\/HEAD$/.test(x))
          .map(x => {
            const t = x.replace(/^HEAD -> /, '');
            return /^tag: /.test(t)
              ? { t: 'tag', n: t.replace(/^tag: refs\/tags\//, '') }
              : /^refs\/remotes\//.test(t)
                ? { t: 'remote', n: t.slice(13) }
                : { t: 'branch', n: t.replace(/^refs\/heads\//, ''), on: /^HEAD ->/.test(x) };
          }),
      };
    });
}

/** Gives every commit a column and lists the lines to draw in its row: [from column, to column, part, color]. part 0 is the upper half, 1 the lower half, 2 straight through. */
function lanes(list) {
  let open = [];
  let next = 0;
  return list.map(c => {
    // open: what each column is waiting for
    let at = open.findIndex(l => l && l.id === c.id);
    let color;
    const fresh = at < 0;
    if (fresh) {
      at = open.findIndex(l => !l);
      if (at < 0) {
        at = open.length;
      }
      color = next++;
    } else {
      color = open[at].c;
    }
    const lines = [];
    open.forEach((l, i) => {
      if (!l) {
        return;
      }
      if (l.id === c.id) {
        lines.push([i, at, 0, l.c]);
        open[i] = undefined;
      }
    });
    const pass = open.map((l, i) => l && [i, i, 2, l.c]).filter(Boolean);
    c.parents.forEach((p, k) => {
      let to = open.findIndex(l => l && l.id === p);
      let col;
      if (k === 0 && to > at) {
        to = -1;
      }
      /* the older line stays straight and the other one joins it */ if (to >= 0) {
        col = k ? open[to].c : color;
      } else {
        to = k === 0 && !open[at] ? at : open.findIndex((l, i) => !l && i !== at);
        if (to < 0) {
          to = Math.max(open.length, at + 1);
        }
        col = k === 0 ? color : next++;
        open[to] = { id: p, c: col };
      }
      lines.push([at, to, 1, col]);
    });
    while (open.length && !open.at(-1)) {
      open.pop();
    }
    return {
      ...c,
      x: at,
      color,
      lines: [...pass, ...lines],
      width: Math.max(at + 1, open.length, ...lines.map(l => Math.max(l[0], l[1]) + 1)),
    };
  });
}

const LETTER = ['M', 'A', 'D', 'R', 'C', 'M', 'D', 'U', 'I', 'A', 'R', 'T'];
const WORD = {
  M: 'Changed',
  A: 'New',
  D: 'Deleted',
  R: 'Renamed',
  C: 'Copied',
  U: 'New, not in git yet',
  T: 'Type changed',
  '!': 'Needs merging',
};

const row = (x, merge) => {
  const f = x.uri.fsPath;
  const rel = path.relative(repo.rootUri.fsPath, f);
  const l = merge ? '!' : LETTER[x.status] || 'M';
  return {
    path: f,
    rel,
    name: path.basename(rel),
    dir: path.dirname(rel) === '.' ? '' : path.dirname(rel),
    l,
    word: WORD[l],
  };
};

function changes() {
  const s = repo.state;
  const un = s.untrackedChanges || [];
  return {
    merge: s.mergeChanges.map(x => row(x, true)),
    staged: s.indexChanges.map(x => row(x)),
    work: [...s.workingTreeChanges, ...un].map(x => row(x)),
  };
}

async function state(quiet) {
  if (!panel) {
    return;
  }
  const a = await api();
  if (!a) {
    return send({ t: 'none', why: vscode.workspace.isTrusted ? 'git' : 'trust' });
  }
  if (!U.folder() && !a.repositories.length) {
    return send({ t: 'none', why: 'folder' });
  }
  if (!repo || !a.repositories.includes(repo)) {
    const e = U.editor();
    const f = U.folder();
    repo =
      (e && a.getRepository(e.document.uri)) ||
      (f && a.repositories.find(r => r.rootUri.fsPath === f)) ||
      a.repositories[0];
    if (watch) {
      watch.dispose();
    }
    watch = undefined;
    if (repo) {
      watch = repo.state.onDidChange(() => {
        clearTimeout(tick);
        tick = setTimeout(() => state().catch(e => U.log('Git window:', e)), 200);
      });
    }
  }
  if (!repo) {
    return send({ t: 'none', why: 'repo' });
  }
  const h = repo.state.HEAD || {};
  const remotes = repo.state.remotes;

  const br = await git(
    ['for-each-ref', '--format=%(refname)%1f%(objectname)', 'refs/heads', 'refs/remotes'],
    { allowFail: true },
  );

  const names = br.stdout
    .split('\n')
    .filter(Boolean)
    .map(l => l.split('\x1f')[0]);
  const local = names.filter(n => n.startsWith('refs/heads/')).map(n => n.slice(11));
  const remote = names
    .filter(n => n.startsWith('refs/remotes/') && !n.endsWith('/HEAD'))
    .map(n => n.slice(13))
    .filter(n => !local.includes(n.replace(/^[^/]+\//, '')));

  const merging = !(await git(['rev-parse', '-q', '--verify', 'MERGE_HEAD'], { allowFail: true }))
    .code;

  const s = {
    repos: a.repositories.map(r => ({
      name: path.basename(r.rootUri.fsPath),
      path: r.rootUri.fsPath,
    })),
    root: repo.rootUri.fsPath,
    branch: h.name || '',
    detached: !h.name && h.commit ? h.commit.slice(0, 7) : '',
    upstream: h.upstream ? `${h.upstream.remote}/${h.upstream.name}` : '',
    ahead: h.ahead || 0,
    behind: h.behind || 0,
    remotes: remotes.map(r => r.name),
    local,
    remote,
    message: repo.inputBox.value,
    busy,
    merging,
    ...changes(),
  };
  if (!(quiet && JSON.stringify(s) === last)) {
    last = JSON.stringify(s);
    send({ t: 'state', s });
  }
  const now = [repo.rootUri.fsPath, h.commit, h.name, br.stdout, all, count].join('|');
  if (now !== sig) {
    sig = now;
    await graph();
  }
  advise().catch(e => U.log('Commit message:', e));
}

async function graph() {
  const r = await git(
    [
      'log',
      ...(all ? ['--branches', '--remotes', '--tags'] : []),
      'HEAD',
      '--topo-order',
      '-n',
      String(count + 1),
      '--decorate=full',
      '--format=%H%x1f%P%x1f%an%x1f%at%x1f%D%x1f%s%x1e',
    ],
    { allowFail: true },
  );
  const l = r.code ? [] : parse(r.stdout);
  send({ t: 'graph', l: lanes(l.slice(0, count)), more: l.length > count, all });
}

/** Asks the remote for news without ever showing a password prompt, so the sync numbers are right. */
async function peek() {
  if (!repo || !repo.state.remotes.length) {
    return;
  }
  const k = repo.rootUri.fsPath;
  if (Date.now() - (fetched.get(k) || 0) < 180000) {
    return;
  }
  fetched.set(k, Date.now());
  await git(['fetch', '--quiet'], { allowFail: true });
  await repo.status();
  await state();
}

async function details(id) {
  if (!/^[0-9a-f]{40,64}$/.test(id)) {
    return;
  }
  const f = await git(['show', '--no-patch', '--format=%H%x1f%an%x1f%ae%x1f%at%x1f%P%x1f%B', id]);
  const [h, name, mail, at, p, ...b] = f.stdout.split('\x1f');
  const r = await git([
    'diff-tree',
    '-r',
    '--root',
    '--no-commit-id',
    '-M',
    '--name-status',
    '-z',
    ...(p.includes(' ') ? ['-m', '--first-parent'] : []),
    id,
  ]);

  const z = r.stdout.split('\0').filter(Boolean);
  const files = [];
  for (let i = 0; i < z.length;) {
    const l = z[i++][0];
    const old = /[RC]/.test(l) ? z[i++] : undefined;
    const n = z[i++];
    if (n) {
      files.push({
        l,
        rel: n,
        old,
        name: path.posix.basename(n),
        dir: path.posix.dirname(n) === '.' ? '' : path.posix.dirname(n),
        word: WORD[l] || '',
      });
    }
  }
  send({
    t: 'commit',
    c: {
      id: h,
      name,
      mail,
      at: +at,
      merge: p.includes(' '),
      body: b.join('\x1f').trim(),
      files: files.slice(0, 500),
      cut: files.length > 500,
    },
  });
}

async function diff(m) {
  let r;
  const o = { allowFail: true };
  const base = ['--no-color', '--no-ext-diff', '-M'];
  const f = m.rel;
  if (m.id) {
    if (!/^[0-9a-f]{40,64}$/.test(m.id)) {
      return;
    }
    r = await git(
      [
        'show',
        '--format=',
        ...base,
        ...(m.merge ? ['-m', '--first-parent'] : []),
        m.id,
        '--',
        f,
        ...(m.old ? [m.old] : []),
      ],
      o,
    );
  } else if (m.l === 'U') {
    r = await git(
      ['diff', '--no-index', ...base, '--', process.platform === 'win32' ? 'NUL' : '/dev/null', f],
      o,
    );
  } else {
    r = await git(['diff', ...base, ...(m.staged ? ['--cached'] : []), '--', f], o);
  }
  const t = r.stdout;
  send({ t: 'diff', f: m, text: t.slice(0, 300000), cut: t.length > 300000 });
}

/** The change that the next commit would hold, as one diff. New files are written out as git would show them. */
async function pending() {
  const c = changes();
  const staged = c.staged.length > 0;
  const work = c.work;
  if (c.merge.length) {
    return '';
  }
  const r = await git(
    ['diff', '--no-color', '--no-ext-diff', '-M', ...(staged ? ['--cached'] : [])],
    { allowFail: true },
  );
  let out = r.stdout.slice(0, 3e6);
  if (staged) {
    return out;
  }
  for (const x of work.filter(x => x.l === 'U').slice(0, 60)) {
    const p = x.rel.split(path.sep).join('/');
    const head = `diff --git a/${p} b/${p}\nnew file mode 100644\n`;
    let b;
    try {
      const s = await fs.promises.stat(x.path);
      b = s.size < 200000 && s.isFile() ? await fs.promises.readFile(x.path) : undefined;
    } catch {
      continue;
    }
    out +=
      (out && !out.endsWith('\n') ? '\n' : '') +
      (!b || b.includes(0)
        ? `${head}Binary files /dev/null and b/${p} differ\n`
        : `${head}--- /dev/null\n+++ b/${p}\n@@ -0,0 +1 @@\n${b
            .toString('utf8')
            .replace(/\n$/, '')
            .split('\n')
            .map(l => '+' + l)
            .join('\n')}\n`);
  }
  return out;
}

const recent = async () =>
  (await git(['log', '-n', '20', '--no-merges', '--format=%s'], { allowFail: true })).stdout
    .split('\n')
    .filter(Boolean);

/** Prepares the suggestion in the background whenever the changes differ from last time. */
async function advise(force) {
  if (!repo || !panel) {
    return;
  }
  const c = changes();
  const l = c.staged.length ? c.staged : c.work;
  const stamp = x => {
    try {
      const s = fs.statSync(x.path);
      return s.size + ':' + s.mtimeMs;
    } catch {
      return '';
    }
  };

  const key = [
    repo.rootUri.fsPath,
    c.staged.length > 0,
    c.merge.length,
    ...l.slice(0, 200).map(x => x.l + x.rel + stamp(x)),
  ].join('|');
  if (!force && key === hint.key) {
    return;
  }
  hint = { key };
  const exe = require('./run').which('claude');
  const can = !!exe && !/\.(cmd|bat|ps1)$/i.test(exe);
  const auto = can && U.cfg().get('git.askClaude', false);
  if (!l.length || c.merge.length) {
    return send({ t: 'hint' });
  }
  const diff = await pending();
  if (hint.key !== key) {
    return;
  }
  hint.diff = diff;
  hint.exe = can ? exe : undefined;
  send({ t: 'hint', text: M.suggest(diff, await recent()), can, auto, busy: auto });
  if (auto) {
    await ask(key);
  }
}

async function ask(key = hint.key) {
  if (!hint.exe || !hint.diff) {
    return;
  }
  if (!ctx.globalState.get('git.claudeOk')) {
    if (
      (await vscode.window.showInformationMessage(
        'Send this change to Claude?',
        {
          modal: true,
          detail:
            'Claude Code sends the changed lines (at most 40 KB) to Anthropic to write the message. It counts toward the usage of your Claude plan. Files such as .env and keys are left out.',
        },
        'Send',
      )) !== 'Send'
    ) {
      return send({ t: 'hint', keep: true, busy: false });
    }
    await ctx.globalState.update('git.claudeOk', true);
  }
  send({ t: 'hint', keep: true, busy: true });
  try {
    const text = await M.claude(hint.exe, hint.diff, await recent());
    if (hint.key === key) {
      send({ t: 'hint', keep: true, busy: false, text, by: 'Claude' });
    }
  } catch (e) {
    U.log('Commit message:', e);
    if (hint.key === key) {
      send({ t: 'hint', keep: true, busy: false, err: e.message });
    }
  }
}

const paths = l => l.map(x => (typeof x === 'string' ? x : x.path));

/** The first commit on a computer needs a name. Git says so in an error, so ask here instead. */
async function who() {
  const name = await vscode.window.showInputBox({
    prompt: 'Your name, as it should appear on commits',
    ignoreFocusOut: true,
  });
  if (!name) {
    return false;
  }
  const mail = await vscode.window.showInputBox({
    prompt:
      'Your email, as it should appear on commits. Anyone who can see the project can see it.',
    ignoreFocusOut: true,
    validateInput: v => (/^\S+@\S+$/.test(v) ? undefined : 'Enter an email address'),
  });
  if (!mail) {
    return false;
  }
  await git(['config', '--global', 'user.name', name]);
  await git(['config', '--global', 'user.email', mail]);
  return true;
}

async function commit(text) {
  const s = repo.state;
  if (!text.trim()) {
    throw new Error('Write a message that says what changed.');
  }
  if (s.mergeChanges.length) {
    throw new Error(
      'Some files still need merging. Open them, choose what to keep, then stage them.',
    );
  }
  const work = changes().work;
  if (!s.indexChanges.length && work.length) {
    await repo.add(paths(work));
  }
  const go = () => repo.commit(text.trim());
  try {
    await go();
  } catch (e) {
    if (
      !/user\.(name|email)|tell me who you are|empty ident/i.test(`${e.stderr || ''} ${e.message}`)
    ) {
      throw e;
    }
    if (!(await who())) {
      throw new Error('Git needs your name and email before it can commit.');
    }
    await go();
  }
  if (repo.inputBox.value.trim() === text.trim()) {
    repo.inputBox.value = '';
  }
}

async function sync() {
  const h = repo.state.HEAD;
  if (!h || !h.name) {
    throw new Error('Switch to a branch first.');
  }
  if (!repo.state.remotes.length) {
    panel.dispose();
    return vscode.commands.executeCommand('git.publish');
  }
  if (!h.upstream) {
    return repo.push(
      (repo.state.remotes.find(r => r.name === 'origin') || repo.state.remotes[0]).name,
      h.name,
      true,
    );
  }
  await repo.fetch();
  await repo.status();
  if (repo.state.HEAD.behind) {
    const set = await git(
      ['config', '--get-regexp', '^(pull\\.(rebase|ff)|branch\\..*\\.rebase)$'],
      { allowFail: true },
    );
    if (set.stdout.trim()) {
      await repo.pull();
    } else {
      await git(['merge', '--no-edit', '@{upstream}']);
    }
  }
  /* git refuses to pull when both sides have commits, unless told how. A merge is its usual way */ await repo.status();
  if (repo.state.HEAD.ahead) {
    await repo.push();
  }
  fetched.set(repo.rootUri.fsPath, Date.now());
}

const explain = e => {
  const t = `${e.stderr || ''}\n${e.message || e}`;
  return /would be overwritten|local changes/i.test(t)
    ? 'Commit or discard your changes first. This would overwrite them.'
    : /could not resolve host|unable to access|connection (timed out|refused)/i.test(t)
      ? 'GitHub or the other server cannot be reached.'
      : /authentication failed|permission denied|could not read Username/i.test(t)
        ? 'The server did not accept your sign-in.'
        : /CONFLICT|merge conflict|unmerged/i.test(t)
          ? 'The same lines were changed in both places. The files under Needs merging show where.'
          : /non-fast-forward|fetch first|rejected/i.test(t)
            ? 'The server has newer commits. Press Sync again to get them first.'
            : (e.stderr || e.message || String(e)).trim().split('\n').slice(-4).join('\n');
};

const LABEL = {
  commit: 'Committing',
  sync: 'Syncing',
  both: 'Committing and syncing',
  stage: '',
  unstage: '',
  discard: '',
  checkout: 'Switching branch',
  branch: 'Creating the branch',
  fetch: 'Checking the server',
  init: 'Setting up git',
};

const DO = {
  commit: m => commit(m.text),
  sync,
  both: async m => {
    await commit(m.text);
    await repo.status();
    await sync();
  },
  fetch: () => repo.fetch(),
  stage: m => repo.add(m.paths),
  unstage: m => repo.revert(m.paths),
  discard: async m => {
    const c = changes().work.filter(x => m.paths.includes(x.path));
    const fresh = c.filter(x => x.l === 'U').length;
    if (
      (await vscode.window.showWarningMessage(
        c.length === 1
          ? `Discard the changes in ${c[0].name}?`
          : `Discard the changes in ${c.length} files?`,
        {
          modal: true,
          detail: fresh
            ? `This cannot be undone. ${fresh === 1 ? 'A new file is' : `${fresh} new files are`} deleted.`
            : 'This cannot be undone.',
        },
        'Discard',
      )) === 'Discard'
    ) {
      await repo.clean(paths(c));
    }
  },
  checkout: async m => {
    if (m.remote) {
      const n = m.name.replace(/^[^/]+\//, '');
      await git(['checkout', '--track', '-b', n, m.name]);
    } else {
      await repo.checkout(m.name);
    }
  },
  branch: async m => {
    const ok = await git(['check-ref-format', '--branch', m.name], { allowFail: true });
    if (ok.code || m.name.startsWith('-')) {
      throw new Error('A branch name cannot have spaces or special characters.');
    }
    await repo.createBranch(m.name, true, m.from);
  },
  init: async () => {
    const a = await api();
    await a.init(vscode.Uri.file(U.folder()));
  },
};
const css = U.asset('git.css');
const script = U.asset('git.js');

async function open() {
  if (panel) {
    return panel.reveal();
  }
  sig = last = undefined;
  hint = {};
  count = 150;
  const v = (panel = vscode.window.createWebviewPanel(
    'copper.popup.wide.git',
    'Git',
    vscode.ViewColumn.Active,
    { enableScripts: true, retainContextWhenHidden: true },
  ));
  send = m => {
    if (panel === v) {
      v.webview.postMessage(m);
    }
  };
  // Files changed by other programs. One quick git command looks, and the full refresh runs only when something is different. Nothing runs while this window is closed.
  let seen;
  let looking = false;
  let turn = 0;
  const look = async () => {
    if (looking || busy || !repo || !v.visible) {
      return;
    }
    looking = true;
    try {
      const root = repo.rootUri.fsPath;
      const now =
        root +
        (
          await git(['status', '--porcelain=v2', '--branch', '-z', '-uall'], {
            allowFail: true,
          })
        ).stdout;
      if (busy || !repo) {
        return;
      }
      if (now === seen) {
        await advise();
      } else {
        seen = now;
        await repo.status();
        if (!busy) {
          await state(true);
        }
      }
    } catch (e) {
      U.log('Git window:', e.message);
    } finally {
      looking = false;
    }
  };

  const poll = setInterval(() => {
    if (vscode.window.state.focused || ++turn % 4 === 0) {
      look();
    }
  }, 5000);

  const back = vscode.window.onDidChangeWindowState(e => {
    if (e.focused) {
      look();
    }
  });
  v.onDidDispose(() => {
    clearInterval(poll);
    back.dispose();
    if (panel !== v) {
      return;
    }
    panel = undefined;
    if (watch) {
      watch.dispose();
    }
    watch = undefined;
    repo = undefined;
  });
  const a = await api();
  const subs = a
    ? [a.onDidOpenRepository(() => state()), a.onDidCloseRepository(() => state())]
    : [];
  v.onDidDispose(() => subs.forEach(s => s.dispose()));
  v.webview.onDidReceiveMessage(async m => {
    try {
      if (m.t === 'ready') {
        await state();
        peek().catch(e => U.log('Git window:', e.message));
      } else if (m.t === 'close') {
        v.dispose();
      } else if (m.t === 'text') {
        if (repo) {
          repo.inputBox.value = m.text;
        }
      } else if (m.t === 'ask') {
        await ask();
      } else if (m.t === 'always') {
        await U.cfg().update('git.askClaude', m.on, vscode.ConfigurationTarget.Global);
      } else if (m.t === 'details') {
        await details(m.id);
      } else if (m.t === 'diff') {
        await diff(m);
      } else if (m.t === 'all') {
        all = m.on;
        await state();
      } else if (m.t === 'more') {
        count += 300;
        await state();
      } else if (m.t === 'repo') {
        const r = a.repositories.find(x => x.rootUri.fsPath === m.path);
        if (r) {
          repo = r;
          if (watch) {
            watch.dispose();
          }
          watch = r.state.onDidChange(() => {
            clearTimeout(tick);
            tick = setTimeout(() => state().catch(() => {}), 200);
          });
          await state();
          peek().catch(() => {});
        }
      } else if (m.t === 'copy') {
        await vscode.env.clipboard.writeText(m.id);
        vscode.window.setStatusBarMessage('Commit ID copied', 3000);
      } else if (m.t === 'side') {
        v.dispose();
        await vscode.commands.executeCommand('workbench.view.scm');
      } else if (m.t === 'open') {
        v.dispose();
        await vscode.commands.executeCommand('workbench.action.files.openFolder');
      } else if (m.t === 'clone') {
        v.dispose();
        await vscode.commands.executeCommand('git.clone');
      } else if (m.t === 'trust') {
        v.dispose();
        await vscode.commands.executeCommand('workbench.trust.manage');
      } else if (m.t === 'install') {
        v.dispose();
        await vscode.commands.executeCommand('copper.home');
      } else if (m.t === 'editor') {
        const f = path.join(repo.rootUri.fsPath, m.rel);
        const u = vscode.Uri.file(f);
        const r = repo;
        v.dispose();
        const at = (ref, p = f) => a.toGitUri(vscode.Uri.file(p), ref);
        const old = m.old ? path.join(r.rootUri.fsPath, m.old) : f;
        const name = path.basename(f);
        if (m.id) {
          if (m.l === 'A') {
            return vscode.commands.executeCommand('vscode.open', at(m.id));
          }
          if (m.l === 'D') {
            return vscode.commands.executeCommand('vscode.open', at(m.id + '^'));
          }
          return vscode.commands.executeCommand(
            'vscode.diff',
            at(m.id + '^', old),
            at(m.id),
            `${name} (${m.id.slice(0, 7)})`,
          );
        }
        if (/[UA!]/.test(m.l) && fs.existsSync(f)) {
          return vscode.commands.executeCommand('vscode.open', u);
        }
        if (m.l === 'D') {
          return vscode.commands.executeCommand('vscode.open', at('HEAD'));
        }
        await vscode.commands.executeCommand(
          'vscode.diff',
          at(m.staged ? 'HEAD' : '~'),
          m.staged ? at('') : u,
          `${name} (${m.staged ? 'staged' : 'changes'})`,
        );
      } else if (Object.hasOwn(DO, m.t)) {
        if (busy) {
          return;
        }
        busy = LABEL[m.t];
        if (busy) {
          await state();
        }
        try {
          await DO[m.t](m);
          if (repo) {
            await repo.status();
          }
          send({ t: 'done', what: m.t });
        } finally {
          busy = '';
        }
        await state();
      }
    } catch (e) {
      U.log('Git window:', e);
      busy = '';
      if (repo) {
        await repo.status().catch(() => {});
      }
      if (panel === v) {
        send({ t: 'error', m: explain(e) });
        await state().catch(() => {});
      } else {
        vscode.window.showErrorMessage(explain(e));
      }
    }
  });
  v.webview.html = U.page('<div id="app"></div>', script, css);
}

module.exports = {
  activate: c => {
    ctx = c;
    U.command('copper.git.open', open);
  },
  parse,
  lanes,
  explain,
  get panel() {
    return panel;
  },
};
