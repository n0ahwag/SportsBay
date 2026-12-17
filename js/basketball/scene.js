// Basketball-Platz am Strand: Hartplatz, Korb mit Glasbrett und Netz, Ballständer, Zuschauer.
// Ich-Perspektive: zwei Hände halten den Ball; beim Wurf Ausholen, Abwurf und Nachschwung.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { getGfx, canvasTexture, normalFromHeight, seeded } from '../gfx/core.js';
import { Character, lookFor, makeFPHand } from '../gfx/avatar.js';
import { buildBeach } from '../gfx/outdoor.js';
import { HOOP, COURT, SPOTS, BALL_R, spotPos, BALLS_PER_SPOT } from './sim.js';

const LOOK = { exposure: 1.0, bloom: { strength: 0.18, radius: 0.4, threshold: 1.3 }, vibrance: 0.16, vignette: 0.2, contrast: 1.04 };
const EYE = 1.62;
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const cache = {};

// ---------- Texturen ----------

function courtTexture() {
  const X0 = COURT.x0, Z0 = COURT.z0, S = 128;
  const px = (x) => (x - X0) * S, pz = (z) => (z - Z0) * S;
  return canvasTexture(2048, 2048, (g, w, h) => {
    const rnd = seeded(31);
    const base = '#2f6fc4', inner = '#3d86dc', key = '#ef7a35', apron = '#2a9d77';
    g.fillStyle = apron; g.fillRect(0, 0, w, h);
    // Spielfeld (Grundlinie z = -1.575, Seitenlinien x = ±7.5)
    const bl = HOOP.z - 1.575;
    g.fillStyle = base; g.fillRect(px(-7.5), pz(bl), 15 * S, (13.6) * S);
    // Dreierlinie
    const arc = () => {
      g.beginPath();
      g.moveTo(px(-6.6), pz(bl));
      g.lineTo(px(-6.6), pz(HOOP.z + Math.sqrt(6.75 ** 2 - 6.6 ** 2)));
      const a0 = Math.atan2(Math.sqrt(6.75 ** 2 - 6.6 ** 2), -6.6);
      const a1 = Math.atan2(Math.sqrt(6.75 ** 2 - 6.6 ** 2), 6.6);
      g.arc(px(HOOP.x), pz(HOOP.z), 6.75 * S, a0, a1, true);
      g.lineTo(px(6.6), pz(bl));
    };
    arc(); g.closePath(); g.fillStyle = inner; g.fill();
    // Zone
    g.fillStyle = key; g.fillRect(px(-2.45), pz(bl), 4.9 * S, (5.8) * S);
    // feine Körnung
    for (let i = 0; i < 26000; i++) {
      g.fillStyle = rnd() < 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.06)';
      const s = 1 + rnd() * 2.2;
      g.fillRect(rnd() * w, rnd() * h, s, s);
    }
    // Linien
    g.strokeStyle = '#ffffff'; g.lineWidth = 0.055 * S; g.lineJoin = 'round';
    g.strokeRect(px(-7.5), pz(bl), 15 * S, 13.6 * S);
    arc(); g.stroke();
    g.strokeRect(px(-2.45), pz(bl), 4.9 * S, 5.8 * S);
    g.beginPath(); g.arc(px(0), pz(bl + 5.8), 1.8 * S, 0, Math.PI); g.stroke();
    g.setLineDash([0.35 * S, 0.3 * S]);
    g.beginPath(); g.arc(px(0), pz(bl + 5.8), 1.8 * S, Math.PI, Math.PI * 2); g.stroke();
    g.setLineDash([]);
    g.beginPath(); g.arc(px(HOOP.x), pz(HOOP.z), 1.25 * S, 0, Math.PI); g.stroke();
    // Mittelkreis an der Mittellinie
    g.beginPath(); g.arc(px(0), pz(bl + 13.6), 1.8 * S, Math.PI, Math.PI * 2); g.stroke();
    // Schriftzug
    g.save();
    g.translate(px(0), pz(bl + 10.2));
    g.font = `700 ${1.05 * S}px Fredoka, "Arial Rounded MT Bold", Arial, sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = 'rgba(255,255,255,0.22)';
    g.fillText('SPORTSBAY', 0, 0);
    g.restore();
    // Wurfpunkte 1–5
    SPOTS.forEach((_, i) => {
      const s = spotPos(i);
      const cx = px(s.x), cy = pz(s.z);
      g.fillStyle = '#ffd23f';
      g.beginPath(); g.arc(cx, cy, 0.36 * S, 0, Math.PI * 2); g.fill();
      g.lineWidth = 0.05 * S; g.strokeStyle = '#ffffff'; g.stroke();
      g.save(); g.translate(cx, cy); g.rotate(-s.yaw + Math.PI);
      g.fillStyle = '#1f3f7a';
      g.font = `700 ${0.46 * S}px Fredoka, Arial, sans-serif`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(String(i + 1), 0, 0.03 * S);
      g.restore();
    });
  });
}

function boardTexture() {
  // Brett-Linien (weiß) auf transparentem Grund: Rand und Zielquadrat über dem Ring
  return canvasTexture(1024, 600, (g, w, h) => {
    const sx = w / 1.83, sy = h / 1.07;
    g.clearRect(0, 0, w, h);
    g.strokeStyle = '#ffffff';
    g.lineWidth = 0.05 * sx;
    g.strokeRect(0.025 * sx, 0.025 * sy, w - 0.05 * sx, h - 0.05 * sy);
    // Zielquadrat 59 x 45 cm, Unterkante auf Ringhöhe
    const qw = 0.59 * sx, qh = 0.45 * sy;
    const qBottom = h - (HOOP.y - (HOOP.board.cy - HOOP.board.hy) + 0.0) * sy;
    g.strokeRect(w / 2 - qw / 2, qBottom - qh, qw, qh);
  });
}

function netTexture() {
  // Rautennetz: diagonale Schnüre pro Feld
  return canvasTexture(128, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.strokeStyle = '#ffffff';
    g.lineWidth = 9;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(0, 0); g.lineTo(w, h);
    g.moveTo(w, 0); g.lineTo(0, h);
    g.stroke();
    g.fillStyle = '#ffffff';
    for (const [x, y] of [[0, 0], [w, 0], [0, h], [w, h], [w / 2, h / 2]]) { g.beginPath(); g.arc(x, y, 7, 0, Math.PI * 2); g.fill(); }
  }, { repeat: [1, 1] });
}

/** Basketball: Kugel-Textur (Equirect) mit den klassischen Nähten und Noppen */
function ballTextures() {
  if (cache.ball) return cache.ball;
  const W = 1024, H = 512;
  const alpha = (52 * Math.PI) / 180;
  const seam = new Float32Array(W * H);
  for (let r = 0; r < H; r++) {
    const th = (Math.PI * (r + 0.5)) / H;
    for (let i = 0; i < W; i++) {
      const ph = (2 * Math.PI * (i + 0.5)) / W;
      const x = -Math.cos(ph) * Math.sin(th), y = Math.cos(th);
      const d1 = Math.abs(Math.asin(clamp(x, -1, 1)));
      const d2 = Math.abs(Math.asin(clamp(y, -1, 1)));
      const d3 = Math.abs(Math.acos(clamp(Math.abs(x), 0, 1)) - alpha);
      const d = Math.min(d1, d2, d3);
      // Breite in Bogenmaß; an den Polen wird die Textur gestaucht, deshalb in Kugelmaß gerechnet
      seam[r * W + i] = clamp((0.036 - d) / 0.012, 0, 1);
    }
  }
  const rnd = seeded(5);
  const map = canvasTexture(W, H, (g) => {
    const grd = g.createLinearGradient(0, 0, W, H);
    grd.addColorStop(0, '#e2742f'); grd.addColorStop(0.5, '#d9692a'); grd.addColorStop(1, '#e57a35');
    g.fillStyle = grd; g.fillRect(0, 0, W, H);
    for (let k = 0; k < 9000; k++) {
      g.fillStyle = rnd() < 0.5 ? 'rgba(255,190,140,0.10)' : 'rgba(120,40,10,0.10)';
      g.fillRect(rnd() * W, rnd() * H, 2, 2);
    }
    const img = g.getImageData(0, 0, W, H);
    for (let p = 0; p < W * H; p++) {
      const s = seam[p];
      if (!s) continue;
      const o = p * 4;
      img.data[o] = img.data[o] * (1 - s) + 38 * s;
      img.data[o + 1] = img.data[o + 1] * (1 - s) + 24 * s;
      img.data[o + 2] = img.data[o + 2] * (1 - s) + 18 * s;
    }
    g.putImageData(img, 0, 0);
  });
  const normal = normalFromHeight(W, H, (g) => {
    g.fillStyle = '#b0b0b0'; g.fillRect(0, 0, W, H);
    // Noppen
    for (let k = 0; k < 52000; k++) {
      const x = rnd() * W, y = rnd() * H;
      g.fillStyle = `rgba(255,255,255,${0.35 + rnd() * 0.3})`;
      g.beginPath(); g.arc(x, y, 1.1 + rnd() * 0.7, 0, Math.PI * 2); g.fill();
    }
    const img = g.getImageData(0, 0, W, H);
    for (let p = 0; p < W * H; p++) {
      const s = seam[p];
      if (!s) continue;
      const o = p * 4;
      const v = img.data[o] * (1 - s) + 30 * s;
      img.data[o] = img.data[o + 1] = img.data[o + 2] = v;
    }
    g.putImageData(img, 0, 0);
  }, 2.2);
  cache.ball = { map, normal };
  return cache.ball;
}

function ballMaterial() {
  if (cache.ballMat) return cache.ballMat;
  const t = ballTextures();
  cache.ballMat = new THREE.MeshPhysicalMaterial({
    map: t.map, normalMap: t.normal, normalScale: new THREE.Vector2(0.7, 0.7),
    roughness: 0.62, sheen: 0.4, sheenRoughness: 0.6, sheenColor: new THREE.Color('#ffb27a'),
  });
  return cache.ballMat;
}

function makeBall(shadow = true) {
  const m = new THREE.Mesh(cache.ballGeo ??= new THREE.SphereGeometry(BALL_R, 48, 32), ballMaterial());
  m.castShadow = shadow;
  m.receiveShadow = true;
  return m;
}

function shadowBlob() {
  return cache.blob ??= canvasTexture(128, 128, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    gr.addColorStop(0, 'rgba(0,0,0,0.5)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
}

// ---------- Hände in der Ich-Perspektive ----------

const _m = new THREE.Matrix4(), _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion();
const _y = V(0, 1, 0);
function handQuat(q, side, palmN, fingerDir) {
  const x = palmN.clone().normalize().multiplyScalar(-side);
  const y = fingerDir.clone().negate();
  y.addScaledVector(x, -y.dot(x)).normalize();
  const z = new THREE.Vector3().crossVectors(x, y);
  return q.setFromRotationMatrix(_m.makeBasis(x, y, z));
}
/** Unterarm + Hand: Handgelenk an wrist, Handfläche nach palmN, Finger nach fingerDir, Unterarm (zum Ellbogen) nach foreDir */
function placeArm(fp, side, wrist, palmN, fingerDir, foreDir) {
  handQuat(_qa, side, palmN, fingerDir);
  const yh = _y.clone().applyQuaternion(_qa);
  _qb.setFromUnitVectors(yh, foreDir.clone().normalize());
  fp.root.quaternion.copy(_qb).multiply(_qa);
  fp.hand.group.quaternion.copy(fp.root.quaternion).invert().multiply(_qa);
  fp.root.position.copy(wrist);
}
/** Tangente an der Ballfläche (Richtung dir, rechtwinklig zur Kontakt-Normalen c) */
function tangent(c, dir) {
  const t = dir.clone().addScaledVector(c, -dir.dot(c));
  return t.normalize();
}

// Haltungen im Kamerasystem (x rechts, y oben, -z nach vorne). Kontaktpunkte als Richtung vom Ballmittelpunkt.
const POSE = {
  ready: {
    ball: V(0.12, -0.21, -0.5),
    r: { c: V(0.88, -0.22, 0.42), f: V(-0.1, 0.9, -0.4), a: V(0.4, -0.75, 0.5) },
    l: { c: V(-0.9, -0.15, 0.4), f: V(0.1, 0.9, -0.4), a: V(-0.45, -0.78, 0.45) },
  },
  set: {
    ball: V(0.21, 0.0, -0.46),
    r: { c: V(0.25, -0.78, 0.58), f: V(0.05, 0.3, 1), a: V(0.15, -0.95, 0.25) },
    l: { c: V(-0.97, -0.05, 0.22), f: V(0.05, 1, -0.25), a: V(-0.55, -0.75, 0.35) },
  },
  // Nachschwung: Handgelenk abgeknickt, Finger hängen nach vorne-unten, Handfläche zeigt nach unten-hinten
  follow: { wrist: V(0.17, 0.14, -0.56), n: V(0, -0.6, 0.8), f: V(0, -0.8, -0.6), a: V(0.06, -0.5, 0.86) },
};
for (const p of [POSE.ready, POSE.set]) for (const k of ['r', 'l']) p[k].c.normalize();

// ---------- Szene ----------

export class HoopScene {
  constructor(container) {
    this.gfx = getGfx(container);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.03, 1500);
    this.scene.add(this.camera);
    this.active = true;
    this.time = 0;

    this.world = buildBeach(this.scene, this.gfx, {
      center: [0, 5], R0: 19, R1: 34, seed: 9,
      shadow: { x: 8.5, z: 8.5, cx: 0, cz: 3.5 },
      palms: [[-9.6, -3.5, 6.2, 1], [9.8, -4.6, 6.8, -1], [-12.5, 4.5, 5.4, 1], [12.6, 3.2, 5.8, -1],
        [-10.8, 12.5, 6.4, 1], [11.2, 13.2, 5.6, -1], [-6.5, -11, 7.2, 1], [7.5, -12.5, 6.6, -1], [-17, -5, 7, 1], [17.5, -3, 6.2, -1],
        [-15.5, 17, 6, 1], [16, 18, 6.8, -1]],
      umbrellas: [[-11.5, 8.5, '#ff6b6b', '#ffffff'], [11.8, 7.8, '#2bb3b1', '#ffffff'], [-13.5, -1, '#ffd166', '#ff6b6b'], [13.8, -1.5, '#7b8cff', '#ffffff']],
      chairs: [[-12.4, 9.8, 0.4, '#ff6b6b'], [12.6, 9.2, -0.5, '#2bb3b1'], [-14.6, 0.5, 0.9, '#ffd166']],
      tower: [-14.5, -13, 0.6],
      balls: [[10.5, 15.5]],
      spectators: [[-9.0, 0.6, Math.PI / 2], [-9.1, 2.2, Math.PI / 2], [-9.0, 3.9, Math.PI / 2 - 0.15], [9.0, 1.0, -Math.PI / 2],
        [9.1, 2.7, -Math.PI / 2], [9.0, 4.5, -Math.PI / 2 + 0.15], [-9.0, 6.0, Math.PI / 2 - 0.3], [9.1, 6.4, -Math.PI / 2 + 0.3]],
    });
    this.world.sand.position.y = -0.03;
    this.buildCourt();
    this.buildHoop();
    this.buildBenches();
    this.buildRacks();
    this.buildBoard();

    // Ball im Flug (Welt) und Ball in der Hand (an der Kamera)
    this.ball = makeBall();
    this.ball.visible = false;
    this.scene.add(this.ball);
    this.ballShadow = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.5), new THREE.MeshBasicMaterial({ map: shadowBlob(), transparent: true, depthWrite: false }));
    this.ballShadow.rotation.x = -Math.PI / 2;
    this.ballShadow.renderOrder = 1;
    this.scene.add(this.ballShadow);
    this.loose = []; // geworfene Bälle, die auf dem Platz liegen bleiben

    this.vm = new THREE.Group();
    this.camera.add(this.vm);
    this.held = makeBall(false);
    this.held.traverse((o) => { o.frustumCulled = false; });
    this.vm.add(this.held);
    // Licht für die Hände (die Sonne wirft dort keine Schatten)
    const fill = new THREE.PointLight('#fff4e6', 0.6, 2.5, 2);
    fill.position.set(0.3, 0.4, 0.2);
    this.camera.add(fill);

    this.players = [];
    this.lookKey = '';
    this.cam = { pos: V(0, EYE, 6), look: V(0, 2.4, 0), spot: 2, from: null, t: 1 };
    this.state = { hold: 'ready', k: 0, rel: 0, reload: 1 };
    this.tmp = V(0, 0, 0);
    this.shake = 0;
  }

  get canvas() { return this.gfx.canvas; }
  resize() {}
  setActive(on) { this.active = on; }

  onResize(w, h) { this.camera.fov = w / h < 1 ? 74 : 58; }

  // ---------- Aufbau ----------

  buildCourt() {
    const s = this.scene;
    const w = COURT.x1 - COURT.x0, d = COURT.z1 - COURT.z0;
    const cx = (COURT.x0 + COURT.x1) / 2, cz = (COURT.z0 + COURT.z1) / 2;
    const slab = new THREE.Mesh(new RoundedBoxGeometry(w + 0.3, 0.2, d + 0.3, 3, 0.06),
      new THREE.MeshStandardMaterial({ color: '#d9d4c8', roughness: 0.85 }));
    slab.position.set(cx, -0.1, cz);
    slab.receiveShadow = true;
    s.add(slab);
    const top = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshStandardMaterial({ map: courtTexture(), roughness: 0.62, metalness: 0 }));
    top.rotation.x = -Math.PI / 2;
    top.position.set(cx, 0.002, cz);
    top.receiveShadow = true;
    s.add(top);
    // niedrige Holzbande an den Seiten (hinter der Grundlinie bleibt der Blick aufs Meer frei)
    const wood = new THREE.MeshStandardMaterial({ color: '#f1e7d6', roughness: 0.7 });
    for (const x of [COURT.x0 - 0.25, COURT.x1 + 0.25]) {
      const rail = new THREE.Mesh(new RoundedBoxGeometry(0.16, 0.42, d - 1, 2, 0.05), wood);
      rail.position.set(x, 0.12, cz + 0.5);
      rail.castShadow = true; rail.receiveShadow = true;
      s.add(rail);
    }
  }

  buildHoop() {
    const s = this.scene;
    const g = new THREE.Group();
    s.add(g);
    // Mast mit Polster
    const steel = new THREE.MeshStandardMaterial({ color: '#2d3440', roughness: 0.4, metalness: 0.6 });
    const pl = HOOP.pole;
    const pole = new THREE.Mesh(new RoundedBoxGeometry(0.2, pl.top, 0.2, 2, 0.03), steel);
    pole.position.set(pl.x, pl.top / 2, pl.z);
    pole.castShadow = true;
    g.add(pole);
    const pad = new THREE.Mesh(new RoundedBoxGeometry(0.34, 1.9, 0.34, 3, 0.06), new THREE.MeshStandardMaterial({ color: '#1f5fbf', roughness: 0.75 }));
    pad.position.set(pl.x, 0.95 + 0.02, pl.z);
    pad.castShadow = true;
    g.add(pad);
    const foot = new THREE.Mesh(new RoundedBoxGeometry(1.0, 0.16, 1.4, 2, 0.04), steel);
    foot.position.set(pl.x, 0.08, pl.z - 0.25);
    foot.castShadow = true; foot.receiveShadow = true;
    g.add(foot);
    // Ausleger zum Brett (zwei Rohre)
    const a = HOOP.arm;
    for (const [y, x] of [[a.cy - 0.06, 0], [a.cy + 0.25, 0]]) {
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, Math.abs(pl.z - HOOP.board.cz) + 0.05, 14), steel);
      arm.rotation.x = Math.PI / 2;
      arm.position.set(x, y, (pl.z + HOOP.board.cz) / 2 - 0.02);
      arm.castShadow = true;
      g.add(arm);
    }
    const brace = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.0, 12), steel);
    brace.position.set(0, (a.cy + a.cy + 0.25) / 2 - 0.35, (pl.z + HOOP.board.cz) / 2 - 0.25);
    brace.rotation.x = 0.85;
    g.add(brace);

    // Glasbrett mit Rahmen
    const b = HOOP.board;
    const glass = new THREE.Mesh(new RoundedBoxGeometry(b.hx * 2, b.hy * 2, b.hz * 2, 3, 0.012), new THREE.MeshPhysicalMaterial({
      color: '#e8f6ff', roughness: 0.04, metalness: 0, transparent: true, opacity: 0.28, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.6, depthWrite: false,
    }));
    glass.position.set(b.cx, b.cy, b.cz);
    glass.renderOrder = 3;
    g.add(glass);
    const lines = new THREE.Mesh(new THREE.PlaneGeometry(b.hx * 2, b.hy * 2), new THREE.MeshBasicMaterial({ map: boardTexture(), transparent: true, depthWrite: false, toneMapped: false }));
    lines.position.set(b.cx, b.cy, b.cz + b.hz + 0.002);
    lines.renderOrder = 4;
    g.add(lines);
    const frameMat = new THREE.MeshStandardMaterial({ color: '#dfe5ec', roughness: 0.35, metalness: 0.7 });
    const fw = 0.035;
    for (const [w, h, x, y] of [[b.hx * 2 + fw, fw, 0, b.hy], [b.hx * 2 + fw, fw, 0, -b.hy], [fw, b.hy * 2, -b.hx, 0], [fw, b.hy * 2, b.hx, 0]]) {
      const f = new THREE.Mesh(new RoundedBoxGeometry(w, h, b.hz * 2 + 0.02, 2, 0.008), frameMat);
      f.position.set(b.cx + x, b.cy + y, b.cz);
      f.castShadow = true;
      g.add(f);
    }
    // Polster an der Unterkante
    const bpad = new THREE.Mesh(new RoundedBoxGeometry(b.hx * 2 + 0.06, 0.07, 0.07, 3, 0.03), new THREE.MeshStandardMaterial({ color: '#ff7a2e', roughness: 0.7 }));
    bpad.position.set(b.cx, b.cy - b.hy - 0.03, b.cz + 0.01);
    g.add(bpad);

    // Ring mit Halterung
    const rimMat = new THREE.MeshPhysicalMaterial({ color: '#ff4d17', roughness: 0.3, metalness: 0.45, clearcoat: 0.6 });
    const rimG = new THREE.Group();
    rimG.position.set(HOOP.x, HOOP.y, HOOP.z);
    g.add(rimG);
    this.rim = rimG;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(HOOP.r + HOOP.tube, HOOP.tube, 14, 72), rimMat);
    rim.rotation.x = Math.PI / 2;
    rim.castShadow = true;
    rimG.add(rim);
    const plate = new THREE.Mesh(new RoundedBoxGeometry(0.24, 0.16, 0.02, 2, 0.006), rimMat);
    plate.position.set(0, 0.0 - 0.04, b.cz + b.hz + 0.012 - HOOP.z);
    rimG.add(plate);
    const neck = new THREE.Mesh(new RoundedBoxGeometry(0.1, 0.02, 0.15, 2, 0.006), rimMat);
    neck.position.set(0, -0.005, (b.cz + b.hz - HOOP.z + -HOOP.r) / 2);
    rimG.add(neck);
    // Haken fürs Netz
    const hookGeo = new THREE.TorusGeometry(0.008, 0.0025, 6, 10);
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2;
      const hk = new THREE.Mesh(hookGeo, rimMat);
      hk.position.set(Math.cos(ang) * (HOOP.r + 0.004), -0.014, Math.sin(ang) * (HOOP.r + 0.004));
      hk.rotation.y = -ang;
      rimG.add(hk);
    }

    // Netz
    this.buildNet(rimG);
  }

  buildNet(parent) {
    const NC = 24, NR = 7;
    const depth = HOOP.netDepth;
    const geo = new THREE.BufferGeometry();
    const pos = [], uv = [], idx = [];
    this.netBase = [];
    for (let j = 0; j <= NR; j++) {
      const t = j / NR;
      const r = HOOP.r + 0.004 - t * 0.085 + Math.sin(t * Math.PI) * 0.012;
      const y = -0.016 - t * depth;
      for (let i = 0; i <= NC; i++) {
        const a = (i / NC) * Math.PI * 2;
        pos.push(Math.cos(a) * r, y, Math.sin(a) * r);
        uv.push((i / NC) * 12, 1 - t * 3.5);
        this.netBase.push({ r, y, a, j });
      }
    }
    for (let j = 0; j < NR; j++) {
      for (let i = 0; i < NC; i++) {
        const a = j * (NC + 1) + i, b = a + 1, c = a + NC + 1, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    const tex = netTexture();
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    const net = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
      map: tex, transparent: true, side: THREE.DoubleSide, depthWrite: false, roughness: 0.9, alphaTest: 0.02, color: '#ffffff',
    }));
    net.renderOrder = 2;
    net.frustumCulled = false;
    parent.add(net);
    this.net = net;
    this.netRings = Array.from({ length: NR + 1 }, () => ({ s: 0, sv: 0, o: 0, ov: 0 }));
    this.netWobble = 0;
  }

  buildBenches() {
    const s = this.scene;
    const wood = new THREE.MeshStandardMaterial({ color: '#c98b52', roughness: 0.7 });
    const leg = new THREE.MeshStandardMaterial({ color: '#f2f2f2', roughness: 0.4, metalness: 0.3 });
    for (const x of [-9.7, 9.7]) {
      for (const z0 of [0.2, 4.8]) {
        const b = new THREE.Group();
        const seat = new THREE.Mesh(new RoundedBoxGeometry(0.42, 0.07, 3.6, 2, 0.025), wood);
        seat.position.y = 0.46;
        seat.castShadow = true; seat.receiveShadow = true;
        b.add(seat);
        for (const dz of [-1.5, 0, 1.5]) {
          const l = new THREE.Mesh(new RoundedBoxGeometry(0.36, 0.44, 0.06, 2, 0.02), leg);
          l.position.set(0, 0.22, dz);
          l.castShadow = true;
          b.add(l);
        }
        b.position.set(x + Math.sign(x) * 0.15, 0, z0 + 1.8);
        s.add(b);
      }
    }
    // Wimpel zwischen zwei Masten hinter den Bänken
    this.flags = [];
    const poleMat = new THREE.MeshStandardMaterial({ color: '#f4f1ea', roughness: 0.4 });
    const flagCols = ['#ff7b6b', '#ffd166', '#2bb3b1', '#ffffff', '#7b8cff'];
    for (const x of [-10.6, 10.6]) {
      const pts = [];
      for (const z of [-1.5, 8.5]) {
        const p = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 3.6, 12), poleMat);
        p.position.set(x, 1.8, z);
        p.castShadow = true;
        s.add(p);
      }
      const sag = (t) => 3.45 - 0.55 * (1 - (2 * t - 1) ** 2);
      for (let k = 0; k <= 30; k++) { const t = k / 30; pts.push(V(x, sag(t), -1.5 + 10 * t)); }
      s.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.006, 5), poleMat));
      const tri = new THREE.Shape();
      tri.moveTo(0, 0.1); tri.lineTo(0, -0.1); tri.lineTo(0.001, 0); tri.closePath();
      const geo = new THREE.BufferGeometry().setFromPoints([V(0, 0, -0.1), V(0, 0, 0.1), V(0, -0.26, 0)]);
      geo.computeVertexNormals();
      for (let k = 1; k < 30; k++) {
        const t = k / 30;
        const f = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: flagCols[k % flagCols.length], side: THREE.DoubleSide, roughness: 0.7 }));
        f.position.set(x, sag(t), -1.5 + 10 * t);
        f.castShadow = true;
        s.add(f);
        this.flags.push({ m: f, ph: k * 0.7 });
      }
    }
  }

  buildRacks() {
    // Ballständer neben jedem Wurfpunkt (rechts vom Werfer, leicht dahinter)
    const steel = new THREE.MeshStandardMaterial({ color: '#e9eef3', roughness: 0.3, metalness: 0.75 });
    const tube = (a, b, r = 0.016) => {
      const d = b.clone().sub(a);
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, d.length(), 10), steel);
      m.position.copy(a).add(b).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize());
      m.castShadow = true;
      return m;
    };
    this.racks = SPOTS.map((_, i) => {
      const sp = spotPos(i);
      const g = new THREE.Group();
      const len = 1.3;
      for (const x of [-len / 2, len / 2]) {
        g.add(tube(V(x, 0, -0.18), V(x, 0.62, -0.1)), tube(V(x, 0, 0.18), V(x, 0.58, 0.1)));
      }
      g.add(tube(V(-len / 2, 0.6, -0.11), V(len / 2, 0.6, -0.11)), tube(V(-len / 2, 0.56, 0.11), V(len / 2, 0.56, 0.11)));
      g.add(tube(V(-len / 2, 0.2, 0), V(len / 2, 0.2, 0), 0.012));
      const balls = [];
      for (let k = 0; k < BALLS_PER_SPOT; k++) {
        const b = makeBall();
        b.position.set(-len / 2 + 0.16 + k * 0.245, 0.58 + BALL_R - 0.03, 0);
        b.rotation.set(k * 1.3, k * 2.1, k * 0.7);
        g.add(b);
        balls.push(b);
      }
      // rechts vom Werfer: Blick zum Korb ist -forward
      const fx = -Math.sin(sp.yaw), fz = -Math.cos(sp.yaw);
      const rx = -fz, rz = fx;
      g.position.set(sp.x + rx * 1.05 - fx * 0.15, 0, sp.z + rz * 1.05 - fz * 0.15);
      g.rotation.y = sp.yaw + Math.PI / 2;
      this.scene.add(g);
      return { g, balls };
    });
  }

  buildBoard() {
    // Kleine Anzeigetafel oben auf dem Brett: Treffer und Bälle dieser Position
    const b = HOOP.board;
    const g = new THREE.Group();
    const box = new THREE.Mesh(new RoundedBoxGeometry(0.86, 0.32, 0.1, 3, 0.03), new THREE.MeshStandardMaterial({ color: '#1d2433', roughness: 0.5 }));
    box.castShadow = true;
    g.add(box);
    for (const x of [-0.3, 0.3]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.12, 8), new THREE.MeshStandardMaterial({ color: '#2d3440', metalness: 0.5, roughness: 0.4 }));
      leg.position.set(x, -0.2, 0);
      g.add(leg);
    }
    this.boardCanvas = document.createElement('canvas');
    this.boardCanvas.width = 1024; this.boardCanvas.height = 352;
    this.boardTex = new THREE.CanvasTexture(this.boardCanvas);
    this.boardTex.colorSpace = THREE.SRGBColorSpace;
    this.boardTex.anisotropy = 8;
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.275), new THREE.MeshBasicMaterial({ map: this.boardTex, toneMapped: false }));
    face.position.z = 0.051;
    g.add(face);
    g.position.set(b.cx, b.cy + b.hy + 0.25, b.cz);
    this.scene.add(g);
    this.setBoard({ made: 0, ball: 0, spot: 0 });
  }

  /** Anzeigetafel neu zeichnen */
  setBoard({ made, ball, spot }) {
    const g = this.boardCanvas.getContext('2d');
    const w = 1024, h = 352;
    g.fillStyle = '#0b1020'; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,255,255,0.03)';
    for (let y = 0; y < h; y += 8) g.fillRect(0, y, w, 3);
    g.textBaseline = 'middle';
    g.textAlign = 'center';
    g.font = '600 54px Fredoka, Arial, sans-serif';
    g.fillStyle = '#7fd3ff';
    g.fillText('TREFFER', 230, 70);
    g.fillText(spot ? `POSITION ${spot}` : 'POSITION', 720, 70);
    g.font = '700 220px Fredoka, Arial, sans-serif';
    g.fillStyle = '#ff5a3c';
    g.fillText(String(made).padStart(2, '0'), 230, 222);
    for (let i = 0; i < BALLS_PER_SPOT; i++) {
      const x = 560 + i * 80, y = 215;
      g.beginPath(); g.arc(x, y, 30, 0, Math.PI * 2);
      g.fillStyle = i < ball ? '#ffb347' : 'rgba(255,255,255,0.14)';
      g.fill();
    }
    this.boardTex.needsUpdate = true;
  }

  // ---------- Spieler ----------

  /** Mitspieler am Spielfeldrand; der Werfer selbst ist die Kamera */
  setPlayers(list, curId) {
    const key = list.map((p) => p.id + p.color + p.name).join('|');
    if (key !== this.lookKey) {
      for (const p of this.players) p.char.dispose();
      this.lookKey = key;
      const spots = [[-7.3, 1.0, Math.PI / 2 - 0.5], [7.3, 1.4, -Math.PI / 2 + 0.5], [-7.4, 3.0, Math.PI / 2 - 0.7], [7.4, 3.4, -Math.PI / 2 + 0.7],
        [-7.3, 5.2, Math.PI / 2 - 0.9], [7.3, 5.6, -Math.PI / 2 + 0.9], [-7.4, 7.2, Math.PI / 2 - 1.0], [7.4, 7.6, -Math.PI / 2 + 1.0]];
      this.players = list.map((p, i) => {
        const look = lookFor(p);
        const char = new Character(look);
        const sp = spots[i % spots.length];
        char.root.position.set(sp[0], 0, sp[1]);
        char.root.rotation.y = sp[2];
        this.scene.add(char.root);
        return { id: p.id, char, look };
      });
    }
    for (const p of this.players) p.char.setVisible(p.id !== curId);
    const cur = this.players.find((p) => p.id === curId);
    if (cur && cur.look !== this.handLook) this.buildHands(cur.look);
  }

  buildHands(look) {
    this.handLook = look;
    for (const h of [this.hr, this.hl]) h?.root.removeFromParent();
    this.hr = makeFPHand(look, 1);
    this.hl = makeFPHand(look, -1);
    this.hr.hand.setCurl(0.22, 0.12);
    this.hl.hand.setCurl(0.16, 0.05);
    this.vm.add(this.hr.root, this.hl.root);
  }

  /** Jubel der Zuschauer und Mitspieler */
  cheer(kind = 'cheer') {
    this.world.cheer(kind);
    for (const p of this.players) if (p.char.root.visible) setTimeout(() => p.char.play(kind, 1.5), Math.random() * 250);
  }
  sad() {
    for (const p of this.players) if (p.char.root.visible && Math.random() < 0.6) p.char.play('sad', 1.2);
  }

  /** Bälle im Ständer einer Position (n noch übrig) */
  setRack(i, n) {
    this.racks.forEach((r, k) => r.balls.forEach((b, j) => { b.visible = k < i ? false : k > i ? true : j >= BALLS_PER_SPOT - n; }));
  }
  /** Alle Ständer wieder voll (neues Spiel) */
  resetRacks() { for (const r of this.racks) for (const b of r.balls) b.visible = true; this.clearLoose(); }

  /** Weltposition des nächsten Balls im aktuellen Ständer */
  rackBallPos(i, n) {
    const r = this.racks[i];
    const b = r.balls[BALLS_PER_SPOT - n] || r.balls[BALLS_PER_SPOT - 1];
    return b.getWorldPosition(V(0, 0, 0));
  }

  addLoose(pos, vel) {
    const m = makeBall();
    m.position.copy(pos);
    this.scene.add(m);
    this.loose.push({ m, v: V(vel.x, vel.y, vel.z), rest: false });
    if (this.loose.length > 6) { const o = this.loose.shift(); o.m.removeFromParent(); }
  }
  clearLoose() { for (const o of this.loose) o.m.removeFromParent(); this.loose = []; }

  /** Kamera zu einer Wurfposition (sofort oder als Gang dorthin) */
  goSpot(i, walk = true) {
    const c = this.cam;
    if (walk && c.spot !== i) { c.from = c.spot; c.t = 0; } else { c.from = null; c.t = 1; }
    c.spot = i;
  }
  get walking() { return this.cam.t < 1; }

  /** Abwurfpunkt (Welt) – dort beginnt die Flugbahn */
  releasePoint() {
    this.camera.updateMatrixWorld(true);
    return POSE.set.ball.clone().applyMatrix4(this.camera.matrixWorld);
  }

  /** Kamera-Standpunkt an einer Wurfposition (ohne Animation) */
  standAt(i) {
    const sp = spotPos(i);
    const fx = -Math.sin(sp.yaw), fz = -Math.cos(sp.yaw);
    return { pos: V(sp.x - fx * 0.05, EYE, sp.z - fz * 0.05), look: V(HOOP.x, 2.42, HOOP.z) };
  }

  // ---------- Bild für Bild ----------

  /**
   * st: { hold: 'ready'|'charge'|'release'|'empty'|'reload', k (0..1 Ausholen), rel (s seit Abwurf), reload (0..1),
   *       sim (BallSim | null), spot, n (Bälle übrig), flightFocus }
   */
  update(dt, st) {
    this.time += dt;
    // Kamera
    const c = this.cam;
    const target = this.standAt(c.spot);
    let pos = target.pos, look = target.look;
    if (c.t < 1) {
      c.t = Math.min(1, c.t + dt / 1.5);
      const a = spotPos(c.from), b = spotPos(c.spot);
      const k = smooth(c.t);
      const ang = a.yaw + (b.yaw - a.yaw) * k;
      const d = SPOTS[c.from].d + (SPOTS[c.spot].d - SPOTS[c.from].d) * k + Math.sin(k * Math.PI) * 0.8;
      pos = V(HOOP.x + Math.sin(ang) * d, EYE + Math.abs(Math.sin(k * Math.PI * 4)) * 0.035, HOOP.z + Math.cos(ang) * d);
    }
    // Blick folgt leicht dem Ball im Flug
    if (st.sim?.active && st.sim.t < 3) {
      const bp = this.tmp.set(st.sim.p.x, st.sim.p.y, st.sim.p.z);
      const w = 0.5 * smooth(st.sim.t * 2.5) * (1 - smooth((st.sim.t - 1.3) * 1.2));
      look = look.clone().lerp(bp, w);
    }
    if (!this.camLook) this.camLook = look.clone();
    this.camLook.lerp(look, 1 - Math.exp(-dt * 5));
    this.camera.position.copy(pos);
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt);
      this.camera.position.y += Math.sin(this.time * 60) * this.shake * 0.01;
    }
    this.camera.lookAt(this.camLook);
    this.camera.updateMatrixWorld(true);

    this.poseHands(dt, st);
    this.updateBall(dt, st);
    this.updateNet(dt, st.sim);
    this.updateLoose(dt);

    for (const f of this.flags) f.m.rotation.z = Math.sin(this.time * 4 + f.ph) * 0.3;
    for (const p of this.players) p.char.update(dt), p.char.lookAt(st.sim?.active ? this.tmp.set(st.sim.p.x, st.sim.p.y, st.sim.p.z) : V(HOOP.x, HOOP.y, HOOP.z));
    this.world.update(dt, st.sim?.active ? V(st.sim.p.x, st.sim.p.y, st.sim.p.z) : V(HOOP.x, HOOP.y - 0.6, HOOP.z));
    if (this.active) this.gfx.render(this.scene, this.camera, LOOK, (w, h) => this.onResize(w, h));
  }

  poseHands(dt, st) {
    if (!this.hr) return;
    const breathe = Math.sin(this.time * 2.0) * 0.004;
    let hold = st.hold;
    const r = this.hr, l = this.hl;
    // Hände von unten ins Bild holen (neuer Ball) oder nach dem Wurf sinken lassen
    let drop = 0;
    if (hold === 'reload') drop = 1 - smooth(st.reload);
    if (hold === 'empty') drop = 1;
    if (hold === 'release') drop = smooth((st.rel - 0.32) / 0.45);
    const down = V(0.05, -0.42, 0.12).multiplyScalar(drop);

    if (hold === 'release' || hold === 'empty') {
      // Nachschwung: Wurfarm gestreckt, Handgelenk abgeknickt; Führhand öffnet sich zur Seite
      const k = smooth(st.rel / 0.16);
      const set = this.armFromBall(POSE.set, 'r', 1);
      const fo = POSE.follow;
      const wR = set.wrist.clone().lerp(fo.wrist, k).add(down);
      const fR = set.f.clone().lerp(fo.f, k).normalize();
      const nR = set.n.clone().lerp(fo.n, k).normalize();
      const aR = set.a.clone().lerp(fo.a, k).normalize();
      placeArm(r, 1, wR, nR, fR, aR);
      const setL = this.armFromBall(POSE.set, 'l', -1);
      const wL = setL.wrist.clone().lerp(V(-0.16, -0.06, -0.46), k * 0.8).add(down);
      placeArm(l, -1, wL, setL.n.clone().lerp(V(1, 0.05, -0.1), k).normalize(), setL.f, setL.a);
      r.hand.setCurl(0.22 - k * 0.12, 0.12);
      this.held.visible = false;
      r.root.visible = l.root.visible = drop < 0.999;
      return;
    }
    r.root.visible = l.root.visible = true;
    r.hand.setCurl(0.22, 0.12);
    // Ball halten: zwischen Grundhaltung und Abwurfpunkt mischen
    const k = hold === 'charge' ? smooth(st.k) : 0;
    const pose = mixPose(POSE.ready, POSE.set, k);
    pose.ball.y += breathe;
    pose.ball.add(down);
    this.held.visible = hold !== 'reload' || st.reload > 0.02;
    this.held.position.copy(pose.ball);
    this.held.rotation.set(0.4, -0.3 + k * 0.2, 0.1);
    for (const [arm, side, key] of [[r, 1, 'r'], [l, -1, 'l']]) {
      const a = this.armFromBall(pose, key, side);
      placeArm(arm, side, a.wrist, a.n, a.f, a.a);
    }
  }

  /** Handgelenk, Handfläche, Finger, Unterarm aus der Ballhaltung */
  armFromBall(pose, key, side) {
    const h = pose[key];
    const c = h.c.clone().normalize();
    const f = tangent(c, h.f);
    const n = c.clone().negate();
    // Handflächenmitte liegt auf der Balloberfläche
    const palm = pose.ball.clone().addScaledVector(c, BALL_R + 0.006);
    const wrist = palm.addScaledVector(n, -0.017).addScaledVector(f, -0.047);
    return { wrist, n, f, a: h.a.clone().normalize(), side };
  }

  updateBall(dt, st) {
    const sim = st.sim;
    if (sim?.active) {
      this.ball.visible = true;
      this.ball.position.set(sim.p.x, sim.p.y, sim.p.z);
      this.ball.rotation.x += sim.spin.x * dt;
      this.ball.rotation.y += sim.spin.y * dt;
      this.ball.rotation.z += sim.spin.z * dt;
      this.ballShadow.visible = true;
      this.ballShadow.position.set(sim.p.x, 0.008, sim.p.z);
      const hgt = Math.max(0, sim.p.y - BALL_R);
      this.ballShadow.scale.setScalar(0.55 + hgt * 0.25);
      this.ballShadow.material.opacity = clamp(1 - hgt / 4, 0.15, 1);
    } else {
      this.ball.visible = false;
      this.ballShadow.visible = false;
    }
  }

  /** Netz: Ringe weiten sich, wenn der Ball durchfällt, und schwingen nach */
  updateNet(dt, sim) {
    const rings = this.netRings;
    const NR = rings.length - 1;
    for (let j = 0; j <= NR; j++) {
      const rg = rings[j];
      let ts = 0, to = 0;
      if (sim?.active) {
        const y = HOOP.y - 0.016 - (j / NR) * HOOP.netDepth;
        const rho = Math.hypot(sim.p.x - HOOP.x, sim.p.z - HOOP.z);
        const dy = Math.abs(sim.p.y - y);
        if (rho < HOOP.r + 0.05 && dy < BALL_R * 1.4) {
          const baseR = HOOP.r - (j / NR) * 0.085;
          ts = Math.max(0, BALL_R + 0.03 + rho * 0.6 - baseR) * (1 - dy / (BALL_R * 1.4));
          to = Math.min(0, sim.v.y) * 0.02 * (j / NR);
        }
      }
      const k = 260, damp = 14;
      rg.sv += (-(rg.s - ts) * k - rg.sv * damp) * dt;
      rg.s += rg.sv * dt;
      rg.ov += (-(rg.o - to) * k * 0.6 - rg.ov * damp * 0.8) * dt;
      rg.o += rg.ov * dt;
    }
    this.netWobble *= Math.exp(-dt * 3);
    const pos = this.net.geometry.attributes.position;
    const wob = this.netWobble;
    for (let i = 0; i < this.netBase.length; i++) {
      const b = this.netBase[i];
      const rg = rings[b.j];
      const t = b.j / NR;
      const w = Math.sin(b.a * 3 + this.time * 14) * wob * 0.02 * t;
      const r = b.r + rg.s + w;
      pos.setXYZ(i, Math.cos(b.a) * r, b.y + rg.o - wob * 0.01 * t * Math.sin(this.time * 20), Math.sin(b.a) * r);
    }
    pos.needsUpdate = true;
    // Ring wackelt bei Treffern
    if (this.rimShake > 0) {
      this.rimShake = Math.max(0, this.rimShake - dt);
      this.rim.rotation.x = Math.sin(this.time * 70) * this.rimShake * 0.06;
    } else this.rim.rotation.x = 0;
  }

  /** Ereignis vom Ball (Ton/Effekte kommen vom Spiel) */
  onEvent(e) {
    if (e.k === 'made') this.netWobble = Math.min(1.5, this.netWobble + (e.swish ? 1.2 : 0.8));
    if (e.k === 'rim') { this.rimShake = Math.min(0.35, 0.1 + e.s * 0.06); this.netWobble += 0.4; }
    if (e.k === 'board') this.netWobble += 0.25;
  }

  /** Liegen gebliebene Bälle rollen aus */
  updateLoose(dt) {
    for (const o of this.loose) {
      if (o.rest) continue;
      const v = o.v, p = o.m.position;
      v.y -= 9.81 * dt;
      p.addScaledVector(v, dt);
      if (p.y < BALL_R) {
        p.y = BALL_R;
        const onCourt = p.x > COURT.x0 && p.x < COURT.x1 && p.z > COURT.z0 && p.z < COURT.z1;
        if (v.y < 0) v.y = -v.y * (onCourt ? 0.72 : 0.25);
        if (v.y < 0.3) v.y = 0;
        const f = Math.exp(-(onCourt ? 0.6 : 3) * dt);
        v.x *= f; v.z *= f;
        o.m.rotation.x += (v.z / BALL_R) * dt;
        o.m.rotation.z -= (v.x / BALL_R) * dt;
        if (v.y === 0 && Math.hypot(v.x, v.z) < 0.04) o.rest = true;
      }
      if (Math.abs(p.x) > 13) v.x *= -0.5;
      if (p.z > 18 || p.z < -5) v.z *= -0.5;
    }
  }
}

function mixPose(a, b, k) {
  const m = (x, y) => x.clone().lerp(y, k);
  return {
    ball: m(a.ball, b.ball),
    r: { c: m(a.r.c, b.r.c).normalize(), f: m(a.r.f, b.r.f), a: m(a.r.a, b.r.a) },
    l: { c: m(a.l.c, b.l.c).normalize(), f: m(a.l.f, b.l.f), a: m(a.l.a, b.l.a) },
  };
}
