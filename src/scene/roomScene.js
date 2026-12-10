import * as THREE from 'three';

const LOCAL_VISITOR_ID = '__visitor__';
const ROOM_BOUNDS = { minX: -10.5, maxX: 10.5, minZ: -4.5, maxZ: 8.5 };
const PLAYER_RADIUS = 0.42;
const MOVE_SPEED = 4.3;

const COLLIDERS = [
  // Fireplace + stone hearth
  { minX: -9.15, maxX: -5.25, minZ: -5.5, maxZ: -3.95 },
  // Santa's leather armchair
  { minX: -5.5, maxX: -3.7, minZ: -4.15, maxZ: -2.45 },
  // Hero Christmas tree & presents cluster
  { minX: 6.45, maxX: 10.45, minZ: -5.2, maxZ: -1.35 },
  // Low wooden coffee table
  { minX: -1.25, maxX: 1.25, minZ: 1.3, maxZ: 2.7 },
  // Cozy plush sofa
  { minX: -1.8, maxX: 1.8, minZ: 3.3, maxZ: 4.6 },
  // Right plush accent armchair
  { minX: 2.6, maxX: 4.0, minZ: 1.3, maxZ: 2.7 },
  // Left wall console table
  { minX: -11.5, maxX: -9.85, minZ: 0.75, maxZ: 2.85 },
  // Right wall credenza / holiday nook
  { minX: 9.85, maxX: 11.5, minZ: 1.15, maxZ: 3.25 },
];

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function shortestAngleDiff(from, to) {
  let d = (to - from + Math.PI) % (Math.PI * 2);
  if (d < 0) d += Math.PI * 2;
  return d - Math.PI;
}

function fillRoundRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function hexCss(num) {
  const safe = typeof num === 'number' && Number.isFinite(num) ? num : 0xc2283a;
  return '#' + (safe >>> 0).toString(16).padStart(6, '0');
}

function resolveAxisX(x, z) {
  let nx = clamp(x, ROOM_BOUNDS.minX, ROOM_BOUNDS.maxX);
  for (let i = 0; i < COLLIDERS.length; i++) {
    const c = COLLIDERS[i];
    const minX = c.minX - PLAYER_RADIUS;
    const maxX = c.maxX + PLAYER_RADIUS;
    const minZ = c.minZ - PLAYER_RADIUS;
    const maxZ = c.maxZ + PLAYER_RADIUS;
    if (z > minZ && z < maxZ && nx > minX && nx < maxX) {
      nx = nx - minX < maxX - nx ? minX : maxX;
    }
  }
  return clamp(nx, ROOM_BOUNDS.minX, ROOM_BOUNDS.maxX);
}

function resolveAxisZ(x, z) {
  let nz = clamp(z, ROOM_BOUNDS.minZ, ROOM_BOUNDS.maxZ);
  for (let i = 0; i < COLLIDERS.length; i++) {
    const c = COLLIDERS[i];
    const minX = c.minX - PLAYER_RADIUS;
    const maxX = c.maxX + PLAYER_RADIUS;
    const minZ = c.minZ - PLAYER_RADIUS;
    const maxZ = c.maxZ + PLAYER_RADIUS;
    if (x > minX && x < maxX && nz > minZ && nz < maxZ) {
      nz = nz - minZ < maxZ - nz ? minZ : maxZ;
    }
  }
  return clamp(nz, ROOM_BOUNDS.minZ, ROOM_BOUNDS.maxZ);
}

function pushOutPoint(x, z) {
  let px = clamp(x, ROOM_BOUNDS.minX, ROOM_BOUNDS.maxX);
  let pz = clamp(z, ROOM_BOUNDS.minZ, ROOM_BOUNDS.maxZ);
  for (let i = 0; i < COLLIDERS.length; i++) {
    const c = COLLIDERS[i];
    const minX = c.minX - PLAYER_RADIUS;
    const maxX = c.maxX + PLAYER_RADIUS;
    const minZ = c.minZ - PLAYER_RADIUS;
    const maxZ = c.maxZ + PLAYER_RADIUS;
    if (px > minX && px < maxX && pz > minZ && pz < maxZ) {
      const dxL = px - minX;
      const dxR = maxX - px;
      const dzT = pz - minZ;
      const dzB = maxZ - pz;
      const minD = Math.min(dxL, dxR, dzT, dzB);
      if (minD === dxL) px = minX;
      else if (minD === dxR) px = maxX;
      else if (minD === dzT) pz = minZ;
      else pz = maxZ;
    }
  }
  return { x: clamp(px, ROOM_BOUNDS.minX, ROOM_BOUNDS.maxX), z: clamp(pz, ROOM_BOUNDS.minZ, ROOM_BOUNDS.maxZ) };
}

function isInsideAnyCollider(x, z, pad = 0.25) {
  const r = PLAYER_RADIUS + pad;
  for (let i = 0; i < COLLIDERS.length; i++) {
    const c = COLLIDERS[i];
    if (x > c.minX - r && x < c.maxX + r && z > c.minZ - r && z < c.maxZ + r) return true;
  }
  return false;
}

/**
 * The walkable 3D Christmas lodge. Imperative on purpose: React hands it guest state and input verbs.
 * Returns null when WebGL is unavailable.
 */
export function createRoomScene({
  root,
  canvas,
  labels,
  bubble,
  insets,
  onSelectGuest,
  onOpenWall,
  onNearWallChange,
  onTalkToSanta,
  onNearSantaChange,
}) {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  } catch (e) {
    return null;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;

  const NIGHT = 0x160c12;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(NIGHT);
  scene.fog = new THREE.Fog(NIGHT, 22, 52);
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 120);

  /* ---------- helpers ---------- */
  const lin = (hex) => new THREE.Color(hex).convertSRGBToLinear();
  const M = (color, o) =>
    new THREE.MeshStandardMaterial(
      Object.assign({ color: lin(color), roughness: 0.84, metalness: 0, flatShading: true }, o || {})
    );
  const B = (color) => new THREE.MeshBasicMaterial({ color: lin(color), toneMapped: false });
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const sph = (r, a = 10, b = 8) => new THREE.SphereGeometry(r, a, b);
  const cyl = (a, b, h, s = 10) => new THREE.CylinderGeometry(a, b, h, s);
  const cone = (r, h, s = 8) => new THREE.ConeGeometry(r, h, s);

  function add(parent, geo, material, x = 0, y = 0, z = 0, shadow = true) {
    const m = new THREE.Mesh(geo, material);
    m.position.set(x, y, z);
    m.castShadow = shadow;
    m.receiveShadow = shadow;
    parent.add(m);
    return m;
  }

  function group(parent, x = 0, y = 0, z = 0) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    parent.add(g);
    return g;
  }

  function canvasTex(size, draw, rx, ry) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    draw(c.getContext('2d'), size);
    const t = new THREE.CanvasTexture(c);
    t.encoding = THREE.sRGBEncoding;
    if (rx) {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(rx, ry);
    }
    return t;
  }

  function starGeo(R, r, depth) {
    const s = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
      const rad = i % 2 ? r : R;
      const x = Math.cos(a) * rad;
      const y = Math.sin(a) * rad;
      if (i) s.lineTo(x, y);
      else s.moveTo(x, y);
    }
    s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false });
    g.translate(0, 0, -depth / 2);
    return g;
  }

  const glowTex = canvasTex(64, (g) => {
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.24, 'rgba(255,255,255,0.44)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
  });

  function glow(parent, color, x, y, z, size, opacity = 0.5) {
    const s = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTex,
        color: lin(color),
        blending: THREE.AdditiveBlending,
        transparent: true,
        opacity,
        depthWrite: false,
        toneMapped: false,
      })
    );
    s.position.set(x, y, z);
    s.scale.setScalar(size);
    parent.add(s);
    return s;
  }

  const twinkles = [];
  function bulb(parent, color, x, y, z, r = 0.065, haloZ = 0.08) {
    const m = add(parent, sph(r, 6, 5), B(color), x, y, z, false);
    const halo = glow(parent, color, x, y, z + haloZ, r * 6.5, 0.38);
    twinkles.push({ m, halo, base: lin(color), phase: Math.random() * 6.28, speed: 1.4 + Math.random() * 2.4 });
    return m;
  }

  const LIGHTS = [0xffd45e, 0xff5a4f, 0x7fe0a0, 0x6fb7ff, 0xfff3dc];

  /* ---------- lights ---------- */
  scene.add(new THREE.HemisphereLight(lin(0xffecd6), lin(0x523042), 0.72));

  const sun = new THREE.DirectionalLight(lin(0xffe6c4), 0.82);
  sun.position.set(6, 14, 9);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, near: 1, far: 42 });
  sun.shadow.bias = -0.0005;
  scene.add(sun);

  const FIRE = 3.2;
  const fireLight = new THREE.PointLight(lin(0xff7d30), FIRE, 14);
  fireLight.position.set(-7.2, 1.25, -3.6);
  scene.add(fireLight);

  const treeLight = new THREE.PointLight(lin(0xffd27a), 1.6, 10);
  treeLight.position.set(8.1, 2.8, -2.5);
  scene.add(treeLight);

  const boardLight = new THREE.PointLight(lin(0xffe7b8), 1.45, 8.5);
  boardLight.position.set(0, 4.15, -4.25);
  scene.add(boardLight);

  const moonLight = new THREE.PointLight(lin(0x88b4ff), 0.7, 9);
  moonLight.position.set(5.4, 3.4, -4.0);
  scene.add(moonLight);

  const parolLight = new THREE.PointLight(lin(0xffd27a), 1.15, 6.5);
  parolLight.position.set(5.4, 3.85, -4.1);
  scene.add(parolLight);

  const lampLight = new THREE.PointLight(lin(0xffcf88), 1.1, 7.5);
  lampLight.position.set(-10.1, 2.0, 1.8);
  scene.add(lampLight);

  /* ---------- architecture & warm wood lodge ---------- */
  const floorTex = canvasTex(
    256,
    (g) => {
      g.fillStyle = '#683b22';
      g.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 8; i++) {
        g.fillStyle = i % 2 ? '#734328' : '#5e341d';
        g.fillRect(0, i * 32, 256, 30);
        g.fillStyle = 'rgba(42,20,10,0.22)';
        g.fillRect(0, i * 32 + 12, 256, 2);
        g.fillStyle = '#472514';
        g.fillRect((i * 97 + 20) % 256, i * 32, 3, 30);
      }
    },
    10,
    9
  );
  const floor = add(
    scene,
    new THREE.PlaneGeometry(26, 24),
    M(0xffffff, { map: floorTex, flatShading: false, roughness: 0.8 }),
    0,
    0,
    3
  );
  floor.rotation.x = -Math.PI / 2;
  floor.castShadow = false;

  let wallTex = canvasTex(
    128,
    (g) => {
      g.fillStyle = '#1f4d3a';
      g.fillRect(0, 0, 128, 128);
      g.fillStyle = '#245842';
      g.fillRect(0, 0, 64, 128);
      g.fillStyle = '#d9b45a';
      g.fillRect(62, 0, 2, 128);
      g.fillRect(126, 0, 2, 128);
    },
    12,
    1
  );
  const sideWallTex = wallTex.clone();
  sideWallTex.needsUpdate = true;
  sideWallTex.repeat.set(9, 1);

  const wallMat = M(0xffffff, { map: wallTex, flatShading: false });
  const sideWallMat = M(0xffffff, { map: sideWallTex, flatShading: false });
  const darkWood = M(0x3a2018);
  const trimWood = M(0x522e1f);
  const beamWood = M(0x331b13);

  // Back wall (Z = -5.5) & Side walls (X = ±11.5)
  const backWall = add(scene, new THREE.PlaneGeometry(23.4, 7.2), wallMat, 0, 3.6, -5.5);
  backWall.castShadow = false;
  const leftWall = add(scene, new THREE.PlaneGeometry(18, 7.2), sideWallMat, -11.5, 3.6, 3.5);
  leftWall.rotation.y = Math.PI / 2;
  leftWall.castShadow = false;
  const rightWall = add(scene, new THREE.PlaneGeometry(18, 7.2), sideWallMat, 11.5, 3.6, 3.5);
  rightWall.rotation.y = -Math.PI / 2;
  rightWall.castShadow = false;

  // Wainscoting + chair rails
  add(scene, box(23.2, 1.32, 0.14), darkWood, 0, 0.66, -5.43);
  add(scene, box(23.3, 0.1, 0.22), trimWood, 0, 1.35, -5.4);
  for (let x = -10.5; x <= 10.5; x += 2.1) {
    add(scene, box(0.08, 1.15, 0.04), trimWood, x, 0.66, -5.35, false);
  }
  [-11.43, 11.43].forEach((wx) => {
    const dir = wx < 0 ? 1 : -1;
    add(scene, box(0.14, 1.32, 18), darkWood, wx, 0.66, 3.5);
    add(scene, box(0.22, 0.1, 18), trimWood, wx + dir * 0.03, 1.35, 3.5);
    for (let z = -4.5; z <= 10.5; z += 2.5) {
      add(scene, box(0.04, 1.15, 0.08), trimWood, wx + dir * 0.08, 0.66, z, false);
    }
  });

  // Ceiling planks + heavy timber beams + side wall posts
  const ceiling = add(scene, new THREE.PlaneGeometry(24, 18.5), M(0x28150f, { flatShading: false }), 0, 6.9, 3.5);
  ceiling.rotation.x = Math.PI / 2;
  ceiling.castShadow = false;
  [-2.6, 1.4, 5.4, 9.4].forEach((bz) => {
    add(scene, box(23.2, 0.34, 0.36), beamWood, 0, 6.65, bz);
    add(scene, box(0.28, 6.8, 0.34), beamWood, -11.38, 3.4, bz);
    add(scene, box(0.28, 6.8, 0.34), beamWood, 11.38, 3.4, bz);
  });
  add(scene, box(23.4, 0.22, 0.22), trimWood, 0, 6.8, -5.42);

  // Draped warm fairy string lights along back wall & side walls
  for (let i = 0; i < 36; i++) {
    const x = -10.5 + i * (21 / 35);
    const sag = Math.abs(Math.sin((i / 35) * Math.PI * 5)) * 0.38;
    bulb(scene, LIGHTS[i % LIGHTS.length], x, 5.85 - sag, -5.36, 0.068, 0.08);
  }
  [-11.32, 11.32].forEach((wx) => {
    const hx = wx < 0 ? 0.08 : -0.08;
    for (let i = 0; i < 18; i++) {
      const z = -4.5 + i * 0.85;
      const sag = Math.abs(Math.sin((i / 17) * Math.PI * 3)) * 0.32;
      bulb(scene, LIGHTS[(i + 2) % LIGHTS.length], wx, 5.35 - sag, z, 0.06, hx);
    }
  });

  /* ---------- blackboard: Christmas Wish Wall (centered on back wall) ---------- */
  const boardGroup = group(scene, 0, 2.68, -5.35);
  const BOARD_W = 5.6;
  const BOARD_H = 2.7;
  const WALL_TEX_W = 2048;
  const WALL_TEX_H = 1024;
  let lastWallSig = null;
  let wallCards = [];

  const boardFrameMat = M(0x4b2a19, { roughness: 0.72 });
  const boardSlateMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.9,
    metalness: 0.02,
    flatShading: false,
  });

  // Wood frame & backing
  add(boardGroup, box(BOARD_W + 0.36, 0.18, 0.16), boardFrameMat, 0, BOARD_H / 2 + 0.09, 0.02);
  add(boardGroup, box(BOARD_W + 0.36, 0.18, 0.16), boardFrameMat, 0, -BOARD_H / 2 - 0.09, 0.02);
  add(boardGroup, box(0.18, BOARD_H, 0.16), boardFrameMat, -BOARD_W / 2 - 0.09, 0, 0.02);
  add(boardGroup, box(0.18, BOARD_H, 0.16), boardFrameMat, BOARD_W / 2 + 0.09, 0, 0.02);
  add(boardGroup, box(BOARD_W + 0.04, BOARD_H + 0.04, 0.06), M(0x1b2822), 0, 0, -0.02);

  // Slate canvas plane
  const boardMesh = add(boardGroup, new THREE.PlaneGeometry(BOARD_W, BOARD_H), boardSlateMat, 0, 0, 0.025, false);
  boardMesh.receiveShadow = true;

  // Chalk tray + colorful chalk sticks + felt eraser
  const chalkTray = add(boardGroup, box(BOARD_W + 0.18, 0.09, 0.22), boardFrameMat, 0, -BOARD_H / 2 - 0.16, 0.1);
  [
    [-1.9, 0xfff8ec, 0.08],
    [-1.55, 0xff9aa2, -0.15],
    [-1.25, 0xffe082, 0.22],
    [1.3, 0xa8e6cf, -0.1],
    [1.65, 0x9ec5ff, 0.18],
  ].forEach(([cx, col, ry]) => {
    const ch = add(boardGroup, cyl(0.022, 0.022, 0.19, 6), M(col, { roughness: 0.95 }), cx, -BOARD_H / 2 - 0.095, 0.14);
    ch.rotation.z = Math.PI / 2;
    ch.rotation.y = ry;
  });
  add(boardGroup, box(0.28, 0.07, 0.12), M(0x5d3722), 0.35, -BOARD_H / 2 - 0.085, 0.14);
  add(boardGroup, box(0.26, 0.035, 0.1), M(0x2e2a28), 0.35, -BOARD_H / 2 - 0.11, 0.14);

  // Warm overhead picture light
  const brass = M(0xd4a446, { metalness: 0.65, roughness: 0.3 });
  add(boardGroup, box(0.45, 0.12, 0.08), brass, 0, BOARD_H / 2 + 0.32, 0);
  const armBar = add(boardGroup, cyl(0.025, 0.025, 0.55, 8), brass, 0, BOARD_H / 2 + 0.38, 0.25);
  armBar.rotation.x = Math.PI / 2 - 0.18;
  const shade = add(boardGroup, box(1.25, 0.1, 0.22), brass, 0, BOARD_H / 2 + 0.4, 0.52);
  shade.rotation.x = 0.45;
  add(boardGroup, cyl(0.035, 0.035, 0.9, 8), B(0xfff1c4), 0, BOARD_H / 2 + 0.35, 0.5, false).rotation.z = Math.PI / 2;
  glow(boardGroup, 0xffdf99, 0, BOARD_H / 2 + 0.3, 0.55, 1.35, 0.25);

  boardGroup.traverse((o) => {
    if (o.isMesh) o.userData.isBlackboard = true;
  });

  function updateBlackboard(list) {
    const wishers = list.filter((g) => (g.itemsCount || 0) > 0);
    const sig = wishers
      .map((g) => `${g.id}\x00${g.name}\x00${g.sweater}\x00${g.itemsCount}\x00${g.topWish || ''}`)
      .join('\x01');
    if (sig === lastWallSig && wallTex) return;
    lastWallSig = sig;

    const c = document.createElement('canvas');
    c.width = WALL_TEX_W;
    c.height = WALL_TEX_H;
    const ctx = c.getContext('2d');

    // Slate surface with subtle chalk dust
    const grad = ctx.createRadialGradient(
      WALL_TEX_W * 0.5,
      WALL_TEX_H * 0.45,
      120,
      WALL_TEX_W * 0.5,
      WALL_TEX_H * 0.5,
      WALL_TEX_W * 0.65
    );
    grad.addColorStop(0, '#22382f');
    grad.addColorStop(0.65, '#192b24');
    grad.addColorStop(1, '#12201a');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, WALL_TEX_W, WALL_TEX_H);

    // Faint chalk smudges
    for (let i = 0; i < 18; i++) {
      ctx.fillStyle = 'rgba(255, 248, 232, 0.018)';
      ctx.beginPath();
      ctx.ellipse(
        ((i * 373) % (WALL_TEX_W - 200)) + 100,
        ((i * 211) % (WALL_TEX_H - 160)) + 80,
        110 + (i % 4) * 40,
        40 + (i % 3) * 20,
        (i % 5) * 0.3,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }

    // Chalk border
    ctx.strokeStyle = 'rgba(255, 244, 218, 0.32)';
    ctx.lineWidth = 5;
    ctx.setLineDash([18, 12]);
    fillRoundRect(ctx, 28, 26, WALL_TEX_W - 56, WALL_TEX_H - 52, 22);
    ctx.stroke();
    ctx.setLineDash([]);

    // Chalk title
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff5dc';
    ctx.font = '700 72px Georgia, "Trebuchet MS", serif';
    ctx.fillText('Christmas Wish Wall', WALL_TEX_W / 2, 102);

    // Decorative chalk stars beside title
    ctx.fillStyle = '#f5cb5c';
    ctx.font = '48px Georgia, serif';
    ctx.fillText('✦', WALL_TEX_W / 2 - 410, 100);
    ctx.fillText('✦', WALL_TEX_W / 2 + 410, 100);

    ctx.strokeStyle = 'rgba(245, 203, 92, 0.55)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(WALL_TEX_W / 2 - 360, 152);
    ctx.lineTo(WALL_TEX_W / 2 + 360, 152);
    ctx.stroke();

    wallCards = [];

    if (wishers.length === 0) {
      ctx.fillStyle = 'rgba(255, 245, 220, 0.88)';
      ctx.font = '600 46px "Trebuchet MS", sans-serif';
      ctx.fillText('No wishes pinned yet!', WALL_TEX_W / 2, WALL_TEX_H * 0.48);

      ctx.fillStyle = 'rgba(245, 203, 92, 0.9)';
      ctx.font = '500 34px "Trebuchet MS", sans-serif';
      ctx.fillText('Walk up or click the blackboard to pin your Christmas wish ✎', WALL_TEX_W / 2, WALL_TEX_H * 0.59);
    } else {
      const maxVisible = 15;
      const shown = wishers.slice(0, maxVisible);
      const count = shown.length;
      const cols = count <= 2 ? count : count <= 6 ? 3 : count <= 8 ? 4 : 5;
      const rows = Math.ceil(count / cols);

      const padX = 76;
      const topY = 188;
      const botY = wishers.length > maxVisible ? 88 : 54;
      const availW = WALL_TEX_W - padX * 2;
      const availH = WALL_TEX_H - topY - botY;
      const gapX = cols >= 5 ? 26 : 34;
      const gapY = rows >= 3 ? 24 : 32;
      const cardW = Math.min(440, (availW - gapX * (cols - 1)) / cols);
      const cardH = Math.min(265, (availH - gapY * (rows - 1)) / rows);

      const notePalette = ['#fff6e3', '#fdf0d5', '#eef6ef', '#faeef0', '#edf3fa'];

      for (let i = 0; i < count; i++) {
        const g = shown[i];
        const row = Math.floor(i / cols);
        const col = i % cols;
        const rowCount = row === rows - 1 ? count - row * cols : cols;
        const rowTotalW = rowCount * cardW + (rowCount - 1) * gapX;
        const startX = (WALL_TEX_W - rowTotalW) / 2;
        const x = startX + col * (cardW + gapX);
        const y = topY + row * (cardH + gapY);

        const h = hashId(g.id);
        const angle = (((h % 9) - 4) * 0.7) * (Math.PI / 180);
        const bg = notePalette[h % notePalette.length];

        wallCards.push({ guestId: g.id, x, y, w: cardW, h: cardH });

        ctx.save();
        ctx.translate(x + cardW / 2, y + cardH / 2);
        ctx.rotate(angle);

        // Card drop shadow
        ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
        fillRoundRect(ctx, -cardW / 2 + 6, -cardH / 2 + 10, cardW, cardH, 16);
        ctx.fill();

        // Paper card
        ctx.fillStyle = bg;
        fillRoundRect(ctx, -cardW / 2, -cardH / 2, cardW, cardH, 16);
        ctx.fill();
        ctx.strokeStyle = 'rgba(130, 95, 58, 0.25)';
        ctx.lineWidth = 3;
        ctx.stroke();

        // Sweater-color pushpin at top center
        const pinY = -cardH / 2 + 22;
        ctx.fillStyle = 'rgba(0,0,0,0.24)';
        ctx.beginPath();
        ctx.arc(3, pinY + 4, 15, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = hexCss(g.sweater);
        ctx.beginPath();
        ctx.arc(0, pinY, 15, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(42, 20, 24, 0.45)';
        ctx.lineWidth = 2.5;
        ctx.stroke();

        ctx.fillStyle = 'rgba(255,255,255,0.65)';
        ctx.beginPath();
        ctx.arc(-4, pinY - 4, 4.5, 0, Math.PI * 2);
        ctx.fill();

        // Guest Name
        const textPad = 22;
        const innerW = cardW - textPad * 2;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillStyle = '#2a1418';
        const nameSize = cardH < 210 ? 28 : 32;
        ctx.font = `700 ${nameSize}px "Trebuchet MS", sans-serif`;
        let dispName = g.name || 'Guest';
        while (ctx.measureText(dispName).width > innerW && dispName.length > 3) {
          dispName = dispName.slice(0, -2) + '…';
        }
        ctx.fillText(dispName, -cardW / 2 + textPad, -cardH / 2 + 48);

        // Wish count pill
        const badgeText = g.itemsCount === 1 ? '1 wish' : `${g.itemsCount} wishes`;
        const badgeY = -cardH / 2 + 48 + nameSize + 8;
        ctx.font = '700 21px "Trebuchet MS", sans-serif';
        const bw = ctx.measureText(badgeText).width + 20;
        ctx.fillStyle = '#c2283a';
        fillRoundRect(ctx, -cardW / 2 + textPad, badgeY, bw, 30, 15);
        ctx.fill();
        ctx.fillStyle = '#fffaf0';
        ctx.fillText(badgeText, -cardW / 2 + textPad + 10, badgeY + 4);

        // Top wish preview (wrapped up to 2 lines)
        const wishStr = (g.topWish || '').trim();
        if (wishStr) {
          const wishY = badgeY + 42;
          const wishFontSize = cardH < 210 ? 23 : 26;
          ctx.font = `600 ${wishFontSize}px "Trebuchet MS", sans-serif`;
          ctx.fillStyle = '#4e342e';
          const words = wishStr.split(/\s+/);
          const lines = [];
          let cur = '';
          for (let wIdx = 0; wIdx < words.length; wIdx++) {
            const test = cur ? cur + ' ' + words[wIdx] : words[wIdx];
            if (ctx.measureText(test).width > innerW && cur) {
              lines.push(cur);
              cur = words[wIdx];
              if (lines.length === 2) break;
            } else {
              cur = test;
            }
          }
          if (lines.length < 2 && cur) lines.push(cur);
          if (lines.length === 2 && words.join(' ').length > lines.join(' ').length) {
            let last = lines[1];
            while (ctx.measureText(last + '…').width > innerW && last.length > 2) {
              last = last.slice(0, -1);
            }
            lines[1] = last + '…';
          }
          lines.forEach((ln, li) => {
            ctx.fillText(ln, -cardW / 2 + textPad, wishY + li * (wishFontSize + 6));
          });
        }

        ctx.restore();
      }

      if (wishers.length > maxVisible) {
        ctx.textAlign = 'center';
        ctx.fillStyle = '#f5cb5c';
        ctx.font = '600 28px "Trebuchet MS", sans-serif';
        ctx.fillText(`+ ${wishers.length - maxVisible} more guests on the Wish Wall (click to view all)`, WALL_TEX_W / 2, WALL_TEX_H - 46);
      }
    }

    const nextTex = new THREE.CanvasTexture(c);
    nextTex.encoding = THREE.sRGBEncoding;
    nextTex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const prevTex = wallTex;
    wallTex = nextTex;
    boardSlateMat.map = wallTex;
    boardSlateMat.needsUpdate = true;
    if (prevTex) prevTex.dispose();
  }

  updateBlackboard([]);

  /* ---------- fireplace (left-back) ---------- */
  const fp = group(scene, -7.2, 0, -4.95);
  const brick = M(0x8c3a2c);
  const brickDark = M(0x6e2b20);
  const stone = M(0x70645e);
  const wood = M(0x4a2a1a);

  add(fp, box(3.4, 2.7, 0.95), brick, 0, 1.35, 0);
  add(fp, box(2.4, 4.4, 0.65), brick, 0, 4.9, -0.1);
  // Subtle brick relief courses
  [0.5, 1.2, 2.0, 3.2, 4.1, 5.2].forEach((by, i) => {
    add(fp, box(i < 3 ? 3.44 : 2.44, 0.14, i < 3 ? 0.98 : 0.68), brickDark, 0, by, i < 3 ? 0 : -0.1, false);
  });
  // Mantle & stone hearth
  add(fp, box(3.9, 0.18, 1.15), wood, 0, 2.75, 0.08);
  add(fp, box(3.9, 0.16, 1.65), stone, 0, 0.08, 0.42);
  // Firebox opening
  add(fp, box(1.9, 1.5, 0.08), B(0x120807), 0, 0.9, 0.48, false);
  add(fp, box(1.4, 0.06, 0.55), B(0x3a1409), 0, 0.18, 0.68, false);
  const log1 = add(fp, cyl(0.11, 0.11, 1.2, 7), M(0x3a2114), 0, 0.3, 0.66);
  log1.rotation.z = Math.PI / 2;
  log1.rotation.y = 0.28;
  const log2 = add(fp, cyl(0.1, 0.1, 1.1, 7), M(0x472b19), 0.06, 0.42, 0.64);
  log2.rotation.z = Math.PI / 2;
  log2.rotation.y = -0.32;
  const log3 = add(fp, cyl(0.085, 0.085, 0.9, 7), M(0x331d12), -0.1, 0.4, 0.72);
  log3.rotation.z = Math.PI / 2;
  log3.rotation.y = 0.75;

  const flames = [];
  [
    [-0.36, 0.6, 0xff6a1f],
    [0, 0.92, 0xff8a2a],
    [0.36, 0.65, 0xff6a1f],
    [-0.15, 0.54, 0xffc24a],
    [0.16, 0.58, 0xffd76a],
  ].forEach(([x, h, c], i) => {
    const f = add(fp, cone(0.21, h, 6), B(c), x, 0.45 + h / 2, 0.66 + (i > 2 ? 0.08 : 0), false);
    flames.push({ f, h, i });
  });
  const fireGlow = glow(fp, 0xff7a2e, 0, 0.95, 0.98, 3.6, 0.32);

  // Rising embers / sparks
  const EMB = 20;
  const embPos = new Float32Array(EMB * 3);
  const embSeed = [];
  for (let i = 0; i < EMB; i++) {
    const e = { x: Math.random() * 1.2 - 0.6, t: Math.random(), s: 0.32 + Math.random() * 0.45 };
    embSeed.push(e);
    embPos.set([e.x, 0.5 + e.t * 1.1, 0.7], i * 3);
  }
  const embGeo = new THREE.BufferGeometry();
  embGeo.setAttribute('position', new THREE.BufferAttribute(embPos, 3));
  const embers = new THREE.Points(
    embGeo,
    new THREE.PointsMaterial({
      color: lin(0xffb84d),
      size: 0.06,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    })
  );
  embers.frustumCulled = false;
  fp.add(embers);

  // 4 knit stockings hanging from mantle
  [-1.2, -0.4, 0.4, 1.2].forEach((x, i) => {
    const c = [0xc2283a, 0xfff3dc, 0x2f7d57, 0xc2283a][i];
    const s = group(fp, x, 2.34, 0.62);
    add(s, box(0.24, 0.5, 0.08), M(c), 0, 0, 0);
    add(s, box(0.3, 0.14, 0.1), M(i === 1 ? 0xc2283a : 0xfff3dc), 0, 0.26, 0);
    add(s, box(0.22, 0.2, 0.08), M(c), 0.13, -0.25, 0);
    s.rotation.z = (i % 2 ? -1 : 1) * 0.06;
  });

  // Mantle evergreen garland + fairy lights
  for (let i = 0; i < 16; i++) {
    const x = -1.8 + i * 0.24;
    add(fp, sph(0.17, 6, 5), M(i % 2 ? 0x246b45 : 0x1d5939), x, 2.91 + Math.sin(i * 1.6) * 0.03, 0.48);
    if (i % 2) bulb(fp, LIGHTS[i % LIGHTS.length], x, 3.02, 0.6, 0.048, 0.08);
  }

  // Glowing mantle candles
  const candleFlames = [];
  [
    [-1.45, 0.34, 0.38],
    [-1.22, 0.24, 0.48],
    [1.38, 0.3, 0.42],
  ].forEach(([cx, ch, cz], idx) => {
    add(fp, cyl(0.075, 0.08, ch, 8), M(0xfff6e5, { roughness: 0.6 }), cx, 2.84 + ch / 2, cz);
    const cf = add(fp, cone(0.032, 0.09, 6), B(0xffcf5e), cx, 2.84 + ch + 0.05, cz, false);
    const cg = glow(fp, 0xffaa44, cx, 2.84 + ch + 0.07, cz + 0.08, 0.45, 0.45);
    candleFlames.push({ cf, cg, baseY: 2.84 + ch + 0.05, idx });
  });

  // Circular Christmas wreath with red bow above the mantle
  const wreath = group(fp, 0, 4.25, 0.28);
  add(wreath, new THREE.TorusGeometry(0.62, 0.16, 8, 22), M(0x1f633e), 0, 0, 0);
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    add(wreath, sph(0.14, 6, 5), M(i % 2 ? 0x25744a : 0x1b5636), Math.cos(a) * 0.62, Math.sin(a) * 0.62, 0.07);
    if (i % 2 === 0) {
      add(wreath, sph(0.045, 6, 5), M(0xd42b3c, { roughness: 0.35 }), Math.cos(a + 0.15) * 0.64, Math.sin(a + 0.15) * 0.64, 0.18);
    } else {
      add(wreath, sph(0.04, 6, 5), M(0xf2c14e, { metalness: 0.6, roughness: 0.25 }), Math.cos(a) * 0.56, Math.sin(a) * 0.56, 0.18);
    }
  }
  const bowMat = M(0xc82438, { roughness: 0.5 });
  add(wreath, sph(0.11, 8, 6), bowMat, 0, -0.62, 0.18);
  const bowL = add(wreath, box(0.26, 0.14, 0.07), bowMat, -0.18, -0.58, 0.16);
  bowL.rotation.z = 0.35;
  const bowR = add(wreath, box(0.26, 0.14, 0.07), bowMat, 0.18, -0.58, 0.16);
  bowR.rotation.z = -0.35;
  const tailL = add(wreath, box(0.1, 0.34, 0.05), bowMat, -0.1, -0.82, 0.15);
  tailL.rotation.z = -0.25;
  const tailR = add(wreath, box(0.1, 0.34, 0.05), bowMat, 0.1, -0.82, 0.15);
  tailR.rotation.z = 0.25;

  /* ---------- Santa in cozy leather armchair (NO secret-santa draw jar) ---------- */
  const santaRoot = group(scene, -4.6, 0, -3.3);
  santaRoot.userData.isSanta = true;
  santaRoot.rotation.y = 0.42;
  const leather = M(0x6e3a22, { roughness: 0.68 });
  add(santaRoot, box(1.65, 0.52, 1.38), leather, 0, 0.42, 0);
  add(santaRoot, box(1.65, 1.85, 0.32), leather, 0, 1.42, -0.58);
  add(santaRoot, box(0.32, 0.84, 1.38), leather, -0.84, 0.78, 0);
  add(santaRoot, box(0.32, 0.84, 1.38), leather, 0.84, 0.78, 0);
  [-0.7, 0.7].forEach((x) =>
    [-0.54, 0.54].forEach((z) => add(santaRoot, cyl(0.07, 0.05, 0.16, 6), wood, x, 0.08, z))
  );

  const santa = group(santaRoot, 0, 0.68, 0.06);
  const red = M(0xc2283a);
  const white = M(0xfff8ec);
  const skinM = M(0xf0b48c);
  const black = M(0x1c1416);

  const santaBody = add(santa, sph(0.6, 12, 10), red, 0, 0.6, 0);
  santaBody.scale.set(1, 1.08, 0.94);
  add(santa, cyl(0.605, 0.61, 0.14, 14), black, 0, 0.44, 0);
  add(santa, box(0.2, 0.2, 0.06), M(0xf2c14e, { metalness: 0.5, roughness: 0.35 }), 0, 0.44, 0.59);

  const santaHead = group(santa, 0, 1.39, 0.05);
  add(santaHead, sph(0.33, 12, 10), skinM, 0, 0, 0);
  const beard = add(santaHead, sph(0.32, 10, 8), white, 0, -0.19, 0.16);
  beard.scale.set(1.1, 1.15, 0.75);
  add(santaHead, sph(0.068, 6, 5), M(0xe58f7a), 0, -0.02, 0.33);
  add(santaHead, sph(0.034, 6, 5), black, -0.12, 0.07, 0.3);
  add(santaHead, sph(0.034, 6, 5), black, 0.12, 0.07, 0.3);
  const brim = add(santaHead, new THREE.TorusGeometry(0.3, 0.088, 6, 14), white, 0, 0.19, 0);
  brim.rotation.x = Math.PI / 2;
  const hat = add(santaHead, cone(0.29, 0.6, 10), red, 0.06, 0.5, -0.04);
  hat.rotation.z = -0.28;
  add(santaHead, sph(0.095, 6, 5), white, 0.2, 0.78, -0.04);

  [-1, 1].forEach((s) => {
    const thigh = add(santa, cyl(0.19, 0.18, 0.76, 8), red, s * 0.25, 0.12, 0.46);
    thigh.rotation.x = Math.PI / 2;
    add(santa, cyl(0.17, 0.16, 0.54, 8), red, s * 0.25, -0.17, 0.83);
    add(santa, box(0.29, 0.25, 0.48), black, s * 0.25, -0.54, 0.92);
    add(santa, cyl(0.19, 0.19, 0.1, 8), white, s * 0.25, -0.39, 0.83);
  });

  function santaArm(side) {
    const pivot = group(santa, side * 0.58, 0.98, 0.05);
    add(pivot, cyl(0.14, 0.12, 0.68, 8), red, 0, -0.34, 0);
    add(pivot, cyl(0.14, 0.14, 0.1, 8), white, 0, -0.66, 0);
    add(pivot, sph(0.125, 8, 6), black, 0, -0.78, 0);
    pivot.rotation.set(-0.58, 0, side * 0.14);
    return pivot;
  }
  const santaArmL = santaArm(-1);
  const santaArmR = santaArm(1);

  /* ---------- snowy night window & Filipino Parol (right of blackboard) ---------- */
  const win = group(scene, 5.4, 3.15, -5.42);
  const winFrameM = M(0xf3e2bd);
  add(win, box(2.36, 3.1, 0.1), winFrameM, 0, 0, 0);
  add(win, new THREE.PlaneGeometry(2.04, 2.78), B(0x0b1838), 0, 0, 0.06, false);
  add(win, new THREE.CircleGeometry(0.24, 18), B(0xf4f0d8), 0.54, 0.85, 0.065, false);
  glow(win, 0xa8c9ff, 0.54, 0.85, 0.07, 1.45, 0.35);
  // Window mullions
  add(win, box(0.075, 2.78, 0.04), winFrameM, 0, 0, 0.09);
  add(win, box(2.04, 0.075, 0.04), winFrameM, 0, 0.35, 0.09);
  add(win, box(2.04, 0.075, 0.04), winFrameM, 0, -0.45, 0.09);
  add(win, box(2.68, 0.14, 0.32), winFrameM, 0, -1.58, 0.1);

  const SNOW = 80;
  const snowPos = new Float32Array(SNOW * 3);
  const snowV = [];
  for (let i = 0; i < SNOW; i++) {
    snowPos[i * 3] = (Math.random() * 2 - 1) * 0.98;
    snowPos[i * 3 + 1] = (Math.random() * 2 - 1) * 1.34;
    snowPos[i * 3 + 2] = 0.072;
    snowV.push(0.18 + Math.random() * 0.32);
  }
  const snowGeo = new THREE.BufferGeometry();
  snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
  win.add(new THREE.Points(snowGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 0.065 })));

  // Filipino Parol star lantern
  const parol = group(scene, 5.4, 4.95, -4.65);
  add(parol, cyl(0.012, 0.012, 1.9, 4), black, 0, 0.95, 0, false);
  const parolBody = group(parol, 0, -0.58, 0);
  add(parolBody, starGeo(0.54, 0.22, 0.12), B(0xffdb78), 0, 0, 0, false);
  add(parolBody, starGeo(0.26, 0.11, 0.16), B(0xff6b5a), 0, 0, 0, false);
  add(parolBody, new THREE.TorusGeometry(0.6, 0.032, 6, 24), B(0xff6b5a), 0, 0, 0, false);
  [-0.32, 0.32].forEach((tx) => {
    const t = add(parolBody, cone(0.065, 0.44, 6), B(0xfff3dc), tx, -0.76, 0, false);
    t.rotation.z = Math.PI;
  });
  const parolGlow = glow(parolBody, 0xffc45e, 0, 0, 0.14, 2.8, 0.42);

  /* ---------- hero Christmas tree & wrapped gifts (right-back corner) ---------- */
  const tree = group(scene, 8.4, 0, -3.4);
  // Barrel pot & trunk
  add(tree, cyl(0.46, 0.38, 0.56, 12), wood, 0, 0.28, 0);
  add(tree, new THREE.TorusGeometry(0.44, 0.025, 6, 16), M(0x2b2528, { metalness: 0.5 }), 0, 0.46, 0).rotation.x = Math.PI / 2;
  add(tree, new THREE.TorusGeometry(0.4, 0.025, 6, 16), M(0x2b2528, { metalness: 0.5 }), 0, 0.16, 0).rotation.x = Math.PI / 2;
  add(tree, cyl(0.18, 0.24, 0.8, 8), wood, 0, 0.65, 0);

  const pineM1 = M(0x1b5e3c);
  const pineM2 = M(0x227048);
  const pineM3 = M(0x164d31);
  const baubleColors = [0xc82438, 0xf2c14e, 0xfff3dc, 0x3b73c4, 0x339966];
  const baubleMats = baubleColors.map((c) => M(c, { metalness: 0.75, roughness: 0.2, flatShading: false }));
  const goldGarlandMat = M(0xf5c84c, { metalness: 0.72, roughness: 0.24, flatShading: false });

  // 6 lush sculpted pine tiers
  const tiers = [
    [1.85, 1.35, 0.62],
    [1.56, 1.25, 1.28],
    [1.28, 1.15, 1.94],
    [1.0, 1.05, 2.58],
    [0.74, 0.95, 3.2],
    [0.48, 0.88, 3.78],
  ];
  tiers.forEach(([R, h, y0], t) => {
    const matA = t % 3 === 0 ? pineM1 : t % 3 === 1 ? pineM2 : pineM3;
    const matB = t % 2 === 0 ? pineM2 : pineM3;
    const c1 = add(tree, cone(R, h, 10), matA, 0, y0 + h / 2, 0);
    c1.rotation.y = t * 0.45;
    const c2 = add(tree, cone(R * 0.94, h * 0.92, 9), matB, 0, y0 + h * 0.52, 0);
    c2.rotation.y = t * 0.45 + 0.32;

    const count = Math.max(5, 11 - t);
    for (let i = 0; i < count; i++) {
      const f = 0.14 + ((i * 0.33) % 0.52);
      const a = (i / count) * Math.PI * 2 + t * 0.7;
      const r = R * (1 - f) + 0.04;
      const ox = Math.cos(a) * r;
      const oz = Math.sin(a) * r;
      const oy = y0 + f * h;
      if (i % 2 === 0) {
        bulb(tree, LIGHTS[(i + t) % LIGHTS.length], ox, oy, oz, 0.068, 0.06);
      } else {
        add(tree, sph(0.095, 10, 8), baubleMats[(i + t) % baubleMats.length], ox, oy, oz);
      }
    }
  });

  // Helical golden garland spiral around the tree
  const spiralPts = [];
  const spiralTurns = 4.6;
  const spiralSteps = 84;
  for (let i = 0; i <= spiralSteps; i++) {
    const k = i / spiralSteps;
    const angle = k * Math.PI * 2 * spiralTurns;
    const y = 0.85 + k * 3.45;
    const r = (1 - k * 0.78) * 1.72 + Math.sin(k * Math.PI * 16) * 0.04;
    spiralPts.push(new THREE.Vector3(Math.cos(angle) * r, y, Math.sin(angle) * r));
  }
  const garlandCurve = new THREE.CatmullRomCurve3(spiralPts);
  add(tree, new THREE.TubeGeometry(garlandCurve, 96, 0.042, 6, false), goldGarlandMat, 0, 0, 0);

  // Radiant 5-point Star topper
  const treeStar = add(tree, starGeo(0.38, 0.15, 0.12), B(0xffdc68), 0, 4.88, 0, false);
  glow(tree, 0xffd45e, 0, 4.88, 0.18, 1.85, 0.5);

  // Lush cluster of wrapped gifts with ribbons & bows
  [
    [-1.4, 0.52, 0.95, 0xc2283a, 0xf2c14e],
    [-0.65, 0.68, 1.45, 0xfff3dc, 0xc2283a],
    [0.45, 0.46, 1.55, 0x2f7d57, 0xfff3dc],
    [1.35, 0.58, 0.85, 0xf2c14e, 0xc2283a],
    [-1.6, 0.4, 1.65, 0x3d6fb0, 0xfff3dc],
    [1.0, 0.42, 1.45, 0x7b3f8c, 0xf2c14e],
    [-0.1, 0.36, 1.8, 0xd94854, 0xfff3dc],
  ].forEach(([gx, s, gz, col, rib], i) => {
    const p = group(tree, gx, s / 2, gz);
    p.rotation.y = i * 0.62;
    add(p, box(s, s, s), M(col));
    add(p, box(s + 0.025, s + 0.025, s * 0.16), M(rib));
    add(p, box(s * 0.16, s + 0.025, s + 0.025), M(rib));
    const b1 = add(p, new THREE.TorusGeometry(s * 0.14, s * 0.04, 6, 10), M(rib), -s * 0.1, s / 2 + 0.05, 0);
    b1.rotation.y = 0.4;
    const b2 = add(p, new THREE.TorusGeometry(s * 0.14, s * 0.04, 6, 10), M(rib), s * 0.1, s / 2 + 0.05, 0);
    b2.rotation.y = -0.4;
  });

  /* ---------- cozy lounge centerpiece (braided rug, sofa, armchair, coffee table, cocoa & cookies) ---------- */
  // Large warm braided oval rug
  const rug = group(scene, 0, 0, 2.1);
  rug.scale.set(1.15, 1, 0.82);
  [
    [new THREE.CircleGeometry(4.0, 48), 0xf3e2bd, 0.01],
    [new THREE.CircleGeometry(3.75, 48), 0x8f2232, 0.016],
    [new THREE.RingGeometry(2.7, 2.86, 48), 0xf2c14e, 0.022],
    [new THREE.CircleGeometry(2.55, 48), 0x1f593f, 0.02],
    [new THREE.RingGeometry(1.5, 1.62, 48), 0xfff3dc, 0.025],
  ].forEach(([geo, c, y]) => {
    const m = add(rug, geo, M(c, { flatShading: false, roughness: 0.95 }), 0, y, 0);
    m.rotation.x = -Math.PI / 2;
    m.castShadow = false;
  });

  // Low wooden coffee table (X = 0, Z = 2.0)
  const table = group(scene, 0, 0, 2.0);
  const tableWood = M(0x522e1c, { roughness: 0.7 });
  add(table, box(2.35, 0.09, 1.25), tableWood, 0, 0.48, 0);
  add(table, box(2.1, 0.05, 1.0), darkWood, 0, 0.18, 0);
  [-1.02, 1.02].forEach((lx) =>
    [-0.48, 0.48].forEach((lz) => add(table, cyl(0.05, 0.035, 0.46, 8), darkWood, lx, 0.23, lz))
  );

  // Plate of cookies on the coffee table
  add(table, cyl(0.28, 0.22, 0.04, 16), M(0xfffaf0, { roughness: 0.35 }), -0.45, 0.545, 0.05);
  const cookieMat = M(0xc88a4b, { roughness: 0.85 });
  const chocChipMat = M(0x3a1e12);
  [
    [-0.52, 0.575, 0.02],
    [-0.36, 0.575, 0.1],
    [-0.44, 0.595, -0.06],
  ].forEach(([kx, ky, kz]) => {
    add(table, cyl(0.085, 0.085, 0.025, 10), cookieMat, kx, ky, kz);
    add(table, sph(0.015, 5, 4), chocChipMat, kx - 0.03, ky + 0.015, kz + 0.02);
    add(table, sph(0.015, 5, 4), chocChipMat, kx + 0.025, ky + 0.015, kz - 0.02);
  });

  // Steaming hot cocoa mugs
  const mugSpecs = [
    [0.25, -0.15, 0xc2283a],
    [0.58, 0.16, 0xfff3dc],
    [0.05, 0.24, 0x2f7d57],
  ];
  mugSpecs.forEach(([mx, mz, col]) => {
    const mug = group(table, mx, 0.525, mz);
    add(mug, cyl(0.075, 0.068, 0.14, 10), M(col, { roughness: 0.4 }), 0, 0.07, 0);
    add(mug, cyl(0.064, 0.064, 0.01, 10), M(0x3e1e10, { roughness: 0.3 }), 0, 0.132, 0);
    // Mini marshmallows
    add(mug, sph(0.018, 5, 4), white, -0.02, 0.142, 0.01);
    add(mug, sph(0.016, 5, 4), white, 0.02, 0.142, -0.015);
    const handle = add(mug, new THREE.TorusGeometry(0.042, 0.012, 6, 10), M(col, { roughness: 0.4 }), 0.075, 0.07, 0);
    handle.rotation.z = Math.PI / 2;
  });

  // Subtle rising steam particles above hot cocoa mugs
  const STEAM = 18;
  const steamPos = new Float32Array(STEAM * 3);
  const steamSeed = [];
  for (let i = 0; i < STEAM; i++) {
    const mug = mugSpecs[i % mugSpecs.length];
    const s = { bx: mug[0], bz: mug[1], t: Math.random(), spd: 0.28 + Math.random() * 0.22 };
    steamSeed.push(s);
    steamPos.set([s.bx, 0.68 + s.t * 0.55, s.bz], i * 3);
  }
  const steamGeo = new THREE.BufferGeometry();
  steamGeo.setAttribute('position', new THREE.BufferAttribute(steamPos, 3));
  const steamPts = new THREE.Points(
    steamGeo,
    new THREE.PointsMaterial({
      color: 0xfff8ec,
      size: 0.085,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    })
  );
  steamPts.frustumCulled = false;
  table.add(steamPts);

  // Cozy Plush Sofa (X = 0, Z = 3.95, facing -Z)
  const sofa = group(scene, 0, 0, 3.95);
  const sofaVelvet = M(0x8c2131, { roughness: 0.88 });
  const sofaCushion = M(0x9e2839, { roughness: 0.86 });
  add(sofa, box(3.3, 0.34, 1.15), sofaVelvet, 0, 0.31, 0);
  add(sofa, box(1.5, 0.16, 0.96), sofaCushion, -0.78, 0.52, -0.04);
  add(sofa, box(1.5, 0.16, 0.96), sofaCushion, 0.78, 0.52, -0.04);
  add(sofa, box(3.3, 0.76, 0.3), sofaVelvet, 0, 0.76, 0.44);
  add(sofa, box(0.32, 0.62, 1.16), sofaVelvet, -1.56, 0.56, 0);
  add(sofa, box(0.32, 0.62, 1.16), sofaVelvet, 1.56, 0.56, 0);
  [-1.5, 1.5].forEach((fx) => [-0.46, 0.46].forEach((fz) => add(sofa, cyl(0.06, 0.045, 0.15, 6), darkWood, fx, 0.075, fz)));
  // Throw pillows
  const p1 = add(sofa, box(0.38, 0.36, 0.14), M(0xf2c14e), -1.12, 0.74, 0.18);
  p1.rotation.set(-0.22, 0.35, 0.12);
  const p2 = add(sofa, box(0.38, 0.36, 0.14), M(0x286647), 1.12, 0.74, 0.18);
  p2.rotation.set(-0.22, -0.35, -0.12);

  // Plush Accent Armchair (right of coffee table: X = 3.3, Z = 2.0)
  const accentChair = group(scene, 3.3, 0, 2.0);
  accentChair.rotation.y = -1.72;
  const greenVelvet = M(0x245e43, { roughness: 0.86 });
  add(accentChair, box(1.22, 0.36, 1.15), greenVelvet, 0, 0.32, 0);
  add(accentChair, box(1.22, 0.85, 0.28), greenVelvet, 0, 0.8, -0.46);
  add(accentChair, box(0.24, 0.56, 1.12), greenVelvet, -0.56, 0.56, 0);
  add(accentChair, box(0.24, 0.56, 1.12), greenVelvet, 0.56, 0.56, 0);
  [-0.5, 0.5].forEach((lx) => [-0.45, 0.45].forEach((lz) => add(accentChair, cyl(0.055, 0.04, 0.15, 6), darkWood, lx, 0.075, lz)));
  const p3 = add(accentChair, box(0.34, 0.34, 0.12), M(0xfff3dc), 0, 0.66, -0.22);
  p3.rotation.x = -0.25;

  // Left-wall Console Table + Warm Table Lamp + Poinsettia
  const consoleL = group(scene, -10.6, 0, 1.8);
  add(consoleL, box(0.95, 0.08, 1.95), tableWood, 0, 0.88, 0);
  [-0.38, 0.38].forEach((lx) => [-0.84, 0.84].forEach((lz) => add(consoleL, cyl(0.045, 0.035, 0.86, 6), darkWood, lx, 0.43, lz)));
  // Lamp
  add(consoleL, cyl(0.11, 0.15, 0.32, 10), M(0xd4a446, { metalness: 0.5, roughness: 0.35 }), 0, 1.08, -0.45);
  add(consoleL, cyl(0.16, 0.28, 0.34, 12), B(0xffe7b3), 0, 1.38, -0.45, false);
  glow(consoleL, 0xffd082, 0.15, 1.35, -0.45, 1.6, 0.3);
  // Poinsettia plant
  add(consoleL, cyl(0.16, 0.12, 0.24, 8), M(0x8c3a2c), 0.05, 1.04, 0.45);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    add(consoleL, sph(0.1, 6, 4), M(0xc82438), 0.05 + Math.cos(a) * 0.12, 1.2, 0.45 + Math.sin(a) * 0.12);
  }

  // Right-wall Holiday Credenza / Bookshelf
  const consoleR = group(scene, 10.6, 0, 2.2);
  add(consoleR, box(0.95, 1.2, 1.95), darkWood, 0, 0.6, 0);
  add(consoleR, box(1.02, 0.08, 2.02), tableWood, 0, 1.22, 0);
  [-0.5, 0.1, 0.55].forEach((bz, i) => {
    add(consoleR, box(0.32, 0.28, 0.32), M([0xc2283a, 0x2f7d57, 0xf2c14e][i]), 0, 1.4, bz);
  });

  /* ---------- articulated 3D guests & local avatar ---------- */
  const SKINS = [0xe8b08a, 0xc98a5e, 0xf0c3a0, 0xb9794f];
  const HAIRS = [0x2a1a14, 0x15100e, 0x4a2a18, 0x3a2418];
  const hashId = (s) => {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  };

  const guests = [];
  let meId = null;
  let highlightedId = null;
  let now = 0;
  let firstSync = true;
  let lastLocalPose = { x: -2.4, z: 1.0, face: Math.PI };
  let moveDx = 0;
  let moveDz = 0;
  let wasNearWall = false;
  let wasNearSanta = false;

  const GEO = {
    leg: cyl(0.068, 0.058, 0.28, 8),
    boot: box(0.13, 0.11, 0.2),
    arm: cyl(0.062, 0.055, 0.3, 8),
    hand: sph(0.062, 6, 5),
    body: cyl(0.19, 0.24, 0.44, 10),
    collar: cyl(0.2, 0.2, 0.06, 10),
    head: sph(0.195, 10, 8),
    hair: new THREE.SphereGeometry(0.21, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.55),
    eye: sph(0.025, 6, 5),
    hatBand: cyl(0.2, 0.2, 0.07, 10),
    hatCone: cone(0.175, 0.32, 8),
    hatBall: sph(0.054, 6, 5),
    ring: new THREE.RingGeometry(0.42, 0.54, 24),
  };
  const matCache = new Map();
  const CM = (color) => {
    let m = matCache.get(color);
    if (!m) {
      m = M(color);
      matCache.set(color, m);
    }
    return m;
  };
  const highlightMat = B(0xf2c14e);

  function buildGuest(d, isVisitor = false) {
    const h = hashId(d.id);
    const isMe = isVisitor || d.id === meId;
    const groupRoot = group(scene);
    groupRoot.userData.guestId = d.id;
    groupRoot.userData.isVisitor = isVisitor;

    const pants = CM(0x2c3550);
    const swColor = isVisitor ? 0xf2c14e : typeof d.sweater === 'number' ? d.sweater : 0xc2283a;
    const sw = CM(swColor);
    const sk = CM(SKINS[h % 4]);
    const fur = CM(0xfff8ec);
    const dark = CM(0x1c1416);
    const bootM = CM(0x3a2016);
    const hatColor = isVisitor ? 0xd9a126 : 0xc2283a;
    const wearsHat = isMe || (h >> 6) % 2 === 0;

    // Articulated leg pivots at hip (y = 0.34)
    const legL = group(groupRoot, -0.1, 0.34, 0);
    add(legL, GEO.leg, pants, 0, -0.14, 0);
    add(legL, GEO.boot, bootM, 0, -0.28, 0.03);

    const legR = group(groupRoot, 0.1, 0.34, 0);
    add(legR, GEO.leg, pants, 0, -0.14, 0);
    add(legR, GEO.boot, bootM, 0, -0.28, 0.03);

    // Torso & collar
    const torso = group(groupRoot, 0, 0.56, 0);
    add(torso, GEO.body, sw, 0, 0, 0);
    add(torso, GEO.collar, fur, 0, 0.22, 0);

    // Articulated arm pivots at shoulder (y = 0.73)
    const armL = group(groupRoot, -0.24, 0.73, 0);
    add(armL, GEO.arm, sw, 0, -0.15, 0);
    add(armL, GEO.hand, sk, 0, -0.32, 0);
    armL.rotation.z = -0.14;

    const armR = group(groupRoot, 0.24, 0.73, 0);
    add(armR, GEO.arm, sw, 0, -0.15, 0);
    add(armR, GEO.hand, sk, 0, -0.32, 0);
    armR.rotation.z = 0.14;

    // Head
    const head = group(groupRoot, 0, 0.99, 0);
    add(head, GEO.head, sk);
    const hair = add(head, GEO.hair, CM(HAIRS[(h >> 3) % 4]), 0, 0.01, -0.01);
    hair.rotation.x = -0.3;
    add(head, GEO.eye, dark, -0.068, 0.015, 0.182);
    add(head, GEO.eye, dark, 0.068, 0.015, 0.182);
    if (wearsHat) {
      add(head, GEO.hatBand, fur, 0, 0.13, 0);
      const hc = add(head, GEO.hatCone, CM(hatColor), 0.03, 0.31, 0);
      hc.rotation.z = -0.2;
      add(head, GEO.hatBall, fur, 0.09, 0.47, 0);
    }

    // Highlight floor ring
    const ring = add(groupRoot, GEO.ring, highlightMat, 0, 0.035, 0, false);
    ring.rotation.x = -Math.PI / 2;
    ring.visible = false;

    const el = document.createElement('div');
    labels.appendChild(el);

    return {
      id: d.id,
      isVisitor,
      isMe,
      root: groupRoot,
      torso,
      legL,
      legR,
      armL,
      armR,
      head,
      ring,
      el,
      hat: wearsHat,
      pos: new THREE.Vector3(),
      target: new THREE.Vector3(),
      face: Math.PI,
      targetFace: Math.PI,
      walkPhase: 0,
      hopT: -9,
      phase: (h % 628) / 100,
      born: -9,
    };
  }

  function destroyGuest(g) {
    scene.remove(g.root);
    g.el.remove();
  }

  function pickSpawnPoint(index, existingGuests) {
    const presets = [
      [-1.8, -0.6],
      [1.8, -0.5],
      [-3.1, 1.2],
      [2.1, -1.3],
      [-0.2, -1.2],
      [3.6, -0.4],
      [-3.4, 3.0],
      [3.6, 4.1],
      [-1.8, 5.4],
      [1.8, 5.4],
      [-5.6, 0.5],
      [5.4, 0.8],
      [-5.2, 3.4],
      [5.5, 3.6],
      [0.0, 6.2],
    ];
    for (let attempt = 0; attempt < 24; attempt++) {
      let x, z;
      if (attempt < presets.length) {
        const p = presets[(index + attempt) % presets.length];
        x = p[0];
        z = p[1];
      } else {
        const a = index * 2.39996 + attempt * 0.7;
        const r = 2.2 + (attempt % 5) * 1.1;
        x = Math.cos(a) * r;
        z = 1.2 + Math.sin(a) * r * 0.8;
      }
      const pt = pushOutPoint(x, z);
      if (isInsideAnyCollider(pt.x, pt.z, 0.15)) continue;
      const tooClose = existingGuests.some((eg) => Math.hypot(eg.pos.x - pt.x, eg.pos.z - pt.z) < 1.1);
      if (!tooClose) return pt;
    }
    return pushOutPoint(((index % 5) - 2) * 1.5, -0.8 + Math.floor(index / 5) * 1.4);
  }

  function getLocalGuest() {
    return guests.find((g) => g.isMe) || null;
  }

  function setGuests(list, me) {
    const prevLocal = getLocalGuest();
    if (prevLocal) {
      lastLocalPose = { x: prevLocal.pos.x, z: prevLocal.pos.z, face: prevLocal.face };
    }

    meId = me || null;
    const safeList = Array.isArray(list) ? list : [];

    // Update blackboard texture (cached by wish content signature)
    updateBlackboard(safeList);

    const byId = new Map(guests.map((g) => [g.id, g]));
    const hasMeInList = !!meId && safeList.some((d) => d.id === meId);
    const needVisitor = !hasMeInList;

    const keep = new Set(safeList.map((d) => d.id));
    if (needVisitor) keep.add(LOCAL_VISITOR_ID);

    // Dispose removed guests
    guests.filter((g) => !keep.has(g.id)).forEach(destroyGuest);

    const next = [];
    let spawnIdx = 0;

    safeList.forEach((d) => {
      const shouldBeMe = d.id === meId;
      let g = byId.get(d.id);
      const isFresh = !g;

      if (g && g.isMe !== shouldBeMe) {
        // Preserve exact walked pose when identity flags flip
        const savedPos = g.pos.clone();
        const savedTarget = g.target.clone();
        const savedFace = g.face;
        const savedTargetFace = g.targetFace;
        destroyGuest(g);
        g = buildGuest(d, false);
        g.pos.copy(savedPos);
        g.target.copy(savedTarget);
        g.face = savedFace;
        g.targetFace = savedTargetFace;
        g.root.position.copy(g.pos);
        g.root.rotation.y = g.face;
      } else if (!g) {
        g = buildGuest(d, false);
        if (shouldBeMe) {
          const p = pushOutPoint(lastLocalPose.x, lastLocalPose.z);
          g.pos.set(p.x, 0, p.z);
          g.target.copy(g.pos);
          g.face = lastLocalPose.face;
          g.targetFace = lastLocalPose.face;
        } else {
          const sp = pickSpawnPoint(spawnIdx++, next);
          g.pos.set(sp.x, 0, sp.z);
          g.target.copy(g.pos);
          g.face = Math.atan2(-sp.x, -5.3 - sp.z);
          g.targetFace = g.face;
          if (!firstSync) g.born = now;
        }
        g.root.position.copy(g.pos);
        g.root.rotation.y = g.face;
      }

      g.isMe = shouldBeMe;
      g.el.className = 'label' + (g.isMe ? ' you' : '');
      g.el.textContent = g.isMe ? `${d.name} (you)` : d.name;
      g.ring.visible = highlightedId === g.id;
      next.push(g);
    });

    if (needVisitor) {
      let vg = byId.get(LOCAL_VISITOR_ID);
      if (!vg) {
        vg = buildGuest({ id: LOCAL_VISITOR_ID, name: 'You (Visitor)', sweater: 0xf2c14e, itemsCount: 0 }, true);
        const p = pushOutPoint(lastLocalPose.x, lastLocalPose.z);
        vg.pos.set(p.x, 0, p.z);
        vg.target.copy(vg.pos);
        vg.face = lastLocalPose.face;
        vg.targetFace = lastLocalPose.face;
        vg.root.position.copy(vg.pos);
        vg.root.rotation.y = vg.face;
      }
      vg.isMe = true;
      vg.el.className = 'label you';
      vg.el.textContent = 'You (Visitor)';
      vg.ring.visible = false;
      next.push(vg);
    }

    guests.length = 0;
    guests.push(...next);
    if (safeList.length) firstSync = false;
  }

  // Spawn initial local visitor immediately so unsigned visitors can walk around right away
  setGuests([], null);

  const byId = (id) => guests.find((g) => g.id === id);
  const headOf = (g, dy) => new THREE.Vector3(g.pos.x, g.pos.y + dy, g.pos.z);

  function setGuestPosition(id, x, z, face) {
    const g = byId(id);
    if (!g) return;
    const pt = pushOutPoint(x, z);
    const f = Number.isFinite(face) ? face : g.face;
    if (g.isMe) {
      g.pos.set(pt.x, 0, pt.z);
      g.target.copy(g.pos);
      g.face = f;
      g.targetFace = f;
      g.root.position.copy(g.pos);
      g.root.rotation.y = g.face;
      lastLocalPose = { x: pt.x, z: pt.z, face: f };
    } else {
      g.target.set(pt.x, 0, pt.z);
      g.targetFace = f;
    }
  }

  function setMoveInput(dx, dz) {
    moveDx = Number.isFinite(dx) ? dx : 0;
    moveDz = Number.isFinite(dz) ? dz : 0;
  }

  function getMyPose() {
    const local = getLocalGuest();
    if (!local) return null;
    return {
      id: local.id,
      x: local.pos.x,
      z: local.pos.z,
      face: local.face,
    };
  }

  function setHighlightedGuest(id) {
    highlightedId = id || null;
    guests.forEach((g) => {
      g.ring.visible = !!highlightedId && g.id === highlightedId;
    });
  }

  /* ---------- burst confetti & Santa speech ---------- */
  const CONF = 110;
  const confPos = new Float32Array(CONF * 3);
  const confCol = new Float32Array(CONF * 3);
  const confVel = [];
  const confGeo = new THREE.BufferGeometry();
  confGeo.setAttribute('position', new THREE.BufferAttribute(confPos, 3));
  confGeo.setAttribute('color', new THREE.BufferAttribute(confCol, 3));
  const conf = new THREE.Points(
    confGeo,
    new THREE.PointsMaterial({ size: 0.13, vertexColors: true, transparent: true, toneMapped: false })
  );
  conf.visible = false;
  conf.frustumCulled = false;
  scene.add(conf);
  let confT = -9;

  function burst(id) {
    const g = byId(id);
    if (!g) return;
    const p = headOf(g, 1.25);
    const c = new THREE.Color();
    for (let i = 0; i < CONF; i++) {
      confPos.set([p.x, p.y, p.z], i * 3);
      const a = Math.random() * 6.283;
      const s = 1 + Math.random() * 2.2;
      confVel[i] = [Math.cos(a) * s, 2.6 + Math.random() * 3.0, Math.sin(a) * s];
      c.setHex(LIGHTS[i % LIGHTS.length]).convertSRGBToLinear();
      confCol.set([c.r, c.g, c.b], i * 3);
    }
    confGeo.attributes.color.needsUpdate = true;
    confT = now;
    conf.visible = true;
    g.hopT = now;
  }

  let bubbleUntil = -9;
  function say(text, secs) {
    bubble.textContent = text;
    bubble.classList.add('on');
    bubbleUntil = now + (secs || 4.0);
  }
  function hush() {
    bubbleUntil = now;
    bubble.classList.remove('on');
  }
  say('Pin your wishes on the blackboard!', 9);

  const v = new THREE.Vector3();
  function place(el, p, dx, dy, center) {
    v.copy(p).project(camera);
    if (v.z > 1 || v.z < -1) {
      el.style.display = 'none';
      return;
    }
    el.style.display = '';
    const x = (v.x * 0.5 + 0.5) * root.clientWidth + (dx || 0);
    const y = (-v.y * 0.5 + 0.5) * root.clientHeight + (dy || 0);
    el.style.transform = center ? `translate(${x}px, ${y}px) translate(-50%, -100%)` : `translate(${x}px, ${y}px)`;
  }

  /* ---------- resize, camera follow & pointer ---------- */
  let camOffsetY = 4.6;
  let camOffsetZ = 7.4;
  const camPos = new THREE.Vector3();
  const camLook = new THREE.Vector3();
  let camInited = false;

  function fit() {
    const w = root.clientWidth;
    const h = root.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);

    const sidePanel = w >= 900 || (w >= 600 && h <= 560);
    const s = insets ? insets() : { top: 0, bottom: 0 };
    let freeTop = 0;
    let freeH = h;
    if (!sidePanel && s) {
      freeTop = Math.max(0, s.top || 0);
      freeH = h - freeTop - Math.max(0, s.bottom || 0);
      if (freeH < 150) {
        freeTop = Math.min(freeTop, h * 0.15);
        freeH = h * 0.48;
      }
    }

    const asp = w / freeH;
    const tall = asp < 1;
    camera.aspect = asp;
    camera.fov = tall ? 50 : 42;
    camOffsetY = tall ? 5.2 : 4.55;
    camOffsetZ = tall ? 8.6 : 7.35;

    if (sidePanel) {
      const rightInset = s && typeof s.right === 'number' ? s.right : w >= 900 ? w * 0.22 : w * 0.32;
      const offsetX = rightInset > 0 ? rightInset * 0.45 : 0;
      camera.setViewOffset(w, h, offsetX, h * 0.02, w, h);
    } else {
      camera.setViewOffset(w, freeH, 0, -freeTop, w, h);
    }
    camera.updateProjectionMatrix();
  }

  const ro = new ResizeObserver(fit);
  ro.observe(root);
  fit();

  // Mouse-only subtle parallax
  let px = 0;
  let py = 0;
  let cx = 0;
  let cy = 0;

  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let downInfo = null;

  function findHitTarget(hitObj) {
    let cur = hitObj;
    while (cur) {
      if (cur.userData && cur.userData.guestId) {
        return { kind: 'guest', guestId: cur.userData.guestId, isVisitor: !!cur.userData.isVisitor };
      }
      if (cur.userData && cur.userData.isBlackboard) {
        return { kind: 'board' };
      }
      if (cur.userData && cur.userData.isSanta) {
        return { kind: 'santa' };
      }
      cur = cur.parent;
    }
    return null;
  }

  function raycastAt(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(ndc, camera);
    const targets = guests.map((g) => g.root);
    targets.push(boardGroup, santaRoot);
    const hits = raycaster.intersectObjects(targets, true);
    for (let i = 0; i < hits.length; i++) {
      const hit = hits[i];
      const target = findHitTarget(hit.object);
      if (target) return { target, hit };
    }
    return null;
  }

  const onPointerMove = (e) => {
    if (e.pointerType !== 'mouse') return;
    px = (e.clientX / root.clientWidth) * 2 - 1;
    py = (e.clientY / root.clientHeight) * 2 - 1;
    const res = raycastAt(e.clientX, e.clientY);
    const clickable = !!(res && (res.target.kind === 'board' || res.target.kind === 'santa' || (res.target.kind === 'guest' && !res.target.isVisitor)));
    canvas.style.cursor = clickable ? 'pointer' : '';
  };

  const onPointerDown = (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    downInfo = { id: e.pointerId, x: e.clientX, y: e.clientY };
  };

  const onPointerUp = (e) => {
    if (!downInfo || downInfo.id !== e.pointerId) return;
    const dist = Math.hypot(e.clientX - downInfo.x, e.clientY - downInfo.y);
    downInfo = null;
    if (dist >= 8) return;

    const res = raycastAt(e.clientX, e.clientY);
    if (!res) return;
    const { target, hit } = res;
    if (target.kind === 'guest') {
      if (!target.isVisitor && onSelectGuest) onSelectGuest(target.guestId);
    } else if (target.kind === 'santa') {
      if (onTalkToSanta) onTalkToSanta();
    } else if (target.kind === 'board') {
      if (hit.object === boardMesh && hit.uv && onOpenWall) {
        const uX = hit.uv.x * WALL_TEX_W;
        const uY = (1 - hit.uv.y) * WALL_TEX_H;
        const card = wallCards.find((c) => uX >= c.x && uX <= c.x + c.w && uY >= c.y && uY <= c.y + c.h);
        if (card) onOpenWall(card.guestId);
        else onOpenWall();
      } else if (onOpenWall) {
        onOpenWall();
      }
    }
  };

  const onPointerCancel = (e) => {
    if (downInfo && downInfo.id === e.pointerId) downInfo = null;
  };

  root.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerCancel);

  /* ---------- animation loop ---------- */
  const clock = new THREE.Clock();
  let raf = 0;
  let dead = false;

  function frame() {
    if (dead) return;
    const dt = Math.min(clock.getDelta(), 0.1);
    now += dt;

    // Fireplace, fairy bulbs, embers, steam, snow, parol, star
    const flick = 0.85 + Math.sin(now * 11) * 0.08 + Math.sin(now * 23.7) * 0.07;
    fireLight.intensity = FIRE * flick;
    fireGlow.material.opacity = 0.32 * flick;
    flames.forEach(({ f, h, i }) => {
      const s = 1 + Math.sin(now * 9 + i * 2.1) * 0.22;
      f.scale.set(1 + Math.sin(now * 7 + i) * 0.12, s, 1);
      f.position.y = 0.45 + (h * s) / 2;
    });
    candleFlames.forEach(({ cf, cg, baseY, idx }) => {
      const sc = 0.9 + Math.sin(now * 13 + idx * 2.3) * 0.15;
      cf.scale.set(1, sc, 1);
      cf.position.y = baseY + (sc - 1) * 0.03;
      cg.material.opacity = 0.35 + Math.sin(now * 11 + idx) * 0.1;
    });
    twinkles.forEach((t) => {
      const k = 0.55 + 0.45 * Math.sin(now * t.speed + t.phase);
      t.m.material.color.copy(t.base).multiplyScalar(k);
      t.halo.material.opacity = 0.12 + 0.38 * k;
    });

    if (!reduce) {
      for (let i = 0; i < EMB; i++) {
        const e = embSeed[i];
        e.t = (e.t + dt * e.s) % 1;
        embPos[i * 3] = e.x + Math.sin(now * 2.2 + i) * 0.08;
        embPos[i * 3 + 1] = 0.5 + e.t * 1.1;
      }
      embGeo.attributes.position.needsUpdate = true;

      for (let i = 0; i < STEAM; i++) {
        const s = steamSeed[i];
        s.t = (s.t + dt * s.spd) % 1;
        steamPos[i * 3] = s.bx + Math.sin(now * 2.4 + i) * 0.035;
        steamPos[i * 3 + 1] = 0.68 + s.t * 0.55;
        steamPos[i * 3 + 2] = s.bz + Math.cos(now * 2.0 + i) * 0.025;
      }
      steamGeo.attributes.position.needsUpdate = true;

      for (let i = 0; i < SNOW; i++) {
        snowPos[i * 3 + 1] -= snowV[i] * dt;
        snowPos[i * 3] += Math.sin(now + i) * 0.0015;
        if (snowPos[i * 3 + 1] < -1.34) snowPos[i * 3 + 1] = 1.34;
      }
      snowGeo.attributes.position.needsUpdate = true;
    }

    parolGlow.material.opacity = 0.36 + Math.sin(now * 1.7) * 0.07;
    parolBody.rotation.z = Math.sin(now * 0.9) * 0.08;
    parolBody.rotation.y = Math.sin(now * 0.6) * 0.28;
    treeStar.rotation.y = now * 0.75;

    // Santa gentle nod & periodic cheerful wave
    santaBody.scale.y = 1.08 + Math.sin(now * 1.6) * 0.02;
    santaHead.rotation.z = Math.sin(now * 0.8) * 0.055;
    santaHead.rotation.x = Math.sin(now * 1.6) * 0.04;
    const waveWindow = Math.max(0, Math.sin(now * 0.65));
    santaArmL.rotation.x = -0.58 + Math.sin(now * 1.6) * 0.03;
    santaArmL.rotation.z = -0.14;
    santaArmR.rotation.x = -0.58 + waveWindow * 0.38;
    santaArmR.rotation.z = 0.14 + waveWindow * (1.85 + Math.sin(now * 7.5) * 0.25);

    // Local player movement with axis-separated AABB collision
    const local = getLocalGuest();
    if (local) {
      let ix = moveDx;
      let iz = moveDz;
      const len = Math.hypot(ix, iz);
      if (len > 1) {
        ix /= len;
        iz /= len;
      }
      if (len > 0.04) {
        const vx = ix * MOVE_SPEED;
        const vz = iz * MOVE_SPEED;
        const nx = resolveAxisX(local.pos.x + vx * dt, local.pos.z);
        const nz = resolveAxisZ(nx, local.pos.z + vz * dt);
        local.pos.set(nx, 0, nz);
        local.target.copy(local.pos);
        local.targetFace = Math.atan2(ix, iz);
      }
      lastLocalPose = { x: local.pos.x, z: local.pos.z, face: local.face };
    }

    // Proximity triggers for the Christmas Wish Wall & Santa
    const nearWall = !!local && Math.abs(local.pos.x) < 3.4 && local.pos.z < -1.8;
    if (nearWall !== wasNearWall) {
      wasNearWall = nearWall;
      if (onNearWallChange) onNearWallChange(nearWall);
    }
    boardLight.intensity = nearWall ? 1.85 : 1.45;

    const nearSanta = !!local && Math.hypot(local.pos.x - (-4.6), local.pos.z - (-3.3)) < 3.0;
    if (nearSanta !== wasNearSanta) {
      wasNearSanta = nearSanta;
      if (onNearSantaChange) onNearSantaChange(nearSanta);
    }

    // Update all guests (walk animation, articulation, label placement)
    const kf = 1 - Math.exp(-dt * 8);
    const rf = 1 - Math.exp(-dt * 11);
    guests.forEach((g) => {
      const prevX = g.pos.x;
      const prevZ = g.pos.z;

      if (!g.isMe) {
        g.pos.lerp(g.target, kf);
        const dx = g.pos.x - prevX;
        const dz = g.pos.z - prevZ;
        if (Math.hypot(dx, dz) > 0.004) {
          g.targetFace = Math.atan2(dx, dz);
        }
      }

      const moveDist = g.isMe
        ? (Math.hypot(moveDx, moveDz) > 0.04 ? Math.min(1, Math.hypot(moveDx, moveDz)) * MOVE_SPEED * dt : 0)
        : Math.hypot(g.pos.x - prevX, g.pos.z - prevZ);
      const speed = dt > 0 ? moveDist / dt : 0;
      const isMoving = speed > 0.12;

      let y = 0;
      if (isMoving && !reduce) {
        g.walkPhase += dt * (4.5 + Math.min(speed, 5) * 1.7);
        const swing = Math.sin(g.walkPhase) * 0.62;
        g.legL.rotation.x = swing;
        g.legR.rotation.x = -swing;
        g.armL.rotation.x = -swing * 0.72;
        g.armR.rotation.x = swing * 0.72;
        y += Math.abs(Math.sin(g.walkPhase)) * 0.065;
        g.torso.rotation.z = Math.cos(g.walkPhase) * 0.04;
      } else {
        const damp = 1 - Math.exp(-dt * 12);
        g.legL.rotation.x *= 1 - damp;
        g.legR.rotation.x *= 1 - damp;
        g.armL.rotation.x *= 1 - damp;
        g.armR.rotation.x *= 1 - damp;
        g.torso.rotation.z = Math.sin(now * 1.4 + g.phase) * 0.025;
      }

      const hk = (now - g.hopT) / 0.38;
      if (hk >= 0 && hk < 1) y += Math.sin(Math.PI * hk) * 0.38;

      let s = 1;
      const bk = (now - g.born) / 0.65;
      if (bk >= 0 && bk < 1) {
        const e = 1 - Math.pow(1 - bk, 3);
        s = e * (1 + Math.sin(bk * Math.PI) * 0.22);
        y += (1 - e) * 1.8;
      }

      g.face += shortestAngleDiff(g.face, g.targetFace) * rf;
      g.root.position.set(g.pos.x, y, g.pos.z);
      g.root.scale.setScalar(Math.max(s, 0.001));
      g.root.rotation.y = g.face;

      g.head.rotation.y = isMoving ? 0 : Math.sin(now * 0.7 + g.phase) * 0.2;
      g.head.rotation.x = Math.sin(now * 1.1 + g.phase) * 0.05;

      if (g.ring.visible) {
        const pulse = 1 + Math.sin(now * 4) * 0.08;
        g.ring.scale.setScalar(pulse);
      }

      v.set(g.pos.x, y + (g.hat ? 1.56 : 1.32), g.pos.z);
      place(g.el, v, 0, 0, true);
    });

    // Smooth camera follow clamped safely inside the lodge + mouse-only subtle parallax
    if (!reduce) {
      cx += (px - cx) * 0.045;
      cy += (py - cy) * 0.045;
    }
    const focusX = local ? local.pos.x : 0;
    const focusZ = local ? local.pos.z : 1.0;
    const desiredLookX = clamp(focusX * 0.72, -5.8, 5.8);
    const desiredLookZ = clamp(focusZ - 1.5, -4.0, 4.5);
    const desiredCamX = clamp(desiredLookX * 0.92, -7.8, 7.8);
    const desiredCamY = camOffsetY;
    const desiredCamZ = clamp(focusZ + camOffsetZ, 1.8, 12.6);

    if (!camInited) {
      camPos.set(desiredCamX, desiredCamY, desiredCamZ);
      camLook.set(desiredLookX, 1.5, desiredLookZ);
      camInited = true;
    } else {
      const cf = 1 - Math.exp(-dt * 5.2);
      camPos.x += (desiredCamX - camPos.x) * cf;
      camPos.y += (desiredCamY - camPos.y) * cf;
      camPos.z += (desiredCamZ - camPos.z) * cf;
      camLook.x += (desiredLookX - camLook.x) * cf;
      camLook.y += (1.5 - camLook.y) * cf;
      camLook.z += (desiredLookZ - camLook.z) * cf;
    }

    camera.position.set(
      clamp(camPos.x + cx * 0.42, -9.6, 9.6),
      clamp(camPos.y - cy * 0.24, 2.2, 6.2),
      camPos.z
    );
    camera.lookAt(camLook);

    // Confetti burst
    if (conf.visible) {
      const a = now - confT;
      if (a > 2) {
        conf.visible = false;
      } else {
        for (let i = 0; i < CONF; i++) {
          const cv = confVel[i];
          cv[1] -= 7 * dt;
          confPos[i * 3] += cv[0] * dt;
          confPos[i * 3 + 1] = Math.max(0.05, confPos[i * 3 + 1] + cv[1] * dt);
          confPos[i * 3 + 2] += cv[2] * dt;
        }
        confGeo.attributes.position.needsUpdate = true;
        conf.material.opacity = Math.min(1, (2 - a) * 1.5);
      }
    }

    // Santa's speech bubble
    if (now > bubbleUntil) bubble.classList.remove('on');
    santaHead.getWorldPosition(v);
    v.y += 0.95;
    place(bubble, v, 18, -28, false);

    renderer.render(scene, camera);
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);

  function dispose() {
    dead = true;
    cancelAnimationFrame(raf);
    ro.disconnect();
    root.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointerup', onPointerUp);
    canvas.removeEventListener('pointercancel', onPointerCancel);
    canvas.style.cursor = '';
    labels.textContent = '';

    if (wallTex) {
      wallTex.dispose();
      wallTex = null;
    }
    boardSlateMat.map = null;

    scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        [].concat(o.material).forEach((m) => {
          if (m.map) m.map.dispose();
          m.dispose();
        });
      }
    });
    Object.values(GEO).forEach((g) => g.dispose());
    matCache.forEach((m) => m.dispose());
    renderer.dispose();
  }

  return {
    setGuests,
    setGuestPosition,
    setMoveInput,
    getMyPose,
    setHighlightedGuest,
    burst,
    say,
    hush,
    refit: fit,
    dispose,
  };
}
