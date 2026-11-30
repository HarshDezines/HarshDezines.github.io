import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

/* =====================================================================
   PHONE RANGE: indoor pistol range, the phone is the gun
   ===================================================================== */

const $ = id => document.getElementById(id);
// GitHub Pages lets browsers cache index.html for ~10 min. If an old page loads this newer script, reload it fresh.
if (!$('calLayer')) {
  let n = 0; try { n = +sessionStorage.getItem('sr_reload') || 0; sessionStorage.setItem('sr_reload', String(n + 1)); } catch (e) {}
  if (n < 3) { location.replace(location.pathname + '?fresh=' + Date.now() + location.hash); throw new Error('stale page, reloading'); }
}
try { sessionStorage.removeItem('sr_reload'); } catch (e) {}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const damp = (a, b, rate, dt) => lerp(a, b, 1 - Math.exp(-rate * dt));
let seed = 4242; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const R = (a, b) => a + (b - a) * Math.random();
const gauss = () => { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
const now = () => performance.now() / 1000;

const EYE = new THREE.Vector3(0, 1.5, 0.3);
const ROOM_HW = 5.4, BACK_Z = 2.5, END_Z = -27.6, CEIL = 3.0;
const BENCH = { y: 1.05, z0: -0.1, z1: -0.65 };
const DISTS = [5, 10, 15, 25];
const MAG = 15;
const STEEL_TIME = 45;
const PAPER_M = 0.55;                  // paper target size (m)
const PCOL = [
  { css: '#ff4040', hex: 0xff4040, name: 'P1' },
  { css: '#36b3ff', hex: 0x36b3ff, name: 'P2' },
];

/* ---------------------------------------------------------- renderer */
const canvas = $('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
let PR = Math.min(devicePixelRatio, 1.5);
renderer.setPixelRatio(PR);
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
RectAreaLightUniformsLib.init();
const MAX_ANISO = renderer.capabilities.getMaxAnisotropy();

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b0c0e);
scene.fog = new THREE.FogExp2(0x15171a, 0.011);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.28;

const camera = new THREE.PerspectiveCamera(46, innerWidth / innerHeight, 0.02, 90);
camera.position.copy(EYE);
camera.rotation.set(-0.055, 0, 0);
camera.updateMatrixWorld();
const camQ = camera.quaternion.clone(), camQi = camQ.clone().invert();
scene.add(camera);

const rt = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, rt);
composer.setPixelRatio(renderer.getPixelRatio());
composer.setSize(innerWidth, innerHeight);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.35, 0.5, 1.25);
composer.addPass(bloom);
composer.addPass(new OutputPass());

const aimCam = camera.clone();
const tcam = new THREE.PerspectiveCamera(34, 1, 0.05, 10);
let showTcam = true;

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  aimCam.aspect = camera.aspect; aimCam.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight);
  bloom.setSize(innerWidth, innerHeight);
});

/* ---------------------------------------------------------- textures */
function canvasTex(w, h, draw, { repeat = [1, 1], srgb = true } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]);
  t.anisotropy = MAX_ANISO;
  return t;
}
function blotches(g, w, h, n, rmin, rmax, cols) {
  for (let i = 0; i < n; i++) {
    const x = rnd() * w, y = rnd() * h, r = rmin + rnd() * (rmax - rmin);
    const c = cols[(rnd() * cols.length) | 0];
    for (const [dx, dy] of [[0, 0], [w, 0], [-w, 0], [0, h], [0, -h]]) {
      const gr = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
      gr.addColorStop(0, c); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(x + dx - r, y + dy - r, r * 2, r * 2);
    }
  }
}
function speckle(g, w, h, n, cols, smax = 2) {
  for (let i = 0; i < n; i++) { g.fillStyle = cols[(rnd() * cols.length) | 0]; const s = 0.6 + rnd() * smax; g.fillRect(rnd() * w, rnd() * h, s, s); }
}
const concreteTex = canvasTex(1024, 1024, (g, w, h) => {
  g.fillStyle = '#6f6b65'; g.fillRect(0, 0, w, h);
  blotches(g, w, h, 260, 30, 180, ['rgba(40,36,32,.10)', 'rgba(150,145,138,.09)', 'rgba(70,62,52,.08)']);
  speckle(g, w, h, 60000, ['rgba(30,28,26,.35)', 'rgba(170,165,158,.3)', 'rgba(95,90,84,.4)'], 1.6);
  g.strokeStyle = 'rgba(30,28,25,.28)'; g.lineWidth = 1;
  for (let k = 0; k < 7; k++) { let x = rnd() * w, y = rnd() * h; g.beginPath(); g.moveTo(x, y); for (let s = 0; s < 40; s++) { x += (rnd() - .5) * 18; y += rnd() * 12; g.lineTo(x, y); } g.stroke(); }
  // saw-cut control joints
  g.fillStyle = 'rgba(25,23,21,.55)'; g.fillRect(0, 0, w, 3); g.fillRect(0, 0, 3, h);
}, { repeat: [10.8 / 3.6, 30.1 / 3.6] });
const concreteRough = canvasTex(512, 512, (g, w, h) => {
  g.fillStyle = 'rgb(165,165,165)'; g.fillRect(0, 0, w, h);
  blotches(g, w, h, 140, 20, 110, ['rgba(110,110,110,.35)', 'rgba(220,220,220,.3)']);
  speckle(g, w, h, 8000, ['rgba(230,230,230,.4)', 'rgba(120,120,120,.4)'], 1.2);
}, { repeat: [10.8 / 3.6, 30.1 / 3.6], srgb: false });
const blockTex = canvasTex(512, 512, (g, w, h) => {
  g.fillStyle = '#8f8b84'; g.fillRect(0, 0, w, h);
  for (let r = 0; r < 8; r++) for (let c = -1; c < 4; c++) {
    const x = c * 128 + (r % 2 ? 64 : 0), y = r * 64;
    const v = 176 + (rnd() * 14 - 7) | 0;
    g.fillStyle = `rgb(${v},${v - 4},${v - 11})`; g.fillRect(x + 2, y + 2, 124, 60);
  }
  speckle(g, w, h, 16000, ['rgba(90,86,80,.3)', 'rgba(235,232,225,.25)'], 1.5);
  blotches(g, w, h, 30, 20, 90, ['rgba(60,55,50,.06)']);
}, { repeat: [30 / 1.6, 3 / 1.6] });
const fabricTex = canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#50545a'; g.fillRect(0, 0, w, h);
  speckle(g, w, h, 14000, ['rgba(30,32,36,.5)', 'rgba(120,124,130,.35)'], 1);
}, { repeat: [2, 2] });
const rubberTex = canvasTex(512, 512, (g, w, h) => {
  g.fillStyle = '#17171a'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 2600; i++) { const v = (rnd() * 40 + 10) | 0; g.fillStyle = `rgb(${v},${v},${v + 2})`; const s = 2 + rnd() * 7; g.beginPath(); g.ellipse(rnd() * w, rnd() * h, s, s * (0.5 + rnd() * .5), rnd() * 3, 0, 7); g.fill(); }
  blotches(g, w, h, 40, 30, 120, ['rgba(80,70,55,.12)']);
}, { repeat: [5, 1.6] });
const laminateTex = canvasTex(512, 256, (g, w, h) => {
  g.fillStyle = '#8e8d88'; g.fillRect(0, 0, w, h);
  speckle(g, w, h, 9000, ['rgba(60,60,58,.3)', 'rgba(190,190,185,.3)'], 1.2);
  g.strokeStyle = 'rgba(40,40,40,.18)'; for (let i = 0; i < 40; i++) { g.beginPath(); const x = rnd() * w, y = rnd() * h; g.moveTo(x, y); g.lineTo(x + rnd() * 60 - 30, y + rnd() * 8 - 4); g.stroke(); }
});
const cardboardTex = canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#a5875c'; g.fillRect(0, 0, w, h);
  g.fillStyle = 'rgba(80,60,35,.12)'; for (let x = 0; x < w; x += 6) g.fillRect(x, 0, 2, h);
  speckle(g, w, h, 4000, ['rgba(70,50,30,.35)', 'rgba(200,175,130,.3)'], 1.2);
});

/* ---------------------------------------------------------- materials */
const MAT = {
  concrete: new THREE.MeshStandardMaterial({ map: concreteTex, roughnessMap: concreteRough, roughness: 1, metalness: 0 }),
  wall: new THREE.MeshStandardMaterial({ map: blockTex, roughness: 0.92 }),
  ceiling: new THREE.MeshStandardMaterial({ color: 0x2b2d31, roughness: 0.95 }),
  fabric: new THREE.MeshStandardMaterial({ map: fabricTex, roughness: 0.96 }),
  baffle: new THREE.MeshStandardMaterial({ color: 0x2f3236, roughness: 0.8, metalness: 0.3 }),
  rubber: new THREE.MeshStandardMaterial({ map: rubberTex, roughness: 0.97 }),
  steel: new THREE.MeshStandardMaterial({ color: 0x55585e, roughness: 0.42, metalness: 0.85 }),
  darkSteel: new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.5, metalness: 0.75 }),
  alu: new THREE.MeshStandardMaterial({ color: 0xb5b9bf, roughness: 0.32, metalness: 0.9 }),
  laminate: new THREE.MeshStandardMaterial({ map: laminateTex, roughness: 0.55 }),
  panel: new THREE.MeshStandardMaterial({ color: 0x3b3e43, roughness: 0.7 }),
  cardboard: new THREE.MeshStandardMaterial({ map: cardboardTex, roughness: 0.95, side: THREE.DoubleSide }),
  yellow: new THREE.MeshStandardMaterial({ color: 0xd9a81e, roughness: 0.6 }),
  white: new THREE.MeshStandardMaterial({ color: 0xdedbd2, roughness: 0.7 }),
  tube: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff3e2, emissiveIntensity: 3.2, roughness: 0.4 }),
  fixture: new THREE.MeshStandardMaterial({ color: 0x8e9196, roughness: 0.5, metalness: 0.6 }),
  brass: new THREE.MeshStandardMaterial({ color: 0xd4a843, roughness: 0.28, metalness: 1 }),
  wood: new THREE.MeshStandardMaterial({ color: 0x8a6a45, roughness: 0.85 }),
};

/* ---------------------------------------------------------- level helpers */
const hitList = [];   // meshes bullets can hit
function mesh(geo, mat, { pos, rot, cast = true, recv = true, hit = null, parent = scene } = {}) {
  const m = new THREE.Mesh(geo, mat);
  if (pos) m.position.set(...pos);
  if (rot) m.rotation.set(...rot);
  m.castShadow = cast; m.receiveShadow = recv;
  if (hit) { m.userData.hit = hit; hitList.push(m); }
  parent.add(m);
  return m;
}
const box = (w, h, d, mat, pos, o = {}) => mesh(new THREE.BoxGeometry(w, h, d), mat, { pos, ...o });

function textTex(lines, { w = 512, h = 256, bg = '#e8e4da', fg = '#111', font = 'bold 120px system-ui', align = 'center' } = {}) {
  return canvasTex(w, h, (g) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.fillStyle = fg; g.textAlign = align; g.textBaseline = 'middle';
    const L = [].concat(lines);
    L.forEach((l, i) => { g.font = (typeof font === 'function' ? font(i) : font); g.fillText(l, align === 'center' ? w / 2 : 24, h * (i + 0.5) / L.length); });
  });
}

/* ---------------------------------------------------------- the room */
const roomLen = BACK_Z - END_Z, roomMid = (BACK_Z + END_Z) / 2;
mesh(new THREE.PlaneGeometry(ROOM_HW * 2, roomLen), MAT.concrete, { pos: [0, 0, roomMid], rot: [-Math.PI / 2, 0, 0], cast: false, hit: 'concrete' });
mesh(new THREE.PlaneGeometry(ROOM_HW * 2, roomLen), MAT.ceiling, { pos: [0, CEIL, roomMid], rot: [Math.PI / 2, 0, 0], cast: false, hit: 'metal' });
for (const s of [-1, 1]) {
  mesh(new THREE.PlaneGeometry(roomLen, CEIL), MAT.wall, { pos: [s * ROOM_HW, CEIL / 2, roomMid], rot: [0, -s * Math.PI / 2, 0], cast: false, hit: 'concrete' });
  // dark painted wainscot + distance markers on the side walls
  mesh(new THREE.PlaneGeometry(roomLen, 0.9), new THREE.MeshStandardMaterial({ color: 0x2c2e31, roughness: 0.8 }),
       { pos: [s * (ROOM_HW - 0.005), 0.45, roomMid], rot: [0, -s * Math.PI / 2, 0], cast: false, recv: true });
  for (const d of [5, 10, 15, 20, 25]) {
    const t = textTex([`${d}`, 'METERS'], { w: 256, h: 256, bg: '#d7a21c', fg: '#141414', font: i => i ? 'bold 34px system-ui' : 'bold 140px system-ui' });
    mesh(new THREE.PlaneGeometry(0.55, 0.55), new THREE.MeshStandardMaterial({ map: t, roughness: 0.6 }),
         { pos: [s * (ROOM_HW - 0.01), 2.05, EYE.z - d], rot: [0, -s * Math.PI / 2, 0], cast: false });
  }
}
mesh(new THREE.PlaneGeometry(ROOM_HW * 2, CEIL), MAT.wall, { pos: [0, CEIL / 2, BACK_Z], rot: [0, Math.PI, 0], cast: false });
mesh(new THREE.PlaneGeometry(ROOM_HW * 2, CEIL), MAT.darkSteel, { pos: [0, CEIL / 2, END_Z], cast: false, hit: 'metal' });
// floor distance lines
for (const d of [5, 10, 15, 20, 25]) {
  mesh(new THREE.PlaneGeometry(ROOM_HW * 2 - 0.4, 0.05), new THREE.MeshStandardMaterial({ color: 0xbdb7a6, roughness: 0.8, transparent: true, opacity: 0.55 }),
       { pos: [0, 0.003, EYE.z - d], rot: [-Math.PI / 2, 0, 0], cast: false, recv: true });
}
// rubber-block bullet trap: angled berm with a steel deflector in front
mesh(new THREE.BoxGeometry(ROOM_HW * 2, 3.6, 0.9), MAT.rubber, { pos: [0, 1.4, -26.6], rot: [-0.32, 0, 0], cast: false, hit: 'rubber' });
mesh(new THREE.BoxGeometry(ROOM_HW * 2, 0.6, 0.03), MAT.darkSteel, { pos: [0, 0.22, -25.55], rot: [-0.95, 0, 0], hit: 'metal' });
box(ROOM_HW * 2, 0.05, 0.6, MAT.yellow, [0, 0.43, -25.38], { hit: 'metal' });

// overhead baffles + fluorescent fixtures downrange
for (let z = -2.4; z > -25; z -= 3.0) {
  mesh(new THREE.BoxGeometry(ROOM_HW * 2, 1.05, 0.05), MAT.baffle, { pos: [0, 2.58, z], rot: [0.9, 0, 0], hit: 'metal' });
}
const lightRows = [-3.9, -9.9, -15.9, -21.9];
for (const z of lightRows) {
  for (const x of [-3.2, 0, 3.2]) {
    box(2.6, 0.06, 0.24, MAT.fixture, [x, CEIL - 0.04, z], { cast: false });
    box(2.5, 0.025, 0.05, MAT.tube, [x, CEIL - 0.08, z - 0.05], { cast: false });
    box(2.5, 0.025, 0.05, MAT.tube, [x, CEIL - 0.08, z + 0.05], { cast: false });
  }
  const ra = new THREE.RectAreaLight(0xfff2e0, 8, 9.6, 0.3);
  ra.position.set(0, CEIL - 0.1, z); ra.rotation.x = -Math.PI / 2; scene.add(ra);
}

// shooting booths
const LANES = [-3.6, -1.8, 0, 1.8, 3.6];
mesh(new THREE.BoxGeometry(ROOM_HW * 2, 0.5, BACK_Z + 0.75), MAT.ceiling, { pos: [0, 2.75, (BACK_Z - 0.75) / 2], cast: false });
box(ROOM_HW * 2, 0.5, 0.04, MAT.panel, [0, 2.75, -0.77], { cast: false });
for (const x of [-4.5, -2.7, -0.9, 0.9, 2.7, 4.5]) {
  box(0.05, 2.0, 1.3, MAT.fabric, [x, 1.15, -0.35], { hit: 'fabric' });
  box(0.07, 2.1, 0.06, MAT.alu, [x, 1.1, -1.02], { hit: 'metal' });
  box(0.07, 0.06, 1.36, MAT.alu, [x, 2.16, -0.35], { cast: false });
}
for (const x of LANES) {
  box(1.74, 0.04, BENCH.z0 - BENCH.z1, MAT.laminate, [x, BENCH.y - 0.02, (BENCH.z0 + BENCH.z1) / 2], { hit: 'wood' });
  box(1.74, BENCH.y - 0.04, 0.03, MAT.panel, [x, (BENCH.y - 0.04) / 2, BENCH.z1 + 0.015], { hit: 'wood' });
  box(1.74, 0.03, 0.04, MAT.alu, [x, BENCH.y - 0.005, BENCH.z1 + 0.01], { cast: false });
}
// booth light (overhead panel above the shooter)
box(ROOM_HW * 2 - 0.4, 0.02, 0.5, MAT.tube, [0, 2.49, 0.25], { cast: false });
const boothArea = new THREE.RectAreaLight(0xfff6ea, 4, ROOM_HW * 2 - 0.4, 0.5);
boothArea.position.set(0, 2.47, 0.25); boothArea.rotation.x = -Math.PI / 2; scene.add(boothArea);

// a few props on our bench: ammo box + spare mag
{
  const lbl = textTex(['9mm LUGER', '115 GR FMJ · 50 RDS'], { w: 512, h: 256, bg: '#1d3a6b', fg: '#f1f1f1', font: i => i ? 'bold 40px system-ui' : 'bold 84px system-ui' });
  const boxMat = new THREE.MeshStandardMaterial({ color: 0x1d3a6b, roughness: 0.75 });
  const lblMat = new THREE.MeshStandardMaterial({ map: lbl, roughness: 0.7 });
  const ab = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.04, 0.075), [boxMat, boxMat, lblMat, boxMat, boxMat, boxMat]);
  ab.position.set(-0.45, BENCH.y + 0.02, -0.42); ab.rotation.y = 0.35; ab.castShadow = ab.receiveShadow = true; scene.add(ab);
  box(0.032, 0.025, 0.14, new THREE.MeshStandardMaterial({ color: 0x18191b, roughness: 0.6, metalness: 0.4 }), [0.45, BENCH.y + 0.013, -0.45], { rot: [0, -0.5, 0] });
}

/* ---------------------------------------------------------- lights */
scene.add(new THREE.HemisphereLight(0xd8dee6, 0x2a2824, 0.35));
const tSpot = new THREE.SpotLight(0xfff0dc, 70, 0, 0.22, 0.75, 2);
tSpot.position.set(0, 2.2, -0.95); tSpot.target.position.set(0, 1.1, -14);
tSpot.castShadow = true; tSpot.shadow.mapSize.set(2048, 2048); tSpot.shadow.bias = -0.0004; tSpot.shadow.normalBias = 0.02;
tSpot.shadow.camera.near = 0.5; tSpot.shadow.camera.far = 30;
scene.add(tSpot, tSpot.target);
const bSpot = new THREE.SpotLight(0xffffff, 9, 0, 0.85, 0.8, 2);
bSpot.position.set(0.35, 2.46, 0.7); bSpot.target.position.set(0, 1.0, -0.4);
bSpot.castShadow = true; bSpot.shadow.mapSize.set(1024, 1024); bSpot.shadow.bias = -0.0005; bSpot.shadow.normalBias = 0.01;
bSpot.shadow.camera.near = 0.2; bSpot.shadow.camera.far = 6;
scene.add(bSpot, bSpot.target);
const endFlood = new THREE.SpotLight(0xffd7aa, 160, 0, 0.75, 0.7, 2);
endFlood.position.set(0, 2.85, -19.5); endFlood.target.position.set(0, 0.8, -26.5);
scene.add(endFlood, endFlood.target);

/* ---------------------------------------------------------- paper targets */
const PX_MM = 1024 / (PAPER_M * 1000); // canvas px per mm
const ringR = s => (11 - s) * 25;      // ring radius in mm (25 m precision pistol face)
function drawFace(g) {
  const S = 1024, c = S / 2;
  g.fillStyle = '#efebe1'; g.fillRect(0, 0, S, S);
  speckle(g, S, S, 4000, ['rgba(150,140,120,.12)', 'rgba(255,255,255,.3)'], 1.2);
  g.fillStyle = '#121212'; g.beginPath(); g.arc(c, c, ringR(7) * PX_MM, 0, 7); g.fill();
  g.lineWidth = 2.2;
  for (let s = 1; s <= 10; s++) { g.strokeStyle = s >= 7 ? '#e8e4da' : '#121212'; g.beginPath(); g.arc(c, c, ringR(s) * PX_MM, 0, 7); g.stroke(); }
  g.strokeStyle = '#e8e4da'; g.lineWidth = 1.4; g.beginPath(); g.arc(c, c, 12.5 * PX_MM, 0, 7); g.stroke();
  g.font = 'bold 30px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let s = 1; s <= 8; s++) {
    const r = (ringR(s) - 12.5) * PX_MM;
    g.fillStyle = s >= 7 ? '#e8e4da' : '#121212';
    g.fillText(s, c - r, c); g.fillText(s, c + r, c); g.fillText(s, c, c - r); g.fillText(s, c, c + r);
  }
  g.font = 'bold 20px system-ui'; g.fillStyle = '#5a554c'; g.textAlign = 'left'; g.fillText('25 M PRECISION PISTOL', 22, S - 26);
  g.textAlign = 'right'; g.fillText('PHONE RANGE', S - 22, S - 26);
}
function drawHole(g, x, y) {
  const r = 4.5 * PX_MM, inBlack = Math.hypot(x - 512, y - 512) < ringR(7) * PX_MM;
  // bullet wipe / torn fibres
  const gr = g.createRadialGradient(x, y, r * 0.8, x, y, r * 1.9);
  gr.addColorStop(0, inBlack ? 'rgba(170,165,155,.75)' : 'rgba(35,32,30,.7)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.beginPath(); g.arc(x, y, r * 1.9, 0, 7); g.fill();
  g.fillStyle = '#2c2117'; g.beginPath();
  for (let i = 0; i <= 14; i++) { const a = i / 14 * Math.PI * 2, rr = r * (0.88 + Math.random() * 0.22); g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
  g.fill();
}
function makeCarrier(x, dist, decor) {
  const c = { x, z: EYE.z - dist, target: EYE.z - dist, swing: 0, swingV: 0, decor };
  box(0.06, 0.05, 25.2, MAT.darkSteel, [x, 2.66, -13.4], { cast: false });
  c.root = new THREE.Group(); scene.add(c.root);
  box(0.16, 0.12, 0.24, MAT.darkSteel, [0, 2.56, 0], { parent: c.root, hit: 'metal' });
  mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.74, 8), MAT.steel, { pos: [0, 2.13, 0], parent: c.root, hit: 'metal' });
  box(0.64, 0.028, 0.022, MAT.darkSteel, [0, 1.765, 0], { parent: c.root, hit: 'metal' });
  c.pivot = new THREE.Group(); c.pivot.position.y = 1.752; c.root.add(c.pivot);
  const cv = document.createElement('canvas'); cv.width = cv.height = 1024;
  c.g = cv.getContext('2d'); drawFace(c.g);
  c.tex = new THREE.CanvasTexture(cv); c.tex.colorSpace = THREE.SRGBColorSpace; c.tex.anisotropy = MAX_ANISO;
  c.paper = mesh(new THREE.PlaneGeometry(PAPER_M, PAPER_M), new THREE.MeshStandardMaterial({ map: c.tex, roughness: 0.92 }),
                 { pos: [0, -0.012 - PAPER_M / 2, 0.003], parent: c.pivot, hit: 'paper' });
  c.paper.userData.carrier = c;
  c.backer = mesh(new THREE.PlaneGeometry(0.6, 0.66), MAT.cardboard, { pos: [0, -0.33, 0], parent: c.pivot, hit: 'backer' });
  c.root.position.set(x, 0, c.z);
  if (decor) for (let i = 0; i < 6 + rnd() * 10; i++) {
    const a = rnd() * 7, d = Math.abs(gauss()) * 60 * PX_MM; drawHole(c.g, 512 + Math.cos(a) * d, 512 + Math.sin(a) * d);
  }
  c.tex.needsUpdate = true;
  return c;
}
const carrier = makeCarrier(0, 10, false);
const decorCarriers = [makeCarrier(-3.6, 25, true), makeCarrier(-1.8, 22, true), makeCarrier(1.8, 25, true), makeCarrier(3.6, 23, true)];
const carriers = [carrier, ...decorCarriers];

/* ---------------------------------------------------------- steel */
function paintCanvas(color) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 256;
  const g = cv.getContext('2d');
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const repaint = () => { g.fillStyle = color; g.fillRect(0, 0, 256, 256); speckle(g, 256, 256, 1500, ['rgba(0,0,0,.06)', 'rgba(255,255,255,.08)'], 1.4); tex.needsUpdate = true; };
  repaint();
  return { g, tex, repaint };
}
function splat(p, u, v) {
  const g = p.paint.g, x = u * 256, y = (1 - v) * 256;
  g.fillStyle = 'rgba(95,97,102,.95)';
  g.beginPath(); for (let i = 0; i <= 12; i++) { const a = i / 12 * 7, r = 5 + Math.random() * 6; g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); } g.fill();
  g.strokeStyle = 'rgba(95,97,102,.8)'; g.lineWidth = 1.2;
  for (let i = 0; i < 7; i++) { const a = Math.random() * 7, r = 9 + Math.random() * 16; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); g.stroke(); }
  p.paint.tex.needsUpdate = true;
}
const PLATE_DEFS = [
  { x: -3.3, d: 8, r: 0.17, h: 0.75, c: '#f2efe6' }, { x: -1.25, d: 9.5, r: 0.15, h: 0.95, c: '#ff7a1a' }, { x: 1.35, d: 8.5, r: 0.17, h: 0.8, c: '#f2efe6' },
  { x: 3.25, d: 10, r: 0.2, h: 0.85, c: '#ff7a1a', rect: true }, { x: -2.4, d: 13, r: 0.19, h: 0.9, c: '#f2efe6', rect: true }, { x: 0.35, d: 12, r: 0.15, h: 1.0, c: '#ff7a1a' },
  { x: 2.55, d: 14.5, r: 0.2, h: 0.8, c: '#f2efe6' }, { x: -3.55, d: 17, r: 0.22, h: 0.95, c: '#ff7a1a' }, { x: -0.8, d: 17.5, r: 0.2, h: 0.8, c: '#f2efe6' },
  { x: 1.7, d: 19.5, r: 0.23, h: 0.95, c: '#ff7a1a', rect: true }, { x: 3.65, d: 18, r: 0.21, h: 0.85, c: '#f2efe6' },
];
const plates = PLATE_DEFS.map(def => {
  const p = { ...def, z: EYE.z - def.d, ang: 0, vel: 0, want: 'up', active: false, upAt: 0, upDur: 0, resetAt: 0 };
  p.root = new THREE.Group(); p.root.position.set(def.x, 0, p.z); scene.add(p.root);
  const pw = (def.rect ? def.r * 1.5 : def.r * 2) / 2 + 0.05;
  box(pw * 2 + 0.16, 0.02, 0.34, MAT.darkSteel, [0, 0.01, 0], { parent: p.root, hit: 'metal' });
  for (const sx of [-1, 1]) box(0.04, def.h + 0.04, 0.04, MAT.steel, [sx * pw, (def.h + 0.04) / 2, 0], { parent: p.root, hit: 'metal' });
  mesh(new THREE.CylinderGeometry(0.014, 0.014, pw * 2, 10), MAT.darkSteel, { pos: [0, def.h, 0], rot: [0, 0, Math.PI / 2], parent: p.root });
  p.hinge = new THREE.Group(); p.hinge.position.set(0, def.h, 0); p.root.add(p.hinge);
  p.paint = paintCanvas(def.c);
  const paintMat = new THREE.MeshStandardMaterial({ map: p.paint.tex, roughness: 0.55, metalness: 0.15 });
  const edge = MAT.steel;
  let geo, mats;
  if (def.rect) { geo = new THREE.BoxGeometry(def.r * 1.5, def.r * 2.1, 0.012); mats = [edge, edge, edge, edge, paintMat, edge]; p.faceIdx = 4; }
  else { geo = new THREE.CylinderGeometry(def.r, def.r, 0.012, 40); geo.rotateX(Math.PI / 2); mats = [edge, paintMat, edge]; p.faceIdx = 1; }
  const ph = def.rect ? def.r * 2.1 : def.r * 2;
  box(0.03, 0.06, 0.012, MAT.darkSteel, [0, 0.03, 0], { parent: p.hinge });
  p.mesh = mesh(geo, mats, { pos: [0, 0.05 + ph / 2, 0], parent: p.hinge, hit: 'steel' });
  p.mesh.userData.plate = p;
  return p;
});
// two hanging gongs for fun
const gongs = [{ x: -3.0, d: 21, r: 0.24 }, { x: 3.1, d: 23, r: 0.28 }].map(def => {
  const g = { ...def, z: EYE.z - def.d, ang: 0, vel: 0 };
  const root = new THREE.Group(); root.position.set(def.x, 0, g.z); scene.add(root);
  for (const s of [-1, 1]) box(0.05, 1.75, 0.05, MAT.darkSteel, [s * 0.42, 0.875, 0], { parent: root, hit: 'metal' });
  box(0.92, 0.05, 0.05, MAT.darkSteel, [0, 1.75, 0], { parent: root, hit: 'metal' });
  g.pivot = new THREE.Group(); g.pivot.position.set(0, 1.72, 0); root.add(g.pivot);
  for (const s of [-1, 1]) mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.32, 5), MAT.steel, { pos: [s * def.r * 0.55, -0.16, 0], parent: g.pivot });
  g.paint = paintCanvas('#ffb21f');
  const geo = new THREE.CylinderGeometry(def.r, def.r, 0.014, 44); geo.rotateX(Math.PI / 2);
  g.mesh = mesh(geo, [MAT.steel, new THREE.MeshStandardMaterial({ map: g.paint.tex, roughness: 0.5, metalness: 0.2 }), MAT.steel],
                { pos: [0, -0.32 - def.r, 0], parent: g.pivot, hit: 'gong' });
  g.mesh.userData.gong = g;
  return g;
});

/* ---------------------------------------------------------- the pistol */
const flashTex = canvasTex(256, 256, (g) => {
  const c = 128;
  const gr = g.createRadialGradient(c, c, 0, c, c, 120);
  gr.addColorStop(0, 'rgba(255,255,240,1)'); gr.addColorStop(0.15, 'rgba(255,220,140,.95)'); gr.addColorStop(0.45, 'rgba(255,140,40,.35)'); gr.addColorStop(1, 'rgba(255,90,0,0)');
  g.fillStyle = gr;
  g.beginPath();
  for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2, r = i % 2 ? 40 : 118 * (0.7 + Math.random() * 0.3); g.lineTo(c + Math.cos(a) * r, c + Math.sin(a) * r); }
  g.fill();
});
function makeGun(frameColor) {
  const root = new THREE.Group(), recoil = new THREE.Group(), model = new THREE.Group();
  root.add(recoil); recoil.add(model);
  const slideMat = new THREE.MeshStandardMaterial({ color: 0x2a2c30, metalness: 0.85, roughness: 0.27 });
  const frameMat = new THREE.MeshStandardMaterial({ color: frameColor, metalness: 0.05, roughness: 0.74 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x0b0b0c, metalness: 0.5, roughness: 0.5 });
  // profiles are drawn side-on: x = forward along the bore (m), y = up
  const toLocal = (geo, depth) => { geo.translate(0, 0, -depth / 2); geo.rotateY(-Math.PI / 2); geo.translate(0, -0.08, -0.06); return geo; };
  const ext = (shape, depth, bev = 0.0016) => toLocal(new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelSegments: 2, curveSegments: 10 }), depth);
  const frame = new THREE.Shape([
    [0.006, 0.096], [0.168, 0.096], [0.168, 0.083], [0.126, 0.08], [0.121, 0.058], [0.106, 0.046], [0.074, 0.046],
    [0.068, 0.038], [0.046, -0.034], [0.04, -0.041], [-0.004, -0.041], [-0.01, -0.033], [0.013, 0.06], [-0.002, 0.08], [-0.01, 0.088],
  ].map(p => new THREE.Vector2(...p)));
  frame.holes.push(new THREE.Path([[0.078, 0.079], [0.116, 0.079], [0.113, 0.06], [0.103, 0.052], [0.081, 0.052], [0.075, 0.062]].map(p => new THREE.Vector2(...p))));
  mesh(ext(frame, 0.026), frameMat, { parent: model, recv: false });
  const slideG = new THREE.Group(); model.add(slideG);
  const slide = new THREE.Shape([[0, 0.097], [0.186, 0.097], [0.186, 0.119], [0.181, 0.127], [0.004, 0.127], [0, 0.121]].map(p => new THREE.Vector2(...p)));
  mesh(ext(slide, 0.0225, 0.0012), slideMat, { parent: slideG, recv: false });
  const L = (px, py) => [0, py - 0.08, px - 0.06];   // side-profile coords -> local
  // rear serrations
  for (let i = 0; i < 7; i++) for (const s of [-1, 1]) box(0.0008, 0.022, 0.0014, darkMat, [s * 0.0128, 0.112 - 0.08, 0.012 + i * 0.0042 - 0.06], { parent: slideG, cast: false, recv: false });
  // sights
  box(0.019, 0.006, 0.006, darkMat, L(0.013, 0.131), { parent: slideG, cast: false });
  box(0.0025, 0.0025, 0.0064, new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x99ff99, emissiveIntensity: 0.25 }), [0.0065, 0.1325 - 0.08, 0.013 - 0.06], { parent: slideG, cast: false });
  box(0.0025, 0.0025, 0.0064, new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x99ff99, emissiveIntensity: 0.25 }), [-0.0065, 0.1325 - 0.08, 0.013 - 0.06], { parent: slideG, cast: false });
  box(0.0045, 0.006, 0.005, darkMat, L(0.178, 0.131), { parent: slideG, cast: false });
  box(0.002, 0.002, 0.0052, new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x99ff99, emissiveIntensity: 0.8 }), L(0.178, 0.1335), { parent: slideG, cast: false });
  // ejection port with barrel hood (right side, top)
  box(0.012, 0.0022, 0.034, new THREE.MeshStandardMaterial({ color: 0x2b2a27, metalness: 0.9, roughness: 0.3 }), [-0.004, 0.1278 - 0.08, 0.118 - 0.06], { parent: slideG, cast: false });
  box(0.0018, 0.012, 0.034, darkMat, [-0.0125, 0.12 - 0.08, 0.118 - 0.06], { parent: slideG, cast: false });
  // muzzle
  mesh(new THREE.CylinderGeometry(0.0066, 0.0066, 0.004, 20), new THREE.MeshStandardMaterial({ color: 0x2a2b2d, metalness: 0.9, roughness: 0.3 }), { pos: L(0.1865, 0.111), rot: [Math.PI / 2, 0, 0], parent: slideG, cast: false });
  mesh(new THREE.CylinderGeometry(0.0046, 0.0046, 0.005, 16), new THREE.MeshBasicMaterial({ color: 0x000000 }), { pos: L(0.1875, 0.111), rot: [Math.PI / 2, 0, 0], parent: slideG, cast: false });
  // trigger, slide stop, takedown, rail
  box(0.006, 0.02, 0.006, darkMat, L(0.094, 0.066), { rot: [-0.25, 0, 0], parent: model, cast: false });
  box(0.0285, 0.003, 0.012, darkMat, L(0.105, 0.089), { parent: model, cast: false });
  box(0.0285, 0.004, 0.028, darkMat, L(0.15, 0.081), { parent: model, cast: false });
  box(0.031, 0.007, 0.05, darkMat, L(0.018, -0.044), { rot: [0.32, 0, 0], parent: model, cast: false });
  model.scale.setScalar(1.0);
  const muzzle = new THREE.Object3D(); muzzle.position.set(...L(0.2, 0.111)); slideG.add(muzzle);
  const port = new THREE.Object3D(); port.position.set(-0.012, 0.128 - 0.08, 0.118 - 0.06); model.add(port);
  // muzzle flash: two crossed sprites + a light
  const fmat = new THREE.SpriteMaterial({ map: flashTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 });
  const flash = new THREE.Sprite(fmat); flash.scale.setScalar(0.16); muzzle.add(flash);
  const flash2 = new THREE.Sprite(fmat.clone()); flash2.scale.setScalar(0.09); flash2.position.z = 0.04; muzzle.add(flash2);
  const light = new THREE.PointLight(0xffb060, 0, 7, 2); muzzle.add(light);
  root.traverse(o => { if (o.isMesh) o.castShadow = true; });
  scene.add(root);
  return { root, recoil, model, slideG, muzzle, port, flash, flash2, light, rec: 0, recV: 0, slide: 0, flashT: 0 };
}

/* ---------------------------------------------------------- particles + brass */
const softTex = canvasTex(64, 64, (g) => { const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); });
const parts = [];
for (let i = 0; i < 160; i++) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTex, transparent: true, depthWrite: false, opacity: 0 }));
  s.visible = false; scene.add(s); parts.push({ s, life: 0 });
}
let partIdx = 0;
function emit(pos, { n = 6, color = 0x8a8278, size = 0.08, grow = 0.4, life = 0.8, speed = 0.8, up = 0.4, grav = -1.0, add = false, opacity = 0.6, dir = null }) {
  for (let i = 0; i < n; i++) {
    const p = parts[partIdx = (partIdx + 1) % parts.length];
    p.s.visible = true; p.s.position.copy(pos);
    p.s.material.color.setHex(color); p.s.material.blending = add ? THREE.AdditiveBlending : THREE.NormalBlending;
    p.v = new THREE.Vector3(gauss() * speed, Math.abs(gauss()) * up + up * 0.5, gauss() * speed);
    if (dir) p.v.addScaledVector(dir, speed * (0.5 + Math.random()));
    p.life = p.max = life * (0.6 + Math.random() * 0.6); p.size = size * (0.6 + Math.random() * 0.8); p.grow = grow; p.grav = grav; p.op = opacity;
    p.s.scale.setScalar(p.size);
  }
}
function updateParts(dt) {
  for (const p of parts) {
    if (p.life <= 0) continue;
    p.life -= dt;
    if (p.life <= 0) { p.s.visible = false; continue; }
    const k = p.life / p.max;
    p.v.y += p.grav * dt; p.v.multiplyScalar(Math.exp(-2.2 * dt));
    p.s.position.addScaledVector(p.v, dt);
    p.s.scale.setScalar(p.size * (1 + (1 - k) * p.grow * 4));
    p.s.material.opacity = p.op * Math.min(1, k * 1.6);
  }
}
const shellGeo = new THREE.CylinderGeometry(0.0049, 0.0049, 0.019, 10);
const shells = [];
for (let i = 0; i < 40; i++) { const m = new THREE.Mesh(shellGeo, MAT.brass); m.castShadow = true; m.visible = false; scene.add(m); shells.push({ m, v: new THREE.Vector3(), w: new THREE.Vector3(), rest: true }); }
let shellIdx = 0;
function ejectShell(gun) {
  const s = shells[shellIdx = (shellIdx + 1) % shells.length];
  gun.port.getWorldPosition(s.m.position);
  const q = gun.root.getWorldQuaternion(new THREE.Quaternion());
  s.v.set(-1.6 - Math.random() * 0.8, 1.7 + Math.random() * 0.6, 0.3 * Math.random()).applyQuaternion(q);
  s.w.set(R(-30, 30), R(-30, 30), R(-30, 30));
  s.m.quaternion.copy(q); s.m.visible = true; s.rest = false; s.bounces = 0;
}
function updateShells(dt) {
  for (const s of shells) {
    if (s.rest || !s.m.visible) continue;
    s.v.y -= 9.8 * dt;
    s.m.position.addScaledVector(s.v, dt);
    s.m.rotation.x += s.w.x * dt; s.m.rotation.y += s.w.y * dt; s.m.rotation.z += s.w.z * dt;
    const p = s.m.position;
    const onBench = Math.abs(p.x - Math.round(p.x / 1.8) * 1.8) < 0.86 && p.z < BENCH.z0 && p.z > BENCH.z1;
    const floor = (onBench && p.y > BENCH.y - 0.05 ? BENCH.y : 0) + 0.005;
    if (p.y < floor && s.v.y < 0) {
      p.y = floor; s.bounces++;
      if (s.v.length() > 0.5) sTinkle(clamp(s.v.length() / 4, 0.05, 0.4), p.x);
      s.v.y *= -0.35; s.v.x *= 0.5; s.v.z *= 0.5; s.w.multiplyScalar(0.5);
      if (s.bounces > 3 || s.v.length() < 0.3) { s.rest = true; s.m.rotation.set(Math.PI / 2, Math.random() * 6, 0); s.m.position.y = floor; }
    }
  }
}

/* ---------------------------------------------------------- audio */
let ac = null, master, verbIn, noiseBuf, motorG, motorO;
function initAudio() {
  if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
  try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
  const comp = ac.createDynamicsCompressor();
  comp.threshold.value = -12; comp.ratio.value = 8; comp.attack.value = 0.001; comp.release.value = 0.2;
  master = ac.createGain(); master.gain.value = 0.85; master.connect(comp); comp.connect(ac.destination);
  const sr = ac.sampleRate, len = (sr * 2.0) | 0, ir = ac.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.4) * 0.5;
    for (const t of [0.011, 0.019, 0.027, 0.041, 0.058, 0.083, 0.12]) { const j = (t * sr * (1 + ch * 0.07)) | 0; d[j] += 0.6 * (Math.random() > .5 ? 1 : -1); }
  }
  const verb = ac.createConvolver(); verb.buffer = ir;
  verbIn = ac.createGain(); verbIn.gain.value = 0.42; verbIn.connect(verb); verb.connect(master);
  noiseBuf = ac.createBuffer(1, sr * 2, sr); const nd = noiseBuf.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  // target-carrier motor
  motorO = ac.createOscillator(); motorO.type = 'sawtooth'; motorO.frequency.value = 92;
  const mf = ac.createBiquadFilter(); mf.type = 'lowpass'; mf.frequency.value = 520;
  motorG = ac.createGain(); motorG.gain.value = 0;
  motorO.connect(mf); mf.connect(motorG); motorG.connect(master); motorO.start();
  $('sound').style.display = 'none';
}
function bus(pan = 0, wet = 1) {
  const p = ac.createStereoPanner(); p.pan.value = clamp(pan, -1, 1); p.connect(master);
  const s = ac.createGain(); s.gain.value = wet; p.connect(s); s.connect(verbIn); return p;
}
function nz(t, out, { type = 'lowpass', f = 3000, f2 = null, q = 0.7, gain = 1, attack = 0.0008, decay = 0.1 }) {
  const src = ac.createBufferSource(); src.buffer = noiseBuf;
  const fl = ac.createBiquadFilter(); fl.type = type; fl.frequency.setValueAtTime(f, t); if (f2) fl.frequency.exponentialRampToValueAtTime(f2, t + attack + decay); fl.Q.value = q;
  const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  src.connect(fl); fl.connect(g); g.connect(out); src.start(t, Math.random() * 1.4); src.stop(t + attack + decay + 0.05);
}
function tn(t, out, { f, f2 = null, type = 'sine', gain = 0.5, attack = 0.001, decay = 0.2 }) {
  const o = ac.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + attack + decay);
  const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  o.connect(g); g.connect(out); o.start(t); o.stop(t + attack + decay + 0.05);
}
function sShot(pan, far = false) {
  if (!ac) return;
  const t = ac.currentTime + 0.002, o = bus(pan, far ? 1.8 : 1);
  if (far) {
    nz(t, o, { f: 900, f2: 250, gain: 0.22, decay: 0.22 });
    tn(t, o, { f: 110, f2: 45, gain: 0.16, decay: 0.2 });
    return;
  }
  nz(t, o, { type: 'highpass', f: 2400, gain: 1.3, decay: 0.025 });
  nz(t, o, { f: 4200, f2: 600, gain: 1.4, decay: 0.17 });
  tn(t, o, { f: 150, f2: 40, gain: 1.1, decay: 0.24 });
  tn(t, o, { f: 70, f2: 30, gain: 0.7, decay: 0.3, type: 'triangle' });
  nz(t + 0.03, o, { type: 'bandpass', f: 3300, q: 4, gain: 0.3, decay: 0.03 });
}
function sPing(pan, vol, delay = 0, base = 1) {
  if (!ac) return;
  const t = ac.currentTime + delay + 0.002, o = bus(pan, 0.8);
  nz(t, o, { type: 'highpass', f: 3000, gain: 0.25 * vol, decay: 0.02 });
  [[1180, .5, .9], [1830, .35, .7], [2960, .22, .45], [4270, .14, .3], [640, .2, .5]].forEach(([f, g, d]) => tn(t, o, { f: f * base * R(0.96, 1.04), gain: g * vol, decay: d * R(0.8, 1.2) }));
}
function sClick(pan = 0.2) { if (!ac) return; const t = ac.currentTime, o = bus(pan, 0.3); nz(t, o, { type: 'bandpass', f: 2600, q: 3, gain: 0.45, decay: 0.03 }); tn(t, o, { f: 900, gain: 0.08, decay: 0.03 }); }
function sReload(pan = 0.2) {
  if (!ac) return; const t = ac.currentTime, o = bus(pan, 0.35);
  nz(t + 0.05, o, { type: 'bandpass', f: 2200, q: 3, gain: 0.35, decay: 0.04 });
  nz(t + 0.32, o, { type: 'lowpass', f: 600, gain: 0.25, decay: 0.08 });
  nz(t + 0.75, o, { type: 'bandpass', f: 1600, q: 2, gain: 0.5, decay: 0.05 }); tn(t + 0.75, o, { f: 220, f2: 120, gain: 0.2, decay: 0.06 });
  nz(t + 1.15, o, { type: 'bandpass', f: 3000, q: 2, gain: 0.7, decay: 0.05 }); nz(t + 1.17, o, { type: 'bandpass', f: 1800, q: 3, gain: 0.4, decay: 0.05 });
}
function sTinkle(vol, x) { if (!ac) return; const t = ac.currentTime, o = bus(x / 3, 0.4); tn(t, o, { f: R(3600, 6200), gain: vol * 0.25, decay: 0.07 }); tn(t, o, { f: R(7000, 9000), gain: vol * 0.12, decay: 0.05 }); }
function sBeep(f = 2600, d = 0.18, g = 0.35) { if (!ac) return; const t = ac.currentTime, o = bus(0, 0.2); tn(t, o, { f, type: 'square', gain: g, attack: 0.002, decay: d }); }
function sPaper(pan, delay) { if (!ac) return; const t = ac.currentTime + delay, o = bus(pan, 0.5); nz(t, o, { type: 'bandpass', f: 1400, q: 1, gain: 0.08, decay: 0.03 }); }
let ambientOn = true, nextAmbient = now() + 6;
addEventListener('pointerdown', initAudio);
addEventListener('keydown', initAudio);
$('sound').onclick = initAudio;

/* ---------------------------------------------------------- aim filter */
class OneEuro {
  constructor(minCut = 1.4, beta = 5, dCut = 1.2) { this.minCut = minCut; this.beta = beta; this.dCut = dCut; this.x = null; this.dx = 0; }
  static a(cut, dt) { const r = 2 * Math.PI * cut * dt; return r / (r + 1); }
  f(x, dt) {
    if (this.x === null) { this.x = x; return x; }
    const dx = (x - this.x) / Math.max(dt, 1e-3);
    this.dx = lerp(this.dx, dx, OneEuro.a(this.dCut, dt));
    const cut = this.minCut + this.beta * Math.abs(this.dx);
    this.x = lerp(this.x, x, OneEuro.a(cut, dt));
    return this.x;
  }
}

/* ---------------------------------------------------------- players */
const players = [];
function addPlayer(slot) {
  const p = {
    slot, col: PCOL[slot], phone: null, yaw: 0, pitch: 0, rawYaw: 0, rawPitch: 0, fy: new OneEuro(), fp: new OneEuro(),
    ammo: MAG, reload: 0, lastF: null, lastEv: 0, showRet: true, cal: null, nx: 0, ny: 0, aimDist: 10,
    paper: { total: 0, n: 0, xs: 0, list: [] }, steel: { score: 0, hits: 0, shots: 0, combo: 0, rts: [] },
  };
  p.gun = makeGun(slot === 0 ? 0x161718 : 0x8a7557);
  p.ret = document.createElement('div'); p.ret.className = 'ret';
  p.ret.innerHTML = `<svg viewBox="-22 -22 44 44"><circle r="13" fill="none" stroke="${p.col.css}" stroke-width="1.6" opacity=".9"/>
    <circle r="1.9" fill="${p.col.css}"/><path d="M0 -21V-15M0 21V15M-21 0H-15M21 0H15" stroke="${p.col.css}" stroke-width="1.6"/>
    <circle class="rl" r="17" fill="none" stroke="#ffb020" stroke-width="2.4" stroke-dasharray="0 200" transform="rotate(-90)"/></svg><div class="tag" style="color:${p.col.css}"></div>`;
  $('reticles').appendChild(p.ret);
  players.push(p);
  layoutGuns();
  return p;
}
function removePlayer(p) {
  scene.remove(p.gun.root); p.ret.remove();
  players.splice(players.indexOf(p), 1);
  layoutGuns();
}
function layoutGuns() {
  for (const p of players) p.gunOff = new THREE.Vector3(players.length > 1 ? (p.slot === 0 ? 0.19 : -0.19) : 0.19, -0.16, -0.52);
}
const camLocal = new THREE.Vector3(), tmpV = new THREE.Vector3(), tmpV2 = new THREE.Vector3();
function aimDir(yaw, pitch, out = new THREE.Vector3()) {
  return out.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)).applyQuaternion(camQ).normalize();
}
function limits() {
  const hv = THREE.MathUtils.degToRad(camera.fov / 2), hh = Math.atan(Math.tan(hv) * camera.aspect);
  return { y: hh * 0.96, p: hv * 0.94 };
}
addPlayer(0);

/* ---------------------------------------------------------- shooting */
const ray = new THREE.Raycaster(); ray.far = 40;
const queue = [];   // delayed impacts (bullet flight + sound travel)
function castAim(dir) {
  ray.set(camera.position, dir);
  const hits = ray.intersectObjects(hitList, false);
  for (const h of hits) if (isLive(h.object)) return h;
  return null;
}
function isLive(o) { for (let x = o; x; x = x.parent) if (!x.visible) return false; return true; }
function fire(p, yaw, pitch) {
  if (p.reload > 0) return;
  const g = p.gun;
  if (p.ammo <= 0) { sClick(p.gunOff.x); sendTo(p.phone, { type: 'empty' }); showTag(p, 'RELOAD', 1.2); return; }
  p.ammo--;
  if (mode === 'steel' && steel.state === 'run') p.steel.shots++;
  // recoil, slide, flash, smoke, brass
  g.recV += 26; g.slide = 1; g.flashT = 0.055;
  g.flash.material.rotation = Math.random() * 6; g.flash.scale.setScalar(R(0.12, 0.19));
  g.flash2.material.rotation = Math.random() * 6;
  ejectShell(g);
  const mz = g.muzzle.getWorldPosition(new THREE.Vector3());
  emit(mz, { n: 3, color: 0xb8b4ae, size: 0.025, grow: 0.35, life: 1.2, speed: 0.08, up: 0.15, grav: 0.1, opacity: 0.12, dir: g.muzzle.getWorldDirection(new THREE.Vector3()) });
  sShot(clamp(p.gunOff.x * 2.5, -1, 1));
  $('flash').style.opacity = 1; flashUntil = now() + 0.05;
  shake += 0.004;
  const spread = 0.0011;
  const dir = aimDir(yaw + gauss() * spread, pitch + gauss() * spread);
  const hit = castAim(dir);
  if (hit) {
    const dt = hit.distance / 360;
    queue.push({ t: now() + dt, fn: () => impact(p, hit, dir) });
  } else if (mode === 'steel' && steel.state === 'run') p.steel.combo = 0;
  if (p.ammo === 0) showTag(p, 'EMPTY · RELOAD', 1.6);
  pushHud(p);
}
function impact(p, h, dir) {
  const type = h.object.userData.hit, pt = h.point;
  const nrm = h.face ? h.face.normal.clone().transformDirection(h.object.matrixWorld) : dir.clone().negate();
  const pan = clamp(pt.x / 5, -1, 1), backT = h.distance / 343;
  if (type === 'paper' || type === 'backer') {
    const c = h.object.userData.carrier || h.object.parent.children.find(o => o.userData.carrier)?.userData.carrier;
    if (type === 'paper' && c) {
      const u = h.uv.x, v = h.uv.y;
      drawHole(c.g, u * 1024, (1 - v) * 1024); c.tex.needsUpdate = true;
      if (c === carrier) {
        const rmm = Math.hypot(u - 0.5, v - 0.5) * PAPER_M * 1000 - 4.5;
        let s = rmm <= 0 ? 10 : clamp(11 - Math.ceil(rmm / 25), 0, 10);
        const x = rmm <= 12.5;
        if (mode === 'paper') {
          p.paper.total += s; p.paper.n++; if (x) p.paper.xs++;
          p.paper.list.push({ s, x, slot: p.slot });
          shotList.push({ s, x, slot: p.slot });
          popup(pt, s === 0 ? 'MISS' : (x ? 'X' : String(s)), s >= 9 ? '#ffd23f' : s >= 7 ? '#ffffff' : '#c8ccd2');
          sendTo(p.phone, { type: 'buzz', p: s >= 9 ? [25, 40, 25] : [20] });
        }
      }
      c.swingV += 1.2 + Math.random();
      emit(pt.clone().addScaledVector(dir, 0.02), { n: 4, color: 0xe8e4da, size: 0.012, grow: 0, life: 0.6, speed: 0.6, up: 0.4, grav: -3, opacity: 0.9, dir });
    }
    sPaper(pan, backT);
    // the bullet carries on into the berm
    const behind = castThrough(pt, dir, h.object);
    if (behind) queue.push({ t: now() + (behind.distance / 360), fn: () => dust(behind, dir) });
    return;
  }
  if (type === 'steel') {
    const pl = h.object.userData.plate;
    if (h.face && h.face.materialIndex === pl.faceIdx && h.uv) splat(pl, h.uv.x, h.uv.y);
    sPing(pan, clamp(1.2 - h.distance / 40, 0.4, 1), backT, 1 + (0.2 - pl.r) * 2);
    emit(pt, { n: 10, color: 0xffc070, size: 0.025, grow: 0, life: 0.25, speed: 2.2, up: 1.2, grav: -6, add: true, opacity: 1, dir: nrm });
    emit(pt, { n: 3, color: 0x9a9590, size: 0.06, grow: 0.5, life: 0.7, speed: 0.3, up: 0.3, grav: 0.1, opacity: 0.35 });
    if (pl.want === 'up' && pl.ang > -0.2) {
      pl.want = 'down'; pl.vel -= 9;
      if (mode === 'steel') onPlateHit(p, pl);
    } else pl.vel -= 2;
    sendTo(p.phone, { type: 'buzz', p: [30, 30, 30] });
    return;
  }
  if (type === 'gong') {
    const g = h.object.userData.gong;
    if (h.face && h.face.materialIndex === 1 && h.uv) splat(g, h.uv.x, h.uv.y);
    g.vel -= 2.2; sPing(pan, 1, backT, 0.62);
    emit(pt, { n: 8, color: 0xffc070, size: 0.025, grow: 0, life: 0.25, speed: 2, up: 1, grav: -6, add: true, opacity: 1, dir: nrm });
    popup(pt, 'DING', '#ffb21f');
    sendTo(p.phone, { type: 'buzz', p: [30, 30, 30] });
    if (mode === 'steel' && steel.state === 'run') p.steel.combo = 0;
    return;
  }
  dust(h, dir);
  if (mode === 'steel' && steel.state === 'run') p.steel.combo = 0;
}
function castThrough(from, dir, skip) {
  ray.set(from.clone().addScaledVector(dir, 0.01), dir);
  for (const h of ray.intersectObjects(hitList, false)) if (h.object !== skip && isLive(h.object) && h.object.userData.hit !== 'backer') return h;
  return null;
}
function dust(h, dir) {
  const type = h.object.userData.hit, pt = h.point;
  const nrm = h.face ? h.face.normal.clone().transformDirection(h.object.matrixWorld) : dir.clone().negate();
  if (type === 'metal') {
    emit(pt, { n: 7, color: 0xffb060, size: 0.02, grow: 0, life: 0.2, speed: 2, up: 0.8, grav: -6, add: true, opacity: 1, dir: nrm });
    sPing(clamp(pt.x / 5, -1, 1), 0.25, h.distance / 343, 1.6);
  } else {
    const col = type === 'rubber' ? 0x4a4440 : type === 'concrete' ? 0xa49c90 : type === 'wood' ? 0xa8946f : 0x8a8580;
    emit(pt, { n: 6, color: col, size: type === 'rubber' ? 0.14 : 0.07, grow: 0.5, life: 0.9, speed: 0.4, up: 0.5, grav: -0.6, opacity: 0.55, dir: nrm });
  }
}

/* ---------------------------------------------------------- popups / tags */
const pops = [];
function popup(pos, text, color) {
  const el = document.createElement('div'); el.className = 'pop'; el.textContent = text; el.style.color = color;
  $('popups').appendChild(el); pops.push({ el, pos: pos.clone(), t: 0 });
}
function showTag(p, text, dur) { p.tagText = text; p.tagUntil = now() + dur; }

/* ---------------------------------------------------------- modes */
let mode = 'paper', distIdx = 1, bringing = false;
const shotList = [];
const steel = { state: 'idle', timeLeft: STEEL_TIME, nextSpawn: 0, countT: 0, clock: 0 };
let msgUntil = 0;
function message(a, b = '', dur = 1.6) { $('msg').textContent = a; $('sub').textContent = b; msgUntil = now() + dur; }
function setMode(m) {
  if (m === mode) return;
  mode = m;
  if (mode === 'paper') {
    steel.state = 'idle'; $('timer').style.display = 'none'; $('results').style.display = 'none';
    for (const pl of plates) pl.root.visible = false;
    sendCarrier(DISTS[distIdx]);
    message('PRECISION', `paper target · ${DISTS[distIdx]} m`);
  } else {
    for (const pl of plates) { pl.root.visible = true; pl.want = 'up'; pl.active = false; pl.paint.repaint(); }
    sendCarrier(25);
    message('STEEL CHALLENGE', 'tap START on your phone (or Space)', 2.5);
  }
  for (const p of players) pushHud(p);
}
function sendCarrier(d) { carrier.target = EYE.z - d; }
function newTarget() {
  drawFace(carrier.g); carrier.tex.needsUpdate = true;
  shotList.length = 0;
  for (const p of players) p.paper = { total: 0, n: 0, xs: 0, list: [] };
  message('NEW TARGET', '', 1);
}
function cycleDist() {
  if (mode !== 'paper') return;
  distIdx = (distIdx + 1) % DISTS.length; bringing = false; sendCarrier(DISTS[distIdx]);
  message(`${DISTS[distIdx]} M`, 'target moving', 1.2);
}
function setDist(i) { if (mode !== 'paper') setMode('paper'); distIdx = i; bringing = false; sendCarrier(DISTS[i]); message(`${DISTS[i]} M`, 'target moving', 1.2); }
function toggleBring() {
  if (mode !== 'paper') return;
  bringing = !bringing; sendCarrier(bringing ? 2.2 : DISTS[distIdx]);
  message(bringing ? 'BRINGING TARGET' : `${DISTS[distIdx]} M`, bringing ? 'take a look at your group' : 'target moving', 1.2);
}
for (const pl of plates) pl.root.visible = false;

function startSteel() {
  if (mode !== 'steel') setMode('steel');
  if (steel.state === 'count' || steel.state === 'run') return;
  for (const p of players) { p.steel = { score: 0, hits: 0, shots: 0, combo: 0, rts: [] }; p.ammo = MAG; p.reload = 0; }
  for (const pl of plates) { pl.want = 'down'; pl.active = false; pl.paint.repaint(); }
  steel.state = 'count'; steel.countT = 3; steel.lastBeep = 4; steel.timeLeft = STEEL_TIME;
  $('results').style.display = 'none';
  message('STANDBY', 'shooter ready…', 3);
}
function steelUpdate(dt) {
  steel.clock += dt;
  const t = steel.clock;
  if (mode !== 'steel') return;
  if (steel.state === 'idle' || steel.state === 'done') {
    for (const pl of plates) if (pl.want === 'down' && t > pl.resetAt && pl.resetAt) { pl.want = 'up'; pl.resetAt = 0; }
    return;
  }
  if (steel.state === 'count') {
    steel.countT -= dt;
    const n = Math.ceil(steel.countT);
    if (n !== steel.lastBeep && n > 0) { steel.lastBeep = n; message(String(n), 'standby', 0.9); sBeep(1200, 0.06, 0.15); }
    if (steel.countT <= 0) { steel.state = 'run'; steel.nextSpawn = t + 0.3; sBeep(2600, 0.45, 0.4); message('GO', '', 0.6); for (const p of players) sendTo(p.phone, { type: 'buzz', p: [120] }); }
    return;
  }
  // running
  steel.timeLeft -= dt;
  const prog = 1 - steel.timeLeft / STEEL_TIME;
  const upNow = plates.filter(p => p.active);
  if (t > steel.nextSpawn && upNow.length < 1 + Math.floor(prog * 2.6)) {
    const free = plates.filter(p => !p.active && p.ang < -1.2 && p.want === 'down');
    if (free.length) {
      const pl = free[(Math.random() * free.length) | 0];
      pl.want = 'up'; pl.active = true; pl.upAt = t; pl.upDur = lerp(3.0, 1.5, prog) + pl.d * 0.04;
      sClank(pl);
    }
    steel.nextSpawn = t + lerp(1.15, 0.5, prog) * R(0.7, 1.3);
  }
  for (const pl of plates) if (pl.active && t - pl.upAt > pl.upDur) { pl.active = false; pl.want = 'down'; for (const p of players) p.steel.combo = 0; }
  if (steel.timeLeft <= 0) endSteel();
}
function sClank(pl) { if (!ac) return; const t = ac.currentTime + pl.d / 343, o = bus(pl.x / 5, 0.6); nz(t, o, { type: 'bandpass', f: 900, q: 1.5, gain: 0.12, decay: 0.08 }); tn(t, o, { f: 420, gain: 0.05, decay: 0.15 }); }
function onPlateHit(p, pl) {
  const t = steel.clock;
  if (steel.state === 'run' && pl.active) {
    pl.active = false;
    const rt = t - pl.upAt;
    p.steel.combo++; p.steel.hits++; p.steel.rts.push(rt);
    const mult = 1 + 0.1 * Math.min(p.steel.combo - 1, 10);
    const pts = Math.round((100 + (pl.d - 6) * 8 + Math.max(0, pl.upDur - rt) * 50) * mult);
    p.steel.score += pts;
    popup(pl.mesh.getWorldPosition(new THREE.Vector3()), `+${pts}${p.steel.combo > 1 ? ' ×' + mult.toFixed(1) : ''}`, p.col.css);
  } else if (steel.state !== 'run') {
    pl.resetAt = t + 1.6;
  }
}
function endSteel() {
  steel.state = 'done'; $('timer').style.display = 'none';
  for (const pl of plates) { pl.active = false; if (pl.want === 'down') pl.resetAt = steel.clock + 2.5; }
  sBeep(1800, 0.6, 0.3);
  let best = 0; try { best = +localStorage.getItem('range_best') || 0; } catch (e) {}
  const top = Math.max(...players.map(p => p.steel.score));
  if (top > best) { best = top; try { localStorage.setItem('range_best', String(top)); } catch (e) {} }
  const rows = players.map(p => {
    const s = p.steel, acc = s.shots ? Math.round(s.hits / s.shots * 100) : 0;
    const rt = s.rts.length ? (s.rts.reduce((a, b) => a + b, 0) / s.rts.length).toFixed(2) + 's' : '–';
    return `<tr><td style="color:${p.col.css};font-weight:900">${p.col.name}</td><td><b>${s.score}</b></td><td>${s.hits}</td><td>${acc}%</td><td>${rt}</td></tr>`;
  }).join('');
  $('resTable').innerHTML = `<tr><th></th><th>SCORE</th><th>HITS</th><th>ACCURACY</th><th>AVG REACTION</th></tr>${rows}`;
  $('bestLine').textContent = `Range record on this laptop: ${best}`;
  $('results').style.display = 'block';
  message('', '', 0);
  for (const p of players) sendTo(p.phone, { type: 'buzz', p: [80, 60, 80] });
}

/* ---------------------------------------------------------- networking */
// Same link as Phone Racer, no server: WebRTC direct (PeerJS) with an MQTT relay fallback.
const ROOM = (() => {
  let c = null; try { c = sessionStorage.getItem('sr_room'); } catch (e) {}
  if (!c) { const A = 'abcdefghjkmnpqrstuvwxyz23456789'; c = ''; for (let i = 0; i < 5; i++) c += A[Math.floor(Math.random() * A.length)]; }
  try { sessionStorage.setItem('sr_room', c); } catch (e) {}
  return c;
})();
const PAD_URL = new URL('pad.html?v=' + Date.now().toString(36) + '#' + ROOM, location.href).href;
const ICE = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' }] };
const MQTT_URL = 'wss://broker.hivemq.com:8884/mqtt';
const links = {};
let peer = null, mq = null;
function sendTo(id, obj) {
  if (!id) return;
  const L = links[id];
  if (L && L.conn && L.conn.open) { try { L.conn.send(obj); return; } catch (e) {} }
  if (mq && mq.connected) mq.publish(`shootrange/${ROOM}/down/${id}`, JSON.stringify(obj), { qos: 0 });
}
function hudMsg(p) {
  return {
    type: 'hud', slot: p.slot, color: p.col.css, name: p.col.name, ammo: p.ammo, mag: MAG, rl: p.reload > 0 ? 1 : 0, mode,
    dist: bringing ? 'BRING' : DISTS[distIdx], xh: p.showRet ? 1 : 0,
    score: mode === 'paper' ? p.paper.total : p.steel.score,
    sub: mode === 'paper' ? `${p.paper.n} shots${p.paper.xs ? ' · ' + p.paper.xs + 'X' : ''}` : (steel.state === 'run' ? `${Math.max(0, steel.timeLeft).toFixed(0)}s left · combo ${p.steel.combo}` : steel.state === 'count' ? 'standby…' : steel.state === 'done' ? 'round over' : 'free practice'),
    st: steel.state,
  };
}
function pushHud(p) { if (p.phone) sendTo(p.phone, hudMsg(p)); }
function assignPhone(id) {
  let p = players.find(x => !x.phone);
  if (!p && players.length < 2) p = addPlayer(1);
  if (!p) { sendTo(id, { type: 'full', text: 'Range is full (2 shooters).' }); return null; }
  p.phone = id; p.lastF = null; p.lastEv = 0; p.fy = new OneEuro(1.2, 3); p.fp = new OneEuro(1.2, 3);
  sendTo(id, hudMsg(p));
  message(`${p.col.name} PICKED UP A PISTOL`, 'zero your sights on the dots', 2.2);
  refreshLobby();
  return p;
}
function onPhone(id, d, conn) {
  const L = links[id] || (links[id] = { conn: null, last: 0 });
  if (conn) L.conn = conn;
  L.last = performance.now();
  let p = players.find(x => x.phone === id);
  if (!p) p = assignPhone(id);
  if (!p) return;
  if (typeof d.x === 'number') { p.nx = d.x; p.ny = d.y; p.lastAim = now(); }
  p.cal = Array.isArray(d.cs) ? d.cs : null;
  if (Array.isArray(d.ev)) for (const [n, e] of d.ev) if (n > p.lastEv) { p.lastEv = n; onEvent(p, e); }
  if (typeof d.f === 'number') {
    if (p.lastF === null) p.lastF = d.f;
    const shots = Math.min(d.f - p.lastF, 3);
    if (shots > 0) {
      p.lastF = d.f;
      const [ay, ap] = ndcToAim(d.fx, d.fy);
      for (let i = 0; i < shots; i++) fire(p, ay, ap);
    }
  }
}
function onEvent(p, e) {
  if (e === 'hello') pushHud(p);
  else if (e === 'reload') startReload(p);
  else if (e === 'paper') setMode('paper');
  else if (e === 'steel') setMode('steel');
  else if (e === 'dist') cycleDist();
  else if (e === 'bring') toggleBring();
  else if (e === 'new') newTarget();
  else if (e === 'start') startSteel();
  else if (e === 'xhair') { p.showRet = !p.showRet; showTag(p, p.showRet ? 'CROSSHAIR ON' : 'IRON SIGHTS ONLY', 1.4); }
  else if (e === 'caldone') { message('SIGHTS ZEROED', 'fire a few shots to check', 1.8); p.fy = new OneEuro(1.2, 3); p.fp = new OneEuro(1.2, 3); sBeep(1900, 0.12, 0.2); }
  else if (e.startsWith('calfail')) {
    const why = { lr: 'LEFT and RIGHT looked like the same spot', tb: 'TOP and BOTTOM didn\'t look like a straight up/down tilt' }[e.split('_')[1]] || 'sensor reading was off';
    message('ZEROING FAILED', why + ' · put the sights right on each dot and try again', 4);
  }
  pushHud(p);
}
function startPeer() {
  const Pc = window.Peer || (window.peerjs && window.peerjs.Peer);
  if (!Pc) return;
  peer = new Pc('shootrange-' + ROOM, { debug: 0, config: ICE });
  peer.on('connection', conn => {
    conn.on('data', d => { if (d && d.id) onPhone(d.id, d, conn); });
    conn.on('close', () => { for (const k in links) if (links[k].conn === conn) links[k].conn = null; });
  });
  peer.on('disconnected', () => { try { peer.reconnect(); } catch (e) {} });
  peer.on('error', e => { if (['unavailable-id', 'network', 'server-error'].includes(e.type)) { try { peer.destroy(); } catch (x) {} setTimeout(startPeer, 3000); } });
}
function startRelay() {
  if (!window.mqtt) return;
  mq = mqtt.connect(MQTT_URL, { clientId: 'sr-game-' + ROOM + '-' + Math.random().toString(36).slice(2, 7), reconnectPeriod: 2000, keepalive: 30 });
  mq.on('connect', () => mq.subscribe(`shootrange/${ROOM}/up`, { qos: 0 }));
  mq.on('message', (t, buf) => { let d; try { d = JSON.parse(buf.toString()); } catch (e) { return; } if (d && d.id) onPhone(d.id, d, null); });
}
setInterval(() => {
  const t = performance.now();
  let changed = false;
  for (const p of [...players]) {
    if (p.phone && t - (links[p.phone]?.last || 0) > 4000) {
      p.phone = null; changed = true;
      if (p.slot === 1) removePlayer(p);
    }
  }
  if (changed) refreshLobby();
  for (const p of players) pushHud(p);
}, 250);
let showQR = true;
function refreshLobby() {
  const phones = players.filter(p => p.phone).length;
  showQR = phones < 2 && (phones === 0 || mode === 'paper' || steel.state !== 'run');
  if (phones === 1) showQR = qrForced;
  $('qr').style.display = showQR ? 'flex' : 'none';
  $('qrTitle').textContent = phones === 0 ? 'Scan to pick up the pistol' : 'Second shooter: scan to join';
  const chips = players.filter(p => p.phone).map(p => `<span style="color:${p.col.css}">●</span> ${p.col.name} phone connected`);
  $('phoneChip').innerHTML = chips.join(' &nbsp;·&nbsp; ') + (chips.length ? ' &nbsp;·&nbsp; Q for QR (2nd shooter)' : '');
  $('phoneChip').style.display = chips.length && !showQR ? 'block' : 'none';
  document.body.classList.toggle('mouse', !players[0].phone);
}
let qrForced = false;
function setupQR() {
  const qr = qrcode(0, 'M'); qr.addData(PAD_URL); qr.make();
  $('qrcode').innerHTML = qr.createImgTag(5, 0);
  $('qrUrl').innerHTML = `Room code <b style="font-size:18px;letter-spacing:.12em;color:#fff">${ROOM.toUpperCase()}</b>`;
}

/* ---------------------------------------------------------- reload */
function startReload(p) {
  if (p.reload > 0 || p.ammo === MAG) return;
  p.reload = 1.45; sReload(p.gunOff.x * 2.5); showTag(p, 'RELOADING', 1.45);
  pushHud(p);
}

/* ---------------------------------------------------------- mouse + keys */
const ndc = new THREE.Vector2(); let mouseSeen = false, mouseYaw = 0, mousePitch = 0;
const aimRay = new THREE.Raycaster();
function ndcToAim(x, y) {
  ndc.set(clamp(+x || 0, -1.15, 1.15), clamp(+y || 0, -1.15, 1.15));
  aimRay.setFromCamera(ndc, aimCam);
  const d = aimRay.ray.direction.clone().applyQuaternion(camQi);
  return [Math.atan2(d.x, -d.z), Math.asin(clamp(d.y, -1, 1))];
}
function mouseToAim(e) {
  [mouseYaw, mousePitch] = ndcToAim(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  mouseSeen = true;
}
addEventListener('pointermove', mouseToAim);
canvas.addEventListener('pointerdown', e => {
  if (e.button !== 0) return; mouseToAim(e);
  const p = players[0]; if (p.phone) return;
  fire(p, mouseYaw, mousePitch);
});
addEventListener('keydown', e => {
  if (e.repeat) return;
  const p = players[0];
  if (e.code === 'KeyR') startReload(p);
  if (e.code === 'KeyM') setMode(mode === 'paper' ? 'steel' : 'paper');
  if (/^Digit[1-4]$/.test(e.code)) setDist(+e.code.slice(5) - 1);
  if (e.code === 'KeyB') toggleBring();
  if (e.code === 'KeyN') newTarget();
  if (e.code === 'Space' || e.code === 'Enter') startSteel();
  if (e.code === 'KeyT') showTcam = !showTcam;
  if (e.code === 'KeyA') ambientOn = !ambientOn;
  if (e.code === 'KeyF') toggleFullscreen();
  if (e.code === 'KeyQ') { qrForced = !qrForced; refreshLobby(); }
});
function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen?.();
  else document.documentElement.requestFullscreen?.().catch(() => {});
}
$('fsBtn').onclick = toggleFullscreen;
document.addEventListener('fullscreenchange', () => { $('fsBtn').style.display = document.fullscreenElement ? 'none' : ''; });

/* ---------------------------------------------------------- HUD */
function renderHud() {
  $('modeName').textContent = mode === 'paper' ? `PRECISION · ${bringing ? 'INSPECT' : DISTS[distIdx] + ' M'}` : 'STEEL CHALLENGE';
  $('scores').innerHTML = players.map(p => {
    const v = mode === 'paper' ? p.paper.total : p.steel.score;
    const s = mode === 'paper' ? `${p.paper.n} shot${p.paper.n === 1 ? '' : 's'}${p.paper.xs ? ' · ' + p.paper.xs + 'X' : ''}` : `${p.steel.hits} hits${p.steel.combo > 1 ? ' · combo ' + p.steel.combo : ''}`;
    return `<div class="sc"><div class="n" style="color:${p.col.css}">${p.col.name}${p.phone ? '' : ' · MOUSE'}</div><div class="v">${v}</div><div class="s">${s}</div></div>`;
  }).join('');
  $('ammo').innerHTML = players.map(p => {
    const rounds = Array.from({ length: MAG }, (_, i) => `<i class="${i < p.ammo ? '' : 'off'}"></i>`).join('');
    const st = p.reload > 0 ? 'RELOADING' : p.ammo === 0 ? 'EMPTY · RELOAD' : '';
    return `<div class="am"><div class="n" style="color:${p.col.css}">${p.col.name} · 9MM</div><div class="v">${p.ammo}<small> / ${MAG}</small></div><div class="rounds">${rounds}</div><div class="st">${st}</div></div>`;
  }).join('');
  const tc = mode === 'paper' && showTcam;
  $('tcam').style.display = tc ? 'block' : 'none';
  if (tc) {
    const tot = players.map(p => `<span style="color:${p.col.css}">${p.col.name}</span> <b>${p.paper.total}</b>`).join(' &nbsp; ');
    $('tcamInfo').innerHTML = `${bringing ? 'INSPECT' : DISTS[distIdx] + ' M'} · ${shotList.length} SHOTS · ${tot}`;
    $('shots').innerHTML = shotList.slice(-12).map(s => `<span style="color:${players.length > 1 ? PCOL[s.slot].css : (s.s >= 9 ? '#ffd23f' : '#fff')}">${s.x ? 'X' : s.s}</span>`).join(' ');
  }
  if (mode === 'steel' && (steel.state === 'run')) { $('timer').style.display = 'block'; $('timer').textContent = Math.max(0, steel.timeLeft).toFixed(1); $('timer').style.color = steel.timeLeft < 10 ? '#ff5a5a' : '#fff'; }
}
setInterval(renderHud, 100);

/* ---------------------------------------------------------- zeroing overlay */
// The phone drives zeroing: it tells us which dot to show; the shooter lines the iron sights up on it and pulls the trigger.
function renderCal(p) {
  if (!p.calEl) {
    p.calEl = document.createElement('div'); p.calEl.className = 'calDot';
    p.calEl.innerHTML = `<svg viewBox="-40 -40 80 80"><circle r="34" fill="none" stroke="#fff" stroke-width="3"/><circle r="22" fill="none" stroke="${p.col.css}" stroke-width="3"/>
      <circle r="6" fill="${p.col.css}"/><path d="M0 -40V-27M0 40V27M-40 0H-27M40 0H27" stroke="#fff" stroke-width="2.5"/></svg>`;
    $('calLayer').appendChild(p.calEl);
  }
  const c = p.cal;
  p.calEl.style.display = c ? 'block' : 'none';
  if (!c) return;
  const [x, y, step, total, kind] = c;
  p.calEl.style.left = (x + 1) / 2 * innerWidth + 'px';
  p.calEl.style.top = (1 - y) / 2 * innerHeight + 'px';
}
function calUpdate() {
  const any = players.find(p => p.cal);
  $('calLayer').style.display = any ? 'block' : 'none';
  if (!any) return;
  const [, , step, total, kind] = any.cal;
  $('calTitle').textContent = kind === 'zero' ? 'QUICK ZERO' : `ZEROING SIGHTS · ${step} / ${total}`;
  $('calSub').textContent = step === 2 && kind !== 'zero' ? 'Keep the sights on the dot and ROLL the gun sideways as far as is comfortable, then pull the trigger'
                                                       : 'Line your iron sights up on the dot, hold steady, pull the trigger';
}
setInterval(calUpdate, 100);

/* ---------------------------------------------------------- loop */
const clock = new THREE.Clock();
let shake = 0, flashUntil = 0;
const proj = new THREE.Vector3();
let frameErr = 0;
function frame() {
  try { frameBody(); } catch (e) { if (frameErr++ < 5) console.error(e); }
  requestAnimationFrame(frame);
}
function frameBody() {
  const dt = Math.min(clock.getDelta(), 0.05), t = now();
  const L = limits();
  // aim
  for (const p of players) {
    let ty, tp;
    if (p.phone) { const fx = p.fy.f(p.nx, dt), fyy = p.fp.f(p.ny, dt); [ty, tp] = ndcToAim(fx, fyy); }
    else { ty = mouseYaw; tp = mousePitch; }
    p.yaw = ty; p.pitch = tp;
    const dir = aimDir(p.yaw, p.pitch);
    const h = castAim(dir);
    p.aimDist = damp(p.aimDist, h ? h.distance : 30, 12, dt);
    const aimPt = camera.position.clone().addScaledVector(dir, p.aimDist);
    // gun
    const g = p.gun;
    g.recV += (-g.rec * 380 - g.recV * 26) * dt; g.rec += g.recV * dt;
    if (g.slide > 0) g.slide = Math.max(0, g.slide - dt * 16);
    const sway = 0.0025;
    tmpV.copy(p.gunOff); tmpV.x += Math.sin(t * 0.9 + p.slot) * sway; tmpV.y += Math.sin(t * 1.3 + p.slot * 2) * sway;
    g.root.position.copy(camera.localToWorld(tmpV));
    g.root.lookAt(aimPt);
    const rl = p.reload > 0 ? Math.sin(Math.PI * clamp(1 - p.reload / 1.45, 0, 1)) : 0;
    const cant = p.gunOff.x > 0 ? 1 : -1;
    g.recoil.rotation.set(-g.rec * 0.5 - rl * 0.5 + 0.03, cant * 0.06, cant * -0.1 + rl * 0.7 * cant);
    g.recoil.position.set(rl * 0.03, -rl * 0.06, -g.rec * 0.06);
    const locked = p.ammo === 0 && p.reload <= 0;
    g.slideG.position.z = -(locked ? 0.028 : Math.sin(Math.min(g.slide, 1) * Math.PI) * 0.03);
    if (p.reload > 0) { p.reload -= dt; if (p.reload <= 0) { p.reload = 0; p.ammo = MAG; pushHud(p); } }
    // flash
    g.flashT -= dt;
    const fo = g.flashT > 0 ? 1 : 0;
    g.flash.material.opacity = fo; g.flash2.material.opacity = fo * 0.8;
    g.light.intensity = g.flashT > 0 ? 7 : damp(g.light.intensity, 0, 40, dt);
    // reticle
    proj.copy(camera.position).addScaledVector(dir, 5).project(camera);
    p.ret.style.transform = `translate(${(proj.x + 1) / 2 * innerWidth}px, ${(1 - proj.y) / 2 * innerHeight}px)`;
    p.ret.style.left = '0'; p.ret.style.top = '0';
    const tag = p.ret.querySelector('.tag'); tag.textContent = t < (p.tagUntil || 0) ? p.tagText : (players.length > 1 ? p.col.name : '');
    const rlc = p.ret.querySelector('.rl'); rlc.setAttribute('stroke-dasharray', p.reload > 0 ? `${(1 - p.reload / 1.45) * 107} 200` : '0 200');
    p.ret.style.display = ((!p.phone && !mouseSeen && p.slot === 0) || !p.showRet || p.cal) ? 'none' : 'block';
    renderCal(p);
  }
  if (t > flashUntil) $('flash').style.opacity = 0;
  shake = damp(shake, 0, 10, dt);
  camera.rotation.set(-0.055 + (Math.random() - .5) * shake, (Math.random() - .5) * shake, 0);

  // delayed impacts
  for (let i = queue.length - 1; i >= 0; i--) if (t >= queue[i].t) { const q = queue[i]; queue.splice(i, 1); q.fn(); }

  // carriers
  let moving = 0;
  for (const c of carriers) {
    const d = c.target - c.z;
    if (Math.abs(d) > 0.005) { const v = Math.sign(d) * Math.min(Math.abs(d) * 2.2 + 0.3, 3.2); c.z += clamp(v * dt, -Math.abs(d), Math.abs(d)); moving = Math.max(moving, Math.abs(v)); c.swingV += -Math.sign(d) * dt * 0.8; }
    c.root.position.z = c.z;
    c.swingV += (-c.swing * 30 - c.swingV * 1.6) * dt; c.swing += c.swingV * dt;
    c.pivot.rotation.x = c.swing * 0.08;
  }
  if (ac && motorG) { motorG.gain.setTargetAtTime(moving > 0.05 ? 0.06 : 0, ac.currentTime, 0.08); motorO.frequency.setTargetAtTime(70 + moving * 22, ac.currentTime, 0.1); }

  // steel plates (hinged, spring up / fall back)
  for (const pl of plates) {
    if (!pl.root.visible) continue;
    const DOWN = -2.25, goal = pl.want === 'up' ? 0 : DOWN;
    if (pl.want === 'up') { pl.vel += (-(pl.ang - goal) * 160 - pl.vel * 18) * dt; }
    else { pl.vel -= 14 * dt; }
    pl.ang += pl.vel * dt;
    if (pl.ang < DOWN) { pl.ang = DOWN; if (pl.vel < -2) { pl.vel *= -0.25; } else pl.vel = 0; }
    if (pl.ang > 0.05) { pl.ang = 0.05; pl.vel = 0; }
    pl.hinge.rotation.x = pl.ang;
  }
  for (const g of gongs) { g.vel += (-g.ang * 12 - g.vel * 0.5) * dt; g.ang += g.vel * dt; g.pivot.rotation.x = g.ang * 0.35; }

  steelUpdate(dt);
  updateParts(dt); updateShells(dt);

  if (ambientOn && ac && t > nextAmbient) { sShot(R(-0.9, 0.9), true); nextAmbient = t + (Math.random() < 0.35 ? R(0.25, 0.7) : R(3, 10)); }

  // popups
  for (let i = pops.length - 1; i >= 0; i--) {
    const q = pops[i]; q.t += dt;
    proj.copy(q.pos).project(camera);
    q.el.style.left = (proj.x + 1) / 2 * innerWidth + 'px';
    q.el.style.top = ((1 - proj.y) / 2 * innerHeight - 30 - q.t * 50) + 'px';
    q.el.style.opacity = clamp(1.6 - q.t * 1.3, 0, 1);
    if (q.t > 1.3) { q.el.remove(); pops.splice(i, 1); }
  }
  if (t > msgUntil) { $('msg').textContent = ''; $('sub').textContent = ''; }

  // render
  composer.render();
  if (mode === 'paper' && showTcam) {
    const r = $('tcamView').getBoundingClientRect();
    if (r.width > 0) {
      tcam.position.set(carrier.x, 1.475, carrier.z + 0.95); tcam.lookAt(carrier.x, 1.475, carrier.z);
      tcam.aspect = r.width / r.height; tcam.updateProjectionMatrix();
      const y = innerHeight - r.bottom;
      renderer.setScissorTest(true); renderer.setScissor(r.left, y, r.width, r.height); renderer.setViewport(r.left, y, r.width, r.height);
      renderer.autoClear = false; renderer.clear(true, true);
      for (const p of players) p.gun.root.visible = false;
      renderer.render(scene, tcam);
      for (const p of players) p.gun.root.visible = true;
      renderer.autoClear = true; renderer.setScissorTest(false); renderer.setViewport(0, 0, innerWidth, innerHeight);
    }
  }
  perf.n++; perf.t += dt;
  if (perf.t > 2.5) {
    const ms = perf.t / perf.n * 1000;
    if (ms > 24 && PR > 0.75) { PR = Math.max(0.75, PR - 0.25); renderer.setPixelRatio(PR); composer.setPixelRatio(PR); composer.setSize(innerWidth, innerHeight); }
    perf.n = 0; perf.t = 0;
  }
}
const perf = { n: 0, t: 0 };

/* ---------------------------------------------------------- start */
setupQR(); refreshLobby(); startPeer(); startRelay();
sendCarrier(DISTS[distIdx]); carrier.z = carrier.target; carrier.root.position.z = carrier.z;
message('PHONE RANGE', 'scan the QR code to pick up the pistol', 3);
requestAnimationFrame(frame);
window.__range = { ndcToAim, cast: (y, p) => { const h = castAim(aimDir(y, p)); return h && [h.object.userData.hit, +h.distance.toFixed(2)]; }, aimAt: v => { const d = new THREE.Vector3(...v).sub(camera.position).normalize().applyQuaternion(camQi); return [Math.atan2(d.x, -d.z), Math.asin(d.y)]; }, players, fire, setMode, startSteel, onPhone, plates, carrier, steel, get mode() { return mode; } };
