const assert = require('assert');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const M = require('module');
const o = M._load;
M._load = (r, ...a) => (r === 'vscode' ? new Proxy({}, { get: () => ({}) }) : o(r, ...a));
const { look, toCommit, toPush } = require('../src/secrets');
// Put together here, so that this file does not look like it holds keys itself.
const j = (...x) => x.join('');
const letters = 'aB3dE5fG7hJ9kL1mN2pQ4rS6tU8vW0xY'.repeat(4);

for (const [kind, line] of [
  ['GitHub token', `TOKEN = "${j('gh', 'p_', letters.slice(0, 36))}"`],
  ['AWS key', `aws = ${j('AK', 'IA', 'Q4RS6TU8VW0XYAB3')}`],
  ['Google API key', `const k = '${j('AI', 'za', letters.slice(0, 35))}'`],
  ['Anthropic key', `key: ${j('sk-', 'ant-api03-', letters.slice(0, 80))}`],
  ['OpenAI key', `openai.api_key = "${j('sk-', 'proj-', letters.slice(0, 60))}"`],
  ['Private key', j('-----BEGIN RSA ', 'PRIVATE KEY-----')],
  ['Telegram bot token', `BOT = "${j('123456789', ':AA', letters.slice(0, 33))}"`],
  ['Password in an address', j('db = "postgres://david:', 'hunt3rhome', '@db.home.lan/data"')],
  ['Password', 'WIFI_PASSWORD = "blueLake77"'],
  ['Password', 'const char* password = "blueLake77";'],
  ['Password', '#define WIFI_PASS "blueLake77"'],
  ['Password', '  "password": "monkey#2024",'],
  ['Key or token', "app.config['SECRET_KEY'] = 'k9#mQ2vx81'"],
  ['Wi-Fi password', 'wlan.connect("HomeNet", "blueLake77")'],
]) {
  assert.equal((look(line) || [])[0], kind, line);
}
for (const line of [
  'password = os.environ["PASSWORD"]',
  'password = input("Password: ")',
  'PASSWORD = "your-password-here"',
  'api_key = "YOUR_API_KEY_1"',
  'token = "access_token_2"',
  'def check_password(password, hashed="sha256"):',
  'const token = localStorage.getItem("token-v2");',
  '<input type="password" name="password1" placeholder="8 characters">',
  'url = "https://example.com/api?key=value"',
  'postgres://user:password@localhost/db',
  'wlan.connect(secrets.SSID, secrets.PASSWORD)',
  'label: "auth.token.refresh"',
  'x = keyboard.connect("a1", callback)',
]) {
  assert.equal(look(line), undefined, line);
}

(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'copper secrets '));
  const git = (...a) =>
    execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@t', ...a], {
      cwd: root,
      stdio: 'pipe',
    });
  const write = (f, t) => fs.writeFileSync(path.join(root, f), t);
  git('init', '-q', '-b', 'main');
  write('main.py', 'a = 1\nb = 2\nWIFI_PASSWORD = "blueLake77"\n');
  write('.env', 'X=1\n');
  write('.env.example', 'X=\n');
  git('add', '.');
  const staged = await toCommit(root);
  assert.deepEqual(staged.map(f => `${f.file}:${f.line}:${f.kind}`).sort(), [
    '.env:0:File for passwords or keys',
    'main.py:3:Password',
  ]);
  git('commit', '-qm', 'one');
  write('main.py', 'a = 1\nb = 2\n');
  git('rm', '-q', '--cached', '.env');
  git('commit', '-qam', 'two');
  assert.equal((await toCommit(root)).length, 0);
  assert.equal((await toPush(root, 'HEAD')).length, 2, 'an older commit still has it');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  write('ü file.py', 'token = "k9#mQ2vx81"\n');
  git('add', 'ü file.py');
  git('commit', '-qm', 'three');
  const [last, ...none] = await toPush(root, 'HEAD');
  assert.deepEqual(
    [last.file, last.line, none.length],
    ['ü file.py', 1, 0],
    'only what is not pushed yet',
  );
  fs.rmSync(root, { recursive: true, force: true });
  console.log('secrets ok');
})();
