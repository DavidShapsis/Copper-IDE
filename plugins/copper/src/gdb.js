'use strict';
// Sits between the editor and "gdb -i dap". gdb starts the program as soon as it is told to launch, which can be
// before the breakpoints have arrived, so the launch is held back until the editor says it has finished setting up.
const cp = require('child_process');

// On Linux, gdb has the program from its command line, and gdb 15 fails to open it again when the path has a space.
// On Windows it is the other way round: there gdb can split its command line at spaces.
const withoutProgram = m => {
  const { program, ...args } = m.arguments;
  return { ...m, arguments: args };
};

class GdbAdapter {
  constructor(vscode, gdb, program, log, windows) {
    this.ev = new vscode.EventEmitter();
    this.onDidSendMessage = this.ev.event;
    this.buf = Buffer.alloc(0);
    this.held = undefined;
    this.windows = windows;
    this.ready = false;
    this.p = cp.spawn(
      gdb,
      [
        '-q',
        '-i',
        'dap',
        '-iex',
        'set breakpoint pending on',
        ...(windows ? ['-iex', 'set new-console on'] : []),
        program,
      ],
      { windowsHide: false },
    );
    this.p.stdout.on('data', d => {
      this.buf = Buffer.concat([this.buf, d]);
      this.parse();
    });
    this.p.stderr.on('data', d => log('gdb:', String(d).trim()));
    this.p.on('error', e => {
      log(e);
      this.emit({ seq: 0, type: 'event', event: 'terminated' });
    });
    this.p.on('exit', () => this.emit({ seq: 0, type: 'event', event: 'terminated' }));
  }
  emit(m) {
    if (m.event === 'terminated') {
      if (this.ended) {
        return;
      }
      this.ended = true;
    }
    this.ev.fire(m);
  }
  parse() {
    for (;;) {
      const h = this.buf.indexOf('\r\n\r\n');
      if (h < 0) {
        return;
      }
      const n = /Content-Length: (\d+)/i.exec(this.buf.toString('latin1', 0, h));
      if (!n) {
        this.buf = this.buf.subarray(h + 4);
        continue;
      }
      const end = h + 4 + +n[1];
      if (this.buf.length < end) {
        return;
      }
      const body = this.buf.toString('utf8', h + 4, end);
      this.buf = this.buf.subarray(end);
      this.emit(JSON.parse(body));
    }
  }
  write(m) {
    if (this.p.exitCode !== null || !this.p.stdin.writable) {
      return;
    }
    const b = Buffer.from(JSON.stringify(m));
    this.p.stdin.write(`Content-Length: ${b.length}\r\n\r\n`);
    this.p.stdin.write(b);
  }
  handleMessage(m) {
    if (m.type === 'request' && m.command === 'launch' && !this.ready) {
      this.held = m;
      return;
    }
    if (m.type === 'request' && m.command === 'configurationDone') {
      this.ready = true;
      if (this.held) {
        this.write(this.windows ? this.held : withoutProgram(this.held));
        this.held = undefined;
      }
    }
    this.write(m);
  }
  dispose() {
    const p = this.p;
    this.ended = true;
    if (p.exitCode === null) {
      p.stdin.end();
      setTimeout(() => p.exitCode === null && p.kill(), 1500);
    }
  }
}

module.exports = { GdbAdapter };
