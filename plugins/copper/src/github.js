'use strict';
// Pull requests, issues and Actions of the open project, in the Source Control panel. Read when the list is opened, so it costs nothing until then.
const vscode = require('vscode');
const cp = require('child_process');
const U = require('./util');
const git = (args, o = {}) =>
  U.run('git', args, {
    cwd: U.folder(),
    env: { GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' },
    ...o,
  });
let token;
let repo;

async function where() {
  if (!U.folder()) {
    return;
  }
  const r = await git(['remote', '-v'], { allowFail: true }).catch(() => ({ stdout: '' }));
  const all = [
    ...r.stdout.matchAll(
      /^(\S+)\s+(?:https?:\/\/(?:[^@/\s]+@)?github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([^/\s]+)\/(\S+?)(?:\.git)?\/?\s+\(fetch\)$/gm,
    ),
  ].map(m => ({ remote: m[1], owner: m[2], name: m[3] }));
  return all.find(x => x.remote === 'origin') || all[0];
}

/** The sign-in that git already uses for github.com, or a GitHub session. Kept in memory only. */
async function key(ask) {
  if (token) {
    return token;
  }
  if (!ask) {
    const t = await new Promise(ok => {
      const c = cp.spawn('git', ['credential', 'fill'], {
        cwd: U.folder(),
        windowsHide: true,
        env: {
          ...process.env,
          GIT_TERMINAL_PROMPT: '0',
          GCM_INTERACTIVE: 'never',
          GIT_ASKPASS: 'echo',
          SSH_ASKPASS: 'echo',
        },
      });
      const kill = setTimeout(() => c.kill(), 4000);
      let o = '';
      c.stdout.on('data', d => {
        o += d;
      });
      c.on('error', () => ok());
      c.on('close', () => {
        clearTimeout(kill);
        ok((/^password=(\S+)$/m.exec(o) || [])[1]);
      });
      c.stdin.on('error', () => {});
      c.stdin.end('protocol=https\nhost=github.com\n\n');
    });
    if (t) {
      return (token = t);
    }
  }
  try {
    const s = await vscode.authentication.getSession(
      'github',
      ['repo', 'workflow'],
      ask ? { createIfNone: true } : { silent: true },
    );
    if (s) {
      return (token = s.accessToken);
    }
  } catch (e) {
    U.log('GitHub sign-in:', e.message);
    if (ask) {
      throw e;
    }
  }
}

async function api(p) {
  const k = await key();
  const go = t =>
    fetch(`https://api.github.com/repos/${repo.owner}/${repo.name}${p}`, {
      headers: {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'Copper',
        ...(t ? { Authorization: `Bearer ${t}` } : {}),
      },
      signal: AbortSignal.timeout(15000),
    });
  let r = await go(k);
  if (r.status === 401 && k) {
    token = undefined;
    r = await go();
  }
  if (r.ok) {
    return r.json();
  }
  const e = new Error(
    r.status === 404 || r.status === 401
      ? 'Private, or not found. Sign in to see it.'
      : r.status === 403 || r.status === 429
        ? 'GitHub allows no more requests for now. Sign in for more.'
        : `GitHub answered ${r.status}.`,
  );
  e.sign = !token;
  throw e;
}

const ago = d => {
  const s = (Date.now() - new Date(d)) / 1000;
  for (const [n, l] of [
    [86400 * 365, 'y'],
    [86400 * 30, 'mo'],
    [86400, 'd'],
    [3600, 'h'],
    [60, 'min'],
  ]) {
    if (s >= n) {
      return `${Math.floor(s / n)} ${l} ago`;
    }
  }
  return 'now';
};

const icon = (n, c) => new vscode.ThemeIcon(n, c && new vscode.ThemeColor(c));
const leaf = (label, o) => Object.assign(new vscode.TreeItem(label), o);
const web = url => ({ command: 'vscode.open', title: 'Open', arguments: [vscode.Uri.parse(url)] });

const GROUPS = {
  prs: [
    'Pull requests',
    'git-pull-request',
    '/pulls?per_page=50&sort=updated&direction=desc',
    l =>
      l.map(p =>
        leaf(`#${p.number} ${p.title}`, {
          description: `${p.user.login}, ${ago(p.updated_at)}${p.draft ? ', draft' : ''}`,
          iconPath: icon('git-pull-request', 'charts.green'),
          contextValue: 'copperPr',
          number: p.number,
          url: p.html_url,
          command: web(p.html_url),
          tooltip: `${p.head.label} into ${p.base.ref}`,
        }),
      ),
  ],
  issues: [
    'Issues',
    'issues',
    '/issues?per_page=50&sort=updated&direction=desc',
    l =>
      l
        .filter(i => !i.pull_request)
        .map(i =>
          leaf(`#${i.number} ${i.title}`, {
            description: `${i.user.login}, ${ago(i.updated_at)}${i.comments ? `, ${i.comments} comments` : ''}`,
            iconPath: icon('issues'),
            contextValue: 'copperIssue',
            url: i.html_url,
            command: web(i.html_url),
            tooltip: i.labels.map(x => x.name).join(', '),
          }),
        ),
  ],
  runs: [
    'Actions',
    'play-circle',
    '/actions/runs?per_page=30',
    r =>
      r.workflow_runs.map(w => {
        const c =
          w.status !== 'completed'
            ? ['sync', 'charts.yellow']
            : w.conclusion === 'success'
              ? ['pass', 'charts.green']
              : ['cancelled', 'skipped', 'neutral'].includes(w.conclusion)
                ? ['circle-slash']
                : ['error', 'errorForeground'];
        return leaf(w.display_title || w.name, {
          description: `${w.name}, ${w.head_branch}, ${ago(w.created_at)}`,
          iconPath: icon(...c),
          contextValue: 'copperRun',
          url: w.html_url,
          command: web(w.html_url),
          tooltip: w.status === 'completed' ? w.conclusion : w.status,
        });
      }),
  ],
};

class Tree {
  change = new vscode.EventEmitter();
  onDidChangeTreeData = this.change.event;
  getTreeItem(x) {
    return x;
  }
  async getChildren(n) {
    if (!n) {
      repo = await where();
      if (!repo) {
        return [
          leaf('This folder is not a GitHub project', { iconPath: icon('info') }),
          leaf('Clone from GitHub', {
            iconPath: icon('repo-clone'),
            command: { command: 'git.clone', title: 'Clone' },
          }),
        ];
      }
      return Object.entries(GROUPS).map(([id, g]) =>
        Object.assign(new vscode.TreeItem(g[0], vscode.TreeItemCollapsibleState.Collapsed), {
          id: `${repo.owner}/${repo.name}/${id}`,
          group: id,
          iconPath: icon(g[1]),
          contextValue: 'copperGroup',
        }),
      );
    }
    const g = GROUPS[n.group];
    if (!g) {
      return [];
    }
    try {
      const l = g[3](await api(g[2]));
      return l.length ? l : [leaf('Nothing here', {})];
    } catch (e) {
      U.log(e);
      const text = e.name === 'TimeoutError' || e.cause ? 'GitHub cannot be reached.' : e.message;
      return [
        leaf(text, {
          iconPath: icon('info'),
          ...(e.sign ? { command: { command: 'copper.github.signin', title: 'Sign in' } } : {}),
        }),
      ];
    }
  }
}

function activate(ctx) {
  const t = new Tree();
  const again = () => t.change.fire();
  const view = vscode.window.createTreeView('copper.github', { treeDataProvider: t });
  let last;
  ctx.subscriptions.push(
    view,
    view.onDidChangeVisibility(async e => {
      if (!e.visible) {
        return;
      }
      const now = JSON.stringify(await where());
      if (now !== last) {
        last = now;
        again();
      }
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(again),
    vscode.authentication.onDidChangeSessions(e => {
      if (e.provider.id === 'github') {
        token = undefined; // signed out, or another account
        again();
      }
    }),
  );
  U.command('copper.github.refresh', again);
  U.command('copper.github.signin', async () => {
    token = undefined;
    const done = await key(true);
    again();
    if (done) {
      await require('./copilot').offer();
    }
  });
  U.command('copper.github.web', async n => {
    const r = await where();
    if (!r) {
      throw new Error('This project is not on GitHub.');
    }
    vscode.env.openExternal(
      vscode.Uri.parse((n && n.url) || `https://github.com/${r.owner}/${r.name}`),
    );
  });
  U.command('copper.github.checkout', async n => {
    const r = await where();
    const b = `pr-${n.number}`;
    if ((await git(['status', '--porcelain', '--untracked-files=no'])).stdout.trim()) {
      throw new Error('Commit or stash your changes first.');
    }
    await U.progress(`Getting pull request #${n.number}`, async () => {
      await git(['fetch', r.remote, `pull/${n.number}/head`]);
      await git(['checkout', '-B', b, 'FETCH_HEAD']);
    });
    vscode.window.setStatusBarMessage(`On branch ${b}`, 5000);
  });
  U.command('copper.github.newpr', async () => {
    const r = await where();
    if (!r) {
      throw new Error('This project is not on GitHub.');
    }
    const b = (await git(['branch', '--show-current'])).stdout.trim();
    if (!b) {
      throw new Error('Switch to a branch first.');
    }
    if (
      (await git(['ls-remote', '--heads', r.remote, b], { allowFail: true })).stdout.trim() === ''
    ) {
      if (
        (await vscode.window.showInformationMessage(
          `${b} is not on GitHub yet.`,
          { modal: true, detail: `This runs: git push -u ${r.remote} ${b}` },
          'Push',
        )) !== 'Push'
      ) {
        return;
      }
      if (await U.runTask('git push', 'git', ['push', '-u', r.remote, b])) {
        throw new Error('The branch was not pushed. The terminal shows the reason.');
      }
    }
    vscode.env.openExternal(
      vscode.Uri.parse(
        `https://github.com/${r.owner}/${r.name}/compare/${encodeURIComponent(b)}?expand=1`,
      ),
    );
  });
}

module.exports = {
  activate,
  where,
  api,
  GROUPS,
  use: r => {
    repo = r;
  },
};
