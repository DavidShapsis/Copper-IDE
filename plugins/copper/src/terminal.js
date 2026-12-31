'use strict';
// Watches terminals for commands that failed because of a slip, and offers the command that was meant.
const vscode = require('vscode');
const fs = require('fs');
const path = require('path');

const U = require('./util');
const Envs = require('./envs');
const R = require('./run');
const { suggest, lines, WATCH } = require('./fix');
let names = [];
let last;
const seen = new WeakMap();

function env(term) {
  const t = U.terms.get(term);
  const a = Envs.active();
  const remote = !!t && t.kind === 'pi';
  return {
    win: U.isWin && !remote,
    remote,
    names,
    which: c =>
      (a && fs.existsSync(path.join(path.dirname(Envs.pyIn(a)), U.exe(c)))) || !!R.which(c),
    list: d => {
      try {
        return fs.readdirSync(d);
      } catch {
        return [];
      }
    },
    local: m => {
      const f = U.folder();
      return !!f && [`${m}.py`, m].some(x => fs.existsSync(path.join(f, x)));
    },
  };
}

/** Types commands into the terminal they came from, or into a fresh one if that program has ended. */
async function type(term, run, go) {
  const t = U.terms.get(term);
  let to = term;
  if (t ? !t.usable() : /^(Task: |Run )/.test(term.name) || term.exitStatus) {
    to = t
      ? await vscode.commands.executeCommand('copper.pi.terminal', { host: t.host })
      : vscode.window.createTerminal({ cwd: U.folder() });
    await U.sleep(1200);
  }
  to.show();
  if (to === term) {
    to.sendText(t || !U.isWin ? '\x15' : '\x1b', false);
    await U.sleep(60);
  } // clears a half typed line
  for (let i = 0; i < run.length; i++) {
    to.sendText(run[i], go || i < run.length - 1);
    await U.sleep(80);
  }
}

async function apply(go = true) {
  if (!last) {
    return vscode.window.showInformationMessage('There is no command to fix right now.');
  }
  const { term, s } = last;
  last = undefined;
  if (s.run) {
    return type(term, s.run, go);
  }
  if (s.action === 'env') {
    return vscode.commands.executeCommand('copper.env.reveal');
  }
  if (s.action === 'board') {
    return vscode.commands.executeCommand('copper.board.run');
  }
  if (s.action === 'pi') {
    return vscode.commands.executeCommand('copper.pi.run');
  }
  const a = Envs.active();
  if (!a) {
    vscode.window.showInformationMessage(
      `Choose or create an environment first, then add ${s.package} to it.`,
    );
    return vscode.commands.executeCommand('copper.env.reveal');
  }
  await U.progress(`Installing ${s.package}`, () =>
    Envs.uv(['pip', 'install', '--python', Envs.pyIn(a), s.package]),
  );
  Envs.refresh();
  vscode.window.showInformationMessage(`${s.package} is installed. Run the file again.`);
}

const LABEL = {
  env: 'Open environments',
  board: 'Run on board',
  pi: 'Run on a Pi',
  install: 'Install',
};

/** A program that ended with an error: says once what it means. */
const told = new WeakMap();

async function crash(text, term) {
  const all = lines(text).join('\n');
  const at = Math.max(all.lastIndexOf('Traceback (most'), all.lastIndexOf('  File "'));
  const end = all.slice(at);
  const count = all.split(end.slice(0, 400).trim()).length;
  const id = `${count} ${end.slice(0, 400)}`;
  if (at < 0 || told.get(term) === id) {
    return;
  }
  told.set(term, id);
  await require('./boardlibs').tell(all, '');
}

async function check(text, term) {
  if (
    !term ||
    !U.cfg().get('terminal.suggestions', true) ||
    (U.terms.get(term) || {}).kind === 'board'
  ) {
    return;
  }
  const s = suggest(text, env(term));
  if (!s) {
    return crash(text, term);
  }
  if (U.isMac && !env(term).remote && /\bapt\b/.test(s.run?.join(' '))) {
    return; // macOS has no apt
  }
  let m = seen.get(term);
  if (!m) {
    seen.set(term, (m = new Map()));
  }
  const before = m.get(s.id) || 0;
  m.set(s.id, s.count);
  if (s.count <= before) {
    return;
  }
  last = { term, s };
  const a = await vscode.window.showInformationMessage(
    s.run ? `${s.say}  ${s.run.join('  then  ')}` : s.say,
    ...(s.run ? ['Run it', 'Edit first'] : [LABEL[s.action]]),
  );
  if (!a || !last || last.s !== s) {
    return;
  }
  await apply(a !== 'Edit first');
}

function activate(ctx) {
  try {
    names = JSON.parse(fs.readFileSync(U.res('packages.json'), 'utf8'));
  } catch (e) {
    U.log(e);
  }
  let t;
  let recent = vscode.window.activeTerminal;
  const open = x => (x && vscode.window.terminals.includes(x) ? x : undefined);
  ctx.subscriptions.push(
    vscode.window.onDidChangeActiveTerminal(x => {
      if (x) {
        recent = x;
      }
    }),
    vscode.window.onDidOpenTerminal(x => {
      recent = x;
    }),
  );
  if (vscode.window.registerTerminalObserver) {
    ctx.subscriptions.push(
      vscode.window.registerTerminalObserver({
        nrOfLinesToMatch: 90,
        outputMatcherRegex: WATCH,
        matchOccurred: g => {
          clearTimeout(t);
          const term =
            vscode.window.activeTerminal || open(recent) || vscode.window.terminals.at(-1);
          /* focus may be elsewhere */ t = setTimeout(
            () => check(g[0], term).catch(e => U.log('Terminal suggestion:', e)),
            400,
          );
        },
      }),
    );
  }
  U.command('copper.fix', () => apply());
}

module.exports = { activate };
