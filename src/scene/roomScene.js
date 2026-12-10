import * as THREE from 'three';

/* ---------- floor plan: shared by walking, default spots and the board camera ---------- */
const BOARD = { x: 2.75, z: 1.15, yaw: 0.42 };
const BC = Math.cos(BOARD.yaw), BS = Math.sin(BOARD.yaw);
const alongBoard = (d) => [BOARD.x + BC * d, BOARD.z - BS * d, 0.35];
/** Where a reader stands, in front of the billboard. */
const READ = { x: BOARD.x + BS * 1.1, z: BOARD.z + BC * 1.1 };
/** Furniture as [x, z, radius]. */
const SOLID = [
  [-1.7, -1.5, 1.25], [-1.2, -0.7, 0.55], [-4.5, -1.1, 1.35], [-3.5, 0.7, 0.5], [3.55, -2.5, 1.4], [3.1, -1, 0.5],
  [2.35, -1.4, 0.45], [4.15, -1, 0.45], [0.1, 0.7, 0.45], alongBoard(-0.9), alongBoard(-0.3), alongBoard(0.3), alongBoard(0.9),
];
const BOUNDS = { x0: -4.55, x1: 4.6, z0: -3.4, z1: 3.7 };
const RADIUS = 0.3, SPEED = 2.6, ARRIVE = 0.08, SNAP = 2.2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Standing places for guests who have not reported a position. Same list order, same spot in every browser. */
const SPOTS = (() => {
  const free = [];
  for (let x = BOUNDS.x0 + 0.15; x <= BOUNDS.x1; x += 0.2) {
    for (let z = BOUNDS.z0; z <= BOUNDS.z1; z += 0.2) {
      if (SOLID.some(([cx, cz, r]) => Math.hypot(x - cx, z - cz) < r + RADIUS + 0.1)) continue;
      const dx = x - BOARD.x, dz = z - BOARD.z, lx = dx * BC - dz * BS, lz = dx * BS + dz * BC;
      if (lz > 0 && lz < 2.2 && Math.abs(lx) < 1.5) continue; // keep the sign readable
      free.push({ x, z, d: Math.hypot((x + 0.6) * 0.8, z - 2.6) });
    }
  }
  free.sort((a, b) => a.d - b.d);
  const out = [];
  for (let gap = 1.05; out.length < 30 && gap > 0.3; gap -= 0.15) {
    for (const p of free) {
      if (out.length >= 30) break;
      if (out.every((q) => Math.hypot(p.x - q.x, p.z - q.z) >= gap)) out.push(p);
    }
  }
  return out;
})();

const KEYS = { ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right' };

/**
 * The 3D Christmas room. Imperative on purpose: React hands it a guest list and calls a few verbs.
 * Returns null when WebGL is unavailable.
 */
export function createRoomScene({ root, canvas, labels, insets, onBoard, onWalk }) {
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true }); } catch (e) { return null; }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  // Colors below are written as sRGB hex. Light is computed in linear space and converted back on output.
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x172650);
  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 200);

  /* ---------- helpers ---------- */
  const lin = (hex) => new THREE.Color(hex).convertSRGBToLinear();
  const solid = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, flatShading: true });
  const glowMats = new Map();
  /** Unlit and not tone mapped: used for things that glow. */
  const B = (hex) => {
    let m = glowMats.get(hex);
    if (!m) { m = new THREE.MeshBasicMaterial({ color: lin(hex), toneMapped: false }); glowMats.set(hex, m); }
    return m;
  };
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const sph = (r) => new THREE.SphereGeometry(r, 12, 9);
  const cyl = (a, b, h, s = 12) => new THREE.CylinderGeometry(a, b, h, s);
  const cone = (r, h, s = 10) => new THREE.ConeGeometry(r, h, s);
  const torus = (r, t, a = 8, b = 18, arc) => new THREE.TorusGeometry(r, t, a, b, arc);
  /** A numeric `m` is a paint color: the mesh is merged by `bake` before it is ever drawn. */
  function add(parent, geo, m, x = 0, y = 0, z = 0, s) {
    const o = new THREE.Mesh(geo, typeof m === 'number' ? solid : m);
    if (typeof m === 'number') o.userData.paint = m;
    o.position.set(x, y, z);
    if (s) o.scale.set(s[0], s[1], s[2]);
    parent.add(o);
    return o;
  }
  function grp(parent, x = 0, y = 0, z = 0) { const g = new THREE.Group(); g.position.set(x, y, z); if (parent) parent.add(g); return g; }
  /** Merge every painted mesh under `group` into one vertex-colored geometry. Subtrees in `skip` are left alone. */
  function merge(group, skip = []) {
    group.updateMatrixWorld(true);
    const inv = group.matrixWorld.clone().invert();
    const pos = [], nor = [], col = [], done = [];
    const walk = (o) => {
      if (skip.includes(o)) return;
      if (o.isMesh && o.userData.paint !== undefined) {
        const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
        g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
        const p = g.attributes.position.array, n = g.attributes.normal.array, c = lin(o.userData.paint);
        for (let i = 0; i < p.length; i += 3) { pos.push(p[i], p[i + 1], p[i + 2]); nor.push(n[i], n[i + 1], n[i + 2]); col.push(c.r, c.g, c.b); }
        g.dispose();
        done.push(o);
      }
      o.children.forEach(walk);
    };
    walk(group);
    done.forEach((o) => { o.parent.remove(o); o.geometry.dispose(); });
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    return out;
  }
  function bake(group, skip) {
    const m = new THREE.Mesh(merge(group, skip), solid);
    m.castShadow = m.receiveShadow = true;
    group.add(m);
    return m;
  }

  /* ---------- characters that live in the room ---------- */
  function santa(parent) {
    const g = grp(parent), R = 0xc0283a, W = 0xfdf6e8, S = 0xf2b794, K = 0x1d1518;
    add(g, sph(0.62), R, 0, 0.62, 0, [1, 1.05, 0.95]); add(g, cyl(0.63, 0.64, 0.15, 18), K, 0, 0.45, 0); add(g, box(0.22, 0.2, 0.08), 0xf0c25c, 0, 0.45, 0.62);
    [0.68, 0.88].forEach((y) => add(g, sph(0.055), W, 0, y, 0.6));
    const h = grp(g, 0, 1.45, 0.05); add(h, sph(0.36), S);
    add(h, sph(0.3), W, 0, -0.24, 0.17, [1.15, 1.1, 0.75]); add(h, sph(0.17), W, 0, -0.5, 0.2, [1, 1.2, 0.7]);
    [-1, 1].forEach((s) => {
      add(h, sph(0.11), W, s * 0.1, -0.09, 0.34, [1.4, 0.7, 0.7]); add(h, sph(0.04), K, s * 0.12, 0.07, 0.33); add(h, sph(0.07), W, s * 0.12, 0.15, 0.31, [1.3, 0.5, 0.6]);
      add(h, torus(0.085, 0.012, 6, 16), 0xf0c25c, s * 0.12, 0.06, 0.36);
      add(h, sph(0.07), 0xe98f80, s * 0.22, -0.05, 0.28, [1, 0.8, 0.4]);
      add(g, cyl(0.21, 0.2, 0.8), R, s * 0.28, 0.12, 0.48).rotation.x = Math.PI / 2; add(g, cyl(0.19, 0.18, 0.55), R, s * 0.28, -0.18, 0.86);
      add(g, cyl(0.21, 0.21, 0.12), W, s * 0.28, -0.4, 0.86); add(g, box(0.32, 0.26, 0.52), K, s * 0.28, -0.55, 0.95);
      const a = grp(g, s * 0.58, 1, 0.05); a.rotation.set(-0.9, 0, s * -0.15);
      add(a, cyl(0.16, 0.13, 0.7), R, 0, -0.35, 0); add(a, cyl(0.16, 0.16, 0.12), W, 0, -0.68, 0); add(a, sph(0.14), K, 0, -0.82, 0);
    });
    add(h, sph(0.065), 0xe5806e, 0, -0.01, 0.37);
    add(h, torus(0.32, 0.095), W, 0, 0.23, 0).rotation.x = Math.PI / 2;
    add(h, cone(0.31, 0.62, 12), R, 0.07, 0.55, -0.04).rotation.z = -0.35; add(h, sph(0.11), W, 0.24, 0.83, -0.04);
    return { g, head: h };
  }
  function cat(parent) {
    const g = grp(parent), F = 0xe2913f, D = 0xb8691f;
    add(g, sph(0.34), F, 0, 0.22, 0, [1.35, 0.65, 1]); add(g, sph(0.2), F, 0.4, 0.28, 0.16);
    [-1, 1].forEach((s) => {
      add(g, cone(0.07, 0.14, 4), D, 0.4 + s * 0.11, 0.46, 0.14); add(g, box(0.07, 0.015, 0.02), 0x3a2014, 0.4 + s * 0.075, 0.3, 0.355);
      add(g, box(0.05, 0.2, 0.5), D, -0.1 + s * 0.14, 0.4, 0).scale.y = 0.2;
    });
    add(g, sph(0.035), 0xe58a8a, 0.4, 0.24, 0.36);
    add(g, torus(0.36, 0.07, 8, 20, Math.PI), D, -0.12, 0.09, 0.1).rotation.x = Math.PI / 2;
    return g;
  }
  function reindeer(parent) {
    const g = grp(parent), F = 0x8a5a34, A = 0xd9b678;
    add(g, cyl(0.18, 0.28, 0.6), F, 0, 0.3, -0.08); add(g, sph(0.34), F, 0, 0.76, 0, [1, 1.05, 0.95]); add(g, sph(0.2), 0xc99a6c, 0, 0.65, 0.27, [1, 0.8, 1]);
    add(g, sph(0.09), B(0xff3b30), 0, 0.7, 0.47);
    [-1, 1].forEach((s) => {
      add(g, sph(0.045), 0x1d1518, s * 0.13, 0.84, 0.3); add(g, cone(0.09, 0.26, 6), F, s * 0.35, 0.96, 0).rotation.z = -s * 1.1;
      add(g, cyl(0.03, 0.04, 0.5, 6), A, s * 0.2, 1.24, 0).rotation.z = -s * 0.4; add(g, cyl(0.02, 0.03, 0.24, 5), A, s * 0.36, 1.34, 0).rotation.z = -s * 1.2;
      add(g, cyl(0.02, 0.03, 0.2, 5), A, s * 0.19, 1.45, 0).rotation.z = s * 0.5;
    });
    return g;
  }
  function snowman(parent) {
    const g = grp(parent), W = 0xf4f7ff, K = 0x1d1518;
    add(g, sph(0.5), W, 0, 0.45, 0); add(g, sph(0.35), W, 0, 1.08, 0); add(g, sph(0.25), W, 0, 1.55, 0);
    add(g, cone(0.05, 0.26, 8), 0xe8782a, 0, 1.54, 0.35).rotation.x = Math.PI / 2;
    add(g, torus(0.23, 0.07, 8, 16), 0xb8293a, 0, 1.34, 0).rotation.x = Math.PI / 2;
    [-1, 1].forEach((s) => { add(g, sph(0.035), K, s * 0.09, 1.62, 0.23); add(g, cyl(0.025, 0.025, 0.6, 5), 0x5a3820, s * 0.55, 1.2, 0).rotation.z = -s; });
    add(g, cyl(0.28, 0.28, 0.04), K, 0, 1.76, 0); add(g, cyl(0.17, 0.17, 0.26), K, 0, 1.9, 0);
    return g;
  }

  /* ---------- room: floor 10 x 8, back wall with a real window opening, left wall with fireplace ---------- */
  const room = grp(scene);
  for (let i = 0; i < 14; i++) add(room, box(10, 0.2, 0.56), i % 2 ? 0x8a5532 : 0x7b4a2b, 0, -0.1, -3.72 + i * 0.57);
  const WALL = 0x2b5c49, T = 0.3, FR = 0xf1e2c4;
  add(room, box(4.4, 5, T), WALL, -2.8, 2.5, -4.15); add(room, box(2.2, 5, T), WALL, 3.9, 2.5, -4.15);
  add(room, box(3.4, 1.5, T), WALL, 1.1, 0.75, -4.15); add(room, box(3.4, 1, T), WALL, 1.1, 4.5, -4.15);
  add(room, box(T, 5, 8.3), 0x264f40, -5.15, 2.5, -0.15);
  add(room, box(10, 0.35, 0.1), FR, 0, 0.17, -3.95); add(room, box(0.1, 0.35, 8), FR, -4.95, 0.17, 0);
  [1.5, 4].forEach((y) => add(room, box(3.6, 0.16, 0.4), FR, 1.1, y, -4.05));
  [-0.6, 1.1, 2.8].forEach((x) => add(room, box(x === 1.1 ? 0.09 : 0.16, 2.5, x === 1.1 ? 0.12 : 0.4), FR, x, 2.75, -4.05));
  add(room, box(3.4, 0.09, 0.12), FR, 1.1, 2.75, -4.05); add(room, box(3.9, 0.14, 0.6), FR, 1.1, 1.42, -3.9);
  [-1, 1].forEach((s) => { add(room, box(0.55, 2.9, 0.18), 0xb8293a, 1.1 + s * 2.05, 2.8, -3.85); add(room, box(0.62, 0.14, 0.24), 0xf0c25c, 1.1 + s * 2.05, 2.3, -3.84); });
  add(room, cyl(0.05, 0.05, 4.9, 8), 0xf0c25c, 1.1, 4.3, -3.82).rotation.z = Math.PI / 2;

  /* outside */
  add(room, sph(0.45), B(0xfdf3cf), 2.4, 5, -14);
  add(room, box(16, 0.4, 9), 0xdfe8fb, 1, 0.35, -9);
  [[-3, -10, 1.3], [-0.6, -11, 1], [4.2, -9, 1.4], [2.6, -12, 1], [6, -11, 1.2]].forEach(([x, z, s]) => {
    const t = grp(room, x, 0.5, z); t.scale.setScalar(s);
    [[1, 1.4, 0.7], [0.75, 1.2, 1.5], [0.5, 1, 2.2]].forEach(([r, h, y]) => { add(t, cone(r, h, 8), 0x17463f, 0, y, 0); add(t, cone(r * 0.55, h * 0.4, 8), 0xeaf1ff, 0, y + h * 0.33, 0); });
  });
  snowman(room).position.set(1.9, 0.55, -6.2);
  const peek = reindeer(room); peek.position.set(0.15, 1.05, -4.75);

  const FLAKES = 900, flakes = new Float32Array(FLAKES * 3);
  for (let i = 0; i < FLAKES; i++) flakes.set([Math.random() * 16 - 7, 0.4 + Math.random() * 6.6, -4.5 - Math.random() * 8], i * 3);
  const flakeGeo = new THREE.BufferGeometry(); flakeGeo.setAttribute('position', new THREE.BufferAttribute(flakes, 3));
  const dot = document.createElement('canvas'); dot.width = dot.height = 32;
  const dc = dot.getContext('2d'); dc.fillStyle = '#fff'; dc.beginPath(); dc.arc(16, 16, 14, 0, 7); dc.fill();
  const dotTex = new THREE.CanvasTexture(dot);
  const snow = new THREE.Points(flakeGeo, new THREE.PointsMaterial({ size: 0.09, map: dotTex, transparent: true, depthWrite: false }));
  snow.frustumCulled = false; scene.add(snow);

  /* fireplace on the left wall */
  const fp = grp(room, -4.62, 0, -1.1); fp.rotation.y = Math.PI / 2;
  const BRICK = 0x93412f;
  add(fp, box(0.65, 2.2, 0.8), BRICK, -0.98, 1.1, 0); add(fp, box(0.65, 2.2, 0.8), BRICK, 0.98, 1.1, 0); add(fp, box(2.6, 0.65, 0.8), BRICK, 0, 1.88, 0);
  add(fp, box(1.35, 1.6, 0.1), B(0x140806), 0, 0.8, -0.3); add(fp, box(3.1, 0.18, 1.05), 0x4e2c1a, 0, 2.3, 0.05); add(fp, box(2.9, 0.14, 1.5), 0x77706c, 0, 0.07, 0.25);
  add(fp, box(1.9, 2.7, 0.5), BRICK, 0, 3.7, -0.15);
  add(fp, cyl(0.11, 0.11, 1.1, 8), 0x3a2114, 0, 0.28, 0.05).rotation.z = Math.PI / 2;
  const flames = [[-0.3, 0.55, 0xff6a1f], [0, 0.9, 0xff8a2a], [0.3, 0.62, 0xff6a1f], [-0.1, 0.45, 0xffd060], [0.14, 0.5, 0xffe08a]]
    .map(([x, h, c], i) => ({ f: add(fp, cone(0.2, h, 6), B(c), x, 0.35 + h / 2, i > 2 ? 0.2 : 0.05), h, i }));
  [[-0.9, 0xb8293a], [0, 0xfdf6e8], [0.9, 0x2f8a66]].forEach(([x, c]) => {
    const s = grp(fp, x, 1.85, 0.48);
    add(s, box(0.26, 0.5, 0.09), c); add(s, box(0.32, 0.14, 0.11), 0xfdf6e8, 0, 0.28, 0); add(s, box(0.24, 0.2, 0.09), c, 0.14, -0.25, 0);
  });
  for (let i = 0; i < 12; i++) add(fp, sph(0.17), 0x2a6b46, -1.4 + i * 0.255, 2.47, 0.3);
  add(fp, cyl(0.2, 0.2, 0.1, 20), 0xf0c25c, 0, 3.35, 0.14).rotation.x = Math.PI / 2; add(fp, cyl(0.15, 0.15, 0.12, 20), 0xfdf6e8, 0, 3.35, 0.15).rotation.x = Math.PI / 2;

  /* rug, armchair, santa, side table, cat */
  add(room, cyl(2.5, 2.5, 0.03, 48), 0xf1e2c4, -0.5, 0.015, 0.4, [1, 1, 0.75]); add(room, cyl(2.3, 2.3, 0.035, 48), 0x9e2434, -0.5, 0.022, 0.4, [1, 1, 0.75]);
  const seat = grp(room, -1.7, 0, -1.5); seat.rotation.y = 0.55;
  const L = 0x1f6f62;
  add(seat, box(1.75, 0.5, 1.4), L, 0, 0.42, 0); add(seat, box(1.75, 2, 0.35), L, 0, 1.5, -0.62); add(seat, cyl(0.18, 0.18, 1.75), L, 0, 2.52, -0.62).rotation.z = Math.PI / 2;
  [-1, 1].forEach((s) => {
    add(seat, box(0.3, 0.7, 1.4), L, s * 0.9, 0.72, 0); add(seat, cyl(0.2, 0.2, 1.42), L, s * 0.9, 1.08, 0).rotation.x = Math.PI / 2;
    [-0.55, 0.55].forEach((z) => add(seat, cyl(0.08, 0.05, 0.18, 6), 0x3a2114, s * 0.75, 0.09, z));
  });
  const sn = santa(seat); sn.g.position.set(0, 0.68, 0.05);
  const tb = grp(room, -3.5, 0, 0.7);
  add(tb, cyl(0.45, 0.45, 0.08, 20), 0x4e2c1a, 0, 0.85, 0); add(tb, cyl(0.07, 0.09, 0.82, 8), 0x4e2c1a, 0, 0.42, 0); add(tb, cyl(0.3, 0.3, 0.06, 16), 0x4e2c1a, 0, 0.04, 0);
  add(tb, cyl(0.13, 0.11, 0.24), 0xfdf6e8, 0.12, 1.01, 0); [0, 1, 2].forEach((i) => add(tb, cyl(0.14, 0.14, 0.05), 0xc98a4a, -0.17, 0.92 + i * 0.055, 0.08));
  const kit = cat(room); kit.position.set(0.1, 0.04, 0.7); kit.rotation.y = -0.2;

  /* tree and presents */
  const LC = [0xffd45e, 0xff5a4f, 0x7fe0a0, 0x6fb7ff];
  const bulbList = [];
  const bulb = (parent, color, x, y, z, r, phase) => bulbList.push({ parent, p: new THREE.Vector3(x, y, z), c: lin(color), r, phase });
  const tree = grp(room, 3.55, 0, -2.5);
  add(tree, cyl(0.2, 0.25, 0.7), 0x4e2c1a, 0, 0.35, 0);
  [[1.35, 1.4, 0.55], [1.1, 1.3, 1.35], [0.85, 1.2, 2.1], [0.55, 1, 2.8]].forEach(([r, h, y0], t) => {
    add(tree, cone(r, h, 11), t % 2 ? 0x23764e : 0x1d6544, 0, y0 + h / 2, 0);
    for (let i = 0, n = 11 - t * 2; i < n; i++) {
      const f = 0.1 + (i * 0.37) % 0.55, a = i / n * 6.283 + t, rr = r * (1 - f) + 0.05;
      const x = Math.cos(a) * rr, y = y0 + f * h, z = Math.sin(a) * rr;
      if (i % 2) bulb(tree, LC[(i + t) % 4], x, y, z, 0.07, i * 1.7 + t);
      else add(tree, sph(0.1), [0xc0283a, 0xf0c25c, 0xfdf6e8][(i / 2 + t) % 3], x, y, z);
    }
  });
  const starShape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = i / 10 * 6.283 + Math.PI / 2, r = i % 2 ? 0.13 : 0.32;
    starShape[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
  }
  add(tree, new THREE.ExtrudeGeometry(starShape, { depth: 0.1, bevelEnabled: false }), B(0xffd45e), 0, 3.98, -0.05);
  [[2.2, -1.5, 0.55, 0x2f8a66], [3.1, -1, 0.65, 0xb8293a], [4.2, -1.15, 0.5, 0x3d6fb0], [2.5, -0.6, 0.4, 0xd9922e], [3.9, -0.35, 0.45, 0x7a4a9c]].forEach(([x, z, s, c], i) => {
    const g = grp(room, x, s / 2, z); g.rotation.y = i * 0.7;
    add(g, box(s, s, s), c); add(g, box(s + 0.02, s + 0.02, s * 0.16), 0xf0c25c); add(g, box(s * 0.16, s + 0.02, s + 0.02), 0xf0c25c); add(g, sph(s * 0.15), 0xf0c25c, 0, s / 2 + 0.05, 0);
  });
  for (let i = 0; i < 26; i++) bulb(room, LC[i % 4], -4.7 + i * 0.375, 4.85 - Math.abs(Math.sin(i / 26 * Math.PI * 4)) * 0.28, -3.95, 0.07, i);

  /* ---------- billboard: standing wooden sign, its face is a canvas texture ---------- */
  const board = grp(room, BOARD.x, 0, BOARD.z); board.rotation.y = BOARD.yaw;
  [-1, 1].forEach((x) => { add(board, box(0.12, 2.5, 0.12), 0x4e2c1a, x * 1.05, 1.25, -0.1); add(board, box(0.16, 0.08, 0.7), 0x4e2c1a, x * 1.05, 0.04, -0.1); });
  add(board, box(2.5, 1.9, 0.12), 0x7b4a2b, 0, 1.6, -0.04); add(board, box(2.7, 0.14, 0.24), 0xf4f7ff, 0, 2.6, -0.04);
  const paint = document.createElement('canvas'); paint.width = 1024; paint.height = 760;
  const pc = paint.getContext('2d');
  const boardTex = new THREE.CanvasTexture(paint);
  boardTex.encoding = THREE.sRGBEncoding;
  boardTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  add(board, new THREE.PlaneGeometry(2.3, 1.707), new THREE.MeshBasicMaterial({ map: boardTex, toneMapped: false }), 0, 1.6, 0.03);
  for (let i = 0; i < 9; i++) bulb(board, LC[i % 4], -1.12 + i * 0.28, 2.5, 0.08, 0.045, i * 2);

  /* every bulb in one draw call */
  scene.updateMatrixWorld(true);
  const bulbs = new THREE.InstancedMesh(sph(1), new THREE.MeshBasicMaterial({ toneMapped: false }), bulbList.length);
  const mat4 = new THREE.Matrix4(), quat = new THREE.Quaternion(), size = new THREE.Vector3(), tint = new THREE.Color();
  bulbList.forEach((b, i) => {
    b.parent.localToWorld(b.p);
    bulbs.setMatrixAt(i, mat4.compose(b.p, quat, size.setScalar(b.r)));
    bulbs.setColorAt(i, b.c);
  });
  bulbs.frustumCulled = false; scene.add(bulbs);

  bake(room, [sn.head, peek, kit, board]);
  [sn.head, peek, kit, board].forEach((g) => bake(g));

  /* ---------- lights ---------- */
  scene.add(new THREE.HemisphereLight(lin(0xbcd0ff), lin(0x4a2a20), 0.55));
  const key = new THREE.DirectionalLight(lin(0xffe3bd), 0.75);
  key.position.set(5, 9, 8); key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -0.001;
  Object.assign(key.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8 });
  scene.add(key);
  const fire = new THREE.PointLight(lin(0xff7a2e), 2, 10); fire.position.set(-3.6, 1, -1.1); scene.add(fire);
  const treeLight = new THREE.PointLight(lin(0xffd27a), 0.8, 6); treeLight.position.set(3, 2.4, -1.2); scene.add(treeLight);

  /* ---------- billboard painting ---------- */
  let content = { open: false, title: 'Wishlists', subtitle: '' };
  const family = (name, fallback) => {
    const read = (el) => (el ? getComputedStyle(el).getPropertyValue(name).trim() : '');
    const v = read(document.documentElement) || read(document.body);
    return v ? `${v}, ${fallback}` : fallback;
  };
  function ellipsize(text, max) {
    const s = String(text || '').replace(/\s+/g, ' ').trim();
    if (pc.measureText(s).width <= max) return s;
    const chars = Array.from(s);
    while (chars.length && pc.measureText(chars.join('').trimEnd() + '…').width > max) chars.pop();
    return chars.join('').trimEnd() + '…';
  }
  /** Shrinks the heading toward `min` before cutting it. */
  function heading(text, y, px, min, font) {
    let s = px;
    pc.font = `${s}px ${font}`;
    while (s > min && pc.measureText(text).width > 920) { s -= 4; pc.font = `${s}px ${font}`; }
    pc.fillText(ellipsize(text, 920), 512, y);
  }
  function draw() {
    const display = family('--font-display', 'Georgia, serif'), body = family('--font-body', 'system-ui, sans-serif');
    pc.fillStyle = '#fbf2dd'; pc.fillRect(0, 0, 1024, 760);
    pc.strokeStyle = '#b8293a'; pc.lineWidth = 8; pc.setLineDash([22, 14]); pc.strokeRect(22, 22, 980, 716); pc.setLineDash([]);
    pc.textAlign = 'center'; pc.fillStyle = '#b8293a';
    if (content.open) {
      heading(content.title, 122, 74, 48, display);
      const wishes = (content.wishes || []).slice(0, 5);
      pc.textAlign = 'left';
      wishes.forEach((w, i) => {
        const y = 212 + i * 106;
        pc.fillStyle = ['#2f8a66', '#b8293a', '#3d6fb0', '#d9922e', '#7a4a9c'][i]; pc.fillRect(80, y - 30, 44, 44);
        pc.fillStyle = '#f0c25c'; pc.fillRect(98, y - 30, 8, 44);
        pc.fillStyle = '#2b1a14'; pc.font = `800 46px ${body}`;
        pc.fillText(ellipsize(w.title, 800), 160, w.note ? y : y + 20);
        if (w.note) { pc.font = `500 36px ${body}`; pc.fillText(ellipsize(w.note, 800), 160, y + 42); }
      });
      pc.textAlign = 'center';
      if (!wishes.length) { pc.fillStyle = '#1f5440'; pc.font = `800 56px ${body}`; pc.fillText('No wishes yet', 512, 420); }
      pc.fillStyle = '#1f5440'; pc.font = `800 30px ${body}`; pc.fillText(ellipsize(content.footer, 900), 512, 725);
    } else {
      heading(content.title, 300, 104, 60, display);
      pc.fillStyle = '#1f5440'; pc.fillRect(262, 420, 500, 110);
      pc.fillStyle = '#fbf2dd'; pc.font = `800 52px ${body}`; pc.fillText('Tap to read', 512, 494);
      pc.fillStyle = '#2b1a14'; pc.font = `500 38px ${body}`; pc.fillText(ellipsize(content.subtitle, 900), 512, 624);
    }
    boardTex.needsUpdate = true;
  }

  /* ---------- guests ---------- */
  const SKINS = [0xe8b08a, 0xc98a5e, 0xf0c3a0, 0xb9794f], HAIRS = [0x3a2418, 0x15100e, 0x6a3c1c, 0x2a1a14];
  const hashId = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
  const part = (build) => { const g = grp(null); build(g); return merge(g); };
  // Every guest shares these shapes. Hoodie shapes are painted white or grey and tinted by one material per color.
  const GEO = {
    leg: part((l) => { add(l, cyl(0.12, 0.11, 0.42), 0x2c3550, 0, -0.2, 0); add(l, box(0.24, 0.17, 0.34), 0x6b3a22, 0, -0.46, 0.05); }),
    hoodie: part((g) => { add(g, cyl(0.27, 0.34, 0.62), 0xffffff, 0, 0.84, 0); add(g, box(0.28, 0.16, 0.06), 0xd0d0d0, 0, 0.74, 0.31); }),
    trim: part((g) => {
      add(g, cyl(0.345, 0.35, 0.09), 0xfdf6e8, 0, 0.55, 0);
      add(g, torus(0.22, 0.085), 0xb8293a, 0, 1.17, 0).rotation.x = Math.PI / 2;
      add(g, box(0.15, 0.38, 0.07), 0xb8293a, 0.13, 0.99, 0.3).rotation.z = 0.12;
    }),
    sleeve: part((a) => add(a, cyl(0.095, 0.085, 0.46), 0xffffff, 0, -0.23, 0)),
    mitten: part((a) => add(a, sph(0.095), 0xb8293a, 0, -0.5, 0)),
  };
  const heads = new Map();
  function headGeo(v) {
    let geo = heads.get(v);
    if (geo) return geo;
    geo = part((h) => {
      add(h, sph(0.34), SKINS[v]); add(h, sph(0.355), HAIRS[v], 0, 0.04, -0.07, [1.02, 1, 0.9]);
      [-1, 1].forEach((s) => { add(h, sph(0.045), 0x1d1518, s * 0.12, 0, 0.32); add(h, sph(0.06), 0xe98f80, s * 0.2, -0.09, 0.27, [1, 0.7, 0.4]); });
      add(h, sph(0.04), 0xd99670, 0, -0.06, 0.34); add(h, box(0.12, 0.022, 0.02), 0x7a2f2a, 0, -0.15, 0.31);
      add(h, new THREE.SphereGeometry(0.37, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.42), 0x2f8a66, 0, 0.06, -0.02).rotation.x = -0.18;
      add(h, torus(0.35, 0.06, 8, 20), 0xfdf6e8, 0, 0.17, 0).rotation.x = Math.PI / 2 - 0.18; add(h, sph(0.11), 0xfdf6e8, 0, 0.45, -0.1);
    });
    heads.set(v, geo);
    return geo;
  }
  const sweaters = new Map();
  const sweaterMat = (color) => {
    let m = sweaters.get(color);
    if (!m) { m = new THREE.MeshStandardMaterial({ color: lin(color), vertexColors: true, roughness: 0.85, flatShading: true }); sweaters.set(color, m); }
    return m;
  };

  const guests = new Map();
  /** Positions of guests who left the list, so a later sync puts them back where they stood. */
  const remembered = new Map();
  let meId = null, guestScale = 1;

  function buildGuest(d) {
    const h = hashId(d.id);
    const rootG = grp(scene), body = grp(rootG);
    const mesh = (parent, geo, material, cast) => { const m = new THREE.Mesh(geo, material); m.castShadow = !!cast; parent.add(m); return m; };
    const legs = [-1, 1].map((s) => { const l = grp(body, s * 0.16, 0.55, 0); mesh(l, GEO.leg, solid); return l; });
    const sw = sweaterMat(d.sweater);
    const tinted = [mesh(body, GEO.hoodie, sw, true)];
    mesh(body, GEO.trim, solid);
    const arms = [-1, 1].map((s) => {
      const a = grp(body, s * 0.33, 1.08, 0); a.rotation.z = s * 0.18;
      tinted.push(mesh(a, GEO.sleeve, sw)); mesh(a, GEO.mitten, solid);
      return a;
    });
    const head = grp(body, 0, 1.52, 0);
    mesh(head, headGeo(h % 4), solid, true);
    const el = document.createElement('div');
    labels.appendChild(el);
    return { id: d.id, root: rootG, body, legs, arms, head, tinted, el, x: 0, z: 0, goal: null, stuck: 0, gait: 0, last: '', phase: (h % 628) / 100 };
  }

  function setGuests(list, me) {
    const nextMe = me || null;
    if (nextMe !== meId) stopMe(false);
    meId = nextMe;
    const keep = new Set(list.map((d) => d.id));
    guests.forEach((g, id) => {
      if (keep.has(id)) return;
      remembered.set(id, { x: g.x, z: g.z, ry: g.root.rotation.y });
      scene.remove(g.root); g.el.remove(); guests.delete(id);
    });
    list.forEach((d, i) => {
      let g = guests.get(d.id);
      if (!g) {
        g = buildGuest(d);
        const at = remembered.get(d.id) || { ...SPOTS[i % SPOTS.length], ry: 0.3 + Math.sin(g.phase) * 0.4 };
        g.x = at.x; g.z = at.z; g.root.rotation.y = at.ry;
        g.root.position.set(g.x, 0, g.z);
        guests.set(d.id, g);
      }
      const sw = sweaterMat(d.sweater);
      g.tinted.forEach((m) => { m.material = sw; });
      const mine = d.id === meId, cls = mine ? 'label you' : 'label', text = mine ? `${d.name} (you)` : d.name;
      if (g.el.className !== cls) g.el.className = cls;
      if (g.el.textContent !== text) g.el.textContent = text;
    });
    guestScale = list.length > 14 ? Math.max(0.8, 1 - (list.length - 14) * 0.015) : 1;
  }

  /* ---------- walking ---------- */
  const marker = add(scene, torus(0.22, 0.035, 8, 24), B(0xf0c25c), 0, 0.07, 0);
  marker.rotation.x = Math.PI / 2; marker.visible = false;
  const held = new Map();
  let meMoving = false, sentAt = 0;
  const myGuest = () => (meId ? guests.get(meId) : undefined);
  const round = (n) => Math.round(n * 100) / 100;
  function report(g, tx, tz) {
    sentAt = performance.now();
    if (onWalk) onWalk({ x: round(g.x), z: round(g.z), tx: round(clamp(tx, BOUNDS.x0, BOUNDS.x1)), tz: round(clamp(tz, BOUNDS.z0, BOUNDS.z1)) });
  }
  /** Drop my destination and held keys. `tell` reports where I ended up. */
  function stopMe(tell) {
    const g = myGuest();
    held.clear(); marker.visible = false;
    const busy = meMoving || !!(g && g.goal);
    meMoving = false;
    if (!g) return;
    g.goal = null;
    if (tell && busy) report(g, g.x, g.z);
  }
  function walkTo(x, z, thenRead) {
    const g = myGuest();
    if (!g) return;
    x = clamp(x, BOUNDS.x0, BOUNDS.x1); z = clamp(z, BOUNDS.z0, BOUNDS.z1);
    g.goal = { x, z, thenRead }; g.stuck = 0;
    marker.position.set(x, 0.07, z); marker.visible = !thenRead;
    meMoving = true;
    report(g, x, z);
  }
  /** One step toward a direction, pushed out of furniture and kept in the room. Returns the distance covered. */
  function stride(g, dx, dz, step, dt) {
    const len = Math.hypot(dx, dz);
    if (!len) return 0;
    const ox = g.x, oz = g.z;
    g.x += dx / len * step; g.z += dz / len * step;
    for (const [cx, cz, r] of SOLID) {
      const ex = g.x - cx, ez = g.z - cz, d = Math.hypot(ex, ez), min = r + RADIUS;
      if (d < min && d > 0) { g.x = cx + ex / d * min; g.z = cz + ez / d * min; }
    }
    g.x = clamp(g.x, BOUNDS.x0, BOUNDS.x1); g.z = clamp(g.z, BOUNDS.z0, BOUNDS.z1);
    const turn = Math.atan2(dx, dz) - g.root.rotation.y;
    g.root.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * Math.min(1, dt * 12);
    return Math.hypot(g.x - ox, g.z - oz);
  }
  function moveGuestFrame(g, dt, time) {
    const mine = g.id === meId;
    let covered = 0, read = false;
    const kx = mine ? (held.size ? dirs('right') - dirs('left') : 0) : 0;
    const kz = mine ? (held.size ? dirs('down') - dirs('up') : 0) : 0;
    if (kx || kz) {
      g.goal = null; marker.visible = false;
      const dx = kx * Math.cos(cam.yaw) + kz * Math.sin(cam.yaw), dz = -kx * Math.sin(cam.yaw) + kz * Math.cos(cam.yaw);
      covered = stride(g, dx, dz, dt * SPEED, dt);
      meMoving = true;
      // Aim a little ahead so others keep walking between reports.
      if (performance.now() - sentAt >= 200) { const n = 0.8 / Math.hypot(dx, dz); report(g, g.x + dx * n, g.z + dz * n); }
    } else if (g.goal) {
      const dx = g.goal.x - g.x, dz = g.goal.z - g.z, left = Math.hypot(dx, dz);
      if (left > ARRIVE) {
        const step = Math.min(dt * SPEED, left);
        covered = stride(g, dx, dz, step, dt);
        g.stuck = covered < step * 0.35 ? g.stuck + dt : 0;
      }
      if (left <= ARRIVE || g.stuck > 0.5) {
        read = mine && g.goal.thenRead;
        g.goal = null;
        if (mine) { marker.visible = false; meMoving = false; report(g, g.x, g.z); }
      }
    } else if (mine && meMoving) {
      meMoving = false;
      report(g, g.x, g.z);
    }

    const walking = covered > 0.001;
    g.gait = walking ? g.gait + dt * 11 : 0;
    const swing = walking ? Math.sin(g.gait) * 0.7 : 0;
    g.legs[0].rotation.x = swing; g.legs[1].rotation.x = -swing;
    g.arms[0].rotation.x = -swing * 0.8; g.arms[1].rotation.x = swing * 0.8;
    g.body.position.y = still ? 0 : walking ? Math.abs(Math.cos(g.gait)) * 0.06 : Math.sin(time * 2 + g.phase) * 0.012;
    g.head.rotation.y = walking ? 0 : Math.sin(time * 0.7 + g.phase) * 0.2;
    g.root.position.set(g.x, 0, g.z);
    g.root.scale.setScalar(guestScale);
    if (read && onBoard) onBoard();
  }
  const dirs = (d) => { for (const v of held.values()) if (v === d) return 1; return 0; };

  function moveGuest(id, walk) {
    const g = guests.get(id);
    if (!g || id === meId || !walk || ![walk.x, walk.z, walk.tx, walk.tz].every(Number.isFinite)) return;
    const stamp = `${walk.x},${walk.z},${walk.tx},${walk.tz}`;
    if (stamp === g.last) return; // a repeat for newcomers; acting on it again could pull a walker back
    const x = clamp(walk.x, BOUNDS.x0, BOUNDS.x1), z = clamp(walk.z, BOUNDS.z0, BOUNDS.z1);
    if (!g.last || Math.hypot(x - g.x, z - g.z) > SNAP) { g.x = x; g.z = z; }
    g.last = stamp;
    g.goal = { x: clamp(walk.tx, BOUNDS.x0, BOUNDS.x1), z: clamp(walk.tz, BOUNDS.z0, BOUNDS.z1) };
    g.stuck = 0;
  }

  /* ---------- camera ---------- */
  /** `cur` eases toward `goal`: the part of the canvas that UI does not cover. */
  const goal = { x: 0, y: 0, w: 1, h: 1 }, cur = { x: 0, y: 0, w: 1, h: 1 };
  const cam = { target: new THREE.Vector3(0, 1.6, -1.2), dist: 17, yaw: 0.32, pitch: 0.34 };
  let yawDrag = 0, pitchDrag = 0, width = 0, height = 0, framed = false;
  const aim = new THREE.Vector3();
  function updateCamera(k) {
    for (const p of ['x', 'y', 'w', 'h']) cur[p] += (goal[p] - cur[p]) * k;
    const asp = cur.w / cur.h;
    camera.aspect = asp;
    camera.setViewOffset(cur.w, cur.h, -cur.x, -cur.y, width, height);
    const tan = Math.tan(camera.fov * Math.PI / 360);
    const open = content.open;
    if (open) aim.set(BOARD.x, 1.6, BOARD.z); else aim.set(0, 1.6, -1.2);
    const need = open ? Math.max(3.8, 1.4 / (tan * asp), 1.2 / tan) : Math.max(17, (asp < 1 ? 5.6 : 6) / (tan * asp));
    cam.target.lerp(aim, k);
    cam.dist += (need - cam.dist) * k;
    cam.yaw += ((open ? BOARD.yaw : 0.32 + yawDrag) - cam.yaw) * k;
    cam.pitch += ((open ? 0.03 : 0.34 + pitchDrag) - cam.pitch) * k;
    const flat = Math.cos(cam.pitch) * cam.dist;
    camera.position.set(cam.target.x + Math.sin(cam.yaw) * flat, cam.target.y + Math.sin(cam.pitch) * cam.dist, cam.target.z + Math.cos(cam.yaw) * flat);
    camera.lookAt(cam.target);
    camera.updateMatrixWorld();
  }
  function fit() {
    const w = root.clientWidth, h = root.clientHeight;
    if (!w || !h) return;
    const s = insets ? insets() : { top: 0, bottom: 0 };
    let top = Math.max(0, s.top || 0), bottom = Math.max(0, s.bottom || 0), right = 0;
    // A `.panel` docked at the side covers width, not height.
    const panel = root.querySelector('.panel');
    if (panel) {
      const r = root.getBoundingClientRect(), p = panel.getBoundingClientRect(), left = p.left - r.left;
      if (p.width && left > w * 0.35) {
        right = Math.max(0, w - left);
        if (bottom >= r.bottom - p.top - 2) bottom = 0;
      }
    }
    let free = h - top - bottom;
    if (free < 150) { top = Math.min(top, h * 0.15); free = h * 0.42; }
    goal.x = 0; goal.y = top; goal.w = Math.max(1, w - right); goal.h = free;
    if (w !== width || h !== height) {
      width = w; height = h;
      renderer.setSize(w, h, false);
      Object.assign(cur, goal);
    }
    updateCamera(framed ? 0 : 1);
    framed = true;
    renderer.render(scene, camera);
  }

  /* ---------- pointer and keyboard ---------- */
  const ray = new THREE.Raycaster(), floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit = new THREE.Vector3(), ndc = new THREE.Vector2();
  function cast(e) {
    const r = canvas.getBoundingClientRect();
    ndc.set((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2);
    ray.setFromCamera(ndc, camera);
  }
  const overBoard = () => ray.intersectObject(board, true).length > 0;
  let drag = null;
  const onDown = (e) => {
    if (drag || (e.pointerType === 'mouse' && e.button !== 0)) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0 };
    canvas.setPointerCapture(e.pointerId);
  };
  const onMove = (e) => {
    if (!drag) {
      if (e.pointerType === 'mouse') { cast(e); canvas.style.cursor = !content.open && overBoard() ? 'pointer' : content.open ? 'default' : 'grab'; }
      return;
    }
    if (e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.x = e.clientX; drag.y = e.clientY; drag.moved += Math.abs(dx) + Math.abs(dy);
    if (content.open || drag.moved <= 8) return;
    canvas.style.cursor = 'grabbing';
    yawDrag = clamp(yawDrag - dx * 0.005, -0.5, 0.5);
    pitchDrag = clamp(pitchDrag + dy * 0.004, -0.15, 0.35);
  };
  const onUp = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const tap = drag.moved <= 8;
    drag = null;
    canvas.style.cursor = 'grab';
    if (!tap || content.open) return;
    cast(e);
    if (overBoard()) {
      if (myGuest()) walkTo(READ.x, READ.z, true);
      else if (onBoard) onBoard();
      return;
    }
    if (myGuest() && ray.ray.intersectPlane(floorPlane, hit) && Math.abs(hit.x) < 5 && hit.z > -3.9 && hit.z < 4.2) walkTo(hit.x, hit.z, false);
  };
  const onCancel = (e) => { if (drag && e.pointerId === drag.id) drag = null; };
  const onKeyDown = (e) => {
    const dir = KEYS[e.code];
    if (!dir || content.open || !myGuest() || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    const el = e.target;
    if (el && el.closest && el.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), dialog, [role="dialog"]')) return;
    e.preventDefault();
    held.set(e.code, dir);
  };
  const onKeyUp = (e) => { held.delete(e.code); };
  const onBlur = () => held.clear();
  const before = { cursor: canvas.style.cursor, touchAction: canvas.style.touchAction };
  canvas.style.cursor = 'grab'; canvas.style.touchAction = 'none';
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onCancel);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);

  /* ---------- loop ---------- */
  const clock = new THREE.Clock(), v = new THREE.Vector3();
  let time = 0, raf = 0, dead = false;
  function hidesBoard(g) {
    const dx = g.x - BOARD.x, dz = g.z - BOARD.z, lx = dx * BC - dz * BS, lz = dx * BS + dz * BC;
    return lz > -0.35 && Math.abs(lx) < 1.4 * Math.max(0, 1 - lz / cam.dist) + 0.55;
  }
  function placeLabel(g) {
    v.set(g.x, 2.2 * guestScale, g.z).project(camera);
    const show = !content.open && v.z < 1;
    g.el.style.display = show ? '' : 'none';
    if (show) g.el.style.transform = `translate(${(v.x + 1) / 2 * width}px, ${(1 - v.y) / 2 * height}px) translate(-50%, -100%)`;
  }
  function animateRoom(dt) {
    if (still) return;
    for (let i = 0; i < FLAKES; i++) {
      flakes[i * 3 + 1] -= dt * (0.4 + (i % 5) * 0.1);
      flakes[i * 3] += Math.sin(time + i) * 0.002;
      if (flakes[i * 3 + 1] < 0.4) flakes[i * 3 + 1] = 7;
    }
    flakeGeo.attributes.position.needsUpdate = true;
    fire.intensity = 1.8 + Math.sin(time * 11) * 0.2 + Math.sin(time * 23) * 0.15;
    flames.forEach(({ f, h, i }) => { const s = 1 + Math.sin(time * 9 + i * 2) * 0.2; f.scale.y = s; f.position.y = 0.35 + h * s / 2; });
    bulbList.forEach((b, i) => bulbs.setColorAt(i, tint.copy(b.c).multiplyScalar(0.7 + 0.3 * Math.sin(time * 2 + b.phase))));
    bulbs.instanceColor.needsUpdate = true;
    sn.head.rotation.z = Math.sin(time * 0.8) * 0.06;
    peek.position.y = 1.05 + Math.sin(time * 0.7) * 0.1;
    kit.scale.y = 1 + Math.sin(time * 1.5) * 0.025;
  }
  function frame() {
    if (dead) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.min(clock.getDelta(), 0.1);
    if (!still) time += dt;
    if (!width) return;
    updateCamera(still ? 1 : 1 - Math.exp(-dt * 4));
    animateRoom(dt);
    guests.forEach((g) => {
      moveGuestFrame(g, dt, time);
      g.root.visible = !(content.open && hidesBoard(g));
      placeLabel(g);
    });
    if (content.open) marker.visible = false;
    renderer.render(scene, camera);
  }

  draw();
  const ro = new ResizeObserver(fit);
  ro.observe(root);
  fit();
  raf = requestAnimationFrame(frame);
  if (document.fonts) {
    const redraw = () => { if (!dead) draw(); };
    const display = family('--font-display', 'Georgia, serif'), body = family('--font-body', 'system-ui, sans-serif');
    Promise.all([`74px ${display}`, `800 46px ${body}`, `500 36px ${body}`].map((f) => document.fonts.load(f))).then(redraw, redraw);
    document.fonts.ready.then(redraw);
  }

  function setBoard(next) {
    if (next.open && !content.open) { stopMe(true); yawDrag = pitchDrag = 0; }
    content = next;
    draw();
  }

  function dispose() {
    if (dead) return;
    dead = true;
    cancelAnimationFrame(raf);
    ro.disconnect();
    canvas.removeEventListener('pointerdown', onDown);
    canvas.removeEventListener('pointermove', onMove);
    canvas.removeEventListener('pointerup', onUp);
    canvas.removeEventListener('pointercancel', onCancel);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onBlur);
    Object.assign(canvas.style, before);
    labels.textContent = '';
    guests.clear();
    scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
    Object.values(GEO).forEach((g) => g.dispose());
    heads.forEach((g) => g.dispose());
    [solid, ...glowMats.values(), ...sweaters.values()].forEach((m) => m.dispose());
    boardTex.dispose(); dotTex.dispose();
    bulbs.dispose();
    if (key.shadow.map) key.shadow.map.dispose();
    renderer.dispose();
  }

  return { setGuests, moveGuest, setBoard, refit: fit, dispose };
}
