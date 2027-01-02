// Starts a built Copper with an empty home folder and tries the main parts like a person would.
// Usage: node scripts/smoke.cjs <program> <folder for pictures>. Needs playwright-core.
const { chromium } = require('playwright-core');
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const [program, pictures] = process.argv.slice(2);
const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'copper home ')));
const project = path.join(home, 'My project');
fs.mkdirSync(project, { recursive: true });
fs.mkdirSync(pictures, { recursive: true });
const file = (name, text) => fs.writeFileSync(path.join(project, name), text);
file('blink.py', 'from machine import Pin\nled = Pin(15, Pin.OUT)\n');
file('main.py', "import sys\nname = 'é'\nopen('py-out.txt', 'w').write(name + sys.platform)\n");
file(
  'hello.cpp',
  '#include <fstream>\nint main() {\n  int answer = 42;\n  std::ofstream("cpp-out.txt") << answer;\n}\n',
);
file(
  'Hello.java',
  'public class Hello {\n  public static void main(String[] a) {\n    int x = "text";\n  }\n}\n',
);
execFileSync('git', ['init', '-q'], { cwd: project });

const wait = ms => new Promise(r => setTimeout(r, ms));
let bad = 0;
const ok = (name, good, extra = '') => {
  bad += good ? 0 : 1;
  console.log(good ? 'PASS' : 'FAIL', name, String(extra).replace(/\s+/g, ' ').slice(0, 300));
};
const until = async (check, seconds) => {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await wait(300)) {
    try {
      const x = await check();
      if (x) return x;
    } catch {
      /* not yet */
    }
  }
};
const read = name => fs.readFileSync(path.join(project, name), 'utf8');

(async () => {
  const log = fs.openSync(path.join(pictures, 'copper.log'), 'w');
  const app = spawn(program, ['--remote-debugging-port=9555', project], {
    env: {
      ...process.env,
      // Windows programs do not start with an empty user folder, so there the real one is used.
      ...(process.platform === 'win32'
        ? {}
        : { HOME: home, SHELL: process.env.SHELL || '/bin/bash' }),
    },
    stdio: ['ignore', log, log],
  });
  const started = Date.now();
  const browser = await until(() => chromium.connectOverCDP('http://127.0.0.1:9555'), 60);
  if (!browser) throw new Error('the app did not start');
  const page = await until(
    () =>
      browser
        .contexts()[0]
        .pages()
        .find(p => /frontend\/index/.test(p.url())),
    60,
  );
  page.setDefaultTimeout(15000);
  await page.evaluate(() => {
    window.moveTo(0, 0);
    window.resizeTo(screen.availWidth, screen.availHeight); // small windows hide some side icons
  });
  const cdp = await page.context().newCDPSession(page);
  if (!process.env.NO_DEBUGGER) await cdp.send('Debugger.enable');
  // When the window stops answering, this shows what it and the other processes are doing, and ends the test.
  const frozen = async step => {
    console.log(`FAIL the window froze at: ${step}`);
    const paused = new Promise(r => cdp.once('Debugger.paused', r));
    cdp.send('Debugger.pause').catch(() => {});
    const stack = await Promise.race([paused, wait(8000)]);
    for (const f of stack?.callFrames?.slice(0, 25) ?? []) {
      let near = '';
      try {
        const lines = fs.readFileSync(new URL(f.url), 'utf8').split('\n');
        const { lineNumber: l, columnNumber: c } = f.location;
        near = lines[l].slice(Math.max(0, c - 60), c + 90);
      } catch {
        /* no source */
      }
      console.log(`== ${f.functionName || '(anonymous)'} ${near}`);
    }
    if (!stack) console.log('== the page runs no code of its own');
    if (process.platform === 'win32') process.exit(1);
    const ps = execFileSync('ps', ['-Ao', 'pid,ppid,%cpu,state,args'], { encoding: 'utf8' })
      .split('\n')
      .filter(l => /copper|lldb|debugserver|hello/i.test(l) && !/smoke|ps -Ao/.test(l));
    for (const l of ps) console.log('== ' + l.slice(0, 230));
    if (process.platform === 'darwin') {
      for (const l of ps.filter(x => /type=renderer|MacOS\/Copper|lldb/.test(x)).slice(0, 4)) {
        const pid = l.trim().split(/\s+/)[0];
        try {
          const text = execFileSync('sample', [pid, '1', '-mayDie'], { encoding: 'utf8' });
          console.log(`== sample of ${pid}`);
          const at = text.indexOf('Call graph:');
          for (const x of text.slice(at).split('\n').slice(1, 32))
            console.log('== ' + x.slice(0, 190));
        } catch (e) {
          console.log('==', e.message.slice(0, 200));
        }
      }
    }
    process.exit(1);
  };
  const press = page.keyboard.press.bind(page.keyboard);
  page.keyboard.press = async key => {
    const timer = setTimeout(() => frozen(`key ${key}`), 25000);
    await press(key);
    clearTimeout(timer);
  };
  const shot = name =>
    page.screenshot({ path: path.join(pictures, `${name}.png`) }).catch(() => {});
  const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
  const command = async text => {
    await page.keyboard.press(`${mod}+Shift+P`);
    await wait(700);
    await page.keyboard.type(text);
    await wait(900);
    await page.keyboard.press('Enter');
    await wait(1500);
  };
  const open = async name => {
    await page.keyboard.press(`${mod}+P`);
    await wait(800);
    await page.keyboard.type(name);
    await wait(1800);
    await page.keyboard.press('Enter');
    await wait(2000);
  };
  const trust = page.locator('.dialogBlock button', { hasText: 'Yes' });
  ok(
    'asks to trust the folder',
    await until(() => trust.count(), 60),
    `${Date.now() - started} ms`,
  );
  await trust.click();
  await wait(4000);
  await shot('1-start');
  const bar = () => page.locator('#theia-statusBar').innerText();
  ok(
    'version in the bottom bar',
    await until(async () => /Copper \d+\.\d+\.\d+/.test(await bar()), 30),
    await bar(),
  );
  ok('settings icon', await page.locator('.codicon-settings-gear:visible').count());
  for (const [id, name] of [
    ['copper-envs', 'Python environments'],
    ['shell-tab-scm-view-container', 'Git window'],
  ]) {
    await page.locator(`.theia-app-left .lm-TabBar-tab[id$="${id}"]`).click();
    ok(name, await until(() => page.locator('.copper-popup').count(), 15));
    await wait(2500);
    await shot(id);
    await page.keyboard.press('Escape');
    await wait(500);
    await page
      .locator('.copper-popup .codicon-close')
      .first()
      .click({ timeout: 1500 })
      .catch(() => {});
    await wait(500);
  }
  await open('main.py');
  ok('opens a file', await page.locator('.lm-TabBar-tab', { hasText: 'main.py' }).count());
  await page.keyboard.press('Control+F5');
  ok(
    'runs Python',
    await until(() => read('py-out.txt').includes(process.platform), 120),
    fs.existsSync(path.join(project, 'py-out.txt')) && read('py-out.txt'),
  );
  await shot('2-python');
  await command('Create New Terminal');
  await wait(3000);
  await page.keyboard.type("echo typed-$((40+2)) > 'term out.txt'\n");
  ok(
    'terminal',
    await until(() => read('term out.txt').replaceAll('\0', '').includes('typed-42'), 15),
  );
  await shot('3-terminal');
  await page.locator('#theia-bottom-content-panel .codicon-chevron-down:visible').first().click();
  ok('minimizes to the strip', await until(() => page.locator('#copper-strip').isVisible(), 5));
  await page.locator('#copper-strip button').last().click();
  await open('hello.cpp');
  await page.keyboard.press('Control+F5');
  ok('compiles and runs C++', await until(() => read('cpp-out.txt') === '42', 90));
  ok('understands C++', await until(async () => /clangd: idle/.test(await bar()), 60), await bar());
  await page
    .locator('.view-line', { hasText: 'answer' })
    .first()
    .click()
    .catch(async () =>
      ok('sees the C++ file', false, await page.locator('#theia-main-content-panel').innerText()),
    );
  await page.keyboard.press('F9');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('F9');
  await page.keyboard.press('F5');
  ok(
    'debugs C++',
    await until(
      () =>
        page
          .locator(
            '.debug-top-stack-frame-line, .theia-debug-top-stack-frame, .codicon-debug-stackframe',
          )
          .count(),
      60,
    ),
    (await page.locator('.theia-notification-message').allInnerTexts()).join(' | '),
  );
  await shot('4-debug');
  if (!(await page.locator('.theia-debug-console-variable').count())) {
    console.log('window:', (await page.locator('#theia-app-shell').innerText()).slice(0, 3000));
  }
  // Each step refreshes the variables. A variable that was listed twice used to freeze the window here.
  const variable = page.locator('.theia-debug-console-variable', { hasText: 'answer' });
  const listed = await until(() => variable.count(), 15);
  await page.keyboard.press('F10');
  await wait(2500);
  ok('lists a variable once', listed === 1 && (await variable.count()) === 1, `${listed} times`);
  // Starting and stopping the debugger again and again used to freeze the Mac version.
  const stopped =
    '.debug-top-stack-frame-line, .theia-debug-top-stack-frame, .codicon-debug-stackframe';
  let rounds = 0;
  for (; rounds < (Number(process.env.ROUNDS) || 3); rounds++) {
    await page.keyboard.press('Shift+F5');
    await wait(1500);
    await page.keyboard.press('F5');
    if (!(await until(() => page.locator(stopped).count(), 40))) break;
    await wait(Math.random() * 700);
  }
  ok('debugs again and again', rounds >= (Number(process.env.ROUNDS) || 3), `${rounds} times`);
  await page.keyboard.press('Shift+F5');
  await wait(1500);
  await open('Hello.java');
  ok(
    'Java finds the error',
    await until(
      async () =>
        !/^\s*0\s+0/.test((await bar()).replace(/Copper \S+/, '').trim()) &&
        /[1-9]/.test((await bar()).replace(/Copper \S+/, '')),
      150,
    ),
    await bar(),
  );
  await command('View: Toggle Problems');
  await shot('5-java');
  await open('blink.py');
  const wiring = page.locator('.action-label[title="Wiring of This File"]:visible');
  ok('has the wiring button', await until(() => wiring.count(), 15));
  await wiring.first().click();
  const wired = async () => {
    for (const f of page.frames()) {
      const say = await f
        .locator('.wires')
        .innerText({ timeout: 300 })
        .catch(() => '');
      if (/GP15/.test(say) && /resistor/.test(say)) return true;
    }
  };
  ok('shows the wiring', await until(wired, 20));
  await shot('5-wiring');
  await command('Home');
  await wait(2500);
  await shot('6-home');
  const problems = fs
    .readFileSync(path.join(pictures, 'copper.log'), 'utf8')
    .split('\n')
    .filter(l => /Uncaught|terminating due|socket closed|exited unexpectedly/i.test(l));
  ok('no crash in the log', !problems.length, problems.join(' | '));
  app.kill();
  console.log(bad ? `${bad} failed` : 'all passed');
  process.exit(bad ? 1 : 0);
})().catch(e => {
  console.log('ERR', e.message);
  process.exit(1);
});
