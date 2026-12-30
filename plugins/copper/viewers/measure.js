// Finds what can be measured in a triangle mesh (corners, straight and round edges, flat and round faces) and measures between two of them.
// Plain numbers only, so it can be tested without a screen. Points are [x, y, z] in the units of the model.
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const len = a => Math.hypot(a[0], a[1], a[2]);
export const unit = a => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const FLAT = Math.cos((0.2 * Math.PI) / 180);
const SHARP = Math.cos((25 * Math.PI) / 180);

/** Circle through many points that lie in one plane. Least squares, so tiny rounding in the file does not matter. */
export function circle(points, normal) {
  const c0 = mul(points.reduce(add, [0, 0, 0]), 1 / points.length);
  const u = unit(cross(Math.abs(normal[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0], normal));
  const v = cross(normal, u);
  let sx = 0;
  let sy = 0;
  let xx = 0;
  let yy = 0;
  let xy = 0;
  let xz = 0;
  let yz = 0;
  let zz = 0;
  const n = points.length;
  const q = points.map(p => {
    const d = sub(p, c0);
    return [dot(d, u), dot(d, v)];
  });
  for (const [x, y] of q) {
    const z = x * x + y * y;
    sx += x;
    sy += y;
    xx += x * x;
    yy += y * y;
    xy += x * y;
    xz += x * z;
    yz += y * z;
    zz += z;
  }
  const a = xx - (sx * sx) / n;
  const b = xy - (sx * sy) / n;
  const c = yy - (sy * sy) / n;
  const d = (xz - (sx * zz) / n) / 2;
  const e = (yz - (sy * zz) / n) / 2;
  const det = a * c - b * b;
  if (Math.abs(det) < 1e-12 * (a + c) ** 2 || !(a + c)) {
    return;
  }
  const cx = (d * c - b * e) / det;
  const cy = (a * e - b * d) / det;
  const r = Math.sqrt((zz - 2 * cx * sx - 2 * cy * sy) / n + cx * cx + cy * cy);
  let worst = 0;
  for (const [x, y] of q) {
    worst = Math.max(worst, Math.abs(Math.hypot(x - cx, y - cy) - r));
  }
  const angles = q.map(([x, y]) => Math.atan2(y - cy, x - cx)).sort((m, k) => m - k);
  let gap = angles[0] + 2 * Math.PI - angles.at(-1);
  for (let i = 1; i < angles.length; i++) {
    gap = Math.max(gap, angles[i] - angles[i - 1]);
  }
  return { c: add(c0, add(mul(u, cx), mul(v, cy))), r, worst, span: 2 * Math.PI - gap };
}

/** Direction that is most at right angles to all normals: the axis of a cylinder. */
function axisOf(normals, weights) {
  const m = [0, 0, 0, 0, 0, 0];
  normals.forEach((n, i) => {
    const w = weights[i];
    m[0] += w * n[0] * n[0];
    m[1] += w * n[0] * n[1];
    m[2] += w * n[0] * n[2];
    m[3] += w * n[1] * n[1];
    m[4] += w * n[1] * n[2];
    m[5] += w * n[2] * n[2];
  });
  let A = [
    [m[0], m[1], m[2]],
    [m[1], m[3], m[4]],
    [m[2], m[4], m[5]],
  ];
  let V = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
  for (let s = 0; s < 40; s++) {
    let p = 0;
    let q = 1;
    if (Math.abs(A[0][2]) > Math.abs(A[p][q])) {
      q = 2;
    }
    if (Math.abs(A[1][2]) > Math.abs(A[p][q])) {
      p = 1;
      q = 2;
    }
    if (Math.abs(A[p][q]) < 1e-15) {
      break;
    }
    const t = 0.5 * Math.atan2(2 * A[p][q], A[q][q] - A[p][p]);
    const c = Math.cos(t);
    const z = Math.sin(t);
    for (let k = 0; k < 3; k++) {
      const x = A[k][p];
      const y = A[k][q];
      A[k][p] = c * x - z * y;
      A[k][q] = z * x + c * y;
    }
    for (let k = 0; k < 3; k++) {
      const x = A[p][k];
      const y = A[q][k];
      A[p][k] = c * x - z * y;
      A[q][k] = z * x + c * y;
    }
    for (let k = 0; k < 3; k++) {
      const x = V[k][p];
      const y = V[k][q];
      V[k][p] = c * x - z * y;
      V[k][q] = z * x + c * y;
    }
  }
  const e = [A[0][0], A[1][1], A[2][2]];
  const i = e.indexOf(Math.min(...e));
  const rest = e.filter((_, k) => k !== i);
  return { axis: unit([V[0][i], V[1][i], V[2][i]]), round: Math.min(...rest) / Math.max(...rest) };
}

/** Reads the shape once. `P` holds nine numbers for each triangle. */
export function analyze(P) {
  const n = P.length / 9;
  const lo = [1e99, 1e99, 1e99];
  const hi = [-1e99, -1e99, -1e99];
  for (let i = 0; i < P.length; i++) {
    const k = i % 3;
    if (P[i] < lo[k]) {
      lo[k] = P[i];
    }
    if (P[i] > hi[k]) {
      hi[k] = P[i];
    }
  }
  const size = len(sub(hi, lo)) || 1;
  const q = 2e6 / size;

  const V = [];
  const ids = new Uint32Array(n * 3);
  const cap = 1 << Math.ceil(Math.log2(n * 6 + 16));
  const table = new Int32Array(cap).fill(-1);
  const Q = [];
  for (let i = 0; i < n * 3; i++) {
    const x = P[i * 3];
    const y = P[i * 3 + 1];
    const z = P[i * 3 + 2];
    const a = Math.round((x - lo[0]) * q);
    const b = Math.round((y - lo[1]) * q);
    const c = Math.round((z - lo[2]) * q);
    let h = (Math.imul(a, 73856093) ^ Math.imul(b, 19349663) ^ Math.imul(c, 83492791)) & (cap - 1);
    for (; ; h = (h + 1) & (cap - 1)) {
      const t = table[h];
      if (t < 0) {
        table[h] = ids[i] = V.length;
        V.push([x, y, z]);
        Q.push(a, b, c);
        break;
      }
      if (Q[t * 3] === a && Q[t * 3 + 1] === b && Q[t * 3 + 2] === c) {
        ids[i] = t;
        break;
      }
    }
  }
  const N = new Array(n);
  const area = new Float64Array(n);
  const root = new Uint32Array(n);
  for (let f = 0; f < n; f++) {
    root[f] = f;
    const a = V[ids[f * 3]];
    const c = cross(sub(V[ids[f * 3 + 1]], a), sub(V[ids[f * 3 + 2]], a));
    const l = len(c);
    area[f] = l / 2;
    N[f] = l ? mul(c, 1 / l) : [0, 0, 0];
  }
  const find = f => {
    while (root[f] !== f) {
      f = root[f] = root[root[f]];
    }
    return f;
  };
  const noise = 5e-7 * Math.max(...lo.map(Math.abs), ...hi.map(Math.abs));
  const edges = new Map();
  const smooth = [];
  const sharp = [];
  const M = V.length;
  for (let f = 0; f < n; f++) {
    if (area[f] > 0) {
      for (let k = 0; k < 3; k++) {
        const a = ids[f * 3 + k];
        const b = ids[f * 3 + ((k + 1) % 3)];
        if (a === b) {
          continue;
        }
        const key = a < b ? a * M + b : b * M + a;
        const g = edges.get(key);
        if (g === undefined) {
          edges.set(key, f);
        } else if (g >= 0) {
          edges.set(key, -1);
          const d = dot(N[f], N[g]);
          if (
            d > FLAT ||
            (d > SHARP &&
              Math.acos(Math.min(1, d)) <
                noise / ((Math.min(area[f], area[g]) * 2) / len(sub(V[a], V[b]))))
          ) {
            root[find(f)] = find(g);
          } else {
            (d > SHARP ? smooth : sharp).push(a, b, f, g);
          }
        }
      }
    }
  }
  for (const [key, f] of edges) {
    if (f >= 0) {
      sharp.push(Math.floor(key / M), key % M, f, f);
    }
  }
  edges.clear();
  const total = new Float64Array(n);
  for (let f = 0; f < n; f++) {
    total[find(f)] += area[f];
  }
  const curved = new Uint8Array(n);
  const next = new Map();
  const link = (a, b) => {
    if (!next.has(a)) {
      next.set(a, []);
    }
    next.get(a).push(b);
  }; // a piece of a round face has a neighbour of similar size
  for (let i = 0; i < smooth.length; i += 4) {
    const a = find(smooth[i + 2]);
    const b = find(smooth[i + 3]);
    if (total[b] >= 0.4 * total[a]) {
      curved[a] = 1;
    }
    if (total[a] >= 0.4 * total[b]) {
      curved[b] = 1;
    }
    link(a, b);
    link(b, a);
  }
  // join sharp edges into lines and circles
  const at = new Map();
  const E = sharp.length / 4;
  for (let i = 0; i < E; i++) {
    for (const v of [sharp[i * 4], sharp[i * 4 + 1]]) {
      if (!at.has(v)) {
        at.set(v, []);
      }
      at.get(v).push(i);
    }
  }
  const used = new Uint8Array(E);
  const other = (i, v) => (sharp[i * 4] === v ? sharp[i * 4 + 1] : sharp[i * 4]);
  const features = [];
  const corners = new Map();

  const through = (i, v) => {
    const l = at.get(v);
    if (l.length !== 2) {
      return -1;
    }
    const j = l[0] === i ? l[1] : l[0];
    return j !== i && dot(unit(sub(V[v], V[other(i, v)])), unit(sub(V[other(j, v)], V[v]))) > SHARP
      ? j
      : -1;
  };
  const corner = v => corners.set(v, V[v]);

  const emit = run => {
    if (run.length < 2) {
      return;
    }
    const p = run.map(v => V[v]);
    if (p.length === 2) {
      features.push({ type: 'line', a: p[0], b: p[1], pts: p });
      corner(run[0]);
      corner(run[1]);
      return;
    }
    const closed = run[0] === run.at(-1);
    const body = closed ? p.slice(0, -1) : p;
    if (body.length >= 3) {
      const m = body[Math.floor(body.length / 3)];
      const k = body[Math.floor((body.length * 2) / 3)];
      const w = cross(sub(m, body[0]), sub(k, body[0]));
      if (len(w) > 1e-14 * size * size) {
        const nn = unit(w);
        const c = circle(body, nn);
        const off = Math.max(...body.map(x => Math.abs(dot(sub(x, body[0]), nn))));
        if (
          c &&
          c.worst < 0.01 * c.r &&
          off < 0.01 * c.r &&
          (body.length > 4 || (closed && body.length > 6))
        ) {
          features.push({ type: 'circle', c: c.c, r: c.r, n: nn, full: closed, pts: p });
          if (!closed) {
            corner(run[0]);
            corner(run.at(-1));
          }
          return;
        }
      }
    }
    features.push({
      type: 'curve',
      pts: p,
      length: p.reduce((s, x, i) => (i ? s + len(sub(x, p[i - 1])) : 0), 0),
    });
    if (!closed) {
      corner(run[0]);
      corner(run.at(-1));
    }
  };
  for (let i = 0; i < E; i++) {
    if (!used[i]) {
      used[i] = 1;
      const run = [sharp[i * 4], sharp[i * 4 + 1]];
      for (const end of [1, 0]) {
        let e = i;
        let v = end ? run.at(-1) : run[0];
        let j;
        while ((j = through(e, v)) >= 0 && !used[j]) {
          used[j] = 1;
          v = other(j, v);
          if (end) {
            run.push(v);
          } else {
            run.unshift(v);
          }
          e = j;
        }
      }
      const line = [run[0]];
      for (let k = 1; k < run.length - 1; k++) {
        if (
          dot(unit(sub(V[run[k]], V[line.at(-1)])), unit(sub(V[run[k + 1]], V[run[k]]))) <
          1 - 1e-7
        ) {
          line.push(run[k]);
        }
      }
      line.push(run.at(-1)); // drop points in the middle of straight stretches
      const L = line.slice(1).map((v, k) => len(sub(V[v], V[line[k]])));
      const long = L.map(
        (l, k) =>
          l >
          2.5 *
            Math.min(
              k ? L[k - 1] : line[0] === line.at(-1) ? L.at(-1) : l,
              k < L.length - 1 ? L[k + 1] : line[0] === line.at(-1) ? L[0] : l,
            ),
      );
      if (!long.includes(true)) {
        emit(line);
        continue;
      }
      let segs = L.map((_, k) => k);
      if (line[0] === line.at(-1)) {
        const s = long.indexOf(true);
        segs = [...segs.slice(s), ...segs.slice(0, s)];
      }
      let part = [];
      for (const k of segs) {
        if (long[k]) {
          emit(part);
          part = [];
          emit([line[k], line[k + 1]]);
        } else {
          if (!part.length) {
            part.push(line[k]);
          }
          part.push(line[k + 1]);
        }
      }
      emit(part);
    }
  }
  const members = new Map();
  for (let f = 0; f < n; f++) {
    if (area[f] > 0) {
      const r = find(f);
      if (!members.has(r)) {
        members.set(r, []);
      }
      members.get(r).push(f);
    }
  }
  const cache = new Map();
  const vert = f => [0, 1, 2].map(k => V[ids[f * 3 + k]]);

  /** The flat or round face that triangle `f` belongs to, or nothing when the surface is free-form. */
  const face = f => {
    const r = find(f);
    if (cache.has(r)) {
      return cache.get(r);
    }
    let out;
    if (!curved[r]) {
      const list = members.get(r);
      if (list) {
        out = {
          type: 'plane',
          n: N[list.reduce((a, b) => (area[b] > area[a] ? b : a))],
          p: vert(list[0])[0],
          area: total[r],
          faces: list,
        };
      }
      cache.set(r, out);
      return out;
    }
    const seen = new Set([r]);
    const todo = [r];
    const list = [];
    while (todo.length && list.length < 200000) {
      const x = todo.pop();
      list.push(...members.get(x));
      for (const y of next.get(x) || []) {
        if (curved[y] && !seen.has(y)) {
          seen.add(y);
          todo.push(y);
        }
      }
    }
    const { axis, round } = axisOf(
      list.map(x => N[x]),
      list.map(x => area[x]),
    );
    const tilt = Math.max(...list.slice(0, 5000).map(x => Math.abs(dot(N[x], axis))));
    if (tilt < 0.02 && round > 1e-4) {
      const pts = [];
      const got = new Set();
      for (const x of list) {
        for (let k = 0; k < 3; k++) {
          const v = ids[x * 3 + k];
          if (!got.has(v)) {
            got.add(v);
            pts.push(V[v]);
          }
        }
      }
      const flat = pts.map(p => sub(p, mul(axis, dot(p, axis))));
      const c = circle(flat, axis);
      if (c && c.worst < 0.01 * c.r && pts.length > 5) {
        const h = pts.map(p => dot(p, axis));
        const a = Math.min(...h);
        const b = Math.max(...h);
        const mid = add(c.c, mul(axis, (a + b) / 2 - dot(c.c, axis)));
        const t = vert(list[0]);
        const m = mul(add(add(t[0], t[1]), t[2]), 1 / 3);
        const out2 = sub(m, mid);
        out = {
          type: 'cylinder',
          c: mid,
          n: axis,
          r: c.r,
          length: b - a,
          full: c.span > Math.PI * 1.05,
          hole: dot(N[list[0]], sub(out2, mul(axis, dot(out2, axis)))) < 0,
          faces: list,
        };
      }
    }
    for (const x of seen) {
      cache.set(x, out);
    }
    return out;
  };
  return { size, features, corners: [...corners.values()], face, triangle: vert };
}
const deg = (a, b) => (Math.acos(Math.min(1, Math.abs(dot(a, b)))) * 180) / Math.PI;
const PAR = 0.02; // degrees that still count as parallel

const isPoint = e => e.type === 'point' || e.type === 'circle';
const center = e => (e.type === 'point' ? e.p : e.c);
const dirOf = e => (e.type === 'line' ? unit(sub(e.b, e.a)) : e.n);
const base = e => (e.type === 'line' ? mul(add(e.a, e.b), 0.5) : e.c);
const onLine = (p, o, d) => add(o, mul(d, dot(sub(p, o), d)));
/** What one picked thing says about itself. */
export function alone(e) {
  if (e.type === 'line') {
    return { title: 'Edge length', value: len(sub(e.b, e.a)), from: e.a, to: e.b };
  }
  if (e.type === 'curve') {
    return { title: 'Curve length', value: e.length, at: e.pts[Math.floor(e.pts.length / 2)] };
  }
  if (e.type === 'circle' || e.type === 'cylinder') {
    return {
      title: `${e.type === 'cylinder' ? (e.hole ? 'Hole' : e.full ? 'Round face' : 'Rounded face') : e.full ? 'Circle' : 'Arc'} ${e.full ? 'diameter' : 'radius'}`,
      value: e.full ? e.r * 2 : e.r,
      sign: e.full ? 'Ø ' : 'R ',
      at: e.c,
      more: e.type === 'cylinder' ? [['Length', e.length]] : [],
    };
  }
  if (e.type === 'plane') {
    return { title: 'Flat face', area: e.area, at: e.hit || e.p };
  }
  return { title: 'Point', at: e.p, point: e.p };
}
/** The distance or angle between two picked things, measured the way a drawing would show it. */
export function between(a, b) {
  const dist = (from, to, title) => ({
    title,
    value: len(sub(to, from)),
    from,
    to,
    delta: sub(to, from).map(Math.abs),
  });
  const angle = (x, y) => ({ title: 'Angle', angle: x, from: base2(a), to: base2(b), ...y });
  const base2 = e =>
    isPoint(e)
      ? center(e)
      : e.type === 'plane'
        ? e.hit || e.p
        : e.type === 'curve'
          ? e.pts[0]
          : base(e);
  if (a.type === 'curve') {
    a = { type: 'point', p: a.hit || a.pts[0] };
  }
  if (b.type === 'curve') {
    b = { type: 'point', p: b.hit || b.pts[0] };
  }
  if (isPoint(a) && isPoint(b)) {
    return dist(
      center(a),
      center(b),
      a.type === 'circle' && b.type === 'circle'
        ? 'Center to center'
        : a.type === 'circle' || b.type === 'circle'
          ? 'Center to point'
          : 'Distance',
    );
  }
  if (a.type === 'plane' && b.type === 'plane') {
    const t = deg(a.n, b.n);
    if (t > PAR) {
      return angle(t);
    }
    const p = a.hit || a.p;
    return dist(p, sub(p, mul(b.n, dot(sub(p, b.p), b.n))), 'Between faces');
  }
  if (b.type === 'plane') {
    return flip(between(b, a));
  }
  if (a.type === 'plane') {
    if (isPoint(b)) {
      const p = center(b);
      return dist(
        sub(p, mul(a.n, dot(sub(p, a.p), a.n))),
        p,
        b.type === 'circle' ? 'Center to face' : 'Point to face',
      );
    }
    const t = 90 - deg(a.n, dirOf(b));
    if (t > PAR) {
      return angle(t);
    }
    const p = base(b);
    return dist(
      sub(p, mul(a.n, dot(sub(p, a.p), a.n))),
      p,
      b.type === 'cylinder' ? 'Axis to face' : 'Edge to face',
    );
  }
  if (isPoint(b)) {
    return flip(between(b, a));
  }
  if (isPoint(a)) {
    const p = center(a);
    const o = onLine(p, base(b), dirOf(b));
    return dist(p, o, b.type === 'cylinder' ? 'To the axis' : 'To the edge');
  }
  const u = dirOf(a);
  const v = dirOf(b);
  const t = deg(u, v);
  const both = a.type === 'cylinder' && b.type === 'cylinder';
  if (t <= PAR) {
    const p = base(a);
    return dist(
      p,
      onLine(p, base(b), u),
      both
        ? 'Between axes'
        : a.type === 'cylinder' || b.type === 'cylinder'
          ? 'Axis to edge'
          : 'Between edges',
    );
  }
  const w = cross(u, v);
  const g = Math.abs(dot(sub(base(b), base(a)), unit(w)));
  return angle(t, g > 1e-6 * (1 + len(base(a))) ? { more: [['Closest distance', g]] } : {});
}
const flip = r => ({ ...r, from: r.to, to: r.from });
