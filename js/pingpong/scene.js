// 3D-Darstellung Tischtennis am Strand (Three.js). Die Physik kommt aus sim.js.
// Welt aus gfx/outdoor.js, Spielfiguren aus gfx/avatar.js, gezeichnet über den gemeinsamen Renderer.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { T, HL, HW } from './sim.js';
import { getGfx, canvasTexture, seeded } from '../gfx/core.js';
import { Character, lookFor, makeFPHand, orientHand, BODY } from '../gfx/avatar.js';
import { buildBeach } from '../gfx/outdoor.js';

const BALL_VIS = 0.034; // sichtbarer Radius: etwas größer als echt, damit man ihn gut sieht
const LOOK = { exposure: 1.0, bloom: { strength: 0.2, radius: 0.4, threshold: 1.25 }, vibrance: 0.16, vignette: 0.2, contrast: 1.04 };
const STAND = 0.55; // Abstand der Spieler hinter der Tischkante
const UP5 = new THREE.Vector3(0, 0.05, 0);

// ---------- Texturen ----------

function shadowTexture() {
  return canvasTexture(64, 64, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    gr.addColorStop(0, 'rgba(0,0,0,0.55)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
  });
}

function tableTopTexture() {
  const rnd = seeded(7);
  return canvasTexture(1024, 2048, (g, W, H) => {
    const grd = g.createLinearGradient(0, 0, W, H);
    grd.addColorStop(0, '#2068cf');
    grd.addColorStop(1, '#1b58b3');
    g.fillStyle = grd;
    g.fillRect(0, 0, W, H);
    for (let i = 0; i < 14000; i++) {
      g.fillStyle = `rgba(255,255,255,${rnd(0, 0.04)})`;
      g.fillRect(rnd(0, W), rnd(0, H), 2, 2);
    }
    const lx = (0.02 / T.W) * W, lz = (0.02 / T.L) * H;
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, W, lz); g.fillRect(0, H - lz, W, lz);
    g.fillRect(0, 0, lx, H); g.fillRect(W - lx, 0, lx, H);
    g.fillRect(W / 2 - lx * 0.18, 0, lx * 0.36, H);
  });
}

function netTexture() {
  const t = canvasTexture(1024, 96, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.strokeStyle = 'rgba(24,30,48,0.92)';
    g.lineWidth = 1.6;
    for (let x = 0; x <= w; x += 8) { g.beginPath(); g.moveTo(x + 0.5, 10); g.lineTo(x + 0.5, h); g.stroke(); }
    for (let y = 10; y <= h; y += 8) { g.beginPath(); g.moveTo(0, y + 0.5); g.lineTo(w, y + 0.5); g.stroke(); }
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, w, 11);
    g.fillStyle = '#1b2236';
    g.fillRect(0, h - 4, w, 4);
  });
  t.wrapS = THREE.RepeatWrapping;
  t.repeat.set(2, 1);
  return t;
}

function deckTexture() {
  const rnd = seeded(3);
  return canvasTexture(1024, 1024, (g, W, H) => {
    const n = 10, bw = W / n;
    for (let i = 0; i < n; i++) {
      const l = rnd(60, 68);
      const grd = g.createLinearGradient(i * bw, 0, (i + 1) * bw, 0);
      grd.addColorStop(0, `hsl(28, 38%, ${l - 6}%)`);
      grd.addColorStop(0.5, `hsl(31, 44%, ${l + 2}%)`);
      grd.addColorStop(1, `hsl(28, 38%, ${l - 7}%)`);
      g.fillStyle = grd;
      g.fillRect(i * bw, 0, bw, H);
      for (let k = 0; k < 9; k++) {
        g.strokeStyle = `hsla(25, 45%, ${l - 20}%, ${rnd(0.06, 0.16)})`;
        g.lineWidth = rnd(1, 2.2);
        g.beginPath();
        const x = i * bw + rnd(4, bw - 4);
        g.moveTo(x, 0);
        for (let y = 0; y <= H; y += 24) g.lineTo(x + Math.sin(y * 0.012 + k * 1.7) * 3, y);
        g.stroke();
      }
      // Fugen und Schrauben
      g.fillStyle = 'rgba(70,40,15,0.55)';
      g.fillRect(i * bw, 0, 3, H);
      g.fillStyle = 'rgba(90,70,50,0.6)';
      for (const y of [H * 0.25, H * 0.75]) { g.beginPath(); g.arc(i * bw + 10, y, 2.4, 0, 7); g.arc(i * bw + bw - 10, y, 2.4, 0, 7); g.fill(); }
    }
  }, { repeat: [1.6, 2.2] });
}

function bannerTexture() {
  return canvasTexture(1024, 192, (g, W, H) => {
    const grd = g.createLinearGradient(0, 0, W, 0);
    grd.addColorStop(0, '#ff7a59');
    grd.addColorStop(1, '#ffb347');
    g.fillStyle = grd;
    g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgba(255,255,255,0.18)';
    for (let x = -H; x < W; x += 60) { g.beginPath(); g.moveTo(x, H); g.lineTo(x + H, 0); g.lineTo(x + H + 24, 0); g.lineTo(x + 24, H); g.fill(); }
    g.fillStyle = '#ffffff';
    g.font = '900 104px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.shadowColor = 'rgba(120,40,0,0.35)';
    g.shadowBlur = 8;
    g.fillText('SportsBay Open', W / 2, H / 2 + 6);
  });
}

// ---------- Schläger ----------

const paddleMats = {};
function makePaddle() {
  paddleMats.red ??= new THREE.MeshPhysicalMaterial({ color: '#d7263d', roughness: 0.5, sheen: 0.5, sheenRoughness: 0.5, sheenColor: new THREE.Color('#ff9a9a') });
  paddleMats.black ??= new THREE.MeshPhysicalMaterial({ color: '#1b1c22', roughness: 0.5, sheen: 0.4, sheenColor: new THREE.Color('#555a66') });
  paddleMats.wood ??= new THREE.MeshPhysicalMaterial({ color: '#e3b27a', roughness: 0.45, clearcoat: 0.6, clearcoatRoughness: 0.25 });
  paddleMats.edge ??= new THREE.MeshStandardMaterial({ color: '#b5814e', roughness: 0.5 });
  const paddle = new THREE.Group();
  const face1 = new THREE.Mesh(new THREE.CylinderGeometry(0.079, 0.079, 0.003, 48), paddleMats.red);
  face1.position.y = 0.0035;
  const face2 = new THREE.Mesh(new THREE.CylinderGeometry(0.079, 0.079, 0.003, 48), paddleMats.black);
  face2.position.y = -0.0035;
  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.0045, 48), paddleMats.edge);
  const blade = new THREE.Group();
  blade.add(face1, face2, core);
  blade.rotation.z = Math.PI / 2; // Schlagfläche steht senkrecht, Normale = lokale x-Achse (rot: -x, schwarz: +x)
  blade.position.y = -0.17;
  const handle = new THREE.Mesh(new RoundedBoxGeometry(0.03, 0.105, 0.024, 3, 0.009), paddleMats.wood);
  handle.position.y = -0.05;
  const neck = new THREE.Mesh(new RoundedBoxGeometry(0.036, 0.03, 0.012, 2, 0.005), paddleMats.wood);
  neck.position.y = -0.098;
  paddle.add(blade, handle, neck);
  for (const m of [face1, face2, handle]) m.castShadow = true;
  return paddle;
}

// ---------- Arm-IK für die Spielfiguren in dritter Person ----------

const L1 = BODY.upperArm, L2 = BODY.foreArm;
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _qe = new THREE.Quaternion();
const AX = new THREE.Vector3(1, 0, 0);

/**
 * Arm so ausrichten, dass die Hand bei `target` liegt (Koordinaten des Oberkörpers).
 * pole: wohin der Ellbogen zeigen soll; faceN: Richtung, in die die Schlagfläche zeigen soll; black: schwarze statt rote Seite
 */
export function solveArm(arm, target, pole, faceN, black = false) {
  const S = arm.shoulder.position;
  const t = _a.subVectors(target, S);
  const d = Math.min(Math.max(t.length(), 0.1), L1 + L2 - 0.004);
  t.normalize();
  const cosA = (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  const p = _b.copy(pole).addScaledVector(t, -pole.dot(t)).normalize();
  const d1 = _c.copy(t).multiplyScalar(cosA).addScaledVector(p, sinA); // Oberarm
  const d2 = _d.copy(t).multiplyScalar(d).addScaledVector(d1, -L1).divideScalar(L2); // Unterarm
  // Basis des Oberarms: -y entlang des Arms, Beugung zur lokalen -z
  _y.copy(d1).negate();
  _z.copy(d2).addScaledVector(d1, -d1.dot(d2));
  if (_z.lengthSq() < 1e-6) _z.copy(p); else _z.normalize().negate();
  _x.crossVectors(_y, _z).normalize();
  _z.crossVectors(_x, _y);
  arm.upper.quaternion.setFromRotationMatrix(_m4.makeBasis(_x, _y, _z));
  const e = Math.acos(Math.max(-1, Math.min(1, d1.dot(d2))));
  arm.elbow.rotation.set(e, 0, 0);
  // Schlagfläche durch Drehen der Hand um die Unterarmachse ausrichten
  _qe.setFromAxisAngle(AX, e);
  _q.copy(arm.upper.quaternion).multiply(_qe).invert();
  const n = _a.copy(faceN).normalize().multiplyScalar(black ? 1 : -1).applyQuaternion(_q);
  arm.hand.rotation.set(0, Math.atan2(-n.z, n.x), 0);
}

const _qh = new THREE.Quaternion(), _qt = new THREE.Quaternion(), _qx = new THREE.Quaternion();
/** Schläger in der Hand ausrichten: Klinge zeigt nach bladeDir, rote (oder schwarze) Fläche nach faceN (Oberkörper-Koordinaten) */
export function aimPaddle(arm, paddle, bladeDir, faceN, black) {
  _qx.setFromAxisAngle(AX, arm.elbow.rotation.x);
  _qh.copy(arm.upper.quaternion).multiply(_qx).multiply(arm.hand.quaternion);
  const y = _y.copy(bladeDir).normalize().negate();
  const x = _x.copy(faceN).addScaledVector(y, -faceN.dot(y)).normalize().multiplyScalar(black ? 1 : -1);
  const z = _z.crossVectors(x, y);
  _qt.setFromRotationMatrix(_m4.makeBasis(x, y, z));
  paddle.quaternion.copy(_qh.invert()).multiply(_qt);
  paddle.position.set(0, 0.035, 0).applyQuaternion(paddle.quaternion);
}

const v3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);
// Schlüsselhaltungen (Rechtshänder, Blick nach -z): Handpunkt w, Ellbogenrichtung pole, Klingenrichtung b,
// Schlagfläche n, Oberkörperdrehung yaw
const KEY = {
  ready: { w: [0.19, 0.94, -0.31], pole: [0.8, -1, 0.5], b: [-0.3, 0.75, -0.55], n: [0, 0.2, -1], yaw: 0 },
  fh: {
    back: { w: [0.46, 0.86, 0.04], pole: [0.3, -1, 0.7], b: [0.75, 0.3, 0.45], n: [-0.3, -0.1, -1], yaw: -0.38 },
    hit: { w: [0.34, 0.97, -0.36], pole: [0.6, -1, 0.35], b: [0.6, 0.45, -0.45], n: [-0.25, 0.15, -1], yaw: 0.05 },
    end: { w: [-0.17, 1.2, -0.33], pole: [0.9, -0.5, 0.25], b: [-0.6, 0.75, 0.0], n: [0.55, 0.1, -0.85], yaw: 0.5 },
  },
  bh: {
    back: { w: [-0.03, 0.9, -0.2], pole: [1, -0.35, -0.15], b: [-0.75, 0.2, -0.35], n: [0.15, 0.1, -1], yaw: 0.22, black: true },
    hit: { w: [0.13, 0.98, -0.39], pole: [1, -0.5, -0.05], b: [-0.45, 0.6, -0.6], n: [0, 0.15, -1], yaw: 0, black: true },
    end: { w: [0.4, 1.14, -0.3], pole: [0.8, -0.6, 0.35], b: [0.45, 0.8, -0.35], n: [-0.4, 0.2, -0.9], yaw: -0.22, black: true },
  },
};
for (const k of [KEY.ready, ...Object.values(KEY.fh), ...Object.values(KEY.bh)]) {
  k.w = v3(k.w); k.pole = v3(k.pole); k.n = v3(k.n); k.b = v3(k.b);
}
const easeIO = (t) => t * t * (3 - 2 * t);

/** Zwischenhaltung: a→b mit Anteil t */
export function mixPose(out, a, b, t) {
  out.w.lerpVectors(a.w, b.w, t);
  out.pole.lerpVectors(a.pole, b.pole, t);
  out.n.lerpVectors(a.n, b.n, t);
  out.b.lerpVectors(a.b, b.b, t);
  out.yaw = a.yaw + (b.yaw - a.yaw) * t;
  out.black = t < 0.5 ? !!a.black : !!b.black;
  return out;
}
/** Bogen durch den Treffpunkt: quadratische Kurve back → hit → end */
export function arcPose(out, k, t) {
  const c = _b.copy(k.hit.w).multiplyScalar(2).addScaledVector(k.back.w, -0.5).addScaledVector(k.end.w, -0.5);
  const s = 1 - t;
  out.w.copy(k.back.w).multiplyScalar(s * s).addScaledVector(c, 2 * s * t).addScaledVector(k.end.w, t * t);
  const h = t < 0.5 ? t * 2 : (t - 0.5) * 2;
  const [a, b] = t < 0.5 ? [k.back, k.hit] : [k.hit, k.end];
  out.pole.lerpVectors(a.pole, b.pole, h);
  out.n.lerpVectors(a.n, b.n, h);
  out.b.lerpVectors(a.b, b.b, h);
  out.yaw = a.yaw + (b.yaw - a.yaw) * h;
  out.black = !!k.hit.black;
  return out;
}
export const newPose = () => ({ w: new THREE.Vector3(), pole: new THREE.Vector3(), n: new THREE.Vector3(), b: new THREE.Vector3(), yaw: 0, black: false });
export const copyPose = (p) => ({ w: p.w.clone(), pole: p.pole.clone(), n: p.n.clone(), b: p.b.clone(), yaw: p.yaw, black: p.black });

// ---------- Szene ----------

export class PongScene {
  constructor(container) {
    this.gfx = getGfx(container);
    this.renderer = this.gfx.renderer;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.03, 1500);
    this.camPos = new THREE.Vector3(0, 1.5, HL + 0.7);
    this.camLook = new THREE.Vector3(0, 0.75, -1.1);
    this.camera.position.copy(this.camPos);
    this.scene.add(this.camera); // Kamera im Szenengraph: der eigene Schläger hängt an ihr
    this.view = 'single';
    this.active = true;

    this.world = buildBeach(this.scene, this.gfx, {
      center: [0, 0], R0: 15, R1: 30, seed: 5,
      shadow: { x: 6.5, z: 6.5, cx: 0, cz: 0 },
      palms: [[-5.6, -3.6, 5.6, 1], [5.9, -5.0, 6.3, -1], [-6.4, 3.0, 4.9, 1], [6.3, 2.4, 4.6, -1],
        [-10.5, -9.5, 6.8, 1], [11.5, -11, 7.4, -1], [-9.5, 8.5, 6.2, 1], [10.5, 9.5, 5.6, -1], [-14, -2, 6.5, 1], [14.5, 1, 6, -1]],
      umbrellas: [[4.3, -1.6, '#ff6b6b', '#ffffff'], [-4.6, 1.6, '#2bb3b1', '#ffffff'], [-8.5, -6.5, '#ffd166', '#ff6b6b'], [8.8, 6.2, '#7b8cff', '#ffffff']],
      chairs: [[5.0, -0.5, -0.6, '#ff6b6b'], [-5.3, 2.6, 0.9, '#2bb3b1'], [9.6, 4.8, -2.2, '#7b8cff']],
      tower: [-12.5, -15, 0.5],
      balls: [[-3.9, -3.2]],
      spectators: [[-3.7, -2.4, -Math.PI / 2 - 0.35], [3.8, -2.9, Math.PI / 2 + 0.3], [-3.9, -0.6, -Math.PI / 2],
        [3.7, 2.4, Math.PI / 2 - 0.35], [-3.8, 2.9, -Math.PI / 2 + 0.3]],
    });
    this.world.sand.position.y = -0.02; // Sand knapp unter der Plattform
    this.buildDeck();
    this.buildTable();

    this.ball = new THREE.Mesh(new THREE.SphereGeometry(BALL_VIS, 32, 20),
      new THREE.MeshPhysicalMaterial({ color: '#ff9426', roughness: 0.32, clearcoat: 0.5, emissive: '#ff7a00', emissiveIntensity: 0.15 }));
    this.ball.castShadow = true;
    this.scene.add(this.ball);
    this.ballShadow = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.16),
      new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false }));
    this.ballShadow.rotation.x = -Math.PI / 2;
    this.scene.add(this.ballShadow);
    // Leuchtring, wenn der Ball schlagbereit ist
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.06, 0.076, 48),
      new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    this.ring.renderOrder = 2;
    this.scene.add(this.ring);
    // Spur
    this.trail = [];
    const trailMat = new THREE.MeshBasicMaterial({ color: '#ffd29a', transparent: true, opacity: 0.35, depthWrite: false });
    for (let i = 0; i < 10; i++) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(BALL_VIS * (0.85 - i * 0.06), 12, 8), trailMat.clone());
      m.visible = false;
      this.scene.add(m);
      this.trail.push(m);
    }
    this.trailPts = [];
    this.players = {};
    this.tmp = new THREE.Vector3();
    this.pose = newPose();
  }

  get canvas() { return this.gfx.canvas; }
  resize() {}
  setActive(on) { this.active = on; }

  onResize(w, h) {
    this.camera.fov = w / h < 1 ? 80 : 64;
  }

  buildDeck() {
    const s = this.scene;
    const deck = new THREE.Mesh(new RoundedBoxGeometry(6.6, 0.14, 9.4, 3, 0.04),
      new THREE.MeshStandardMaterial({ map: deckTexture(), roughness: 0.78 }));
    deck.position.y = -0.07;
    deck.receiveShadow = true;
    s.add(deck);
    // Umrandung: Pfosten und dicke Taue
    const wood = new THREE.MeshStandardMaterial({ color: '#f4efe6', roughness: 0.55 });
    const rope = new THREE.MeshStandardMaterial({ color: '#d9c08f', roughness: 0.9 });
    const posts = [];
    for (const x of [-3.2, 3.2]) for (const z of [-4.6, -2.3, 2.3, 4.6]) posts.push([x, z]);
    for (const [x, z] of posts) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.055, 0.7, 14), wood);
      p.position.set(x, 0.35, z);
      p.castShadow = true;
      s.add(p);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.06, 14, 10), wood);
      cap.position.set(x, 0.72, z);
      s.add(cap);
    }
    for (const x of [-3.2, 3.2]) {
      for (const [z0, z1] of [[-4.6, -2.3], [2.3, 4.6]]) {
        const pts = [];
        for (let k = 0; k <= 12; k++) {
          const t = k / 12;
          pts.push(new THREE.Vector3(x, 0.62 - Math.sin(t * Math.PI) * 0.12, z0 + (z1 - z0) * t));
        }
        const r = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.018, 8), rope);
        r.castShadow = true;
        s.add(r);
      }
    }
    // Wimpelkette zwischen zwei Masten quer über der Netzlinie
    const poleMat = new THREE.MeshStandardMaterial({ color: '#f4f1ea', roughness: 0.4 });
    const flagCols = ['#ff7b6b', '#ffd166', '#2bb3b1', '#ffffff', '#7b8cff'];
    for (const x of [-3.35, 3.35]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 3.5, 12), poleMat);
      pole.position.set(x, 1.75, 0);
      pole.castShadow = true;
      s.add(pole);
    }
    const sag = (t) => 3.35 - 0.5 * (1 - (2 * t - 1) ** 2);
    const pts = [];
    for (let k = 0; k <= 30; k++) { const t = k / 30; pts.push(new THREE.Vector3(-3.35 + 6.7 * t, sag(t), 0)); }
    s.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.006, 5), poleMat));
    const tri = new THREE.Shape();
    tri.moveTo(-0.1, 0); tri.lineTo(0.1, 0); tri.lineTo(0, -0.24); tri.closePath();
    const geo = new THREE.ShapeGeometry(tri);
    this.flags = [];
    for (let k = 1; k < 26; k++) {
      const t = k / 26;
      const f = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: flagCols[k % flagCols.length], side: THREE.DoubleSide, roughness: 0.7 }));
      f.position.set(-3.35 + 6.7 * t, sag(t), 0);
      f.castShadow = true;
      s.add(f);
      this.flags.push(f);
    }
    // Banner an beiden Enden
    const bmat = new THREE.MeshStandardMaterial({ map: bannerTexture(), roughness: 0.7 });
    for (const z of [-4.75, 4.75]) {
      const b = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 0.68), bmat);
      b.position.set(0, 0.5, z);
      if (z > 0) b.rotation.y = Math.PI;
      s.add(b);
      for (const x of [-1.85, 1.85]) {
        const p = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.95, 10), poleMat);
        p.position.set(x, 0.47, z);
        s.add(p);
      }
    }
  }

  buildTable() {
    const s = this.scene;
    const geo = new RoundedBoxGeometry(T.W, 0.03, T.L, 3, 0.008);
    // Textur über die Lage in x/z legen, damit die Linien genau an den Kanten sitzen
    const pos = geo.attributes.position, uv = geo.attributes.uv;
    for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / T.W + 0.5, 0.5 - pos.getZ(i) / T.L);
    const top = new THREE.Mesh(geo, new THREE.MeshPhysicalMaterial({ map: tableTopTexture(), roughness: 0.38, clearcoat: 0.35, clearcoatRoughness: 0.35 }));
    top.position.y = T.H - 0.015;
    top.castShadow = true; top.receiveShadow = true;
    s.add(top);
    const frameMat = new THREE.MeshStandardMaterial({ color: '#2b313c', roughness: 0.4, metalness: 0.55 });
    const apron = new THREE.Mesh(new THREE.BoxGeometry(T.W - 0.1, 0.07, T.L - 0.1), frameMat);
    apron.position.y = T.H - 0.065;
    apron.castShadow = true;
    s.add(apron);
    const wheelMat = new THREE.MeshStandardMaterial({ color: '#16171c', roughness: 0.6 });
    for (const x of [-HW + 0.2, HW - 0.2]) {
      for (const z of [-HL + 0.32, HL - 0.32]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.028, T.H - 0.1, 14), frameMat);
        leg.position.set(x, (T.H - 0.1) / 2 + 0.05, z);
        leg.castShadow = true;
        s.add(leg);
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.032, 20), wheelMat);
        wheel.rotation.z = Math.PI / 2;
        wheel.position.set(x, 0.042, z);
        s.add(wheel);
      }
    }
    for (const z of [-HL + 0.32, HL - 0.32]) {
      const brace = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, T.W - 0.4, 10), frameMat);
      brace.rotation.z = Math.PI / 2;
      brace.position.set(0, 0.28, z);
      s.add(brace);
    }
    const net = new THREE.Mesh(new THREE.PlaneGeometry(T.W + 0.3, T.net),
      new THREE.MeshStandardMaterial({ map: netTexture(), transparent: true, side: THREE.DoubleSide, depthWrite: false, roughness: 0.8 }));
    net.position.set(0, T.H + T.net / 2, 0);
    s.add(net);
    for (const x of [-(HW + 0.15), HW + 0.15]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, T.net + 0.03, 12), frameMat);
      post.position.set(x, T.H + T.net / 2 + 0.005, 0);
      s.add(post);
      const clamp = new THREE.Mesh(new RoundedBoxGeometry(0.16, 0.035, 0.05, 2, 0.01), frameMat);
      clamp.position.set(x - Math.sign(x) * 0.07, T.H + 0.004, 0);
      s.add(clamp);
    }
  }

  /** Spielfiguren anlegen: list = [{ side: 'A'|'B', color, hand: 'R'|'L', name, id }] */
  setPlayers(list) {
    for (const p of Object.values(this.players)) p.char.dispose();
    for (const old of this.vmGroups || []) old.removeFromParent();
    this.vmGroups = [];
    this.players = {};
    for (const p of list) {
      const look = lookFor(p);
      const char = new Character(look);
      const s = p.side === 'A' ? 1 : -1;
      char.root.position.set(0, 0, s * (HL + STAND));
      char.root.rotation.y = p.side === 'A' ? 0 : Math.PI;
      // etwas breiterer Stand
      for (const k of [-1, 1]) { char.legs[k].hip.rotation.z = k * 0.09; char.legs[k].foot.rotation.z = -k * 0.09; }
      this.scene.add(char.root);
      const armSide = p.hand === 'L' ? -1 : 1;
      const paddle = makePaddle();
      char.arms[armSide].grip.add(paddle);
      this.players[p.side] = { side: p.side, char, obj: char.root, paddle, look, hand: p.hand, armSide, x: 0, tx: 0, swing: null, idle: Math.random() * 6, prep: 0, prepStroke: 'fh' };
    }
  }

  /** Ich-Perspektive aus den Augen des Spielers auf Seite `side`. Vom eigenen Körper sieht man nur Hand und Schläger. */
  setView(v, side = 'A') {
    this.view = v;
    this.camSide = side;
    this.camSign = side === 'B' ? -1 : 1; // Bildschirm rechts = Welt +x (Blick von A) oder -x (Blick von B)
    const a = this.players[side];
    if (!a) return;
    a.char.root.visible = false;
    for (const old of this.vmGroups || []) old.removeFromParent();
    const m = a.armSide;
    // Eigener Schläger als „Hand im Bild“ unten an der Kamera (Griff unten, Schlagfläche zum Netz)
    const vm = new THREE.Group();
    const tilt = new THREE.Group();
    const flip = new THREE.Group();
    flip.rotation.x = Math.PI;
    tilt.rotation.y = Math.PI / 2;
    const paddle = makePaddle();
    paddle.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.frustumCulled = false; } });
    flip.add(paddle);
    tilt.add(flip);
    vm.add(tilt);
    // Faust um den Griff: Griff läuft schräg durch die Faust, Daumen auf der roten Seite, Unterarm schräg nach unten aus dem Bild
    const fist = makeFPHand(a.look, m);
    fist.hand.setCurl(0.92, 0.35);
    const sb = Math.sin(0.62), cb = Math.cos(0.62);
    const xp = new THREE.Vector3(m, 0, 0), yp = new THREE.Vector3(0, sb, cb), zp = new THREE.Vector3(0, -m * cb, m * sb);
    const inHand = new THREE.Matrix4().makeBasis(xp, yp, zp); // Schläger in Hand-Koordinaten
    const gripC = new THREE.Vector3(-m * 0.021, -0.092, 0);
    inHand.setPosition(gripC.addScaledVector(yp, 0.05));
    inHand.invert().decompose(fist.root.position, fist.root.quaternion, fist.root.scale);
    flip.add(fist.root);
    // freie Hand für den Aufschlag: offene Hand, Handfläche nach oben, hält den Ball
    const free = makeFPHand(a.look, -m);
    free.hand.setCurl(0.42, 0.18);
    const palmN = new THREE.Vector3(-0.1 * m, 0.95, 0.3).normalize();
    const fingerDir = new THREE.Vector3(0.2 * m, 0.3, -0.93).normalize();
    orientHand(free.root, -m, palmN, fingerDir);
    const freeRoot = free.root;
    freeRoot.visible = false;
    this.camera.add(vm, freeRoot);
    this.vmGroups = [vm, freeRoot];
    a.vm = { group: vm, tilt, free: freeRoot, palmN, fingerDir };
    this.camera.position.set(0, 1.5, this.camSign * (HL + 0.7));
  }

  /** Schlagbewegung abspielen: stroke 'fh' | 'bh', power 0..1 */
  swing(side, stroke, power = 0.6) {
    const p = this.players[side];
    if (!p) return;
    p.swing = { stroke: stroke === 'bh' ? 'bh' : 'fh', power, t: 0, from: p.vm || !p.lastPose ? null : copyPose(p.lastPose) };
    p.prep = 0;
  }

  moveTo(side, x) {
    const p = this.players[side];
    if (p) p.tx = Math.max(-HW - 0.9, Math.min(HW + 0.9, x));
  }

  /** Aktuelle Position der freien Hand (für den Ball beim Aufschlag) */
  handPos(side, out = new THREE.Vector3()) {
    const p = this.players[side];
    if (!p) return out.set(0, T.H + 0.2, 0);
    if (p.vm) {
      // Ich-Perspektive: Ball gut sichtbar vor dir, auf der Seite der freien Hand
      this.camera.updateMatrixWorld(true);
      return this.camera.localToWorld(out.set(-p.armSide * 0.16, -0.2, -0.62));
    }
    p.obj.updateMatrixWorld(true);
    return p.char.arms[-p.armSide].hand.getWorldPosition(out);
  }

  /** Eigener Schläger im Bild: Ruhe rechts unten (Linkshänder links), Schwung quer durchs Bild */
  poseViewModel(p, dt, st) {
    const m = p.armSide;
    let x = 0.27 * m, y = -0.27, z = -0.55, yaw = 0, roll = -0.25 * m;
    if (p.swing) {
      p.swing.t += dt;
      const u = Math.min(1, p.swing.t / 0.32);
      const amp = 0.75 + p.swing.power * 0.5;
      const back = u < 0.22 ? u / 0.22 : Math.max(0, 1 - (u - 0.22) / 0.2);
      const thru = u < 0.22 ? 0 : (u - 0.22) / 0.78;
      const ease = easeIO(thru);
      if (p.swing.stroke === 'fh') {
        // Vorhand: von außen quer vor den Körper
        x = m * (0.27 + back * 0.12 - ease * 0.62 * amp);
        yaw = m * (0.5 * back - 1.1 * ease);
      } else {
        // Rückhand: vom Körper nach außen, Schlagfläche gedreht
        x = m * (0.27 - back * 0.4 - 0.4 + ease * 0.55 * amp);
        yaw = m * (-0.6 * back + 0.9 * ease); roll = 0.35 * m; // Rückseite (schwarz) zeigt nach vorn
      }
      z = -0.55 - Math.sin(thru * Math.PI) * 0.18;
      y = -0.27 + Math.sin(thru * Math.PI) * 0.08;
      if (u >= 1) p.swing = null;
    }
    // ruhiges Mitatmen, damit die Hand nicht wie festgeklebt wirkt
    const br = Math.sin(p.idle * 2.2) * 0.004;
    p.vm.group.position.set(x, y + br, z);
    p.vm.tilt.rotation.set(0, Math.PI / 2 + yaw, roll);
    // freie Hand beim eigenen Aufschlag unter dem Ball
    const fr = p.vm.free;
    fr.visible = !!st.serveHand;
    if (fr.visible) {
      // Ball liegt in der Hand (tiefster Punkt der Wippbewegung), die Hand bleibt dort, wenn er hochgeworfen wird
      const ball = this.camera.worldToLocal(this.handPos(this.camSide, this.tmp).add(UP5));
      fr.position.copy(ball).addScaledVector(p.vm.palmN, -(0.017 + BALL_VIS)).addScaledVector(p.vm.fingerDir, -0.05);
    }
  }

  /** Spielfigur in dritter Person: Bereitschaft, Ausholen vor dem Schlag und Durchschwingen */
  poseArm(p, dt, st) {
    if (p.vm) { this.poseViewModel(p, dt, st); return; }
    const c = p.char;
    const m = p.armSide;
    const pose = this.pose;
    // Vorbereitung: Ball kommt auf diese Seite zu
    const prepIn = st.prep && st.prep.side === p.side ? st.prep.in : null;
    let prep = 0;
    if (prepIn !== null && prepIn > -0.05) {
      prep = Math.min(1, Math.max(0, 1 - (prepIn - 0.12) / 0.45));
      if (st.prep.stroke) p.prepStroke = st.prep.stroke;
      else if (st.ball?.p) {
        const local = p.obj.worldToLocal(this.tmp.set(st.ball.p[0], st.ball.p[1], st.ball.p[2]));
        if (prep < 0.3) p.prepStroke = local.x * m > -0.08 ? 'fh' : 'bh';
      }
    }
    p.prep += (prep - p.prep) * (1 - Math.exp(-dt * 10));
    const k = KEY[p.prepStroke];
    if (p.swing) {
      p.swing.t += dt;
      const sk = KEY[p.swing.stroke];
      const t = p.swing.t;
      if (t < 0.07 && p.swing.from?.w) {
        // aus der aktuellen Haltung in den Treffpunkt
        mixPose(pose, p.swing.from, sk.hit, easeIO(t / 0.07));
      } else if (t < 0.24) {
        arcPose(pose, sk, 0.5 + 0.5 * easeIO(Math.min(1, (t - 0.07) / 0.17)));
      } else if (t < 0.62) {
        mixPose(pose, sk.end, KEY.ready, easeIO((t - 0.24) / 0.38));
      } else {
        mixPose(pose, KEY.ready, KEY.ready, 0);
        p.swing = null;
      }
    } else if (p.prep > 0.01) {
      // Ausholen, kurz vor dem Ball schon leicht nach vorn
      const pr = p.prep;
      if (pr < 0.8) mixPose(pose, KEY.ready, k.back, easeIO(pr / 0.8));
      else arcPose(pose, k, ((pr - 0.8) / 0.2) * 0.35);
    } else {
      mixPose(pose, KEY.ready, KEY.ready, 0);
      // leichtes Wippen in der Bereitschaft
      pose.w.y += Math.sin(p.idle * 4) * 0.01;
    }
    p.lastPose = copyPose(pose);
    // Rechts-/Linkshänder spiegeln
    if (m < 0) { pose.w.x *= -1; pose.pole.x *= -1; pose.n.x *= -1; pose.b.x *= -1; pose.yaw *= -1; }
    solveArm(c.arms[m], pose.w, pose.pole, pose.n, pose.black);
    aimPaddle(c.arms[m], p.paddle, pose.b, pose.n, pose.black);
    c.body.rotation.y += (pose.yaw - c.body.rotation.y) * (1 - Math.exp(-dt * 18));
    // leicht nach vorn gebeugt, Drehpunkt in der Hüfte
    c.body.rotation.x = -0.1;
    c.body.position.set(0, -0.03 + BODY.hipY * (1 - Math.cos(0.1)), BODY.hipY * Math.sin(0.1));
    const free = c.arms[-m];
    free.upper.rotation.set(0.55, 0, -0.38 * m);
    free.elbow.rotation.set(1.05, 0, 0);
    free.hand.rotation.set(0, 0, 0);
  }

  /**
   * state: { ball: {p, v}, ballVisible, inFlight, ready (0..1 schlagbereit), smash, prep: { side, in, stroke }, serveHand }
   */
  update(dt, st) {
    const k = 1 - Math.exp(-dt * 7);
    const b = st.ball?.p;
    for (const [side, p] of Object.entries(this.players)) {
      p.x += (p.tx - p.x) * (1 - Math.exp(-dt * 5));
      p.idle += dt;
      const s = side === 'A' ? 1 : -1;
      p.obj.position.x = p.x;
      p.obj.position.y = Math.abs(Math.sin(p.idle * 4)) * 0.008;
      p.obj.position.z = s * (HL + STAND);
      if (!p.vm) {
        if (b && st.ballVisible) p.char.lookAt(this.tmp.set(b[0], b[1], b[2]));
        else p.char.lookAt(null);
        p.char.update(dt, { idleArms: false });
      }
      this.poseArm(p, dt, st);
    }

    this.ball.visible = !!(b && st.ballVisible);
    this.ballShadow.visible = this.ball.visible;
    if (b) {
      this.ball.position.set(b[0], b[1] + (BALL_VIS - T.r), b[2]);
      const onTable = Math.abs(b[0]) <= HW && Math.abs(b[2]) <= HL && b[1] >= T.H - 0.01;
      const gy = onTable ? T.H + 0.002 : 0.012;
      const hgt = Math.max(0, b[1] - gy);
      this.ballShadow.position.set(b[0] + hgt * 0.25, gy, b[2] - hgt * 0.2);
      const sc = 1 + hgt * 0.8;
      this.ballShadow.scale.set(sc, sc, sc);
      this.ballShadow.material.opacity = Math.max(0.15, 1 - hgt * 0.6);
      // Spur bei schnellen Bällen
      this.trailPts.unshift([...b]);
      this.trailPts.length = Math.min(this.trailPts.length, this.trail.length * 2);
      this.trail.forEach((m, i) => {
        const q = this.trailPts[i * 2 + 2];
        m.visible = !!q && this.ball.visible && st.inFlight;
        if (q) m.position.set(q[0], q[1] + (BALL_VIS - T.r), q[2]);
        m.material.opacity = 0.32 * (1 - i / this.trail.length);
      });
      this.ring.position.copy(this.ball.position);
      this.ring.quaternion.copy(this.camera.quaternion);
      const r = st.ready || 0;
      if (st.smash) {
        // Schmetterball-Chance: pulsierender lila Ring
        const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 70);
        this.ring.material.opacity = 0.75 + pulse * 0.25;
        this.ring.material.color.set('#b14cff');
        this.ring.scale.setScalar(2.3 - r * 0.9 + pulse * 0.15);
        this.ball.material.emissiveIntensity = 0.5 + r * 0.6;
      } else {
        this.ring.material.opacity = r * 0.95;
        this.ring.material.color.set(r > 0.8 ? '#7dff8a' : '#ffffff');
        this.ring.scale.setScalar(1.8 - r * 0.8);
        this.ball.material.emissiveIntensity = 0.15 + r * 0.6;
      }
    }
    this.ring.visible = this.ball.visible;

    // Kamera: Augen der eigenen Figur, Blick über den Tisch
    const cs = this.camSign || 1;
    const pa = this.players[this.camSide || 'A'];
    const fx = pa ? pa.x : 0;
    this.camPos.set(fx * 0.85, 1.5, cs * (HL + 0.7));
    this.camLook.set(fx * 0.3, T.H - 0.05, -cs * HL * 0.55);
    this.camera.position.lerp(this.camPos, k);
    this.lookCur ??= this.camLook.clone();
    this.lookCur.lerp(this.camLook, k);
    this.camera.lookAt(this.lookCur);

    // Wimpel flattern leicht
    const tt = performance.now() / 1000;
    this.flags?.forEach((f, i) => { f.rotation.x = Math.sin(tt * 2.4 + i * 0.7) * 0.25; });
    this.world.update(dt, this.ball.visible ? this.ball.position : null);
    if (this.active) this.gfx.render(this.scene, this.camera, LOOK, (w, h) => this.onResize(w, h));
  }

  /** Zuschauer jubeln (nach einem schönen Punkt) */
  cheer(kind = 'cheer') { this.world.cheer(kind); }
}
