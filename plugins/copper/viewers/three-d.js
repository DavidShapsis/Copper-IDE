// 3D view for STL, STEP, OBJ, 3MF, PLY and G-code. Runs inside its own tab and is bundled by scripts/make-viewers.cjs.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader.js';
import { ThreeMFLoader } from 'three/examples/jsm/loaders/3MFLoader.js';
import { parse as parseGcode } from './gcode.js';
import { analyze, alone, between } from './measure.js';

const $ = s => document.querySelector(s);
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const num = v => (v >= 100 ? v.toFixed(1) : v.toFixed(2));
const holder = new THREE.Group();
let renderer;
let scene;
let camera;
let controls;
let root;
let box;
let light;
let queued = false;
let gcode;
const draw = () => {
  if (queued) {
    return;
  }
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    if (!renderer) {
      return;
    }
    controls.update();
    light.position.copy(camera.position);
    renderer.render(scene, camera);
    label();
  });
}; // only when something changed

function start() {
  THREE.Object3D.DEFAULT_UP.set(0, 0, 1);
  try {
    renderer = new THREE.WebGLRenderer({ canvas: $('#view'), antialias: true, alpha: true });
  } catch {
    throw new Error('This computer could not start 3D graphics.');
  }
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(40, 1, 0.1, 1e5);
  controls = new OrbitControls(camera, renderer.domElement);
  controls.zoomToCursor = true;
  controls.addEventListener('change', () => {
    draw();
    save();
  });
  light = new THREE.DirectionalLight(0xffffff, 2.2);
  scene.add(holder, light, light.target, new THREE.HemisphereLight(0xffffff, 0x6b7a75, 1.5));
  new ResizeObserver(size).observe($('#stage'));
  size();
}

function size() {
  const r = $('#stage').getBoundingClientRect();
  if (!r.width || !r.height) {
    return;
  }
  renderer.setSize(r.width, r.height, false);
  camera.aspect = r.width / r.height;
  camera.updateProjectionMatrix();
  draw();
}

let timer;
const save = () => {
  clearTimeout(timer);
  timer = setTimeout(
    () =>
      vs.setState({
        ...vs.getState(),
        cam: [...camera.position.toArray(), ...controls.target.toArray()],
      }),
    300,
  );
};
const DIRS = { iso: [-1, -1.3, 0.9], top: [0, -0.0001, 1], front: [0, -1, 0], right: [1, 0, 0] };

function look(dir = 'iso') {
  const c = box.getCenter(new THREE.Vector3());
  const r = Math.max(0.01, box.getSize(new THREE.Vector3()).length() / 2);
  const d =
    (r / Math.sin((camera.fov * Math.PI) / 360)) *
    (camera.aspect < 1 ? 1 / camera.aspect : 1) *
    1.05;
  camera.near = r / 500;
  camera.far = d + r * 50;
  camera.updateProjectionMatrix();
  camera.position.copy(c).add(new THREE.Vector3(...DIRS[dir]).normalize().multiplyScalar(d));
  controls.target.copy(c);
  draw();
  save();
}

function show(obj) {
  root = obj;
  holder.add(obj);
  box = new THREE.Box3().setFromObject(gcode && gcode.print ? obj.children[0] : obj);
  if (box.isEmpty()) {
    throw new Error('There is nothing to show in this file.');
  }
  const s = box.getSize(new THREE.Vector3());
  const step = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(s.x, s.y, 1))) - 0);
  const n = Math.max(2, Math.ceil((Math.max(s.x, s.y) * 1.4) / step)) * 2;
  const grid = new THREE.GridHelper(n * step, n, 0x8a9b96, 0x8a9b96);
  grid.rotation.x = Math.PI / 2;
  const c = box.getCenter(new THREE.Vector3());
  grid.position.set(Math.round(c.x / step) * step, Math.round(c.y / step) * step, box.min.z);
  grid.material.transparent = true;
  grid.material.opacity = 0.18;
  grid.material.depthWrite = false;
  holder.add(grid);
  look();
  const old = (vs.getState() || {}).cam;
  if (old) {
    camera.position.fromArray(old);
    controls.target.fromArray(old, 3);
    draw();
  }
}

/** Volume of a closed mesh from its triangles, in cubic millimetres. */
function volume(g) {
  const p = g.attributes.position;
  const ix = g.index;
  let v = 0;
  const n = ix ? ix.count : p.count;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (let i = 0; i + 2 < n; i += 3) {
    a.fromBufferAttribute(p, ix ? ix.getX(i) : i);
    b.fromBufferAttribute(p, ix ? ix.getX(i + 1) : i + 1);
    c.fromBufferAttribute(p, ix ? ix.getX(i + 2) : i + 2);
    v += a.dot(b.cross(c)) / 6;
  }
  return Math.abs(v);
}

const plain = color =>
  new THREE.MeshStandardMaterial({
    color,
    roughness: 0.62,
    metalness: 0.08,
    side: THREE.DoubleSide,
  });

function about(obj, unit = 'mm') {
  let tris = 0;
  let vol = 0;
  obj.updateMatrixWorld(true);
  obj.traverse(m => {
    if (m.isMesh) {
      const g = m.geometry;
      tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
      vol += volume(g) * Math.abs(m.matrixWorld.determinant());
    }
  });
  const s = box.getSize(new THREE.Vector3());
  return [
    [`Size${unit ? ' (' + unit + ')' : ''}`, `${num(s.x)} × ${num(s.y)} × ${num(s.z)}`],
    ['Volume', unit === 'mm' ? `${num(vol / 1000)} cm³` : num(vol)],
    ['Triangles', Math.round(tris).toLocaleString('en-US')],
  ];
}

const facts = rows => {
  $('#facts').innerHTML = rows
    .map(([k, v]) => `<div><span class="dim">${E(k)}</span> ${E(v)}</div>`)
    .join('');
};

function edges(on) {
  root.traverse(m => {
    if (!m.isMesh) {
      return;
    }
    if (on && !m.userData.edges) {
      const l = m.userData.lines
        ? new THREE.BufferGeometry().setAttribute(
            'position',
            new THREE.Float32BufferAttribute(m.userData.lines, 3),
          )
        : new THREE.EdgesGeometry(m.geometry, 25);
      m.userData.edges = new THREE.LineSegments(
        l,
        new THREE.LineBasicMaterial({ color: 0x0b100f }),
      );
      m.add(m.userData.edges);
    }
    if (m.userData.edges) {
      m.userData.edges.visible = on;
    }
  });
  draw();
}

/** STEP and IGES are read by OpenCascade in a worker, which is stopped afterwards so its memory is given back. */
async function step(bytes, kind) {
  $('#note').textContent = 'Reading the model. Large assemblies take a while.';
  const [js, wasm] = await Promise.all([
    fetch(INFO.occt).then(r => r.text()),
    fetch(INFO.occt.replace(/\.js(?=$|\?)/, '.wasm')).then(r => r.arrayBuffer()),
  ]);

  const url = URL.createObjectURL(
    new Blob(
      [
        js,
        `;onmessage=async({data:d})=>{try{const o=await occtimportjs({wasmBinary:d.wasm});const r=o[d.kind==='step'?'ReadStepFile':d.kind==='iges'?'ReadIgesFile':'ReadBrepFile'](d.bytes,{linearUnit:'millimeter',linearDeflectionType:'bounding_box_ratio',linearDeflection:0.001,angularDeflection:0.35});if(!r.success)throw new Error('This file could not be read.');postMessage({r})}catch(e){postMessage({e:String(e&&e.message||e)})}}`,
      ],
      { type: 'text/javascript' },
    ),
  );
  const w = new Worker(url);
  try {
    const r = await new Promise((ok, no) => {
      w.onmessage = ({ data }) => (data.e ? no(new Error(data.e)) : ok(data.r));
      w.onerror = e => no(new Error(e.message || 'The reader stopped.'));
      w.postMessage({ wasm, bytes, kind }, [wasm, bytes.buffer]);
    });
    const g = new THREE.Group();
    r.meshes.forEach((m, i) => {
      const q = new THREE.BufferGeometry();
      q.setAttribute('position', new THREE.Float32BufferAttribute(m.attributes.position.array, 3));
      q.setIndex(new THREE.BufferAttribute(Uint32Array.from(m.index.array), 1));
      if (m.attributes.normal) {
        q.setAttribute('normal', new THREE.Float32BufferAttribute(m.attributes.normal.array, 3));
      } else {
        q.computeVertexNormals();
      }
      const c = m.color || (m.brep_faces || []).map(f => f.color).find(Boolean);
      const k = c ? new THREE.Color().setRGB(c[0], c[1], c[2]) : new THREE.Color(0xc9d2ce);
      const o = new THREE.Mesh(q, plain(k));
      o.name = m.name && !/^(solid|compound|shell)$/i.test(m.name) ? m.name : `Part ${i + 1}`;
      g.add(o);
    });
    if (!g.children.length) {
      throw new Error('There are no solid shapes in this file.');
    }
    return g;
  } finally {
    w.terminate();
    URL.revokeObjectURL(url);
  }
}

function parts(g) {
  const list = g.children.filter(m => m.isMesh);
  if (list.length < 2) {
    return;
  }
  $('#side').hidden = false;
  $('#side').innerHTML =
    `<h2>Parts (${list.length})</h2>` +
    list
      .map(
        (m, i) =>
          `<label class="tick"><input type="checkbox" checked data-part="${i}"><i style="background:#${m.material.color.getHexString()}"></i><span>${E(m.name)}</span></label>`,
      )
      .join('');
  $('#side').onchange = e => {
    list[e.target.dataset.part].visible = e.target.checked;
    if (M.on) {
      M.shape = M.hover = undefined;
      M.picks = [];
      render();
    } else {
      draw();
    }
  };
}

function toolpath(bytes) {
  gcode = parseGcode(new TextDecoder().decode(bytes));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(gcode.points, 3));
  g.setAttribute('color', new THREE.BufferAttribute(gcode.colors, 3, true));
  const main = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true }));
  const t = new THREE.BufferGeometry();
  t.setAttribute('position', new THREE.BufferAttribute(gcode.travel, 3));
  const travel = new THREE.LineSegments(
    t,
    new THREE.LineBasicMaterial({ color: 0x5b9bd5, transparent: true, opacity: 0.35 }),
  );
  travel.visible = !gcode.print;
  const group = new THREE.Group();
  group.add(main, travel);
  if (!gcode.points.length) {
    throw new Error('There are no moves in this file.');
  }
  const n = gcode.steps.length;
  const a = $('#from');
  const b = $('#to');
  const caption = $('#at');
  $('#layers').hidden = n < 2;
  a.max = b.max = n;
  b.value = n;
  a.value = 1;
  const set = e => {
    if (+a.value > +b.value) {
      if (e && e.target === a) {
        b.value = a.value;
      } else {
        a.value = b.value;
      }
    }
    const x = gcode.steps[a.value - 2] || { p: 0, t: 0 };
    const y = gcode.steps[b.value - 1];
    g.setDrawRange(x.p, y.p - x.p);
    t.setDrawRange(x.t, y.t - x.t);
    caption.textContent = `${gcode.print ? 'Layer' : 'Step'} ${+a.value > 1 ? a.value + ' to ' : ''}${b.value} of ${n}${gcode.print ? `, ${y.z.toFixed(2)} mm` : ''}`;
    draw();
  };
  a.oninput = b.oninput = set;
  set();
  $('#side').hidden = false;
  $('#side').innerHTML =
    '<h2>Moves</h2>' +
    gcode.legend
      .map(
        ([k, c]) => `<div class="tick"><i style="background:${c}"></i><span>${E(k)}</span></div>`,
      )
      .join('') +
    `<label class="tick"><input type="checkbox" id="tr" ${travel.visible ? 'checked' : ''}><i style="background:#5b9bd5"></i><span>${gcode.print ? 'Travel' : 'Rapid moves'}</span></label>`;
  $('#tr').onchange = e => {
    travel.visible = e.target.checked;
    draw();
  };
  travel.frustumCulled = main.frustumCulled = false;
  return group;
}

// Measuring. The pointer finds corners, edges, circles and faces. One click tells about one thing, a second click measures between the two.
const mark = new THREE.Group();
const M = { on: false, picks: [], hover: undefined, shape: undefined };
const BIG = 500000;
let mouse;
let waiting = false;
const vec = a => new THREE.Vector3(...a);
const tone = () => new THREE.Color(0x1f8fff);
const fmt = v => (Math.abs(v) >= 100 ? v.toFixed(2) : v.toFixed(3)).replace(/\.?0+$/, '');
const UNIT = () => (INFO.kind === 'ply' || INFO.kind === 'obj' ? '' : ' mm');
const inch = v => (UNIT() ? ` <span class="dim">${fmt(v / 25.4)} in</span>` : '');

/** All visible triangles in model coordinates, read once and thrown away when measuring is switched off or a part is hidden. */
function shape() {
  if (M.shape) {
    return M.shape;
  }
  if (gcode) {
    return (M.shape = { gcode: true });
  }
  root.updateMatrixWorld(true);
  const list = [];
  let n = 0;
  root.traverse(m => {
    if (m.isMesh && m.visible) {
      const c = m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count;
      list.push([m, n / 3]);
      n += c;
    }
  });
  const P = new Float32Array(n * 3);
  const v = new THREE.Vector3();
  let o = 0;
  for (const [m] of list) {
    const p = m.geometry.attributes.position;
    const ix = m.geometry.index;
    const c = ix ? ix.count : p.count;
    for (let i = 0; i < c; i++) {
      v.fromBufferAttribute(p, ix ? ix.getX(i) : i).applyMatrix4(m.matrixWorld);
      P[o++] = v.x;
      P[o++] = v.y;
      P[o++] = v.z;
    }
  }
  M.shape = { P, first: new Map(list), big: n / 3 > BIG, ...(n / 3 > BIG ? {} : analyze(P)) };
  return M.shape;
}

const ray = new THREE.Raycaster();

/** What is under the pointer: a corner first, then an edge, then a face, then any point of the surface. */
function find(e) {
  const s = shape();
  const r = $('#stage').getBoundingClientRect();
  const mx = e.clientX - r.x;
  const my = e.clientY - r.y;
  const k = new THREE.Matrix4().multiplyMatrices(
    camera.projectionMatrix,
    camera.matrixWorldInverse,
  ).elements;

  const px = p => {
    const w = k[3] * p[0] + k[7] * p[1] + k[11] * p[2] + k[15];
    return w <= 0
      ? null
      : [
          (((k[0] * p[0] + k[4] * p[1] + k[8] * p[2] + k[12]) / w + 1) / 2) * r.width,
          ((1 - (k[1] * p[0] + k[5] * p[1] + k[9] * p[2] + k[13]) / w) / 2) * r.height,
        ];
  };
  if (s.gcode) {
    let best;
    let d = 14;
    for (const o of root.children) {
      if (o.visible) {
        const a = o.geometry.attributes.position.array;
        const g = o.geometry.drawRange;
        const end = Math.min(a.length / 3, g.count === Infinity ? Infinity : g.start + g.count);
        const step = M.click || a.length < 6e5 ? 1 : 0;
        if (step) {
          for (let i = g.start; i < end; i++) {
            const q = px([a[i * 3], a[i * 3 + 1], a[i * 3 + 2]]);
            if (!q) {
              continue;
            }
            const l = Math.hypot(q[0] - mx, q[1] - my);
            if (l < d - 0.01) {
              d = l;
              best = [a[i * 3], a[i * 3 + 1], a[i * 3 + 2]];
            }
          }
        }
      }
    }
    return best && { type: 'point', p: best };
  }
  ray.setFromCamera(new THREE.Vector2((mx / r.width) * 2 - 1, 1 - (my / r.height) * 2), camera);
  const hit = ray.intersectObjects(
    [...s.first.keys()].filter(m => m.visible),
    false,
  )[0];
  const eye = camera.position;
  const near = p =>
    !hit ||
    Math.hypot(p[0] - eye.x, p[1] - eye.y, p[2] - eye.z) <=
      hit.distance + box.getSize(new THREE.Vector3()).length() * 0.004;
  if (!s.big && !e.shiftKey) {
    let best;
    let d = 10;
    for (const c of s.corners) {
      const q = px(c);
      if (!q) {
        continue;
      }
      const l = Math.hypot(q[0] - mx, q[1] - my);
      if (l < d && near(c)) {
        d = l;
        best = { type: 'point', p: c };
      }
    }
    if (best) {
      return best;
    }
    d = 7;
    for (const f of s.features) {
      let a = px(f.pts[0]);
      for (let i = 1; i < f.pts.length; i++) {
        const b = px(f.pts[i]);
        if (a && b) {
          const x = b[0] - a[0];
          const y = b[1] - a[1];
          const t = Math.max(
            0,
            Math.min(1, ((mx - a[0]) * x + (my - a[1]) * y) / (x * x + y * y || 1)),
          );
          const l = Math.hypot(a[0] + x * t - mx, a[1] + y * t - my);
          if (l < d) {
            const p = f.pts[i - 1].map((v, j) => v + (f.pts[i][j] - v) * t);
            if (near(p)) {
              d = l;
              best = { ...f, hit: p };
            }
          }
        }
        a = b;
      }
    }
    if (best) {
      return best;
    }
  }
  if (!hit) {
    return;
  }
  const p = hit.point.toArray();
  if (!s.big && !e.shiftKey) {
    const f = s.face(s.first.get(hit.object) + hit.faceIndex);
    if (f) {
      return { ...f, hit: p };
    }
  }
  return { type: 'point', p, free: true };
}

const line = (pts, o = {}) => {
  const g = new THREE.BufferGeometry().setFromPoints(pts.map(vec));
  const l = new THREE.Line(
    g,
    new THREE.LineBasicMaterial({
      color: o.color || tone(),
      depthTest: false,
      transparent: true,
      opacity: o.opacity || 1,
    }),
  );
  l.renderOrder = 10;
  return l;
};

const spot = (p, big) => {
  const g = new THREE.BufferGeometry().setFromPoints([vec(p)]);
  const m = new THREE.Points(
    g,
    new THREE.PointsMaterial({
      color: tone(),
      size: (big ? 9 : 7) * renderer.getPixelRatio(),
      sizeAttenuation: false,
      depthTest: false,
      transparent: true,
    }),
  );
  m.renderOrder = 11;
  return m;
};

function paint(e, strong) {
  if (e.type === 'point') {
    return mark.add(spot(e.p, strong));
  }
  if (e.faces) {
    const s = shape();
    const a = new Float32Array(e.faces.length * 9);
    e.faces.forEach((f, i) => a.set(s.P.subarray(f * 9, f * 9 + 9), i * 9));
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(a, 3));
    const m = new THREE.Mesh(
      g,
      new THREE.MeshBasicMaterial({
        color: strong ? 0x3fa7ff : 0x7cc4ff,
        transparent: true,
        opacity: strong ? 0.6 : 0.4,
        side: THREE.DoubleSide,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    );
    m.renderOrder = 5;
    mark.add(m);
    if (e.type === 'cylinder') {
      const h = e.n.map(v => v * e.length * 0.6);
      mark.add(line([e.c.map((v, i) => v - h[i]), e.c.map((v, i) => v + h[i])], { opacity: 0.7 }));
    }
    return;
  }
  mark.add(line(e.pts, { color: 0x1f8fff }));
  if (e.type === 'circle') {
    mark.add(spot(e.c));
  }
}

const wipe = () => {
  mark.traverse(m => {
    if (m.geometry) {
      m.geometry.dispose();
      m.material.dispose();
    }
  });
  mark.clear();
};
let tag;
const label = () => {
  const el = $('#tag');
  if (!tag) {
    el.hidden = true;
    return;
  }
  const p = vec(tag.p).project(camera);
  const r = $('#stage').getBoundingClientRect();
  el.hidden = p.z > 1;
  el.style.transform = `translate(${(((p.x + 1) / 2) * r.width).toFixed(1)}px,${(((1 - p.y) / 2) * r.height).toFixed(1)}px) translate(-50%,-50%)`;
};

/** Draws the picked things and writes the answer on the model and in the panel. */
function render() {
  wipe();
  tag = undefined;
  const [a, b] = M.picks;
  if (M.hover) {
    paint(M.hover);
  }
  for (const p of M.picks) {
    paint(p, true);
  }
  const rows = [];
  let main = '';
  const one = r =>
    r.angle !== undefined
      ? `${fmt(r.angle)}°`
      : r.value !== undefined
        ? `${r.sign || ''}${fmt(r.value)}${UNIT()}`
        : r.area !== undefined
          ? `${fmt(r.area)}${UNIT()}${UNIT() ? '²' : ''}`
          : r.point
            ? r.point.map(fmt).join(', ')
            : '';
  const r = a && (b ? between(a, b) : alone(a));
  if (r) {
    main = `<h2>${E(r.title)}</h2><div class="big">${E(one(r))}</div>${r.value !== undefined ? `<div>${inch(r.value)}</div>` : ''}`;
    if (r.delta) {
      rows.push(...['X', 'Y', 'Z'].map((n, i) => [n, fmt(r.delta[i]) + UNIT()]));
    }
    for (const [k, v] of r.more || []) {
      rows.push([k, fmt(v) + UNIT()]);
    }
    if (b) {
      for (const p of [a, b]) {
        const s = alone(p);
        if (s.sign) {
          rows.push([s.title, one(s)]);
        }
      }
    }
    if (r.from && r.to) {
      mark.add(line([r.from, r.to]), spot(r.from), spot(r.to));
      tag = { p: r.from.map((v, i) => (v + r.to[i]) / 2), t: one(r) };
    } else {
      tag = { p: r.at || r.point, t: one(r) };
    }
    $('#tag').textContent = tag.t;
    M.last = { title: r.title, value: r.value, angle: r.angle, text: tag.t };
  }
  const hint = !a
    ? 'Click a corner, edge, hole or face.'
    : !b
      ? 'Click something else to measure between the two.'
      : 'Click to start again. Esc clears.';
  $('#panel').innerHTML =
    `${main}${rows.length ? '<table>' + rows.map(([k, v]) => `<tr><td class="dim">${E(k)}</td><td>${E(v)}</td></tr>`).join('') + '</table>' : ''}<p class="dim">${hint}${shape().big ? ' This model is very large, so only points on the surface can be picked.' : ''}</p>`;
  draw();
}

function measuring(on) {
  M.on = on;
  M.picks = [];
  M.hover = M.shape = undefined;
  $('#measure').classList.toggle('sel', on);
  $('#measure').setAttribute('aria-pressed', on);
  $('#panel').hidden = !on;
  $('#stage').classList.toggle('pick', on);
  if (on) {
    scene.add(mark);
    $('#panel').innerHTML = '<p class="dim">Reading the shape…</p>';
    setTimeout(() => {
      if (M.on) {
        render();
      }
    }, 30);
  } else {
    wipe();
    tag = undefined;
    draw();
  }
}

const same = (a, b) =>
  a === b ||
  (a &&
    b &&
    a.type === b.type &&
    (a.faces ? a.faces === b.faces : a.pts ? a.pts === b.pts : String(a.p) === String(b.p)));
$('#view').addEventListener('pointermove', e => {
  mouse = e;
  if (!M.on || e.buttons || waiting) {
    return;
  }
  waiting = true;
  requestAnimationFrame(() => {
    waiting = false;
    if (!M.on) {
      return;
    }
    const h = find(mouse);
    if (!same(h, M.hover) || (h && h.free)) {
      M.hover = h;
      render();
    }
  });
});
let downAt;
$('#view').addEventListener('pointerdown', e => {
  downAt = [e.clientX, e.clientY];
});
$('#view').addEventListener('pointerup', e => {
  if (
    !M.on ||
    e.button ||
    !downAt ||
    Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 4
  ) {
    return;
  }
  M.click = true;
  const h = find(e);
  M.click = false;
  if (!h) {
    return;
  }
  if (M.picks.length === 1 && same(h, M.picks[0])) {
    return;
  }
  M.picks = M.picks.length === 1 ? [M.picks[0], h] : [h];
  M.hover = undefined;
  render();
});
$('#measure').onclick = () => measuring(!M.on);
addEventListener('keydown', e => {
  if (e.target.matches('input') || e.ctrlKey || e.metaKey || e.altKey) {
    return;
  }
  if (e.key === 'm' || e.key === 'M') {
    if (root) {
      measuring(!M.on);
    }
  } else if (e.key === 'Escape' && M.on) {
    if (M.picks.length) {
      M.picks = [];
      render();
    } else {
      measuring(false);
    }
  }
});
globalThis.copperMeasure = {
  state: M,
  screen: p => {
    const v = vec(p).project(camera);
    const r = $('#view').getBoundingClientRect();
    return [r.x + ((v.x + 1) / 2) * r.width, r.y + ((1 - v.y) / 2) * r.height];
  },
  shape,
};

addEventListener('message', async ({ data }) => {
  if (!data || data.t !== 'file') {
    return;
  }
  const kind = INFO.kind;
  try {
    const bytes = new Uint8Array(await (await fetch(data.url)).arrayBuffer());
    if (data.size && bytes.length !== data.size) {
      throw new Error('The file could not be read completely.');
    }
    if (!renderer) {
      start();
    }
    if (root) {
      if (M.on) {
        measuring(false);
      }
      holder.traverse(m => {
        if (m.geometry) {
          m.geometry.dispose();
        }
      });
      holder.clear();
      root = undefined;
      $('#side').hidden = true;
      $('#edges').classList.remove('sel');
    }
    let g;
    let unit = 'mm';
    const buf = bytes.buffer;
    const text = () => new TextDecoder().decode(bytes);
    const copper = 0xd9955a;
    if (kind === 'stl') {
      const q = new STLLoader().parse(buf);
      q.computeVertexNormals();
      g = new THREE.Group().add(new THREE.Mesh(q, plain(copper)));
    } else if (kind === 'ply') {
      const q = new PLYLoader().parse(buf);
      q.computeVertexNormals();
      const m = plain(q.attributes.color ? 0xffffff : copper);
      m.vertexColors = !!q.attributes.color;
      g = new THREE.Group().add(new THREE.Mesh(q, m));
      unit = '';
    } else if (kind === 'obj') {
      g = new OBJLoader().parse(text());
      g.traverse(m => {
        if (m.isMesh) {
          m.material = plain(copper);
        }
      });
      unit = '';
    } else if (kind === '3mf') {
      g = new THREE.Group().add(new ThreeMFLoader().parse(buf));
    } else if (kind === 'gcode') {
      g = toolpath(bytes);
    } else {
      g = await step(bytes, kind);
    }
    show(g);
    $('#note').hidden = true;
    $('#tools').hidden = false;
    $('#edges').hidden = kind === 'gcode';
    if (kind === 'gcode') {
      const s = box.getSize(new THREE.Vector3());
      if (gcode.print) {
        s.z = box.max.z;
      }
      facts([['Size (mm)', `${num(s.x)} × ${num(s.y)} × ${num(s.z)}`], ...gcode.facts]);
    } else {
      facts(about(g, unit));
      parts(g.children.length === 1 && g.children[0].isGroup ? g.children[0] : g);
    }
    vs.postMessage({ t: 'shown' });
  } catch (e) {
    $('#note').hidden = false;
    $('#note').textContent = e.message || String(e);
    vs.postMessage({ t: 'failed', m: String((e && e.stack) || e) });
  }
});
document.querySelectorAll('[data-look]').forEach(b => {
  b.onclick = () => look(b.dataset.look);
});
$('#edges').onclick = e => {
  const on = e.currentTarget.classList.toggle('sel');
  e.currentTarget.setAttribute('aria-pressed', on);
  edges(on);
};
$('#text').onclick = () => vs.postMessage({ t: 'text' });
vs.postMessage({ t: 'ready' });
