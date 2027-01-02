'use strict';
// Serial connection to a microcontroller. Speaks the MicroPython raw REPL so that running code,
// managing files and the live terminal all share one open port.
const { EventEmitter } = require('events');
const { print } = require('./syncplan');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const PASTE_OK = Buffer.from('R\x01');
const RAW = 'raw REPL; CTRL-B to exit\r\n>';

class Board extends EventEmitter {
  /** @param port an object with write(buf), close() and a 'data' event, such as a SerialPort */
  constructor(port, name) {
    super();
    this.port = port;
    this.name = name;
    this.buf = Buffer.alloc(0);
    this.capturing = false;
    this.running = false;
    this.closed = false;
    this.queue = Promise.resolve();
    port.on('data', d => {
      if (!this.capturing) {
        return this.emit('data', d);
      }
      this.buf = Buffer.concat([this.buf, d]);
      this.emit('rx');
    });
    port.on('close', () => {
      this.closed = true;
      this.emit('rx');
      this.emit('close');
    });
    port.on('error', e => this.emit('problem', e));
  }

  static async open(path, baudRate = 115200) {
    const { SerialPort } = require('serialport');
    const port = new SerialPort({ path, baudRate, autoOpen: false });
    await new Promise((ok, no) =>
      port.open(e =>
        e
          ? no(
              new Error(
                process.platform === 'linux' && /permission denied/i.test(e.message)
                  ? `Your account may not use ${path} yet. Run this in a terminal, then restart Linux: sudo usermod -aG dialout $USER`
                  : /denied|busy|lock/i.test(e.message)
                    ? `${path} is in use by another program (Thonny, Arduino IDE or a serial monitor). Close it and try again.`
                    : `Could not open ${path}: ${e.message}`,
              ),
            )
          : ok(),
      ),
    );
    // Both lines on together: USB boards see a terminal, and ESP32 auto-reset circuits stay idle.
    await new Promise(r => port.set({ dtr: true, rts: true }, () => r()));
    return new Board(port, path);
  }

  async close() {
    if (this.closed) {
      return;
    }
    this.closed = true;
    if (this.port.set) {
      // RTS first, so that an ESP32 is not reset on the way out
      await new Promise(r => this.port.set({ rts: false, dtr: true }, () => r()));
      await new Promise(r => this.port.set({ rts: false, dtr: false }, () => r()));
    }
    await new Promise(r => this.port.close(() => r()));
  }

  /** Called when the cable was pulled but the driver did not report it. */
  lost() {
    if (this.closed) {
      return;
    }
    this.closed = true;
    this.emit('rx');
    this.emit('close');
    try {
      this.port.close(() => {});
    } catch {
      /* already gone */
    }
  }

  send(data) {
    if (!this.closed && (!this.capturing || this.running)) {
      this.port.write(Buffer.from(data));
    }
  }
  stop() {
    if (this.sending) {
      this.stopSoon = true; // in the middle of the code, the board would take it for the end of the code
    } else if (!this.closed) {
      this.port.write(Buffer.from('\x03'));
    }
  }

  async until(marker, timeout) {
    const m = Buffer.from(marker);
    const end = timeout ? Date.now() + timeout : Infinity;
    for (;;) {
      const i = this.buf.indexOf(m);
      if (i >= 0) {
        const out = this.buf.subarray(0, i);
        this.buf = this.buf.subarray(i + m.length);
        return out;
      }
      if (this.closed) {
        throw new Error('The board was disconnected.');
      }
      await this.wait(end);
    }
  }
  async take(n, timeout = 3000) {
    const end = Date.now() + timeout;
    while (this.buf.length < n) {
      if (this.closed) {
        throw new Error('The board was disconnected.');
      }
      await this.wait(end);
    }
    const out = this.buf.subarray(0, n);
    this.buf = this.buf.subarray(n);
    return out;
  }
  wait(end) {
    return new Promise((ok, no) => {
      const left = end - Date.now();
      if (left <= 0) {
        return no(
          new Error(
            'The board did not answer. It may not be running MicroPython, or it needs a reset.',
          ),
        );
      }
      const done = () => {
        clearTimeout(t);
        this.off('rx', done);
        ok();
      };

      const t =
        left === Infinity
          ? undefined
          : setTimeout(() => {
              this.off('rx', done);
              no(
                new Error(
                  'The board did not answer. It may not be running MicroPython, or it needs a reset.',
                ),
              );
            }, left);
      this.on('rx', done);
    });
  }

  /** Runs fn with exclusive use of the port, inside the raw REPL. */
  session(fn, { soft = false } = {}) {
    if (this.running) {
      return Promise.reject(new Error('A program is running on the board. Stop it first.'));
    }
    const job = this.queue.then(async () => {
      if (this.closed) {
        throw new Error('The board was disconnected.');
      }
      this.capturing = true;
      this.buf = Buffer.alloc(0);
      try {
        await this.enterRaw(soft);
        return await fn();
      } finally {
        if (!this.closed) {
          // leave raw mode and swallow the banner, so file work does not clutter the terminal
          this.buf = Buffer.alloc(0);
          this.port.write(Buffer.from('\r\x02'));
          await this.until('>>> ', 600).then(
            () => soft && this.emit('data', Buffer.from('\r\n>>> ')),
            () => {},
          );
        }
        this.capturing = false;
        if (this.buf.length) {
          this.emit('data', this.buf);
          this.buf = Buffer.alloc(0);
        }
      }
    });
    this.queue = job.catch(() => {});
    return job;
  }
  async enterRaw(soft) {
    for (let i = 0; ; i++) {
      this.port.write(Buffer.from('\r\x03\x03'));
      await sleep(60);
      this.buf = Buffer.alloc(0);
      this.port.write(Buffer.from('\r\x01'));
      try {
        await this.until(RAW, 1500);
        break;
      } catch (e) {
        if (i >= 2 || this.closed) {
          throw e;
        }
      }
    }
    if (soft) {
      this.port.write(Buffer.from('\x04'));
      await this.until('soft reboot\r\n', 5000);
      await this.until(RAW, 10000);
    }
  }

  /** Executes code in the raw REPL. onData streams output; without it the output is returned. */
  async exec(code, { onData, timeout = 10000 } = {}) {
    const src = Buffer.from(code);
    this.sending = true;
    this.stopSoon = false;
    try {
      await this.sendCode(src);
    } finally {
      this.sending = false;
    }
    if (this.stopSoon) {
      await sleep(50);
      this.stop();
    }
    const parts = [];
    for (let err = false; ;) {
      // output ends with \x04, then errors end with \x04
      const i = this.buf.indexOf(4);
      const chunk = i < 0 ? this.buf : this.buf.subarray(0, i);
      if (chunk.length) {
        onData && onData(chunk, err);
        (err ? (parts.err ||= []) : parts).push(Buffer.from(chunk));
      }
      this.buf = i < 0 ? Buffer.alloc(0) : this.buf.subarray(i + 1);
      if (i >= 0) {
        if (err) {
          break;
        }
        err = true;
        continue;
      }
      if (this.closed) {
        throw new Error('The board was disconnected.');
      }
      await this.wait(onData ? Infinity : Date.now() + timeout);
    }
    await this.until('>', 3000);
    const err = Buffer.concat(parts.err || []).toString();
    if (err && !onData) {
      const e = new Error(err.trim().split('\n').pop());
      e.trace = err;
      throw e;
    }
    return { out: Buffer.concat(parts).toString(), err };
  }
  async sendCode(src) {
    if (this.paste !== false) {
      try {
        await this.sendPaste(src);
      } catch (e) {
        if (this.closed || !e.stalled) {
          throw e;
        } // nothing has run yet, so it is safe to start over in the simpler mode
        this.paste = false;
        this.port.write(Buffer.from('\x03'));
        await sleep(150);
        this.buf = Buffer.alloc(0);
        this.port.write(Buffer.from('\r\x01'));
        await this.until(RAW, 3000);
      }
    }
    if (this.paste === false) {
      for (let i = 0; i < src.length; i += 256) {
        this.port.write(src.subarray(i, i + 256));
        await sleep(10);
      }
      this.port.write(Buffer.from('\x04'));
      const ok = await this.take(2);
      if (ok.toString() !== 'OK') {
        throw new Error('The board rejected the code.');
      }
    }
  }
  async sendPaste(src) {
    this.port.write(Buffer.from('\x05A\x01'));
    const head = await this.take(2);
    if (!head.equals(PASTE_OK)) {
      // Not supported: "R\x00", or an old firmware echoing the raw REPL banner
      if (head[0] !== 0x52) {
        await this.until('>', 2000).catch(() => {});
      }
      this.paste = false;
      return;
    }
    this.paste = true;
    const win = (await this.take(2)).readUInt16LE(0);
    let room = win;
    for (let i = 0; i < src.length;) {
      while (room === 0 || this.buf.length) {
        const b = (
          await this.take(1, 2500).catch(e => {
            e.stalled = true;
            throw e;
          })
        )[0];
        if (b === 1) {
          room += win;
        } else if (b === 4) {
          this.port.write(Buffer.from('\x04'));
          return;
        } // board gave up, error follows
      }
      const n = Math.min(room, src.length - i, 256);
      this.port.write(src.subarray(i, i + n));
      i += n;
      room -= n;
    }
    this.port.write(Buffer.from('\x04'));
    await this.until('\x04', 10000);
  }

  // ---- things the IDE does ----
  async runScript(code, onData) {
    return this.session(
      async () => {
        this.running = true;
        this.emit('state');
        try {
          return await this.exec(code, { onData });
        } finally {
          this.running = false;
          this.emit('state');
        }
      },
      { soft: true },
    );
  }
  list(dir) {
    return this.session(async () => {
      const { out } = await this.exec(
        `import os\np=${py(dir)}\nfor n in os.listdir(p):\n s=os.stat((p if p!='/' else '')+'/'+n)\n print(s[0]&0x4000 and 1 or 0,s[6],n)\n`,
      );
      return out
        .split(/\r?\n/)
        .filter(Boolean)
        .map(l => {
          const m = /^(\d) (\d+) (.*)$/.exec(l);
          return m && { name: m[3], dir: m[1] === '1', size: +m[2] };
        })
        .filter(Boolean)
        .sort((a, b) => b.dir - a.dir || a.name.localeCompare(b.name));
    });
  }
  /** All files with their size, in one go. Leaves out what is mounted from elsewhere, such as an SD card. */
  walk() {
    return this.session(async () => {
      const { out } = await this.exec(
        `import os\ndef o(p):\n try:return os.statvfs(p)!=os.statvfs('/')\n except Exception:return 0\ndef w(d):\n for n in os.listdir(d or '/'):\n  p=d+'/'+n\n  try:s=os.stat(p)\n  except OSError:continue\n  if not s[0]&0x4000:print(s[6],p)\n  elif d or not o(p):w(p)\nw('')\n`,
        { timeout: 30000 },
      );
      return out
        .split(/\r?\n/)
        .map(l => /^(\d+) \/(.*)$/.exec(l))
        .filter(Boolean)
        .map(m => ({ rel: m[2], size: +m[1] }));
    });
  }
  /** Fingerprints of files, calculated on the board. One without that function, such as a SAMD21, sends the files instead. */
  async prints(paths, step = () => {}) {
    if (!paths.length) {
      return [];
    }
    const out = await this.session(async () => {
      const how = (
        await this.exec(
          `import binascii\nm=0\ntry:\n from hashlib import sha256 as S\n m=1\nexcept ImportError:\n if hasattr(binascii,'crc32'):m=2\nprint(m)\n`,
        )
      ).out.trim();
      if (how === '0') {
        return;
      }
      await this.exec(
        `def g(p):\n h=S() if m==1 else 0\n f=open(p,'rb')\n n=0\n while 1:\n  b=f.read(512)\n  if not b:break\n  n+=len(b)\n  if m==1:h.update(b)\n  else:h=binascii.crc32(b,h)\n f.close()\n print(n,binascii.hexlify(h.digest()).decode() if m==1 else '%08x'%(h&0xffffffff))\n`,
      );
      const list = [];
      for (const p of paths) {
        step(p);
        const [n, x] = (await this.exec(`g(${py(p)})`, { timeout: 60000 })).out.trim().split(' ');
        list.push({ size: +n, [how === '1' ? 'sha' : 'crc']: x });
      }
      await this.exec('del g,m');
      return list;
    });
    if (out) {
      return out;
    }
    const list = [];
    for (const p of paths) {
      step(p);
      list.push(print(await this.read(p)));
    }
    return list;
  }
  space() {
    return this.session(async () => {
      const { out } = await this.exec(
        `import os\ntry:\n s=os.statvfs('/');print(s[0]*s[3],s[0])\nexcept Exception:print(-1,4096)\n`,
      );
      const [free, block] = out.trim().split(' ').map(Number);
      return { free: free < 0 ? Infinity : free, block: block || 4096 };
    });
  }
  /** CircuitPython: true while only the computer may change the files, through the CIRCUITPY drive. */
  locked() {
    return this.session(
      async () =>
        (
          await this.exec(
            `try:\n import storage\n print(storage.getmount('/').readonly)\nexcept Exception:print(False)\n`,
          )
        ).out.trim() === 'True',
    );
  }
  stat(p) {
    return this.session(async () => {
      const { out } = await this.exec(
        `import os\ns=os.stat(${py(p)})\nprint(s[0]&0x4000 and 1 or 0,s[6])\n`,
      );
      const [d, n] = out.trim().split(' ').map(Number);
      return { dir: !!d, size: n };
    });
  }
  read(p) {
    return this.session(async () => {
      const { out } = await this.exec(
        `import binascii\nf=open(${py(p)},'rb')\nwhile 1:\n b=f.read(192)\n if not b:break\n print(binascii.hexlify(b).decode())\nf.close()\n`,
        { timeout: 30000 },
      );
      return Buffer.from(out.replace(/\s/g, ''), 'hex');
    });
  }
  /** Writes beside the old file and then swaps, so an unplugged cable cannot leave half a file. */
  write(p, data) {
    return this.session(async () => {
      const tmp = p + '.new';
      try {
        await this.exec(
          `import binascii,os\nf=open(${py(tmp)},'wb')\nw=lambda h:f.write(binascii.unhexlify(h)) and None\n`,
        );
        for (let i = 0; i < data.length; i += 512) {
          await this.exec(`w('${data.subarray(i, i + 512).toString('hex')}')`);
        }
        await this.exec(
          `f.close()\ntry:\n os.remove(${py(p)})\nexcept OSError:pass\nos.rename(${py(tmp)},${py(p)})\nn=os.stat(${py(p)})[6]\nif n!=${data.length}:raise OSError('size mismatch')\n`,
        );
      } catch (e) {
        if (/Read-only|EROFS|\b30\b/.test((e.trace || '') + e.message)) {
          throw new Error(
            'The board says its storage is read only. CircuitPython boards must be edited through their CIRCUITPY drive.',
          );
        }
        if (/ENOSPC|\b28\b/.test((e.trace || '') + e.message)) {
          throw new Error('The board is out of storage space.');
        }
        throw e;
      }
    });
  }
  remove(p) {
    return this.session(() =>
      this.exec(
        `import os\ndef r(p):\n if os.stat(p)[0]&0x4000:\n  for n in os.listdir(p):r(p+'/'+n)\n  os.rmdir(p)\n else:os.remove(p)\nr(${py(p)})\n`,
        { timeout: 30000 },
      ),
    );
  }
  mkdir(p) {
    return this.session(() => this.exec(`import os\nos.mkdir(${py(p)})\n`));
  }
  rename(a, b) {
    return this.session(() => this.exec(`import os\nos.rename(${py(a)},${py(b)})\n`));
  }
  info() {
    return this.session(async () => {
      const { out } = await this.exec(
        `import sys,os,gc\nu=os.uname() if hasattr(os,'uname') else None\nprint(sys.implementation.name,'.'.join(str(x) for x in sys.implementation.version[:3]))\nprint(u.machine if u else sys.platform)\ngc.collect()\nprint(gc.mem_free() if hasattr(gc,'mem_free') else 0)\ntry:\n s=os.statvfs('/');print(s[0]*s[3],s[0]*s[2])\nexcept Exception:print(0,0)\n`,
      );
      const [impl, machine, ram, disk] = out.trim().split(/\r?\n/);
      return { impl, machine, ram: +ram, free: +disk.split(' ')[0], total: +disk.split(' ')[1] };
    });
  }
  async reset() {
    // the board drops off USB while this runs, so no reply is expected
    await this.session(async () => {
      this.port.write(Buffer.from('import machine\nmachine.reset()\x04'));
      await sleep(200);
    }).catch(() => {});
  }
  async bootloader() {
    await this.session(async () => {
      this.port.write(Buffer.from('import machine\nmachine.bootloader()\x04'));
      await sleep(200);
    }).catch(() => {});
  }
}

/** A Python string literal that is safe for any file name. */
const py = s =>
  "'" +
  String(s).replace(/[\\'\x00-\x1f]/g, c => '\\x' + c.charCodeAt(0).toString(16).padStart(2, '0')) +
  "'";
module.exports = { Board, py };
