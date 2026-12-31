'use strict';
// Looks for passwords and keys in what is about to be committed or pushed, and asks before it goes on. Plain rules that
// run on this computer. scripts/patch-theia.cjs makes the built-in git support call the two guards at the end.
const vscode = require('vscode');
const cp = require('child_process');
const crypto = require('crypto');
const path = require('path');
const U = require('./util');

/** Keys that have a fixed form, so a match is almost certainly real. */
const KEYS = [
  ['Private key', /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/],
  ['GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})/],
  ['AWS key', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/],
  ['Google API key', /\bAIza[\w-]{35}/],
  ['Google sign-in secret', /\bGOCSPX-[\w-]{24,}/],
  ['Anthropic key', /\bsk-ant-[\w-]{24,}/],
  ['OpenAI key', /\bsk-(?:proj-|svcacct-|admin-)[\w-]{24,}|\bsk-[A-Za-z0-9]{48}\b/],
  ['Stripe key', /\b[sr]k_live_[A-Za-z0-9]{20,}/],
  ['Slack token', /\bxox[abeoprs]-[\w-]{20,}/],
  ['Slack webhook', /hooks\.slack\.com\/services\/T\w+\/B\w+\/\w+/],
  ['Discord bot token', /\b[MNO][\w-]{23,27}\.[\w-]{6}\.[\w-]{27,}/],
  ['Discord webhook', /discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]{40,}/],
  ['Telegram bot token', /\b\d{8,10}:AA[\w-]{33}\b/],
  ['npm token', /\bnpm_[A-Za-z0-9]{36}\b/],
  ['PyPI token', /\bpypi-AgEI[\w-]{40,}/],
  ['Hugging Face token', /\bhf_[A-Za-z0-9]{30,}/],
  ['SendGrid key', /\bSG\.[\w-]{20,}\.[\w-]{40,}/],
  ['Password in an address', /\b[a-z][a-z0-9+]*:\/\/[^\s:/@"']+:([^\s:/@"'{}$<>]{6,})@[\w.-]+/i],
];
const NAME =
  '[\\w.-]*(?:passw(?:or)?d|passphrase|pwd|wifi_?pass|psk|secret|api_?key|access_?key|private_?key|auth_?key|token)\\w*';
/** Names such as password or api_key with a text next to them. */
const NAMED = [
  new RegExp(
    `(${NAME})["']?\\]?\\s*(?::\\s*\\w+\\s*)?(?:=|:|=>)\\s*["'\`]([^"'\`]{8,})["'\`]`,
    'i',
  ),
  new RegExp(`#define\\s+(${NAME})\\s+"([^"]{8,})"`, 'i'),
];
const WIFI = /\.connect\(\s*[^,()]+,\s*["']([^"']{8,})["']\s*[,)]/; // MicroPython: wlan.connect("name", "password")
/** Texts that only stand for a password. */
const FAKE =
  /your|example|change.?me|placeholder|dummy|sample|xxx|\*\*\*|\.\.\.|passw|secret|12345|abcde|^(test|fake|todo|insert|enter)\b|(^|[_-])(key|token)$|^(api|access)[_-]?(key|token)|^[<{$%[]|\$\{|\{\{|^https?:|^\/|\s\w+\s/i;
const FILES =
  /(^|\/)(\.env(\..+)?|.*\.(pem|key|p12|pfx)|id_(rsa|ed25519|ecdsa)|(secrets|wifi_config)\.\w+|credentials\.json)$/i;
const EXAMPLES = /\.(example|sample|template|dist|pub)$/i;
const SKIP =
  /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|uv\.lock|poetry\.lock)$|\.(min\.js|map|svg|csv)$/i;

const CODE = /[()[\]{};=,<>?|&].*[()[\]{};=,<>?|&]/; // a piece of code between two texts
const real = v => !FAKE.test(v) && !CODE.test(v) && /\d|[^\w\s./:-]/.test(v) && new Set(v).size > 4;

/** What one line gives away: [kind, the secret], or undefined. */
function look(line) {
  const text = line.slice(0, 2000);
  for (const [kind, form] of KEYS) {
    const m = form.exec(text);
    if (m && !(m[1] && FAKE.test(m[1]))) {
      return [kind, m[1] || m[0]];
    }
  }
  for (const form of NAMED) {
    const m = form.exec(text);
    if (m && real(m[2])) {
      return [/pass|pwd|psk/i.test(m[1]) ? 'Password' : 'Key or token', m[2]];
    }
  }
  const m = WIFI.exec(text);
  return m && real(m[1]) ? ['Wi-Fi password', m[1]] : undefined;
}

/** Reads a diff line by line and collects what the added lines give away. */
class Reader {
  constructor() {
    this.found = new Map();
    this.file = '';
    this.line = 0;
  }
  add(kind, value) {
    const id = crypto.createHash('sha256').update(value).digest('hex').slice(0, 24);
    if (!this.found.has(id)) {
      this.found.set(id, { id, kind, value, file: this.file, line: this.line });
    }
  }
  read(l) {
    if (l.startsWith('+++ ')) {
      this.file = l.startsWith('+++ b/') ? l.slice(6).replace(/\t$/, '') : '';
      this.line = 0;
      if (FILES.test(this.file) && !EXAMPLES.test(this.file)) {
        this.add('File for passwords or keys', this.file);
      }
    } else if (l.startsWith('@@')) {
      this.line = Number((/\+(\d+)/.exec(l) || [])[1] || 1);
    } else if (l.startsWith('+') && this.file) {
      const hit = SKIP.test(this.file) ? undefined : look(l.slice(1));
      if (hit) {
        this.add(...hit);
      }
      this.line++;
    }
  }
}

/** Runs git and reads its output as it comes, so that a long history does not fill the memory. */
function scan(root, args) {
  return new Promise((resolve, reject) => {
    const r = new Reader();
    const git = cp.spawn('git', ['-c', 'core.quotepath=off', ...args], {
      cwd: root,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const stop = setTimeout(() => {
      U.log('Secrets: the history is very long, so only its newest part was read.');
      git.kill();
    }, 20000);
    let rest = '';
    git.stdout.setEncoding('utf8').on('data', d => {
      const lines = (rest + d).split('\n');
      rest = lines.pop();
      if (rest.length > 1e6) {
        rest = rest.slice(0, 4000); // one endless line
      }
      lines.forEach(l => r.read(l));
    });
    git.on('error', reject);
    git.on('close', () => {
      clearTimeout(stop);
      r.read(rest);
      resolve([...r.found.values()]);
    });
  });
}

const DIFF = [
  '-U0',
  '--no-color',
  '--no-ext-diff',
  '--no-textconv',
  '--src-prefix=a/',
  '--dst-prefix=b/',
];
const toCommit = (root, all) => scan(root, ['diff', ...(all ? ['HEAD'] : ['--cached']), ...DIFF]);
const toPush = (root, ref) =>
  scan(root, ['log', '-p', ...DIFF, '--format=', ref, '--not', '--remotes', '--']);

const mask = v => (v.length > 12 ? `${v.slice(0, 4)}...` : `${v.slice(0, 2)}...`);
const describe = f =>
  f.kind.startsWith('File')
    ? `${f.file}: a file that usually holds passwords or keys`
    : `${f.file}, line ${f.line}: ${f.kind} (${mask(f.value)})`;

const allowed = () => U.ctx.globalState.get('secrets.allowed', []);
const fresh = list => list.filter(f => !allowed().includes(f.id));

async function show(root, f) {
  const uri = vscode.Uri.file(path.join(root, f.file));
  const at = new vscode.Position(Math.max(0, f.line - 1), 0);
  await vscode.window
    .showTextDocument(uri, { selection: new vscode.Range(at, at) })
    .then(undefined, () => {}); // the file may be gone by now
}

/** Asks about secrets. Nothing goes on until the user allows it, and what was allowed once is not asked again. */
async function guard(root, list, push) {
  const found = fresh(list);
  if (!found.length) {
    return;
  }
  const word = push ? 'push' : 'commit';
  const yes = push ? 'Ignore and Push' : 'Ignore and Commit';
  const more = found.length > 6 ? `\nand ${found.length - 6} more` : '';
  const help = push
    ? 'It is in a commit already, so deleting the line now is not enough: undo that commit first. If the key was ever on GitHub, make a new one.'
    : 'Move it to a file that .gitignore leaves out, such as .env or secrets.py.';
  const answer = await vscode.window.showWarningMessage(
    `Possible ${found.length === 1 ? 'secret' : 'secrets'} in this ${word}`,
    { modal: true, detail: `${found.slice(0, 6).map(describe).join('\n')}${more}\n\n${help}` },
    'Show Me',
    yes,
  );
  if (answer === yes) {
    await U.ctx.globalState.update(
      'secrets.allowed',
      [...allowed(), ...found.map(f => f.id)].slice(-500),
    );
    return;
  }
  if (answer === 'Show Me') {
    await show(root, found[0]);
  }
  throw new Error(
    `Cancelled: nothing was ${push ? 'pushed' : 'committed'}, because of a possible secret.`,
  );
}

const on = () => U.cfg().get('secrets.check', true);

/** A problem in the check itself never stops anybody from working. */
const careful = scanning =>
  scanning.catch(e => {
    U.log('Secrets:', e.message);
    return [];
  });

/** Commits made in a terminal do not pass the guards, so new ones are looked at right after. */
async function watch(ctx) {
  const git = vscode.extensions.getExtension('vscode.git');
  const x = git && (await git.activate());
  if (!x || !x.enabled) {
    return;
  }
  const api = x.getAPI(1);
  const warned = new Set();
  const follow = repo => {
    let last = repo.state.HEAD && repo.state.HEAD.commit;
    ctx.subscriptions.push(
      repo.state.onDidChange(async () => {
        const now = repo.state.HEAD && repo.state.HEAD.commit;
        if (!now || now === last || !on()) {
          return;
        }
        last = now;
        const root = repo.rootUri.fsPath;
        const [f] = fresh(await careful(toPush(root, now))).filter(y => !warned.has(y.id));
        if (f) {
          warned.add(f.id);
          const text = `A commit that is not pushed yet has a possible secret. ${describe(f)}`;
          if (await vscode.window.showWarningMessage(text, 'Show Me')) {
            await show(root, f);
          }
        }
      }),
    );
  };
  api.repositories.forEach(follow);
  ctx.subscriptions.push(api.onDidOpenRepository(follow));
}

function activate(ctx) {
  globalThis.copperBeforeCommit = async (root, options) => {
    if (on()) {
      await guard(root, await careful(toCommit(root, options && options.all)), false);
    }
  };
  globalThis.copperBeforePush = async (root, ref) => {
    if (on()) {
      const local = (ref || 'HEAD').split(':')[0] || 'HEAD';
      await guard(root, await careful(toPush(root, local)), true);
    }
  };
  setTimeout(() => watch(ctx).catch(e => U.log('Secrets:', e.message)), 8000);
}

module.exports = { activate, look, Reader, toCommit, toPush };
