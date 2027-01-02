// Installs the Claude Code panel in a built Copper, with its real download, and checks that it opens and asks for a
// sign-in. Usage: node scripts/claude-test.cjs <program> <folder for pictures>. Needs playwright-core.
const { chromium } = require('playwright-core');
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const [program, pictures] = process.argv.slice(2);
const win = process.platform === 'win32';
const home = win ? os.homedir() : fs.mkdtempSync(path.join(os.tmpdir(), 'copper-claude-'));
const project = fs.mkdtempSync(path.join(os.tmpdir(), 'project-'));
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (check, seconds) => {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await wait(500)) {
    try {
      const x = await check();
      if (x) return x;
    } catch {
      /* not yet */
    }
  }
};

(async () => {
  fs.mkdirSync(pictures, { recursive: true });
  fs.writeFileSync(path.join(project, 'main.py'), 'print("hello")\n');
  fs.writeFileSync(path.join(project, 'other.py'), 'x = 1\n');
  const log = fs.openSync(path.join(pictures, 'claude.log'), 'w');
  const flags = ['--remote-debugging-port=9556', ...(process.env.FLAGS || '').split(' ')];
  let app;
  let browser;
  let page;
  const launch = async () => {
    app = spawn(program, [...flags.filter(Boolean), project], {
      env: { ...process.env, ...(win ? {} : { HOME: home }) },
      stdio: ['ignore', log, log],
    });
    browser = await until(() => chromium.connectOverCDP('http://127.0.0.1:9556'), 90);
    page = await until(
      () =>
        browser
          .contexts()[0]
          .pages()
          .find(p => /frontend\/index/.test(p.url())),
      60,
    );
  };
  const run = async (key, text) => {
    await page.keyboard.press(`${process.platform === 'darwin' ? 'Meta' : 'Control'}+${key}`);
    await wait(900);
    await page.keyboard.type(text);
    await wait(1500);
    await page.keyboard.press('Enter');
    await wait(1500);
  };
  await launch();
  let bad = 0;
  const ok = (name, good, extra = '') => {
    bad += good ? 0 : 1;
    console.log(good ? 'PASS' : 'FAIL', name, String(extra).replace(/\s+/g, ' ').slice(0, 600));
  };
  const shot = n => page.screenshot({ path: path.join(pictures, `${n}.png`) }).catch(() => {});
  const messages = async () =>
    (await page.locator('.theia-notification-message').allInnerTexts()).join(' | ');
  const trust = page.locator('.dialogBlock button', { hasText: 'Yes' });
  if (await until(() => trust.count(), win ? 30 : 60)) await trust.click();
  await wait(6000);
  await run('P', 'main.py');
  await run('Shift+P', 'Open Claude Code');
  const yes = {
    count: () => page.locator('.dialogBlock button', { hasText: /^Install$/ }).count(),
  };
  ok('asks before it downloads', await until(() => yes.count(), 20), await messages());
  await page.locator('.dialogBlock button', { hasText: /^Install$/ }).click();
  // The sign-in screen is a page inside the app.
  const texts = async () => {
    const all = [];
    for (const f of page.frames().slice(1)) {
      all.push(
        await f
          .locator('body')
          .innerText({ timeout: 1000 })
          .catch(() => ''),
      );
    }
    return all.join(' ');
  };
  const signIn = /subscription|Anthropic Console|sign in|log in/i;
  const shown = await until(async () => signIn.test(await texts()), 240);
  await wait(3000);
  await shot('claude-panel');
  ok('opens and asks for a sign-in', shown, `${await texts()} [${await messages()}]`);
  if (!shown) {
    console.log((await page.locator('#theia-app-shell').innerText()).slice(0, 2000));
    const lines = fs.readFileSync(path.join(pictures, 'claude.log'), 'utf8').split('\n');
    console.log(
      lines
        .filter(l => /claude|error/i.test(l))
        .slice(-40)
        .map(l => l.slice(0, 500))
        .join('\n'),
    );
  }

  // Where things are: the code on the left, the chat on the right.
  const box = s =>
    page
      .locator(s)
      .filter({ visible: true })
      .first()
      .boundingBox({ timeout: 3000 })
      .catch(() => null);
  const code = await box('.monaco-editor');
  const chat = await box('iframe.webview, .theia-webview iframe');
  const at = b => (b ? `${Math.round(b.x)}+${Math.round(b.width)}` : 'not visible');
  ok(
    'sits beside the code',
    code && chat && chat.x >= code.x + code.width - 5,
    `code ${at(code)}, chat ${at(chat)}`,
  );
  const columns = () =>
    page.locator('#theia-main-content-panel .lm-TabBar').evaluateAll(all =>
      all
        .filter(e => e.offsetWidth)
        .sort((a, b) => a.getBoundingClientRect().x - b.getBoundingClientRect().x)
        .map(e =>
          [...e.querySelectorAll('.lm-TabBar-tabLabel')].map(x => x.textContent).join(', '),
        ),
    );
  const buttons = await page
    .locator('#theia-main-content-panel .item > [title], #theia-main-content-panel .item[title]')
    .evaluateAll(all => all.map(e => e.title));
  const logos = buttons.filter(x => /Claude/.test(x));
  const bars = (await columns()).length;
  ok(
    'has one Claude button in each row, the one with the logo',
    logos.length > 0 && logos.length <= bars && !logos.includes('Open Claude Code'),
    buttons.join(', '),
  );
  const icon = await page
    .locator('#theia-main-content-panel [title^="Claude"]')
    .first()
    .evaluate(async e => {
      const [, url] = /url\("(.+?)"\)/.exec(getComputedStyle(e, '::before').backgroundImage) || [];
      const image = new Image();
      image.src = url;
      await image.decode();
      return `${url.slice(-60)} ${image.naturalWidth}x${image.naturalHeight}`;
    })
    .catch(e => e.message);
  ok('the button has the logo', / [1-9]\d*x[1-9]\d*$/.test(icon), icon);
  const side = await page.locator('#theia-right-content-panel').boundingBox();
  ok('adds no column at the right', !side || side.width < 5, side && side.width);
  const low = page.locator('#theia-statusBar .element', { hasText: 'Claude Code' });
  console.log('Claude in the bottom bar:', await low.count());
  await run('Shift+P', 'Open Claude Code');
  ok(
    'opens once',
    (await columns()).join().split('Claude Code').length === 2,
    (await columns()).join(' | '),
  );
  await run('P', 'other.py');
  const now = await columns();
  ok(
    'a file does not cover the chat',
    now.length === 2 && /other.py/.test(now[0]) && now[1] === 'Claude Code',
    now.join(' | '),
  );

  // The program inside writes commit messages too.
  const folder = path.join(home, '.copper', 'ide', 'deployedPlugins');
  const inside = fs.readdirSync(folder).filter(x => /^anthropic\.claude-code@/.test(x));
  const exe = path.join(
    folder,
    inside[0],
    'extension',
    'resources',
    'native-binary',
    win ? 'claude.exe' : 'claude',
  );
  const r = spawnSync(exe, ['--version'], { encoding: 'utf8', timeout: 60000 });
  ok(
    'has a claude program for commit messages',
    r.status === 0 && /Claude Code/.test(r.stdout),
    `${inside} ${r.stdout}${r.stderr}${r.error || ''}`,
  );

  await browser.close().catch(() => {});
  app.kill();
  await wait(8000);
  await launch();
  await wait(win ? 25000 : 15000);
  await run('Shift+P', 'Open Claude Code');
  const again = await until(async () => signIn.test(await texts()), 90);
  ok('is still there after a restart', again && !(await yes.count()), await messages());
  await shot('claude-again');

  // The account menu. The sign-in itself needs an account, so this stops at the page of Anthropic.
  const menu = async () => {
    await page.locator('.codicon-account').first().click();
    await wait(1000);
    return (await page.locator('.lm-Menu-itemLabel').allInnerTexts()).filter(Boolean);
  };
  const dialog = page.locator('.dialogBlock');
  if (await dialog.count()) {
    console.log('a question:', (await dialog.allInnerTexts()).join(' ').replace(/\s+/g, ' '));
    await dialog.locator('button.main').last().click();
    await wait(2000);
  }
  // A Mac draws its menus itself, so there the same command comes from the list.
  const mac = process.platform === 'darwin';
  const items = mac ? [] : await menu();
  ok(
    'offers both sign-ins',
    mac || ['Claude', 'GitHub'].every(x => items.includes(`Sign In to ${x}...`)),
    items.join(' | '),
  );
  if (mac) {
    await run('Shift+P', 'Copper: Sign In to Claude');
  } else {
    await page.locator('.lm-Menu-item', { hasText: 'Sign In to Claude' }).first().click();
  }
  const rows = page.locator('.quick-input-list .monaco-list-row', { hasText: 'Claude plan' });
  ok('asks which account', await until(() => rows.count(), 40), await messages());
  await wait(1500);
  await page.keyboard.press('Enter');
  const waits = page.getByPlaceholder('Waiting for your sign-in...');
  ok('waits for the browser', await until(() => waits.isVisible(), 20), await messages());
  await wait(5000);
  await shot('claude-sign-in');
  await page.locator('.quick-input-widget .codicon-link').first().click();
  await wait(1500);
  ok('has a link to the page', /The link is copied/.test(await messages()), await messages());
  await waits.focus();
  await page.keyboard.press('Escape');
  await wait(1500);
  ok('stops when asked', !(await waits.isVisible()), await messages());

  const todo = page.locator('[id="copper.todo"]').filter({ visible: true });
  await run('P', 'main.py');
  ok('has no list of tasks without a sign-in', !(await todo.count()));
  const lines = page.locator('.monaco-editor .view-lines').filter({ visible: true });
  const select = async () => {
    await lines.first().click();
    await page.keyboard.press('ControlOrMeta+A');
    await wait(1500);
  };
  const ask = page.locator('.copper-ask button');
  await select();
  ok('has no buttons at selected code without a sign-in', !(await ask.count()));

  // A made-up sign-in in the place where the program keeps the real one: the menu and the open chat have to notice it.
  if (!mac) {
    const dir = path.join(home, '.claude');
    const file = path.join(dir, '.credentials.json');
    fs.mkdirSync(dir, { recursive: true });
    const made = {
      accessToken: 'test',
      refreshToken: 'test',
      expiresAt: Date.now() + 9e7,
      scopes: ['user:inference', 'user:profile'],
      subscriptionType: 'pro',
    };
    const sign = async () => {
      fs.writeFileSync(file, JSON.stringify({ claudeAiOauth: made }));
      await run('Shift+P', 'Copper: Sign In to Claude');
    };
    await sign();
    ok(
      'notices a sign-in',
      await until(async () => /You are signed in/.test(await messages()), 30),
      await messages(),
    );
    const asks = async () => /How do you want to sign in/.test(await texts());
    ok('the chat notices it too', await until(async () => !(await asks()), 20), await texts());
    await shot('claude-signed-in');
    const now = await menu();
    ok(
      'lists the account',
      now.some(x => /\(Claude\)/.test(x)),
      now.join(' | '),
    );
    await page.keyboard.press('Escape');
    // an open chat asks the server, which refuses this sign-in, and then empties the file: so close it and sign in again
    const chats = page.locator('#theia-main-content-panel .lm-TabBar-tab', {
      hasText: 'Claude Code',
    });
    for (let i = 0; i < 5 && (await chats.count()); i++) {
      await chats.first().hover();
      await chats.first().locator('.lm-TabBar-tabCloseIcon').click();
      await wait(1500);
    }
    ok('the chat closes', !(await chats.count()));
    await wait(5000);
    await sign();
    await wait(3000);
    await run('P', 'main.py');
    // the buttons are above the side that one works in, and the chat may have taken the focus
    await page.locator('.monaco-editor .view-lines').filter({ visible: true }).first().click();
    const listed = await until(() => todo.count(), 15);
    const say = `sign-in file: ${fs.existsSync(file) ? fs.readFileSync(file, 'utf8').length : 'gone'}, ${(await menu()).join(' | ')}`;
    await page.keyboard.press('Escape');
    ok('has the list of tasks with a sign-in', listed, say);
    await select();
    ok(
      'has two buttons at selected code',
      (await ask.count()) === 2,
      `${await ask.count()} buttons`,
    );
    await shot('claude-selection');
    await ask.last().click();
    const field = page.locator('.copper-todo textarea');
    ok('asks what to change', await until(() => field.isVisible(), 10));
    await page.keyboard.press('Escape');
    ok('closes with Escape', await until(async () => !(await field.count()), 5));
    await todo.first().click();
    const box = page.locator('.copper-todo');
    ok('the list opens', await until(() => box.count(), 10), await box.allInnerTexts());
    await wait(2500);
    const dialog2 = page.locator('.dialogBlock');
    const asked = (await dialog2.allInnerTexts()).join(' ').replace(/\s+/g, ' ');
    ok('asks before Claude reads a file', /Let Claude read this file/.test(asked), asked);
    fs.rmSync(file, { force: true });
  }
  console.log(bad ? `${bad} failed` : 'all passed');
  app.kill();
  process.exit(bad ? 1 : 0);
})().catch(e => {
  console.log('ERR', e.stack);
  process.exit(1);
});
