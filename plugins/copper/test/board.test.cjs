const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const assert = require('assert');
const { Board } = require('../src/board.js');

async function go(env) {
  const c = spawn('node', [__dirname + '/mpboard.mjs'], {
    env: { ...process.env, ...env },
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  const port = new EventEmitter();
  port.write = b => c.stdin.write(b);
  port.close = cb => {
    c.kill();
    cb();
  };
  c.stdout.on('data', d => port.emit('data', d));
  c.on('exit', () => port.emit('close'));
  await new Promise(r => port.once('data', r));
  const b = new Board(port, 'fake');
  let term = '';
  b.on('data', d => (term += d));
  console.log(await b.info());
  const data = Buffer.from(Array.from({ length: 3000 }, (_, i) => (i * 7) % 256));
  await b.write("/tmp/a file's.bin", data);
  assert(data.equals(await b.read("/tmp/a file's.bin")));
  await b.write("/tmp/a file's.bin", Buffer.from('short'));
  assert.equal(String(await b.read("/tmp/a file's.bin")), 'short');
  await b.write('/tmp/empty.py', Buffer.alloc(0));
  assert.equal((await b.read('/tmp/empty.py')).length, 0);
  await b.mkdir('/tmp/lib');
  await b.write('/tmp/lib/x.py', Buffer.from('X=1\n'));
  console.log(await b.list('/tmp'));
  assert.deepEqual(await b.stat('/tmp/lib'), { dir: true, size: (await b.stat('/tmp/lib')).size });
  await b.rename('/tmp/empty.py', '/tmp/e2.py');
  await b.remove('/tmp/lib');
  assert.deepEqual(
    (await b.list('/tmp')).map(x => x.name),
    ["a file's.bin", 'e2.py'],
  );
  let live = '';
  const r = await b.runScript(
    'for i in range(3):\n print("t",i)\nprint("π ok")\n1/0\n' + '# pad\n'.repeat(200),
    d => (live += d),
  );
  assert(/t 2/.test(live) && /ZeroDivisionError/.test(r.err), live + r.err);
  await assert.rejects(b.list('/nope'), /OSError/);
  assert.equal(b.running, false);
  term = '';
  b.send('6*7\r');
  await new Promise(r => setTimeout(r, 200));
  assert(/42/.test(term), term);
  await b.close();
  console.log('ok paste=' + b.paste);
}

(async () => {
  await go({});
  await go({ NOPASTE: '1' });
})().catch(e => {
  console.error(e);
  process.exit(1);
});
