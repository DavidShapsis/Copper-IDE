// Reads G-code from slicers and CAM programs into line segments. Handles G0 to G3, G20/G21, G90/G91, G92 and M82/M83.
const COLORS = {
  outer: ['Outer wall', '#e09a5b'],
  inner: ['Inner wall', '#d9c44a'],
  solid: ['Top, bottom and solid', '#6fb585'],
  infill: ['Infill', '#4fb3a5'],
  support: ['Support', '#a98bd6'],
  skirt: ['Skirt and brim', '#8a9b96'],
  bridge: ['Bridge and overhang', '#d9705f'],
  other: ['Other', '#c9d2ce'],
  cut: ['Cutting', '#e09a5b'],
};

const kind = s =>
  /support/i.test(s)
    ? 'support'
    : /skirt|brim|prime|purge|wipe tower/i.test(s)
      ? 'skirt'
      : /bridge|overhang/i.test(s)
        ? 'bridge'
        : /external|outer/i.test(s)
          ? 'outer'
          : /inner|perimeter/i.test(s)
            ? 'inner'
            : /solid|skin|top|bottom|surface|ironing/i.test(s)
              ? 'solid'
              : /fill|infill/i.test(s)
                ? 'infill'
                : 'other';

const rgb = h =>
  [1, 3, 5].map(i => Math.round(255 * (parseInt(h.slice(i, i + 2), 16) / 255) ** 2.2)); // the drawing library expects linear light

class Grow {
  constructor(T, n) {
    this.T = T;
    this.a = new T(n);
    this.n = 0;
  }
  push6(a, b, c, d, e, f) {
    if (this.n + 6 > this.a.length) {
      const x = new this.T(this.a.length * 2);
      x.set(this.a);
      this.a = x;
    }
    const i = this.n;
    const x = this.a;
    x[i] = a;
    x[i + 1] = b;
    x[i + 2] = c;
    x[i + 3] = d;
    x[i + 4] = e;
    x[i + 5] = f;
    this.n += 6;
  }
  done() {
    return this.a.slice(0, this.n);
  }
}

const clock = s => {
  s = Math.round(s);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h} h ${m} min` : m ? `${m} min` : `${s} s`;
};
export function parse(text) {
  const P = new Grow(Float32Array, 1 << 16);
  const C = new Grow(Uint8Array, 1 << 16);
  const T = new Grow(Float32Array, 1 << 14);
  const print = /^[^;(\n]*\bG[123]\b[^;(\n]*E-?\.?\d/im.test(text);
  const used = new Set();
  const steps = [];
  let x = 0;
  let y = 0;
  let z = 0;
  let e = 0;
  let f = 0;
  let abs = true;
  let eabs = true;
  let unit = 1;
  let mode = 0;
  let type = print ? 'other' : 'cut';
  let col = rgb(COLORS[type][1]);
  let layerZ = null;
  let time = 0;
  let filament = 0;
  let moves = 0;
  let slicerTime = '';
  let ox = 0;
  let oy = 0;
  let oz = 0;
  let eMax = 0;
  let eDone = 0;
  const mark = h => {
    steps.push({ p: P.n / 3, t: T.n / 3, z: h });
  };

  const seg = (nx, ny, nz, cut) => {
    if (cut) {
      P.push6(x, y, z, nx, ny, nz);
      C.push6(col[0], col[1], col[2], col[0], col[1], col[2]);
      used.add(type);
    } else {
      T.push6(x, y, z, nx, ny, nz);
    }
    if (f) {
      time += (Math.hypot(nx - x, ny - y, nz - z) / f) * 60;
    }
    x = nx;
    y = ny;
    z = nz;
  };
  for (let i = 0, end; i < text.length; i = end + 1) {
    end = text.indexOf('\n', i);
    if (end < 0) {
      end = text.length;
    }
    let line = text.slice(i, end);
    const sc = line.indexOf(';');
    if (sc >= 0) {
      const c = line.slice(sc + 1);
      let m;
      if ((m = /^\s*(?:TYPE|FEATURE)\s*:\s*(.+)/i.exec(c))) {
        type = kind(m[1]);
        col = rgb(COLORS[type][1]);
      } else if (
        !slicerTime &&
        (m =
          /estimated printing time[^=]*=\s*([\dhdms ]+)/i.exec(c) ||
          /total estimated time:\s*([\dhdms ]+)/i.exec(c))
      ) {
        slicerTime = m[1]
          .trim()
          .replace(/(\d+)([dhms])/g, '$1 $2')
          .replace(/\bm\b/g, 'min');
      } else if (!slicerTime && (m = /^\s*TIME:(\d+)/.exec(c))) {
        slicerTime = clock(+m[1]);
      }
      line = line.slice(0, sc);
    }
    if (line.includes('(')) {
      line = line.replace(/\([^)]*\)/g, '');
    }
    if (!line.trim()) {
      continue;
    }
    let v = {};
    let g = [];
    let ms = -1;
    const re = /([A-Za-z])\s*([-+]?(?:\d+\.?\d*|\.\d+))/g;
    let m;
    while ((m = re.exec(line))) {
      const k = m[1].toUpperCase();
      const n = +m[2];
      if (k === 'G') {
        g.push(n);
      } else if (k === 'M') {
        ms = n;
      } else {
        v[k] = n;
      }
    }
    if (ms === 82) {
      eabs = true;
    } else if (ms === 83) {
      eabs = false;
    }
    if (ms >= 0 && !g.length) {
      continue;
    }
    let set = false;
    let home = false;
    for (const n of g) {
      if (n >= 0 && n <= 3 && Number.isInteger(n)) {
        mode = n;
      } else if (n === 20) {
        unit = 25.4;
      } else if (n === 21) {
        unit = 1;
      } else if (n === 90) {
        abs = true;
        eabs = true;
      } else if (n === 91) {
        abs = false;
        eabs = false;
      } else if (n === 92) {
        set = true;
      } else if (
        n === 28 ||
        n === 53 ||
        n === 4 ||
        n === 29 ||
        n === 30 ||
        n >= 100 ||
        (n >= 10 && n < 18)
      ) {
        home = true;
      }
    }
    if (set) {
      if ('X' in v) {
        ox = x - v.X * unit;
      }
      if ('Y' in v) {
        oy = y - v.Y * unit;
      }
      if ('Z' in v) {
        oz = z - v.Z * unit;
      }
      if ('E' in v) {
        eDone += 0;
        e = v.E * unit;
      }
      continue;
    }
    if (home) {
      continue;
    }
    if ('F' in v) {
      f = v.F * unit;
    }
    if (!(
      'X' in v ||
      'Y' in v ||
      'Z' in v ||
      'E' in v ||
      ((mode === 2 || mode === 3) && ('I' in v || 'J' in v))
    )) {
      continue;
    }
    if (/^\s*T\d/i.test(line)) {
      continue;
    }
    const nx = 'X' in v ? (abs ? v.X * unit + ox : x + v.X * unit) : x;
    const ny = 'Y' in v ? (abs ? v.Y * unit + oy : y + v.Y * unit) : y;
    const nz = 'Z' in v ? (abs ? v.Z * unit + oz : z + v.Z * unit) : z;
    let de = 0;
    if ('E' in v) {
      de = eabs ? v.E * unit - e : v.E * unit;
      e = eabs ? v.E * unit : e + v.E * unit;
      filament += de;
      eMax = Math.max(eMax, filament);
    }
    const cut = print
      ? (de > 0 && mode !== 0) || (de > 0 && mode === 0 && (nx !== x || ny !== y))
      : mode !== 0;
    const arc = mode === 2 || mode === 3;
    if (nx === x && ny === y && nz === z && !arc) {
      continue;
    }
    moves++;
    if (
      print &&
      cut &&
      (nx !== x || ny !== y) &&
      (layerZ === null || Math.abs(nz - layerZ) > 1e-4)
    ) {
      if (layerZ !== null) {
        mark(layerZ);
      }
      layerZ = nz;
    }
    if (arc && ('I' in v || 'J' in v || 'R' in v)) {
      let cx;
      let cy;
      if ('R' in v) {
        const r = v.R * unit;
        const dx = nx - x;
        const dy = ny - y;
        const d = Math.hypot(dx, dy) || 1e-9;
        const h = Math.sqrt(Math.max(0, r * r - (d * d) / 4)) * ((mode === 2) !== r < 0 ? 1 : -1);
        cx = x + dx / 2 + (h * dy) / d;
        cy = y + dy / 2 - (h * dx) / d;
      } else {
        cx = x + (v.I || 0) * unit;
        cy = y + (v.J || 0) * unit;
      }
      const r = Math.hypot(x - cx, y - cy);
      const a0 = Math.atan2(y - cy, x - cx);
      let da = Math.atan2(ny - cy, nx - cx) - a0;
      if (mode === 2 && da >= -1e-9) {
        da -= 2 * Math.PI;
      }
      if (mode === 3 && da <= 1e-9) {
        da += 2 * Math.PI;
      }
      const n = Math.max(
        2,
        Math.min(
          180,
          Math.ceil(
            Math.abs(da) /
              Math.max(0.05, Math.acos(Math.max(-1, 1 - 0.02 / Math.max(r, 0.02))) * 2),
          ),
        ),
      );
      const z0 = z;
      for (let k = 1; k < n; k++) {
        seg(
          cx + r * Math.cos(a0 + (da * k) / n),
          cy + r * Math.sin(a0 + (da * k) / n),
          z0 + ((nz - z0) * k) / n,
          cut,
        );
      }
      seg(nx, ny, nz, cut);
    } else {
      seg(nx, ny, nz, cut);
    }
    if (!print) {
      mark(z);
    }
  }
  if (print) {
    if (layerZ !== null) {
      mark(layerZ);
    }
  } else if (moves) {
    mark(z);
  }
  if (!print && steps.length > 5000) {
    const k = Math.ceil(steps.length / 5000);
    const last = steps.at(-1);
    const some = steps.filter((_, i) => i % k === k - 1);
    if (some.at(-1) !== last) {
      some.push(last);
    }
    steps.splice(0, steps.length, ...some);
  }
  if (steps.length) {
    const l = steps.at(-1);
    l.p = P.n / 3;
    l.t = T.n / 3;
  }
  if (print) {
    used.delete('cut');
  }
  const points = P.done();
  const travel = T.done();
  const facts = [
    [print ? 'Layers' : 'Moves', (print ? steps.length : moves).toLocaleString('en-US')],
  ];
  if (print) {
    facts.push(['Filament', `${(eMax / 1000).toFixed(2)} m`]);
  }
  if (slicerTime) {
    facts.push(['Time from the slicer', slicerTime]);
  } else if (time) {
    facts.push(['Time', `at least ${clock(time)}`]);
  }
  return {
    print,
    points: points.length ? points : travel,
    colors: points.length ? C.done() : new Uint8Array(travel.length).fill(90),
    travel,
    steps,
    facts,
    legend: [...used].map(k => COLORS[k]),
  };
}
