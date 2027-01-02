'use strict';
// The files of a connected board, reached the way that fits it: over the cable with MicroPython, and through the
// CIRCUITPY drive with CircuitPython, which does not let programs write while the computer can see that drive.
const fs = require('fs');
const path = require('path');

const B = require('./boards');
const { print, hidden } = require('./syncplan');

/** A path on a drive, which must stay on it. */
const at = (root, rel) => {
  const p = path.resolve(root, rel);
  if (!p.startsWith(path.resolve(root) + path.sep)) {
    throw new Error(`${rel} is not a name that Copper can use.`);
  }
  return p;
};

function drive(root) {
  return {
    kind: 'drive',
    root,
    async list() {
      const out = [];
      const walk = dir => {
        for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
          const rel = dir + e.name;
          if (hidden(rel)) {
            continue;
          }
          if (e.isDirectory()) {
            walk(rel + '/');
          } else if (e.isFile()) {
            out.push({ rel, size: fs.statSync(path.join(root, rel)).size });
          }
        }
      };
      walk('');
      return out;
    },
    prints: async rels => rels.map(rel => print(fs.readFileSync(at(root, rel)))),
    read: async rel => fs.readFileSync(at(root, rel)),
    async write(rel, data) {
      const p = at(root, rel);
      fs.mkdirSync(path.dirname(p), { recursive: true });
      const f = fs.openSync(p, 'w');
      try {
        fs.writeSync(f, data);
        fs.fsyncSync(f); // the board can be unplugged right after
      } finally {
        fs.closeSync(f);
      }
    },
    remove: async rel => fs.rmSync(at(root, rel)),
    async space() {
      const s = fs.statfsSync(root);
      return { free: s.bavail * s.bsize, block: s.bsize };
    },
  };
}

const cable = board => ({
  kind: 'cable',
  list: async () => (await board.walk()).filter(f => !hidden(f.rel)),
  prints: (rels, step) =>
    board.prints(
      rels.map(r => '/' + r),
      step,
    ),
  read: rel => board.read('/' + rel),
  async write(rel, data) {
    let d = '';
    for (const x of rel.split('/').slice(0, -1)) {
      d += '/' + x;
      await board.mkdir(d).catch(() => {}); // already there
    }
    await board.write('/' + rel, data);
  },
  remove: rel => board.remove('/' + rel),
  space: () => board.space(),
});

/** c is an open connection of boards.js. */
async function store(c) {
  const i = (c.about ||= await c.board.info());
  if (i.impl && i.impl.startsWith('circuitpython')) {
    const serial = ((B.ports.find(p => p.path === c.port) || {}).serial || '').toLowerCase();
    const found = (await B.drives(r => fs.existsSync(path.join(r, 'boot_out.txt')))).filter(r => {
      // the same number is in the file and in the USB name of the board
      const id = (/UID:\s*(\w+)/i.exec(fs.readFileSync(path.join(r, 'boot_out.txt'), 'utf8')) ||
        [])[1];
      return !id || !serial || id.toLowerCase() === serial;
    });
    if (found.length === 1) {
      return drive(found[0]);
    }
    const s = cable(c.board);
    s.locked = await c.board.locked();
    return s;
  }
  return cable(c.board);
}

module.exports = { store, drive, cable };
