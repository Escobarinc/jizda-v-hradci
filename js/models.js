/**
 * 3D modely ze sad Kenney Car Kit (CC0) a Quaternius Ultimate Animated Character Pack (CC0).
 * Když se nenačtou, hra použije procedurální auta a postavy z entities.js.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { pick } from './util.js';

export const KIT = { cars: {}, chars: [], ready: false, real: {} };

// realističtější auta (Quaternius, CC0) – nahrazují hračková auta Kenney tam, kde existuje odpovídající typ
const REAL_FILES = ['CarA', 'CarC', 'SUV', 'SportsA', 'SportsC', 'Taxi'];
const REAL_FOR = { sedan: ['CarA'], 'hatchback-sports': ['CarC'], suv: ['SUV'], 'suv-luxury': ['SUV'], 'sedan-sports': ['SportsA', 'SportsC'], taxi: ['Taxi'] };
const PAINT_NAMES = /^(Blue|LightBlue|White|Orange|DarkOrange|Yellow|Main)$/;

// civilní auta (váha = četnost v provozu)
const CIVIL = { sedan: 5, 'hatchback-sports': 3, suv: 3, 'suv-luxury': 2, 'sedan-sports': 1, van: 2, delivery: 1, taxi: 1 };
const OTHER = ['police', 'ambulance', 'garbage-truck', 'firetruck'];
const PAINTED = new Set(['sedan', 'hatchback-sports', 'suv', 'suv-luxury', 'sedan-sports', 'van', 'delivery']);
// typické barvy aut na českých silnicích
const PAINTS = ['#e9eaea', '#e9eaea', '#b8bcc1', '#8a9097', '#4a4e54', '#1b1c1f', '#1b1c1f', '#1f3c72', '#8a1c1c', '#2c5a3c', '#a99f8c', '#56708c', '#6b2c2c', '#c49a2a', '#3d6e8f', '#d3561f'];

const CHARS_DESKTOP = ['Man', 'ManSuit', 'BusinessMan', 'CasualChar', 'Woman', 'WomanCasual', 'WomanDress', 'WomanTank', 'AnimWomanA', 'AnimWomanB', 'AnimWomanC', 'Suit'];
const CHARS_MOBILE = ['Man', 'ManSuit', 'CasualChar', 'WomanCasual', 'WomanDress', 'AnimWomanA'];
const FEMALE = new Set(['Woman', 'WomanCasual', 'WomanDress', 'WomanTank', 'AnimWomanA', 'AnimWomanB', 'AnimWomanC', 'Suit']);
// jména ze staré sady → nové modely
const ALIAS = { Casual_Male: 'Man', Casual_Bald: 'Man', Casual2_Male: 'CasualChar', Casual3_Male: 'CasualChar', Suit_Male: 'BusinessMan', Worker_Male: 'CasualChar', OldClassy_Male: 'ManSuit', Casual_Female: 'WomanCasual', Suit_Female: 'Suit' };
export const PLAYER_CHAR = 'Man';

/* ---------------- načtení ---------------- */
export async function loadModels(mobile, onProgress) {
  const loader = new GLTFLoader();
  const carNames = [...Object.keys(CIVIL), ...OTHER];
  const charNames = mobile ? CHARS_MOBILE : CHARS_DESKTOP;
  const total = carNames.length + charNames.length;
  let done = 0;
  const tick = () => onProgress?.(++done / total);
  try {
    await Promise.all([
      ...carNames.map(async (n) => {
        const g = await loader.loadAsync(`assets/cars/${n}.glb`);
        KIT.cars[n] = prepCar(g.scene, n);
        tick();
      }),
      ...charNames.map(async (n) => {
        const g = await loader.loadAsync(`assets/chars2/${n}.glb`);
        KIT.chars.push(prepChar(g, n));
        tick();
      }),
      ...REAL_FILES.map(async (n) => {
        try { const g = await loader.loadAsync(`assets/cars2/${n}.glb`); KIT.real[n] = prepRealCar(g.scene, n); } catch (e) { console.warn('auto', n, e); }
      }),
    ]);
    KIT.ready = true;
  } catch (e) {
    console.warn('Modely se nenačetly, používám náhradní:', e);
    KIT.ready = false;
  }
  return KIT.ready;
}

/* ---------------- realistická auta ---------------- */
function prepRealCar(scene, name) {
  scene.updateMatrixWorld(true);
  const parts = [];
  scene.traverse((o) => {
    if (!o.isMesh) return;
    // název dílu je na uzlu nebo na rodiči (víc materiálů = skupina meshů)
    const nm = o.parent && o.parent !== scene && /Wheel/i.test(o.parent.name || '') ? o.parent.name : o.name;
    const geo = o.geometry.clone().applyMatrix4(o.matrixWorld); // souřadnice rovnou v prostoru modelu
    geo.computeBoundingBox();
    parts.push({ geo, mat: o.material.name || '', kind: /FrontLeft|FrontRight|FrontWheel/i.test(nm) ? 'front' : /BackWheel|RearWheel/i.test(nm) ? 'back' : 'body', key: nm });
  });
  const box = new THREE.Box3();
  for (const q of parts) box.union(q.geo.boundingBox);
  // předek musí mířit do +Z (stejně jako u ostatních vozidel)
  const fz = parts.filter((q) => q.kind === 'front').reduce((a, q) => a + (q.geo.boundingBox.min.z + q.geo.boundingBox.max.z) / 2, 0);
  const cz = (box.min.z + box.max.z) / 2, cx = (box.min.x + box.max.x) / 2;
  const flip = fz < cz * parts.filter((q) => q.kind === 'front').length;
  const fix = new THREE.Matrix4().makeTranslation(-cx, -box.min.y, -cz);
  if (flip) fix.premultiply(new THREE.Matrix4().makeRotationY(Math.PI));
  for (const q of parts) { q.geo.applyMatrix4(fix); q.geo.computeBoundingBox(); q.geo.computeVertexNormals(); }
  return { name, parts, L: box.max.z - box.min.z, W: box.max.x - box.min.x, top: box.max.y - box.min.y };
}

const realMats = {
  Windows: new THREE.MeshPhysicalMaterial({ color: '#7f95ab', roughness: 0.04, metalness: 1, envMapIntensity: 2.2 }),
  Black: new THREE.MeshStandardMaterial({ color: '#17181a', roughness: 0.85 }),
  Grey: new THREE.MeshStandardMaterial({ color: '#b9bec4', roughness: 0.3, metalness: 0.85, envMapIntensity: 1.6 }),
  headOff: new THREE.MeshStandardMaterial({ color: '#e9edf0', roughness: 0.12, metalness: 0.5, envMapIntensity: 2 }),
  tailOff: new THREE.MeshStandardMaterial({ color: '#7a0f0f', roughness: 0.2, metalness: 0.2 }),
  other: new THREE.MeshStandardMaterial({ color: '#f2c21c', roughness: 0.5 }),
};
const realPaint = new Map();
function paintMat(color, dark) {
  const key = color + (dark ? 'd' : '');
  if (!realPaint.has(key)) {
    const c = new THREE.Color(color); if (dark) c.multiplyScalar(0.7);
    realPaint.set(key, new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.32, metalness: 0.55, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 2 }));
  }
  return realPaint.get(key);
}

function realCar(t, color, type) {
  const g = new THREE.Group();
  const paint = paintMat(type === 'taxi' ? '#f2c21c' : color);
  const wheels = [], front = [], heads = [], tails = [];
  const groups = new Map(); // kola: díly jednoho kola patří k jednomu čepu
  for (const q of t.parts) {
    const mat = PAINT_NAMES.test(q.mat) ? (q.mat === 'DarkOrange' ? paintMat(color, true) : paint)
      : q.mat === 'Headlights' ? realMats.headOff : q.mat === 'TailLights' ? realMats.tailOff
        : realMats[q.mat] || (q.kind === 'body' ? realMats.other : realMats.Black);
    const m = new THREE.Mesh(q.geo, mat);
    m.castShadow = true;
    if (q.mat === 'Headlights') heads.push(m);
    if (q.mat === 'TailLights') tails.push(m);
    if (q.kind === 'body') { g.add(m); continue; }
    if (!groups.has(q.key)) groups.set(q.key, { kind: q.kind, meshes: [], box: new THREE.Box3() });
    const G = groups.get(q.key); G.meshes.push(m); G.box.union(q.geo.boundingBox);
  }
  for (const G of groups.values()) {
    const c = G.box.getCenter(new THREE.Vector3());
    const pivot = new THREE.Group(); pivot.position.copy(c);
    const spin = new THREE.Group(); spin.userData.r = (G.box.max.y - G.box.min.y) / 2;
    for (const m of G.meshes) { m.position.copy(c).multiplyScalar(-1); spin.add(m); }
    pivot.add(spin); g.add(pivot);
    wheels.push(spin);
    if (G.kind === 'front') front.push(pivot);
  }
  // světla svítí jen autům s řidičem (Vehicle.sync volá setOn)
  const hl = { on: false, setOn(v) { this.on = v; for (const m of heads) m.material = v ? CAR_LIGHTS.head : realMats.headOff; for (const m of tails) m.material = v ? CAR_LIGHTS.tail : realMats.tailOff; } };
  g.userData = { L: t.L, W: t.W, paint, wheels, front, type, top: t.top, kit: true, hl };
  return g;
}

/* ---------------- auta ---------------- */
// rozměry: Kenney auto je ~1,5 × 2,5 jednotky → skutečné ~1,85 × 4,3 m
const SX = 1.22, SY = 1.32, SZ = 1.7;

function prepCar(scene, name) {
  let body = null;
  const wheels = [];
  scene.traverse((o) => {
    if (!o.isMesh) return;
    if (o.name.startsWith('wheel')) wheels.push(o);
    else if (o.name === 'body' || (!body && !o.name.startsWith('wheel'))) body = body || o;
  });
  // které políčko palety je lak (největší plocha karoserie mimo šedé/sklo)
  let paintCell = null;
  if (PAINTED.has(name)) paintCell = findPaintCell(scene);
  const box = new THREE.Box3().setFromObject(scene);
  const src = scene.traverse ? scene : null;
  const baseMat = body.material;
  baseMat.map.colorSpace = THREE.SRGBColorSpace;
  return { scene: src, name, paintCell, baseMat, L: (box.max.z - box.min.z) * SZ, W: (box.max.x - box.min.x) * SX, top: box.max.y * SY };
}

let paletteImg = null;
function findPaintCell(scene) {
  const area = new Map();
  scene.traverse((o) => {
    if (!o.isMesh || o.name.startsWith('wheel')) return;
    paletteImg = paletteImg || o.material.map.image;
    const g = o.geometry, uv = g.attributes.uv, pos = g.attributes.position, idx = g.index;
    const n = idx ? idx.count : pos.count;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    for (let i = 0; i < n; i += 3) {
      const i0 = idx ? idx.getX(i) : i, i1 = idx ? idx.getX(i + 1) : i + 1, i2 = idx ? idx.getX(i + 2) : i + 2;
      a.fromBufferAttribute(pos, i0); b.fromBufferAttribute(pos, i1); c.fromBufferAttribute(pos, i2);
      const ar = b.sub(a).cross(c.sub(a)).length();
      const u = uv.getX(i0), v = uv.getY(i0);
      const key = Math.min(7, Math.floor(u * 8)) + ',' + Math.min(3, Math.floor(v * 4));
      area.set(key, (area.get(key) || 0) + ar);
    }
  });
  const ctx = paletteCtx();
  let best = null, bestA = 0;
  for (const [key, ar] of area) {
    const [cx, cy] = key.split(',').map(Number);
    const d = ctx.getImageData(cx * 64 + 16, cy * 128 + 60, 1, 1).data;
    const mx = Math.max(d[0], d[1], d[2]), mn = Math.min(d[0], d[1], d[2]);
    const sat = mx ? (mx - mn) / mx : 0;
    const glass = cy === 0 && cx <= 1; // světle modrá skla
    if (sat < 0.25 || glass) continue;
    if (ar > bestA) { bestA = ar; best = [cx, cy]; }
  }
  return best;
}

let _pctx = null;
function paletteCtx() {
  if (_pctx) return _pctx;
  const cv = document.createElement('canvas');
  cv.width = paletteImg.width; cv.height = paletteImg.height;
  _pctx = cv.getContext('2d', { willReadFrequently: true });
  _pctx.drawImage(paletteImg, 0, 0);
  return _pctx;
}

const paintCache = new Map();
function paintedMaterial(base, cell, color) {
  const key = cell + '|' + color;
  if (paintCache.has(key)) return paintCache.get(key);
  const src = paletteCtx();
  const W = src.canvas.width, H = src.canvas.height;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  ctx.drawImage(src.canvas, 0, 0);
  const cw = W / 8, ch = H / 4;
  const x0 = cell[0] * cw, y0 = cell[1] * ch;
  const img = ctx.getImageData(x0, y0, cw, ch);
  const d = img.data;
  let sum = 0;
  for (let i = 0; i < d.length; i += 4) sum += d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11;
  const mean = sum / (d.length / 4) || 1;
  const t = new THREE.Color(color);
  const tr = Math.round(t.r * 255), tg = Math.round(t.g * 255), tb = Math.round(t.b * 255);
  for (let i = 0; i < d.length; i += 4) {
    const k = Math.min(1.35, (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) / mean);
    d[i] = Math.min(255, tr * k); d[i + 1] = Math.min(255, tg * k); d[i + 2] = Math.min(255, tb * k);
  }
  ctx.putImageData(img, x0, y0);
  const m = carMaterial(base, cv, cell);
  paintCache.set(key, m);
  return m;
}

const matCache = new Map();
const pbrCache = new Map();
/** Drsnost (G) a kovovost (B) pro každé políčko palety: sklo zrcadlí, lak je metalický, pneumatiky matné. */
function carPbr(paintCell) {
  const key = String(paintCell);
  if (pbrCache.has(key)) return pbrCache.get(key);
  const src = paletteCtx(), W = src.canvas.width, H = src.canvas.height, cw = W / 8, ch = H / 4;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  for (let cy = 0; cy < 4; cy++) for (let cx = 0; cx < 8; cx++) {
    const d = src.getImageData(cx * cw + cw / 2, cy * ch + ch / 2, 1, 1).data;
    const mx = Math.max(d[0], d[1], d[2]), mn = Math.min(d[0], d[1], d[2]), lum = (d[0] * 0.3 + d[1] * 0.59 + d[2] * 0.11) / 255, sat = mx ? (mx - mn) / mx : 0;
    let rough = 0.5, metal = 0.1;
    if (cy === 0 && cx === 0) { rough = 0.05; metal = 1; } // skla
    else if (paintCell && cx === paintCell[0] && cy === paintCell[1]) { rough = 0.3; metal = 0.6; } // lak
    else if (lum < 0.32) { rough = 0.85; metal = 0; } // pneumatiky, podvozek
    else if (sat < 0.18) { rough = 0.35; metal = 0.75; } // chrom, disky, nárazníky
    ctx.fillStyle = `rgb(0,${Math.round(rough * 255)},${Math.round(metal * 255)})`;
    ctx.fillRect(cx * cw, cy * ch, cw, ch);
  }
  const t = new THREE.CanvasTexture(cv);
  pbrCache.set(key, t);
  return t;
}
/** Barevná textura auta: skla ztmavená (odráží oblohu, není to světle modrá plocha). */
function carColorCanvas(from) {
  const src = paletteCtx(), W = src.canvas.width, H = src.canvas.height;
  const cv = from || document.createElement('canvas');
  const ctx = cv.getContext('2d');
  if (!from) { cv.width = W; cv.height = H; ctx.drawImage(src.canvas, 0, 0); }
  const g = ctx.createLinearGradient(0, 0, 0, H / 4);
  g.addColorStop(0, '#9fb4c8'); g.addColorStop(1, '#5d7186');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W / 8, H / 4);
  return cv;
}
function carMaterial(base, cv, paintCell) {
  const map = new THREE.CanvasTexture(carColorCanvas(cv));
  map.colorSpace = THREE.SRGBColorSpace;
  map.flipY = base.map.flipY;
  map.magFilter = base.map.magFilter; map.minFilter = base.map.minFilter;
  const pbr = carPbr(paintCell);
  pbr.flipY = base.map.flipY; pbr.magFilter = THREE.NearestFilter; pbr.minFilter = THREE.NearestFilter; pbr.generateMipmaps = false;
  return new THREE.MeshPhysicalMaterial({ map, roughness: 1, metalness: 1, roughnessMap: pbr, metalnessMap: pbr, clearcoat: 0.85, clearcoatRoughness: 0.08, envMapIntensity: 2.0 });
}
function baseMaterial(base) {
  if (!matCache.has(base)) matCache.set(base, carMaterial(base, null, null));
  return matCache.get(base);
}

const LIGHT_GEO = new THREE.BoxGeometry(0.34, 0.13, 0.05);
export const CAR_LIGHTS = {
  head: new THREE.MeshStandardMaterial({ color: '#f4f6f8', emissive: '#fff2cf', emissiveIntensity: 0, roughness: 0.15, metalness: 0.3 }),
  tail: new THREE.MeshStandardMaterial({ color: '#8a1414', emissive: '#ff1a10', emissiveIntensity: 0, roughness: 0.2, metalness: 0.2 }),
  // okna MHD: ve dne zrcadlí oblohu, v noci svítí vnitřkem
  cabin: new THREE.MeshStandardMaterial({ color: '#465566', emissive: '#ffe6b8', emissiveIntensity: 0, roughness: 0.06, metalness: 0.9, envMapIntensity: 1.8 }),
};

export function pickCarType() {
  let tot = 0;
  for (const k in CIVIL) tot += CIVIL[k];
  let r = Math.random() * tot;
  for (const k in CIVIL) if ((r -= CIVIL[k]) < 0) return k;
  return 'sedan';
}

/** Auto z Kenney sady se stejným rozhraním jako procedurální (userData L, W, paint, wheels, front). */
export function kitCar(type = pickCarType(), color = pick(PAINTS)) {
  const rf = (REAL_FOR[type] || []).filter((n) => KIT.real[n]);
  if (rf.length) return realCar(KIT.real[pick(rf)], color, type);
  const t = KIT.cars[type] || KIT.cars.sedan;
  const mat = t.paintCell ? paintedMaterial(t.baseMat, t.paintCell, color) : baseMaterial(t.baseMat);
  const g = new THREE.Group();
  const bodyG = new THREE.Group();
  bodyG.scale.set(SX, SY, SZ);
  g.add(bodyG);
  const wheels = [], front = [];
  const ws = SY; // kola stejnoměrně, aby zůstala kulatá
  t.scene.traverse((o) => {
    if (!o.isMesh) return;
    const m = new THREE.Mesh(o.geometry, mat);
    m.castShadow = true;
    // světová transformace uvnitř modelu
    o.updateWorldMatrix(true, false);
    const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    o.matrixWorld.decompose(p, q, s);
    if (o.name.startsWith('wheel')) {
      const pivot = new THREE.Group();
      pivot.position.set(p.x * SX, p.y * SY, p.z * SZ);
      const spin = new THREE.Group();
      spin.scale.setScalar(ws);
      spin.userData.r = 0.3 * ws;
      m.quaternion.copy(q);
      spin.add(m);
      pivot.add(spin);
      g.add(pivot);
      wheels.push(spin);
      if (o.name.includes('front')) front.push(pivot);
    } else {
      m.position.copy(p); m.quaternion.copy(q); m.scale.copy(s);
      bodyG.add(m);
    }
  });
  // světla: za dne skleněná, v noci svítí (jas řídí main.js podle denní doby)
  const hw = t.W * 0.33, hy = Math.min(0.78, t.top * 0.42), lights = [];
  for (const sx of [-1, 1]) {
    const h = new THREE.Mesh(LIGHT_GEO, CAR_LIGHTS.head); h.position.set(sx * hw, hy, t.L / 2 + 0.01);
    const r = new THREE.Mesh(LIGHT_GEO, CAR_LIGHTS.tail); r.position.set(sx * hw, hy + 0.05, -t.L / 2 - 0.01);
    h.visible = r.visible = false; // svítí jen auta s řidičem (viz Vehicle.sync)
    lights.push(h, r);
    g.add(h, r);
  }
  const hl = { on: false, setOn(v) { this.on = v; for (const m of lights) m.visible = v; } };
  g.userData = { L: t.L, W: t.W, paint: mat, wheels, front, type, top: t.top, kit: true, hl };
  return g;
}

/* ---------------- postavy ---------------- */
const HEIGHT = 1.76;
export const PROP = { head: 0.56, leg: 1, body: 1.15, width: 0.86 };

function prepChar(gltf, name) {
  const scene = gltf.scene;
  scene.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.frustumCulled = false; // skinned mesh má nepřesný bounding box
      const m = o.material;
      if (m) { m.roughness = /hair|eye/i.test(m.name) ? 0.55 : 0.8; m.metalness = 0; m.side = THREE.FrontSide; }
    }
  });
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene, true);
  const h = box.max.y - box.min.y || 1;
  // sjednocení názvů animací: „HumanArmature|Man_Walk“, „Armature|Walking“, „CharacterArmature|Punch_Left“ → Walk, Punch…
  const clips = {};
  const NAME = { Walking: 'Walk', Running: 'Run', Punch_Left: 'Punch', Roll: 'Jump' };
  for (const c of gltf.animations) {
    let n = c.name.split('|').pop().replace(/^(Man|Female)_/, '');
    n = NAME[n] || n;
    if (!clips[n]) clips[n] = c;
  }
  return { scene, name, scale: HEIGHT / h, clips, female: FEMALE.has(name), y0: -box.min.y };
}

const SKINS = ['#f1c9a5', '#e8b996', '#f5d6bd', '#e3b08c', '#d9a37f', '#f0c4a0', '#c48a62', '#8d5a3b'];
const SHIRT_TINTS = ['#c8452c', '#2f5d8a', '#3c7a4a', '#e2c044', '#5b5b5b', '#efefef', '#7a3e8a', '#1f2a3a', '#b55d2a', '#4b8fa6', '#8e8e86', '#a33a4a'];

/** Animovaná postava. Vrací Group se stejným rozhraním pro animateHuman. */
export function kitHuman(opts = {}) {
  let t;
  if (opts.name) t = KIT.chars.find((c) => c.name === (ALIAS[opts.name] || opts.name));
  if (!t) {
    const pool = opts.female == null ? KIT.chars : KIT.chars.filter((c) => c.female === opts.female);
    t = pick(pool.length ? pool : KIT.chars);
  }
  const model = SkeletonUtils.clone(t.scene);
  const s = t.scale * (opts.scale ?? 0.94 + Math.random() * 0.1);
  model.scale.multiplyScalar(s);
  model.position.y = t.y0 * s;
  // odstín pleti
  const skin = new THREE.Color(opts.skin || pick(SKINS));
  model.traverse((o) => {
    if (o.isMesh && o.material?.name === 'Skin') { o.material = o.material.clone(); o.material.color.copy(skin); }
  });
  // drobná pestrost oblečení
  if (opts.tint !== false && Math.random() < 0.6) {
    const col = new THREE.Color(pick(SHIRT_TINTS));
    model.traverse((o) => {
      if (o.isMesh && o.material && /shirt|jacket|top|dress/i.test(o.material.name)) {
        o.material = o.material.clone();
        o.material.color.lerp(col, 0.55);
      }
    });
  }
  const g = new THREE.Group();
  g.add(model);
  const mixer = new THREE.AnimationMixer(model);
  const actions = {};
  for (const k in t.clips) actions[k] = mixer.clipAction(t.clips[k]);
  for (const k of ['Death', 'Jump', 'Punch']) if (actions[k]) { actions[k].setLoop(THREE.LoopOnce); actions[k].clampWhenFinished = true; }
  const cur = actions.Idle;
  cur?.play();
  cur && (cur.time = Math.random() * cur.getClip().duration);
  mixer.update(0);
  g.userData = { mixer, actions, cur, model, kit: true, skip: 0 };
  return g;
}

const FALLBACK = { Run: 'Walk', Jump: 'Idle', Death: 'Idle', Punch: 'Idle', Walk: 'Idle' };
function play(u, name, fade = 0.2, restart = false) {
  let a = u.actions[name];
  for (let n = name; !a && FALLBACK[n]; n = FALLBACK[n]) a = u.actions[FALLBACK[n]];
  if (!a || (u.cur === a && !restart)) return a;
  a.reset();
  a.play();
  if (u.cur) a.crossFadeFrom(u.cur, fade, false);
  u.cur = a;
  return a;
}

/** speed v m/s; dt; far = vzdálená postava (animace méně často) */
export function animateKitHuman(h, speed, dt, mode) {
  const u = h.userData;
  if (mode === 'down') {
    play(u, 'Death', 0.12);
  } else if (mode === 'punch') {
    if (u.punchNew) { u.punchNew = false; const a = play(u, 'Punch', 0.06, true); if (a) a.timeScale = 1.6; }
  } else if (mode === 'air') {
    play(u, 'Jump', 0.1);
  } else if (speed > 5.2) {
    const a = play(u, 'Run');
    if (a) a.timeScale = u.actions.Run ? speed / 6.2 : speed / 2.2;
  } else if (speed > 0.2) {
    const a = play(u, 'Walk');
    if (a) a.timeScale = Math.max(0.6, speed / 1.5);
  } else {
    const a = play(u, 'Idle', 0.3);
    if (a) a.timeScale = 1;
  }
  u.mixer.update(dt);
}
