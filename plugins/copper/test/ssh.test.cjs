const { Server, utils } = require('ssh2');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const cp = require('child_process');
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'bssh'));
process.env.HOME = path.join(T, 'client');
fs.mkdirSync(process.env.HOME);
const remote = path.join(T, 'remote');
fs.mkdirSync(remote);
const { Session, parseConfig, ensureKey, q } = require('../src/ssh.js');
const { STATUS_CODE: SC, OPEN_MODE } = utils.sftp;
const hostKey = utils.generateKeyPairSync('ed25519').private;
delete process.env.SSH_AUTH_SOCK;
const A = s => ({
  mode: s.mode,
  uid: 0,
  gid: 0,
  size: s.size,
  atime: (s.atimeMs / 1000) | 0,
  mtime: (s.mtimeMs / 1000) | 0,
});

const srv = new Server({ hostKeys: [hostKey] }, c => {
  c.on('error', () => {});
  c.on('authentication', x => {
    if (x.method === 'password' && x.password === 'raspberry') {
      return x.accept();
    }
    if (x.method === 'publickey') {
      const f = path.join(remote, '.ssh/authorized_keys');
      const ok =
        fs.existsSync(f) && fs.readFileSync(f, 'utf8').includes(x.key.data.toString('base64'));
      if (ok) {
        return x.accept();
      }
    }
    x.reject(['password', 'publickey']);
  }).on('ready', () =>
    c.on('session', a => {
      const s = a();
      s.on('pty', a => a && a());
      s.on('exec', (a, r, i) => {
        const ch = a();
        const p = cp.spawn('sh', ['-c', i.command], {
          cwd: remote,
          env: { ...process.env, HOME: remote },
        });
        ch.pipe(p.stdin);
        p.stdout.on('data', d => ch.write(d));
        p.stderr.on('data', d => ch.stderr.write(d));
        p.on('close', c => {
          ch.exit(c || 0);
          ch.end();
        });
      });
      s.on('sftp', a => {
        const f = a();
        const H = new Map();
        let n = 0;
        const abs = p => path.resolve(remote, p);
        const st = (id, e) =>
          f.status(id, e ? (e.code === 'ENOENT' ? SC.NO_SUCH_FILE : SC.FAILURE) : SC.OK);

        const h = v => {
          const b = Buffer.alloc(4);
          b.writeUInt32BE(++n);
          H.set(n, v);
          return b;
        };
        const g = b => H.get(b.readUInt32BE(0));

        const T = (id, fn) => {
          try {
            fn();
          } catch (e) {
            st(id, e);
          }
        };
        f.on('REALPATH', (id, p) => f.name(id, [{ filename: abs(p), longname: '', attrs: {} }]))
          .on('OPENDIR', (id, p) =>
            T(id, () =>
              f.handle(
                id,
                h({
                  d: fs.readdirSync(abs(p)).map(x => ({
                    filename: x,
                    longname: x,
                    attrs: A(fs.lstatSync(path.join(abs(p), x))),
                  })),
                }),
              ),
            ),
          )
          .on('READDIR', (id, b) => {
            const x = g(b);
            if (x.done) {
              return f.status(id, SC.EOF);
            }
            x.done = 1;
            f.name(id, x.d);
          })
          .on('STAT', (id, p) => T(id, () => f.attrs(id, A(fs.statSync(abs(p))))))
          .on('LSTAT', (id, p) => T(id, () => f.attrs(id, A(fs.lstatSync(abs(p))))))
          .on('OPEN', (id, p, fl, at) =>
            T(id, () =>
              f.handle(id, h({ fd: fs.openSync(abs(p), utils.sftp.flagsToString(fl), at.mode) })),
            ),
          )
          .on('FSTAT', (id, b) => f.attrs(id, A(fs.fstatSync(g(b).fd))))
          .on('READ', (id, b, o, l) => {
            const x = Buffer.alloc(l);
            const r = fs.readSync(g(b).fd, x, 0, l, o);
            r ? f.data(id, x.subarray(0, r)) : f.status(id, SC.EOF);
          })
          .on('WRITE', (id, b, o, d) => {
            fs.writeSync(g(b).fd, d, 0, d.length, o);
            st(id);
          })
          .on('CLOSE', (id, b) => {
            const x = g(b);
            if (x.fd) {
              fs.closeSync(x.fd);
            }
            st(id);
          })
          .on('SETSTAT', (id, p, a) =>
            T(id, () => {
              if (a.mtime) {
                fs.utimesSync(abs(p), a.atime, a.mtime);
              }
              if (a.mode) {
                fs.chmodSync(abs(p), a.mode);
              }
              st(id);
            }),
          )
          .on('FSETSTAT', (id, b, a) => {
            if (a.mode) {
              fs.fchmodSync(g(b).fd, a.mode);
            }
            st(id);
          });
      });
    }),
  );
});
srv.listen(0, '127.0.0.1', async () => {
  try {
    const port = srv.address().port;
    const hosts = parseConfig(
      `# mine\nHost pi5\n  HostName 192.168.1.5\n  User pi\nHost *.lab !x.lab\n Port 2222\nHost zero a.lab\n  HostName=127.0.0.1\nHost *\n  User david\n  IdentityFile ~/.ssh/k\n`,
    );
    assert.deepEqual(
      hosts.map(h => [h.name, h.host, h.user, h.port]),
      [
        ['pi5', '192.168.1.5', 'pi', 22],
        ['zero', '127.0.0.1', 'david', 22],
        ['a.lab', '127.0.0.1', 'david', 2222],
      ],
    );
    let asked = 0;
    let fp;
    const ask = {
      password: async again => {
        asked++;
        return again ? 'raspberry' : 'wrong';
      },
      passphrase: async () => 0,
      trust: async (f, ch) => !ch,
      get known() {
        return fp;
      },
      remember: x => (fp = x),
    };
    const h = { name: 'zero', host: '127.0.0.1', port, user: 'pi' };
    const s = await new Session(h, ask).connect();
    assert.equal(asked, 2);
    assert(fp.startsWith('SHA256:'));
    const src = path.join(T, 'my proj');
    fs.mkdirSync(src + '/lib', { recursive: true });
    fs.mkdirSync(src + '/.git');
    fs.writeFileSync(src + '/main.py', 'print("hi")');
    fs.writeFileSync(src + '/lib/a.bin', Buffer.alloc(200000, 7));
    fs.writeFileSync(src + '/.git/x', '');
    const dst = (await s.home()) + "/it's here";
    assert.deepEqual(await s.deploy(src, dst, ['.git']), { sent: 2, skipped: 0 });
    assert.deepEqual(await s.deploy(src, dst, ['.git']), { sent: 0, skipped: 2 });
    assert.equal(fs.readFileSync(dst + '/lib/a.bin').length, 200000);
    assert.deepEqual(
      (await s.list(dst)).map(x => x.name),
      ['lib', 'main.py'],
    );
    fs.chmodSync(dst + '/main.py', 0o755);
    await s.write(dst + '/main.py', Buffer.from('print("new")'));
    assert.equal(String(await s.read(dst + '/main.py')), 'print("new")');
    assert.equal(fs.statSync(dst + '/main.py').mode & 0o777, 0o755);
    assert.equal((await s.exec(`cd ${q(dst)} && python3 -u main.py`)).out, 'new\n');
    console.log(await s.stats());
    const k = ensureKey(path.join(process.env.HOME, '.ssh'));
    assert(k.created && !ensureKey(path.join(process.env.HOME, '.ssh')).created);
    await s.addKey(k.pub);
    await s.addKey(k.pub);
    assert.equal(
      fs
        .readFileSync(remote + '/.ssh/authorized_keys', 'utf8')
        .trim()
        .split('\n').length,
      1,
    );
    s.end();
    asked = 0;
    const s2 = await new Session(
      { ...h, key: path.join(process.env.HOME, '.ssh/id_ed25519') },
      ask,
    ).connect();
    assert.equal(asked, 0);
    s2.end();
    fs.rmSync(remote + '/.ssh/authorized_keys');
    fp = 'SHA256:other';
    await assert.rejects(new Session(h, ask).connect(), /not trusted/);
    await assert.rejects(new Session({ ...h, port: 1 }, ask).connect(), /refused/);
    await assert.rejects(
      new Session(h, {
        ...ask,
        known: undefined,
        trust: async () => true,
        password: async () => undefined,
      }).connect(),
      /cancelled/,
    );
    console.log('ssh ok');
    process.exit(0);
  } catch (e) {
    console.error(e);
    process.exit(1);
  }
});
