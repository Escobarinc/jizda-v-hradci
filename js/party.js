/*
 * PARTY na Velkém náměstí: večerní open-air. Pódium s LED stěnou a DJ pultem, reprobedny, otočné hlavy, lasery,
 * stroboskop, plameny, ohňostroj a tančící dav. Hudbu si hra vyrábí sama (syntezátor ve WebAudio) – žádné nahrávky.
 */
import * as THREE from 'three';
import { makeHuman, animateHuman } from './entities.js';
import { Crowd } from './crowd.js';

const S = { x: -47, z: 2 }; // střed pódia (západní okraj náměstí), dav stojí na východ od něj
const BPM = 126;
const COLORS = ['#ff2e7e', '#2de2e6', '#39ff14', '#ffe600', '#b026ff', '#ff7a00'];
const glowTex = (inner, outer) => {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, inner); gr.addColorStop(0.4, outer); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
};

export class Party {
  constructor(game) { this.game = game; this.active = false; }

  toggle() { if (this.active) this.stop(); else this.start(); }

  start() {
    const G = this.game;
    if (G.mma?.active) G.mma.finish(true);
    this.active = true; this.t = 0; this.beat = 0; this.fw = [];
    G.setHour = 22;
    this.build();
    this.startMusic();
    G.toast?.('🎉 PARTY na Velkém náměstí! Tlačítko PARTY znovu = konec');
  }

  /* ---------------- stavba ---------------- */
  build() {
    const G = this.game, city = G.city, scene = G.scene;
    const gy = city.ground(S.x, S.z); this.gy = gy;
    const g = new THREE.Group(); this.group = g; g.position.set(S.x, gy, S.z); scene.add(g);
    const mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7, ...o });
    const box = (w, h, d, m, x, y, z) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.castShadow = true; g.add(b); return b; };
    const black = mat('#101114'), truss = mat('#9aa0a8', { metalness: 0.8, roughness: 0.35 });
    // pódium (osa X míří k davu), schody, střecha na příhradách
    const DW = 9, DZ = 20, DH = 1.5;
    box(DW, DH, DZ, black, 0, DH / 2, 0);
    box(DW + 0.1, 0.08, DZ + 0.1, mat('#2a2d33'), 0, DH + 0.04, 0);
    for (let i = 0; i < 4; i++) box(0.5, DH - i * 0.36, 3, mat('#1b1d22'), DW / 2 + 0.25 + i * 0.5, (DH - i * 0.36) / 2, DZ / 2 - 2);
    for (const z of [-DZ / 2 + 0.3, DZ / 2 - 0.3]) for (const x of [-DW / 2 + 0.3, DW / 2 - 0.3]) box(0.35, 9, 0.35, truss, x, DH + 4.5, z);
    box(DW, 0.4, DZ, truss, 0, DH + 9.2, 0);
    for (const x of [-DW / 2 + 0.3, DW / 2 - 0.3]) box(0.3, 0.3, DZ, truss, x, DH + 8.7, 0);
    // LED stěna
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 256; this.ledG = cv.getContext('2d');
    this.ledT = new THREE.CanvasTexture(cv); this.ledT.colorSpace = THREE.SRGBColorSpace;
    const led = new THREE.Mesh(new THREE.PlaneGeometry(DZ - 2, 7.4), new THREE.MeshBasicMaterial({ map: this.ledT, toneMapped: false }));
    led.position.set(-DW / 2 + 0.6, DH + 4.4, 0); led.rotation.y = Math.PI / 2; g.add(led);
    box(0.3, 7.8, DZ - 1.6, black, -DW / 2 + 0.4, DH + 4.4, 0);
    // DJ pult a DJ
    box(1.2, 1.1, 3.4, mat('#17181c'), 2.2, DH + 0.55, 0);
    this.deckMat = new THREE.MeshStandardMaterial({ color: '#111', emissive: '#ff2e7e', emissiveIntensity: 1.5 });
    box(0.06, 0.7, 3.2, this.deckMat, 2.83, DH + 0.6, 0);
    for (const z of [-0.9, 0.9]) { const d = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.06, 20), mat('#2b2d33', { metalness: 0.6, roughness: 0.3 })); d.position.set(2.2, DH + 1.14, z); g.add(d); }
    this.dj = makeHuman({ name: 'Man', scale: 1, tint: false });
    this.dj.position.set(S.x + 1.3, gy + DH + 0.08, S.z); this.dj.rotation.y = Math.PI / 2; scene.add(this.dj);
    // reprobedny po stranách
    for (const sz of [-1, 1]) for (let k = 0; k < 4; k++) {
      box(1.6, 1.3, 2.2, black, DW / 2 - 1, DH + 0.65 + k * 1.32, sz * (DZ / 2 - 1.5));
      const cone = new THREE.Mesh(new THREE.CircleGeometry(0.48, 18), mat('#2c2f36', { roughness: 0.4 })); cone.position.set(DW / 2 - 0.19, DH + 0.65 + k * 1.32, sz * (DZ / 2 - 1.5)); cone.rotation.y = Math.PI / 2; g.add(cone);
    }
    // otočné hlavy: kužely světla z horní příhrady
    this.heads = [];
    for (let k = 0; k < 8; k++) {
      const pivot = new THREE.Group(); pivot.position.set(DW / 2 - 0.4, DH + 8.6, -DZ / 2 + 1.4 + k * ((DZ - 2.8) / 7));
      const m = new THREE.MeshBasicMaterial({ color: COLORS[k % COLORS.length], transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const geo = new THREE.ConeGeometry(2.6, 34, 14, 1, true); geo.translate(0, -17, 0);
      const beam = new THREE.Mesh(geo, m); pivot.add(beam); g.add(pivot);
      this.heads.push({ pivot, m, ph: k * 0.8 });
    }
    // lasery: tenké paprsky z přední hrany pódia nad dav
    this.lasers = [];
    for (let k = 0; k < 14; k++) {
      const m = new THREE.MeshBasicMaterial({ color: '#39ff14', transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false });
      const geo = new THREE.CylinderGeometry(0.03, 0.03, 60, 5); geo.translate(0, 30, 0);
      const pivot = new THREE.Group(); pivot.position.set(DW / 2 - 0.2, DH + 7.6, (k % 2 ? 1 : -1) * 4);
      pivot.add(new THREE.Mesh(geo, m)); g.add(pivot);
      this.lasers.push({ pivot, m, k });
    }
    // barevná světla na dav + stroboskop
    this.spots = [0, 1, 2].map((k) => { const l = new THREE.PointLight(COLORS[k], 0, 70, 1.4); l.position.set(14 + k * 10, 9, (k - 1) * 12); g.add(l); return l; });
    this.strobe = new THREE.PointLight('#ffffff', 0, 90, 1.2); this.strobe.position.set(6, 10, 0); g.add(this.strobe);
    // plameny na hraně pódia
    this.fireT = glowTex('rgba(255,250,220,1)', 'rgba(255,120,20,.9)');
    this.flames = [-8, -4, 4, 8].map((z) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.fireT, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); s.position.set(DW / 2 - 0.3, DH + 0.5, z); s.scale.set(0.01, 0.01, 1); g.add(s); return s; });
    // ohňostroj
    const N = 900; this.fwPos = new Float32Array(N * 3).fill(-9999); this.fwVel = new Float32Array(N * 3); this.fwLife = new Float32Array(N); this.fwCol = new Float32Array(N * 3); this.fwN = 0;
    const fg = new THREE.BufferGeometry(); fg.setAttribute('position', new THREE.BufferAttribute(this.fwPos, 3)); fg.setAttribute('color', new THREE.BufferAttribute(this.fwCol, 3));
    this.fwPts = new THREE.Points(fg, new THREE.PointsMaterial({ size: 1.1, map: glowTex('rgba(255,255,255,1)', 'rgba(255,255,255,.5)'), vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.fwPts.frustumCulled = false; scene.add(this.fwPts);
    // dav: mřížka před pódiem, jen na volné ploše náměstí
    const cap = G.mobile ? 220 : 700;
    this.crowd = new Crowd(scene, { capacity: cap, shirt: '#ffffff', pants: '#20242c' });
    this.people = [];
    const shirts = ['#e94f6f', '#3aa0e8', '#f2c230', '#5cc27a', '#f4f4f1', '#8d5bd6', '#ff8a3c', '#2b2f38'];
    let n = 0;
    for (let row = 0; row < 40 && n < cap; row++) for (let col = -22; col <= 22 && n < cap; col++) {
      const x = S.x + DW / 2 + 2.2 + row * 0.95 + (Math.random() - 0.5) * 0.4, z = S.z + col * 0.9 + (Math.random() - 0.5) * 0.4;
      if (Math.abs(col) > 11 + row * 0.5) continue; // vějíř od pódia
      if (city.buildingAt(x, z) || city.collide(x, z, 0.35).hit || Math.hypot(x - 21, z - 5) < 9) continue;
      this.crowd.setShirt(n, shirts[Math.floor(Math.random() * shirts.length)]);
      this.people.push({ i: n++, x, z, y: city.ground(x, z), ph: Math.random() * 6 });
    }
    // tlačítko konce
    const b = document.createElement('button'); b.id = 'party-end'; b.textContent = '✕ Ukončit party';
    b.style.cssText = 'position:fixed;left:50%;bottom:max(16px,env(safe-area-inset-bottom));transform:translateX(-50%);z-index:41;font:800 14px "Barlow",sans-serif;color:#04222a;background:#2de2e6;border:0;border-radius:10px;padding:9px 14px;cursor:pointer';
    b.addEventListener('click', (e) => { e.stopPropagation(); this.stop(); });
    document.body.appendChild(b); this.endBtn = b;
  }

  /* ---------------- hudba (syntezátor) ---------------- */
  startMusic() {
    const A = this.game.audio, c = A?.ctx; if (!c) return;
    this.out = c.createGain(); this.out.gain.value = 0.9; this.out.connect(A.master || c.destination);
    this.nextT = c.currentTime + 0.1; this.step = 0;
    const nb = c.createBuffer(1, c.sampleRate * 0.2, c.sampleRate), d = nb.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = nb;
  }
  schedule() {
    const c = this.game.audio?.ctx; if (!c || !this.out) return;
    const s16 = 60 / BPM / 4;
    const BASS = [55, 55, 55, 55, 65.4, 65.4, 49, 49], LEAD = [440, 523.25, 659.25, 523.25, 587.33, 659.25, 783.99, 659.25];
    while (this.nextT < c.currentTime + 0.25) {
      const t = this.nextT, st = this.step % 16, bar = Math.floor(this.step / 16);
      if (st % 4 === 0) { // kopák
        const o = c.createOscillator(), g = c.createGain(); o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
        g.gain.setValueAtTime(0.9, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.28); o.connect(g).connect(this.out); o.start(t); o.stop(t + 0.3);
      }
      if (st % 4 === 2 || (bar % 4 === 3 && st > 11)) { // hi-hat / přechod
        const n = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); n.buffer = this.noiseBuf; f.type = 'highpass'; f.frequency.value = 7000;
        g.gain.setValueAtTime(0.22, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.06); n.connect(f).connect(g).connect(this.out); n.start(t); n.stop(t + 0.08);
      }
      if (st === 4 || st === 12) { // tlesknutí
        const n = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); n.buffer = this.noiseBuf; f.type = 'bandpass'; f.frequency.value = 1600;
        g.gain.setValueAtTime(0.35, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.14); n.connect(f).connect(g).connect(this.out); n.start(t); n.stop(t + 0.16);
      }
      if (st % 4 !== 0) { // basa mimo kopák
        const o = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain(); o.type = 'sawtooth'; o.frequency.value = BASS[bar % 8];
        f.type = 'lowpass'; f.frequency.setValueAtTime(700, t); f.frequency.exponentialRampToValueAtTime(140, t + s16 * 0.9);
        g.gain.setValueAtTime(0.3, t); g.gain.exponentialRampToValueAtTime(0.001, t + s16 * 0.95); o.connect(f).connect(g).connect(this.out); o.start(t); o.stop(t + s16);
      }
      if (bar % 8 >= 4 && st % 2 === 0) { // melodie v druhé půlce
        const o = c.createOscillator(), g = c.createGain(); o.type = 'square'; o.frequency.value = LEAD[(st / 2 + bar) % 8];
        g.gain.setValueAtTime(0.07, t); g.gain.exponentialRampToValueAtTime(0.001, t + s16 * 1.6); o.connect(g).connect(this.out); o.start(t); o.stop(t + s16 * 1.7);
      }
      this.nextT += s16; this.step++;
    }
  }

  /* ---------------- průběh ---------------- */
  update(dt) {
    if (!this.active) return;
    const G = this.game; this.t += dt;
    this.schedule();
    const c = G.audio?.ctx;
    const beatF = c && this.out ? Math.max(0, (c.currentTime - (this.nextT - (this.step * 60) / BPM / 4)) * (BPM / 60)) : this.t * (BPM / 60);
    const bf = beatF % 1, pulse = Math.pow(1 - bf, 3), bar = Math.floor(beatF / 4), col = new THREE.Color(COLORS[bar % COLORS.length]);
    // hlasitost podle vzdálenosti hráče
    if (this.out) { const F = G.focus?.() || G.player, d = Math.hypot(F.x - S.x, F.z - S.z); this.out.gain.value = Math.max(0.04, Math.min(1, 55 / Math.max(20, d))) * 0.9; }
    // světla
    this.deckMat.emissive.copy(col); this.deckMat.emissiveIntensity = 0.8 + pulse * 2.5;
    for (const h of this.heads) { h.pivot.rotation.z = -1.1 + Math.sin(this.t * 0.9 + h.ph) * 0.45; h.pivot.rotation.x = Math.sin(this.t * 0.7 + h.ph * 1.7) * 0.7; h.m.opacity = 0.08 + pulse * 0.16; h.m.color.set(COLORS[(bar + Math.floor(h.ph)) % COLORS.length]); }
    const drop = bar % 8 >= 4;
    for (const L of this.lasers) { const a = (L.k / 13 - 0.5) * 1.5 + Math.sin(this.t * (drop ? 2.2 : 0.8) + L.k) * 0.25; L.pivot.rotation.set(a, 0, -1.32 + Math.sin(this.t * 1.3 + L.k * 0.6) * 0.12); L.m.opacity = drop ? 0.5 + pulse * 0.4 : 0.25; L.m.color.copy(drop ? col : new THREE.Color('#39ff14')); }
    this.spots.forEach((l, k) => { l.color.set(COLORS[(bar + k * 2) % COLORS.length]); l.intensity = 120 + pulse * 380; });
    this.strobe.intensity = drop && bf < 0.12 && Math.floor(beatF * 2) % 2 === 0 ? 2600 : 0;
    for (const [k, f] of this.flames.entries()) { const on = drop && Math.floor(beatF) % 4 === 0 ? Math.max(0, 1 - bf * 1.6) : 0; const s = on * (3.2 + Math.sin(this.t * 40 + k) * 0.5); f.scale.set(Math.max(0.01, s * 0.7), Math.max(0.01, s * 2.2), 1); f.position.y = 2 + s * 0.9; }
    this.drawLed(beatF, pulse, col);
    // DJ a dav
    animateHuman(this.dj, 0, dt, null); this.dj.position.y = this.gy + 1.58 + pulse * 0.06;
    this.crowd.beatF = beatF;
    for (const p of this.people) {
      if (this.crowd.dead[p.i]) continue;
      const hop = Math.max(0, Math.sin((beatF + p.ph * 0.03) * Math.PI)) * (drop ? 0.22 : 0.08);
      this.crowd.set(p.i, p.x, p.y + hop, p.z, Math.atan2(S.x - p.x, S.z - p.z) + Math.sin(this.t + p.ph) * 0.15, 0, 'hiphop', this.t);
    }
    this.crowd.updateCorpses?.(dt, (x, z) => G.city.surface(x, z));
    this.crowd.commit();
    // ohňostroj
    this.fwT = (this.fwT || 0) - dt;
    if (this.fwT <= 0) { this.fwT = drop ? 0.7 + Math.random() : 2.5 + Math.random() * 3; this.firework(); }
    this.updateFireworks(dt);
  }

  drawLed(beatF, pulse, col) {
    const g = this.ledG, W = 512, H = 256, hex = `#${col.getHexString()}`;
    g.fillStyle = '#05060a'; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 32; i++) { const h = (0.25 + 0.75 * Math.abs(Math.sin(i * 1.7 + beatF * 3.1))) * (0.35 + pulse * 0.65) * 150; g.fillStyle = i % 2 ? hex : '#ffffff'; g.globalAlpha = 0.55; g.fillRect(i * 16 + 2, H - h, 12, h); }
    g.globalAlpha = 1; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `900 ${64 + pulse * 10}px "Anton", "Arial Black", sans-serif`; g.fillStyle = '#ffffff'; g.fillText(Math.floor(beatF / 8) % 2 ? 'VELKÉ NÁMĚSTÍ' : 'JÍZDA V HRADCI', W / 2, 80);
    g.font = '900 30px "Anton", "Arial Black", sans-serif'; g.fillStyle = hex; g.fillText('OPEN AIR', W / 2, 135);
    this.ledT.needsUpdate = true;
  }

  firework() {
    const cx = S.x + (Math.random() - 0.3) * 50, cz = S.z + (Math.random() - 0.5) * 60, cy = this.gy + 38 + Math.random() * 22;
    const col = new THREE.Color(COLORS[Math.floor(Math.random() * COLORS.length)]);
    for (let k = 0; k < 90; k++) {
      const i = this.fwN++ % this.fwLife.length, a = Math.random() * Math.PI * 2, b = Math.acos(2 * Math.random() - 1), v = 9 + Math.random() * 5;
      this.fwPos.set([cx, cy, cz], i * 3); this.fwVel.set([Math.sin(b) * Math.cos(a) * v, Math.cos(b) * v, Math.sin(b) * Math.sin(a) * v], i * 3);
      this.fwCol.set([col.r, col.g, col.b], i * 3); this.fwLife[i] = 1.6 + Math.random() * 0.8;
    }
    this.fwPts.geometry.attributes.color.needsUpdate = true;
    this.game.audio?.noise?.(0.5, 0.25, 220);
  }
  updateFireworks(dt) {
    const P = this.fwPos, V = this.fwVel;
    for (let i = 0; i < this.fwLife.length; i++) {
      if (this.fwLife[i] <= 0) continue;
      this.fwLife[i] -= dt; const k = i * 3;
      if (this.fwLife[i] <= 0) { P[k + 1] = -9999; continue; }
      V[k + 1] -= 4.5 * dt; V[k] *= 1 - dt * 0.8; V[k + 2] *= 1 - dt * 0.8;
      P[k] += V[k] * dt; P[k + 1] += V[k + 1] * dt; P[k + 2] += V[k + 2] * dt;
    }
    this.fwPts.geometry.attributes.position.needsUpdate = true;
  }

  /** Cíle pro zbraně: lidé v davu. */
  targets() {
    const out = [], Cr = this.crowd;
    if (!this.active || !Cr) return out;
    Cr._uid ||= 'party';
    for (let i = 0; i < Cr.cap; i++) {
      if (!Cr.vis[i] || Cr.dead[i]) continue;
      out.push({ key: `party:${i}`, crowd: Cr, ci: i, mesh: { position: { x: Cr.x[i], y: Cr.y[i], z: Cr.z[i] } }, kill: (dir, boom) => Cr.kill(i, dir, boom?.vel || null) });
    }
    return out;
  }

  stop() {
    if (!this.active) return;
    const G = this.game, scene = G.scene;
    this.active = false;
    try { this.out?.gain.setTargetAtTime(0, G.audio.ctx.currentTime, 0.15); const o = this.out; setTimeout(() => o?.disconnect(), 900); } catch { /* nic */ }
    this.out = null;
    scene.remove(this.group, this.dj, this.fwPts);
    this.crowd.hideAll(true); scene.remove(this.crowd.group);
    this.group.traverse((o) => { o.geometry?.dispose?.(); });
    this.endBtn?.remove();
    G.toast?.('Party skončila');
  }
}
