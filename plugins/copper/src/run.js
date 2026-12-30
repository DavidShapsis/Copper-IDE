'use strict';
// Running and debugging the open file on this computer.
const vscode = require('vscode');
const fs = require('fs');
const path = require('path');

const U = require('./util');
const Envs = require('./envs');
const { GdbAdapter } = require('./gdb');

/** macOS has a /usr/bin/java that only says Java is missing. */
const macStub = f =>
  U.isMac &&
  /^\/usr\/bin\/javac?$/.test(f) &&
  !(
    fs.existsSync('/Library/Java/JavaVirtualMachines') &&
    fs.readdirSync('/Library/Java/JavaVirtualMachines').length
  );

/** Finds a program on PATH, plus where winget puts links, since a running app does not see PATH changes. */
function which(n) {
  const dirs = [
    ...(process.env.PATH || process.env.Path || '').split(path.delimiter),
    ...(U.isWin ? [path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Links')] : []),
    path.join(require('os').homedir(), '.local', 'bin'),
  ];
  for (const d of dirs) {
    for (const e of U.isWin ? ['.exe', '.cmd'] : ['']) {
      const f = path.join(d, n + e);
      if (d && fs.existsSync(f) && !macStub(f)) {
        return f;
      }
    }
  }
}

/** Only a JDK can run a .java file directly. The built-in Java support runs it otherwise, with the Java it comes with. */
const jdk = j => {
  try {
    return fs.existsSync(path.join(path.dirname(fs.realpathSync(j)), U.exe('javac')));
  } catch {
    return false;
  }
};

async function startJava(file, noDebug) {
  await U.progress('Starting Java', async () => {
    const e = vscode.extensions.getExtension('redhat.java');
    if (!e) {
      throw new Error('The Java support is missing.');
    }
    const a = await e.activate();
    if (a && a.serverReady) {
      await a.serverReady();
    }
  });
  await vscode.debug.startDebugging(
    (vscode.workspace.workspaceFolders || [])[0],
    {
      type: 'java',
      request: 'launch',
      name: `${noDebug ? 'Run' : 'Debug'} ${path.basename(file)}`,
      mainClass: file,
      console: 'integratedTerminal',
    },
    { noDebug },
  );
}

function java() {
  const h = process.env.JAVA_HOME;
  if (h && fs.existsSync(path.join(h, 'bin', U.exe('java')))) {
    return path.join(h, 'bin', U.exe('java'));
  }
  const w = which('java');
  if (w) {
    return w;
  }
  for (const r of [
    'C:\\Program Files\\Eclipse Adoptium',
    'C:\\Program Files\\Java',
    'C:\\Program Files\\Microsoft',
  ]) {
    try {
      for (const d of fs.readdirSync(r).sort().reverse()) {
        const f = path.join(r, d, 'bin', 'java.exe');
        if (fs.existsSync(f)) {
          return f;
        }
      }
    } catch {
      /* not there */
    }
  }
}

async function offer(what, id) {
  if (U.isMac) {
    const jdk = /JDK/.test(id);
    const yes = await vscode.window.showInformationMessage(
      `${what} is not installed.`,
      {
        modal: true,
        detail: jdk
          ? 'Get it from adoptium.net, then restart Copper.'
          : 'macOS installs it with the command line tools.',
      },
      jdk ? 'Open adoptium.net' : 'Install',
    );
    if (yes && jdk) {
      await vscode.env.openExternal(vscode.Uri.parse('https://adoptium.net'));
    } else if (yes) {
      await U.runTask(`Install ${what}`, 'xcode-select', ['--install']);
    }
    return false;
  }
  const apt = /JDK/.test(id) ? 'default-jdk' : 'g++ gdb';
  if (
    (await vscode.window.showInformationMessage(
      `${what} is not installed. Install it now?`,
      {
        modal: true,
        detail: `This runs: ${U.isWin ? 'winget install ' + id : 'sudo apt-get install ' + apt}`,
      },
      'Install',
    )) !== 'Install'
  ) {
    return false;
  }
  if (!U.isWin) {
    return (
      (await U.runTask(`Install ${what}`, 'sh', [
        '-c',
        `sudo apt-get update && sudo apt-get install -y ${apt}`,
      ])) === 0
    );
  }
  return (
    (await U.runTask(`Install ${what}`, 'cmd.exe', [
      '/d',
      '/c',
      'winget',
      'install',
      '-e',
      '--id',
      id,
      '--accept-source-agreements',
      '--accept-package-agreements',
    ])) === 0
  );
}

async function tool(n, what, id, find = which) {
  let f = find(n);
  if (!f && (await offer(what, id))) {
    f = find(n);
    if (!f) {
      throw new Error(`${what} is installed. Restart Copper to use it.`);
    }
  }
  return f;
}

const GCC = [
  U.isWin ? 'The C++ compiler (WinLibs)' : 'The C++ compiler',
  'BrechtSanders.WinLibs.POSIX.UCRT',
];

async function compile(file) {
  const c = /\.c$/i.test(file);
  const g = await tool(c ? 'gcc' : 'g++', ...GCC);
  if (!g) {
    return;
  }
  const dir = path.join(path.dirname(file), 'build');
  fs.mkdirSync(dir, { recursive: true });
  const out = path.join(dir, U.exe(path.basename(file).replace(/\.\w+$/, '')));
  const code = await U.runTask(
    'Compile',
    g,
    ['-g', '-Wall', ...(c ? [] : ['-std=c++20']), file, '-o', out],
    { cwd: path.dirname(file) },
  );
  return code === 0 ? out : undefined;
}

async function runFile(uri) {
  const e = U.editor();
  if (e && e.document.uri.scheme === 'mpy') {
    return vscode.commands.executeCommand('copper.board.run');
  }
  if (e && e.document.uri.scheme === 'copperssh') {
    return vscode.commands.executeCommand('copper.pi.run');
  }
  const file = await U.activeFile(uri instanceof vscode.Uri ? uri : undefined);
  const name = path.basename(file);
  const cwd =
    U.folder() && !path.relative(U.folder(), file).startsWith('..')
      ? U.folder()
      : path.dirname(file);
  const o = { cwd, focus: true };
  switch (path.extname(file).toLowerCase()) {
    case '.py': {
      const t = fs.readFileSync(file, 'utf8');
      if (/^\s*(from|import)\s+(machine|micropython|rp2|esp32)\b/m.test(t)) {
        const a = await vscode.window.showInformationMessage(
          `${name} uses MicroPython modules.`,
          'Run on board',
          'Run on this computer',
        );
        if (!a) {
          return;
        }
        if (a === 'Run on board') {
          return vscode.commands.executeCommand('copper.board.run');
        }
      }
      return U.runTask(`Run ${name}`, await Envs.python(), ['-u', file], {
        ...o,
        env: { PYTHONUTF8: '1' },
      });
    }
    case '.java': {
      const j = java();
      if (j && jdk(j)) {
        return U.runTask(`Run ${name}`, j, [file], o);
      }
      return startJava(file, true);
    }
    case '.c':
    case '.cpp':
    case '.cc': {
      try {
        if (/Arduino\.h|void\s+loop\s*\(/.test(fs.readFileSync(file, 'utf8'))) {
          return vscode.commands.executeCommand('copper.cpp.upload');
        }
      } catch {
        /* fall through */
      }
      const x = await compile(file);
      return x && U.runTask(`Run ${name}`, x, [], o);
    }
    case '.js': {
      const n = which('node');
      if (!n) {
        throw new Error('Node.js is not installed.');
      }
      return U.runTask(`Run ${name}`, n, [file], o);
    }
    case '.html':
      return vscode.env.openExternal(vscode.Uri.file(file));
    default:
      throw new Error(
        `Copper does not know how to run ${path.extname(file) || 'this kind of'} file.`,
      );
  }
}

/** Formats Python with Ruff. Code that does not parse is left alone. */
const formatter = {
  async provideDocumentFormattingEdits(doc) {
    const text = doc.getText();
    const r = await U.run(
      await Envs.tool('ruff', ['ruff'], 'ruff'),
      [
        'format',
        '--quiet',
        '--stdin-filename',
        doc.uri.scheme === 'file' ? doc.uri.fsPath : 'file.py',
        '-',
      ],
      { input: text, allowFail: true, cwd: U.folder() },
    );
    if (r.code !== 0) {
      vscode.window.setStatusBarMessage('Could not format: this file has a syntax error', 4000);
      return [];
    }
    return r.stdout === text
      ? []
      : [
          vscode.TextEdit.replace(
            new vscode.Range(doc.positionAt(0), doc.positionAt(text.length)),
            r.stdout,
          ),
        ];
  },
};

function activate(ctx) {
  ctx.subscriptions.push(
    vscode.languages.registerDocumentFormattingEditProvider({ language: 'python' }, formatter),
  );
  U.command('copper.run', runFile);
  U.command('copper.debug', async () => {
    const f = await U.activeFile();
    const x = path.extname(f).toLowerCase();
    const folder = (vscode.workspace.workspaceFolders || [])[0];

    const c =
      x === '.py'
        ? { type: 'copper-python', program: f }
        : ['.c', '.cpp', '.cc'].includes(x)
          ? { type: 'copper-cpp', program: f }
          : null;
    if (x === '.java') {
      return startJava(f);
    }
    if (!c) {
      return vscode.commands.executeCommand('workbench.action.debug.start');
    }
    await vscode.debug.startDebugging(folder, {
      ...c,
      request: 'launch',
      name: `Debug ${path.basename(f)}`,
    });
  });
  ctx.subscriptions.push(
    vscode.debug.registerDebugConfigurationProvider('copper-python', {
      resolveDebugConfiguration: async (f, c) => {
        if (!c.type) {
          c = {
            type: 'copper-python',
            request: 'launch',
            name: 'Python',
            program: await U.activeFile(),
          };
        }
        if (c.request === 'launch') {
          c.python ||= await Envs.python();
          c.cwd ||= f ? f.uri.fsPath : path.dirname(c.program);
          c.console ||= 'integratedTerminal';
          c.justMyCode ??= true;
        }
        return c;
      },
    }),
    vscode.debug.registerDebugAdapterDescriptorFactory('copper-python', {
      createDebugAdapterDescriptor: async () =>
        new vscode.DebugAdapterExecutable(await Envs.tool('debugpy', ['debugpy']), [
          '-m',
          'debugpy.adapter',
        ]),
    }),
    vscode.debug.registerDebugConfigurationProvider('copper-cpp', {
      resolveDebugConfiguration: async (f, c) => {
        if (/\.(c|cc|cpp)$/i.test(c.program || '')) {
          const src = c.program;
          const x = await compile(src);
          if (!x) {
            return undefined;
          }
          c.program = x;
          c.cwd ||= path.dirname(src);
        }
        return c;
      },
    }),
    vscode.debug.registerDebugAdapterDescriptorFactory('copper-cpp', {
      createDebugAdapterDescriptor: async session => {
        if (U.isMac) {
          // Apple's tools come with lldb instead of gdb, and it speaks the same language as the debugger view.
          const { stdout } = await U.run('xcrun', ['-f', 'lldb-dap']);
          return new vscode.DebugAdapterExecutable(stdout.trim(), []);
        }
        const g = which('gdb');
        if (!g) {
          throw new Error(
            U.isWin
              ? 'gdb was not found. It comes with the WinLibs C++ compiler.'
              : 'gdb was not found. Install it with: sudo apt install gdb',
          );
        }
        return new vscode.DebugAdapterInlineImplementation(
          new GdbAdapter(vscode, g, session.configuration.program, U.log, U.isWin),
        );
      },
    }),
  );
}

module.exports = { activate, which, tool, offer };
