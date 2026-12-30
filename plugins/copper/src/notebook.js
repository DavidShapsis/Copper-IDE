'use strict';
// Runs Jupyter notebooks (.ipynb) with the chosen Python environment. The Python side is resources/kernel/copper_kernel.py. It starts with the first cell and stops with the notebook.
const vscode = require('vscode');
const cp = require('child_process');
const path = require('path');
const os = require('os');
const fs = require('fs');

const U = require('./util');
const Envs = require('./envs');
const kernels = new Map();
let ctl;
const Item = vscode.NotebookCellOutputItem;
const Out = vscode.NotebookCellOutput;

const ORDER = [
  'text/html',
  'image/svg+xml',
  'image/png',
  'image/jpeg',
  'text/markdown',
  'text/latex',
  'application/json',
  'text/plain',
];

/** Turns the kinds a value can be shown as into output items, best one first. */
const items = d =>
  Object.keys(d)
    .sort((a, b) => ((ORDER.indexOf(a) + 99) % 99) - ((ORDER.indexOf(b) + 99) % 99))
    .map(
      m =>
        new Item(
          /^image\/(png|jpeg|gif)$/.test(m)
            ? Buffer.from(d[m], 'base64')
            : Buffer.from(String(d[m])),
          m,
        ),
    );

class Kernel {
  constructor(doc, python) {
    this.doc = doc;
    this.python = python;
    this.count = 0;
    this.jobs = new Map();
    const dir =
      doc.uri.scheme === 'file' ? path.dirname(doc.uri.fsPath) : U.folder() || os.homedir();

    const env = {
      ...process.env,
      PYTHONUNBUFFERED: '1',
      PYTHONIOENCODING: 'utf-8',
      PYTHONUTF8: '1',
      COPPER_UV: U.uv(),
    };
    delete env.PYTHONSTARTUP;
    env.PATH = path.dirname(python) + path.delimiter + (env.PATH || env.Path || '');
    if (U.isWin) {
      delete env.Path;
    }
    this.p = cp.spawn(python, ['-u', U.res('kernel', 'copper_kernel.py')], {
      cwd: dir,
      env,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let buf = '';
    let err = '';
    this.p.stdout.setEncoding('utf8').on('data', d => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const l = buf.slice(0, i);
        buf = buf.slice(i + 1);
        try {
          this.take(JSON.parse(l));
        } catch (e) {
          U.log('Notebook:', e);
        }
      }
    });
    this.p.stderr.setEncoding('utf8').on('data', d => {
      err = (err + d).slice(-4000);
    });
    this.p.stdin.on('error', () => {});
    this.ready = new Promise((ok, no) => {
      this.up = ok;
      this.p.on('error', no);
      this.p.on('close', c => {
        this.dead = true;
        no(new Error(err.trim() || 'Python stopped.'));
        for (const j of this.jobs.values()) {
          j.end(
            false,
            this.wanted
              ? 'Restarted.'
              : `Python stopped${c === null ? '' : ` with code ${c}`}. Run the cell again to start it.${err ? '\n' + err.trim() : ''}`,
          );
        }
        if (kernels.get(this.key) === this) {
          kernels.delete(this.key);
        }
      });
    });
    this.ready.catch(() => {});
    this.key = doc.uri.toString();
  }
  tell(m) {
    this.p.stdin.write(JSON.stringify(m) + '\n');
  }
  take(m) {
    if (m.t === 'ready') {
      U.log('Notebook: Python', m.version, m.ipython ? 'with IPython' : '');
      return this.up(m);
    }
    const j = this.jobs.get(m.id);
    if (j) {
      j.take(m);
    }
  }
  /** Runs one cell and resolves when it has finished. */
  run(cell) {
    return new Promise(resolve => {
      const ex = ctl.createNotebookCellExecution(cell);
      const id = String(Math.random());
      const text = [];
      ex.executionOrder = ++this.count;
      ex.start(Date.now());
      let chain = Promise.resolve(ex.clearOutput());
      let stream;
      let timer;
      const then = f => {
        chain = chain.then(f).catch(e => U.log('Notebook output:', e));
        return chain;
      };

      const flush = () => {
        clearTimeout(timer);
        timer = undefined;
        const parts = text.splice(0);
        for (const p of parts) {
          then(async () => {
            if (stream && stream.name === p.name) {
              stream.text += p.text;
              if (stream.text.length > 1e6) {
                stream.text = stream.text.slice(-8e5);
              }
              stream.text = tidy(stream.text);
              await ex.replaceOutputItems(
                p.name === 'stderr' ? Item.stderr(stream.text) : Item.stdout(stream.text),
                stream.out,
              );
            } else {
              const t = tidy(p.text);
              const o = new Out([p.name === 'stderr' ? Item.stderr(t) : Item.stdout(t)]);
              stream = { name: p.name, text: t, out: o };
              await ex.appendOutput(o);
            }
          });
        }
      };

      const add = o => {
        flush();
        then(async () => {
          stream = undefined;
          await ex.appendOutput(o);
        });
      };
      let finished = false;
      const end = (ok, why) => {
        if (finished) {
          return;
        }
        finished = true;
        this.jobs.delete(id);
        if (why) {
          add(new Out([Item.stderr(why)]));
        } else {
          flush();
        }
        then(() => {
          ex.end(ok, Date.now());
        }).then(() => resolve(ok));
      };
      this.jobs.set(id, {
        end,
        take: m => {
          if (m.t === 'stream') {
            const l = text.at(-1);
            if (l && l.name === m.name) {
              l.text += m.text;
            } else {
              text.push({ name: m.name, text: m.text });
            }
            timer ||= setTimeout(flush, 60);
          } else if (m.t === 'data') {
            add(
              new Out(
                items(m.data),
                m.result
                  ? { outputType: 'execute_result', executionCount: ex.executionOrder }
                  : undefined,
              ),
            );
          } else if (m.t === 'clear') {
            text.length = 0;
            then(async () => {
              stream = undefined;
              await ex.clearOutput();
            });
          } else if (m.t === 'error') {
            const e = { name: m.name, message: m.message, stack: m.stack };
            add(new Out([m.name === 'Stopped' ? Item.stderr('Stopped.') : Item.error(e)]));
          } else if (m.t === 'input') {
            vscode.window
              .showInputBox({
                prompt: m.prompt || 'The cell asks for text',
                password: m.secret,
                ignoreFocusOut: true,
              })
              .then(v => this.tell({ t: 'reply', text: v === undefined ? null : v }));
          } else if (m.t === 'done') {
            end(m.ok);
          }
        },
      });
      this.ready.then(
        () => this.tell({ t: 'run', id, code: cell.document.getText(), count: this.count }),
        e => end(false, e.message),
      );
    });
  }
  interrupt() {
    if (!U.isWin) {
      this.p.kill('SIGINT');
    }
    this.tell({ t: 'stop' });
  }
  stop() {
    this.wanted = true;
    this.p.stdin.end();
    setTimeout(() => this.p.kill('SIGKILL'), 300);
  }
}

/** A carriage return starts the line again, which is how progress bars move. */
const tidy = t =>
  t.includes('\r')
    ? t
        .replace(/\r\n/g, '\n')
        .split('\n')
        .map(l => {
          const p = l.split('\r').filter((x, i, a) => x || i === a.length - 1);
          return p.length > 1 && !p.at(-1) ? p.at(-2) + '\r' : p.at(-1);
        })
        .join('\n')
    : t;

async function kernel(doc) {
  const python = await Envs.python();
  const key = doc.uri.toString();
  let k = kernels.get(key);
  if (k && !k.dead && k.python !== python && !k.jobs.size) {
    k.stop();
    k = undefined;
  }
  if (!k || k.dead) {
    k = new Kernel(doc, python);
    kernels.set(key, k);
  }
  return k;
}

const queue = new Map();
const stopped = new Set();

function activate(ctx) {
  ctl = vscode.notebooks.createNotebookController(
    'copper.python',
    'jupyter-notebook',
    'Python (Copper)',
  );
  ctl.supportedLanguages = ['python'];
  ctl.supportsExecutionOrder = true;
  ctl.description = 'Uses the Python environment you chose';
  ctl.executeHandler = (cells, doc) => {
    const key = doc.uri.toString();
    const go = async () => {
      stopped.delete(key);
      for (const c of cells) {
        if (stopped.has(key)) {
          break;
        }
        let k;
        try {
          k = await kernel(doc);
        } catch (e) {
          vscode.window.showErrorMessage(e.message);
          break;
        }
        if (!(await k.run(c))) {
          break;
        }
      }
    };
    const p = (queue.get(key) || Promise.resolve()).then(go, go);
    queue.set(key, p);
    return p;
  };
  ctl.interruptHandler = doc => {
    const key = doc.uri.toString();
    stopped.add(key);
    const k = kernels.get(key);
    if (k) {
      k.interrupt();
    }
  };
  ctx.subscriptions.push(
    ctl,
    vscode.workspace.onDidOpenNotebookDocument(
      d =>
        d.notebookType === 'jupyter-notebook' &&
        ctl.updateNotebookAffinity(d, vscode.NotebookControllerAffinity.Preferred),
    ),
    vscode.workspace.onDidCloseNotebookDocument(d => {
      const k = kernels.get(d.uri.toString());
      if (k) {
        k.stop();
      }
    }),
    {
      dispose: () => {
        for (const k of kernels.values()) {
          k.p.kill();
        }
      },
    },
  );
  for (const d of vscode.workspace.notebookDocuments) {
    if (d.notebookType === 'jupyter-notebook') {
      ctl.updateNotebookAffinity(d, vscode.NotebookControllerAffinity.Preferred);
    }
  }
  U.command('copper.notebook.restart', () => {
    const e = vscode.window.activeNotebookEditor;
    const d = e && e.notebook;
    const k = d && kernels.get(d.uri.toString());
    if (!d) {
      throw new Error('Open a notebook first.');
    }
    if (k) {
      stopped.add(d.uri.toString());
      k.stop();
      kernels.delete(d.uri.toString());
    }
    vscode.window.setStatusBarMessage('Python starts fresh with the next cell', 4000);
  });
  U.command('copper.notebook.new', async () => {
    const dir = U.folder();
    if (!dir) {
      throw new Error('Open a folder first.');
    }
    let n = 'notebook.ipynb';
    for (let i = 2; fs.existsSync(path.join(dir, n)); i++) {
      n = `notebook-${i}.ipynb`;
    }
    fs.writeFileSync(
      path.join(dir, n),
      JSON.stringify(
        {
          cells: [
            { cell_type: 'code', execution_count: null, metadata: {}, outputs: [], source: [] },
          ],
          metadata: { language_info: { name: 'python' } },
          nbformat: 4,
          nbformat_minor: 2,
        },
        null,
        1,
      ) + '\n',
    );
    await vscode.commands.executeCommand('vscode.open', vscode.Uri.file(path.join(dir, n)));
  });
}

module.exports = { activate, kernels, tidy };
