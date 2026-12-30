'use strict';
// SSH without VS Code dependencies, so that it can be tested on its own.
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { Client, utils } = require('ssh2');
const sshDir = path.join(os.homedir(), '.ssh');
const q = s => `'${String(s).replace(/'/g, `'\\''`)}'`;

/** Reads hosts from an OpenSSH config. First value wins, as in OpenSSH. Wildcard blocks supply defaults. */
function parseConfig(text) {
  const blocks = [];
  let cur = { patterns: ['*'], o: {} };
  blocks.push(cur);
  for (const raw of text.split(/\r?\n/)) {
    const m = /^\s*(\w+)(?:\s*=\s*|\s+)(.+?)\s*$/.exec(raw);
    if (!m || /^\s*#/.test(raw)) {
      continue;
    }
    const k = m[1].toLowerCase();
    const v = m[2].replace(/^"(.*)"$/, '$1');
    if (k === 'host') {
      blocks.push((cur = { patterns: v.split(/\s+/), o: {} }));
    } else if (k === 'match') {
      blocks.push((cur = { patterns: [], o: {} }));
    } else if (!(k in cur.o)) {
      cur.o[k] = v;
    }
  }
  const names = [
    ...new Set(
      blocks
        .slice(1)
        .flatMap(b => b.patterns)
        .filter(p => !/[*?!]/.test(p)),
    ),
  ];

  const hit = (p, n) =>
    new RegExp(
      '^' +
        p
          .replace(/[.+^${}()|[\]\\]/g, '\\$&')
          .replace(/\*/g, '.*')
          .replace(/\?/g, '.') +
        '$',
      'i',
    ).test(n);
  return names.map(name => {
    const o = {};
    for (const b of blocks) {
      if (
        b.patterns.some(p => p[0] !== '!' && hit(p, name)) &&
        !b.patterns.some(p => p[0] === '!' && hit(p.slice(1), name))
      ) {
        for (const [k, v] of Object.entries(b.o)) {
          if (!(k in o)) {
            o[k] = v;
          }
        }
      }
    }
    return {
      name,
      host: (o.hostname || name).replace(/%h/g, name),
      user: o.user,
      port: +(o.port || 22),
      key:
        o.identityfile && o.identityfile.replace(/^~/, os.homedir()).replace(/%d/g, os.homedir()),
      jump: o.proxyjump && o.proxyjump !== 'none' ? o.proxyjump : undefined,
    };
  });
}

const fingerprint = key =>
  'SHA256:' + crypto.createHash('sha256').update(key).digest('base64').replace(/=+$/, '');

class Session {
  /** ask: { password(label), passphrase(file), trust(fingerprint, changed), known, remember(fp) } */
  constructor(host, ask) {
    this.h = host;
    this.ask = ask;
    this.onclose = () => {};
  }
  async connect() {
    const h = this.h;
    const c = (this.client = new Client());
    if (h.jump) {
      throw new Error('ProxyJump hosts are not supported yet. Use the terminal for this host.');
    }
    const files = (
      h.key ? [h.key] : ['id_ed25519', 'id_ecdsa', 'id_rsa'].map(f => path.join(sshDir, f))
    ).filter(f => fs.existsSync(f));

    const agent =
      process.platform === 'win32' ? '\\\\.\\pipe\\openssh-ssh-agent' : process.env.SSH_AUTH_SOCK;

    const agentUp =
      agent &&
      (await new Promise(r => {
        const s = require('net').connect(agent);
        s.on('connect', () => {
          s.destroy();
          r(true);
        });
        s.on('error', () => r(false));
      }));

    const steps = [
      ...(agentUp ? [{ type: 'agent', agent }] : []),
      ...files.map(f => ({ type: 'key', f })),
      { type: 'password' },
      { type: 'password' },
      { type: 'password' },
    ];
    let tried = 0;
    let rejected;
    const sock = await new Promise((ok, no) => {
      // 10 s to reach the host, but no limit on typing a password
      const s = require('net').connect(h.port, h.host);
      s.setTimeout(10000, () => {
        s.destroy();
        no(nice(Object.assign(new Error(), { code: 'ETIMEDOUT' }), h));
      });
      s.once('connect', () => {
        s.setNoDelay(true);
        s.setTimeout(0);
        s.removeAllListeners('timeout');
        s.removeAllListeners('error');
        ok(s);
      }).once('error', e => no(nice(e, h)));
    });
    await new Promise((ok, no) => {
      c.on('ready', ok)
        .on('error', e => no(rejected || nice(e, h)))
        .on('close', () => {
          this.closed = true;
          this.sftpP = undefined;
          this.onclose();
          no(rejected || new Error(`${h.name} closed the connection.`));
        });
      c.on('keyboard-interactive', (n, i, l, prompts, done) => {
        Promise.all(
          prompts.map(p =>
            /password/i.test(p.prompt) && this.pw ? this.pw : this.ask.password(p.prompt),
          ),
        ).then(a => done(a.map(x => x || '')));
      });
      c.connect({
        sock,
        host: h.host,
        username: h.user,
        readyTimeout: 0,
        keepaliveInterval: 15000,
        keepaliveCountMax: 3,
        hostVerifier: (key, done) => {
          const fp = fingerprint(key);
          if (this.ask.known === fp) {
            return done(true);
          }
          this.ask.trust(fp, !!this.ask.known).then(y => {
            if (y) {
              this.ask.remember(fp);
            } else {
              rejected = new Error('Connection cancelled. The computer was not trusted.');
            }
            done(!!y);
          });
        },
        authHandler: (left, partial, next) => {
          (async () => {
            // ssh2 would take a returned promise for an answer
            for (; steps.length;) {
              const s = steps.shift();
              if (
                left &&
                !left.includes(s.type === 'password' ? 'password' : 'publickey') &&
                !(s.type === 'password' && left.includes('keyboard-interactive'))
              ) {
                continue;
              }
              if (s.type === 'agent') {
                return next({ type: 'agent', username: h.user, agent: s.agent });
              }
              if (s.type === 'key') {
                const data = fs.readFileSync(s.f);
                let pass;
                let k = utils.parseKey(data);
                if (k instanceof Error && /encrypted|passphrase/i.test(k.message)) {
                  pass = await this.ask.passphrase(s.f);
                  if (!pass) {
                    continue;
                  }
                  k = utils.parseKey(data, pass);
                }
                if (k instanceof Error) {
                  continue;
                }
                return next({ type: 'publickey', username: h.user, key: data, passphrase: pass });
              }
              const pw = await this.ask.password(
                tried++ ? 'Wrong password. Try again' : undefined,
                tried > 1,
              );
              if (!pw) {
                rejected = new Error('Connection cancelled.');
                return next(false);
              }
              this.pw = pw;
              if (left && !left.includes('password')) {
                return next({
                  type: 'keyboard-interactive',
                  username: h.user,
                  prompt: (n, i, l, p, done) => done(p.map(() => pw)),
                });
              }
              return next({ type: 'password', username: h.user, password: pw });
            }
            rejected = rejected || new Error(`${h.name} did not accept the login.`);
            next(false);
          })().catch(e => {
            rejected = e;
            next(false);
          });
        },
      });
    });
    return this;
  }
  exec(cmd, { pty, input, onData } = {}) {
    return new Promise((ok, no) =>
      this.client.exec(cmd, pty ? { pty } : {}, (e, s) => {
        if (e) {
          return no(e);
        }
        let out = '';
        let err = '';
        let code = 0;
        s.on('data', d => {
          out += d;
          onData && onData(d);
        });
        s.stderr.on('data', d => {
          err += d;
          onData && onData(d);
        });
        s.on('exit', c => {
          code = c;
        }).on('close', () => ok({ code, out, err }));
        if (input !== undefined) {
          s.end(input);
        }
      }),
    );
  }
  /** A command without a terminal. Its input ends when the connection does. */
  pipe(cmd) {
    return new Promise((ok, no) => this.client.exec(cmd, (e, s) => (e ? no(e) : ok(s))));
  }
  /** Reaches a socket file or a port on the other computer through this connection. */
  socket(p) {
    return new Promise((ok, no) =>
      this.client.openssh_forwardOutStreamLocal(p, (e, s) => (e ? no(e) : ok(s))),
    );
  }
  tcp(port) {
    return new Promise((ok, no) =>
      this.client.forwardOut('127.0.0.1', 0, '127.0.0.1', port, (e, s) =>
        e ? no(new Error(`Nothing answers on port ${port} of ${this.h.name}.`)) : ok(s),
      ),
    );
  }
  stream(cmd, dims) {
    return new Promise((ok, no) => {
      const pty = { term: 'xterm-256color', cols: dims?.columns || 100, rows: dims?.rows || 30 };
      const cb = (e, s) => (e ? no(e) : ok(s));
      cmd ? this.client.exec(cmd, { pty }, cb) : this.client.shell(pty, cb);
    });
  }
  sftp() {
    return (this.sftpP ||= new Promise((ok, no) =>
      this.client.sftp((e, s) => (e ? no(e) : ok(s))),
    ).catch(e => {
      this.sftpP = undefined;
      throw e;
    }));
  }
  async f(name, ...a) {
    const s = await this.sftp();
    return new Promise((ok, no) => s[name](...a, (e, r) => (e ? no(e) : ok(r))));
  }
  home() {
    return (this.homeP ||= this.f('realpath', '.'));
  }
  list(dir) {
    return this.f('readdir', dir).then(async l =>
      (
        await Promise.all(
          l.map(async x => {
            let a = x.attrs;
            if (a.isSymbolicLink()) {
              a = await this.f('stat', dir.replace(/\/$/, '') + '/' + x.filename).catch(() => a);
            }
            return { name: x.filename, dir: a.isDirectory(), size: a.size, mtime: a.mtime };
          }),
        )
      ).sort((a, b) => b.dir - a.dir || a.name.localeCompare(b.name)),
    );
  }
  read(p) {
    return this.f('readFile', p);
  }
  async write(p, data) {
    const old = await this.f('stat', p).catch(() => null);
    await this.f('writeFile', p, data, old ? { mode: old.mode & 0o7777 } : {});
  }
  mkdirp(p) {
    return this.exec(`mkdir -p ${q(p)}`).then(r => {
      if (r.code) {
        throw new Error(r.err.trim());
      }
    });
  }
  /** Sends a folder. Files whose size matches and that are not newer here are skipped. */
  async deploy(local, remote, ignore, onFile = () => {}) {
    let sent = 0;
    let skipped = 0;
    const jobs = [];
    const walk = async (l, r) => {
      await this.mkdirp(r);
      const there = new Map((await this.list(r)).map(x => [x.name, x]));
      for (const e of fs.readdirSync(l, { withFileTypes: true })) {
        if (ignore.includes(e.name)) {
          continue;
        }
        const lp = path.join(l, e.name);
        const rp = r + '/' + e.name;
        if (e.isDirectory()) {
          await walk(lp, rp);
          continue;
        }
        if (!e.isFile()) {
          continue;
        }
        const st = fs.statSync(lp);
        const o = there.get(e.name);
        const mt = Math.floor(st.mtimeMs / 1000);
        if (o && !o.dir && o.size === st.size && o.mtime >= mt) {
          skipped++;
          continue;
        }
        jobs.push([lp, rp, e.name, mt]);
      }
    };

    const send = async () => {
      for (let j; (j = jobs.shift());) {
        onFile(j[2]);
        await this.f('fastPut', j[0], j[1]);
        await this.f('utimes', j[1], j[3], j[3]).catch(() => {});
        sent++;
      }
    };
    await walk(local, remote);
    await Promise.all(Array.from({ length: 6 }, send));
    return { sent, skipped };
  }
  async addKey(pub) {
    const r = await this.exec(
      `umask 077; mkdir -p ~/.ssh && touch ~/.ssh/authorized_keys && { grep -qF ${q(pub.split(' ')[1])} ~/.ssh/authorized_keys || printf '%s\\n' ${q(pub.trim())} >> ~/.ssh/authorized_keys; }`,
    );
    if (r.code) {
      throw new Error(r.err.trim() || 'Could not add the key.');
    }
  }
  async stats() {
    const { out } = await this.exec(
      `cat /proc/device-tree/model 2>/dev/null | tr -d '\\0'; echo; uname -m; cat /sys/class/thermal/thermal_zone0/temp 2>/dev/null || echo; awk '/MemTotal/{t=$2}/MemAvailable/{a=$2}END{print t,a}' /proc/meminfo; awk '/^cpu /{print $2+$3+$4+$7+$8,$5+$6}' /proc/stat; sleep 0.4; awk '/^cpu /{print $2+$3+$4+$7+$8,$5+$6}' /proc/stat; df -Pk / | awk 'NR==2{print $2,$4}'; cut -d. -f1 /proc/uptime`,
    );

    const l = out.split('\n');
    const n = s => (s || '').split(' ').map(Number);
    const [t, a] = n(l[3]);
    const [b1, i1] = n(l[4]);
    const [b2, i2] = n(l[5]);
    const [dt, df] = n(l[6]);
    const busy = b2 - b1;
    const all = busy + i2 - i1;
    return {
      model: l[0].trim(),
      arch: l[1],
      temp: l[2] ? +l[2] / 1000 : null,
      ramUsed: (t - a) * 1024,
      ramTotal: t * 1024,
      cpu: all > 0 ? Math.round((busy / all) * 100) : 0,
      diskFree: df * 1024,
      diskTotal: dt * 1024,
      uptime: +l[7],
    };
  }
  end() {
    this.client && this.client.end();
  }
}

function nice(e, h) {
  if (e.code === 'ENOTFOUND' || e.code === 'EAI_AGAIN') {
    return new Error(
      `Could not find ${h.host}. Check the address and that you are on the same network.`,
    );
  }
  if (/ETIMEDOUT|EHOSTUNREACH|Timed out/i.test(e.code + e.message)) {
    return new Error(
      `${h.name} (${h.host}) did not answer. Check that it is on and on the same network.`,
    );
  }
  if (e.code === 'ECONNREFUSED') {
    return new Error(`${h.name} refused the connection. SSH may not be enabled on it.`);
  }
  return e;
}

/** Returns the public key line, creating an Ed25519 key only when there is none. */
function ensureKey(dir = sshDir) {
  for (const n of ['id_ed25519', 'id_ecdsa', 'id_rsa']) {
    if (fs.existsSync(path.join(dir, n + '.pub')) && fs.existsSync(path.join(dir, n))) {
      return { pub: fs.readFileSync(path.join(dir, n + '.pub'), 'utf8').trim(), created: false };
    }
  }
  const k = utils.generateKeyPairSync('ed25519', { comment: 'copper' });
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(dir, 'id_ed25519'), k.private, { mode: 0o600, flag: 'wx' });
  fs.writeFileSync(path.join(dir, 'id_ed25519.pub'), k.public + '\n');
  return { pub: k.public.trim(), created: true };
}

module.exports = { Session, parseConfig, ensureKey, fingerprint, q, sshDir };
