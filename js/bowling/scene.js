// 3D-Darstellung Bowling (Three.js): Halle aus hall.js, Pins und Kugel aus der Physik (physics.js),
// eigener Wurfarm in der Ich-Perspektive, Spiegelung auf der Bahn, Betrieb auf den Nachbarbahnen.
import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { L, PIN_SPOTS } from './physics.js';
import { getGfx, canvasTexture, rand } from '../gfx/core.js';
import { makeFPArm, lookFor } from '../gfx/avatar.js';
import { buildHall, drawMonitor, LANE_X, PLAYER_LANE } from './hall.js';
import { buildFrames, totalScore } from './score.js';

// ---------- Pins und Kugeln ----------

const PIN_PROFILE = [
  [0, 0], [0.026, 0], [0.034, 0.01], [0.046, 0.04], [0.056, 0.08], [0.0605, 0.114], [0.058, 0.15],
  [0.05, 0.19], [0.038, 0.225], [0.027, 0.255], [0.0225, 0.27], [0.024, 0.29], [0.03, 0.315],
  [0.032, 0.335], [0.029, 0.355], [0.02, 0.372], [0.01, 0.379], [0, 0.381],
];

function pinGeometry() {
  const curve = new THREE.SplineCurve(PIN_PROFILE.map(([r, y]) => new THREE.Vector2(r, y)));
  const pts = curve.getSpacedPoints(90).map((p) => new THREE.Vector2(Math.max(0, p.x), p.y - L.pinCom));
  pts[0].x = 0; pts[pts.length - 1].x = 0;
  const geo = new THREE.LatheGeometry(pts, 48);
  geo.computeVertexNormals();
  return geo;
}

function pinMaterial() {
  // Rote Streifen am Hals entlang der Profilhöhe (v-Koordinate der Lathe-Geometrie folgt der Bogenlänge)
  const curve = new THREE.SplineCurve(PIN_PROFILE.map(([r, y]) => new THREE.Vector2(r, y)));
  const pts = curve.getSpacedPoints(90);
  const tex = canvasTexture(8, 1024, (g, w, h) => {
    for (let py = 0; py < h; py++) {
      const v = 1 - py / (h - 1);
      const y = pts[Math.round(v * (pts.length - 1))].y;
      const red = (y > 0.242 && y < 0.256) || (y > 0.263 && y < 0.277);
      g.fillStyle = red ? '#d11f2c' : '#fdfbf6';
      g.fillRect(0, py, w, 1);
    }
  });
  return new THREE.MeshPhysicalMaterial({ map: tex, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.06 });
}

// Kugel-Designs (Freischaltungen, siehe progress.js)
const BALL_SKINS = {
  ocean: { base: '#0b3d91', swirl: [205, 230], light: [30, 70], gloss: 0.12 },
  flame: { base: '#c2260f', swirl: [10, 45], light: [45, 70], gloss: 0.14 },
  galaxy: { base: '#120a2a', swirl: [255, 300], light: [20, 55], stars: true, gloss: 0.08 },
  ice: { base: '#7fd6e0', swirl: [180, 200], light: [70, 95], gloss: 0.1 },
  gold: { base: '#b8860b', swirl: [38, 50], light: [40, 75], metal: 0.85, gloss: 0.14 },
  neon: { base: '#07070c', neon: ['#00f0ff', '#ff2bd6', '#b6ff00'], gloss: 0.08 },
  rainbow: { base: '#ffffff', rainbow: true, gloss: 0.12 },
  champion: { base: '#0c0c0f', swirl: [42, 50], light: [35, 60], gold: true, metal: 0.5, gloss: 0.08 },
};

function wave(g, w, h) {
  g.beginPath();
  const y = rand(0, h);
  g.moveTo(0, y);
  const f = rand(0.005, 0.02), a = rand(20, 100), ph = rand(0, 6);
  for (let x = 0; x <= w; x += 8) g.lineTo(x, y + Math.sin(x * f + ph) * a);
  g.stroke();
}

function ballTexture(color, skin = 'classic') {
  const sk = BALL_SKINS[skin];
  return canvasTexture(1024, 512, (g, w, h) => {
    if (!sk) {
      const base = new THREE.Color(color);
      const hsl = {}; base.getHSL(hsl);
      g.fillStyle = `hsl(${hsl.h * 360}, ${Math.min(100, hsl.s * 110)}%, ${hsl.l * 60}%)`;
      g.fillRect(0, 0, w, h);
      for (let i = 0; i < 40; i++) {
        g.strokeStyle = `hsla(${hsl.h * 360 + rand(-25, 25)}, ${hsl.s * 100}%, ${rand(28, 78)}%, ${rand(0.25, 0.6)})`;
        g.lineWidth = rand(5, 26);
        wave(g, w, h);
      }
    } else if (sk.rainbow) {
      for (let x = 0; x < w; x += 4) { g.fillStyle = `hsl(${(x / w) * 360}, 85%, 55%)`; g.fillRect(x, 0, 4, h); }
      for (let i = 0; i < 16; i++) { g.strokeStyle = `rgba(255,255,255,${rand(0.15, 0.35)})`; g.lineWidth = rand(3, 14); wave(g, w, h); }
    } else if (sk.neon) {
      g.fillStyle = sk.base; g.fillRect(0, 0, w, h);
      g.shadowBlur = 20;
      for (let i = 0; i < 12; i++) {
        const c = sk.neon[i % sk.neon.length];
        g.strokeStyle = c; g.shadowColor = c; g.lineWidth = rand(3, 8);
        wave(g, w, h);
      }
      g.shadowBlur = 0;
    } else {
      g.fillStyle = sk.base; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 44; i++) {
        g.strokeStyle = `hsla(${rand(sk.swirl[0], sk.swirl[1])}, 80%, ${rand(sk.light[0], sk.light[1])}%, ${rand(0.2, 0.55)})`;
        g.lineWidth = rand(5, 28);
        wave(g, w, h);
      }
      if (sk.stars) {
        for (let i = 0; i < 500; i++) { g.fillStyle = `rgba(255,255,255,${rand(0.4, 1)})`; g.fillRect(rand(0, w), rand(0, h), rand(1.5, 3.5), rand(1.5, 3.5)); }
      }
      if (sk.gold) {
        g.strokeStyle = 'rgba(240, 190, 70, 0.9)';
        for (const y of [h * 0.5 - 34, h * 0.5 + 34]) { g.lineWidth = 11; g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
      }
    }
    // Fingerlöcher (oben auf der Kugel)
    for (const [x, y, r] of [[512, 70, 20], [470, 108, 16], [554, 108, 16]]) {
      const gr = g.createRadialGradient(x, y, r * 0.2, x, y, r * 1.25);
      gr.addColorStop(0, '#050505'); gr.addColorStop(0.75, '#141414'); gr.addColorStop(1, 'rgba(20,20,20,0)');
      g.fillStyle = gr;
      g.beginPath(); g.ellipse(x, y, r * 1.25, r, 0, 0, Math.PI * 2); g.fill();
    }
  });
}

const dotCache = new Map();
function aimDot(color) {
  if (!dotCache.has(color)) {
    dotCache.set(color, canvasTexture(128, 128, (g, w, h) => {
      const gr = g.createRadialGradient(w / 2, h / 2, w * 0.3, w / 2, h / 2, w / 2);
      gr.addColorStop(0, 'rgba(255,255,255,0.65)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#ffffff';
      g.beginPath(); g.arc(w / 2, h / 2, w * 0.3, 0, Math.PI * 2); g.fill();
      g.fillStyle = color;
      g.beginPath(); g.arc(w / 2, h / 2, w * 0.22, 0, Math.PI * 2); g.fill();
    }));
  }
  return dotCache.get(color);
}

// ---------- Betrieb auf den Nachbarbahnen ----------

class NeighborLanes {
  constructor(scene, pinGeo, pinMat) {
    this.lanes = [];
    const ballGeo = new THREE.SphereGeometry(L.ballR, 32, 24);
    const cols = ['#e63946', '#3a86ff', '#2a9d8f', '#8338ec', '#ff9f1c', '#118ab2'];
    for (const [i, x] of LANE_X.entries()) {
      if (x === 0) continue;
      const pins = PIN_SPOTS.map((s) => {
        const m = new THREE.Mesh(pinGeo, pinMat);
        m.position.set(x + s.x, L.pinCom, s.z);
        scene.add(m);
        return { m, home: new THREE.Vector3(x + s.x, L.pinCom, s.z), fall: null };
      });
      const ball = new THREE.Mesh(ballGeo, new THREE.MeshPhysicalMaterial({ color: cols[i % cols.length], roughness: 0.15, clearcoat: 1, clearcoatRoughness: 0.05 }));
      ball.visible = false;
      scene.add(ball);
      this.lanes.push({ x, pins, ball, state: 'idle', t: rand(1, 9), path: null });
    }
  }

  update(dt) {
    for (const ln of this.lanes) {
      ln.t -= dt;
      if (ln.state === 'idle' && ln.t <= 0) {
        ln.state = 'roll';
        ln.ball.visible = true;
        const start = rand(-0.25, 0.25), hook = rand(-0.35, 0.35);
        ln.path = { start, hook, z: 0.4, v: rand(6.5, 8.5) };
        ln.ball.position.set(ln.x + start, L.ballR, 0.4);
      } else if (ln.state === 'roll') {
        const p = ln.path;
        p.z -= p.v * dt;
        const u = Math.min(1, -p.z / 18.3);
        const off = p.start * (1 - u) + p.hook * u * u;
        ln.ball.position.set(ln.x + off, L.ballR, p.z);
        ln.ball.rotation.x -= (p.v / L.ballR) * dt;
        if (p.z < -18.0 && !p.hit) {
          p.hit = true;
          // Pins fallen: Trefferbild abhängig von der Ankunft
          const strike = Math.abs(off) < 0.12 && Math.random() < 0.6;
          for (const pin of ln.pins) {
            const dx = pin.home.x - (ln.x + off);
            const falls = strike || Math.abs(dx) < 0.22 + Math.random() * 0.2;
            if (!falls) continue;
            const ang = Math.atan2(dx + rand(-0.1, 0.1), -1);
            pin.fall = { t: -rand(0, 0.25), axis: new THREE.Vector3(Math.cos(ang), 0, -Math.sin(ang)).normalize(), slide: new THREE.Vector3(Math.sin(ang), 0, -Math.cos(ang)).multiplyScalar(rand(0.05, 0.35)) };
          }
        }
        if (p.z < -19.6) { ln.ball.visible = false; ln.state = 'fall'; ln.t = 2.6; }
      } else if (ln.state === 'fall') {
        if (ln.t <= 0) { ln.state = 'sweep'; ln.t = 0.6; }
      } else if (ln.state === 'sweep') {
        const k = Math.max(0, ln.t / 0.6);
        for (const pin of ln.pins) {
          if (pin.fall) pin.m.scale.setScalar(k);
        }
        if (ln.t <= 0) {
          for (const pin of ln.pins) {
            pin.fall = null;
            pin.m.position.copy(pin.home);
            pin.m.quaternion.identity();
            pin.m.scale.setScalar(1);
          }
          ln.state = 'idle';
          ln.t = rand(4, 13);
        }
      }
      for (const pin of ln.pins) {
        if (!pin.fall || ln.state === 'sweep') continue;
        const f = pin.fall;
        f.t += dt;
        if (f.t < 0) continue;
        const k = Math.min(1, f.t / 0.45);
        const e = k * k * (3 - 2 * k);
        pin.m.quaternion.setFromAxisAngle(f.axis, e * 1.5);
        pin.m.position.copy(pin.home).addScaledVector(f.slide, e);
        pin.m.position.y = L.pinCom - e * 0.08;
      }
    }
  }
}

// ---------- Konfetti bei Strike ----------

class Confetti {
  constructor(scene) {
    const N = 260;
    this.n = N;
    const geo = new THREE.PlaneGeometry(0.05, 0.03);
    const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: true });
    this.mesh = new THREE.InstancedMesh(geo, mat, N);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.parts = [];
    const cols = ['#ffd166', '#ff7b6b', '#2bb3b1', '#7b8cff', '#ffffff', '#ff4fa3'];
    for (let i = 0; i < N; i++) {
      this.mesh.setColorAt(i, new THREE.Color(cols[i % cols.length]).multiplyScalar(1.6));
      this.parts.push({ p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler(), w: new THREE.Vector3() });
    }
    scene.add(this.mesh);
    this.t = 0;
    this.m = new THREE.Matrix4();
    this.q = new THREE.Quaternion();
    this.s = new THREE.Vector3(1, 1, 1);
  }

  burst(at) {
    this.t = 3.2;
    this.mesh.visible = true;
    for (const p of this.parts) {
      p.p.set(at.x + rand(-0.4, 0.4), at.y + rand(0, 0.3), at.z + rand(-0.4, 0.4));
      p.v.set(rand(-2.2, 2.2), rand(2.5, 5.5), rand(-0.5, 2.5));
      p.r.set(rand(0, 6), rand(0, 6), rand(0, 6));
      p.w.set(rand(-9, 9), rand(-9, 9), rand(-9, 9));
    }
  }

  update(dt) {
    if (this.t <= 0) return;
    this.t -= dt;
    if (this.t <= 0) { this.mesh.visible = false; return; }
    this.parts.forEach((p, i) => {
      p.v.y -= 6 * dt;
      p.v.multiplyScalar(1 - dt * 1.6);
      p.p.addScaledVector(p.v, dt);
      if (p.p.y < 0.01) { p.p.y = 0.01; p.v.set(0, 0, 0); }
      p.r.x += p.w.x * dt; p.r.y += p.w.y * dt; p.r.z += p.w.z * dt;
      this.q.setFromEuler(p.r);
      this.m.compose(p.p, this.q, this.s);
      this.mesh.setMatrixAt(i, this.m);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

// ---------- Szene ----------

const VM_HOLD_ROOT = new THREE.Vector3(0.3, -0.19, -0.43);
const VM_SWING_ROOT = new THREE.Vector3(0.22, -0.3, -0.1);
const VM_BALL_ON_PALM = new THREE.Vector3(0.0, 0.088, -0.02);
const VM_BALL_SWING = new THREE.Vector3(0, -0.075, -0.02);
const UP = new THREE.Vector3(0, 1, 0);
const HOLES_DIR = new THREE.Vector3(-0.15, 0.75, 0.65).normalize();

const LOOK = { exposure: 1.0, bloom: { strength: 0.32, radius: 0.45, threshold: 1.15 }, vibrance: 0.16, vignette: 0.24, contrast: 1.05 };

export class LaneScene {
  constructor(container) {
    this.gfx = getGfx(container);
    this.renderer = this.gfx.renderer;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#1e3a4c');
    this.scene.environment = this.gfx.roomEnvironment();
    this.scene.environmentIntensity = 0.42;
    this.camera = new THREE.PerspectiveCamera(58, 1, 0.03, 90);
    this.camPos = new THREE.Vector3(0, 1.5, 0.75);
    this.camLook = new THREE.Vector3(0, 0.1, -12);
    this.camera.position.copy(this.camPos);
    this.scene.add(this.camera);

    // Spiegelung der Bahn (wird jedes Bild vor dem Hauptbild gezeichnet)
    this.refl = { tex: { value: null }, mat: { value: new THREE.Matrix4() }, on: { value: 1 } };
    this.reflector = new Reflector(new THREE.PlaneGeometry(40, 40), { textureWidth: 512, textureHeight: 512, multisample: 0, clipBias: 0.002 });
    this.reflector.rotation.x = -Math.PI / 2;
    this.reflector.visible = false;
    this.scene.add(this.reflector);
    this.refl.tex.value = this.reflector.getRenderTarget().texture;
    this.reflInv = new THREE.Matrix4();

    this.hall = buildHall(this.scene, this.refl, { shadowSize: this.gfx.settings.shadow });
    this.buildDynamic();
    this.neighbors = new NeighborLanes(this.scene, this.pinGeo, this.pinMat);
    this.confetti = new Confetti(this.scene);
    this.monitor = this.hall.monitors.find((m) => m.lane === PLAYER_LANE);
    this.drawNeighborBoards();
    drawMonitor(this.monitor, { rows: [] });
    this.active = true;
  }

  get canvas() { return this.gfx.canvas; }

  resize() { /* Größe wird beim Zeichnen geprüft */ }

  setActive(on) { this.active = on; }

  onResize(w, h) {
    this.baseFov = w / h < 1 ? 74 : 58;
    this.camera.fov = this.baseFov * (this.fovK || 1);
    const pr = this.gfx.pr || 1;
    this.reflector.getRenderTarget().setSize(Math.round(w * pr * 0.5), Math.round(h * pr * 0.5));
  }

  drawNeighborBoards() {
    const names = ['Mia', 'Ben', 'Lea', 'Tom', 'Zoe', 'Ali', 'Kim', 'Max', 'Ida', 'Leo', 'Ela', 'Jan'];
    const cols = ['#ef476f', '#3a86ff', '#06d6a0', '#ffb703', '#8338ec', '#fb5607'];
    let k = 0;
    for (const mon of this.hall.monitors) {
      if (mon === this.monitor) continue;
      const rows = [0, 1].map(() => {
        const rolls = [];
        const frames = 3 + Math.floor(rand(0, 6));
        for (let f = 0; f < frames; f++) {
          if (Math.random() < 0.3) rolls.push(10);
          else { const a = Math.floor(rand(3, 10)); rolls.push(a, Math.floor(rand(0, 11 - a))); }
        }
        const fr = buildFrames(rolls, 10);
        return { name: names[k++ % names.length], color: cols[k % cols.length], frames: fr, total: totalScore(rolls, 10) };
      });
      drawMonitor(mon, { rows, frames: 10 });
    }
  }

  /** Anzeigetafel der Spielerbahn aktualisieren */
  setBoard(players, turn, nFrames = 10) {
    const rows = players.map((p, i) => ({
      name: p.name, color: p.color, active: i === turn,
      frames: buildFrames(p.rolls, nFrames), total: totalScore(p.rolls, nFrames),
    }));
    // Spieler am Zug zuerst, wenn es mehr als 4 sind
    let list = rows;
    if (rows.length > 4) list = [rows[turn], ...rows.filter((_, i) => i !== turn)].slice(0, 4);
    drawMonitor(this.monitor, { rows: list, frames: nFrames });
  }

  /** Jubel-Effekt: 'strike' | 'spare' */
  celebrate(kind) {
    if (kind === 'strike') this.confetti.burst(new THREE.Vector3(0, 0.4, -18.4));
  }

  buildDynamic() {
    this.pinGeo = pinGeometry();
    this.pinMat = pinMaterial();
    this.pinMeshes = PIN_SPOTS.map(() => {
      const m = new THREE.Mesh(this.pinGeo, this.pinMat);
      m.castShadow = true; m.receiveShadow = true;
      this.scene.add(m);
      return m;
    });
    this.ballGeo = new THREE.SphereGeometry(L.ballR, 72, 48);
    this.ballMat = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.04 });
    this.ball = new THREE.Mesh(this.ballGeo, this.ballMat);
    this.ball.castShadow = true;
    this.scene.add(this.ball);
    this.ballTextures = new Map();

    // Zielhilfe: leuchtende Punkte und Pfeil auf der Bahn
    this.aimGroup = new THREE.Group();
    this.aimMat = new THREE.MeshBasicMaterial({ map: aimDot('#ffffff'), color: '#ffffff', transparent: true, opacity: 1, depthWrite: false });
    const stripeMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.16, depthWrite: false });
    this.stripeMat = stripeMat;
    const stripe = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 8.6), stripeMat);
    stripe.rotation.x = -Math.PI / 2;
    stripe.position.set(0, 0.003, -4.6);
    this.aimGroup.add(stripe);
    const dotGeo = new THREE.PlaneGeometry(0.17, 0.17);
    for (let i = 0; i < 15; i++) {
      const d = new THREE.Mesh(dotGeo, this.aimMat);
      d.rotation.x = -Math.PI / 2;
      d.position.set(0, 0.004, -0.6 - i * 0.55);
      d.scale.setScalar(1 - i * 0.035);
      this.aimGroup.add(d);
    }
    const chevron = new THREE.Shape();
    chevron.moveTo(0, 0.2); chevron.lineTo(0.16, -0.06); chevron.lineTo(0.08, -0.06); chevron.lineTo(0, 0.07);
    chevron.lineTo(-0.08, -0.06); chevron.lineTo(-0.16, -0.06); chevron.closePath();
    this.chevMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.95, depthWrite: false });
    for (let i = 0; i < 3; i++) {
      const c = new THREE.Mesh(new THREE.ShapeGeometry(chevron), this.chevMat);
      c.rotation.x = -Math.PI / 2;
      c.position.set(0, 0.006, -8.6 - i * 0.32);
      this.aimGroup.add(c);
    }
    this.scene.add(this.aimGroup);

    this.vm = null; // Wurfarm in der Ich-Perspektive
    this.tmpV = new THREE.Vector3();
    this.tmpQ = new THREE.Quaternion();
    this.tmpQ2 = new THREE.Quaternion();
    this.armAngle = 0;
    this.armTarget = 0;
    this.follow = 0;
    this.lunge = 0;
    this.swingBlend = 0;
  }

  /** Spieler am Zug: Farbe, Kugel-Design, Aussehen (für Haut und Ärmel) */
  setPlayer(color, skin = 'classic', player = null) {
    const key = BALL_SKINS[skin] ? skin : `classic:${color}`;
    if (!this.ballTextures.has(key)) this.ballTextures.set(key, ballTexture(color, skin));
    const m = this.ballMat;
    m.map = this.ballTextures.get(key);
    m.metalness = BALL_SKINS[skin]?.metal ?? 0;
    m.roughness = BALL_SKINS[skin]?.gloss ?? 0.12;
    m.needsUpdate = true;
    const c = new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.45);
    this.aimMat.map = aimDot(color);
    this.aimMat.color.setScalar(1.25);
    this.aimMat.needsUpdate = true;
    this.chevMat.color.copy(c).multiplyScalar(1.8);
    this.stripeMat.color.copy(c);

    // Arm in der Ich-Perspektive mit der Kugel in der Hand
    if (this.vm) this.vm.root.removeFromParent();
    const look = lookFor({ ...(player || {}), color });
    const arm = makeFPArm(look, 1);
    const root = new THREE.Group();
    root.add(arm.shoulder);
    this.camera.add(root);
    const held = new THREE.Mesh(this.ballGeo, this.ballMat);
    held.frustumCulled = false;
    arm.grip.add(held);
    held.position.set(0.0, -0.075, -0.05);
    this.vm = { root, arm, held };
    this.armAngle = 0;
    this.armTarget = 0;
    this.follow = 0;
    this.lunge = 0;
    this.swingBlend = 0;
  }

  syncPhysics(phys) {
    phys.pins.forEach((p, i) => {
      const m = this.pinMeshes[i];
      m.visible = p.active;
      if (!p.active) return;
      m.position.copy(p.body.position);
      m.quaternion.copy(p.body.quaternion);
    });
    const held = phys.state === 'held';
    this.ball.visible = !held;
    if (!held) {
      this.ball.position.copy(phys.ball.position);
      this.ball.quaternion.copy(phys.ball.quaternion);
    }
    if (this.vm) this.vm.held.visible = held;
  }

  /** Arm-Haltung in der Ich-Perspektive. deg > 0: Ausholen nach hinten, deg < 0: nach vorne/oben */
  poseArm(dt, mode, swinging) {
    if (!this.vm) return;
    const { root, arm, held } = this.vm;
    const swingOn = swinging || mode !== 'aim' || Math.abs(this.armAngle) > 8;
    this.swingBlend += ((swingOn ? 1 : 0) - this.swingBlend) * (1 - Math.exp(-dt * 9));
    const b = this.swingBlend;
    const t = performance.now() / 1000;
    // Halten: Kugel auf der Handfläche vor dem Körper (rechts unten im Bild)
    const hold = { ux: Math.sin(t * 1.6) * 0.012, uz: 0.0, el: 2.2 };
    // Pendel: gestreckter Arm, Winkel aus dem Schwung (deg > 0 = nach hinten)
    const deg = mode === 'aim' ? this.armAngle : -105 * this.follow;
    const swing = { ux: -(deg * Math.PI) / 180, uz: 0.12, el: 0.12 };
    arm.upper.rotation.set(hold.ux + (swing.ux - hold.ux) * b, 0, hold.uz + (swing.uz - hold.uz) * b);
    arm.elbow.rotation.set(hold.el + (swing.el - hold.el) * b, 0, 0);
    arm.hand.rotation.set(0, 0, 0);
    root.position.lerpVectors(VM_HOLD_ROOT, VM_SWING_ROOT, b);
    // Beim Halten liegt der Oberarm im Bild: nur Unterarm und Hand zeigen
    for (const c of arm.upper.children) if (c.isMesh) c.visible = b > 0.5;
    if (held.visible) {
      // Kugelposition: beim Halten auf der Hand (im Kamerabild gerechnet), beim Schwung in den Fingern
      this.camera.updateMatrixWorld(true);
      const hc = this.camera.worldToLocal(arm.hand.getWorldPosition(this.tmpV));
      hc.add(VM_BALL_ON_PALM);
      const onPalm = arm.grip.worldToLocal(this.camera.localToWorld(hc));
      held.position.lerpVectors(onPalm, VM_BALL_SWING, b);
      // Fingerlöcher zeigen beim Halten nach oben zum Spieler
      if (b < 0.5) {
        arm.grip.getWorldQuaternion(this.tmpQ).invert();
        this.tmpQ2.setFromUnitVectors(UP, HOLES_DIR).premultiply(this.camera.quaternion);
        held.quaternion.copy(this.tmpQ).multiply(this.tmpQ2);
      } else held.quaternion.identity();
    }
    // nach dem Wurf: Arm kurz zeigen (Ausschwung), dann ausblenden
    root.visible = mode === 'aim' || (this.afterT || 0) < 1.1;
  }

  /** mode: 'aim' | 'roll' | 'pins'; aim = { x, angle } */
  update(dt, { mode, aim, phys, swinging }) {
    const k = 1 - Math.exp(-dt * 4);
    const aRad = (aim.angle * Math.PI) / 180;
    this.armAngle += (this.armTarget - this.armAngle) * (1 - Math.exp(-dt * 18));
    if (mode !== 'aim') { this.follow = Math.min(1, this.follow + dt * 3); this.afterT = (this.afterT || 0) + dt; } else this.afterT = 0;
    const lungeTarget = mode === 'aim' ? (swinging ? 0.4 : 0) : 1;
    this.lunge += (lungeTarget - this.lunge) * (1 - Math.exp(-dt * 6));

    // Ich-Perspektive: Kamera in den Augen. Nach dem Wurf bleibt sie stehen, schaut der Kugel nach und zoomt auf die Pins.
    const eyeX = aim.x - 0.2;
    const eyeY = 1.5 - 0.22 * this.lunge;
    const eyeZ = 0.75 - this.lunge * 0.4;
    let fovK = 1;
    if (mode === 'aim') {
      this.aimGroup.visible = true;
      this.aimGroup.position.set(aim.x, 0, 0.1);
      this.aimGroup.rotation.y = -aRad;
      this.camPos.set(eyeX, eyeY, eyeZ);
      this.camLook.set(aim.x + Math.sin(aRad) * 6, 0.05, -6 * Math.cos(aRad));
    } else {
      this.aimGroup.visible = false;
      const b = phys.ball.position;
      this.camPos.set(eyeX, eyeY, eyeZ);
      if (mode === 'roll' && b.z > -14.2) {
        this.camLook.set(b.x * 0.6, 0.05, Math.min(-4, b.z - 4));
        fovK = 1 - Math.min(0.4, Math.max(0, -b.z / 14) * 0.4);
      } else {
        this.camLook.set(0, 0.25, -18.7);
        fovK = 0.42;
      }
    }
    const kk = mode === 'pins' ? k * 0.8 : k * 1.6;
    this.camera.position.lerp(this.camPos, Math.min(1, k * 3));
    this.lookCur ??= this.camLook.clone();
    this.lookCur.lerp(this.camLook, Math.min(1, kk));
    this.camera.lookAt(this.lookCur);
    this.fovK = (this.fovK ?? 1) + (fovK - (this.fovK ?? 1)) * Math.min(1, k * 1.2);
    const fov = (this.baseFov || 58) * this.fovK;
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }

    this.poseArm(dt, mode, swinging);
    this.syncPhysics(phys);
    this.neighbors.update(dt);
    this.confetti.update(dt);
    this.render();
  }

  render() {
    const gfx = this.gfx;
    gfx.ensureSize(this.camera, (w, h) => this.onResize(w, h));
    const useRefl = gfx.tier !== 'low';
    this.refl.on.value = useRefl ? 1 : 0;
    if (useRefl) {
      // Spiegelbild zeichnen: Böden selbst ausblenden, Matrix für Weltkoordinaten berechnen
      this.scene.updateMatrixWorld();
      this.camera.updateMatrixWorld();
      this.hall.floors.visible = false;
      this.aimGroup.visible && (this.aimGroup.userData.v = true);
      const aimVis = this.aimGroup.visible;
      this.aimGroup.visible = false;
      this.reflector.onBeforeRender(this.renderer, this.scene, this.camera);
      this.reflector.visible = false;
      this.aimGroup.visible = aimVis;
      this.hall.floors.visible = true;
      const tm = this.reflector.material.uniforms.textureMatrix.value;
      this.reflInv.copy(this.reflector.matrixWorld).invert();
      this.refl.mat.value.copy(tm).multiply(this.reflInv);
    }
    gfx.render(this.scene, this.camera, LOOK, (w, h) => this.onResize(w, h));
  }
}
