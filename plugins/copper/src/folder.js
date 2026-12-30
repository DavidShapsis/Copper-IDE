'use strict';
// Looks through the open folder once, in the background, and offers help: packages to install, and what belongs in .gitignore. Plain rules, no AI model.
const vscode = require('vscode');
const fs = require('fs');
const path = require('path');

const U = require('./util');
const N = require('./needs');
const E = require('./envs');
let cache; /** The scan is kept until a file that matters changes. A big folder is cut short unless `full` is asked for. */

async function look(full) {
  const root = U.folder();
  if (!root) {
    throw new Error('Open a folder first.');
  }
  if (cache && cache.root === root && Date.now() - cache.at < 60000 && (!full || !cache.cut)) {
    return cache.job;
  }
  const c = { root, at: Date.now() };
  cache = c;
  c.job = N.scan(root, full).then(
    s => {
      c.cut = s.cut;
      return s;
    },
    e => {
      if (cache === c) {
        cache = undefined;
      }
      throw e;
    },
  );
  return c.job;
}

const fresh = () => {
  if (cache && Date.now() - cache.at > 2000) {
    cache = undefined;
  }
  return look();
}; // for .gitignore, where files may have just been copied in

async function needs(full) {
  const s = await look(full);
  const a = E.active();
  return { env: a, ...(await N.missing(U.folder(), a && E.pyIn(a), E.names(), s)) };
}

/** The lines this folder's .gitignore should have, by group. */
function rules(s) {
  const has = (...x) => x.some(e => s.ext.has(e));
  const saw = (...x) => x.some(e => s.seen.has(e));
  const g = [];
  const add = (t, l) => l.length && g.push([t, l]);
  const py = has('.py', '.ipynb') || saw('requirements.txt', 'pyproject.toml');
  if (py) {
    add('Python', [
      '__pycache__/',
      '*.py[cod]',
      '.venv/',
      'venv/',
      ...s.envs.filter(e => e && !/^\.?venv$/.test(e)).map(e => `/${e.split(path.sep).join('/')}/`),
      '*.egg-info/',
      '.pytest_cache/',
      '.mypy_cache/',
      '.ruff_cache/',
      ...(has('.ipynb') ? ['.ipynb_checkpoints/'] : []),
      ...(s.uses.has('flask') ? ['instance/'] : []),
    ]);
  }
  if (saw('package.json')) {
    add('Node', ['node_modules/', 'npm-debug.log*', ...(s.seen.has('dist/') ? ['dist/'] : [])]);
  }
  if (has('.java')) {
    add('Java', [
      '*.class',
      ...(saw('pom.xml') ? ['target/'] : []),
      ...(saw('build.gradle', 'build.gradle.kts') ? ['.gradle/', 'build/'] : []),
      '.classpath',
      '.project',
      '.settings/',
    ]);
  }
  if (saw('platformio.ini')) {
    add('PlatformIO', ['.pio/']);
  }
  if (has('.c', '.cpp', '.cc')) {
    add('C and C++', [
      '*.o',
      '*.obj',
      '*.exe',
      '*.out',
      ...(saw('cmakelists.txt') ? ['build/', 'CMakeFiles/', 'CMakeCache.txt'] : []),
      '.cache/',
    ]);
  }
  if (has('.ino')) {
    add('Arduino', ['*.elf', '*.hex', 'build/']);
  }
  if (has('.kicad_pro', '.kicad_pcb')) {
    add('KiCad', ['*-backups/', 'fp-info-cache', '*.kicad_prl']);
  }
  if (has('.sch', '.brd', '.f3z')) {
    add('Fusion Electronics and Eagle', ['*.s#?', '*.b#?']);
  }
  add('Passwords and keys', [
    '.env',
    '.env.*',
    '!.env.example',
    ...['.pem', '.key', '.p12'].filter(e => s.ext.has(e)).map(e => '*' + e),
    ...[
      'secrets.py',
      'secrets.h',
      'secrets.json',
      'credentials.json',
      'token.json',
      'wifi_config.py',
    ].filter(f => s.seen.has(f)),
  ]);
  add('Data this folder has', [
    ...['.db', '.sqlite', '.sqlite3', '.log'].filter(e => s.ext.has(e)).map(e => '*' + e),
  ]);
  add(
    'Large files (GitHub refuses files over 100 MB)',
    s.big.map(
      b =>
        '/' +
        b.file
          .split(path.sep)
          .join('/')
          .replace(/[[\]*?!# ]/g, '\\$&'),
    ),
  );
  add('Editor and system', ['.theia/', '.idea/', '.DS_Store', 'Thumbs.db']);
  return g;
}

/** Adds only the lines that are not there yet, and keeps everything the file has. */
function merge(old, g) {
  const have = new Set(old.split(/\r?\n/).map(l => l.trim().replace(/^\/|\/$/g, '')));
  const done = new Set();
  const parts = [];
  for (const [t, l] of g) {
    const x = l.filter(r => {
      const k = r.replace(/^\/|\/$/g, '');
      if (have.has(k) || done.has(k)) {
        return false;
      }
      done.add(k);
      return true;
    });
    if (x.length) {
      parts.push(`# ${t}\n${x.join('\n')}\n`);
    }
  }
  return parts.join('\n');
}

async function gitignore(doc) {
  const root = U.folder();
  const s = await fresh();
  const file = doc && doc.uri ? doc.uri : vscode.Uri.file(path.join(root, '.gitignore'));
  if (!fs.existsSync(file.fsPath)) {
    fs.writeFileSync(file.fsPath, '');
  }
  const d = await vscode.workspace.openTextDocument(file);
  const old = d.getText();
  const add = merge(old, rules(s));
  if (!add) {
    vscode.window.showInformationMessage(
      'This .gitignore already has everything Copper would add.',
    );
    await tracked(root);
    return;
  }
  const w = new vscode.WorkspaceEdit();
  w.insert(
    file,
    d.positionAt(old.length),
    (old.trim() ? (old.endsWith('\n') ? '\n' : '\n\n') : '') + add,
  );
  await vscode.workspace.applyEdit(w);
  await d.save();
  await vscode.window.showTextDocument(d);
  await tracked(root);
}

/** Ignoring a file does nothing if git already keeps track of it. */
async function tracked(root) {
  const r = await U.run('git', ['ls-files', '-ci', '--exclude-standard', '-z'], {
    cwd: root,
    allowFail: true,
  }).catch(() => ({ code: 1 }));
  if (r.code || !r.stdout) {
    return;
  }
  const l = r.stdout.split('\0').filter(Boolean);
  const few = l.slice(0, 4).join(', ') + (l.length > 4 ? ` and ${l.length - 4} more` : '');
  if (
    (await vscode.window.showWarningMessage(
      `Git already keeps track of ${few}. Ignoring does not change that.`,
      'Stop tracking',
    )) !== 'Stop tracking'
  ) {
    return;
  }
  for (let i = 0; i < l.length; i += 200) {
    await U.run('git', ['rm', '--cached', '-q', '--', ...l.slice(i, i + 200)], { cwd: root });
  }
  vscode.window.showInformationMessage(
    'Done. The files stay on this computer and leave git with your next commit. Older commits still have them, so change any password that was in one.',
  );
}

const said = l =>
  l.length < 5 ? l.join(', ') : `${l.slice(0, 4).join(', ')} and ${l.length - 4} more`;

async function offer(ctx) {
  const root = U.folder();
  if (!root || !vscode.workspace.isTrusted || !U.cfg().get('folder.suggestions', true)) {
    return;
  }
  const r = await needs();
  if (root !== U.folder()) {
    return;
  }
  const l = r.need.filter(x => !x.optional).map(x => x.name);
  U.log(`Folder check: ${r.count} files, ${r.ms} ms`);
  if (!l.length) {
    if (r.cut && r.count) {
      vscode.window.setStatusBarMessage(
        'Big folder: Copper only checked the first part of it',
        6000,
      );
    }
    return;
  }
  const key = 'needs:' + root;
  const now = l.join();
  if (ctx.globalState.get(key) === now) {
    return;
  }
  const a = await vscode.window.showInformationMessage(
    `This folder uses ${l.length === 1 ? 'a package that is' : `${l.length} packages that are`} not installed: ${said(l)}.${r.cut ? ' It is a big folder, so only the first part was checked.' : ''}`,
    r.env ? 'Install' : 'Set up Python',
    ...(r.env ? ['Review'] : []),
    'Not for this folder',
  );
  if (a === 'Install') {
    await E.install(r.need.filter(x => !x.optional).map(x => x.spec));
  } else if (a === 'Review' || a === 'Set up Python') {
    E.review(r);
  } else if (a) {
    await ctx.globalState.update(key, now);
  }
}

function activate(ctx) {
  let timer;
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(() => offer(ctx).catch(e => U.log('Folder check:', e)), 5000);
  };

  const stale = u => {
    if (
      cache &&
      /(\.pyw?|\.ipynb|requirements.*\.txt|pyproject\.toml|package\.json|platformio\.ini)$/i.test(
        u.path,
      )
    ) {
      cache = undefined;
    }
  };

  const asked = new Set();
  const empty = async e => {
    const d = e && e.document;
    if (
      !d ||
      d.uri.scheme !== 'file' ||
      path.basename(d.uri.fsPath) !== '.gitignore' ||
      d.getText().trim() ||
      asked.has(d.uri.toString()) ||
      !U.folder()
    ) {
      return;
    }
    asked.add(d.uri.toString());
    const g = rules(await fresh())
      .map(x => x[0])
      .filter(x => !/^(Passwords|Editor|Large|Data)/.test(x));
    if (
      (await vscode.window.showInformationMessage(
        `Fill in this .gitignore${g.length ? ` for ${g.join(', ')}` : ''}?`,
        'Fill in',
      )) === 'Fill in'
    ) {
      await gitignore(d);
    }
  };
  ctx.subscriptions.push(
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      cache = undefined;
      later();
    }),
    vscode.workspace.onDidGrantWorkspaceTrust(later),
    vscode.workspace.onDidSaveTextDocument(d => stale(d.uri)),
    vscode.workspace.onDidCreateFiles(e => e.files.forEach(stale)),
    vscode.workspace.onDidDeleteFiles(e => e.files.forEach(stale)),
    vscode.window.onDidChangeActiveTextEditor(e => empty(e).catch(x => U.log(x))),
    { dispose: () => clearTimeout(timer) },
    vscode.languages.registerCompletionItemProvider(
      [{ language: 'ignore' }, { pattern: '**/.gitignore' }],
      {
        provideCompletionItems: async d => {
          if (path.basename(d.uri.fsPath) !== '.gitignore') {
            return;
          }
          const s = await look();
          const have = new Set(d.getText().split(/\r?\n/));
          return rules(s).flatMap(([t, l]) =>
            l
              .filter(x => !have.has(x))
              .map(x => {
                const i = new vscode.CompletionItem(x, vscode.CompletionItemKind.File);
                i.detail = t;
                return i;
              }),
          );
        },
      },
    ),
  );
  U.command('copper.env.needs', async () => {
    if (!U.folder()) {
      throw new Error('Open a folder first.');
    }
    cache = undefined;
    E.review(await U.progress('Reading the imports in this folder', () => needs()));
  });
  U.command('copper.gitignore', u =>
    gitignore(u && u.fsPath && path.basename(u.fsPath) === '.gitignore' ? { uri: u } : undefined),
  );
  later();
}

module.exports = {
  activate,
  look,
  needs,
  rules,
  merge,
  reset: () => {
    cache = undefined;
  },
  offer,
};
