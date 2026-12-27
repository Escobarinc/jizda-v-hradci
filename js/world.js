import * as THREE from 'three';
import { hash01, pointInPoly, nextFrame } from './util.js';
import * as TX from './textures.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

/* --------- pomocný buffer geometrie --------- */
class Buf {
  constructor() { this.pos = []; this.nor = []; this.uv = []; this.col = []; }
  v(x, y, z, nx, ny, nz, u, w, c) {
    this.pos.push(x, y, z); this.nor.push(nx, ny, nz); this.uv.push(u, w); this.col.push(c.r, c.g, c.b);
  }
  tri(a, b, c, col, uvf) {
    // a,b,c = [x,y,z]; normála z vektorového součinu
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    for (const p of [a, b, c]) {
      const [u, w] = uvf(p);
      this.v(p[0], p[1], p[2], nx, ny, nz, u, w, col);
    }
  }
  /** Otočí ploché trojúhelníky tak, aby mířily nahoru. */
  faceUp() {
    const p = this.pos, u = this.uv;
    for (let i = 0; i < p.length; i += 9) {
      const ax = p[i + 3] - p[i], az = p[i + 5] - p[i + 2];
      const bx = p[i + 6] - p[i], bz = p[i + 8] - p[i + 2];
      if (az * bx - ax * bz < 0) {
        for (let k = 0; k < 3; k++) { const t = p[i + 3 + k]; p[i + 3 + k] = p[i + 6 + k]; p[i + 6 + k] = t; }
        const j = (i / 3) * 2;
        for (let k = 0; k < 2; k++) { const t = u[j + 2 + k]; u[j + 2 + k] = u[j + 4 + k]; u[j + 4 + k] = t; }
      }
    }
    return this;
  }
  /**
   * Položí plochu na terén: rozdělí dlouhé trojúhelníky (hrana > maxEdge) a k výšce přičte G(x, z).
   * Normály plochých částí se nastaví podle sklonu terénu.
   */
  drape(G, maxEdge = 8, faceNormals = false, tol = 0.04) {
    const P = this.pos, N = this.nor, U = this.uv, Cc = this.col;
    const out = new Buf();
    const m2 = maxEdge * maxEdge;
    const vert = (i) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2], N[i * 3], N[i * 3 + 1], N[i * 3 + 2], U[i * 2], U[i * 2 + 1], Cc[i * 3], Cc[i * 3 + 1], Cc[i * 3 + 2]];
    const mid = (a, b) => a.map((v, k) => (v + b[k]) / 2);
    const d2 = (a, b) => (a[0] - b[0]) ** 2 + (a[2] - b[2]) ** 2;
    // dělí se jen tam, kde se terén pod trojúhelníkem ohýbá (na rovině zůstane velký)
    const bend = (a, b, c) => {
      const ga = G(a[0], a[2]), gb = G(b[0], b[2]), gc = G(c[0], c[2]);
      const e = (p, q, gp, gq) => Math.abs(G((p[0] + q[0]) / 2, (p[2] + q[2]) / 2) - (gp + gq) / 2);
      const cx = (a[0] + b[0] + c[0]) / 3, cz = (a[2] + b[2] + c[2]) / 3;
      return Math.max(e(a, b, ga, gb), e(b, c, gb, gc), e(c, a, gc, ga), Math.abs(G(cx, cz) - (ga + gb + gc) / 3));
    };
    const emit = (a, b, c, depth) => {
      const ab = d2(a, b), bc = d2(b, c), ca = d2(c, a);
      const mx = Math.max(ab, bc, ca);
      if (mx > m2 && depth < 14 && (mx > 1600 || bend(a, b, c) > tol)) {
        if (mx === ab) { const m = mid(a, b); emit(a, m, c, depth + 1); emit(m, b, c, depth + 1); }
        else if (mx === bc) { const m = mid(b, c); emit(a, b, m, depth + 1); emit(a, m, c, depth + 1); }
        else { const m = mid(c, a); emit(a, b, m, depth + 1); emit(m, b, c, depth + 1); }
        return;
      }
      if (faceNormals) {
        const ys = [a, b, c].map((v) => v[1] + G(v[0], v[2]));
        const ux = b[0] - a[0], uy = ys[1] - ys[0], uz = b[2] - a[2], vx = c[0] - a[0], vy = ys[2] - ys[0], vz = c[2] - a[2];
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
        const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
        [a, b, c].forEach((v, k) => { out.pos.push(v[0], ys[k], v[2]); out.nor.push(nx, ny, nz); out.uv.push(v[6], v[7]); out.col.push(v[8], v[9], v[10]); });
        return;
      }
      for (const v of [a, b, c]) {
        const x = v[0], z = v[2];
        const y = v[1] + G(x, z);
        let nx = v[3], ny = v[4], nz = v[5];
        if (ny > 0.9) {
          const e = 1.5;
          nx = G(x - e, z) - G(x + e, z); nz = G(x, z - e) - G(x, z + e); ny = 2 * e;
          const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
        }
        out.pos.push(x, y, z); out.nor.push(nx, ny, nz); out.uv.push(v[6], v[7]); out.col.push(v[8], v[9], v[10]);
      }
    };
    for (let i = 0; i < P.length / 3; i += 3) emit(vert(i), vert(i + 1), vert(i + 2), 0);
    return out;
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeBoundingSphere();
    return g;
  }
}

const C = (hex) => new THREE.Color(hex);
/** Pořadí překrývajících se ploch na terénu (vyšší k = blíž kameře). */
function layer(m, k) {
  m.polygonOffset = true;
  m.polygonOffsetFactor = -k;
  m.polygonOffsetUnits = -k * 4;
  return m;
}
const PAL = {
  blockCore: ['#ecd08a', '#efe2c2', '#e3a98f', '#d4dcc6', '#ebbfa7', '#f3e8cd', '#d8c3a0', '#e9d7a8', '#cfd9dd', '#f0d6b5'].map(C),
  block: ['#ddd4c5', '#d2c4ad', '#e6dcc9', '#c8bba8', '#e2d2b4', '#d6d0c4'].map(C),
  panel: ['#dedbd2', '#d3d8da', '#e3d9c6', '#cdd3c8', '#e6cb92', '#b1c8d3', '#dbab95', '#c9d6b8'].map(C),
  house: ['#f1e8d6', '#e8d6b4', '#ddcbad', '#f3e5cc', '#d2c1a7', '#e9dfcf'].map(C),
  civic: ['#d9d4c9', '#c9b79d', '#b8684c', '#e2ddd2', '#a95b42', '#cfc6b5'].map(C),
  industrial: ['#c2bfb7', '#adaeaa', '#c8bdaa', '#b7b4ab'].map(C),
  church: ['#ebe2cd', '#ddd1b8'].map(C),
  tile: ['#9e4b33', '#a85c3d', '#8b402d', '#7d4b3b', '#94503a', '#5a5653'].map(C),
  flat: ['#8f8c86', '#7d7b76', '#9c978e', '#72716d', '#8a877f'].map(C),
};
const GREEN_COL = {
  grass: '#86a85c', meadow: '#93b062', park: '#7aa457', garden: '#80a85a', recreation_ground: '#86aa5c',
  pitch: '#6aa94f', forest: '#5a8a44', wood: '#5d8c46', cemetery: '#6f9154',
};

function ringArea(p) {
  let a = 0;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) a += p[j] * p[i + 1] - p[i] * p[j + 1];
  return Math.abs(a / 2);
}

function triangulate(p) {
  // 2D souřadnice (x, -z) = (x, sever) → CCW
  const pts = [];
  for (let i = 0; i < p.length; i += 2) pts.push(new THREE.Vector2(p[i], -p[i + 1]));
  try { return { pts, tris: THREE.ShapeUtils.triangulateShape(pts, []) }; } catch { return { pts, tris: [] }; }
}

/* ===================== BUDOVY ===================== */

/*
 * Dominanty: vzhled podle skutečnosti. Bez jména se hledají podle polohy (střed půdorysu ±6 m).
 * wall = barva zdí, roof = barva střechy, flat = plochá střecha (nahoře model), extra = doplněk.
 */
const COPPER = '#5f9c86', BRICK = '#a5583c';
const LANDMARKS = [
  { name: 'Katedrála Svatého Ducha', wall: '#a4553c', extra: 'cathedral' },
  // jezuitský kostel: okrové průčelí, zelené měděné báně (podle fotografií)
  { name: 'Nanebevzetí Panny Marie', small: true, wall: '#e3c06e', flat: true, extra: 'baroqueHelmet' },
  { name: 'Nanebevzetí Panny Marie', wall: '#e3c06e', roof: '#8a4a35' },
  // stará radnice: bílá, dvě věže s hodinami a tmavými báněmi
  { pt: [-60, -13], wall: '#efeeea', style: 'baroque', extra: 'townHall' },
  // Hotel Grand (Československé armády): šedá fasáda, tmavá mansarda
  { pt: [-185, -134], wall: '#b4b8bc', style: 'grunder', roof: '#4f5459' },
  // Společenský dům YMCA: cihla, zelená měděná kopule
  { pt: [-527, -109], wall: '#b05a42', style: 'brick', extra: 'dome' },
  // Adalbertinum: krémové, klasicistní
  { pt: [-75, -224], wall: '#e9dcae', style: 'grunder' },
  { name: 'Bývalá synagoga', wall: '#e6dcc4', flat: true, extra: 'dome' },
  { name: 'Muzeum východních Čech v Hradci Králové', wall: BRICK, roof: COPPER },
  // Hučák (secesní vodní elektrárna, 1909–12): krémová omítka s cihlou, břidlicové střechy, hodinová věž
  { at: [-438, 230], wall: '#e9dcc0', style: 'secession', roof: '#4f5459', rh: 13, extra: 'clockTower', label: 'Hučák' },
  // Kostel Božského srdce Páně (Dukelská): šedý beton, vysoká střední věž s křížem
  { name: 'Božské srdce Páně', wall: '#b1b0aa', style: 'civic', roof: '#8c4a3a', rh: 15, r: 'gabled', extra: 'concreteChurch' },
  // hlavní nádraží (podle fotek): krémová funkcionalistická budova, věž s hodinami a zeleným měděným zakončením
  { at: [-1510, -585], wall: '#e8dfc8', style: 'civic', flat: true, extra: 'stationTower', label: 'věž hlavního nádraží' },
  { at: [-1519, -587], wall: '#e6dcc4', style: 'civic', label: 'hlavní nádraží' },
  { name: 'sbor kněze Ambrože', wall: BRICK },
  // Nové Adalbertinum – bývalá jezuitská kolej (baroko), Velké náměstí 32
  { name: 'Nové Adalbertinum', style: 'baroque', wall: '#efe3c6', roof: '#9a4a33' },
  // Galerie moderního umění – secesní palác Záložního úvěrního ústavu (O. Polívka, 1912)
  { poi: 'Galerie moderního umění', style: 'secession', wall: '#e2cfae' },
  { name: 'Okresní soud', style: 'grunder' },
  { name: 'Krajský soud v Hradci Králové', style: 'grunder' },
  { at: [-654, 3], wall: BRICK, label: 'věž Ambrožova sboru' },
];
function landmarkOf(b) {
  for (const L of LANDMARKS) {
    if (L.poi || L.pt) { if (L.bid !== b.id) continue; return L; }
    if (L.name && b.n !== L.name) continue;
    if (L.small != null && L.small !== (b.maxx - b.minx < 14)) continue;
    if (L.at && Math.hypot(b.cx - L.at[0], b.cz - L.at[1]) > 6) continue;
    return L;
  }
  return null;
}

/** Nejmenší opsaný obdélník: střed, osa hřebene u (delší strana), kolmice v, poloviční rozměry. */
function obb(p) {
  const n = p.length / 2;
  let best = null;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    let ux = p[j * 2] - p[i * 2], uz = p[j * 2 + 1] - p[i * 2 + 1];
    const l = Math.hypot(ux, uz);
    if (l < 0.5) continue;
    ux /= l; uz /= l;
    let a0 = 1e9, a1 = -1e9, d0 = 1e9, d1 = -1e9;
    for (let k = 0; k < n; k++) {
      const x = p[k * 2], z = p[k * 2 + 1];
      const a = x * ux + z * uz, d = -x * uz + z * ux;
      if (a < a0) a0 = a; if (a > a1) a1 = a; if (d < d0) d0 = d; if (d > d1) d1 = d;
    }
    const area = (a1 - a0) * (d1 - d0);
    if (!best || area < best.area) best = { area, ux, uz, a0, a1, d0, d1 };
  }
  if (!best) return null;
  let { ux, uz } = best;
  let hl = (best.a1 - best.a0) / 2, hw = (best.d1 - best.d0) / 2;
  const am = (best.a1 + best.a0) / 2, dm = (best.d1 + best.d0) / 2;
  const cx = am * ux - dm * uz, cz = am * uz + dm * ux;
  let vx = -uz, vz = ux;
  if (hw > hl) { [hl, hw] = [hw, hl]; [ux, uz, vx, vz] = [vx, vz, ux, uz]; }
  return { cx, cz, ux, uz, vx, vz, hl, hw };
}

/** Douglas–Peucker pro uzavřený obrys (odstraní drobné zářezy, které dělaly zubaté střechy). */
function simplifyRing(p, tol) {
  const n = p.length / 2;
  if (n < 5) return p;
  const pts = [];
  for (let i = 0; i < n; i++) pts.push([p[i * 2], p[i * 2 + 1]]);
  const dp = (a, b, out) => {
    let md = 0, mi = -1;
    const [ax, az] = pts[a], [bx, bz] = pts[b % n];
    const dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz) || 1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((pts[i][0] - ax) * dz - (pts[i][1] - az) * dx) / l;
      if (d > md) { md = d; mi = i; }
    }
    if (md > tol && mi > 0) { dp(a, mi, out); dp(mi, b, out); } else out.push(a);
  };
  // rozdělit na dvě poloviny podle nejvzdálenějšího bodu od prvního
  let far = 0, fd = 0;
  for (let i = 1; i < n; i++) { const d = Math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]); if (d > fd) { fd = d; far = i; } }
  const idx = [];
  dp(0, far, idx); dp(far, n, idx);
  if (idx.length < 3) return p;
  const out = [];
  for (const i of idx) out.push(pts[i][0], pts[i][1]);
  return out;
}

/** Lineární rovina f = k·((x,z)−c)·dir + c0 jako [A, B, C]. */
const plane = (o, dx, dz, k, c0) => [k * dx, k * dz, c0 - k * (dx * o.cx + dz * o.cz)];
const evalP = (P, x, z) => P[0] * x + P[1] * z + P[2];

/** Ořízne polygon (x,z ploché pole) polorovinou A·x + B·z + C ≤ 0. */
function clipHalf(p, A, B, C) {
  const out = [];
  const n = p.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = p[i * 2], az = p[i * 2 + 1], bx = p[j * 2], bz = p[j * 2 + 1];
    const da = A * ax + B * az + C, db = A * bx + B * bz + C;
    if (da <= 0) out.push(ax, az);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
      const t = da / (da - db);
      out.push(ax + (bx - ax) * t, az + (bz - az) * t);
    }
  }
  return out;
}

/**
 * Střecha budovy jako sada rovin (výška nad okapem = min přes roviny).
 * Vrací null pro plochou střechu.
 */
function roofModel(b, core) {
  let shape = b.r;
  if (!shape) shape = b.k === 'house' || b.k === 'church' || (b.k === 'block' && core) ? 'gabled' : 'flat';
  if (shape === 'flat' || shape === 'onion' || shape === 'dome') return null;
  const o = obb(b.p);
  if (!o || o.hw < 1.2) return null;
  if (b.ro) { [o.ux, o.uz, o.vx, o.vz] = [o.vx, o.vz, o.ux, o.uz]; [o.hl, o.hw] = [o.hw, o.hl]; }
  const church = b.k === 'church';
  const pitch = church ? 1.5 : shape === 'skillion' ? 0.3 : 0.82; // tan sklonu
  // nepravidelný půdorys (L, U, s dvorem): střecha stoupá od každé stěny stejným sklonem → hřebeny po křídlech
  const area = ringArea(b.p);
  if ((shape === 'gabled' || shape === 'hipped') && !church && b.p.length > 8 && area / (4 * o.hl * o.hw) < 0.72) {
    let per = 0;
    for (let i = 0, j = b.p.length - 2; i < b.p.length; j = i, i += 2) per += Math.hypot(b.p[i] - b.p[j], b.p[i + 1] - b.p[j + 1]);
    const half = Math.min(7.5, Math.max(2, (area / per) * 1.15)); // poloviční šířka křídla (obrys bývá bez dvora → omezit)
    let srh = Math.min(7, half * pitch, b.rh * 0.42);
    if (b.rh - srh < 2.6) srh = b.rh - 2.6;
    if (srh < 0.9) return null;
    // křídla: hřeben v poloviční šířce křídla, dál střecha klesá (dvůr / vnitřek zůstane nízko)
    return { skel: true, planes: [], p: simplifyRing(b.p, 1.2), kk: srh / half, half, eave: b.h - srh, rh: srh, o };
  }
  let rh = b.rl ? b.rl * 2.7 + 0.4 : o.hw * pitch;
  if (shape === 'pyramidal') rh = Math.min(o.hw, o.hl) * pitch;
  if (shape === 'skillion') rh = o.hw * 2 * pitch;
  rh = Math.min(rh, church ? 16 : 10, b.rh * (church ? 0.6 : 0.45));
  // výška z katastru je i se střechou → okap níž
  const wall = b.rh - rh;
  if (wall < 2.3) rh = b.rh - 2.3;
  if (rh < 0.9) return null;
  const k = rh / o.hw;
  let planes;
  if (shape === 'skillion') planes = [plane(o, o.vx, o.vz, rh / (2 * o.hw), rh / 2)];
  else {
    planes = [plane(o, o.vx, o.vz, -k, rh), plane(o, o.vx, o.vz, k, rh)];
    if (shape === 'hipped' || shape === 'pyramidal') {
      const kh = shape === 'pyramidal' ? rh / o.hl : k;
      const c0 = shape === 'pyramidal' ? rh : k * o.hl;
      planes.push(plane(o, o.ux, o.uz, -kh, c0), plane(o, o.ux, o.uz, kh, c0));
    }
  }
  return { planes, eave: b.h - rh, rh, o };
}

function edgeDist(p, x, z) {
  let d = 1e9;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const ax = p[j], az = p[j + 1], bx = p[i], bz = p[i + 1];
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
    const ex = ax + dx * t - x, ez = az + dz * t - z;
    const e = ex * ex + ez * ez;
    if (e < d) d = e;
  }
  return Math.sqrt(d);
}
const roofF = (m, x, z) => {
  if (m.skel) { const d = edgeDist(m.p, x, z); return Math.max(0, m.rh - m.kk * Math.abs(d - m.half)); }
  let f = 1e9; for (const P of m.planes) { const v = evalP(P, x, z); if (v < f) f = v; } return Math.max(0, f);
};

/** Vzorkovač barev z ortofota (zmenšené kopie dílů). */
function orthoSampler(ortho, H) {
  if (!ortho) return null;
  const S = 768;
  const ctxs = ortho.map((t) => {
    try {
      const c = document.createElement('canvas');
      c.width = c.height = S;
      const g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(t.image, 0, 0, S, S);
      return g.getImageData(0, 0, S, S).data;
    } catch { return null; }
  });
  if (ctxs.some((c) => !c)) return null;
  return (x, z) => {
    const ci = x < 0 ? 0 : 1, cj = z < 0 ? 0 : 1;
    const d = ctxs[cj * 2 + ci];
    const u = (x - (-H + ci * H)) / H, v = (z - (-H + cj * H)) / H;
    const px = Math.max(0, Math.min(S - 1, Math.floor(u * S))), py = Math.max(0, Math.min(S - 1, Math.floor(v * S)));
    const o = (py * S + px) * 4;
    return [d[o], d[o + 1], d[o + 2]];
  };
}

/* ---------- styly fasád ---------- */
// výška patra a šířka okenní osy (m)
const STYLE_DIM = {
  baroque: [3.9, 3.6], grunder: [3.7, 3.3], secession: [3.6, 3.3], brick: [3.3, 3.0], functional: [3.1, 3.4],
  sorela: [3.0, 3.0], panel: [2.8, 3.0], panel2: [2.8, 3.0], house: [2.9, 3.2], house2: [2.9, 3.2],
  civic: [3.6, 3.6], glass: [3.6, 2.2], industrial: [5, 4], church: [6, 4.5],
};
const SP = (list) => list.map(C);
const STYLE_PAL = {
  baroque: SP(['#ecd08a', '#efe2c2', '#e3a98f', '#d4dcc6', '#ebbfa7', '#f3e8cd', '#e8c9a0', '#d9c6e0', '#cfd9dd', '#f0d6b5', '#e6d07c']),
  grunder: SP(['#e7dccb', '#dccfb8', '#efe4cf', '#d8c6a8', '#e9d6b6', '#d6d0c4', '#e3cdb8', '#cdd2c4']),
  secession: SP(['#efe0c0', '#e8d2b0', '#dfe2d0', '#ecd8c8', '#f2e6cf', '#d9d9c4']),
  brick: SP(['#a85a3e', '#9c4f35', '#b0634a', '#94503a', '#a65f48']),
  functional: SP(['#f4f2ee', '#ecebe6', '#efe9de', '#e4e6e6', '#f2ecdf']),
  sorela: SP(['#d8cdb8', '#cfc4ad', '#ddd3c0', '#c9c0ae', '#d6cbb2']),
  panel: SP(['#dedbd2', '#d3d8da', '#e3d9c6', '#cdd3c8', '#e6cb92', '#b1c8d3', '#dbab95', '#c9d6b8', '#e8d48f', '#b9cfa2']),
  panel2: SP(['#e3e0d8', '#c7d6de', '#e9d2a4', '#d6c3d8', '#cfe0c4', '#f0c9a4']),
  house: SP(['#f1e8d6', '#e8d6b4', '#ddcbad', '#f3e5cc', '#d2c1a7', '#e9dfcf', '#f4f1ea']),
  house2: SP(['#f4efe4', '#ecdcbc', '#e4d4c0', '#f0e6d2']),
  civic: SP(['#d9d4c9', '#c9b79d', '#e2ddd2', '#cfc6b5', '#d8d2c0']),
  glass: SP(['#ffffff', '#e8eef2', '#dfe6ea']),
  industrial: SP(['#c2bfb7', '#adaeaa', '#c8bdaa', '#b7b4ab']),
  church: SP(['#ebe2cd', '#ddd1b8']),
};
const pickW = (h, opts) => {
  let tot = 0;
  for (const k in opts) tot += opts[k];
  let r = h * tot;
  for (const k in opts) if ((r -= opts[k]) < 0) return k;
  return Object.keys(opts)[0];
};
/** Styl fasády podle druhu, roku stavby a čtvrti. */
function facadeStyle(b, core) {
  if (b.pair != null) return 'secession';
  const h = hash01(b.id * 17 + 5), y = b.yr;
  // Pražské předměstí (západně od Labe) – Gočárův „salon republiky“, meziválečná architektura
  const gocar = b.cx < -260 && b.cx > -1700 && Math.abs(b.cz) < 1100;
  if (b.k === 'church') return 'church';
  if (b.k === 'industrial') return 'industrial';
  if (b.k === 'house') return h < 0.5 ? 'house' : 'house2';
  if (b.k === 'panel') {
    if ((b.bt === 'office' || b.bt === 'commercial') && h < 0.5) return 'glass';
    return h < 0.55 ? 'panel' : 'panel2';
  }
  if (y && !(core && y >= 1918)) {
    if (y < 1800) return 'baroque';
    if (y < 1918) return h < 0.55 ? 'grunder' : 'secession';
    if (y < 1946) return h < 0.5 ? 'brick' : 'functional';
    if (y < 1960) return 'sorela';
    if (y < 1992) return b.k === 'civic' ? 'civic' : 'panel2';
    return h < 0.4 ? 'glass' : 'functional';
  }
  if (b.k === 'civic') {
    if (core) return pickW(h, { grunder: 4, baroque: 2, civic: 2 });
    if (gocar) return pickW(h, { brick: 5, functional: 3, civic: 2 });
    return pickW(h, { civic: 4, functional: 3, glass: 2, brick: 1 });
  }
  if (core) return pickW(h, { baroque: 4, grunder: 4, secession: 2 });
  if (gocar) return pickW(h, { functional: 4, brick: 3, grunder: 3, secession: 1 });
  return pickW(h, { grunder: 3, sorela: 3, functional: 2, secession: 1, panel2: 1 });
}
const HISTORIC = new Set(['baroque', 'grunder', 'secession', 'sorela', 'brick', 'civic']);

/** Prostorová římsa podél hrany (přední plocha, spodek, vršek). */
function trimBand(T, ax, az, bx, bz, nx, nz, y, hgt, d, col) {
  const len = Math.hypot(bx - ax, bz - az);
  const ex = ((bx - ax) / len) * d, ez = ((bz - az) / len) * d;
  const a = [ax - ex + nx * d, az - ez + nz * d], b = [bx + ex + nx * d, bz + ez + nz * d];
  const y0 = y - hgt, y1 = y;
  const dark = col.clone().multiplyScalar(0.72);
  T.v(a[0], y0, a[1], nx, 0, nz, 0, 0, col); T.v(b[0], y0, b[1], nx, 0, nz, 0, 0, col); T.v(b[0], y1, b[1], nx, 0, nz, 0, 0, col);
  T.v(a[0], y0, a[1], nx, 0, nz, 0, 0, col); T.v(b[0], y1, b[1], nx, 0, nz, 0, 0, col); T.v(a[0], y1, a[1], nx, 0, nz, 0, 0, col);
  T.v(ax, y0, az, 0, -1, 0, 0, 0, dark); T.v(b[0], y0, b[1], 0, -1, 0, 0, 0, dark); T.v(bx, y0, bz, 0, -1, 0, 0, 0, dark);
  T.v(ax, y0, az, 0, -1, 0, 0, 0, dark); T.v(a[0], y0, a[1], 0, -1, 0, 0, 0, dark); T.v(b[0], y0, b[1], 0, -1, 0, 0, 0, dark);
  T.v(ax, y1, az, 0, 1, 0, 0, 0, col); T.v(bx, y1, bz, 0, 1, 0, 0, 0, col); T.v(b[0], y1, b[1], 0, 1, 0, 0, 0, col);
  T.v(ax, y1, az, 0, 1, 0, 0, 0, col); T.v(b[0], y1, b[1], 0, 1, 0, 0, 0, col); T.v(a[0], y1, a[1], 0, 1, 0, 0, 0, col);
}

/** Kvádr (komín) do bufferu. */
function boxInto(T, x, z, w, y0, y1, col) {
  const h = w / 2;
  const P = [[x - h, z - h], [x + h, z - h], [x + h, z + h], [x - h, z + h]];
  for (let i = 0; i < 4; i++) {
    const a = P[i], b = P[(i + 1) % 4];
    const nx = (b[1] - a[1]) / w, nz = -(b[0] - a[0]) / w;
    T.v(a[0], y0, a[1], nx, 0, nz, 0, 0, col); T.v(b[0], y0, b[1], nx, 0, nz, 0, 0, col); T.v(b[0], y1, b[1], nx, 0, nz, 0, 0, col);
    T.v(a[0], y0, a[1], nx, 0, nz, 0, 0, col); T.v(b[0], y1, b[1], nx, 0, nz, 0, 0, col); T.v(a[0], y1, a[1], nx, 0, nz, 0, 0, col);
  }
  const top = col.clone().multiplyScalar(0.5);
  T.v(P[0][0], y1, P[0][1], 0, 1, 0, 0, 0, top); T.v(P[2][0], y1, P[2][1], 0, 1, 0, 0, 0, top); T.v(P[1][0], y1, P[1][1], 0, 1, 0, 0, 0, top);
  T.v(P[0][0], y1, P[0][1], 0, 1, 0, 0, 0, top); T.v(P[3][0], y1, P[3][1], 0, 1, 0, 0, 0, top); T.v(P[2][0], y1, P[2][1], 0, 1, 0, 0, 0, top);
}

/** Přístřešek zastávky / zastřešení: střecha na sloupcích, u zastávky prosklená zadní stěna. */
const SHELTER_ROOF = C('#8e959b'), SHELTER_POST = C('#3f464c'), SHELTER_GLASS = C('#7f9aaa');
function shelterInto(b, flats, trims) {
  const p = b.p, n = p.length / 2;
  const top = b.h, y0 = b.gmin - 0.3;
  // deska střechy
  const { pts, tris } = triangulate(p);
  for (const t of tris) {
    const q = t.map((k) => [pts[k].x, top, -pts[k].y]);
    flats.tri(q[0], q[2], q[1], SHELTER_ROOF, (v) => [v[0] / 6, v[2] / 6]);
    const u = t.map((k) => [pts[k].x, top - 0.18, -pts[k].y]);
    trims.tri(u[0], u[1], u[2], SHELTER_ROOF.clone().multiplyScalar(0.7), () => [0, 0]);
  }
  let longest = 0, li = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = p[i * 2], az = p[i * 2 + 1], bx = p[j * 2], bz = p[j * 2 + 1];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.05) continue;
    const nx = -(bz - az) / len, nz = (bx - ax) / len;
    trimBand(trims, ax, az, bx, bz, nx, nz, top, 0.18, 0.02, SHELTER_ROOF);
    if (len > longest) { longest = len; li = i; }
    if (n <= 10) boxInto(trims, ax, az, 0.14, y0, top - 0.1, SHELTER_POST);
  }
  // zastávka: zadní prosklená stěna podél nejdelší strany
  if (!b.lifted && longest > 2) {
    const j = (li + 1) % n;
    const ax = p[li * 2], az = p[li * 2 + 1], bx = p[j * 2], bz = p[j * 2 + 1];
    const nx = -(bz - az) / longest, nz = (bx - ax) / longest;
    const ya = b.g + 0.15, yb = top - 0.35;
    for (const [x0, z0, x1, z1] of [[ax, az, bx, bz]]) {
      trims.v(x0, ya, z0, nx, 0, nz, 0, 0, SHELTER_GLASS); trims.v(x1, ya, z1, nx, 0, nz, 0, 0, SHELTER_GLASS); trims.v(x1, yb, z1, nx, 0, nz, 0, 0, SHELTER_GLASS);
      trims.v(x0, ya, z0, nx, 0, nz, 0, 0, SHELTER_GLASS); trims.v(x1, yb, z1, nx, 0, nz, 0, 0, SHELTER_GLASS); trims.v(x0, yb, z0, nx, 0, nz, 0, 0, SHELTER_GLASS);
    }
    // lavička
    const mx = (ax + bx) / 2 - nx * 0.5, mz = (az + bz) / 2 - nz * 0.5;
    boxInto(trims, mx, mz, 0.45, b.g + 0.4, b.g + 0.48, C('#6b4a32'));
  }
}

/** Dvojice malých staveb u konce mostu (pavilony předmostí) mají být stejné. */
function pairBridgeheads(city) {
  const ends = [];
  for (const r of city.roads) if (r.b && r.n && r.drive) ends.push([r.p[0], r.p[1]], [r.p[r.p.length - 2], r.p[r.p.length - 1]]);
  for (const [ex, ez] of ends) {
    const near = [];
    city.bGrid.query(ex, ez, 28, (b) => {
      const w = b.maxx - b.minx, d = b.maxz - b.minz;
      if (w < 14 && d < 14 && Math.hypot(b.cx - ex, b.cz - ez) < 28 && !near.includes(b)) near.push(b);
    });
    if (near.length < 2) continue;
    near.sort((a, b) => Math.hypot(a.cx - ex, a.cz - ez) - Math.hypot(b.cx - ex, b.cz - ez));
    const [a, b] = near;
    const sa = (a.maxx - a.minx) * (a.maxz - a.minz), sb = (b.maxx - b.minx) * (b.maxz - b.minz);
    if (Math.abs(sa - sb) > Math.max(sa, sb) * 0.45) continue;
    const rh = Math.max(a.rh, b.rh);
    for (const o of [a, b]) {
      o.rh = rh; o.h = o.g + rh; o.r = 'flat'; o.pair = a.id;
      o.lv = rh > 5 ? Math.round(rh / 3.1) : 1;
    }
  }
}

function buildBuildings(city, tex, ortho, facades = null) {
  pairBridgeheads(city);
  // dominanty určené bodem zájmu (budova, ve které bod leží)
  for (const L of LANDMARKS) if (L.poi || L.pt) {
    const q = L.pt ? { x: L.pt[0], z: L.pt[1] } : city.poi.find((o) => o.n === L.poi);
    const b = q && city.buildingAt(q.x, q.z);
    L.bid = b ? b.id : -1;
  }
  // vzhled konkrétních domů podle fotografií (data/facades.json)
  for (const [x, z, c, st, arc] of facades?.b || []) {
    const b = city.buildingAt(x, z);
    if (b) b.fac = { c, st, arc: !!arc };
  }
  const walls = {}; const roofs = new Buf();
  const H = city.half;
  const oRoofs = ortho ? [0, 1, 2, 3].map(() => new Buf()) : null;
  const sample = orthoSampler(ortho, H);
  const white = new THREE.Color('#ffffff');
  const kinds = [...Object.keys(STYLE_DIM), 'shop', 'arcade'];
  // Velké náměstí – domy do náměstí mají podloubí
  const squares = city.plazas.filter((q) => (q.n === 'Velké náměstí' || q.n === 'Malé náměstí') && q.t === 'square');
  const facesSquare = (mx, mz, nx, nz) => squares.some((sq) => {
    if (mx < sq.minx - 8 || mx > sq.maxx + 8 || mz < sq.minz - 8 || mz > sq.maxz + 8) return false;
    return pointInPoly(mx + nx * 7, mz + nz * 7, sq.p) || pointInPoly(mx - nx * 7, mz - nz * 7, sq.p);
  });
  const facesStreet = (mx, mz, nx, nz) => !city.buildingAt(mx + nx * 3, mz + nz * 3) && !!city.nearestRoad(mx + nx * 4, mz + nz * 4, 6);
  for (const k of kinds) walls[k] = new Buf();
  const trims = new Buf();
  const flats = new Buf();
  const chimneyC = C('#8d5a46');
  const landmarks = [];
  const tmpC = new THREE.Color();

  for (const b of city.buildings) {
    if (b.n === 'Bílá Věž') { landmarks.push({ type: 'whiteTower', b }); continue; }
    if (b.k === 'shelter') { shelterInto(b, flats, trims); continue; }
    const LM = landmarkOf(b);
    if (LM?.flat) b.r = 'flat';
    if (LM?.r) b.r = LM.r;
    if (LM?.rh && !b.lmFixed) { b.rh = LM.rh; b.h = b.g + LM.rh; b.lmFixed = true; }
    if (LM?.extra) landmarks.push({ type: LM.extra, b });
    const p = b.p;
    const n = p.length / 2;
    const core = Math.hypot(b.cx, b.cz) < 480;
    const st = LM?.style || b.fac?.st || (LM?.extra === 'cathedral' ? 'church' : facadeStyle(b, core));
    const pal = STYLE_PAL[st];
    const wc = (LM?.wall ? C(LM.wall) : b.fac ? C(b.fac.c) : b.pair != null ? C('#ece4d2') : pal[Math.floor(hash01(b.id * 7 + 3) * pal.length)]).clone();
    if (b.pair == null && !b.fac && !LM?.wall) wc.offsetHSL(0, 0, (hash01(b.id * 13) - 0.5) * 0.06);
    const W = walls[st];
    const plinth = wc.clone().multiplyScalar(st === 'panel' || st === 'panel2' || st === 'industrial' ? 0.85 : 0.8);
    const base = plinth.clone().multiplyScalar(0.62);
    const wcTop = wc.clone().multiplyScalar(1.04);
    const gy = b.g;
    const roof = roofModel(b, core);
    b.roofM = roof; // pro chůzi po šikmé střeše
    const y0 = b.mh;
    const eave = roof ? roof.eave : b.h;
    const parapet = !roof && b.rh > 4 ? 0.55 : 0;
    const top = (x, z) => (roof ? eave + roofF(roof, x, z) : eave + parapet);
    // výška patra podle počtu podlaží z katastru, jinak podle stylu
    let [fh, bay] = STYLE_DIM[st];
    if (b.lv && b.lv > 0) fh = Math.max(2.7, Math.min(4.8, (eave - gy) / b.lv));
    const tile = fh * 4;
    // obchody v přízemí – historické a městské domy u ulic
    const shopP = core ? 0.7 : b.k === 'civic' ? 0.35 : 0.25;
    const INSTIT = new Set(['school', 'university', 'college', 'kindergarten', 'government', 'public', 'civic', 'hospital', 'church', 'cathedral', 'chapel', 'office', 'train_station']);
    const shops = b.pair == null && !LM && !b.n && b.k === 'block' && !INSTIT.has(b.bt) && !b.lifted && HISTORIC.has(st) && st !== 'civic' && eave - gy > fh * 2.2 && hash01(b.id * 31 + 7) < shopP
      && !!city.nearestRoad(b.cx, b.cz, Math.max(b.maxx - b.minx, b.maxz - b.minz) / 2 + 6, (r) => r.drive || r.t === 'pedestrian');
    const S = walls.shop;
    const shopC = wc.clone().lerp(white, 0.55);
    const ym = b.lifted ? y0 : Math.min(eave, gy + fh);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const ax = p[i * 2], az = p[i * 2 + 1], bx = p[j * 2], bz = p[j * 2 + 1];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.05) continue;
      const nx = -(bz - az) / len, nz = (bx - ax) / len;
      // okenní osy rozložené přesně na délku stěny
      const nb = Math.max(1, Math.round(len / bay));
      const uS = nb / 4 / len;
      if (!b.lifted) {
        // část pod terénem (svah) + přízemí
        if (gy - y0 > 0.05) {
          const v0 = (y0 - gy) / tile;
          W.v(ax, y0, az, nx, 0, nz, 0, v0, base); W.v(bx, y0, bz, nx, 0, nz, len * uS, v0, base); W.v(bx, gy, bz, nx, 0, nz, len * uS, 0, base);
          W.v(ax, y0, az, nx, 0, nz, 0, v0, base); W.v(bx, gy, bz, nx, 0, nz, len * uS, 0, base); W.v(ax, gy, az, nx, 0, nz, 0, 0, base);
        }
        const G0 = Math.min(gy, ym);
        const mx = (ax + bx) / 2, mz = (az + bz) / 2;
        // vnější normála: bod za stěnou nesmí být uvnitř budovy
        const out = pointInPoly(mx + nx * 0.6, mz + nz * 0.6, p) ? -1 : 1;
        const arcEdge = len > 3 && b.k !== 'church' && ((core && HISTORIC.has(st) && (!b.fac || b.fac.arc) && facesSquare(mx, mz, nx * out, nz * out))
          || (b.fac?.arc && facesStreet(mx, mz, nx * out, nz * out)));
        if (arcEdge) {
          const A = walls.arcade, vm = (ym - G0) / fh;
          A.v(ax, G0, az, nx, 0, nz, 0, 0, shopC); A.v(bx, G0, bz, nx, 0, nz, len * uS, 0, shopC); A.v(bx, ym, bz, nx, 0, nz, len * uS, vm, shopC);
          A.v(ax, G0, az, nx, 0, nz, 0, 0, shopC); A.v(bx, ym, bz, nx, 0, nz, len * uS, vm, shopC); A.v(ax, ym, az, nx, 0, nz, 0, vm, shopC);
        } else if (shops && len > 3) {
          const vm = (ym - G0) / fh;
          S.v(ax, G0, az, nx, 0, nz, 0, 0, shopC); S.v(bx, G0, bz, nx, 0, nz, len * uS, 0, shopC); S.v(bx, ym, bz, nx, 0, nz, len * uS, vm, shopC);
          S.v(ax, G0, az, nx, 0, nz, 0, 0, shopC); S.v(bx, ym, bz, nx, 0, nz, len * uS, vm, shopC); S.v(ax, ym, az, nx, 0, nz, 0, vm, shopC);
        } else {
          const v1 = (ym - gy) / tile;
          W.v(ax, G0, az, nx, 0, nz, 0, 0, plinth); W.v(bx, G0, bz, nx, 0, nz, len * uS, 0, plinth); W.v(bx, ym, bz, nx, 0, nz, len * uS, v1, plinth);
          W.v(ax, G0, az, nx, 0, nz, 0, 0, plinth); W.v(bx, ym, bz, nx, 0, nz, len * uS, v1, plinth); W.v(ax, ym, az, nx, 0, nz, 0, v1, plinth);
        }
      }
      // zlomy střechy podél hrany (štíty)
      const ts = [0, 1];
      if (roof) {
        const P = roof.planes;
        for (let q = 0; q < P.length; q++) for (let r = q + 1; r < P.length; r++) {
          const fa = evalP(P[q], ax, az) - evalP(P[r], ax, az), fb = evalP(P[q], bx, bz) - evalP(P[r], bx, bz);
          if ((fa < 0) !== (fb < 0) && fa !== fb) ts.push(fa / (fa - fb));
        }
        ts.sort((x, y) => x - y);
      }
      for (let s2 = 0; s2 < ts.length - 1; s2++) {
        const t0 = ts[s2], t1 = ts[s2 + 1];
        if (t1 - t0 < 1e-4) continue;
        const x0 = ax + (bx - ax) * t0, z0 = az + (bz - az) * t0, x1 = ax + (bx - ax) * t1, z1 = az + (bz - az) * t1;
        const h0 = top(x0, z0), h1 = top(x1, z1);
        if (h0 <= ym && h1 <= ym) continue;
        const ua = len * t0 * uS, ub = len * t1 * uS;
        // okna jen pod okapem; štít a atika jsou hladká omítka
        const e0 = Math.min(h0, eave), e1 = Math.min(h1, eave);
        if (e0 > ym || e1 > ym) {
          const vm = (ym - gy) / tile, va = (e0 - gy) / tile, vb = (e1 - gy) / tile;
          W.v(x0, ym, z0, nx, 0, nz, ua, vm, wc); W.v(x1, ym, z1, nx, 0, nz, ub, vm, wc); W.v(x1, e1, z1, nx, 0, nz, ub, vb, wcTop);
          W.v(x0, ym, z0, nx, 0, nz, ua, vm, wc); W.v(x1, e1, z1, nx, 0, nz, ub, vb, wcTop); W.v(x0, e0, z0, nx, 0, nz, ua, va, wcTop);
        }
        if (h0 > eave + 0.02 || h1 > eave + 0.02) {
          const gc = wcTop;
          const b0 = Math.max(ym, eave);
          trims.v(x0, b0, z0, nx, 0, nz, 0, 0, gc); trims.v(x1, b0, z1, nx, 0, nz, 0, 0, gc); trims.v(x1, Math.max(b0, h1), z1, nx, 0, nz, 0, 0, gc);
          trims.v(x0, b0, z0, nx, 0, nz, 0, 0, gc); trims.v(x1, Math.max(b0, h1), z1, nx, 0, nz, 0, 0, gc); trims.v(x0, Math.max(b0, h0), z0, nx, 0, nz, 0, 0, gc);
        }
      }
      // prostorové římsy: korunní pod střechou, kordonová nad přízemím
      if (HISTORIC.has(st) && len > 1.5 && eave - gy > 5) {
        const tc2 = wc.clone().lerp(white, 0.45);
        trimBand(trims, ax, az, bx, bz, nx, nz, eave, st === 'baroque' ? 0.75 : 0.55, st === 'baroque' ? 0.45 : 0.32, tc2);
        if (core && !b.lifted && ym < eave - 1) trimBand(trims, ax, az, bx, bz, nx, nz, ym + 0.12, 0.25, 0.14, tc2);
      }
    }
    // komíny na šikmých střechách domů a historické zástavby
    if (roof && roof.planes.length >= 2 && (b.k === 'house' || HISTORIC.has(st)) && hash01(b.id * 41) < 0.75) {
      const o = roof.o;
      const cnt = o.hl > 7 ? 2 : 1;
      for (let k = 0; k < cnt; k++) {
        const t = cnt === 1 ? (hash01(b.id) - 0.5) * 0.6 : k ? 0.45 : -0.45;
        const off = (hash01(b.id * 3 + k) - 0.5) * o.hw * 0.6;
        const x = o.cx + o.ux * o.hl * t + o.vx * off, z = o.cz + o.uz * o.hl * t + o.vz * off;
        const ry = eave + roofF(roof, x, z);
        boxInto(trims, x, z, 0.7, ry - 0.6, eave + roof.rh + 0.9, chimneyC);
      }
    }
    // střecha
    if (roof) {
      // skutečná barva krytiny z leteckého snímku (průměr z několika bodů)
      let tc = PAL.tile[Math.floor(hash01(b.id * 3 + 1) * PAL.tile.length)];
      if (sample) {
        let r = 0, g = 0, bl = 0, cnt = 0;
        for (let k = 0; k < n; k++) {
          for (const f of [0.35, 0.65]) {
            const [cr, cg, cb] = sample(b.cx + (p[k * 2] - b.cx) * f, b.cz + (p[k * 2 + 1] - b.cz) * f);
            r += cr; g += cg; bl += cb; cnt++;
          }
        }
        tmpC.setRGB(r / cnt / 255, g / cnt / 255, bl / cnt / 255, THREE.SRGBColorSpace);
        // ortofoto je bledší a šedší než skutečnost → vrátit sytost
        const hsl = {};
        tmpC.getHSL(hsl);
        tmpC.setHSL(hsl.h, Math.min(0.75, hsl.s * 1.9 + 0.06), Math.min(0.62, hsl.l * 1.15 + 0.03));
        tc = tc.clone().lerp(tmpC, 0.75);
      }
      if (LM?.roof) tc = C(LM.roof);
      if (roof.skel) {
        const tb = new Buf();
        const { pts, tris } = triangulate(p);
        for (const t of tris) {
          const qv = t.map((k) => [pts[k].x, eave, -pts[k].y]);
          tb.tri(qv[0], qv[2], qv[1], tc, (v) => [v[0] / 4, v[2] / 4]);
        }
        for (let i = 0; i < tb.nor.length; i += 3) { tb.nor[i] = 0; tb.nor[i + 1] = 1; tb.nor[i + 2] = 0; }
        const d = tb.faceUp().drape((x, z) => roofF(roof, x, z), 2.5, true, 0.05);
        for (const k of ['pos', 'nor', 'uv', 'col']) { const src = d[k], dst = roofs[k]; for (let i = 0; i < src.length; i++) dst.push(src[i]); }
      }
      const P = roof.planes;
      for (let q = 0; q < P.length; q++) {
        let reg = p;
        for (let r = 0; r < P.length && reg.length >= 6; r++) {
          if (r === q) continue;
          reg = clipHalf(reg, P[q][0] - P[r][0], P[q][1] - P[r][1], P[q][2] - P[r][2]);
        }
        if (reg.length < 6) continue;
        const gl = Math.hypot(P[q][0], P[q][1]) || 1;
        const gx = P[q][0] / gl, gz = P[q][1] / gl;
        const sl = Math.sqrt(1 + gl * gl);
        const uvf = (v) => [(v[0] * -gz + v[2] * gx) / 4, ((v[0] * gx + v[2] * gz) * sl) / 4];
        const shade = tc.clone().multiplyScalar(0.92 + 0.16 * hash01(q + b.id));
        const { pts, tris } = triangulate(reg);
        for (const t of tris) {
          const qv = t.map((k) => { const x = pts[k].x, z = -pts[k].y; return [x, eave + Math.max(0, evalP(P[q], x, z)), z]; });
          roofs.tri(qv[0], qv[2], qv[1], shade, uvf);
        }
      }
    } else {
      // plochá střecha: čistý povrch v barvě odečtené z ortofota (fotka na střeše byla rozmazaná a se šikmými fasádami)
      let fc = PAL.flat[Math.floor(hash01(b.id * 5 + 2) * PAL.flat.length)];
      if (sample) {
        let r = 0, g = 0, bl = 0, cnt = 0;
        for (let k = 0; k < n; k++) {
          const [cr, cg, cb] = sample(b.cx + (p[k * 2] - b.cx) * 0.4, b.cz + (p[k * 2 + 1] - b.cz) * 0.4);
          r += cr; g += cg; bl += cb; cnt++;
        }
        const [cr, cg, cb] = sample(b.cx, b.cz);
        r += cr * 2; g += cg * 2; bl += cb * 2; cnt += 2;
        tmpC.setRGB(r / cnt / 255, g / cnt / 255, bl / cnt / 255, THREE.SRGBColorSpace);
        const hsl = {};
        tmpC.getHSL(hsl);
        tmpC.setHSL(hsl.h, Math.min(0.25, hsl.s * 0.7), Math.max(0.28, Math.min(0.62, hsl.l * 1.2)));
        fc = tmpC.clone();
      }
      if (LM?.roof) fc = C(LM.roof);
      const { pts, tris } = triangulate(p);
      for (const t of tris) {
        const q = t.map((k) => [pts[k].x, eave + 0.05, -pts[k].y]);
        flats.tri(q[0], q[2], q[1], fc, (v) => [v[0] / 6, v[2] / 6]);
      }
    }
  }
  // oprava orientace střech (normála musí mířit nahoru)
  for (const RB of [roofs, flats, ...(oRoofs || [])]) {
    const rp = RB.pos, rn = RB.nor;
    for (let i = 0; i < rp.length; i += 9) {
      if (rn[i + 1] < 0) {
        for (let k = 0; k < 3; k++) {
          const t = rp[i + 3 + k]; rp[i + 3 + k] = rp[i + 6 + k]; rp[i + 6 + k] = t;
        }
        const uvI = (i / 3) * 2;
        const u = RB.uv;
        [u[uvI + 2], u[uvI + 4]] = [u[uvI + 4], u[uvI + 2]];
        [u[uvI + 3], u[uvI + 5]] = [u[uvI + 5], u[uvI + 3]];
        for (let k = 0; k < 9; k += 3) { rn[i + k] = -rn[i + k]; rn[i + k + 1] = -rn[i + k + 1]; rn[i + k + 2] = -rn[i + k + 2]; }
      }
    }
  }

  const group = new THREE.Group();
  const mats = {};
  for (const k of kinds) {
    if (!walls[k].pos.length) continue;
    const pbr = tex[k].pbr;
    const m = new THREE.MeshStandardMaterial({
      map: tex[k].map, emissiveMap: tex[k].emissive, emissive: new THREE.Color('#ffffff'), emissiveIntensity: 0,
      vertexColors: true, roughness: pbr ? 1 : 0.88, metalness: pbr ? 1 : 0, side: THREE.DoubleSide,
      roughnessMap: pbr, metalnessMap: pbr, envMapIntensity: 1.9,
      bumpMap: tex[k].map, bumpScale: k === 'shop' ? 0.35 : 2.6, // reliéf z kresby fasády: okna zapuštěná, římsy vystouplé
    });
    if (pbr) m.onBeforeCompile = (sh) => {
      // sklo: nezávisle na barvě fasády zrcadlí oblohu (světle modrošedý odraz)
      sh.fragmentShader = sh.fragmentShader.replace('#include <metalnessmap_fragment>',
        '#include <metalnessmap_fragment>\n\tdiffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.46, 0.52, 0.60 ), metalnessFactor );');
    };
    mats[k] = m;
    const mesh = new THREE.Mesh(walls[k].geometry(), m);
    mesh.castShadow = true; mesh.receiveShadow = true;
    group.add(mesh);
  }
  if (flats.pos.length) {
    const fm = new THREE.Mesh(flats.geometry(), new THREE.MeshStandardMaterial({ map: TX.grassTexture(), vertexColors: true, roughness: 0.95 }));
    fm.castShadow = true; fm.receiveShadow = true;
    group.add(fm);
  }
  if (trims.pos.length) {
    const tm = new THREE.Mesh(trims.geometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }));
    tm.castShadow = true; tm.receiveShadow = true;
    group.add(tm);
  }
  const roofT = TX.roofTexture();
  const roofMat = new THREE.MeshStandardMaterial({ map: roofT, bumpMap: roofT, bumpScale: 3, vertexColors: true, roughness: 0.8, side: THREE.DoubleSide });
  const rm = new THREE.Mesh(roofs.geometry(), roofMat);
  rm.castShadow = true; rm.receiveShadow = true;
  group.add(rm);
  if (oRoofs) oRoofs.forEach((RB, k) => {
    if (!RB.pos.length) return;
    const m = new THREE.Mesh(RB.geometry(), new THREE.MeshStandardMaterial({ map: ortho[k], vertexColors: true, roughness: 0.9 }));
    m.castShadow = true; m.receiveShadow = true;
    group.add(m);
  });
  return { group, mats, landmarks };
}

/* ===================== BÍLÁ VĚŽ ===================== */
function whiteTower(b) {
  const g = new THREE.Group();
  const w = Math.max(6, Math.min(b.maxx - b.minx, b.maxz - b.minz));
  // podle fotografií: šedohnědý pískovec, tmavá (břidlicová) báň s ochozem
  const stone = new THREE.MeshStandardMaterial({ color: '#b9a68f', roughness: 0.9 });
  const copper = new THREE.MeshStandardMaterial({ color: '#3d4447', roughness: 0.5, metalness: 0.3 });
  const dark = new THREE.MeshStandardMaterial({ color: '#2b2f33', roughness: 0.7 });
  const shaftH = 46;
  const shaft = new THREE.Mesh(new THREE.BoxGeometry(w, shaftH, w), stone);
  shaft.position.y = shaftH / 2;
  g.add(shaft);
  // římsy a okna
  for (const y of [14, 28, 40]) {
    const r = new THREE.Mesh(new THREE.BoxGeometry(w + 0.6, 0.6, w + 0.6), stone);
    r.position.y = y; g.add(r);
  }
  for (let s = 0; s < 4; s++) {
    for (const y of [20, 34, 43]) {
      const win = new THREE.Mesh(new THREE.BoxGeometry(1.1, y === 43 ? 3.4 : 2.2, 0.2), dark);
      const a = (s * Math.PI) / 2;
      win.position.set(Math.sin(a) * (w / 2 + 0.05), y, Math.cos(a) * (w / 2 + 0.05));
      win.rotation.y = a;
      g.add(win);
    }
  }
  // cibulová střecha (soustružený profil)
  const prof = [];
  const R = w * 0.72;
  const P = [[0.98, 0], [1.0, 0.8], [0.62, 2.2], [0.5, 3.0], [0.78, 5.0], [0.86, 6.4], [0.7, 8.0], [0.32, 9.6], [0.16, 10.4],
    [0.22, 11.2], [0.3, 12.0], [0.24, 13.0], [0.1, 13.8], [0.06, 16.5], [0.0, 17.5]];
  for (const [r, y] of P) prof.push(new THREE.Vector2(r * R, y));
  const onion = new THREE.Mesh(new THREE.LatheGeometry(prof, 4 * 6), copper);
  onion.rotation.y = Math.PI / 4;
  onion.scale.set(1, 1.25, 1);
  onion.position.y = shaftH;
  g.add(onion);
  // ochoz
  const rail = new THREE.Mesh(new THREE.BoxGeometry(w + 1.2, 0.9, w + 1.2), copper);
  rail.position.y = shaftH + 0.4;
  g.add(rail);
  const cross = new THREE.Mesh(new THREE.BoxGeometry(0.15, 1.6, 0.15), new THREE.MeshStandardMaterial({ color: '#d8b04a', metalness: 0.8, roughness: 0.3 }));
  cross.position.y = shaftH + 17.5 * 1.25 + 0.6;
  g.add(cross);
  // ciferníky pod ochozem
  const cm = new THREE.MeshStandardMaterial({ map: clockTexture(), transparent: true, roughness: 0.5 });
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2;
    const c = new THREE.Mesh(new THREE.CircleGeometry(w * 0.26, 32), cm);
    c.position.set(Math.sin(a) * (w / 2 + 0.08), 37.5, Math.cos(a) * (w / 2 + 0.08));
    c.rotation.y = a;
    g.add(c);
  }
  g.position.set(b.cx, b.g, b.cz);
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

/* ===================== KATEDRÁLA SV. DUCHA ===================== */
// gotické cihlové trojlodí; dvě věže s jehlancovými střechami na západním průčelí
function cathedralTowers(b) {
  const o = obb(b.p);
  if (!o) return null;
  const g = new THREE.Group();
  const brick = new THREE.MeshStandardMaterial({ color: '#a85a3e', roughness: 0.92 });
  const stone = new THREE.MeshStandardMaterial({ color: '#d8cfbf', roughness: 0.85 });
  const slate = new THREE.MeshStandardMaterial({ color: '#3f4448', roughness: 0.6, metalness: 0.2 });
  const dark = new THREE.MeshStandardMaterial({ color: '#25282b', roughness: 0.7 });
  // západní konec podélné osy
  const s = o.ux < 0 ? 1 : -1;
  const ex = o.cx + o.ux * o.hl * s, ez = o.cz + o.uz * o.hl * s;
  const w = Math.min(6, o.hw * 0.6);
  const shaft = 31;
  for (const side of [-1, 1]) {
    const t = new THREE.Group();
    const tx = ex - o.ux * s * (w / 2) + o.vx * side * (o.hw - w / 2), tz = ez - o.uz * s * (w / 2) + o.vz * side * (o.hw - w / 2);
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, shaft, w), brick);
    body.position.y = shaft / 2;
    t.add(body);
    for (const y of [10, 20, shaft - 0.3]) {
      const r = new THREE.Mesh(new THREE.BoxGeometry(w + 0.5, 0.5, w + 0.5), stone);
      r.position.y = y; t.add(r);
    }
    // gotická okna
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2;
      for (const y of [15, 25]) {
        const win = new THREE.Mesh(new THREE.BoxGeometry(1.2, y === 25 ? 4.2 : 3, 0.2), dark);
        win.position.set(Math.sin(a) * (w / 2 + 0.05), y, Math.cos(a) * (w / 2 + 0.05));
        win.rotation.y = a;
        t.add(win);
      }
    }
    // jehlan (osmiboký) s věžičkami v rozích
    const spire = new THREE.Mesh(new THREE.ConeGeometry(w * 0.62, 17, 8), slate);
    spire.position.y = shaft + 8.5;
    spire.rotation.y = Math.PI / 8;
    t.add(spire);
    for (const [cx, cz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const p = new THREE.Mesh(new THREE.ConeGeometry(0.45, 3.2, 6), slate);
      p.position.set(cx * (w / 2 - 0.3), shaft + 1.6, cz * (w / 2 - 0.3));
      t.add(p);
    }
    const cross = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.4, 0.14), new THREE.MeshStandardMaterial({ color: '#d8b04a', metalness: 0.8, roughness: 0.3 }));
    cross.position.y = shaft + 17.6;
    t.add(cross);
    t.position.set(tx, b.g - 0.5, tz);
    t.rotation.y = Math.atan2(o.ux, o.uz);
    g.add(t);
  }
  // opěrné pilíře a lomená okna podél lodi
  const nave = Math.max(4, b.rh - 6);
  for (const side of [-1, 1]) {
    const cnt = Math.max(3, Math.floor((o.hl * 2 - w) / 6));
    for (let k = 0; k < cnt; k++) {
      const t = -o.hl + w + 3 + k * ((o.hl * 2 - w - 6) / Math.max(1, cnt - 1));
      const along = -s * t;
      const px = o.cx + o.ux * along + o.vx * side * (o.hw + 0.6), pz = o.cz + o.uz * along + o.vz * side * (o.hw + 0.6);
      const bt = new THREE.Mesh(new THREE.BoxGeometry(1.2, nave, 1.0), brick);
      bt.position.set(px, b.g + nave / 2 - 0.5, pz);
      bt.rotation.y = Math.atan2(o.ux, o.uz);
      const capB = new THREE.Mesh(new THREE.ConeGeometry(0.75, 1.6, 4), stone);
      capB.position.set(px, b.g + nave + 0.3, pz);
      capB.rotation.y = Math.atan2(o.ux, o.uz) + Math.PI / 4;
      g.add(bt, capB);
      if (k < cnt - 1) {
        const mid = along - s * ((o.hl * 2 - w - 6) / Math.max(1, cnt - 1)) / 2;
        const wx = o.cx + o.ux * mid + o.vx * side * (o.hw + 0.06), wz = o.cz + o.uz * mid + o.vz * side * (o.hw + 0.06);
        const shape = new THREE.Shape();
        shape.moveTo(-0.9, 0); shape.lineTo(0.9, 0); shape.lineTo(0.9, nave * 0.55); shape.quadraticCurveTo(0.9, nave * 0.68, 0, nave * 0.75);
        shape.quadraticCurveTo(-0.9, nave * 0.68, -0.9, nave * 0.55); shape.closePath();
        const win = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshStandardMaterial({ color: '#2b3340', roughness: 0.3, metalness: 0.3, side: THREE.DoubleSide }));
        win.position.set(wx, b.g + 2.5, wz);
        win.rotation.y = Math.atan2(o.vx * side, o.vz * side);
        g.add(win);
      }
    }
  }
  // rozeta na západním průčelí mezi věžemi
  const rose = new THREE.Mesh(new THREE.CircleGeometry(2.2, 24), new THREE.MeshStandardMaterial({ color: '#33405a', roughness: 0.3, metalness: 0.3, side: THREE.DoubleSide }));
  rose.position.set(ex + o.ux * s * 0.08, b.g + 14, ez + o.uz * s * 0.08);
  rose.rotation.y = Math.atan2(o.ux * s, o.uz * s);
  const roseR = new THREE.Mesh(new THREE.TorusGeometry(2.25, 0.2, 6, 24), stone);
  roseR.position.copy(rose.position); roseR.rotation.y = rose.rotation.y;
  g.add(rose, roseR);
  g.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
  return g;
}

/* ===================== DALŠÍ DOMINANTY ===================== */
const lmMat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, ...o });

/** Barokní báň s lucernou (věže kostela Nanebevzetí P. Marie). */
function baroqueHelmet(b) {
  const w = Math.min(b.maxx - b.minx, b.maxz - b.minz);
  const R = w * 0.5;
  const dark = lmMat(COPPER, { metalness: 0.3, roughness: 0.5 });
  const g = new THREE.Group();
  const prof = [[1.0, 0], [0.98, 0.5], [0.62, 1.6], [0.55, 2.2], [0.78, 3.4], [0.8, 4.2], [0.55, 5.2], [0.3, 5.8],
    [0.3, 7.4], [0.36, 7.6], [0.2, 8.4], [0.12, 9.2], [0.06, 11.0], [0, 11.6]].map(([r, y]) => new THREE.Vector2(r * R, y * (w / 8)));
  const helm = new THREE.Mesh(new THREE.LatheGeometry(prof, 16), dark);
  g.add(helm);
  // římsa a otvory lucerny
  const cor = new THREE.Mesh(new THREE.BoxGeometry(w + 0.6, 0.5, w + 0.6), lmMat('#e3d9c4'));
  cor.position.y = 0.1;
  g.add(cor);
  const cross = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.3, 0.12), lmMat('#d8b04a', { metalness: 0.8, roughness: 0.3 }));
  cross.position.y = 11.6 * (w / 8) + 0.6;
  g.add(cross);
  g.position.set(b.cx, b.h, b.cz);
  return g;
}

/** Kupole na tamburu (bývalá synagoga). */
function domeOn(b) {
  const w = Math.min(b.maxx - b.minx, b.maxz - b.minz);
  const r = w * 0.3;
  const copper = lmMat(COPPER, { metalness: 0.3, roughness: 0.5 });
  const g = new THREE.Group();
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 3.2, 24), lmMat('#e6dcc4', { roughness: 0.85 }));
  drum.position.y = 1.6;
  const dome = new THREE.Mesh(new THREE.SphereGeometry(r * 1.05, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), copper);
  dome.position.y = 3.2;
  dome.scale.y = 1.15;
  const lantern = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.8, 2, 10), copper);
  lantern.position.y = 3.2 + r * 1.2 + 0.8;
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.9, 1.4, 10), copper);
  cap.position.y = lantern.position.y + 1.7;
  g.add(drum, dome, lantern, cap);
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    const win = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.8, 0.1), lmMat('#2a2f36'));
    win.position.set(Math.sin(a) * (r + 0.02), 1.7, Math.cos(a) * (r + 0.02));
    win.rotation.y = a;
    g.add(win);
  }
  g.position.set(b.cx, b.h, b.cz);
  return g;
}

/** Hodiny na všech stranách věže (hlavní nádraží). */
function clockFaces(b) {
  const o = obb(b.p);
  const g = new THREE.Group();
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const x = cv.getContext('2d');
  x.fillStyle = '#f4f1e8'; x.beginPath(); x.arc(64, 64, 62, 0, 7); x.fill();
  x.strokeStyle = '#222'; x.lineWidth = 6; x.stroke();
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    x.fillStyle = '#222';
    x.fillRect(64 + Math.sin(a) * 48 - 3, 64 - Math.cos(a) * 48 - 7, 6, 14);
  }
  x.lineCap = 'round';
  x.lineWidth = 7; x.beginPath(); x.moveTo(64, 64); x.lineTo(64 + 26, 64 - 15); x.stroke();
  x.lineWidth = 4; x.beginPath(); x.moveTo(64, 64); x.lineTo(64, 18); x.stroke();
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.5, emissive: '#fff4d8', emissiveMap: tex, emissiveIntensity: 0.15 });
  const rad = Math.min(o.hw, o.hl) * 0.75;
  for (const [dx, dz, half] of [[o.ux, o.uz, o.hl], [-o.ux, -o.uz, o.hl], [o.vx, o.vz, o.hw], [-o.vx, -o.vz, o.hw]]) {
    const c = new THREE.Mesh(new THREE.CircleGeometry(rad, 32), m);
    c.position.set(o.cx + dx * (half + 0.06), b.h - rad - 1.2, o.cz + dz * (half + 0.06));
    c.rotation.y = Math.atan2(dx, dz);
    g.add(c);
  }
  return g;
}

/** Ciferník (sdílená textura). */
let _clockTex = null;
function clockTexture() {
  if (_clockTex) return _clockTex;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const x = cv.getContext('2d');
  x.fillStyle = '#f4f1e8'; x.beginPath(); x.arc(64, 64, 62, 0, 7); x.fill();
  x.strokeStyle = '#c8a24a'; x.lineWidth = 6; x.stroke();
  x.fillStyle = '#222';
  for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2; x.fillRect(64 + Math.sin(a) * 48 - 3, 64 - Math.cos(a) * 48 - 7, 6, 14); }
  x.strokeStyle = '#222'; x.lineCap = 'round';
  x.lineWidth = 7; x.beginPath(); x.moveTo(64, 64); x.lineTo(90, 49); x.stroke();
  x.lineWidth = 4; x.beginPath(); x.moveTo(64, 64); x.lineTo(64, 18); x.stroke();
  _clockTex = new THREE.CanvasTexture(cv);
  _clockTex.colorSpace = THREE.SRGBColorSpace;
  return _clockTex;
}

/** Mariánský (morový) sloup – podstavec s balustrádou, sloup, pozlacená socha. */
function marianColumn(x, z, y) {
  const g = new THREE.Group();
  const stone = lmMat('#d9cfbd', { roughness: 0.9 });
  const gold = lmMat('#d6ad4a', { metalness: 0.85, roughness: 0.3 });
  const step = (w, h, yy) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), stone); m.position.y = yy + h / 2; g.add(m); };
  step(9, 0.4, 0); step(8, 0.4, 0.4); step(7.2, 0.9, 0.8);
  // balustráda
  for (let k = 0; k < 4; k++) {
    for (let t = -3; t <= 3; t++) {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.13, 0.75, 6), stone);
      const a = (k * Math.PI) / 2;
      b.position.set(Math.cos(a) * 3.4 + Math.sin(a) * t * 0.9 * (k % 2 ? 1 : 0) - (k % 2 ? 0 : 0), 2.05, Math.sin(a) * 3.4 + (k % 2 ? 0 : t * 0.9));
      if (k % 2) b.position.set(Math.cos(a) * 3.4 + t * 0.9, 2.05, Math.sin(a) * 3.4);
      g.add(b);
    }
  }
  // sochy světců v rozích
  for (const [cx, cz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const ped = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.2, 0.9), stone);
    ped.position.set(cx * 2.6, 2.3, cz * 2.6);
    const fig = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 1.0, 4, 8), stone);
    fig.position.set(cx * 2.6, 3.5, cz * 2.6);
    g.add(ped, fig);
  }
  const base = new THREE.Mesh(new THREE.BoxGeometry(2.4, 3.2, 2.4), stone);
  base.position.y = 1.7 + 1.6;
  const col = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.55, 8.5, 14), stone);
  col.position.y = 4.9 + 4.25;
  const cap = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.5, 1.4), stone);
  cap.position.y = 13.65;
  const statue = new THREE.Mesh(new THREE.CapsuleGeometry(0.4, 1.4, 4, 10), gold);
  statue.position.y = 14.9;
  const halo = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.05, 6, 20), gold);
  halo.position.y = 16.1;
  g.add(base, col, cap, statue, halo);
  g.position.set(x, y, z);
  return g;
}

/** Pomník: podstavec a bronzová postava. */
function statueOn(x, z, y, tall = 3) {
  const g = new THREE.Group();
  const ped = new THREE.Mesh(new THREE.BoxGeometry(1.8, tall, 1.8), lmMat('#8f8a83', { roughness: 0.9 }));
  ped.position.y = tall / 2;
  const bronze = lmMat('#3f5a4c', { metalness: 0.6, roughness: 0.45 });
  const fig = new THREE.Mesh(new THREE.CapsuleGeometry(0.42, 1.5, 4, 10), bronze);
  fig.position.y = tall + 1.2;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 10), bronze);
  head.position.y = tall + 2.3;
  g.add(ped, fig, head);
  g.position.set(x, y, z);
  return g;
}

/** Kašna: kamenná nádrž s vodou a středovým sloupkem. */
function fountain(x, z, y) {
  const g = new THREE.Group();
  const stone = lmMat('#cfc6b6', { roughness: 0.9 });
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(4, 4.2, 0.7, 24, 1, true), stone);
  rim.position.y = 0.35;
  const water = new THREE.Mesh(new THREE.CircleGeometry(3.9, 24), lmMat('#5a8ea6', { roughness: 0.1, metalness: 0.3 }));
  water.rotation.x = -Math.PI / 2; water.position.y = 0.5;
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.5, 2.4, 10), stone);
  post.position.y = 1.2;
  const bowl = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 0.4, 0.4, 16), stone);
  bowl.position.y = 2.4;
  g.add(rim, water, post, bowl);
  g.position.set(x, y, z);
  return g;
}

/** Věž hlavního nádraží: hodiny + zelené měděné zakončení s lucernou. */
function stationTower(b) {
  const g = clockFaces(b);
  const o = obb(b.p);
  const copper = lmMat(COPPER, { metalness: 0.3, roughness: 0.5 });
  const cap = new THREE.Mesh(new THREE.BoxGeometry(o.hw * 2 - 0.6, 3, o.hl * 2 - 0.6), copper);
  cap.position.set(o.cx, b.h + 1.5, o.cz);
  cap.rotation.y = Math.atan2(o.vx, o.vz);
  const lan = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.6, 2.4, 8), copper);
  lan.position.set(o.cx, b.h + 4.2, o.cz);
  g.add(cap, lan);
  return g;
}

/** Hodinová věž na nároží (Hučák): cihlový dřík, krémové patro s hodinami, břidlicová helmice. */
function clockTower(b) {
  const g = new THREE.Group();
  // nároží nejblíž lávce přes jez
  let best = 0, bd = 1e9;
  for (let i = 0; i < b.p.length; i += 2) { const d = Math.hypot(b.p[i] + 485, b.p[i + 1] - 234); if (d < bd) { bd = d; best = i; } }
  const cx = b.p[best] + (b.cx - b.p[best]) * 0.12, cz = b.p[best + 1] + (b.cz - b.p[best + 1]) * 0.12;
  const w = 5, hgt = b.rh + 12;
  const brick = lmMat('#b45a3e', { roughness: 0.9 });
  const plaster = lmMat('#ece2cc', { roughness: 0.85 });
  const slate = lmMat('#3f4448', { roughness: 0.55, metalness: 0.2 });
  const shaft = new THREE.Mesh(new THREE.BoxGeometry(w, hgt - 4, w), brick);
  shaft.position.y = (hgt - 4) / 2;
  const top = new THREE.Mesh(new THREE.BoxGeometry(w + 0.4, 4, w + 0.4), plaster);
  top.position.y = hgt - 2;
  const roof = new THREE.Mesh(new THREE.ConeGeometry(w * 0.78, 5.5, 4), slate);
  roof.position.y = hgt + 2.75; roof.rotation.y = Math.PI / 4;
  const lantern = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.45, 1.6, 8), slate);
  lantern.position.y = hgt + 5.8;
  g.add(shaft, top, roof, lantern);
  const cm = new THREE.MeshStandardMaterial({ map: clockTexture(), transparent: true, roughness: 0.5 });
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2;
    const c = new THREE.Mesh(new THREE.CircleGeometry(1.5, 24), cm);
    c.position.set(Math.sin(a) * (w / 2 + 0.25), hgt - 2, Math.cos(a) * (w / 2 + 0.25));
    c.rotation.y = a;
    g.add(c);
  }
  g.position.set(cx, b.g - 0.3, cz);
  return g;
}

/** Betonový kostel (Božské srdce Páně): střední věž s křížem a dva boční pylony na průčelí. */
function concreteChurch(b) {
  const o = obb(b.p);
  if (!o) return null;
  const g = new THREE.Group();
  const conc = lmMat('#aeada7', { roughness: 0.95 });
  const dark = lmMat('#3a3f45', { roughness: 0.6 });
  // průčelí = kratší strana obrácená k Dukelské třídě (na sever, tj. −z)
  const s = o.uz > 0 ? -1 : 1;
  const fx = o.cx + o.ux * s * o.hl, fz = o.cz + o.uz * s * o.hl;
  const add = (w, d, h, x, z, mat = conc) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, b.g - 0.3 + h / 2, z);
    m.rotation.y = Math.atan2(o.ux, o.uz);
    g.add(m);
    return m;
  };
  const tw = 6, th = 38;
  add(tw, tw, th, fx - o.ux * s * (tw / 2 - 1), fz - o.uz * s * (tw / 2 - 1));
  // úzké okno ve věži a kříž
  add(1.2, tw + 0.2, th * 0.55, fx - o.ux * s * (tw / 2 - 1), fz - o.uz * s * (tw / 2 - 1), dark).position.y = b.g + th * 0.45;
  const cross1 = add(0.5, 0.5, 5, fx - o.ux * s * (tw / 2 - 1), fz - o.uz * s * (tw / 2 - 1));
  cross1.position.y = b.g + th + 2.5;
  const cross2 = add(2.6, 0.5, 0.5, fx - o.ux * s * (tw / 2 - 1), fz - o.uz * s * (tw / 2 - 1));
  cross2.position.y = b.g + th + 3.5;
  for (const sd of [-1, 1]) {
    const px = fx - o.ux * s * 2 + o.vx * sd * (o.hw - 2), pz = fz - o.uz * s * 2 + o.vz * sd * (o.hw - 2);
    add(4, 4, b.rh + 5, px, pz);
  }
  return g;
}

/** Stará radnice: dvě věže s hodinami a tmavými báněmi na průčelí do náměstí. */
function townHall(b) {
  const o = obb(b.p);
  if (!o) return null;
  const g = new THREE.Group();
  const white = lmMat('#efeeea', { roughness: 0.85 });
  const dark = lmMat('#33393c', { metalness: 0.3, roughness: 0.5 });
  // průčelí = delší strana obrácená k morovému sloupu
  const toC = [40 - o.cx, -6 - o.cz];
  const side = toC[0] * o.vx + toC[1] * o.vz > 0 ? 1 : -1;
  const fx = o.cx + o.vx * side * (o.hw - 1.8), fz = o.cz + o.vz * side * (o.hw - 1.8);
  const w = 3.6, top = b.rh + 9;
  const cm = new THREE.MeshStandardMaterial({ map: clockTexture(), transparent: true, roughness: 0.5 });
  for (const e of [-1, 1]) {
    const t = new THREE.Group();
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(w, top, w), white);
    shaft.position.y = top / 2;
    const cor = new THREE.Mesh(new THREE.BoxGeometry(w + 0.5, 0.4, w + 0.5), white);
    cor.position.y = top;
    const prof = [[1, 0], [0.95, 0.4], [0.55, 1.4], [0.62, 2.2], [0.45, 2.9], [0.2, 3.3], [0.22, 4.4], [0.1, 4.9], [0.03, 6.2], [0, 6.6]]
      .map(([r, y]) => new THREE.Vector2(r * w * 0.62, y));
    const helm = new THREE.Mesh(new THREE.LatheGeometry(prof, 12), dark);
    helm.position.y = top + 0.2;
    t.add(shaft, cor, helm);
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2;
      const c = new THREE.Mesh(new THREE.CircleGeometry(w * 0.32, 24), cm);
      c.position.set(Math.sin(a) * (w / 2 + 0.05), top - 2.2, Math.cos(a) * (w / 2 + 0.05));
      c.rotation.y = a;
      t.add(c);
    }
    const along = e * (o.hl - w / 2 - 0.6);
    t.position.set(fx + o.ux * along, b.g - 0.3, fz + o.uz * along);
    t.rotation.y = Math.atan2(o.ux, o.uz);
    g.add(t);
  }
  return g;
}

/* ===================== PLOCHY (zeleň, voda) ===================== */
function polyMesh(list, colorOf, y, uvScale, G = null) {
  const buf = new Buf();
  for (const o of list) {
    const { pts, tris } = triangulate(o.p);
    const col = colorOf(o);
    for (const t of tris) {
      const q = t.map((k) => [pts[k].x, y, -pts[k].y]);
      buf.tri(q[0], q[2], q[1], col, (v) => [v[0] / uvScale, v[2] / uvScale]);
    }
  }
  // normály nahoru bez ohledu na orientaci
  for (let i = 0; i < buf.nor.length; i += 3) { buf.nor[i] = 0; buf.nor[i + 1] = 1; buf.nor[i + 2] = 0; }
  buf.faceUp();
  return (G ? buf.drape(G) : buf).geometry();
}

/* ===================== PÁSY (silnice, řeky) ===================== */
function ribbon(buf, p, w, y, col, vScale, uv = true) {
  const n = p.length / 2;
  if (n < 2) return;
  const Y = typeof y === 'number' ? () => y : (i) => y[i];
  const hw = w / 2;
  const L = [], R = [];
  let dist = 0;
  const ds = [0];
  for (let i = 0; i < n; i++) {
    const px = p[i * 2], pz = p[i * 2 + 1];
    let tx, tz;
    if (i === 0) { tx = p[2] - px; tz = p[3] - pz; }
    else if (i === n - 1) { tx = px - p[i * 2 - 2]; tz = pz - p[i * 2 - 1]; }
    else {
      const ax = px - p[i * 2 - 2], az = pz - p[i * 2 - 1];
      const bx = p[i * 2 + 2] - px, bz = p[i * 2 + 3] - pz;
      const la = Math.hypot(ax, az) || 1, lb = Math.hypot(bx, bz) || 1;
      tx = ax / la + bx / lb; tz = az / la + bz / lb;
    }
    const tl = Math.hypot(tx, tz) || 1;
    tx /= tl; tz /= tl;
    let nx = -tz, nz = tx;
    let scale = 1;
    if (i > 0 && i < n - 1) {
      const ax = px - p[i * 2 - 2], az = pz - p[i * 2 - 1];
      const la = Math.hypot(ax, az) || 1;
      const dot = (-az / la) * nx + (ax / la) * nz;
      scale = Math.min(2.2, 1 / Math.max(0.35, Math.abs(dot)));
    }
    L.push([px + nx * hw * scale, pz + nz * hw * scale]);
    R.push([px - nx * hw * scale, pz - nz * hw * scale]);
    if (i > 0) { dist += Math.hypot(px - p[i * 2 - 2], pz - p[i * 2 - 1]); ds.push(dist); }
  }
  for (let i = 0; i < n - 1; i++) {
    const v0 = ds[i] / vScale, v1 = ds[i + 1] / vScale;
    const a = L[i], b = R[i], c = R[i + 1], d = L[i + 1];
    const y0 = Y(i), y1 = Y(i + 1);
    buf.v(a[0], y0, a[1], 0, 1, 0, 0, v0, col); buf.v(b[0], y0, b[1], 0, 1, 0, 1, v0, col); buf.v(c[0], y1, c[1], 0, 1, 0, 1, v1, col);
    buf.v(a[0], y0, a[1], 0, 1, 0, 0, v0, col); buf.v(c[0], y1, c[1], 0, 1, 0, 1, v1, col); buf.v(d[0], y1, d[1], 0, 1, 0, 0, v1, col);
  }
  // kulatý konec pro hezčí křižovatky
  for (const i of [0, n - 1]) {
    const cx = p[i * 2], cz = p[i * 2 + 1];
    const y = Y(i);
    const seg = 8;
    for (let s = 0; s < seg; s++) {
      const a0 = (s / seg) * Math.PI * 2, a1 = ((s + 1) / seg) * Math.PI * 2;
      buf.v(cx, y, cz, 0, 1, 0, 0.5, 0, col);
      buf.v(cx + Math.cos(a1) * hw, y, cz + Math.sin(a1) * hw, 0, 1, 0, 0, 0, col);
      buf.v(cx + Math.cos(a0) * hw, y, cz + Math.sin(a0) * hw, 0, 1, 0, 0, 0, col);
    }
  }
  // kontrola orientace trojúhelníků (normála nahoru) – neřešíme, materiál je DoubleSide
  void uv;
  return { L, R };
}

/** Kamenné zábradlí podél okraje mostu (vnější hrana pásu). */
function bridgeRailing(buf, edge, deck, col, h = 1.05, t = 0.35) {
  for (let i = 0; i < edge.length - 1; i++) {
    const a = edge[i], b = edge[i + 1], ya = deck[i], yb = deck[i + 1];
    const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
    const nx = -dz / l * t / 2, nz = dx / l * t / 2;
    for (const s of [1, -1]) {
      const ax = a[0] + nx * s, az = a[1] + nz * s, bx = b[0] + nx * s, bz = b[1] + nz * s;
      buf.v(ax, ya, az, nx * s, 0, nz * s, 0, 0, col); buf.v(bx, yb, bz, nx * s, 0, nz * s, 0, 0, col); buf.v(bx, yb + h, bz, nx * s, 0, nz * s, 0, 0, col);
      buf.v(ax, ya, az, nx * s, 0, nz * s, 0, 0, col); buf.v(bx, yb + h, bz, nx * s, 0, nz * s, 0, 0, col); buf.v(ax, ya + h, az, nx * s, 0, nz * s, 0, 0, col);
    }
    const tc = col.clone().multiplyScalar(1.08);
    buf.v(a[0] + nx, ya + h, a[1] + nz, 0, 1, 0, 0, 0, tc); buf.v(b[0] + nx, yb + h, b[1] + nz, 0, 1, 0, 0, 0, tc); buf.v(b[0] - nx, yb + h, b[1] - nz, 0, 1, 0, 0, 0, tc);
    buf.v(a[0] + nx, ya + h, a[1] + nz, 0, 1, 0, 0, 0, tc); buf.v(b[0] - nx, yb + h, b[1] - nz, 0, 1, 0, 0, 0, tc); buf.v(a[0] - nx, ya + h, a[1] - nz, 0, 1, 0, 0, 0, tc);
  }
}

/** Body podél lomené čáry po krocích (pro lampy a pilíře). */
function alongEdge(edge, deck, step, start) {
  const out = [];
  let acc = start;
  for (let i = 0; i < edge.length - 1; i++) {
    const a = edge[i], b = edge[i + 1];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    while (acc <= l) {
      const t = acc / l;
      out.push({ x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, y: deck[i] + (deck[i + 1] - deck[i]) * t, dx: (b[0] - a[0]) / l, dz: (b[1] - a[1]) / l });
      acc += step;
    }
    acc -= l;
  }
  return out;
}

/** Boční stěny a spodek mostovky. */
function bridgeSides(buf, edges, deck, col, depth = 1.1) {
  const { L, R } = edges;
  for (const side of [L, R]) {
    for (let i = 0; i < side.length - 1; i++) {
      const a = side[i], b = side[i + 1], ya = deck[i], yb = deck[i + 1];
      const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
      const nx = (side === L ? -1 : 1) * -dz / l, nz = (side === L ? -1 : 1) * dx / l;
      buf.v(a[0], ya + 0.1, a[1], nx, 0, nz, 0, 0, col); buf.v(b[0], yb + 0.1, b[1], nx, 0, nz, 1, 0, col); buf.v(b[0], yb - depth, b[1], nx, 0, nz, 1, 1, col);
      buf.v(a[0], ya + 0.1, a[1], nx, 0, nz, 0, 0, col); buf.v(b[0], yb - depth, b[1], nx, 0, nz, 1, 1, col); buf.v(a[0], ya - depth, a[1], nx, 0, nz, 0, 1, col);
    }
  }
  for (let i = 0; i < L.length - 1; i++) {
    const a = L[i], b = R[i], c = R[i + 1], d = L[i + 1], y0 = deck[i] - depth, y1 = deck[i + 1] - depth;
    buf.v(a[0], y0, a[1], 0, -1, 0, 0, 0, col); buf.v(c[0], y1, c[1], 0, -1, 0, 1, 1, col); buf.v(b[0], y0, b[1], 0, -1, 0, 1, 0, col);
    buf.v(a[0], y0, a[1], 0, -1, 0, 0, 0, col); buf.v(d[0], y1, d[1], 0, -1, 0, 0, 1, col); buf.v(c[0], y1, c[1], 0, -1, 0, 1, 1, col);
  }
}

/* ===================== STROMY ===================== */
/** Stromy podle leteckého snímku: tmavě zelené pixely = koruny stromů. */
function treesFromOrtho(city, sample, max) {
  const spots = [];
  const H = city.half, step = 8;
  for (let z = -H + 3; z < H - 3; z += step) {
    for (let x = -H + 3; x < H - 3; x += step) {
      const px = x + (hash01(x * 7.3 + z * 1.1) - 0.5) * step * 0.8;
      const pz = z + (hash01(x * 2.9 - z * 5.7) - 0.5) * step * 0.8;
      const [r, g, b] = sample(px, pz);
      const lum = r * 0.3 + g * 0.59 + b * 0.11;
      if (!(g > r * 1.04 && g > b * 1.08 && lum < 118 && lum > 22)) continue;
      if (city.buildingAt(px, pz) || city.isWater(px, pz)) continue;
      const rd = city.nearestRoad(px, pz, 12);
      if (rd && rd.d < rd.road.w / 2 + 1.2) continue;
      // tmavší = vzrostlejší strom
      spots.push([px, pz, 0.95 + Math.min(0.85, (118 - lum) / 80)]);
    }
  }
  if (spots.length <= max) return spots;
  // vnitřní město celé, okraje (pole, lesy za městem) proředit
  const inner = spots.filter((q) => Math.hypot(q[0], q[1]) < 1300);
  const outer = spots.filter((q) => Math.hypot(q[0], q[1]) >= 1300);
  const room = Math.max(0, max - inner.length);
  const k = outer.length / Math.max(1, room);
  return [...inner.slice(0, max), ...Array.from({ length: Math.min(room, outer.length) }, (_, i) => outer[Math.floor(i * k)])];
}

function buildTrees(city, mobile, sample = null) {
  const spots = sample ? treesFromOrtho(city, sample, mobile ? 8000 : 24000) : [];
  if (!sample) {
  const max = mobile ? 2500 : 6500;
  const kinds = new Set(['park', 'forest', 'wood', 'garden', 'cemetery', 'recreation_ground', 'grass']);
  for (const g of city.green) {
    if (!kinds.has(g.t)) continue;
    const area = ringArea(g.p);
    const dens = g.t === 'forest' || g.t === 'wood' ? 1 / 70 : g.t === 'grass' ? 1 / 900 : 1 / 220;
    const cnt = Math.min(400, Math.floor(area * dens));
    for (let i = 0; i < cnt * 2 && spots.length < max; i++) {
      const x = g.minx + Math.random() * (g.maxx - g.minx);
      const z = g.minz + Math.random() * (g.maxz - g.minz);
      if (!pointInPoly(x, z, g.p)) continue;
      if (city.buildingAt(x, z)) continue;
      const r = city.nearestRoad(x, z, 14);
      if (r && r.d < r.road.w / 2 + 1.5) continue;
      if (city.isWater(x, z)) continue;
      spots.push([x, z, 0.75 + Math.random() * 0.7]);
    }
  }
  // stromořadí podél ulic v rezidenčních čtvrtích
  for (const r of city.roads) {
    if (spots.length >= max) break;
    if (!(r.t === 'residential' || r.t === 'tertiary') || r.b) continue;
    const p = r.p;
    for (let i = 0; i < p.length - 2; i += 2) {
      const ax = p[i], az = p[i + 1], bx = p[i + 2], bz = p[i + 3];
      const len = Math.hypot(bx - ax, bz - az);
      const nx = -(bz - az) / len, nz = (bx - ax) / len;
      for (let s = 6; s < len - 3; s += 14) {
        if (Math.random() < 0.55) continue;
        const side = Math.random() < 0.5 ? 1 : -1;
        const off = r.w / 2 + 3;
        const x = ax + ((bx - ax) * s) / len + nx * off * side, z = az + ((bz - az) * s) / len + nz * off * side;
        if (city.buildingAt(x, z)) continue;
        const c = city.collide(x, z, 1.5);
        if (c.hit) continue;
        const rr = city.nearestRoad(x, z, 10);
        if (rr && rr.d < rr.road.w / 2 + 1) continue;
        spots.push([x, z, 0.7 + Math.random() * 0.4]);
      }
    }
  }
  }
  const trunkG = new THREE.CylinderGeometry(0.18, 0.28, 3, 6);
  trunkG.translate(0, 1.5, 0);
  const lobes = [[0, 5.2, 0, 2.3], [1.5, 4.6, 0.4, 1.7], [-1.3, 4.5, 0.9, 1.6], [0.2, 4.4, -1.5, 1.7], [-0.6, 6.4, -0.3, 1.5], [0.9, 6.1, 0.8, 1.3]].map(([x, y, z, r], k) => {
    let lg = new THREE.IcosahedronGeometry(r, 1); // málo trojúhelníků (stromů jsou tisíce), hladké díky sdíleným normálám
    lg.deleteAttribute('normal'); lg.deleteAttribute('uv');
    lg = mergeVertices(lg, 1e-3); // sdílené vrcholy → hladké stínování
    const pa = lg.attributes.position;
    for (let i = 0; i < pa.count; i++) { // hrbolatý povrch
      const vx = pa.getX(i), vy = pa.getY(i), vz = pa.getZ(i), n = 1 + 0.13 * Math.sin(vx * 3.1 + k) * Math.cos(vz * 2.7 + vy * 2.3);
      pa.setXYZ(i, vx * n, vy * n * 0.92, vz * n);
    }
    lg.translate(x, y, z);
    return lg;
  });
  const crownG = mergeGeometries(lobes);
  crownG.computeVertexNormals();
  { // vertex color: spodek a vnitřek koruny tmavší (stín v listí)
    const pa = crownG.attributes.position, cols = new Float32Array(pa.count * 3);
    for (let i = 0; i < pa.count; i++) {
      const y = pa.getY(i), r = Math.hypot(pa.getX(i), pa.getZ(i));
      const v = Math.min(1, 0.5 + (y - 3) * 0.14 + r * 0.06 + Math.sin(pa.getX(i) * 9 + pa.getZ(i) * 7) * 0.05);
      cols.set([v, v, v * 0.96], i * 3);
    }
    crownG.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  }
  const trunks = new THREE.InstancedMesh(trunkG, new THREE.MeshStandardMaterial({ color: '#5b4635', roughness: 1 }), spots.length);
  const crowns = new THREE.InstancedMesh(crownG, new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.85, vertexColors: true }), spots.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const col = new THREE.Color();
  const tones = ['#4f7a35', '#5e8a3c', '#476e31', '#6a9441', '#58813a', '#3f6a2f'];
  spots.forEach(([x, z, s], i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * 6.28);
    m.compose(new THREE.Vector3(x, city.ground(x, z) - 0.2, z), q, new THREE.Vector3(s, s * (0.9 + Math.random() * 0.4), s));
    trunks.setMatrixAt(i, m);
    crowns.setMatrixAt(i, m);
    crowns.setColorAt(i, col.set(tones[i % tones.length]).offsetHSL(0, 0, (Math.random() - 0.5) * 0.06));
  });
  trunks.castShadow = crowns.castShadow = true;
  crowns.receiveShadow = true;
  const g = new THREE.Group();
  g.add(trunks, crowns);
  g.userData.spots = spots;
  return g;
}

/* ===================== POULIČNÍ LAMPY ===================== */
function buildLamps(city) {
  const spots = [];
  for (const r of city.roads) {
    if (!['primary', 'secondary', 'tertiary', 'residential'].includes(r.t) || spots.length > 2500) continue;
    const p = r.p;
    let acc = Math.random() * 30;
    for (let i = 0; i < p.length - 2; i += 2) {
      const ax = p[i], az = p[i + 1], bx = p[i + 2], bz = p[i + 3];
      const len = Math.hypot(bx - ax, bz - az);
      const nx = -(bz - az) / len, nz = (bx - ax) / len;
      while (acc < len) {
        const off = r.w / 2 + 1.2;
        const x = ax + ((bx - ax) * acc) / len + nx * off, z = az + ((bz - az) * acc) / len + nz * off;
        if (!city.buildingAt(x, z)) spots.push([x, z, Math.atan2(-nx, -nz)]);
        acc += 34;
      }
      acc -= len;
    }
  }
  const poleG = new THREE.CylinderGeometry(0.08, 0.12, 7, 5);
  poleG.translate(0, 3.5, 0);
  const headG = new THREE.BoxGeometry(0.35, 0.18, 1.2);
  headG.translate(0, 7, 0.5);
  const poles = new THREE.InstancedMesh(poleG, new THREE.MeshStandardMaterial({ color: '#3d4247', roughness: 0.6, metalness: 0.4 }), spots.length);
  const headMat = new THREE.MeshStandardMaterial({ color: '#d7d7d0', emissive: '#ffcf87', emissiveIntensity: 0 });
  const heads = new THREE.InstancedMesh(headG, headMat, spots.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
  spots.forEach(([x, z, a], i) => {
    q.setFromAxisAngle(up, a);
    m.compose(new THREE.Vector3(x, city.ground(x, z) - 0.1, z), q, one);
    poles.setMatrixAt(i, m); heads.setMatrixAt(i, m);
  });
  // světelné kruhy na zemi pod lampami (v noci)
  const pc = document.createElement('canvas'); pc.width = pc.height = 128;
  const pg = pc.getContext('2d'), gr = pg.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,214,150,.95)'); gr.addColorStop(0.35, 'rgba(255,200,130,.42)'); gr.addColorStop(1, 'rgba(255,190,120,0)');
  pg.fillStyle = gr; pg.fillRect(0, 0, 128, 128);
  const poolT = new THREE.CanvasTexture(pc); poolT.colorSpace = THREE.SRGBColorSpace;
  const poolMat = new THREE.MeshBasicMaterial({ map: poolT, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8 });
  const poolG = new THREE.CircleGeometry(11, 20);
  poolG.rotateX(-Math.PI / 2);
  const pools = new THREE.InstancedMesh(poolG, poolMat, spots.length);
  spots.forEach(([x, z, a], i) => {
    const px = x + Math.sin(a) * 1.6, pz = z + Math.cos(a) * 1.6;
    m.compose(new THREE.Vector3(px, city.surface(px, pz) + 0.3, pz), q.identity(), one);
    pools.setMatrixAt(i, m);
  });
  pools.renderOrder = 6;
  const g = new THREE.Group();
  g.add(poles, heads, pools);
  g.userData.headMat = headMat;
  g.userData.poolMat = poolMat;
  return g;
}

/* ===================== HLAVNÍ STAVBA SVĚTA ===================== */
export async function buildWorld(city, scene, progress, mobile, ortho = null) {
  const tex = TX.facadeTextures(!mobile);
  const world = { mats: {} };

  progress(0.05, 'Pokládám zemi');
  await nextFrame();
  const G = (x, z) => city.ground(x, z);
  /** Rovina zvlněná podle terénu (souřadnice světa). */
  const terrainPlane = (cx, cz, size, segs, dy = 0, hole = 0) => {
    const geo = new THREE.PlaneGeometry(size, size, segs, segs);
    geo.rotateX(-Math.PI / 2);
    geo.translate(cx, 0, cz);
    const pa = geo.attributes.position;
    for (let i = 0; i < pa.count; i++) {
      const x = pa.getX(i), z = pa.getZ(i);
      const inner = hole && Math.abs(x) < hole - 1 && Math.abs(z) < hole - 1;
      pa.setY(i, inner ? G(x, z) - 30 : G(x, z) + dy);
    }
    geo.computeVertexNormals();
    return geo;
  };
  const gt = TX.groundTexture();
  gt.repeat.set(160, 160);
  // okolí mimo herní území (o kus níž, aby neprosvítalo)
  const ground = new THREE.Mesh(terrainPlane(0, 0, 9000, 90, -1.2, city.half),
    new THREE.MeshStandardMaterial({ map: gt, color: '#a7a596', roughness: 1 }));
  ground.receiveShadow = true;
  scene.add(ground);
  const H = city.half;
  const seg = mobile ? 210 : 420; // 10 m / 5 m
  // letecký snímek ČÚZK jako povrch města (4 díly), jinak travnatý podklad
  const detailT = TX.detailTexture();
  const tiles = ortho || [0, 1, 2, 3].map(() => null);
  tiles.forEach((t, k) => {
    const i = k % 2, j = Math.floor(k / 2);
    const mat = t ? new THREE.MeshStandardMaterial({ map: t, roughness: 1 }) : new THREE.MeshStandardMaterial({ map: gt, color: '#a7a596', roughness: 1 });
    if (t) {
      // letecký snímek je zblízka rozmazaný → přidat jemnou kresbu povrchu (tráva, hlína, štěrk) podle barvy snímku
      mat.onBeforeCompile = (sh) => {
        sh.uniforms.uDetail = { value: detailT };
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uDetail;')
          .replace('#include <map_fragment>', `#include <map_fragment>
            {
              float dA = texture2D( uDetail, vMapUv * 700.0 ).r, dB = texture2D( uDetail, vMapUv * 97.0 + 0.37 ).r;
              float det = dA * 0.65 + dB * 0.35;
              float green = clamp( ( diffuseColor.g - max( diffuseColor.r, diffuseColor.b ) ) * 9.0, 0.0, 1.0 );
              // tmavá místa snímku (vyfocené koruny stromů a jejich stíny) → trávník; stromy stojí ve 3D
              float lum0 = dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
              float dark = smoothstep( 0.11, 0.025, lum0 ) * step( diffuseColor.r, diffuseColor.g * 1.15 );
              diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.105, 0.17, 0.06 ), dark * 0.9 );
              green = max( green, dark );
              diffuseColor.rgb *= mix( 0.86 + 0.28 * det, 0.62 + 0.76 * det, green );
              diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * vec3( 0.86, 1.06, 0.74 ), green * 0.5 );
              diffuseColor.rgb *= 1.12;
            }`);
      };
    }
    layer(mat, -1);
    const m = new THREE.Mesh(terrainPlane(-H + i * H + H / 2, -H + j * H + H / 2, H, seg), mat);
    m.receiveShadow = true;
    scene.add(m);
  });

  progress(0.12, 'Sázím parky a sady');
  await nextFrame();
  const gm = new THREE.MeshStandardMaterial({ map: TX.grassTexture(), vertexColors: true, roughness: 1, side: THREE.DoubleSide });
  const greenOrder = [...city.green].sort((a, b) => ringArea(b.p) - ringArea(a.p));
  const green = ortho ? null : new THREE.Mesh(polyMesh(greenOrder, (g) => C(GREEN_COL[g.t] || '#86a85c'), 0.06, 6, G), gm);
  if (green) { green.receiveShadow = true; scene.add(green); }

  // náměstí (dlažba) a parkoviště (asfalt)
  const sq = city.plazas.filter((p) => p.t === 'square');
  const pk = city.plazas.filter((p) => p.t === 'parking');
  const cobT = TX.pavingTexture();
  const sqMesh = new THREE.Mesh(polyMesh(sq, () => C('#c4bdb1'), 0.12, 2.2, G), layer(new THREE.MeshStandardMaterial({ map: cobT, bumpMap: cobT, bumpScale: 2, vertexColors: true, roughness: 0.92 }), 1));
  sqMesh.receiveShadow = true;
  scene.add(sqMesh);
  if (!ortho) {
    const pkMesh = new THREE.Mesh(polyMesh(pk, () => C('#d8d8d8'), 0.098, 10, G), new THREE.MeshStandardMaterial({ map: TX.asphaltTexture(false), vertexColors: true, roughness: 0.95 }));
    pkMesh.receiveShadow = true;
    scene.add(pkMesh);
  }

  progress(0.2, 'Napouštím Labe a Orlici');
  await nextFrame();
  const wt = TX.waterTexture();
  wt.repeat.set(1, 1);
  const wn = TX.waterNormalTexture();
  wn.repeat.set(3, 3);
  const wm = layer(new THREE.MeshStandardMaterial({ color: '#3f6f7a', roughness: 0.08, metalness: 0.92, normalMap: wn, normalScale: new THREE.Vector2(0.55, 0.55), envMapIntensity: 1.15, side: THREE.DoubleSide }), 1);
  world.waterN = wn;
  const wbuf = new Buf();
  const wcol = C('#ffffff');
  for (const r of city.rivers) ribbon(wbuf, r.p, r.w, 0.12, wcol, 30);
  const riverGeo = wbuf.faceUp().drape(G, 10).geometry();
  const lakeGeo = polyMesh(city.water, () => wcol, 0.13, 30, G);
  const water = new THREE.Group();
  water.add(new THREE.Mesh(riverGeo, wm), new THREE.Mesh(lakeGeo, wm));
  water.children.forEach((m) => (m.receiveShadow = true));
  scene.add(water);
  world.waterTex = wt;

  progress(0.3, 'Asfaltuji ulice');
  await nextFrame();
  const walkB = new Buf(), sideB = new Buf(), plainB = new Buf(), markB = new Buf(), railB = new Buf();
  // mosty: vlastní (nepokládané) buffery s výškou mostovky
  const bWalk = new Buf(), bSide = new Buf(), bPlain = new Buf(), bMark = new Buf(), bRail = new Buf(), bBody = new Buf();
  const white = C('#ffffff'), concrete = C('#b9b4aa'), stoneC = C('#d6cdbd'), steelC = C('#5d6b78');
  const steelM = new THREE.MeshStandardMaterial({ color: '#5d6b78', metalness: 0.5, roughness: 0.5 });
  const bridgeLamps = [], piers = [];
  const lift = (deck, d) => deck.map((y) => y + d);
  const order = { footway: 0, path: 0, cycleway: 0, steps: 0, track: 0, pedestrian: 0, service: 1, living_street: 1, residential: 2, unclassified: 2, tertiary_link: 3, tertiary: 3, secondary_link: 4, secondary: 4, primary_link: 5, primary: 5, busway: 2 };
  for (const r of city.roads) {
    const o = order[r.t] ?? 1;
    const br = r.b && r.deck;
    if (r.walk && r.t !== 'living_street') {
      const col = r.t === 'cycleway' ? C('#c9a69a') : r.t === 'path' || r.t === 'track' ? C('#cdbd9c') : white;
      if (br) {
        const e = ribbon(bWalk, r.p, r.w, lift(r.deck, 0.07), col, 4);
        const stoneRail = r.n === 'Hučák';
        bridgeSides(bBody, e, r.deck, stoneRail ? stoneC : steelC, stoneRail ? 0.9 : 0.5);
        bridgeRailing(bBody, e.L, r.deck, stoneRail ? C('#e8e4da') : steelC, stoneRail ? 1.0 : 1.1, stoneRail ? 0.3 : 0.08);
        bridgeRailing(bBody, e.R, r.deck, stoneRail ? C('#e8e4da') : steelC, stoneRail ? 1.0 : 1.1, stoneRail ? 0.3 : 0.08);
        // ocelové pilíře do V (lávky přes Orlici a u Jiráskových sadů)
        if (!stoneRail) {
          const ctr = [];
          for (let k = 0; k < r.p.length / 2; k++) ctr.push([r.p[k * 2], r.p[k * 2 + 1]]);
          for (const q of alongEdge(ctr, r.deck, 16, 8)) {
            const gy = G(q.x, q.z), hgt = q.y - gy;
            if (hgt < 1.5) continue;
            for (const sd of [-1, 1]) {
              const geo = new THREE.BoxGeometry(0.35, Math.hypot(hgt, 3.2), 0.35);
              const m = new THREE.Mesh(geo, steelM);
              m.position.set(q.x + q.dx * sd * 1.6, gy + hgt / 2, q.z + q.dz * sd * 1.6);
              m.rotation.order = 'YXZ';
              m.rotation.y = Math.atan2(q.dx, q.dz);
              m.rotation.x = -sd * Math.atan2(3.2, hgt);
              scene.add(m);
            }
          }
        }
      }
      else ribbon(walkB, r.p, r.w, 0.2, col, 4);
      continue;
    }
    if (!r.drive && r.t !== 'track') continue;
    const marked = r.w >= 9 && o >= 3;
    if (br) {
      const e = ribbon(bSide, r.p, r.w + 3.4, lift(r.deck, 0.03), white, 4);
      bridgeSides(bBody, e, r.deck, concrete, 1.3);
      // zábradlí, lampy a pilíře
      bridgeRailing(bBody, e.L, r.deck, stoneC);
      bridgeRailing(bBody, e.R, r.deck, stoneC);
      const len = r.deck.length > 1 ? alongEdge(e.L, r.deck, 1e9, 0) && e.L.reduce((s2, q, i) => i ? s2 + Math.hypot(q[0] - e.L[i - 1][0], q[1] - e.L[i - 1][1]) : 0, 0) : 0;
      for (const side of [e.L, e.R]) for (const q of alongEdge(side, r.deck, 18, 9)) bridgeLamps.push(q);
      if (len > 35) {
        const mid = r.p.length / 2;
        const ctr = [];
        for (let k = 0; k < mid; k++) ctr.push([r.p[k * 2], r.p[k * 2 + 1]]);
        const n = Math.max(1, Math.round(len / 32) - 1);
        for (const q of alongEdge(ctr, r.deck, len / (n + 1), len / (n + 1)).slice(0, n)) {
          if (!city.isWater(q.x, q.z) && G(q.x, q.z) > q.y - 4) continue;
          piers.push({ ...q, w: r.w + 3 });
        }
      }
      ribbon(marked ? bMark : bPlain, r.p, r.w, lift(r.deck, 0.06 + o * 0.004), white, marked ? 14 : 10);
      continue;
    }
    if (o >= 2) ribbon(sideB, r.p, r.w + 4.2, 0.2, white, 4);
    ribbon(marked ? markB : plainB, r.p, r.w, 0.22, white, marked ? 14 : 10);
  }
  for (const r of city.rail) {
    const br = r.b && r.deck;
    const RB = br ? bRail : railB;
    const e = ribbon(RB, r.p, 4.2, br ? lift(r.deck, 0.02) : 0.13, C('#7e766b'), 6);
    if (br) bridgeSides(bBody, e, r.deck, concrete, 1.4);
    // koleje
    const p = r.p;
    for (const off of [-0.72, 0.72]) {
      const q = new Float32Array(p.length);
      for (let i = 0; i < p.length; i += 2) {
        const j = Math.min(i, p.length - 4);
        const dx = p[j + 2] - p[j], dz = p[j + 3] - p[j + 1];
        const l = Math.hypot(dx, dz) || 1;
        q[i] = p[i] - (dz / l) * off; q[i + 1] = p[i + 1] + (dx / l) * off;
      }
      ribbon(RB, q, 0.14, br ? lift(r.deck, 0.12) : 0.2, C('#3a3735'), 6);
    }
  }
  const aT = TX.asphaltTexture(false), mT = TX.asphaltTexture(true);
  const asphaltM = layer(new THREE.MeshStandardMaterial({ map: aT, bumpMap: aT, bumpScale: 1.2, roughness: 0.9, side: THREE.DoubleSide, vertexColors: true }), 4);
  const markM = layer(new THREE.MeshStandardMaterial({ map: mT, bumpMap: aT, bumpScale: 1.2, roughness: 0.88, side: THREE.DoubleSide, vertexColors: true }), 5);
  const pav = TX.pavingTexture();
  const walkM = layer(new THREE.MeshStandardMaterial({ map: pav, bumpMap: pav, bumpScale: 2, roughness: 0.92, side: THREE.DoubleSide, vertexColors: true }), 3);
  const sideM = layer(new THREE.MeshStandardMaterial({ map: pav, bumpMap: pav, bumpScale: 2, color: '#d6d0c6', roughness: 0.92, side: THREE.DoubleSide, vertexColors: true }), 2);
  const railM = layer(new THREE.MeshStandardMaterial({ roughness: 1, vertexColors: true, side: THREE.DoubleSide }), 3);
  for (const [b, m] of [[sideB, sideM], [walkB, walkM], [plainB, asphaltM], [markB, markM], [railB, railM]]) {
    const mesh = new THREE.Mesh(b.faceUp().drape(G, 5, false, 0.07).geometry(), m);
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
  for (const [b, m] of [[bSide, sideM], [bWalk, walkM], [bPlain, asphaltM], [bMark, markM], [bRail, railM]]) {
    if (!b.pos.length) continue;
    const mesh = new THREE.Mesh(b.faceUp().geometry(), m);
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
  // jez Hučák: kamenné pilíře pod lávkou a voda přepadající přes korunu jezu
  for (const r of city.roads) {
    if (r.n !== 'Hučák' || !r.b || !r.deck) continue;
    const ax = r.p[0], az = r.p[1], bx = r.p[r.p.length - 2], bz = r.p[r.p.length - 1];
    const L = Math.hypot(bx - ax, bz - az) || 1, ux = (bx - ax) / L, uz = (bz - az) / L;
    let nx = -uz, nz = ux;
    if (nz > 0) { nx = -nx; nz = -nz; } // po proudu = na sever (Labe teče k severu)
    const stoneM = new THREE.MeshStandardMaterial({ color: '#8f8a80', roughness: 0.95 });
    const deckAt = (t) => r.deck[0] + (r.deck[r.deck.length - 1] - r.deck[0]) * t;
    const water = G(ax + (bx - ax) * 0.5, az + (bz - az) * 0.5) + 0.12;
    const crest = water + 1.3;
    // pilíře
    const nP = Math.max(2, Math.round(L / 11));
    for (let k = 0; k <= nP; k++) {
      const t = k / nP, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
      const top = deckAt(t) - 0.2, bot = water - 2.5;
      const m = new THREE.Mesh(new THREE.BoxGeometry(2.6, top - bot, 7), stoneM);
      m.position.set(x, (top + bot) / 2, z);
      m.rotation.y = Math.atan2(ux, uz) + Math.PI / 2;
      m.castShadow = m.receiveShadow = true;
      scene.add(m);
    }
    // koruna jezu a přepad: ze koruny šikmo dolů po proudu, pak zpěněná hladina
    const fallB = new Buf(), foamB = new Buf();
    const wc = C('#ffffff');
    const seg = 24;
    for (let k = 0; k < seg; k++) {
      const t0 = k / seg, t1 = (k + 1) / seg;
      const p0 = [ax + (bx - ax) * t0, az + (bz - az) * t0], p1 = [ax + (bx - ax) * t1, az + (bz - az) * t1];
      const q = (p, d) => [p[0] + nx * d, p[1] + nz * d];
      // přepad (strmá plocha)
      const a = q(p0, 1.5), b = q(p1, 1.5), c = q(p1, 5), d = q(p0, 5);
      fallB.v(a[0], crest, a[1], nx, 0.5, nz, t0 * 4, 0, wc); fallB.v(b[0], crest, b[1], nx, 0.5, nz, t1 * 4, 0, wc); fallB.v(c[0], water + 0.15, c[1], nx, 0.5, nz, t1 * 4, 1, wc);
      fallB.v(a[0], crest, a[1], nx, 0.5, nz, t0 * 4, 0, wc); fallB.v(c[0], water + 0.15, c[1], nx, 0.5, nz, t1 * 4, 1, wc); fallB.v(d[0], water + 0.15, d[1], nx, 0.5, nz, t0 * 4, 1, wc);
      // pěna pod jezem
      const e = q(p1, 16), f = q(p0, 16);
      foamB.v(d[0], water + 0.16, d[1], 0, 1, 0, t0 * 4, 0, wc); foamB.v(c[0], water + 0.16, c[1], 0, 1, 0, t1 * 4, 0, wc); foamB.v(e[0], water + 0.16, e[1], 0, 1, 0, t1 * 4, 3, wc);
      foamB.v(d[0], water + 0.16, d[1], 0, 1, 0, t0 * 4, 0, wc); foamB.v(e[0], water + 0.16, e[1], 0, 1, 0, t1 * 4, 3, wc); foamB.v(f[0], water + 0.16, f[1], 0, 1, 0, t0 * 4, 3, wc);
      // koruna jezu (kamenný práh)
      const g0 = q(p0, 0.2), g1 = q(p1, 0.2);
      fallB.v(g0[0], crest + 0.02, g0[1], 0, 1, 0, 0, 0, C('#a19a8e')); fallB.v(g1[0], crest + 0.02, g1[1], 0, 1, 0, 0, 0, C('#a19a8e')); fallB.v(b[0], crest + 0.02, b[1], 0, 1, 0, 0, 0, C('#a19a8e'));
      fallB.v(g0[0], crest + 0.02, g0[1], 0, 1, 0, 0, 0, C('#a19a8e')); fallB.v(b[0], crest + 0.02, b[1], 0, 1, 0, 0, 0, C('#a19a8e')); fallB.v(a[0], crest + 0.02, a[1], 0, 1, 0, 0, 0, C('#a19a8e'));
    }
    const foamT = TX.waterTexture();
    foamT.repeat.set(1, 1);
    const fallM = new THREE.MeshStandardMaterial({ color: '#e9f2f4', map: foamT, vertexColors: true, roughness: 0.3, transparent: true, opacity: 0.92, side: THREE.DoubleSide });
    const foamM = layer(new THREE.MeshStandardMaterial({ color: '#d8e8ec', map: foamT, roughness: 0.4, transparent: true, opacity: 0.75, side: THREE.DoubleSide }), 2);
    scene.add(new THREE.Mesh(fallB.geometry(), fallM), new THREE.Mesh(foamB.geometry(), foamM));
    world.weirTex = foamT;
  }

  // pilíře mostů (ve vodě) a lampy na mostech
  for (const q of piers) {
    const geo = new THREE.BoxGeometry(q.w, q.y - 1.2 - (G(q.x, q.z) - 3), 2.4);
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: '#b3ab9d', roughness: 0.95 }));
    m.position.set(q.x, (q.y - 1.2 + G(q.x, q.z) - 3) / 2, q.z);
    m.rotation.y = Math.atan2(q.dx, q.dz) + Math.PI / 2;
    m.castShadow = m.receiveShadow = true;
    scene.add(m);
  }
  if (bridgeLamps.length) {
    const poleG = new THREE.CylinderGeometry(0.07, 0.11, 5.5, 6); poleG.translate(0, 2.75, 0);
    const globeG = new THREE.SphereGeometry(0.28, 10, 8); globeG.translate(0, 5.7, 0);
    const poles = new THREE.InstancedMesh(poleG, new THREE.MeshStandardMaterial({ color: '#2f3438', metalness: 0.5, roughness: 0.5 }), bridgeLamps.length);
    const globeM = new THREE.MeshStandardMaterial({ color: '#f4efe2', emissive: '#ffd99a', emissiveIntensity: 0 });
    const globes = new THREE.InstancedMesh(globeG, globeM, bridgeLamps.length);
    const mm = new THREE.Matrix4();
    bridgeLamps.forEach((q, i) => { mm.makeTranslation(q.x, q.y + 1.05, q.z); poles.setMatrixAt(i, mm); globes.setMatrixAt(i, mm); });
    poles.castShadow = true;
    scene.add(poles, globes);
    world.bridgeGlobe = globeM;
  }
  if (bBody.pos.length) {
    const bm = new THREE.Mesh(bBody.geometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }));
    bm.castShadow = bm.receiveShadow = true;
    scene.add(bm);
  }

  progress(0.45, 'Stavím domy podle RÚIAN');
  await nextFrame();
  const facades = await fetch('data/facades.json').then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const bld = buildBuildings(city, tex, ortho, facades);
  scene.add(bld.group);
  world.buildingMats = bld.mats;

  progress(0.62, 'Stavím Bílou věž');
  await nextFrame();
  for (const l of bld.landmarks) {
    if (l.type === 'whiteTower') scene.add(whiteTower(l.b));
    const make = { cathedral: cathedralTowers, baroqueHelmet, dome: domeOn, clock: clockFaces, townHall, clockTower, concreteChurch, stationTower }[l.type];
    const obj = make && make(l.b);
    if (obj && l.type !== 'whiteTower') {
      obj.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
      scene.add(obj);
    }
  }

  // drobné dominanty z OSM (souřadnice světa)
  scene.add(marianColumn(40, -6, G(40, -6)));
  scene.add(statueOn(-532, -319, G(-532, -319), 3.2)); // T. G. Masaryk
  scene.add(statueOn(-363, 280, G(-363, 280), 2.6)); // Mistru Jiráskovi
  scene.add(statueOn(483, -345, G(483, -345), 2.2)); // Božena Němcová
  scene.add(fountain(202, -274, G(202, -274)));
  city.obstacles.push({ x: 40, z: -6, r: 4.6, h: 17 }, { x: -532, z: -319, r: 1.3, h: 6 }, { x: -363, z: 280, r: 1.3, h: 5 },
    { x: 483, z: -345, r: 1.3, h: 5 }, { x: 202, z: -274, r: 4.3, h: 2.5 });

  progress(0.7, 'Sázím stromy');
  await nextFrame();
  const trees = buildTrees(city, mobile, orthoSampler(ortho, city.half));
  scene.add(trees);

  progress(0.78, 'Rozsvěcuji lampy');
  await nextFrame();
  const lamps = buildLamps(city);
  scene.add(lamps);
  world.lampMat = lamps.userData.headMat;
  world.lampPool = lamps.userData.poolMat;

  // přistávací plocha u fakultní nemocnice
  const fn = city.poi.find((p) => p.n === 'Fakultní nemocnice Hradec Králové');
  if (fn) {
    const spot = city.freeSpotNear(fn.x, fn.z, 20, 140);
    const padT = TX.labelTexture('H', '#2e7d4f', '#fff', 256, 256);
    const pad = new THREE.Mesh(new THREE.CircleGeometry(9, 32), new THREE.MeshStandardMaterial({ map: padT, roughness: 0.8 }));
    pad.rotation.x = -Math.PI / 2;
    spot.y = G(spot.x, spot.z);
    pad.position.set(spot.x, spot.y + 0.2, spot.z);
    pad.receiveShadow = true;
    scene.add(pad);
    world.helipad = spot;
  }

  world.update = (dt, t, night) => {
    wt.offset.x = (t * 0.004) % 1;
    if (world.waterN) world.waterN.offset.set((t * 0.004) % 1, (t * 0.011) % 1);
    if (world.weirTex) world.weirTex.offset.y = (-t * 0.6) % 1; // přepadající voda teče
    wt.offset.y = (t * 0.011) % 1;
    for (const m of Object.values(bld.mats)) m.emissiveIntensity = night * 1.1;
    world.lampMat.emissiveIntensity = night * 5;
    if (world.lampPool) { world.lampPool.opacity = night * 0.75; world.lampPool.visible = night > 0.03; }
    if (world.bridgeGlobe) world.bridgeGlobe.emissiveIntensity = night * 3;
  };
  return world;
}
