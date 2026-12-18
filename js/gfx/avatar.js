// Spielfiguren: eigener, verspielter Stil mit großem Kopf, glänzenden Augen, Frisuren und Sportkleidung.
// Jede Figur hat Gelenke (Schultern, Ellbogen, Hüfte, Kopf) für Animationen in allen Spielen.
// Blickrichtung der Figur ist -z.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { addRim, canvasTexture } from './core.js';

export const SKIN_TONES = ['#ffdcc4', '#f7c9a4', '#eab58e', '#d39a6a', '#a8714a', '#7a4e33'];
export const HAIR_COLORS = ['#2a1a12', '#4a2f1c', '#7b4a22', '#b86b2a', '#e0b04f', '#f1dfa6', '#1c1c24', '#8a8f9c', '#c0392b'];
export const HAIR_STYLES = ['short', 'swoop', 'spiky', 'bob', 'ponytail', 'bun', 'curly', 'buzz'];

const HR = 0.182; // Kopfradius
export const BODY = {
  headY: 1.37, // Kopfmitte über dem Boden
  eyeY: 1.375,
  shoulderY: 1.09,
  shoulderX: 0.178,
  upperArm: 0.23,
  foreArm: 0.21,
  hipY: 0.56,
  height: 1.58,
};

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** Aussehen aus Name/ID ableiten, damit jeder Spieler in allen Spielen gleich aussieht. */
export function lookFor(player = {}) {
  const key = String(player.look || player.name || player.id || 'x');
  const h = hashStr(key);
  const h2 = hashStr(key + '#');
  return {
    shirt: player.color || '#3b82f6',
    skin: SKIN_TONES[h % SKIN_TONES.length],
    hair: HAIR_COLORS[(h >>> 5) % HAIR_COLORS.length],
    style: HAIR_STYLES[(h2 >>> 3) % HAIR_STYLES.length],
    shorts: ['#26324d', '#2b2d42', '#f4f4f6', '#3a3f4b'][(h2 >>> 9) % 4],
    brows: (h2 >>> 13) % 3,
  };
}

// ---------- Geometrie-Hilfen ----------

/** Flache Form auf die Kopfkugel legen (Mund, Wangen, Augenbrauen). dir: Mitte der Form auf der Kugel (+z vorne). */
function sphereDecal(geo, dir, r = HR, lift = 0.0012) {
  const n = dir.clone().normalize();
  const t = V(0, 1, 0).cross(n).normalize();
  const b = n.clone().cross(t);
  const pos = geo.attributes.position;
  const p = new THREE.Vector3();
  const nor = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i), v = pos.getY(i);
    p.copy(n).multiplyScalar(r).addScaledVector(t, u).addScaledVector(b, v).normalize();
    nor[i * 3] = p.x; nor[i * 3 + 1] = p.y; nor[i * 3 + 2] = p.z;
    p.multiplyScalar(r + lift);
    pos.setXYZ(i, p.x, p.y, p.z);
  }
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return geo;
}

/** Röhre mit veränderlichem Radius entlang einer Kurve */
export function taperTube(curve, radiusAt, tubular = 32, radial = 14) {
  const frames = curve.computeFrenetFrames(tubular, false);
  const pos = [], nor = [], uv = [], idx = [];
  for (let i = 0; i <= tubular; i++) {
    const u = i / tubular;
    const c = curve.getPointAt(u);
    const N = frames.normals[i], B = frames.binormals[i];
    const r = radiusAt(u);
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const nx = Math.cos(a) * N.x + Math.sin(a) * B.x;
      const ny = Math.cos(a) * N.y + Math.sin(a) * B.y;
      const nz = Math.cos(a) * N.z + Math.sin(a) * B.z;
      pos.push(c.x + nx * r, c.y + ny * r, c.z + nz * r);
      nor.push(nx, ny, nz);
      uv.push(u, j / radial);
    }
  }
  for (let i = 0; i < tubular; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * (radial + 1) + j, b = a + radial + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

function lathe(profile, segments = 48) {
  // Profil glätten: Catmull-Rom durch die Punkte
  const curve = new THREE.SplineCurve(profile.map(([r, y]) => new THREE.Vector2(r, y)));
  const pts = curve.getSpacedPoints(48).map((p) => new THREE.Vector2(Math.max(0, p.x), p.y));
  pts[0].x = 0; pts[pts.length - 1].x = 0;
  const g = new THREE.LatheGeometry(pts, segments);
  g.computeVertexNormals();
  return g;
}

// ---------- Frisuren ----------
// Die Haare sind eine Kugelschale um den Kopf. Außerhalb der Haarlinie wird sie unter die Haut gezogen,
// so entsteht eine saubere, weiche Haarkante. vol: zusätzliches Volumen.

const HAIR_DEF = {
  short: { front: 0.42, side: 0.1, back: -0.42, bangs: [0.06, 7], vol: 0.035, top: 0.05 },
  swoop: { front: 0.34, side: 0.08, back: -0.4, swoop: 0.22, vol: 0.04, top: 0.08 },
  spiky: { front: 0.44, side: 0.14, back: -0.36, bangs: [0.07, 4], vol: 0.03, top: 0.03, spikes: true },
  bob: { front: 0.3, side: -0.62, back: -0.66, bangs: [0.03, 11], vol: 0.05, top: 0.05, flare: 0.06, bob: true },
  ponytail: { front: 0.4, side: 0.06, back: -0.3, vol: 0.03, top: 0.03, tail: true },
  bun: { front: 0.5, side: 0.12, back: -0.36, vol: 0.022, top: 0.02, bun: true },
  curly: { front: 0.4, side: 0.12, back: -0.42, vol: 0.02, top: 0.02, curls: true },
  buzz: { front: 0.5, side: 0.16, back: -0.38, vol: 0.012, top: 0.0 },
};

const geoCache = new Map();
function cached(key, make) {
  if (!geoCache.has(key)) geoCache.set(key, make());
  return geoCache.get(key);
}

function hairShell(style) {
  return cached('hair:' + style, () => {
    const d = HAIR_DEF[style] || HAIR_DEF.short;
    const g = new THREE.SphereGeometry(HR, 128, 128);
    const pos = g.attributes.position;
    const p = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i).normalize();
      const phi = Math.atan2(p.x, p.z); // 0 = vorne
      const a = Math.abs(phi) / Math.PI; // 0 vorne … 1 hinten
      let h;
      if (d.bob) {
        h = d.front + (d.side - d.front) * smooth(0.2, 0.3, a) + (d.back - d.side) * smooth(0.5, 1, a);
      } else {
        h = d.front + (d.side - d.front) * smooth(0.1, 0.48, a) + (d.back - d.side) * smooth(0.52, 0.95, a);
      }
      if (d.bangs && a < 0.24) {
        const k = 1 - a / 0.24;
        h -= d.bangs[0] * (0.5 + 0.5 * Math.cos(phi * d.bangs[1] * 2)) * k;
      }
      if (d.swoop) h += d.swoop * Math.max(0, 1 - a / 0.3) * (p.x > 0 ? 0.9 : -0.55) * Math.min(1, Math.abs(p.x) * 4);
      const sd = p.y - h;
      const m = smooth(-0.05, 0.03, sd);
      let vol = d.vol + d.top * Math.max(0, p.y) ** 2;
      if (d.flare) vol += d.flare * smooth(0.25, -0.45, p.y) * smooth(0.15, 0.4, a);
      if (d.swoop) vol += 0.04 * Math.max(0, p.y) * Math.max(0, p.z) * (0.5 + 0.5 * Math.sign(p.x));
      // an der Haarlinie dünn, darüber voller
      const thick = 0.014 + (vol + 0.02) * smooth(0.0, d.bob ? 0.12 : 0.2, sd);
      const rOut = HR * (1 + thick);
      const rIn = HR * 0.93;
      const r = rIn + (rOut - rIn) * m;
      pos.setXYZ(i, p.x * r, p.y * r, p.z * r);
    }
    g.computeVertexNormals();
    const parts = [g];
    if (d.spikes) {
      // geschwungene Strähnen-Spitzen um Oberkopf und Hinterkopf
      const n = 9;
      for (let i = 0; i < n; i++) {
        const t = i / (n - 1);
        const az = (t - 0.5) * 2.9;
        const el = 0.5 + 0.42 * Math.sin(t * Math.PI);
        const dir = V(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).normalize();
        const len = 0.07 + 0.03 * Math.sin(t * Math.PI) + ((i * 37) % 5) * 0.004;
        const out = dir.clone().add(V(0, 0.55, -0.2)).normalize();
        const base = dir.clone().multiplyScalar(HR * 0.96);
        const curve = new THREE.QuadraticBezierCurve3(base, base.clone().addScaledVector(out, len * 0.6), base.clone().addScaledVector(out, len).add(V(0, 0.012, -0.022)));
        parts.push(taperTube(curve, (u) => 0.046 * (1 - u) ** 1.1 + 0.009, 16, 14));
        const tip = new THREE.SphereGeometry(0.009, 12, 8);
        const e = curve.getPoint(1);
        tip.translate(e.x, e.y, e.z);
        parts.push(tip);
      }
      // Stirnsträhnen
      for (const x of [-0.055, 0, 0.055]) {
        const dir = V(x * 2.2, 0.7, 0.62).normalize();
        const base = dir.clone().multiplyScalar(HR * 0.97);
        const out = V(x * 1.5, 0.9, 0.5).normalize();
        const curve = new THREE.QuadraticBezierCurve3(base, base.clone().addScaledVector(out, 0.035), base.clone().addScaledVector(out, 0.06).add(V(0, -0.012, 0.018)));
        parts.push(taperTube(curve, (u) => 0.034 * (1 - u) ** 1.1 + 0.008, 12, 12));
        const tip = new THREE.SphereGeometry(0.008, 12, 8);
        const e = curve.getPoint(1);
        tip.translate(e.x, e.y, e.z);
        parts.push(tip);
      }
    }
    if (d.curls) {
      // Locken: viele kleine Kugeln auf der Haarfläche
      const N = 90;
      for (let i = 0; i < N; i++) {
        const y = 1 - (i + 0.5) / N * 2;
        const rr = Math.sqrt(1 - y * y);
        const th = i * 2.39996;
        const dir = V(Math.cos(th) * rr, y, Math.sin(th) * rr);
        const phi = Math.atan2(dir.x, dir.z);
        const a = Math.abs(phi) / Math.PI;
        const h = d.front + (d.side - d.front) * smooth(0.1, 0.48, a) + (d.back - d.side) * smooth(0.52, 0.95, a);
        if (dir.y < h + 0.06) continue;
        const s = new THREE.SphereGeometry(0.043 + 0.012 * ((i * 7) % 3) / 2, 16, 12);
        s.translate(dir.x * HR * 1.06, dir.y * HR * 1.06, dir.z * HR * 1.06);
        parts.push(s);
      }
    }
    if (d.tail) {
      const curve = new THREE.CatmullRomCurve3([V(0, 0.05, -HR * 0.95), V(0, 0.0, -HR * 1.35), V(0, -0.12, -HR * 1.45), V(0, -0.24, -HR * 1.3)]);
      parts.push(taperTube(curve, (u) => 0.045 * (1 - u * 0.55) + 0.012 * Math.sin(u * Math.PI), 40, 16));
    }
    if (d.bun) {
      const s = new THREE.SphereGeometry(0.068, 32, 24);
      s.translate(0, HR * 1.02, -HR * 0.42);
      parts.push(s);
    }
    const merged = mergeGeometries(parts.map((x) => x.toNonIndexed ? (x.index ? x.toNonIndexed() : x) : x), false);
    // Glatte Normalen nur innerhalb der Teile: Teile wurden schon berechnet
    return merged;
  });
}

function hairTie(style) {
  const d = HAIR_DEF[style] || {};
  if (d.tail) {
    const t = new THREE.TorusGeometry(0.036, 0.012, 12, 28);
    t.translate(0, 0.02, -HR * 1.18);
    return t;
  }
  if (d.bun) {
    const t = new THREE.TorusGeometry(0.05, 0.012, 12, 28);
    t.rotateX(Math.PI / 2 - 0.5);
    t.translate(0, HR * 0.98, -HR * 0.38);
    return t;
  }
  return null;
}

// ---------- Materialien ----------

const matCache = new Map();
function mat(key, make) {
  if (!matCache.has(key)) matCache.set(key, make());
  return matCache.get(key);
}

const skinMat = (c) => mat('skin' + c, () => addRim(new THREE.MeshPhysicalMaterial({
  color: c, roughness: 0.52, sheen: 0.35, sheenColor: new THREE.Color('#ffb59c'), sheenRoughness: 0.5,
}), { color: '#fff1e6', strength: 0.22, power: 2.8 }));
const clothMat = (c, rough = 0.68) => mat('cloth' + c + rough, () => addRim(new THREE.MeshPhysicalMaterial({
  color: c, roughness: rough, sheen: 0.6, sheenColor: new THREE.Color(c).lerp(new THREE.Color('#ffffff'), 0.55), sheenRoughness: 0.45,
}), { color: '#ffffff', strength: 0.18, power: 2.6 }));
const hairMat = (c) => mat('hair' + c, () => addRim(new THREE.MeshPhysicalMaterial({
  color: c, roughness: 0.42, sheen: 0.8, sheenColor: new THREE.Color(c).lerp(new THREE.Color('#ffe9c9'), 0.5), sheenRoughness: 0.3,
  clearcoat: 0.25, clearcoatRoughness: 0.35,
}), { color: '#fff3e0', strength: 0.16, power: 3 }));
const plainMat = (c, rough = 0.5, extra = {}) => mat('plain' + c + rough + JSON.stringify(extra), () => new THREE.MeshPhysicalMaterial({ color: c, roughness: rough, ...extra }));
const eyeMat = () => mat('eye', () => new THREE.MeshPhysicalMaterial({ color: '#21140e', roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.04 }));
const glintMat = () => mat('glint', () => { const m = new THREE.MeshBasicMaterial({ color: '#ffffff' }); m.color.setScalar(2.2); return m; });
const lineMat = () => mat('line', () => new THREE.MeshStandardMaterial({ color: '#4a1d1b', roughness: 0.6 }));
const blushMat = () => mat('blush', () => new THREE.MeshBasicMaterial({ color: '#ff6f7d', transparent: true, opacity: 0.32, depthWrite: false }));

function darker(c, k = 0.82) { return '#' + new THREE.Color(c).multiplyScalar(k).getHexString(); }

// ---------- Kopf ----------

function texDecal(key, w, h, dir, draw, lift = 0.0016) {
  const geo = cached('dg' + key, () => sphereDecal(new THREE.PlaneGeometry(w, h, 24, 16), dir, HR, lift));
  const m = mat('dm' + key, () => new THREE.MeshStandardMaterial({
    map: canvasTexture(512, Math.round(512 * h / w), draw), transparent: true, roughness: 0.55,
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
  }));
  const mesh = new THREE.Mesh(geo, m);
  mesh.renderOrder = 3;
  return mesh;
}

function buildHead(look) {
  const head = new THREE.Group();
  const skin = skinMat(look.skin);
  const ball = new THREE.Mesh(cached('head', () => new THREE.SphereGeometry(HR, 72, 54)), skin);
  ball.castShadow = true;
  ball.receiveShadow = true;
  head.add(ball);
  // Gesicht: zuerst nach +z gebaut, dann zur Blickrichtung (-z) gedreht
  const face = new THREE.Group();
  face.rotation.y = Math.PI;
  head.add(face);

  // Augen
  const eyes = [];
  for (const s of [-1, 1]) {
    const dir = V(s * 0.33, 0.04, 0.94).normalize();
    const eye = new THREE.Group();
    eye.position.copy(dir).multiplyScalar(HR - 0.003);
    eye.quaternion.setFromUnitVectors(V(0, 0, 1), dir);
    const bean = new THREE.Mesh(cached('eyeBean', () => new THREE.SphereGeometry(1, 32, 24)), eyeMat());
    bean.scale.set(0.0255, 0.038, 0.017);
    eye.add(bean);
    const g1 = new THREE.Mesh(cached('glint', () => new THREE.SphereGeometry(1, 12, 10)), glintMat());
    g1.scale.set(0.0078, 0.0088, 0.0045);
    g1.position.set(-0.008, 0.013, 0.0135);
    const g2 = g1.clone();
    g2.scale.multiplyScalar(0.5);
    g2.position.set(0.0075, -0.012, 0.0138);
    eye.add(g1, g2);
    face.add(eye);
    eyes.push(eye);
  }
  // Augenbrauen
  const brows = [];
  const browGeo = cached('brow', () => { const c = new THREE.CapsuleGeometry(0.0062, 0.034, 6, 10); c.rotateZ(Math.PI / 2); return c; });
  const browMat = hairMat(darker(look.hair, 0.8));
  for (const s of [-1, 1]) {
    const dir = V(s * 0.33, 0.33, 0.885).normalize();
    const b = new THREE.Mesh(browGeo, browMat);
    b.position.copy(dir).multiplyScalar(HR + 0.002);
    b.quaternion.setFromUnitVectors(V(0, 0, 1), dir);
    b.rotateZ(s * (look.brows === 1 ? 0.18 : look.brows === 2 ? -0.08 : 0.06));
    b.userData.base = b.position.clone();
    b.userData.rot = b.rotation.z;
    face.add(b);
    brows.push(b);
  }
  // Nase
  const nose = new THREE.Mesh(cached('nose', () => new THREE.SphereGeometry(0.019, 20, 14)), skin);
  nose.scale.set(1.15, 0.85, 0.85);
  nose.position.copy(V(0, -0.075, 1).normalize().multiplyScalar(HR - 0.002));
  face.add(nose);
  // Wangen
  for (const s of [-1, 1]) {
    const geo = cached('blush' + s, () => sphereDecal(new THREE.CircleGeometry(1, 32).scale(0.03, 0.018, 1), V(s * 0.55, -0.2, 0.81), HR, 0.0009));
    const m = new THREE.Mesh(geo, blushMat());
    m.renderOrder = 2;
    face.add(m);
  }
  // Ohren
  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(cached('ear', () => new THREE.SphereGeometry(1, 24, 18)), skin);
    ear.scale.set(0.022, 0.04, 0.03);
    ear.position.set(s * HR * 0.97, -0.012, 0.0);
    ear.castShadow = true;
    face.add(ear);
    if ((HAIR_DEF[look.style] || {}).bob) ear.visible = false;
  }
  // Münder (je nach Ausdruck einer sichtbar)
  const mouths = {};
  const arcTube = (k, w = 0.05, y0 = -0.42, r = 0.0058) => {
    const pts = [];
    for (let i = 0; i <= 16; i++) {
      const t = i / 16 * 2 - 1;
      const x = t * w, y = y0 * HR + k * t * t;
      const z = Math.sqrt(Math.max(0, HR * HR - x * x - y * y));
      pts.push(V(x, y, z).normalize().multiplyScalar(HR + 0.0015));
    }
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, r, 8, false);
  };
  mouths.smile = new THREE.Mesh(cached('mSmile', () => arcTube(0.016)), lineMat());
  mouths.sad = new THREE.Mesh(cached('mSad', () => arcTube(-0.012, 0.035, -0.48)), lineMat());
  mouths.flat = new THREE.Mesh(cached('mFlat', () => arcTube(0.002, 0.028, -0.46)), lineMat());
  // Offenes Lachen und „Oh“: als Textur auf einem fein unterteilten Netz, damit es der Kopfrundung folgt
  mouths.open = texDecal('open', 0.092, 0.05, V(0, -0.36, 0.93), (g, w, h) => {
    g.beginPath();
    g.moveTo(w * 0.04, h * 0.12);
    g.quadraticCurveTo(w * 0.5, h * 0.2, w * 0.96, h * 0.12);
    g.bezierCurveTo(w * 0.95, h * 1.05, w * 0.05, h * 1.05, w * 0.04, h * 0.12);
    g.closePath();
    g.fillStyle = '#5c181d';
    g.fill();
    g.save();
    g.clip();
    g.fillStyle = '#ff7a88';
    g.beginPath(); g.ellipse(w * 0.5, h * 0.92, w * 0.27, h * 0.3, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#fffaf3';
    g.fillRect(0, 0, w, h * 0.26);
    g.restore();
  });
  mouths.o = texDecal('o', 0.05, 0.05, V(0, -0.43, 0.9), (g, w, h) => {
    g.fillStyle = '#5c181d';
    g.beginPath(); g.ellipse(w / 2, h / 2, w * 0.34, h * 0.42, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#ff7a88';
    g.beginPath(); g.ellipse(w / 2, h * 0.72, w * 0.2, h * 0.13, 0, 0, Math.PI * 2); g.fill();
  });
  for (const [k, m] of Object.entries(mouths)) { m.visible = k === 'smile'; face.add(m); }

  // Haare
  const hair = new THREE.Mesh(hairShell(look.style), hairMat(look.hair));
  hair.castShadow = true;
  face.add(hair);
  const tieGeo = hairTie(look.style);
  if (tieGeo) face.add(new THREE.Mesh(tieGeo, clothMat(look.shirt, 0.4)));

  return { head, face, eyes, brows, mouths, ball };
}

// ---------- Körper ----------

const TORSO = [[0.0, 0.66], [0.13, 0.665], [0.152, 0.7], [0.163, 0.78], [0.168, 0.88], [0.17, 0.97], [0.164, 1.04], [0.148, 1.09], [0.115, 1.13], [0.07, 1.165], [0.0, 1.18]];
const SHORTS = [[0.0, 0.53], [0.148, 0.535], [0.158, 0.6], [0.16, 0.68], [0.156, 0.74], [0.0, 0.745]];

function buildArm(side, look) {
  const shirt = clothMat(look.shirt);
  const skin = skinMat(look.skin);
  const shoulder = new THREE.Group();
  shoulder.position.set(side * BODY.shoulderX, BODY.shoulderY, 0);
  const upper = new THREE.Group();
  shoulder.add(upper);
  const ua = new THREE.Mesh(cached('upperArm', () => new THREE.CapsuleGeometry(0.044, BODY.upperArm - 0.06, 8, 18)), skin);
  ua.position.y = -BODY.upperArm / 2;
  ua.castShadow = true;
  upper.add(ua);
  const sleeve = new THREE.Mesh(cached('sleeve', () => new THREE.CapsuleGeometry(0.06, 0.07, 10, 20)), shirt);
  sleeve.position.y = -0.045;
  sleeve.castShadow = true;
  upper.add(sleeve);
  const cuff = new THREE.Mesh(cached('cuff', () => { const t = new THREE.TorusGeometry(0.058, 0.009, 10, 28); t.rotateX(Math.PI / 2); return t; }), clothMat('#ffffff', 0.6));
  cuff.position.y = -0.105;
  upper.add(cuff);
  const elbow = new THREE.Group();
  elbow.position.y = -BODY.upperArm;
  upper.add(elbow);
  const fa = new THREE.Mesh(cached('foreArm', () => new THREE.CapsuleGeometry(0.04, BODY.foreArm - 0.06, 8, 18)), skin);
  fa.position.y = -BODY.foreArm / 2 + 0.01;
  fa.castShadow = true;
  elbow.add(fa);
  const hand = new THREE.Group();
  hand.position.y = -BODY.foreArm;
  elbow.add(hand);
  const palm = new THREE.Mesh(cached('palm', () => new THREE.SphereGeometry(1, 28, 20)), skin);
  palm.scale.set(0.042, 0.05, 0.036);
  palm.position.y = -0.02;
  palm.castShadow = true;
  hand.add(palm);
  const thumb = new THREE.Mesh(cached('thumb', () => new THREE.CapsuleGeometry(0.014, 0.022, 6, 10)), skin);
  thumb.position.set(-side * 0.026, -0.006, -0.02);
  thumb.rotation.set(0.5, 0, side * 0.7);
  hand.add(thumb);
  // Griffpunkt für Schläger/Kugel
  const grip = new THREE.Group();
  grip.position.set(0, -0.035, -0.005);
  hand.add(grip);
  return { shoulder, upper, elbow, hand, grip, side };
}

function buildLeg(side, look) {
  const skin = skinMat(look.skin);
  const hip = new THREE.Group();
  hip.position.set(side * 0.078, BODY.hipY, 0);
  const leg = new THREE.Mesh(cached('leg', () => new THREE.CapsuleGeometry(0.05, 0.36, 8, 18)), skin);
  leg.position.y = -0.27;
  leg.castShadow = true;
  hip.add(leg);
  const shortLeg = new THREE.Mesh(cached('shortLeg', () => new THREE.CylinderGeometry(0.078, 0.084, 0.13, 28, 1, false)), clothMat(look.shorts, 0.7));
  shortLeg.position.y = -0.02;
  shortLeg.castShadow = true;
  hip.add(shortLeg);
  if (look.barefoot) {
    // barfuß (Strand): Fuß mit angedeuteten Zehen
    const foot = new THREE.Group();
    foot.position.y = -BODY.hipY;
    hip.add(foot);
    const sole = new THREE.Mesh(cached('bareFoot', () => new RoundedBoxGeometry(0.084, 0.05, 0.18, 4, 0.024)), skin);
    sole.position.set(0, 0.026, -0.03);
    sole.castShadow = true;
    foot.add(sole);
    const ball = new THREE.Mesh(cached('bareToes', () => new THREE.SphereGeometry(1, 18, 12)), skin);
    ball.scale.set(0.046, 0.026, 0.04);
    ball.position.set(0, 0.024, -0.105);
    foot.add(ball);
    const heel = new THREE.Mesh(cached('bareHeel', () => new THREE.SphereGeometry(1, 16, 12)), skin);
    heel.scale.set(0.04, 0.032, 0.036);
    heel.position.set(0, 0.034, 0.045);
    foot.add(heel);
    return { hip, foot, side };
  }
  const sock = new THREE.Mesh(cached('sock', () => new THREE.CylinderGeometry(0.053, 0.052, 0.1, 24)), clothMat('#ffffff', 0.8));
  sock.position.y = -BODY.hipY + 0.13;
  hip.add(sock);
  const stripe = new THREE.Mesh(cached('sockStripe', () => new THREE.CylinderGeometry(0.0535, 0.0535, 0.016, 24)), clothMat(look.shirt, 0.7));
  stripe.position.y = -BODY.hipY + 0.16;
  hip.add(stripe);
  const foot = new THREE.Group();
  foot.position.y = -BODY.hipY;
  hip.add(foot);
  const shoe = new THREE.Mesh(cached('shoe', () => new RoundedBoxGeometry(0.105, 0.08, 0.21, 5, 0.035)), plainMat(look.shirt, 0.45, { clearcoat: 0.4, clearcoatRoughness: 0.3 }));
  shoe.position.set(0, 0.05, -0.028);
  shoe.castShadow = true;
  const sole = new THREE.Mesh(cached('sole', () => new RoundedBoxGeometry(0.112, 0.032, 0.222, 4, 0.014)), plainMat('#fbfbfb', 0.6));
  sole.position.set(0, 0.016, -0.03);
  sole.castShadow = true;
  const toe = new THREE.Mesh(cached('toe', () => new THREE.SphereGeometry(1, 20, 14, 0, Math.PI * 2, 0, Math.PI / 2)), plainMat('#fbfbfb', 0.5));
  toe.scale.set(0.05, 0.03, 0.045);
  toe.rotation.x = -Math.PI / 2 - 0.4;
  toe.position.set(0, 0.035, -0.11);
  foot.add(shoe, sole, toe);
  return { hip, foot, side };
}

export class Character {
  /** look: siehe lookFor(); opts: { shadows } */
  constructor(look) {
    this.look = look;
    const root = new THREE.Group();
    root.name = 'character';
    this.root = root;
    const body = new THREE.Group(); // Oberkörper (dreht/neigt sich), Beine hängen an root
    root.add(body);
    this.body = body;
    this.legs = { [-1]: buildLeg(-1, look), [1]: buildLeg(1, look) };
    root.add(this.legs[-1].hip, this.legs[1].hip);

    const torso = new THREE.Mesh(cached('torso', () => { const g = lathe(TORSO, 56); g.scale(1, 1, 0.8); return g; }), clothMat(look.shirt));
    torso.castShadow = true; torso.receiveShadow = true;
    body.add(torso);
    this.torso = torso;
    const shorts = new THREE.Mesh(cached('shorts', () => { const g = lathe(SHORTS, 48); g.scale(1, 1, 0.82); return g; }), clothMat(look.shorts, 0.7));
    shorts.castShadow = true;
    body.add(shorts);
    // Kragen und Seitenstreifen
    const collar = new THREE.Mesh(cached('collar', () => { const t = new THREE.TorusGeometry(0.068, 0.013, 12, 36); t.rotateX(Math.PI / 2); t.scale(1, 1, 0.85); return t; }), clothMat('#ffffff', 0.6));
    collar.position.y = 1.158;
    body.add(collar);
    const neck = new THREE.Mesh(cached('neck', () => new THREE.CylinderGeometry(0.048, 0.055, 0.09, 20)), skinMat(look.skin));
    neck.position.y = 1.2;
    body.add(neck);
    // Brust-Emblem: kleiner Stern
    const star = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? 0.012 : 0.028, a = (i / 10) * Math.PI * 2 + Math.PI / 2;
      if (i === 0) star.moveTo(Math.cos(a) * r, Math.sin(a) * r); else star.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    const emb = new THREE.Mesh(cached('emblem', () => new THREE.ShapeGeometry(star, 4)), plainMat('#ffffff', 0.5));
    emb.position.set(-0.07, 1.0, -0.127);
    emb.rotation.set(-0.08, Math.PI + 0.35, 0);
    emb.scale.setScalar(0.9);
    body.add(emb);

    this.arms = { [-1]: buildArm(-1, look), [1]: buildArm(1, look) };
    body.add(this.arms[-1].shoulder, this.arms[1].shoulder);

    const h = buildHead(look);
    this.headPivot = new THREE.Group();
    this.headPivot.position.y = 1.2;
    body.add(this.headPivot);
    h.head.position.y = BODY.headY - 1.2;
    this.headPivot.add(h.head);
    Object.assign(this, { head: h.head, face: h.face, eyes: h.eyes, brows: h.brows, mouths: h.mouths });

    this.t = Math.random() * 10;
    this.blinkIn = 1 + Math.random() * 3;
    this.blink = 0;
    this.expr = 'smile';
    this.exprTimer = 0;
    this.look2 = { yaw: 0, pitch: 0, ty: 0, tp: 0 };
    this.anim = null; // { kind, t }
    this.rest();
  }

  /** Grundhaltung: Arme leicht vom Körper, Ellbogen etwas gebeugt */
  rest() {
    for (const s of [-1, 1]) {
      const a = this.arms[s];
      a.shoulder.rotation.set(0, 0, 0);
      a.upper.rotation.set(0.05, 0, s * 0.16);
      a.elbow.rotation.set(0.25, 0, 0);
      a.hand.rotation.set(0, 0, 0);
      this.legs[s].hip.rotation.set(0, 0, s * 0.02);
    }
    this.body.rotation.set(0, 0, 0);
    this.body.position.set(0, 0, 0);
  }

  /** Arm-Haltung am Schultergelenk: x > 0 hebt den Arm nach vorne, z > 0 (rechts) nach außen; elbow > 0 beugt den Unterarm nach vorne */
  armPose(side, x, y, z, elbow = 0.25, wrist = 0) {
    const a = this.arms[side];
    a.upper.rotation.set(x, y, z);
    a.elbow.rotation.set(elbow, 0, 0);
    a.hand.rotation.set(wrist, 0, 0);
  }

  /** 'smile' | 'open' | 'o' | 'sad' | 'flat'; für secs Sekunden, danach wieder Lächeln */
  setExpression(kind, secs = 0) {
    this.expr = kind;
    this.exprTimer = secs;
    for (const [k, m] of Object.entries(this.mouths)) m.visible = k === kind;
    const up = kind === 'open' || kind === 'o' ? 0.006 : kind === 'sad' ? -0.002 : 0;
    const tilt = kind === 'sad' ? -0.25 : kind === 'flat' ? 0.15 : 0;
    this.brows.forEach((b, i) => {
      const s = i === 0 ? -1 : 1;
      b.position.copy(b.userData.base);
      b.position.y += up;
      b.rotation.z = b.userData.rot + s * tilt;
    });
  }

  /** Kopf zu einem Punkt drehen (Weltkoordinaten) */
  lookAt(world) {
    if (!world) { this.look2.ty = 0; this.look2.tp = 0; return; }
    const local = this.root.worldToLocal(world.clone());
    const dx = local.x, dy = local.y - BODY.headY, dz = -local.z;
    this.look2.ty = Math.max(-0.9, Math.min(0.9, Math.atan2(-dx, Math.max(0.05, dz))));
    this.look2.tp = Math.max(-0.45, Math.min(0.5, Math.atan2(dy, Math.hypot(dx, dz))));
  }

  /** Kurze Animation: 'cheer' (jubeln), 'sad' (enttäuscht), 'clap' */
  play(kind, secs = 1.6) {
    this.anim = { kind, t: 0, secs };
    if (kind === 'cheer' || kind === 'clap') this.setExpression('open', secs);
    if (kind === 'sad') this.setExpression('sad', secs);
  }

  /** Pro Bild aufrufen. opts.pose: false = Arme werden vom Spiel gesteuert */
  update(dt, { idleArms = true } = {}) {
    this.t += dt;
    // Blinzeln
    this.blinkIn -= dt;
    if (this.blinkIn <= 0) { this.blink = 0.14; this.blinkIn = 1.8 + Math.random() * 3.5; }
    if (this.blink > 0) this.blink -= dt;
    const bl = this.blink > 0 ? Math.abs(Math.sin((this.blink / 0.14) * Math.PI)) : 0;
    for (const e of this.eyes) e.scale.y = 1 - bl * 0.9;
    // Ausdruck zurücksetzen
    if (this.exprTimer > 0) {
      this.exprTimer -= dt;
      if (this.exprTimer <= 0 && this.expr !== 'smile') this.setExpression('smile');
    }
    // Atmen
    const br = Math.sin(this.t * 2.1);
    this.torso.scale.set(1 + br * 0.006, 1 + br * 0.008, 1 + br * 0.006);
    this.headPivot.position.y = 1.2 + br * 0.003;
    // Kopf
    const k = 1 - Math.exp(-dt * 6);
    this.look2.yaw += (this.look2.ty - this.look2.yaw) * k;
    this.look2.pitch += (this.look2.tp - this.look2.pitch) * k;
    this.headPivot.rotation.set(-this.look2.pitch * 0.8, this.look2.yaw, Math.sin(this.t * 0.9) * 0.025);

    if (idleArms) {
      for (const s of [-1, 1]) {
        this.arms[s].upper.rotation.set(0.05 + Math.sin(this.t * 1.3 + s) * 0.03, 0, s * (0.16 + br * 0.01));
        this.arms[s].elbow.rotation.set(0.25, 0, 0);
      }
    }
    // Animationen
    if (this.anim) {
      const a = this.anim;
      a.t += dt;
      const u = a.t / a.secs;
      if (u >= 1) { this.anim = null; this.root.position.y = this.baseY ?? 0; this.body.rotation.x = 0; }
      else if (a.kind === 'cheer') {
        const jump = Math.max(0, Math.sin(a.t * 9)) * 0.12 * (1 - u);
        this.body.position.y = 0;
        this.root.position.y = (this.baseY ?? 0) + jump;
        for (const s of [-1, 1]) {
          this.arms[s].upper.rotation.set(2.75 + Math.sin(a.t * 14 + s) * 0.2, 0, s * 0.35);
          this.arms[s].elbow.rotation.set(0.2, 0, 0);
        }
      } else if (a.kind === 'clap') {
        const c = Math.abs(Math.sin(a.t * 10));
        for (const s of [-1, 1]) {
          this.arms[s].upper.rotation.set(1.0, 0, -s * (0.05 + c * 0.3));
          this.arms[s].elbow.rotation.set(1.1, 0, 0);
        }
      } else if (a.kind === 'sad') {
        this.body.rotation.x = -0.12 * Math.min(1, a.t * 3); // nach vorn sacken
        this.look2.tp = -0.4;
        for (const s of [-1, 1]) {
          this.arms[s].upper.rotation.set(0.1, 0, s * 0.05);
          this.arms[s].elbow.rotation.set(0.1, 0, 0);
        }
      }
    }
  }

  setVisible(v) { this.root.visible = v; }

  dispose() { this.root.removeFromParent(); }
}

// ---------- Hand mit Fingern (Ich-Perspektive) ----------
// Koordinaten wie am Arm: Ursprung am Handgelenk, Finger zeigen nach -y, Handfläche nach -side·x, Daumen nach -z.
const FINGERS = [
  { z: -0.0275, l: [0.034, 0.029], r: 0.0099, spread: 0.13 },
  { z: -0.0092, l: [0.037, 0.031], r: 0.0103, spread: 0.03 },
  { z: 0.0092, l: [0.035, 0.029], r: 0.0099, spread: -0.06 },
  { z: 0.0268, l: [0.028, 0.024], r: 0.0089, spread: -0.15 },
];

export function buildHand(look, side = 1) {
  const skin = skinMat(look.skin);
  const group = new THREE.Group();
  const palm = new THREE.Mesh(cached('fpPalm', () => new RoundedBoxGeometry(0.034, 0.092, 0.083, 4, 0.0165)), skin);
  palm.position.set(0, -0.047, 0);
  group.add(palm);
  const fingers = FINGERS.map((f, i) => {
    const base = new THREE.Group();
    base.position.set(-side * 0.002, -0.088, f.z);
    const s1 = new THREE.Mesh(cached('fpF1' + i, () => new THREE.CapsuleGeometry(f.r, Math.max(0.002, f.l[0] - f.r), 6, 14)), skin);
    s1.position.y = -f.l[0] / 2;
    const mid = new THREE.Group();
    mid.position.y = -f.l[0];
    const s2 = new THREE.Mesh(cached('fpF2' + i, () => new THREE.CapsuleGeometry(f.r * 0.96, Math.max(0.002, f.l[1] - f.r), 6, 14)), skin);
    s2.position.y = -f.l[1] / 2;
    mid.add(s2);
    base.add(s1, mid);
    group.add(base);
    return { base, mid, spread: f.spread };
  });
  // Daumen mit Ballen
  const tb = new THREE.Group();
  tb.position.set(-side * 0.007, -0.024, -0.035);
  const t1 = new THREE.Mesh(cached('fpT1', () => new THREE.CapsuleGeometry(0.0128, 0.024, 6, 14)), skin);
  t1.position.y = -0.019;
  const tm = new THREE.Group();
  tm.position.y = -0.038;
  const t2 = new THREE.Mesh(cached('fpT2', () => new THREE.CapsuleGeometry(0.0118, 0.016, 6, 14)), skin);
  t2.position.y = -0.014;
  tm.add(t2);
  tb.add(t1, tm);
  group.add(tb);
  const pad = new THREE.Mesh(cached('fpPad', () => new THREE.SphereGeometry(1, 20, 14)), skin);
  pad.scale.set(0.016, 0.032, 0.019);
  pad.position.set(-side * 0.009, -0.032, -0.025);
  group.add(pad);
  const dirOpen = new THREE.Vector3(-side * 0.25, -0.55, -0.8).normalize();
  const dirFist = new THREE.Vector3(-side * 0.55, -0.62, 0.55).normalize();
  const palmN = new THREE.Vector3(-side, 0, 0);
  const down = new THREE.Vector3(0, -1, 0);
  const d = new THREE.Vector3(), ax = new THREE.Vector3(), qi = new THREE.Quaternion();
  const api = {
    group, side, fingers, thumb: { base: tb, mid: tm },
    /** c: 0 = offene Hand, 1 = Faust; th: Daumen 0 = abgespreizt, 1 = über die Finger gelegt */
    setCurl(c, th = c) {
      fingers.forEach((f, i) => {
        const k = 1 + i * 0.05;
        f.base.rotation.set(f.spread * (1 - c), 0, -side * (0.1 + c * 1.45) * k);
        f.mid.rotation.set(0, 0, -side * (0.12 + c * 1.62));
      });
      d.lerpVectors(dirOpen, dirFist, th).normalize();
      tb.quaternion.setFromUnitVectors(down, d);
      // Endglied zur Handfläche hin beugen
      ax.crossVectors(d, palmN).normalize().applyQuaternion(qi.copy(tb.quaternion).invert());
      tm.quaternion.setFromAxisAngle(ax, 0.12 + th * 0.6);
    },
  };
  api.setCurl(0.3, 0.3);
  group.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.frustumCulled = false; } });
  return api;
}

/**
 * Hand mit Unterarm und Schweißband für die Ich-Perspektive. Ursprung am Handgelenk, der Unterarm läuft entlang +y
 * (lang genug, um aus dem Bild zu laufen). Rückgabe: { root, hand }.
 */
export function makeFPHand(look, side = 1) {
  const root = new THREE.Group();
  const hand = buildHand(look, side);
  root.add(hand.group);
  const fore = new THREE.Mesh(cached('fpFore', () => {
    const g = lathe([[0, -0.014], [0.028, -0.01], [0.031, 0.02], [0.036, 0.1], [0.041, 0.22], [0.045, 0.4], [0.048, 0.6], [0.05, 0.82], [0.03, 0.88], [0, 0.885]], 36);
    g.scale(0.8, 1, 1.1);
    return g;
  }), skinMat(look.skin));
  root.add(fore);
  const band = new THREE.Mesh(cached('fpBand', () => {
    const pts = [[0.031, -0.026], [0.0375, -0.024], [0.0395, -0.012], [0.04, 0.012], [0.0375, 0.024], [0.031, 0.026]].map(([r, y]) => new THREE.Vector2(r, y));
    const g = new THREE.LatheGeometry(pts, 36);
    g.scale(0.84, 1, 1.12);
    return g;
  }), clothMat(look.shirt, 0.85));
  band.position.y = 0.045;
  root.add(band);
  root.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.frustumCulled = false; } });
  return { root, hand };
}

/** Hand so drehen, dass die Handfläche nach palmN und die Finger nach fingerDir zeigen (Koordinaten des Elternobjekts) */
export function orientHand(obj, side, palmN, fingerDir) {
  const x = palmN.clone().normalize().multiplyScalar(-side);
  const y = fingerDir.clone().negate();
  y.addScaledVector(x, -y.dot(x)).normalize();
  const z = new THREE.Vector3().crossVectors(x, y);
  obj.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  return obj;
}

/** Arm für die Ich-Perspektive (an der Kamera befestigt): Ärmel, Unterarm, Hand */
export function makeFPArm(look, side = 1) {
  const arm = buildArm(side, look);
  arm.shoulder.position.set(0, 0, 0);
  arm.shoulder.traverse((m) => { if (m.isMesh) { m.castShadow = false; m.frustumCulled = false; } });
  return arm;
}
