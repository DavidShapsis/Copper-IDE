'use strict';
// Decides what a sync between a folder and a board has to do. No editor and no board in here, so it can be tested alone.
const crypto = require('crypto');

/** What a program on a board uses. Other files are in the list too, but without a tick. */
const TYPES = /\.(py|mpy|txt|json|csv|html?|css|js|toml|cfg|ini|bin|bmp|pbm|pgm|fon|raw|wav|dat)$/i;
const NOT =
  /^(readme|license|licence|changelog|requirements|notes?)\b|^(pyproject\.toml|setup\.(py|cfg)|package(-lock)?\.json|platformio\.ini|wokwi\.toml|diagram\.json|compile_commands\.json)$/i;
const MOST = 262144;
const START = /^(boot|main|code)\.py$/;
/** Files that a board or a computer makes for itself. */
const SYSTEM =
  /^(\.|boot_out\.txt$|System Volume Information$|__pycache__$)|^sd\/placeholder\.txt$/;

const name = rel => rel.split('/').pop();
const hidden = rel => SYSTEM.test(rel) || rel.split('/').some(x => SYSTEM.test(x));
const useful = (rel, size) => TYPES.test(rel) && !NOT.test(name(rel)) && size <= MOST;

const table = Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) {
    n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  }
  return n >>> 0;
});
const crc32 = data => {
  let c = 0xffffffff;
  for (const b of data) {
    c = table[(c ^ b) & 255] ^ (c >>> 8);
  }
  return ((c ^ 0xffffffff) >>> 0).toString(16).padStart(8, '0');
};
/** The fingerprint of a file. Small boards only know the short one. */
const print = data => ({
  size: data.length,
  sha: crypto.createHash('sha256').update(data).digest('hex'),
  crc: crc32(data),
});
const equal = (a, b) =>
  !!a &&
  !!b &&
  a.size === b.size &&
  (a.sha && b.sha ? a.sha === b.sha : !!a.crc && a.crc === b.crc);

/**
 * mine and theirs: [{ rel, size, sha, crc }] of the folder and the board. last: what both had after the last sync.
 * Gives [{ rel, state, by, tick, size }]: state is same, new (only in the folder), board (only there) or changed.
 */
function plan(mine, theirs, last = {}, ticks = {}) {
  const there = new Map(theirs.map(f => [f.rel, f]));
  const out = [];
  for (const f of mine) {
    const b = there.get(f.rel);
    there.delete(f.rel);
    const old = last[f.rel];
    if (!b) {
      const usual = useful(f.rel, f.size);
      const kept = START.test(f.rel) ? undefined : ticks[f.rel];
      out.push({ rel: f.rel, state: 'new', size: f.size, usual, tick: kept ?? usual });
    } else if (equal(f, b)) {
      out.push({ rel: f.rel, state: 'same', size: f.size });
    } else {
      // the side that is no longer as after the last sync is the one that was edited
      const here = old && !equal(f, old);
      const far = old && !equal(b, old);
      const by = !old ? '' : here && far ? 'both' : far ? 'board' : 'folder';
      out.push({ rel: f.rel, state: 'changed', by, size: f.size, there: b.size, tick: !far });
    }
  }
  for (const b of there.values()) {
    out.push({ rel: b.rel, state: 'board', size: b.size, gone: !!last[b.rel], tick: false });
  }
  return out.sort((a, b) => a.rel.localeCompare(b.rel, 'en', { numeric: true }));
}

/** Programs that start by themselves go last, so that a pulled cable leaves the old one with all it needs. */
const order = list => [...list].sort((a, b) => START.test(a) - START.test(b));

/** About how much more room the board needs. It stores whole blocks, and a new copy before the old one goes. */
function room(list, block = 4096) {
  const blocks = n => Math.ceil(Math.max(n, 1) / block) * block;
  const more = list.reduce(
    (a, f) => a + blocks(f.size) - (f.there === undefined ? 0 : blocks(f.there)),
    0,
  );
  const spare = list.reduce((a, f) => Math.max(a, f.there === undefined ? 0 : blocks(f.there)), 0);
  return more + spare;
}

module.exports = { START, plan, print, equal, useful, hidden, order, room, crc32, MOST };
