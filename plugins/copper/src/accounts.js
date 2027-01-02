'use strict';
// Claude, GitHub and Copilot in the account menu. The sign-in to Claude belongs to Anthropic's own program, which also keeps it: the
// chat and the terminal version use the same one. Copper starts it and asks whether there is one, but never sees a key.
const vscode = require('vscode');
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const U = require('./util');
const Claude = require('./claude');
const Copilot = require('./copilot');

const changed = new vscode.EventEmitter();
const copilotChanged = new vscode.EventEmitter();
const context = (name, value) => vscode.commands.executeCommand('setContext', name, value);
let session;
let copilot;
let seen; // when the sign-in was last looked up

/** What the menu needs to know. It has no key in it, so other extensions cannot get one here. */
const entry = (kind, label) => ({
  id: `${kind} ${label}`,
  account: { id: label, label },
  scopes: [],
  accessToken: '',
});
const list = x => (x ? [x] : []);
const tell = (emitter, old, now) => {
  if ((old && old.id) !== (now && now.id)) {
    emitter.fire({ added: list(now), removed: list(old), changed: [] });
  }
};

/** What `claude auth status` says: undefined when there is no such program, null when it gave no answer. */
async function status() {
  const exe = Claude.program(true);
  if (!exe) {
    return;
  }
  const r = await U.run(exe, ['auth', 'status', '--json'], {
    cwd: os.homedir(), // a project can have settings of its own
    allowFail: true,
  }).catch(() => ({ stdout: '' }));
  try {
    return JSON.parse(r.stdout);
  } catch {
    return null;
  }
}

/** Looks up who is signed in, and tells the menu. */
async function refresh() {
  seen = stamp();
  // a busy computer can need a second try, and no answer does not mean signed out
  const now = (await status()) ?? (await status());
  if (now === null && session) {
    return true;
  }
  const on = !!now && now.loggedIn === true;
  const old = session;
  if (on) {
    const label =
      now.email ||
      now.orgName ||
      (/claude|oauth/i.test(now.authMethod) ? 'Claude plan' : 'API key');
    session = entry('claude', label);
  } else {
    session = undefined;
  }
  context('copper.claude.signedIn', on);
  tell(changed, old, session);
  return on;
}

/** Changes when the sign-in does. A Mac keeps it in the Keychain, so there it is only the time, in steps. */
function stamp() {
  if (process.platform === 'darwin') {
    return Math.floor(Date.now() / 120000);
  }
  const dir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  const s = fs.statSync(path.join(dir, '.credentials.json'), { throwIfNoEntry: false });
  return s ? s.mtimeMs : 0;
}

/** Runs the sign-in of the claude program. It opens the browser. The box is for when that page shows a code. */
function login(exe, kind) {
  return new Promise((resolve, reject) => {
    const child = cp.spawn(exe, ['auth', 'login', kind], { cwd: os.homedir(), windowsHide: true });
    const box = vscode.window.createInputBox();
    const copy = { iconPath: new vscode.ThemeIcon('link'), tooltip: 'Copy the link of the page' };
    let text = '';
    let done = false;
    const end = (error, ok) => {
      if (!done) {
        done = true;
        box.dispose();
        child.kill();
        error ? reject(error) : resolve(ok);
      }
    };
    const read = d => {
      text += d;
    };
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    child.stdin.on('error', () => {});
    child.on('error', e => end(e));
    child.on('close', code => {
      if (code) {
        U.log('Claude sign-in:', text.replace(/https?:\S+/g, '(link)'));
      }
      end(code ? new Error('The sign-in to Claude did not work. Try again.') : undefined, true);
    });
    box.title = 'Sign In to Claude';
    box.prompt = 'Sign in on the page that opened. If it shows a code, paste it here.';
    box.placeholder = 'Waiting for your sign-in...';
    box.ignoreFocusOut = true;
    box.buttons = [copy];
    box.onDidTriggerButton(async () => {
      const [link] = /https:\/\/\S+/.exec(text) || [];
      if (link) {
        await vscode.env.clipboard.writeText(link);
        vscode.window.showInformationMessage('The link is copied. Open it in your browser.');
      }
    });
    box.onDidAccept(() => {
      const code = box.value.trim();
      if (code) {
        child.stdin.write(`${code}\n`);
        box.value = '';
        box.placeholder = 'Checking the code...';
      }
    });
    box.onDidHide(() => end(undefined, false));
    box.show();
  });
}

async function signIn() {
  if (!Claude.program(true)) {
    await Claude.open(); // offers to install it
    if (!Claude.program(true)) {
      return;
    }
  }
  const known = !!session;
  if (await refresh()) {
    if (!known) {
      await Claude.renew();
    }
    vscode.window.showInformationMessage(`You are signed in to Claude: ${session.account.label}`);
    return session;
  }
  const kind = await vscode.window.showQuickPick(
    [
      {
        label: 'Claude plan',
        description: 'Pro, Max, Ultra, Team or Enterprise',
        flag: '--claudeai',
      },
      { label: 'Anthropic Console', description: 'Pay for API usage', flag: '--console' },
    ],
    { title: 'Sign In to Claude', placeHolder: 'Which account do you use?' },
  );
  if (!kind || !(await login(Claude.program(true), kind.flag))) {
    return;
  }
  if (!(await refresh())) {
    throw new Error('The sign-in to Claude did not work. Try again.');
  }
  await Claude.renew();
  vscode.window.showInformationMessage(`You are signed in to Claude: ${session.account.label}`);
  return session;
}

async function signOut() {
  const exe = Claude.program(true);
  if (exe) {
    await U.run(exe, ['auth', 'logout'], { cwd: os.homedir(), allowFail: true });
  }
  if (await refresh()) {
    throw new Error(
      'Claude still has a key from a setting on this computer, such as ANTHROPIC_API_KEY. Remove it there.',
    );
  }
  await Claude.renew();
}

/** Copilot has a sign-in of its own, apart from the one for pull requests. */
function refreshCopilot() {
  const old = copilot;
  const name = Copilot.user();
  copilot = name && entry('copilot', name);
  context('copper.copilot.signedIn', !!copilot);
  tell(copilotChanged, old, copilot);
}

async function github() {
  const s = await vscode.authentication
    .getSession('github', ['repo', 'workflow'], { silent: true })
    .then(undefined, () => undefined);
  context('copper.github.signedIn', !!s);
}

function activate(ctx) {
  U.command('copper.claude.signin', signIn);
  ctx.subscriptions.push(
    changed,
    copilotChanged,
    Copilot.onAccount(refreshCopilot),
    vscode.authentication.registerAuthenticationProvider('copper-claude', 'Claude', {
      onDidChangeSessions: changed.event,
      getSessions: async () => list(session),
      createSession: async () => {
        const s = await signIn();
        if (!s) {
          throw new Error('You did not sign in to Claude.');
        }
        return s;
      },
      removeSession: signOut,
    }),
    vscode.authentication.registerAuthenticationProvider('copper-copilot', 'GitHub Copilot', {
      onDidChangeSessions: copilotChanged.event,
      getSessions: async () => list(copilot),
      createSession: async () => {
        if (!(await Copilot.signIn())) {
          throw new Error('You did not sign in to Copilot.');
        }
        return copilot;
      },
      removeSession: Copilot.signOut,
    }),
    vscode.authentication.onDidChangeSessions(e => e.provider.id === 'github' && github()),
    // The chat has a sign-in of its own, which goes through the browser. So look again when the user comes back.
    vscode.window.onDidChangeWindowState(e => {
      if (e.focused && seen !== undefined && seen !== stamp()) {
        refresh();
      }
    }),
  );
  refreshCopilot();
  // Not needed before someone opens the menu, so the start of Copper does not wait for it.
  const later = setTimeout(() => {
    refresh();
    github();
    Copilot.learn().catch(e => U.log('Copilot:', e.message));
  }, 4000);
  ctx.subscriptions.push({ dispose: () => clearTimeout(later) });
}

module.exports = { activate, claude: () => session && session.account.label };
