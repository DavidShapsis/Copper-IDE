'use strict';
// The Home page, new projects, recent projects and Claude Code.
const vscode = require('vscode');
const fs = require('fs');
const path = require('path');

const U = require('./util');
const R = require('./run');
const Envs = require('./envs');

const TOOLS = [
  {
    id: 'git',
    name: 'Git',
    about: 'Needed for source control',
    find: () => R.which('git'),
    winget: 'Git.Git',
    apt: 'git',
    rec: true,
  },
  {
    id: 'gcc',
    name: 'C++ compiler',
    about: 'For C and C++ programs that run on this computer',
    find: () => R.which('g++'),
    winget: 'BrechtSanders.WinLibs.POSIX.UCRT',
    apt: 'g++ gdb',
    rec: false,
  },
  {
    id: 'claudecli',
    name: 'Claude Code',
    about:
      'Chat with Claude in a tab beside your code. Needs a paid Claude plan or a Console account',
    find: () => R.which('claude'),
    winget: 'Anthropic.ClaudeCode',
    rec: false,
  },
];
let panel;

async function install(id) {
  const t = TOOLS.find(x => x.id === id);
  if (t) {
    if (
      await (U.isWin
        ? U.runTask(`Install ${t.name}`, 'cmd.exe', [
            '/d',
            '/c',
            'winget',
            'install',
            '-e',
            '--id',
            t.winget,
            '--accept-source-agreements',
            '--accept-package-agreements',
          ])
        : U.runTask(`Install ${t.name}`, 'sh', [
            '-c',
            t.apt
              ? U.isMac
                ? 'xcode-select --install; echo "Finish the installation in the window that opened."'
                : `sudo apt-get update && sudo apt-get install -y ${t.apt}`
              : 'curl -fsSL https://claude.ai/install.sh | bash',
          ]))
    ) {
      throw new Error(`${t.name} was not installed. The terminal shows the reason.`);
    }
    vscode.window.showInformationMessage(
      `${t.name} is installed. Restart Copper if it is not picked up.`,
    );
  }
}

const css = U.asset('home.css');
const script = U.asset('home.js');
const key = (a, b) => `<tr><td>${a}</td><td>${b}</td></tr>`;

function open() {
  if (panel) {
    return panel.reveal();
  }
  panel = vscode.window.createWebviewPanel('copper.home', 'Home', vscode.ViewColumn.One, {
    enableScripts: true,
  });
  panel.onDidDispose(() => {
    panel = undefined;
  });
  const w = panel.webview;
  w.html = U.page(
    `<header>${fs.readFileSync(path.join(U.ctx.extensionPath, 'media', 'logo.svg'), 'utf8')}<div><h1>Copper</h1><p class="dim">Code, boards and Pis in one place.</p></div></header><div class="go"><button data-c="workbench.action.files.openFolder">Open folder</button><button class="quiet" data-c="copper.newProject">New project</button><button class="quiet" data-c="git.clone">Clone from GitHub</button><button class="quiet" data-c="copper.projects">Recent projects</button><button class="quiet" data-c="copper.sheets">Pinouts and cheat sheets</button><button class="quiet" data-c="copper.samples">Pico examples</button><button class="quiet" data-c="copper.maker">Manufacturing viewer</button><button class="quiet" data-c="copper.board.flash">Install MicroPython</button><button class="quiet" data-c="copper.notebook.new">New notebook</button></div>
<div class="cols"><section><div class="row"><h2 class="grow">Programs Copper can use</h2><button id="all" hidden>Install recommended</button></div><div id="tools"></div></section><section><h2>Shortcuts</h2><table class="keys">${key('F5', 'Run or debug this file with breakpoints')}${key('Ctrl+F5', 'Run this file')}${key('Ctrl+Alt+B', 'Run this file on the board')}${key('Ctrl+Alt+P', 'Run this file on a Pi')}${key('Ctrl+Alt+C', 'Open Claude Code')}${key('Ctrl+Alt+M', 'Manufacturing viewer')}${key('Ctrl+Alt+K', 'Pinouts and cheat sheets')}${key('Ctrl+Alt+F', 'Run the suggested terminal fix')}${key('Tab', 'Accept a gray suggestion')}${key('Alt+\\', 'Ask for a suggestion now')}</table></section>
<section><h2>Smarter suggestions</h2><p class="dim">Gray suggestions learn from your project and work offline. With Ollama installed, Copper can also use a small AI model on this computer.</p><button class="quiet" data-c="copper.autocomplete.setup">Set up AI suggestions</button></section></div>`,
    script,
    css,
  );
  const state = done =>
    w.postMessage({
      done,
      s: {
        tools: TOOLS.map(t => ({
          id: t.id,
          name: t.name,
          about: t.about,
          rec: t.rec,
          on: !!t.find(),
        })),
      },
    });

  const one = async id => {
    try {
      await install(id);
    } catch (e) {
      U.log(e);
      vscode.window.showErrorMessage(e.message);
    }
    state(id);
  };
  w.onDidReceiveMessage(async m => {
    if (m.ready) {
      state();
    }
    if (m.c) {
      vscode.commands
        .executeCommand(m.c)
        .then(undefined, e => vscode.window.showErrorMessage(e.message));
    }
    if (m.i) {
      await one(m.i);
    }
    if (m.all) {
      for (const x of TOOLS.filter(t => t.rec && !t.find())) {
        await one(x.id);
      }
    }
  });
}

async function claude() {
  const e = vscode.extensions.getExtension('anthropic.claude-code');
  /* added with an older Copper */ if (e) {
    try {
      await e.activate();
      const all = await vscode.commands.getCommands(true);
      for (const c of [
        'claude-vscode.sidebar.open',
        'claude-vscode.editor.openLast',
        'claude-vscode.editor.open',
      ]) {
        if (all.includes(c)) {
          await vscode.commands.executeCommand(c);
          return;
        }
      }
    } catch (x) {
      U.log('Claude extension:', x);
    }
  }
  let c = R.which('claude');
  if (!c) {
    const a = await vscode.window.showInformationMessage(
      'Claude Code is not installed yet.',
      { modal: true, detail: 'It needs a paid Claude plan or a Console account.' },
      'Install',
    );
    if (!a) {
      return;
    }
    await install('claudecli');
    c = R.which('claude');
    if (!c) {
      throw new Error('Restart Copper to finish setting up Claude Code.');
    }
  }
  vscode.window
    .createTerminal({
      name: 'Claude Code',
      shellPath: c,
      cwd: U.folder(),
      iconPath: new vscode.ThemeIcon('sparkle'),
      location: { viewColumn: vscode.ViewColumn.Beside },
    })
    .show();
}

const START = {
  Python: d => {
    fs.writeFileSync(
      path.join(d, 'main.py'),
      'def main():\n    print("Hello")\n\n\nif __name__ == "__main__":\n    main()\n',
    );
    return 'main.py';
  },
  'Flask website': d => {
    fs.mkdirSync(path.join(d, 'templates'));
    fs.mkdirSync(path.join(d, 'static'));
    fs.writeFileSync(
      path.join(d, 'app.py'),
      'from flask import Flask, render_template\n\napp = Flask(__name__)\n\n\n@app.route("/")\ndef home():\n    return render_template("index.html", title="Home")\n\n\nif __name__ == "__main__":\n    app.run(debug=True)\n',
    );
    fs.writeFileSync(
      path.join(d, 'templates', 'index.html'),
      '<!doctype html>\n<html lang="en">\n<head>\n    <meta charset="utf-8">\n    <meta name="viewport" content="width=device-width, initial-scale=1">\n    <title>{{ title }}</title>\n    <link rel="stylesheet" href="{{ url_for(\'static\', filename=\'style.css\') }}">\n</head>\n<body>\n    <h1>{{ title }}</h1>\n</body>\n</html>\n',
    );
    fs.writeFileSync(
      path.join(d, 'static', 'style.css'),
      'body {\n    font-family: system-ui, sans-serif;\n    margin: 2rem;\n}\n',
    );
    return 'app.py';
  },
  Java: d => {
    fs.mkdirSync(path.join(d, 'src'));
    fs.writeFileSync(
      path.join(d, 'src', 'Main.java'),
      'public class Main {\n    public static void main(String[] args) {\n        System.out.println("Hello");\n    }\n}\n',
    );
    return 'src/Main.java';
  },
  'C++ for this computer': d => {
    fs.writeFileSync(
      path.join(d, 'main.cpp'),
      '#include <iostream>\n\nint main() {\n    std::cout << "Hello\\n";\n}\n',
    );
    return 'main.cpp';
  },
  MicroPython: d => {
    fs.writeFileSync(
      path.join(d, 'main.py'),
      'from machine import Pin\nimport time\n\nled = Pin("LED", Pin.OUT)  # Pico. Many ESP32 boards use Pin(2, Pin.OUT)\n\nwhile True:\n    led.toggle()\n    time.sleep(0.5)\n',
    );
    return 'main.py';
  },
};

function activate(ctx) {
  U.command('copper.home', open);
  U.command('copper.claude', claude);
  U.command('copper.newProject', async () => {
    const k = await vscode.window.showQuickPick([...Object.keys(START), 'C++ for a board'], {
      placeHolder: 'What kind of project?',
    });
    if (!k) {
      return;
    }
    if (k === 'C++ for a board') {
      return vscode.commands.executeCommand('copper.cpp.new');
    }
    const p = await vscode.window.showOpenDialog({
      canSelectFolders: true,
      canSelectFiles: false,
      openLabel: 'Create here',
    });
    if (!p) {
      return;
    }
    const n = await vscode.window.showInputBox({
      prompt: 'Project name',
      validateInput: v =>
        /^[\w .-]+$/.test(v) ? undefined : 'Use letters, numbers, spaces and dashes',
    });
    if (!n) {
      return;
    }
    const d = path.join(p[0].fsPath, n);
    if (fs.existsSync(d)) {
      throw new Error(`${d} already exists.`);
    }
    fs.mkdirSync(d);
    START[k](d);
    fs.writeFileSync(path.join(d, '.gitignore'), '.venv/\n__pycache__/\nbuild/\n*.class\n');
    await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(d));
  });
  U.command('copper.projects', async () => {
    const l = ctx.globalState.get('projects', []).filter(p => fs.existsSync(p));
    if (!l.length) {
      return vscode.window.showInformationMessage('Projects you open will be listed here.');
    }
    const p = await vscode.window.showQuickPick(
      l.map(p => ({ label: path.basename(p), description: path.dirname(p), p })),
      { placeHolder: 'Open a project', matchOnDescription: true },
    );
    if (p) {
      await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(p.p));
    }
  });
  const f = U.folder();
  if (f) {
    ctx.globalState.update(
      'projects',
      [f, ...ctx.globalState.get('projects', []).filter(p => p !== f)].slice(0, 40),
    );
  } else {
    setTimeout(() => {
      if (!vscode.window.visibleTextEditors.length) {
        open();
      }
    }, 800);
  }
  const repo = U.cfg().get('updateRepo', '');
  if (/^[\w.-]+\/[\w.-]+$/.test(repo)) {
    fetch(`https://api.github.com/repos/${repo}/releases/latest`)
      .then(r => r.ok && r.json())
      .then(r => {
        const n = v => v.replace(/^v/, '').split('.').map(Number);
        const a = r && n(r.tag_name);
        const b = n(ctx.extension.packageJSON.version);
        if (a && (a[0] - b[0] || a[1] - b[1] || a[2] - b[2]) > 0) {
          vscode.window
            .showInformationMessage(`Copper ${r.tag_name} is available.`, 'Get it')
            .then(x => x && vscode.env.openExternal(vscode.Uri.parse(r.html_url)));
        }
      })
      .catch(e => U.log('Update check:', e.message));
  }
}

module.exports = { activate, START };
