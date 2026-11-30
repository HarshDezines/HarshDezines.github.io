import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { Sky } from 'three/addons/objects/Sky.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/* =====================================================================
   PHONE RACER: 3D circuit racer, steered by a phone over the local network
   ===================================================================== */

const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
const damp = (a, b, rate, dt) => lerp(a, b, 1 - Math.exp(-rate * dt));
let seed = 1337; const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const setBar = p => { $('bar').firstElementChild.style.width = (p * 100) + '%'; };

const TOTAL_LAPS = 3;
const ROAD_HW = 7;          // road half width (m)
const CURB_W = 1.3;
const WALL_D = ROAD_HW + 10; // guard rail distance from centre line
const FLAT_ZONE = 26;

/* ---------------------------------------------------------- renderer */
const canvas = $('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.55;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const FOG_COLOR = new THREE.Color(0xc9d3dc);
scene.fog = new THREE.FogExp2(FOG_COLOR, 0.00042);
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 14000);

/* --------------------------------------------------------------- sky */
const sun = new THREE.Vector3();
const sunElev = 19, sunAz = 215;
sun.setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - sunElev), THREE.MathUtils.degToRad(sunAz));
function makeSky() {
  const sky = new Sky();
  sky.scale.setScalar(12000);
  const u = sky.material.uniforms;
  u.turbidity.value = 5.5; u.rayleigh.value = 1.4; u.mieCoefficient.value = 0.004; u.mieDirectionalG.value = 0.82;
  u.sunPosition.value.copy(sun);
  return sky;
}
scene.add(makeSky());
{
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.add(makeSky());
  // a dark "ground" under the env so reflections aren't lit from below
  const g = new THREE.Mesh(new THREE.SphereGeometry(5000, 32, 16, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5),
    new THREE.MeshBasicMaterial({ color: 0x3d4a35, side: THREE.BackSide }));
  envScene.add(g);
  scene.environment = pmrem.fromScene(envScene, 0.02).texture;
  scene.environmentIntensity = 0.75;
}
const sunLight = new THREE.DirectionalLight(0xfff0dc, 3.2);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(2048, 2048);
Object.assign(sunLight.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 400 });
sunLight.shadow.bias = -0.0003; sunLight.shadow.normalBias = 0.03;
scene.add(sunLight, sunLight.target);
scene.add(new THREE.HemisphereLight(0xc4d8ff, 0x4a5236, 0.35));

/* ------------------------------------------------------ post process */
const rt = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { samples: 4, type: THREE.HalfFloatType });
const composer = new EffectComposer(renderer, rt);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.09, 0.4, 0.95);
composer.addPass(bloom);
composer.addPass(new OutputPass());

/* ------------------------------------------------------------- track */
// control points: x, z, height
const CTRL = [
  [0, 0, 2], [260, -6, 3], [520, 8, 6], [700, 60, 10], [800, 190, 16], [770, 360, 22], [640, 450, 20],
  [500, 430, 14], [420, 360, 9], [320, 330, 6], [230, 410, 8], [170, 560, 12], [20, 630, 17],
  [-170, 600, 22], [-330, 500, 24], [-400, 340, 19], [-330, 210, 12], [-420, 110, 8], [-380, -10, 5], [-230, -40, 3],
];
const curve = new THREE.CatmullRomCurve3(CTRL.map(p => new THREE.Vector3(p[0], p[2], p[1])), true, 'centripetal');
const TRACK_LEN = curve.getLength();
const N = Math.round(TRACK_LEN / 2);
const DS = TRACK_LEN / N;
let P = curve.getSpacedPoints(N); P.pop();
{ // rotate so index 0 is the start/finish line on the main straight
  let best = 0, bd = 1e9;
  P.forEach((p, i) => { const d = (p.x - 140) ** 2 + (p.z + 2) ** 2; if (d < bd) { bd = d; best = i; } });
  P = P.slice(best).concat(P.slice(0, best));
  // smooth heights
  for (let pass = 0; pass < 6; pass++) {
    const y = P.map(p => p.y);
    for (let i = 0; i < N; i++) { let s = 0; for (let k = -8; k <= 8; k++) s += y[(i + k + N) % N]; P[i].y = s / 17; }
  }
}
const T = [], R = [], TH = [], CURV = [];
const UP = new THREE.Vector3(0, 1, 0);
for (let i = 0; i < N; i++) {
  const a = P[(i - 1 + N) % N], b = P[(i + 1) % N];
  const t = b.clone().sub(a).normalize();
  T.push(t);
  const th = new THREE.Vector3(t.x, 0, t.z).normalize();
  TH.push(th);
  R.push(new THREE.Vector3().crossVectors(th, UP).normalize());
}
for (let i = 0; i < N; i++) {
  const a = TH[(i - 3 + N) % N], b = TH[(i + 3) % N];
  const ang = Math.acos(clamp(a.dot(b), -1, 1));
  CURV.push(ang / (6 * DS));
}
const idx = i => ((i % N) + N) % N;
// point on the centre line at distance s (wraps)
function trackAt(s, out = new THREE.Vector3()) {
  const f = ((s / DS) % N + N) % N, i = Math.floor(f), k = f - i;
  return out.copy(P[i]).lerp(P[idx(i + 1)], k);
}
function frameAt(s) {
  const f = ((s / DS) % N + N) % N, i = Math.floor(f), k = f - i;
  return { i, k, t: TH[i].clone().lerp(TH[idx(i + 1)], k).normalize(), r: R[i].clone().lerp(R[idx(i + 1)], k).normalize() };
}
// find nearest sample to a world position, searching around a hint
const _v = new THREE.Vector3();
function locate(x, z, hint = -1) {
  let best = 0, bd = Infinity;
  if (hint < 0) { for (let i = 0; i < N; i++) { const d = (P[i].x - x) ** 2 + (P[i].z - z) ** 2; if (d < bd) { bd = d; best = i; } } }
  else { for (let k = -40; k <= 40; k++) { const i = idx(hint + k); const d = (P[i].x - x) ** 2 + (P[i].z - z) ** 2; if (d < bd) { bd = d; best = i; } } }
  const p = P[best];
  const along = (x - p.x) * TH[best].x + (z - p.z) * TH[best].z;
  const lat = (x - p.x) * R[best].x + (z - p.z) * R[best].z;
  const j = along >= 0 ? idx(best + 1) : idx(best - 1);
  const y = lerp(p.y, P[j].y, clamp(Math.abs(along) / DS, 0, 1));
  return { i: best, along, lat, y };
}

/* ------------------------------------------------- procedural textures */
function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h, c);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function noiseField(w, h, scale, octaves = 4) {
  // tileable value noise
  const out = new Float32Array(w * h);
  let amp = 1, total = 0;
  for (let o = 0; o < octaves; o++) {
    const gw = Math.max(2, Math.round(w / scale * (2 ** o))), gh = Math.max(2, Math.round(h / scale * (2 ** o)));
    const g = new Float32Array(gw * gh).map(() => rand());
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const fx = x / w * gw, fy = y / h * gh, ix = Math.floor(fx), iy = Math.floor(fy);
      const tx = fx - ix, ty = fy - iy, sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
      const a = g[(iy % gh) * gw + ix % gw], b = g[(iy % gh) * gw + (ix + 1) % gw];
      const c = g[((iy + 1) % gh) * gw + ix % gw], d = g[((iy + 1) % gh) * gw + (ix + 1) % gw];
      out[y * w + x] += lerp(lerp(a, b, sx), lerp(c, d, sx), sy) * amp;
    }
    total += amp; amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}
// asphalt: 14m wide x 16m long per tile
const AW = 512, AH = 1024;
const asphaltHeight = new Float32Array(AW * AH);
const asphaltMap = canvasTex(AW, AH, (ctx, w, h) => {
  const big = noiseField(w, h, 160, 4);
  const img = ctx.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    const x = i % w;
    const grain = rand();
    const sp = grain > 0.985 ? 40 * rand() : 0; // light stone speckles
    // darker rubbered racing line, two lanes
    const u = x / w;
    const wear = Math.exp(-(((u - 0.5) / 0.16) ** 2)) * 0.22 + Math.exp(-(((u - 0.24) / 0.06) ** 2)) * 0.08 + Math.exp(-(((u - 0.76) / 0.06) ** 2)) * 0.08;
    let v = 74 + (big[i] - 0.5) * 34 + (grain - 0.5) * 34 + sp;
    v *= 1 - wear;
    asphaltHeight[i] = grain * 0.7 + big[i] * 0.3;
    img.data[i * 4] = v * 0.97; img.data[i * 4 + 1] = v * 0.98; img.data[i * 4 + 2] = v * 1.02; img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  // painted lines with worn edges
  const line = (x0, x1, y0, y1) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      if (rand() < 0.12) continue;
      const a = 0.78 + rand() * 0.2;
      ctx.fillStyle = `rgba(236,236,228,${a})`; ctx.fillRect(x, y, 1, 1);
    }
  };
  const lw = Math.round(w * 0.012);
  line(Math.round(w * 0.028), Math.round(w * 0.028) + lw, 0, h);
  line(Math.round(w * 0.972) - lw, Math.round(w * 0.972), 0, h);
  line(Math.round(w * 0.5 - lw / 2), Math.round(w * 0.5 + lw / 2), 0, Math.round(h * 0.33));
});
const asphaltNormal = canvasTex(AW, AH, (ctx, w, h) => {
  const img = ctx.createImageData(w, h), H = asphaltHeight, s = 2.2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const l = H[y * w + (x - 1 + w) % w], r = H[y * w + (x + 1) % w], u = H[((y - 1 + h) % h) * w + x], d = H[((y + 1) % h) * w + x];
    let nx = (l - r) * s, ny = (u - d) * s, nz = 1; const len = Math.hypot(nx, ny, nz);
    const i = (y * w + x) * 4;
    img.data[i] = (nx / len * 0.5 + 0.5) * 255; img.data[i + 1] = (ny / len * 0.5 + 0.5) * 255; img.data[i + 2] = (nz / len * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}, false);
const curbMap = canvasTex(64, 256, (ctx, w, h) => {
  for (let y = 0; y < h; y++) { ctx.fillStyle = (Math.floor(y / (h / 4)) % 2) ? '#e8e6e0' : '#c4161c'; ctx.fillRect(0, y, w, 1); }
  for (let i = 0; i < 1800; i++) { ctx.fillStyle = `rgba(0,0,0,${rand() * 0.12})`; ctx.fillRect(rand() * w, rand() * h, 2, 2); }
  const g = ctx.createLinearGradient(0, 0, w, 0); g.addColorStop(0, 'rgba(0,0,0,.25)'); g.addColorStop(0.3, 'rgba(0,0,0,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
});
const checkerMap = canvasTex(256, 64, (ctx, w, h) => {
  const s = 16; for (let y = 0; y < h / s; y++) for (let x = 0; x < w / s; x++) { ctx.fillStyle = (x + y) % 2 ? '#111' : '#eee'; ctx.fillRect(x * s, y * s, s, s); }
});

/* ------------------------------------------------------ track meshes */
function stripGeometry(d0, d1, yOff, vScale, closeLoop = true) {
  const pos = [], uv = [], ind = [];
  const n = closeLoop ? N + 1 : N;
  for (let j = 0; j < n; j++) {
    const i = j % N, p = P[i], r = R[i];
    const y0 = typeof yOff === 'function' ? yOff(0) : yOff, y1 = typeof yOff === 'function' ? yOff(1) : yOff;
    pos.push(p.x + r.x * d0, p.y + y0, p.z + r.z * d0, p.x + r.x * d1, p.y + y1, p.z + r.z * d1);
    const v = j * DS / vScale;
    uv.push(0, v, 1, v);
    if (j < n - 1) { const a = j * 2; ind.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(ind); g.computeVertexNormals();
  return g;
}
const roadMat = new THREE.MeshStandardMaterial({ map: asphaltMap, normalMap: asphaltNormal, normalScale: new THREE.Vector2(0.3, 0.3), roughness: 0.88, metalness: 0.0 });
const road = new THREE.Mesh(stripGeometry(-ROAD_HW, ROAD_HW, 0, 16), roadMat);
road.receiveShadow = true; scene.add(road);
const curbMat = new THREE.MeshStandardMaterial({ map: curbMap, roughness: 0.6 });
for (const side of [-1, 1]) {
  const d0 = side * ROAD_HW, d1 = side * (ROAD_HW + CURB_W);
  const m = new THREE.Mesh(stripGeometry(side < 0 ? d1 : d0, side < 0 ? d0 : d1, t => side < 0 ? (t ? 0.02 : 0.07) : (t ? 0.07 : 0.02), 4), curbMat);
  m.receiveShadow = true; scene.add(m);
}
{ // start / finish line
  const g = new THREE.BufferGeometry(), p = P[0], r = R[0], t = TH[0];
  const c = (d, a) => [p.x + r.x * d + t.x * a, p.y + 0.012, p.z + r.z * d + t.z * a];
  g.setAttribute('position', new THREE.Float32BufferAttribute([...c(-ROAD_HW, -1.2), ...c(ROAD_HW, -1.2), ...c(-ROAD_HW, 1.2), ...c(ROAD_HW, 1.2)], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1], 2));
  g.setIndex([0, 1, 2, 1, 3, 2]); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: checkerMap, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2 }));
  m.receiveShadow = true; scene.add(m);
}
// guard rails + posts
const railMat = new THREE.MeshStandardMaterial({ color: 0xb9c0c7, metalness: 0.85, roughness: 0.32, side: THREE.DoubleSide });
for (const side of [-1, 1]) {
  for (const [y0, y1] of [[0.48, 0.66], [0.72, 0.9]]) {
    const g = stripGeometry(side * WALL_D, side * WALL_D, t => t ? y1 : y0, 4);
    const m = new THREE.Mesh(g, railMat); m.castShadow = true; m.receiveShadow = true; scene.add(m);
  }
}
{
  const step = 4, cnt = Math.floor(N * DS / step) * 2;
  const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, 1.0, 0.12), new THREE.MeshStandardMaterial({ color: 0x7d858c, metalness: 0.6, roughness: 0.5 }), cnt);
  const m4 = new THREE.Matrix4(); let k = 0;
  for (let s = 0; k < cnt; s += step) for (const side of [-1, 1]) {
    if (k >= cnt) break;
    const p = trackAt(s), f = frameAt(s);
    m4.makeTranslation(p.x + f.r.x * side * (WALL_D + 0.1), p.y + 0.45, p.z + f.r.z * side * (WALL_D + 0.1));
    posts.setMatrixAt(k++, m4);
  }
  posts.castShadow = true; scene.add(posts);
}

/* ----------------------------------------------------------- terrain */
const CX = 200, CZ = 280, TSIZE = 3200, TSEG = 320;
function hillNoise(x, z) {
  return 22 * Math.sin(x * 0.0041 + 1.3) * Math.cos(z * 0.0037 - 0.4)
       + 9 * Math.sin(x * 0.0113 + z * 0.006) * Math.sin(z * 0.0097 + 2.1)
       + 3.5 * Math.sin(x * 0.031 - 1.7) * Math.cos(z * 0.027 + 0.6) + 6;
}
const coarse = []; for (let i = 0; i < N; i += 3) coarse.push(i);
function nearestTrack(x, z) {
  let best = 0, bd = Infinity;
  for (const i of coarse) { const d = (P[i].x - x) ** 2 + (P[i].z - z) ** 2; if (d < bd) { bd = d; best = i; } }
  for (let k = -3; k <= 3; k++) { const i = idx(best + k); const d = (P[i].x - x) ** 2 + (P[i].z - z) ** 2; if (d < bd) { bd = d; best = i; } }
  return { i: best, d: Math.sqrt(bd) };
}
function terrainHeight(x, z, nt = nearestTrack(x, z)) {
  const flat = P[nt.i].y - 0.1;
  return lerp(flat, Math.max(hillNoise(x, z), flat - 25), smooth(FLAT_ZONE, 110, nt.d));
}
{
  const g = new THREE.PlaneGeometry(TSIZE, TSIZE, TSEG, TSEG); g.rotateX(-Math.PI / 2); g.translate(CX, 0, CZ);
  const pa = g.attributes.position;
  const col = new Float32Array(pa.count * 3);
  for (let i = 0; i < pa.count; i++) {
    const x = pa.getX(i), z = pa.getZ(i), nt = nearestTrack(x, z);
    pa.setY(i, terrainHeight(x, z, nt));
    // tint: worn dry grass near the track, lusher further away
    const near = smooth(60, 10, nt.d), n = 0.5 + 0.5 * Math.sin(x * 0.02) * Math.cos(z * 0.017);
    col[i * 3] = lerp(0.86 + n * 0.1, 1.02, near); col[i * 3 + 1] = lerp(0.95 + n * 0.08, 0.96, near); col[i * 3 + 2] = lerp(0.8, 0.82, near);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  const grassTex = new THREE.TextureLoader().load('./assets/grasslight-big.jpg');
  grassTex.wrapS = grassTex.wrapT = THREE.RepeatWrapping; grassTex.repeat.set(TSIZE / 22, TSIZE / 22);
  grassTex.colorSpace = THREE.SRGBColorSpace; grassTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const ground = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: grassTex, vertexColors: true, roughness: 0.95, color: 0xb8c4a0 }));
  ground.receiveShadow = true; scene.add(ground);
}
{ // distant mountains ring
  const seg = 256, rings = [1700, 2300, 3000, 3600], pos = [], ind = [];
  const mh = a => 140 + 120 * Math.sin(a * 3 + 1) + 80 * Math.sin(a * 7.3 + 2) + 40 * Math.sin(a * 17.1) + 25 * Math.sin(a * 31.7 + 0.3);
  for (let s = 0; s <= seg; s++) {
    const a = s / seg * Math.PI * 2, h = mh(a);
    const hs = [-30, h * 0.55, h, h * 0.35];
    rings.forEach((r, k) => pos.push(CX + Math.cos(a) * r, hs[k], CZ + Math.sin(a) * r));
  }
  for (let s = 0; s < seg; s++) for (let k = 0; k < rings.length - 1; k++) {
    const a = s * rings.length + k, b = a + rings.length;
    ind.push(a, a + 1, b, a + 1, b + 1, b);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(ind); g.computeVertexNormals();
  scene.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x4d5f45, roughness: 1, side: THREE.DoubleSide })));
}

/* ------------------------------------------------------------- trees */
// painted tree cards (crossed planes) read far more natural than low-poly cones
function treeTexture(kind) {
  return canvasTex(256, 512, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = '#3b2a1c'; ctx.lineWidth = kind === 'pine' ? 7 : 10;
    ctx.beginPath(); ctx.moveTo(w / 2, h); ctx.lineTo(w / 2, kind === 'pine' ? h * 0.08 : h * 0.45); ctx.stroke();
    if (kind === 'pine') {
      for (let y = h * 0.05; y < h * 0.9; y += 2.2) {
        const t = (y - h * 0.05) / (h * 0.85);
        const half = (8 + t * (w * 0.46)) * (0.85 + rand() * 0.3);
        for (let k = 0; k < 3; k++) {
          const side = rand() < 0.5 ? -1 : 1, len = half * (0.4 + rand() * 0.6);
          const l = 14 + rand() * 16 - t * 6;
          ctx.strokeStyle = `hsl(${118 + rand() * 25},${32 + rand() * 18}%,${l}%)`;
          ctx.lineWidth = 2 + rand() * 2.5;
          ctx.beginPath(); ctx.moveTo(w / 2, y); ctx.lineTo(w / 2 + side * len, y + len * (0.25 + rand() * 0.3)); ctx.stroke();
        }
      }
    } else {
      ctx.lineWidth = 4;
      for (let k = 0; k < 7; k++) { ctx.beginPath(); ctx.moveTo(w / 2, h * 0.62); ctx.lineTo(w / 2 + (rand() - 0.5) * w * 0.7, h * (0.2 + rand() * 0.3)); ctx.stroke(); }
      for (let k = 0; k < 2600; k++) {
        const ang = rand() * Math.PI * 2, r = Math.sqrt(rand());
        const x = w / 2 + Math.cos(ang) * r * w * 0.46, y = h * 0.36 + Math.sin(ang) * r * h * 0.3;
        const lit = 16 + rand() * 18 + (h * 0.36 - y) / h * 30;
        ctx.fillStyle = `hsl(${85 + rand() * 30},${35 + rand() * 20}%,${lit}%)`;
        ctx.beginPath(); ctx.arc(x, y, 3 + rand() * 6, 0, 7); ctx.fill();
      }
    }
  });
}
{
  const card = (hgt, wid) => {
    const parts = [];
    for (let k = 0; k < 3; k++) parts.push(new THREE.PlaneGeometry(wid, hgt).translate(0, hgt / 2, 0).rotateY(k * Math.PI / 3));
    return mergeGeometries(parts);
  };
  const types = [
    { geo: card(14, 7), tex: treeTexture('pine'), share: 0.6 },
    { geo: card(11, 9), tex: treeTexture('round'), share: 0.4 },
  ];
  const COUNT = 2600;
  const meshes = types.map(t => {
    const m = new THREE.InstancedMesh(t.geo, new THREE.MeshStandardMaterial({ map: t.tex, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.9 }), COUNT);
    m.count = 0; m.castShadow = true; m.receiveShadow = true; scene.add(m); return m;
  });
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), ps = new THREE.Vector3(), c = new THREE.Color();
  let tries = 0, total = 0;
  while (total < COUNT * 1.6 && tries++ < 60000) {
    const x = CX + (rand() - 0.5) * (TSIZE - 150), z = CZ + (rand() - 0.5) * (TSIZE - 150);
    const density = 0.5 + 0.5 * Math.sin(x * 0.009 + 3) * Math.cos(z * 0.011) + 0.25 * Math.sin(x * 0.03 + z * 0.02);
    if (rand() > density) continue;
    const near = nearestTrack(x, z);
    if (near.d < WALL_D + 12) continue;
    const ti = rand() < types[0].share ? 0 : 1, m = meshes[ti];
    if (m.count >= COUNT) continue;
    const s = 0.7 + rand() * 0.8;
    q.setFromAxisAngle(UP, rand() * Math.PI * 2); sc.set(s * (0.8 + rand() * 0.4), s, s * (0.8 + rand() * 0.4));
    ps.set(x, terrainHeight(x, z, near) - 0.2, z);
    m.setMatrixAt(m.count, m4.compose(ps, q, sc));
    m.setColorAt(m.count, c.setRGB(0.8 + rand() * 0.35, 0.85 + rand() * 0.3, 0.75 + rand() * 0.3));
    m.count++; total++;
  }
}

/* --------------------------------------- start gantry & grandstands */
const startLights = [];
{
  const p = P[0], r = R[0], t = TH[0];
  const mat = new THREE.MeshStandardMaterial({ color: 0x2a2f36, metalness: 0.6, roughness: 0.4 });
  const yaw = Math.atan2(t.x, t.z);
  const g = new THREE.Group(); g.position.copy(p); g.rotation.y = yaw; scene.add(g);
  for (const side of [-1, 1]) { const post = new THREE.Mesh(new THREE.BoxGeometry(0.6, 8, 0.6), mat); post.position.set(-side * (ROAD_HW + 2.5), 4, 0); post.castShadow = true; g.add(post); }
  const beam = new THREE.Mesh(new THREE.BoxGeometry((ROAD_HW + 2.5) * 2 + 0.6, 1.4, 0.8), mat); beam.position.y = 7.6; beam.castShadow = true; g.add(beam);
  for (let i = 0; i < 5; i++) {
    const l = new THREE.Mesh(new THREE.CircleGeometry(0.32, 20), new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0xff0000, emissiveIntensity: 0 }));
    l.position.set((i - 2) * 0.95, 7.6, -0.41); l.rotation.y = Math.PI; g.add(l); startLights.push(l);
  }
  // banner
  const ban = canvasTex(1024, 128, (ctx, w, h) => { ctx.fillStyle = '#0d1116'; ctx.fillRect(0, 0, w, h); ctx.fillStyle = '#fff'; ctx.font = 'italic 900 78px -apple-system,Arial'; ctx.textAlign = 'center'; ctx.fillText('PHONE RACER GRAND PRIX', w / 2, 92); });
  const bm = new THREE.Mesh(new THREE.PlaneGeometry(14, 1.2), new THREE.MeshStandardMaterial({ map: ban, roughness: 0.6 })); bm.position.set(0, 6.5, -0.42); bm.rotation.y = Math.PI; g.add(bm);
  // grandstands along the main straight (outside, left of the cars)
  const seatCols = [0x1b4fd0, 0xd0301b, 0xe8e8e8, 0x1d1d1d];
  for (const s0 of [40, 95, 150]) {
    const pp = trackAt(s0), f = frameAt(s0);
    // local +z runs along the track, local +x points away from it (stands sit on the left side)
    const gs = new THREE.Group(); gs.position.copy(pp).addScaledVector(f.r, -(WALL_D + 6)); gs.rotation.y = Math.atan2(f.t.x, f.t.z); scene.add(gs);
    for (let k = 0; k < 10; k++) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.9 + k * 0.85, 48), new THREE.MeshStandardMaterial({ color: seatCols[k % 4], roughness: 0.7 }));
      step.position.set(1 + k * 1.3, (0.9 + k * 0.85) / 2, 0); step.castShadow = step.receiveShadow = true; gs.add(step);
    }
    const roof = new THREE.Mesh(new THREE.BoxGeometry(17, 0.3, 50), new THREE.MeshStandardMaterial({ color: 0xdfe4e8, metalness: 0.5, roughness: 0.4 }));
    roof.position.set(7.5, 12.5, 0); roof.rotation.z = 0.1; roof.castShadow = true; gs.add(roof);
    for (const zz of [-22, 0, 22]) { const col = new THREE.Mesh(new THREE.BoxGeometry(0.4, 13, 0.4), roof.material); col.position.set(14.5, 6.5, zz); col.castShadow = true; gs.add(col); }
  }
}

/* --------------------------------------------------------------- cars */
const loader = new GLTFLoader();
const draco = new DRACOLoader(); draco.setDecoderPath('./vendor/three/jsm/libs/draco/gltf/'); loader.setDRACOLoader(draco);
const aoTex = new THREE.TextureLoader().load('./assets/ferrari_ao.png');

const PAINTS = [
  { name: 'YOU', color: 0xb5070f },
  { name: 'Rossi', color: 0xf0b800 },
  { name: 'Okafor', color: 0x0d3fbf },
  { name: 'Lindqvist', color: 0x111214 },
];
const cars = [];

function buildCar(model, paint) {
  const root = new THREE.Group();
  const m = model.clone(true);
  const body = new THREE.MeshPhysicalMaterial({ color: paint, metalness: 0.9, roughness: 0.42, clearcoat: 1, clearcoatRoughness: 0.03 });
  const details = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.35 });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x0b0e12, metalness: 0.2, roughness: 0.02, transparent: true, opacity: 0.72, clearcoat: 1 });
  m.getObjectByName('body').material = body;
  ['rim_fl', 'rim_fr', 'rim_rr', 'rim_rl', 'trim'].forEach(n => { const o = m.getObjectByName(n); if (o) o.material = details; });
  const glassMesh = m.getObjectByName('glass'); glassMesh.material = glass;
  // darker, more believable cabin (the default materials read as flat grey from the driver's seat)
  const cabin = { leather: [0x1c1612, 0.55, 0], interior_dark: [0x0e0f11, 0.7, 0], carbon_fibre_trim: [0x1b1d20, 0.35, 0.4], carpet: [0x0c0c0c, 1, 0], interior_light: [0x1e1f22, 0.65, 0], plastic_gray: [0x2a2c30, 0.6, 0] };
  m.traverse(o => {
    if (!o.isMesh) return;
    o.castShadow = true; o.receiveShadow = true;
    const c = cabin[o.name]; if (c) o.material = new THREE.MeshStandardMaterial({ color: c[0], roughness: c[1], metalness: c[2] });
  });
  const wheels = ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'].map(n => { const w = m.getObjectByName(n); w.rotation.order = 'YXZ'; return w; });
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(0.655 * 4, 1.3 * 4),
    new THREE.MeshBasicMaterial({ map: aoTex, blending: THREE.MultiplyBlending, toneMapped: false, transparent: true, premultipliedAlpha: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.02; shadow.renderOrder = 2;
  m.add(shadow);
  m.rotation.y = Math.PI; // model's nose points -z; our cars drive toward +z
  root.add(m);
  scene.add(root);
  // steering wheel turns around its column (the meshes sit 20 deg tilted inside this node)
  const sw = m.getObjectByName('steering_wheel');
  const swAxis = new THREE.Vector3(0, 1, 0).applyQuaternion(new THREE.Quaternion(0.174, 0, 0, 0.985)).normalize();
  return { root, model: m, wheels, body, glass: glassMesh, sw, swBase: sw ? sw.quaternion.clone() : null, swAxis };
}

/* -------------------------------------------------------- driver's hands */
// Gloved hands gripping the rim at 9 and 3 o'clock. They live inside the steering wheel node, so they
// turn with it; forearms stretch from each wrist to an elbow fixed in the car, like a seated driver.
const RIM_R = 0.166, RIM_Y = 0.008, DRIVER_Y = -1; // driver sits on the wheel's -Y side
function buildHands(car) {
  if (!car.sw) return null;
  const glove = new THREE.MeshStandardMaterial({ color: 0x1b1c1f, roughness: 0.62, metalness: 0.05 });
  const accent = new THREE.MeshStandardMaterial({ color: 0xb30d14, roughness: 0.5 });
  const sleeve = new THREE.MeshStandardMaterial({ color: 0x8e0b10, roughness: 0.8 });
  const frame = new THREE.Group(); // same frame as the wheel meshes (tilted 20 deg inside the node)
  frame.position.set(0, 0.015, 0.007); frame.quaternion.set(0.174, 0, 0, 0.985);
  car.sw.add(frame);
  const hands = [];
  for (const side of [-1, 1]) { // -1: driver's left hand at 9 o'clock (+X is the car's left)
    const h = new THREE.Group();
    h.position.set(-side * RIM_R, RIM_Y, 0);
    frame.add(h);
    const sx = -side; // outward direction along X
    // fingers: four curled segments wrapping round the rim tube from the driver side over the front
    for (let k = 0; k < 4; k++) {
      const len = [0.92, 1, 0.97, 0.85][k];
      const f = new THREE.Mesh(new THREE.TorusGeometry(0.027, 0.0105, 8, 14, Math.PI * 1.35 * len), glove);
      f.position.set(0, 0, (k - 1.5) * 0.021 + 0.004);
      // start on the outer side, wrap toward the dashboard and back in toward the centre
      f.rotation.z = sx > 0 ? -Math.PI * 0.55 : Math.PI * 1.55 - Math.PI * 1.35 * len;
      if (sx < 0) f.rotation.z = Math.PI - (Math.PI * 1.35 * len) + Math.PI * 0.55;
      h.add(f);
    }
    // back of the hand: a flattened ellipsoid lying on the outer/driver side of the rim
    const back = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), glove);
    back.scale.set(0.019, 0.052, 0.046);
    back.position.set(sx * 0.014, DRIVER_Y * 0.03, -0.006); back.rotation.z = sx * -0.75;
    h.add(back);
    // knuckle ridge where the fingers fold over the rim
    const kn = new THREE.Mesh(new THREE.CapsuleGeometry(0.012, 0.062, 4, 10), glove);
    kn.position.set(sx * 0.024, -DRIVER_Y * 0.012, 0); kn.rotation.x = Math.PI / 2;
    h.add(kn);
    // thumb hooked round the inner edge of the rim, resting toward the spoke
    const th1 = new THREE.Mesh(new THREE.CapsuleGeometry(0.0105, 0.026, 4, 8), glove);
    th1.position.set(-sx * 0.006, DRIVER_Y * 0.03, 0.026); th1.rotation.set(0, 0, sx * 1.25);
    h.add(th1);
    const th2 = new THREE.Mesh(new THREE.CapsuleGeometry(0.0095, 0.022, 4, 8), glove);
    th2.position.set(-sx * 0.026, DRIVER_Y * 0.018, 0.028); th2.rotation.set(0, 0, sx * 1.9);
    h.add(th2);
    // red stripe across the back of the glove
    const st = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.05, 0.012), accent);
    st.position.set(sx * 0.03, DRIVER_Y * 0.046, -0.012); st.rotation.z = sx * -0.75; h.add(st);
    // wrist cuff
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.028, 0.05, 14), glove);
    cuff.position.set(sx * 0.045, DRIVER_Y * 0.075, -0.024); cuff.rotation.set(0, 0, sx * 0.75);
    h.add(cuff);
    const wrist = new THREE.Object3D(); wrist.position.set(sx * 0.06, DRIVER_Y * 0.095, -0.03); h.add(wrist);
    const fore = new THREE.Mesh(new THREE.CapsuleGeometry(0.027, 1, 6, 12), sleeve);
    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 1, 6, 12), sleeve);
    car.root.add(fore, upper);
    hands.push({ side, wrist, fore, upper,
      elbow: new THREE.Vector3(0.36 + side * 0.27, 0.66, -0.36),
      shoulder: new THREE.Vector3(0.36 + side * 0.21, 1.02, -0.62) });
  }
  [frame, ...hands.flatMap(h => [h.fore, h.upper])].forEach(o => o.traverse(c => { if (c.isMesh) { c.castShadow = true; c.receiveShadow = true; } }));
  return hands;
}
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
function placeLimb(mesh, a, b, radius) {
  const len = a.distanceTo(b);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(_up, _b.copy(b).sub(a).normalize());
  mesh.scale.set(1, Math.max(0.01, len - radius * 2), 1);
}
function updateHands(car, steer) {
  if (!car.hands) return;
  car.root.updateMatrixWorld(true);
  for (const h of car.hands) {
    if (!h.rest) { // wrist position with the wheel straight, measured once
      const q = car.sw.quaternion.clone(); car.sw.quaternion.copy(car.swBase); car.root.updateMatrixWorld(true);
      h.rest = car.root.worldToLocal(h.wrist.getWorldPosition(new THREE.Vector3()));
      car.sw.quaternion.copy(q); car.root.updateMatrixWorld(true);
    }
    car.root.worldToLocal(h.wrist.getWorldPosition(_a));
    // the elbow follows the wrist part of the way, so arms swing with the turn instead of crossing the wheel
    const e = h.elbow.clone().addScaledVector(_b.copy(_a).sub(h.rest), 0.6);
    placeLimb(h.fore, _a, e.clone(), 0.027);
    placeLimb(h.upper, e, h.shoulder, 0.045);
  }
}

/* ------------------------------------------------------------ physics */
const GEAR_TOP = [0, 72, 112, 152, 192, 232, 272, 322].map(k => k / 3.6);
const GEAR_PULL = [0, 1.0, 0.86, 0.72, 0.6, 0.5, 0.41, 0.33];
const WHEELBASE = 2.65, WHEEL_R = 0.34;
const player = {
  x: 0, z: 0, y: 0, yaw: 0, vx: 0, vz: 0, steer: 0, gear: 1, rpm: 1000, shift: 0,
  hint: 0, lap: 0, halfway: false, lapStart: 0, lastLap: null, best: null, prog: 0, finished: null,
  pitch: 0, roll: 0, slip: 0, onRoad: true, wheelSpin: 0, skidAcc: 0,
};
let bestEver = null; try { bestEver = parseFloat(localStorage.getItem('pr_best')) || null; } catch (e) {}

// AI racing speed profile from curvature
const VPROF = new Float32Array(N);
{
  const LAT = 13.5;
  for (let i = 0; i < N; i++) VPROF[i] = Math.min(84, Math.sqrt(LAT / Math.max(CURV[i], 1e-4)));
  for (let pass = 0; pass < 3; pass++) for (let i = 2 * N; i >= 0; i--) { // braking: look ahead
    const a = idx(i), b = idx(i + 1); VPROF[a] = Math.min(VPROF[a], Math.sqrt(VPROF[b] ** 2 + 2 * 10 * DS));
  }
}
const ais = [];

const input = { steer: 0, gas: 0, brake: 0 };
const keys = {};
let phoneActive = false, phoneId = null, lastPhoneMsg = 0;

/* --------------------------------------------------------- skid marks */
const SKID_MAX = 3000;
const skids = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.26, 0.75).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ color: 0x050505, transparent: true, opacity: 0.38, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }), SKID_MAX);
skids.count = 0; let skidHead = 0; scene.add(skids);
function addSkid(x, y, z, yaw) {
  const m4 = new THREE.Matrix4().compose(new THREE.Vector3(x, y + 0.025, z), new THREE.Quaternion().setFromAxisAngle(UP, yaw), new THREE.Vector3(1, 1, 1));
  skids.setMatrixAt(skidHead, m4); skidHead = (skidHead + 1) % SKID_MAX; skids.count = Math.min(SKID_MAX, skids.count + 1);
  skids.instanceMatrix.needsUpdate = true;
}

/* -------------------------------------------------------------- audio */
let ac = null, eng = null;
function initAudio() {
  if (ac) { ac.resume(); return; }
  ac = new (window.AudioContext || window.webkitAudioContext)();
  const master = ac.createGain(); master.gain.value = 0.55;
  const comp = ac.createDynamicsCompressor(); master.connect(comp); comp.connect(ac.destination);
  const mix = ac.createGain();
  const o1 = ac.createOscillator(); o1.type = 'sawtooth';
  const o2 = ac.createOscillator(); o2.type = 'sawtooth'; o2.detune.value = 9;
  const o3 = ac.createOscillator(); o3.type = 'square';
  const g1 = ac.createGain(), g2 = ac.createGain(), g3 = ac.createGain(); g1.gain.value = 0.5; g2.gain.value = 0.22; g3.gain.value = 0.25;
  o1.connect(g1).connect(mix); o2.connect(g2).connect(mix); o3.connect(g3).connect(mix);
  const shaper = ac.createWaveShaper(); const curveArr = new Float32Array(1024);
  for (let i = 0; i < 1024; i++) { const x = i / 512 - 1; curveArr[i] = Math.tanh(x * 2.6); } shaper.curve = curveArr;
  const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 3;
  const eg = ac.createGain(); eg.gain.value = 0;
  mix.connect(shaper).connect(lp).connect(eg).connect(master);
  const nbuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate); const nd = nbuf.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  const noise = () => { const s = ac.createBufferSource(); s.buffer = nbuf; s.loop = true; s.start(); return s; };
  const wlp = ac.createBiquadFilter(); wlp.type = 'lowpass'; wlp.frequency.value = 700; const wg = ac.createGain(); wg.gain.value = 0;
  noise().connect(wlp).connect(wg).connect(master);
  const sbp = ac.createBiquadFilter(); sbp.type = 'bandpass'; sbp.frequency.value = 1500; sbp.Q.value = 7; const sg = ac.createGain(); sg.gain.value = 0;
  noise().connect(sbp).connect(sg).connect(master);
  const glp = ac.createBiquadFilter(); glp.type = 'lowpass'; glp.frequency.value = 350; const gg = ac.createGain(); gg.gain.value = 0;
  noise().connect(glp).connect(gg).connect(master); // gravel / grass rumble
  [o1, o2, o3].forEach(o => o.start());
  eng = { o1, o2, o3, lp, eg, wg, sg, sbp, gg, master, nbuf };
  $('sound').style.display = 'none';
}
function crashSound(power) {
  if (!ac) return;
  const s = ac.createBufferSource(); s.buffer = eng.nbuf;
  const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 500 + power * 900;
  const g = ac.createGain(); const t = ac.currentTime;
  g.gain.setValueAtTime(Math.min(1, 0.25 + power), t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
  s.connect(f).connect(g).connect(eng.master); s.start(t, Math.random()); s.stop(t + 0.5);
}
function updateAudio(throttle) {
  if (!eng) return;
  const t = ac.currentTime, rpm = player.rpm, f = rpm / 60 * 2;
  eng.o1.frequency.setTargetAtTime(f, t, 0.02); eng.o2.frequency.setTargetAtTime(f * 2, t, 0.02); eng.o3.frequency.setTargetAtTime(f * 0.5, t, 0.02);
  eng.lp.frequency.setTargetAtTime(260 + rpm * 0.22 + throttle * 1600, t, 0.04);
  eng.eg.gain.setTargetAtTime(0.1 + throttle * 0.2 + rpm / 8000 * 0.08, t, 0.05);
  const v = Math.hypot(player.vx, player.vz);
  eng.wg.gain.setTargetAtTime(Math.min(0.35, (v / 85) ** 2 * 0.35), t, 0.1);
  eng.sg.gain.setTargetAtTime(player.onRoad ? clamp(player.slip, 0, 1) * 0.16 : 0, t, 0.05);
  eng.sbp.frequency.setTargetAtTime(1300 + v * 6, t, 0.1);
  eng.gg.gain.setTargetAtTime(!player.onRoad ? clamp(v / 30, 0, 1) * 0.5 : 0, t, 0.08);
}
addEventListener('pointerdown', initAudio);
addEventListener('keydown', initAudio, { once: false });

/* -------------------------------------------------------- networking */
// No server needed: phones reach this page over the internet.
//  1) WebRTC direct link (PeerJS free signalling): lowest latency
//  2) MQTT relay over secure WebSocket (public broker): works through any network/NAT
const ROOM = (() => {
  let c = null; try { c = sessionStorage.getItem('pr_room'); } catch (e) {}
  if (!c) { const A = 'abcdefghjkmnpqrstuvwxyz23456789'; c = ''; for (let i = 0; i < 5; i++) c += A[Math.floor(Math.random() * A.length)]; }
  try { sessionStorage.setItem('pr_room', c); } catch (e) {}
  return c;
})();
const PAD_URL = new URL('pad.html?v=' + Date.now().toString(36) + '#' + ROOM, location.href).href; // query defeats GitHub Pages caching
const ICE = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' }] };
const MQTT_URL = 'wss://broker.hivemq.com:8884/mqtt';
const links = {};          // phone id -> { conn, last }
let peer = null, mq = null;

function onPhoneData(id, d, conn) {
  const L = links[id] || (links[id] = { conn: null, last: 0 });
  if (conn) L.conn = conn;
  const isNew = !L.last || performance.now() - L.last > 3000;
  L.last = performance.now();
  if (isNew || phoneId === null) { phoneId = id; setPhone(true); sendPhone({ type: 'hello' }); } // newest phone drives
  if (id !== phoneId) return;
  if (typeof d.s === 'number') { input.steer = clamp(d.s, -1, 1); input.gas = d.g ? 1 : 0; input.brake = d.b ? 1 : 0; lastPhoneMsg = performance.now(); }
  if (d.e === 'cam') camMode = (camMode + 1) % 4;
  if (d.e === 'reset') resetPlayer();
}
function startPeer() {
  const P = window.Peer || (window.peerjs && window.peerjs.Peer);
  if (!P) return;
  peer = new P('phoneracer-' + ROOM, { debug: 0, config: ICE });
  peer.on('connection', conn => {
    conn.on('data', d => { if (d && d.id) onPhoneData(d.id, d, conn); });
    conn.on('close', () => { for (const k in links) if (links[k].conn === conn) links[k].conn = null; });
  });
  peer.on('disconnected', () => { try { peer.reconnect(); } catch (e) {} });
  peer.on('error', e => { if (e.type === 'unavailable-id' || e.type === 'network' || e.type === 'server-error') { try { peer.destroy(); } catch (x) {} setTimeout(startPeer, 3000); } });
}
function startRelay() {
  if (!window.mqtt) return;
  mq = mqtt.connect(MQTT_URL, { clientId: 'pr-game-' + ROOM + '-' + Math.random().toString(36).slice(2, 7), reconnectPeriod: 2000, keepalive: 30 });
  mq.on('connect', () => mq.subscribe(`phoneracer/${ROOM}/up`, { qos: 0 }));
  mq.on('message', (t, buf) => { let d; try { d = JSON.parse(buf.toString()); } catch (e) { return; } if (d && d.id) onPhoneData(d.id, d, null); });
}
function sendPhone(obj) {
  if (phoneId === null) return;
  const L = links[phoneId];
  if (L && L.conn && L.conn.open) { try { L.conn.send(obj); return; } catch (e) {} }
  if (mq && mq.connected) mq.publish(`phoneracer/${ROOM}/down/${phoneId}`, JSON.stringify(obj), { qos: 0 });
}
// drop phones that went quiet; hand the wheel to the most recent remaining one
setInterval(() => {
  if (phoneId === null) return;
  const now = performance.now();
  if (now - (links[phoneId]?.last || 0) > 3000) {
    let best = null, bt = 0;
    for (const k in links) if (now - links[k].last < 3000 && links[k].last > bt) { bt = links[k].last; best = k; }
    phoneId = best; input.steer = input.gas = input.brake = 0;
    setPhone(best !== null);
  }
}, 1000);

let showQR = true;
function setPhone(on) {
  phoneActive = on; showQR = !on;
  $('qr').style.display = showQR ? 'flex' : 'none';
  $('phoneChip').style.display = on ? 'block' : 'none';
}
function setupQR() {
  const qr = qrcode(0, 'M'); qr.addData(PAD_URL); qr.make();
  $('qrcode').innerHTML = qr.createImgTag(6, 0);
  $('qrUrl').innerHTML = `Room code <b style="font-size:18px;letter-spacing:.12em">${ROOM.toUpperCase()}</b>`;
}

/* ------------------------------------------------------------ keyboard */
addEventListener('keydown', e => {
  keys[e.code] = true;
  if (e.code === 'KeyC') camMode = (camMode + 1) % 4;
  if (e.code === 'KeyR') resetPlayer();
  if (e.code === 'KeyF') toggleFullscreen();
  if (e.code === 'KeyQ') { showQR = !showQR; $('qr').style.display = showQR ? 'flex' : 'none'; }
  if (e.code === 'Enter' && state === 'finished') resetRace();
});
addEventListener('keyup', e => keys[e.code] = false);
let kbSteer = 0;
function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen?.();
  else document.documentElement.requestFullscreen?.().catch(() => {});
}
$('fsBtn').addEventListener('click', e => { e.stopPropagation(); toggleFullscreen(); });
document.addEventListener('fullscreenchange', () => { $('fsBtn').style.display = document.fullscreenElement ? 'none' : 'block'; });

/* ------------------------------------------------------- race state */
let state = 'menu', stateT = 0, raceTime = 0, camMode = 0, menuAngle = 0;
const finishOrder = [];
function gridSlot(k) { return { s: -14 - k * 9, lat: k % 2 ? 3.2 : -3.2 }; }
function placeCar(car, s, lat) {
  const p = trackAt(s), f = frameAt(s);
  return { x: p.x + f.r.x * lat, z: p.z + f.r.z * lat, yaw: Math.atan2(f.t.x, f.t.z) };
}
function resetRace() {
  // AI on grid slots 0..2, player last
  ais.forEach((a, k) => { const g = gridSlot(k); a.s = g.s; a.lat = g.lat; a.targetLat = g.lat; a.v = 0; a.finished = null; a.skill = [0.9, 0.92, 0.87][k]; });
  const g = gridSlot(3), pl = placeCar(null, g.s, g.lat);
  Object.assign(player, { x: pl.x, z: pl.z, yaw: pl.yaw, vx: 0, vz: 0, gear: 1, rpm: 1000, lap: 0, halfway: false, lastLap: null, best: null, finished: null, steer: 0, slip: 0 });
  player.hint = locate(player.x, player.z).i;
  finishOrder.length = 0;
  state = 'menu'; stateT = 0; raceTime = 0;
  $('results').style.display = 'none';
  skids.count = 0;
}
function resetPlayer() {
  if (state === 'menu' || state === 'countdown') return;
  const l = locate(player.x, player.z, player.hint);
  const p = P[l.i];
  Object.assign(player, { x: p.x, z: p.z, yaw: Math.atan2(TH[l.i].x, TH[l.i].z), vx: 0, vz: 0, gear: 1 });
}

/* ---------------------------------------------------- player physics */
function stepPlayer(dt, ctl) {
  const p = player;
  const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw), rx = -fz, rz = fx;
  let vf = p.vx * fx + p.vz * fz, vl = p.vx * rx + p.vz * rz;
  const loc = locate(p.x, p.z, p.hint); p.hint = loc.i;
  p.onRoad = Math.abs(loc.lat) < ROAD_HW + CURB_W + 0.3;
  const grip = p.onRoad ? 1 : 0.55;

  // ---- engine & gears
  const kmh = Math.abs(vf) * 3.6;
  if (vf >= -0.5) {
    if (p.gear < 1) p.gear = 1;
    const top = GEAR_TOP[p.gear];
    let rpm = 1000 + (Math.abs(vf) / top) * 7000;
    if (rpm > 7900 && p.gear < 7) { p.gear++; p.shift = 0.16; }
    else if (rpm < 3900 && p.gear > 1) { p.gear--; p.shift = 0.08; }
    rpm = 1000 + (Math.abs(vf) / GEAR_TOP[p.gear]) * 7000;
    const tgt = clamp(Math.max(rpm, 1000 + ctl.gas * (vf < 2 ? 3500 : 0)), 900, 8100);
    p.rpm = damp(p.rpm, tgt, 18, dt);
  } else {
    p.gear = -1; p.rpm = damp(p.rpm, 1000 + Math.abs(vf) * 300, 10, dt);
  }
  p.shift = Math.max(0, p.shift - dt);
  const torque = 0.78 + 0.22 * Math.sin(clamp((p.rpm - 1500) / 6000, 0, 1) * Math.PI * 0.85);
  let accel = 0;
  if (ctl.gas > 0 && vf > -0.5) {
    const limiter = (p.gear === 7 && vf >= GEAR_TOP[7]) ? 0 : 1;
    accel = 10.5 * GEAR_PULL[p.gear] * torque * ctl.gas * limiter * (p.shift > 0 ? 0.15 : 1) * (p.onRoad ? 1 : 0.6);
  }
  if (ctl.brake > 0) {
    if (vf > 0.6) accel -= 13 * ctl.brake * (p.onRoad ? 1 : 0.6);
    else accel -= 5 * ctl.brake; // reverse
  }
  vf += accel * dt;
  if (ctl.brake > 0 && vf < -13) vf = -13;
  // drag + rolling resistance (more on grass)
  const drag = 0.00036 * vf * Math.abs(vf) + Math.sign(vf) * (p.onRoad ? 0.25 : 3.2) + (ctl.gas ? 0 : Math.sign(vf) * 0.6);
  if (Math.abs(vf) < Math.abs(drag * dt) && !ctl.gas) vf = 0; else vf -= drag * dt;

  // ---- steering (speed sensitive), grip limited yaw
  const absV = Math.abs(vf);
  const steerMax = 0.6 / (1 + absV / 14);
  const steerAng = ctl.steer * steerMax;
  let yawRate = vf * Math.tan(steerAng) / WHEELBASE;
  const maxLat = 13.5 * grip;
  const latAcc = Math.abs(vf * yawRate);
  p.slip = damp(p.slip, clamp((latAcc - maxLat * 0.8) / (maxLat * 0.8), 0, 1) + clamp((Math.abs(vl) - 1.5) / 4, 0, 1), 10, dt);
  if (latAcc > maxLat) yawRate *= maxLat / latAcc + (1 - maxLat / latAcc) * 0.25; // mostly understeer, a little rotation
  p.yaw -= yawRate * dt;

  // re-project velocity onto new heading; lateral slide decays by tyre grip
  const nfx = Math.sin(p.yaw), nfz = Math.cos(p.yaw), nrx = -nfz, nrz = nfx;
  const wx = vf * fx + vl * rx, wz = vf * fz + vl * rz;
  vf = wx * nfx + wz * nfz; vl = wx * nrx + wz * nrz;
  vl *= Math.exp(-(p.onRoad ? 7.5 : 2.6) * dt);
  p.vx = vf * nfx + vl * nrx; p.vz = vf * nfz + vl * nrz;
  p.x += p.vx * dt; p.z += p.vz * dt;

  // ---- walls
  const l2 = locate(p.x, p.z, p.hint); p.hint = l2.i;
  const lim = WALL_D - 1.15;
  if (Math.abs(l2.lat) > lim) {
    const sgn = Math.sign(l2.lat), r = R[l2.i];
    const pen = Math.abs(l2.lat) - lim;
    p.x -= r.x * sgn * pen; p.z -= r.z * sgn * pen;
    const vn = (p.vx * r.x + p.vz * r.z) * sgn;
    if (vn > 0) {
      p.vx -= r.x * sgn * vn * 1.35; p.vz -= r.z * sgn * vn * 1.35;
      const spd = Math.hypot(p.vx, p.vz), impact = clamp(vn / 25, 0, 1);
      const keep = 1 - impact * 0.55; p.vx *= keep; p.vz *= keep;
      // steer car along the wall
      const ty = Math.atan2(TH[l2.i].x, TH[l2.i].z) + (vf < 0 ? Math.PI : 0);
      let dy = ((ty - p.yaw + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
      p.yaw += dy * impact * 0.5;
      if (vn > 2) { crashSound(impact); sendPhone({ type: 'buzz', ms: 60 + impact * 300 }); shake = Math.max(shake, impact * 0.6); }
      void spd;
    }
  }

  // ---- height, pitch & roll from the ground under the wheels
  const gh = (x, z) => { const l = locate(x, z, p.hint); return Math.abs(l.lat) < ROAD_HW + CURB_W ? l.y + (Math.abs(l.lat) > ROAD_HW ? 0.05 : 0) : l.y - 0.1; };
  const hF = gh(p.x + nfx * 1.35, p.z + nfz * 1.35), hB = gh(p.x - nfx * 1.35, p.z - nfz * 1.35);
  const hL = gh(p.x - nrx * 0.8, p.z - nrz * 0.8), hR = gh(p.x + nrx * 0.8, p.z + nrz * 0.8);
  const ty = (hF + hB + hL + hR) / 4;
  p.y = damp(p.y, ty, 25, dt);
  // weight transfer: nose dips under braking, squats on throttle, body rolls in corners
  const pitchT = -Math.atan2(hF - hB, 2.7) + clamp(-accel * 0.0028, -0.03, 0.03);
  const rollT = Math.atan2(hL - hR, 1.6) + clamp(vf * yawRate * 0.0021, -0.05, 0.05);
  p.pitch = damp(p.pitch, pitchT, 8, dt); p.roll = damp(p.roll, rollT, 8, dt);
  if (!p.onRoad) { p.pitch += (Math.random() - 0.5) * 0.004 * clamp(absV / 20, 0, 1); }

  // ---- skid marks
  const spd2 = Math.hypot(p.vx, p.vz);
  p.skidAcc += spd2 * dt;
  if (p.onRoad && (p.slip > 0.35 || (ctl.brake && vf > 15 && ctl.brake > 0) && p.slip > 0.1) && p.skidAcc > 0.6) {
    p.skidAcc = 0;
    for (const sx of [-0.8, 0.8]) addSkid(p.x - nfx * 1.3 + nrx * sx, p.y, p.z - nfz * 1.3 + nrz * sx, p.yaw);
  }
  p.wheelSpin += vf * dt / WHEEL_R;
  p.steer = steerAng;
  p.vf = vf; p.accel = accel; p.kmh = kmh;
  return l2;
}

/* -------------------------------------------------------------- AI */
const _p = new THREE.Vector3();
function stepAI(a, dt, racing) {
  const i = Math.floor(((a.s / DS) % N + N) % N);
  // light rubber-banding keeps the race close
  const gap = a.s - player.prog * DS;
  const band = clamp(1 - gap / 2500, 0.9, 1.05);
  let target = racing ? VPROF[idx(i + 6)] * a.skill * band : 0;
  // traffic: slow or change lane if a car is just ahead in the same lane
  const ahead = [player, ...ais].filter(o => o !== a);
  for (const o of ahead) {
    const os = o === player ? player.prog * DS : a.s + ((o.s - a.s) % TRACK_LEN + TRACK_LEN * 1.5) % TRACK_LEN - TRACK_LEN * 0.5;
    const olat = o === player ? player.lat : o.lat;
    const gap = os - a.s;
    if (gap > 0 && gap < 16 && Math.abs(olat - a.lat) < 2.6) {
      const ov = o === player ? Math.max(0, player.vf || 0) : o.v;
      if (a.v > ov) { a.targetLat = olat > 0 ? olat - 4.2 : olat + 4.2; target = Math.min(target, ov + gap * 0.6); }
    }
  }
  a.targetLat = clamp(a.targetLat, -ROAD_HW + 1.6, ROAD_HW - 1.6);
  // drift back toward a lane-ish racing line using curvature (inside of corners)
  const ci = idx(i + 15), turn = TH[i].x * TH[ci].z - TH[i].z * TH[ci].x; // >0 left turn
  const ideal = clamp(-turn * 30, -4, 4) * (racing ? 1 : 0);
  a.targetLat = damp(a.targetLat, ideal, 0.35, dt);
  a.lat = damp(a.lat, a.targetLat, 1.6, dt);
  const acc = target > a.v ? Math.min(8.5, (target - a.v) * 2) : Math.max(-11, (target - a.v) * 3);
  a.v = Math.max(0, a.v + acc * dt);
  a.s += a.v * dt;
  const f = frameAt(a.s); trackAt(a.s, _p);
  a.x = _p.x + f.r.x * a.lat; a.z = _p.z + f.r.z * a.lat; a.y = _p.y;
  const ahead2 = trackAt(a.s + 3);
  a.yaw = Math.atan2(f.t.x, f.t.z) - (a.targetLat - a.lat) * 0.04;
  a.pitch = -Math.atan2(ahead2.y - _p.y, 3);
  a.wheelSpin = (a.wheelSpin || 0) + a.v * dt / WHEEL_R;
  a.brakeOn = acc < -2;
}
function collideCars() {
  const pf = [Math.sin(player.yaw), Math.cos(player.yaw)];
  for (const a of ais) {
    const af = [Math.sin(a.yaw), Math.cos(a.yaw)];
    for (const u of [-1.2, 1.2]) for (const w of [-1.2, 1.2]) {
      const px = player.x + pf[0] * u, pz = player.z + pf[1] * u;
      const ax = a.x + af[0] * w, az = a.z + af[1] * w;
      let dx = px - ax, dz = pz - az; const d = Math.hypot(dx, dz);
      if (d < 2.05 && d > 1e-3) {
        dx /= d; dz /= d; const pen = 2.05 - d;
        player.x += dx * pen * 0.6; player.z += dz * pen * 0.6;
        const f = frameAt(a.s); a.lat -= (dx * f.r.x + dz * f.r.z) * pen * 0.4; a.s -= (dx * f.t.x + dz * f.t.z) * pen * 0.4;
        const avx = af[0] * a.v, avz = af[1] * a.v;
        const rel = (player.vx - avx) * dx + (player.vz - avz) * dz;
        if (rel < 0) {
          player.vx -= dx * rel * 0.8; player.vz -= dz * rel * 0.8;
          a.v = Math.max(0, a.v + rel * 0.4 * Math.sign(af[0] * dx + af[1] * dz));
          if (rel < -1.5) { crashSound(clamp(-rel / 15, 0, 1)); sendPhone({ type: 'buzz', ms: 50 + clamp(-rel * 12, 0, 250) }); shake = Math.max(shake, 0.25); }
        }
      }
    }
  }
}

/* ---------------------------------------------------------- minimap */
const mapc = $('mapc'), mctx = mapc.getContext('2d');
let mapXf = null;
{
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  P.forEach(p => { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); });
  const sc = 400 / Math.max(x1 - x0, z1 - z0);
  mapXf = (x, z) => [30 + (x - x0) * sc + (400 - (x1 - x0) * sc) / 2, 30 + (z - z0) * sc + (400 - (z1 - z0) * sc) / 2];
}
function drawMap() {
  mctx.clearRect(0, 0, 460, 460);
  mctx.lineJoin = 'round';
  for (const [w, c] of [[14, 'rgba(0,0,0,.45)'], [7, 'rgba(255,255,255,.85)']]) {
    mctx.beginPath(); P.forEach((p, i) => { const [x, y] = mapXf(p.x, p.z); i ? mctx.lineTo(x, y) : mctx.moveTo(x, y); }); mctx.closePath();
    mctx.strokeStyle = c; mctx.lineWidth = w; mctx.stroke();
  }
  const [sx, sy] = mapXf(P[0].x, P[0].z); mctx.fillStyle = '#111'; mctx.fillRect(sx - 3, sy - 9, 6, 18);
  const dot = (x, z, col, r) => { const [a, b] = mapXf(x, z); mctx.beginPath(); mctx.arc(a, b, r, 0, 7); mctx.fillStyle = col; mctx.fill(); mctx.lineWidth = 2.5; mctx.strokeStyle = '#000'; mctx.stroke(); };
  ais.forEach(a => dot(a.x, a.z, '#' + a.paint.toString(16).padStart(6, '0'), 8));
  dot(player.x, player.z, '#ff2d2d', 11);
}

/* -------------------------------------------------------------- HUD */
const rpmEl = $('rpm'); for (let i = 0; i < 24; i++) rpmEl.appendChild(document.createElement('i'));
const fmt = t => t == null ? '–' : `${Math.floor(t / 60)}:${(t % 60).toFixed(3).padStart(6, '0')}`;
let hudTimer = 0;
function updateHUD(dt) {
  $('spd').textContent = Math.round(Math.abs(player.vf || 0) * 3.6);
  $('gear').textContent = player.gear < 0 ? 'R' : (Math.abs(player.vf || 0) < 0.3 && !input.gas ? 'N' : player.gear);
  const lit = Math.round((player.rpm - 800) / 7300 * 24);
  [...rpmEl.children].forEach((e, i) => { e.className = i < lit ? (i >= 21 ? 'on max' : i >= 17 ? 'on hi' : 'on') : ''; });
  const order = standings();
  const pos = order.indexOf(player) + 1;
  $('pos').innerHTML = `${pos}<small>/${order.length}</small>`;
  $('lap').innerHTML = `${clamp(player.lap, 0, TOTAL_LAPS)}<small>/${TOTAL_LAPS}</small>`;
  $('tLap').textContent = fmt(state === 'race' && player.lap > 0 ? raceTime - player.lapStart : 0);
  $('tLast').textContent = fmt(player.lastLap);
  $('tBest').textContent = fmt(player.best ?? bestEver);
  hudTimer += dt;
  if (hudTimer > 0.1) { hudTimer = 0; sendPhone({ type: 'hud', speed: Math.abs(player.vf || 0) * 3.6, gear: $('gear').textContent, pos, cars: order.length, lap: `${clamp(player.lap, 0, TOTAL_LAPS)}/${TOTAL_LAPS}` }); }
}
function progressOf(o) {
  if (o === player) return player.finished != null ? 1e9 - player.finished : player.prog;
  return o.finished != null ? 1e9 - o.finished : o.s / DS;
}
function standings() { return [player, ...ais].sort((a, b) => progressOf(b) - progressOf(a)); }

/* ----------------------------------------------------------- camera */
let shake = 0;
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
let camYaw = 0, camInit = false;
function updateCamera(dt) {
  const v = Math.abs(player.vf || 0);
  const pos = new THREE.Vector3(player.x, player.y, player.z);
  if (state === 'menu') {
    menuAngle += dt * 0.18;
    const d = 9;
    camera.position.set(pos.x + Math.sin(menuAngle) * d, pos.y + 2.4, pos.z + Math.cos(menuAngle) * d);
    camera.lookAt(pos.x, pos.y + 0.7, pos.z);
    camera.fov = 45; camera.updateProjectionMatrix();
    camPos.copy(camera.position); camYaw = player.yaw; camInit = true;
    return;
  }
  // follow direction of travel when sliding, heading otherwise
  const velYaw = v > 3 ? Math.atan2(player.vx, player.vz) : player.yaw;
  let tgtYaw = (player.vf || 0) < -1 ? player.yaw : lerp(player.yaw, velYaw, 0.35);
  let dy = ((tgtYaw - camYaw + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
  camYaw += dy * (1 - Math.exp(-(camMode === 0 ? 5.5 : 14) * dt));
  const fx = Math.sin(camYaw), fz = Math.cos(camYaw);
  let desired, look, fov;
  if (camMode === 0) { // chase
    const back = 6.4 + v * 0.018, up = 2.0 + v * 0.004;
    desired = new THREE.Vector3(pos.x - fx * back, pos.y + up, pos.z - fz * back);
    look = new THREE.Vector3(pos.x + fx * 5, pos.y + 1.05, pos.z + fz * 5);
    fov = 58 + clamp(v / 85, 0, 1) * 17;
  } else if (camMode === 1) { // far chase
    desired = new THREE.Vector3(pos.x - fx * 10.5, pos.y + 3.4, pos.z - fz * 10.5);
    look = new THREE.Vector3(pos.x + fx * 6, pos.y + 1.2, pos.z + fz * 6);
    fov = 55 + clamp(v / 85, 0, 1) * 12;
  } else { // cockpit (driver's eyes, left-hand drive) or hood camera, rigidly attached to the car body
    const r = playerCar.root; r.updateMatrixWorld(true);
    const eye = camMode === 2 ? new THREE.Vector3(0.36, 1.03, -0.3) : new THREE.Vector3(0, 1.0, 1.0);
    desired = r.localToWorld(eye.clone());
    look = r.localToWorld(new THREE.Vector3(eye.x, eye.y - 0.25, 40));
    fov = (camMode === 2 ? 62 : 66) + clamp(v / 85, 0, 1) * 10;
  }
  if (!camInit) { camPos.copy(desired); camInit = true; }
  const rigid = camMode >= 2;
  if (rigid) camPos.copy(desired);
  else camPos.lerp(desired, 1 - Math.exp(-9 * dt));
  // keep camera above the ground
  const gl = locate(camPos.x, camPos.z, player.hint);
  camPos.y = Math.max(camPos.y, gl.y + 0.6);
  camLook.lerp(look, rigid ? 1 : 1 - Math.exp(-14 * dt));
  // the windscreen is tinted on the outside view; from inside it should be clear
  if (playerCar) playerCar.glass.visible = camMode !== 2;
  camera.near = rigid ? 0.05 : 0.1;
  shake = Math.max(0, shake - dt * 1.6);
  const amp = (rigid ? 0.4 : 1) * shake * 0.25 + (v / 85) ** 2 * 0.025 + (!player.onRoad ? v * 0.0015 : 0);
  camera.position.set(camPos.x + (Math.random() - 0.5) * amp * (rigid ? 0.3 : 1), camPos.y + (Math.random() - 0.5) * amp, camPos.z + (Math.random() - 0.5) * amp * (rigid ? 0.3 : 1));
  camera.lookAt(camLook);
  camera.fov = damp(camera.fov, fov, 4, dt); camera.updateProjectionMatrix();
}

/* ------------------------------------------------------ car visuals */
const STEER_WHEEL_SIGN = 1;
const _sq = new THREE.Quaternion();
function poseCar(c, x, y, z, yaw, pitch, roll, spin, steer, braking, wheelTurn = 0) {
  if (c.sw) c.sw.quaternion.copy(c.swBase).multiply(_sq.setFromAxisAngle(c.swAxis, wheelTurn * STEER_WHEEL_SIGN * 1.6));
  c.root.position.set(x, y, z);
  c.root.rotation.order = 'YXZ';
  c.root.rotation.set(pitch, yaw, roll);
  c.wheels.forEach((w, i) => { w.rotation.x = -spin; if (i < 2) w.rotation.y = -steer; });
}

/* ------------------------------------------------------------- loop */
function setMsg(a, b = '') { $('msg').textContent = a; $('sub').textContent = b; }
const lightsEl = [...$('lights').children];
let goAt = 0;
const clock = new THREE.Clock();

function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(clock.getDelta(), 1 / 30);
  update(dt);
  render(dt);
}
let lastCtl = { steer: 0, gas: 0, brake: 0 }, lastHeld = true, lastRawGas = 0;
function autopilot() { // used only for automated testing
  const l = locate(player.x, player.z, player.hint), ahead = P[idx(l.i + 12)];
  const want = Math.atan2(ahead.x - player.x, ahead.z - player.z);
  let d = ((want - player.yaw + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
  const v = Math.abs(player.vf || 0), lim = VPROF[idx(l.i + 10)] * 0.97;
  return { steer: clamp(-d * 3, -1, 1), gas: v < lim ? 1 : 0, brake: v > lim + 4 ? 1 : 0 };
}
function update(dt) {
  stateT += dt;

  // ---- input (phone wins; keyboard as fallback)
  const kbL = keys.ArrowLeft || keys.KeyA, kbR = keys.ArrowRight || keys.KeyD;
  kbSteer = damp(kbSteer, (kbR ? 1 : 0) - (kbL ? 1 : 0), kbL || kbR ? 5 : 9, dt);
  const phoneFresh = performance.now() - lastPhoneMsg < 500;
  const raw = {
    steer: phoneFresh ? input.steer : kbSteer,
    gas: Math.max(phoneFresh ? input.gas : 0, keys.ArrowUp || keys.KeyW ? 1 : 0),
    brake: Math.max(phoneFresh ? input.brake : 0, keys.ArrowDown || keys.KeyS || keys.Space ? 1 : 0),
  };
  // phone tilt: tiny deadzone + finer control near centre
  if (window.__auto) Object.assign(raw, autopilot(), state === 'menu' ? { gas: 1 } : {});
  let st = raw.steer; st = Math.abs(st) < 0.03 ? 0 : Math.sign(st) * Math.abs(st) ** 1.35;
  player.steerIn = damp(player.steerIn || 0, st, 12, dt);
  const ctl = { steer: player.steerIn, gas: raw.gas, brake: raw.brake };

  // ---- state machine
  if (state === 'menu') {
    setMsg('PHONE RACER', phoneActive ? 'PRESS GAS TO START' : 'SCAN THE QR CODE · OR PRESS ↑ TO START');
    if (raw.gas && stateT > 0.6) { state = 'countdown'; stateT = 0; setMsg(''); $('lights').style.display = 'flex'; goAt = 4.2 + Math.random() * 0.9; }
  } else if (state === 'countdown') {
    const n = Math.min(5, Math.floor(stateT / 0.8) + 1);
    const on = stateT < goAt ? n : 0;
    lightsEl.forEach((e, i) => e.classList.toggle('on', i < on));
    startLights.forEach((l, i) => l.material.emissiveIntensity = i < on ? 8 : 0);
    if (stateT >= goAt) { state = 'race'; stateT = 0; raceTime = 0; setMsg('GO!'); setTimeout(() => $('lights').style.display = 'none', 600); }
  } else if (state === 'race') {
    raceTime += dt;
    if (stateT > 1 && stateT < 1.2) setMsg('');
  } else if (state === 'finished') {
    if (raw.gas && stateT > 2.5) resetRace();
  }

  const racing = state === 'race' || state === 'finished';
  const held = !racing;
  // ---- player
  const loc = stepPlayer(dt, held ? { steer: ctl.steer, gas: 0, brake: 1 } : ctl);
  if (held) { player.rpm = damp(player.rpm, 1000 + raw.gas * 6500, 10, dt); player.vx = player.vz = 0; }
  player.lat = loc.lat;
  // lap logic using track index progress
  const prevIdx = player.lastIdx ?? loc.i;
  if (prevIdx > N * 0.9 && loc.i < N * 0.1) { // crossed line forwards
    if (player.lap === 0 || player.halfway) {
      if (player.lap > 0) { const lt = raceTime - player.lapStart; player.lastLap = lt; if (!player.best || lt < player.best) player.best = lt; if (!bestEver || lt < bestEver) { bestEver = lt; try { localStorage.setItem('pr_best', lt); } catch (e) {} } }
      player.lap++; player.lapStart = raceTime; player.halfway = false;
      if (player.lap > TOTAL_LAPS && player.finished == null && state === 'race') {
        player.finished = raceTime; finishOrder.push({ name: PAINTS[0].name, t: raceTime, me: true });
        state = 'finished'; stateT = 0; showResults();
      } else if (player.lap === TOTAL_LAPS && state === 'race') { setMsg('FINAL LAP'); setTimeout(() => state === 'race' && setMsg(''), 1800); }
    }
  } else if (prevIdx < N * 0.1 && loc.i > N * 0.9 && player.lap > 0) { player.lap--; } // reversed over the line
  if (loc.i > N * 0.45 && loc.i < N * 0.55) player.halfway = true;
  player.lastIdx = loc.i;
  player.prog = (player.lap - 1) * N + loc.i + (player.lap === 0 ? 0 : 0);
  if (player.lap === 0) player.prog = loc.i > N / 2 ? loc.i - N : loc.i;

  // wrong way
  const fwdDot = Math.sin(player.yaw) * TH[loc.i].x + Math.cos(player.yaw) * TH[loc.i].z;
  $('wrong').style.display = racing && fwdDot < -0.4 && Math.abs(player.vf) > 5 ? 'block' : 'none';

  // ---- AI
  for (const a of ais) {
    stepAI(a, dt, racing);
    if (a.finished == null && a.s >= TOTAL_LAPS * TRACK_LEN && racing) { a.finished = raceTime; finishOrder.push({ name: a.name, t: raceTime }); if (state === 'finished') showResults(); }
    if (a.finished != null && player.finished == null) {} // keeps racing line
  }
  if (racing) collideCars();

  lastCtl = ctl; lastHeld = held; lastRawGas = raw.gas;
}
function render(dt) {
  const ctl = lastCtl, held = lastHeld, racing = state === 'race' || state === 'finished', raw = { gas: lastRawGas };
  // ---- visuals
  if (playerCar) poseCar(playerCar, player.x, player.y, player.z, player.yaw, player.pitch, player.roll, player.wheelSpin, player.steer, ctl.brake > 0 && racing, ctl.steer);
  if (playerCar) updateHands(playerCar, ctl.steer);
  for (const a of ais) poseCar(a.car, a.x, a.y, a.z, a.yaw, a.pitch, 0, a.wheelSpin, (a.targetLat - a.lat) * -0.05, a.brakeOn);
  sunLight.position.set(player.x + sun.x * 150, player.y + sun.y * 150, player.z + sun.z * 150);
  sunLight.target.position.set(player.x, player.y, player.z);
  updateCamera(dt);
  updateAudio(held ? raw.gas : ctl.gas);
  updateHUD(dt);
  drawMap();
  composer.render();
}

function showResults() {
  const rows = [...finishOrder];
  // cars still racing get placed by progress
  standings().forEach(o => { const name = o === player ? PAINTS[0].name : o.name; if (!rows.find(r => r.name === name)) rows.push({ name, t: null, me: o === player }); });
  $('resTable').innerHTML = rows.map((r, i) => `<tr class="${r.me ? 'me' : ''}"><td>P${i + 1}</td><td>${r.name}</td><td style="text-align:right">${r.t == null ? 'racing…' : fmt(r.t)}</td></tr>`).join('')
    + `<tr><td colspan="2">Your best lap</td><td style="text-align:right">${fmt(player.best)}</td></tr>`;
  $('results').style.display = 'block';
  const pos = rows.findIndex(r => r.me) + 1;
  setMsg(pos === 1 ? 'YOU WIN!' : `P${pos}`, 'FINISHED');
  sendPhone({ type: 'buzz', ms: pos === 1 ? 400 : 150 });
}

/* ------------------------------------------------------------ boot */
let playerCar = null;
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight);
});
setBar(0.4);
loader.load('./assets/ferrari.glb', gltf => {
  setBar(0.9);
  const model = gltf.scene.children[0];
  playerCar = buildCar(model, PAINTS[0].color);
  playerCar.hands = buildHands(playerCar);
  for (let k = 1; k < PAINTS.length; k++) {
    ais.push({ name: PAINTS[k].name, paint: PAINTS[k].color, car: buildCar(model, PAINTS[k].color), s: 0, lat: 0, targetLat: 0, v: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, skill: 0.92 });
  }
  resetRace();
  // settle positions before first frame
  for (const a of ais) stepAI(a, 0.0001, false);
  player.y = locate(player.x, player.z).y;
  setBar(1);
  setTimeout(() => { $('loading').style.display = 'none'; }, 250);
  frame();
}, e => { if (e.total) setBar(0.4 + 0.5 * e.loaded / e.total); }, err => { $('loading').firstElementChild.textContent = 'Could not load the car model: ' + err; });

setupQR();
startPeer();
startRelay();
window.__game = { THREE, playerCar: () => playerCar, snapCam: () => { camInit = false; }, player, ais, P, N, update, get state() { return state; }, standings, get finishOrder() { return finishOrder; } };
