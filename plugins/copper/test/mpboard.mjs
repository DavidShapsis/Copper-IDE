// A fake USB board on stdio: real MicroPython (WebAssembly) behind the raw REPL. Raw paste flow control and soft reset are done here.
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const { loadMicroPython } = await import(pathToFileURL(process.env.MPY).href);
let first = [],
  mute = false;
const mp = await loadMicroPython({
  stdout: c => {
    if (!mute) process.stdout.write(Buffer.from(c));
  },
  linebuffer: false,
});
mp.replInit();
let raw = false,
  paste = null,
  tail = [];
const feed = b => mp.replProcessChar(b);
process.stdin.on('data', d => {
  for (const b of d) {
    if (paste) {
      if (b === 4) {
        process.stdout.write('\x04');
        const src = paste;
        paste = null; // hide the "OK" that normal raw mode prints
        let skip = 2;
        const w = process.stdout.write.bind(process.stdout);
        process.stdout.write = x => {
          x = Buffer.from(x);
          if (skip) {
            const n = Math.min(skip, x.length);
            x = x.subarray(n);
            skip -= n;
          }
          return w(x);
        };
        for (const c of src) feed(c);
        feed(4);
        process.stdout.write = w;
        w('');
      } else {
        paste.push(b);
        if (paste.length % 128 === 0) process.stdout.write('\x01');
      }
      continue;
    }
    tail.push(b);
    if (tail.length > 3) tail.shift();
    if (raw && tail.join() === '5,65,1' && !process.env.NOPASTE) {
      process.stdout.write('R\x01\x80\x00');
      paste = [];
      tail = [];
      continue;
    }
    if (raw && (b === 5 || (b === 65 && tail.at(-2) === 5))) {
      if (b === 5) continue;
      continue;
    }
    if (raw && b === 1 && tail.at(-2) === 65) {
      process.stdout.write('R\x00');
      tail = [];
      continue;
    }
    if (raw && b === 4 && raw === 'empty') {
      process.stdout.write('OK\r\nMPY: soft reboot\r\nraw REPL; CTRL-B to exit\r\n>');
      continue;
    }
    if (b === 1) raw = 'empty';
    else if (b === 2) raw = false;
    else if (raw && b === 4) raw = 'empty';
    else if (raw && b !== 3 && b !== 13) raw = 'typing';
    feed(b);
  }
});
