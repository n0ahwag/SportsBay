// 3D-Darstellung der Bowlingbahn (Three.js). Die Physik kommt aus physics.js.
import * as THREE from 'three';
import { L, PIN_SPOTS } from './physics.js';

const rand = (a, b) => a + Math.random() * (b - a);

// ---------- Texturen ----------

function canvasTex(w, h, draw, opts = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = opts.anisotropy ?? 8;
  return t;
}

function woodBoards(g, w, h, boards, light) {
  const bw = w / boards;
  for (let i = 0; i < boards; i++) {
    const l = light + rand(-5, 5);
    g.fillStyle = `hsl(${rand(28, 36)}, ${rand(48, 60)}%, ${l}%)`;
    g.fillRect(i * bw, 0, bw + 1, h);
    // Maserung
    for (let k = 0; k < 6; k++) {
      g.strokeStyle = `hsla(25, 50%, ${l - 14}%, ${rand(0.08, 0.2)})`;
      g.lineWidth = rand(0.5, 1.5);
      g.beginPath();
      const x = i * bw + rand(1, bw - 1);
      g.moveTo(x, 0);
      for (let y = 0; y <= h; y += h / 16) g.lineTo(x + Math.sin(y * 0.01 + k) * 1.5, y);
      g.stroke();
    }
    g.fillStyle = 'rgba(60,30,10,0.25)';
    g.fillRect(i * bw, 0, 1, h);
  }
}

function laneTexture() {
  const len = -L.deckEnd; // Foul-Linie (unten) bis Deck-Ende (oben)
  return canvasTex(512, 4096, (g, w, h) => {
    woodBoards(g, w, h, 39, 66);
    const zToY = (dist) => h * (1 - dist / len);
    const bw = w / 39;
    // Pfeile bei 12–16 Fuß
    g.fillStyle = 'rgba(70,25,10,0.85)';
    for (const b of [5, 10, 15, 20, 25, 30, 35]) {
      const off = Math.abs(b - 20) / 15; // außen etwas näher
      const y = zToY(4.9 - off * 1.0);
      const x = (b - 0.5) * bw;
      g.beginPath();
      g.moveTo(x, y - 46); g.lineTo(x - bw * 0.55, y + 20); g.lineTo(x + bw * 0.55, y + 20);
      g.closePath(); g.fill();
    }
    // Punkte bei 7 Fuß
    for (const b of [3, 5, 8, 11, 14, 26, 29, 32, 35, 37]) {
      g.beginPath(); g.arc((b - 0.5) * bw, zToY(2.13), 4, 0, Math.PI * 2); g.fill();
    }
    // Pin-Deck heller, Pin-Markierungen
    const deckY = zToY(-L.headPin - 0.45);
    g.fillStyle = 'rgba(255,240,215,0.22)';
    g.fillRect(0, 0, w, deckY);
    g.fillStyle = 'rgba(60,30,10,0.5)';
    for (const s of PIN_SPOTS) {
      const x = (s.x / (2 * L.half) + 0.5) * w;
      g.beginPath(); g.ellipse(x, zToY(-s.z), 7, 2.6, 0, 0, Math.PI * 2); g.fill();
    }
  });
}

function approachTexture() {
  return canvasTex(512, 1024, (g, w, h) => {
    woodBoards(g, w, h, 39, 74);
    g.fillStyle = '#d6372e';
    g.fillRect(0, 0, w, 10); // Foul-Linie
    g.fillStyle = 'rgba(60,30,10,0.55)';
    const bw = w / 39;
    for (const dist of [3.66, 4.57]) {
      for (const b of [3, 5, 8, 11, 14, 20, 26, 29, 32, 35, 37]) {
        g.beginPath(); g.arc((b - 0.5) * bw, (dist / 4.6) * h, 5, 0, Math.PI * 2); g.fill();
      }
    }
  });
}

// Kugel-Designs (Freischaltungen, siehe progress.js)
const BALL_SKINS = {
  ocean: { base: '#0b3d91', swirl: [205, 230], light: [30, 70], gloss: 0.15 },
  flame: { base: '#c2260f', swirl: [10, 45], light: [45, 70], gloss: 0.2 },
  galaxy: { base: '#120a2a', swirl: [255, 300], light: [20, 55], stars: true, gloss: 0.1 },
  ice: { base: '#7fd6e0', swirl: [180, 200], light: [70, 95], gloss: 0.12 },
  gold: { base: '#b8860b', swirl: [38, 50], light: [40, 75], metal: 0.85, gloss: 0.15 },
  neon: { base: '#07070c', neon: ['#00f0ff', '#ff2bd6', '#b6ff00'], gloss: 0.1 },
  rainbow: { base: '#ffffff', rainbow: true, gloss: 0.15 },
  champion: { base: '#0c0c0f', swirl: [42, 50], light: [35, 60], gold: true, metal: 0.5, gloss: 0.1 },
};

function ballTexture(color, skin = 'classic') {
  const sk = BALL_SKINS[skin];
  return canvasTex(512, 256, (g, w, h) => {
    if (!sk) {
      const base = new THREE.Color(color);
      const hsl = {}; base.getHSL(hsl);
      g.fillStyle = `hsl(${hsl.h * 360}, ${hsl.s * 100}%, ${hsl.l * 70}%)`;
      g.fillRect(0, 0, w, h);
      // Marmorierung
      for (let i = 0; i < 26; i++) {
        g.strokeStyle = `hsla(${hsl.h * 360 + rand(-25, 25)}, ${hsl.s * 100}%, ${rand(30, 75)}%, ${rand(0.25, 0.6)})`;
        g.lineWidth = rand(3, 14);
        wave(g, w, h);
      }
    } else if (sk.rainbow) {
      for (let x = 0; x < w; x += 4) { g.fillStyle = `hsl(${(x / w) * 360}, 85%, 55%)`; g.fillRect(x, 0, 4, h); }
      for (let i = 0; i < 12; i++) { g.strokeStyle = `rgba(255,255,255,${rand(0.15, 0.35)})`; g.lineWidth = rand(2, 8); wave(g, w, h); }
    } else if (sk.neon) {
      g.fillStyle = sk.base; g.fillRect(0, 0, w, h);
      g.shadowBlur = 12;
      for (let i = 0; i < 9; i++) {
        const c = sk.neon[i % sk.neon.length];
        g.strokeStyle = c; g.shadowColor = c; g.lineWidth = rand(2, 5);
        wave(g, w, h);
      }
      g.shadowBlur = 0;
    } else {
      g.fillStyle = sk.base; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 30; i++) {
        g.strokeStyle = `hsla(${rand(sk.swirl[0], sk.swirl[1])}, 80%, ${rand(sk.light[0], sk.light[1])}%, ${rand(0.2, 0.55)})`;
        g.lineWidth = rand(3, 16);
        wave(g, w, h);
      }
      if (sk.stars) {
        for (let i = 0; i < 220; i++) { g.fillStyle = `rgba(255,255,255,${rand(0.4, 1)})`; g.fillRect(rand(0, w), rand(0, h), rand(1, 2.5), rand(1, 2.5)); }
      }
      if (sk.gold) {
        g.strokeStyle = 'rgba(240, 190, 70, 0.9)';
        for (const y of [h * 0.5 - 18, h * 0.5 + 18]) { g.lineWidth = 6; g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
      }
    }
    // Fingerlöcher
    g.fillStyle = '#111';
    for (const [x, y, r] of [[256, 40, 10], [236, 58, 8], [276, 58, 8]]) {
      g.beginPath(); g.ellipse(x, y, r, r * 0.8, 0, 0, Math.PI * 2); g.fill();
    }
  });
}

function wave(g, w, h) {
  g.beginPath();
  const y = rand(0, h);
  g.moveTo(0, y);
  const f = rand(0.01, 0.04), a = rand(10, 50), ph = rand(0, 6);
  for (let x = 0; x <= w; x += 8) g.lineTo(x, y + Math.sin(x * f + ph) * a);
  g.stroke();
}

function signTexture() {
  return canvasTex(2048, 512, (g, w, h) => {
    const grd = g.createLinearGradient(0, 0, 0, h);
    grd.addColorStop(0, '#ffb347');
    grd.addColorStop(0.45, '#ff5e7e');
    grd.addColorStop(1, '#5b2a86');
    g.fillStyle = grd;
    g.fillRect(0, 0, w, h);
    // Sonne
    g.fillStyle = 'rgba(255,236,150,0.9)';
    g.beginPath(); g.arc(w * 0.5, h * 0.78, 170, Math.PI, 0); g.fill();
    g.fillStyle = 'rgba(91,42,134,0.55)';
    for (let i = 0; i < 6; i++) g.fillRect(0, h * 0.62 + i * 26, w, 6 + i * 2);
    // Palmen
    const palm = (x, s) => {
      g.strokeStyle = '#2a103f'; g.fillStyle = '#2a103f'; g.lineWidth = 14 * s;
      g.beginPath(); g.moveTo(x, h); g.quadraticCurveTo(x + 30 * s, h - 160 * s, x + 10 * s, h - 300 * s); g.stroke();
      for (let k = 0; k < 6; k++) {
        const ang = -Math.PI / 2 + (k - 2.5) * 0.55;
        g.beginPath();
        g.moveTo(x + 10 * s, h - 300 * s);
        g.quadraticCurveTo(x + 10 * s + Math.cos(ang) * 90 * s, h - 300 * s + Math.sin(ang) * 60 * s - 30 * s,
          x + 10 * s + Math.cos(ang) * 170 * s, h - 300 * s + Math.sin(ang) * 40 * s + 50 * s);
        g.lineWidth = 12 * s; g.stroke();
      }
    };
    palm(150, 1.2); palm(330, 0.8); palm(w - 200, 1.15); palm(w - 380, 0.75);
    g.font = 'bold 190px "Trebuchet MS", "Avenir Next", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineWidth = 18; g.strokeStyle = '#2a103f';
    g.strokeText('SportsBay', w / 2, h * 0.36);
    g.fillStyle = '#fff6e0';
    g.fillText('SportsBay', w / 2, h * 0.36);
  });
}

// ---------- Modelle ----------

const PIN_PROFILE = [
  [0, 0], [0.026, 0], [0.034, 0.01], [0.046, 0.04], [0.056, 0.08], [0.0605, 0.114], [0.058, 0.15],
  [0.05, 0.19], [0.038, 0.225], [0.027, 0.255], [0.0225, 0.27], [0.024, 0.29], [0.03, 0.315],
  [0.032, 0.335], [0.029, 0.355], [0.02, 0.372], [0.01, 0.379], [0, 0.381],
];

function pinGeometry() {
  const pts = PIN_PROFILE.map(([r, y]) => new THREE.Vector2(r, y - L.pinCom));
  const geo = new THREE.LatheGeometry(pts, 24);
  geo.computeVertexNormals();
  return geo;
}

function pinMaterial() {
  // Rote Streifen am Hals: Textur entlang des Profils
  const n = PIN_PROFILE.length;
  const tex = canvasTex(4, 256, (g, w, h) => {
    for (let py = 0; py < h; py++) {
      const v = 1 - py / (h - 1);
      const f = v * (n - 1), i = Math.min(n - 2, Math.floor(f));
      const y = PIN_PROFILE[i][1] + (PIN_PROFILE[i + 1][1] - PIN_PROFILE[i][1]) * (f - i);
      const red = (y > 0.243 && y < 0.257) || (y > 0.264 && y < 0.278);
      g.fillStyle = red ? '#d3202a' : '#fbf8f2';
      g.fillRect(0, py, w, 1);
    }
  });
  return new THREE.MeshPhysicalMaterial({ map: tex, roughness: 0.28, clearcoat: 0.8, clearcoatRoughness: 0.2 });
}

function makeAvatar(color) {
  const g = new THREE.Group();
  const skin = new THREE.MeshStandardMaterial({ color: '#f2c29b', roughness: 0.7 });
  const shirt = new THREE.MeshStandardMaterial({ color, roughness: 0.55 });
  const pants = new THREE.MeshStandardMaterial({ color: '#2b2d42', roughness: 0.8 });
  const shoe = new THREE.MeshStandardMaterial({ color: '#f5f5f5', roughness: 0.6 });
  const add = (geo, mat, x, y, z, parent = g) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m;
  };
  for (const s of [-1, 1]) {
    add(new THREE.CapsuleGeometry(0.075, 0.6, 6, 12), pants, s * 0.1, 0.42, 0);
    add(new THREE.BoxGeometry(0.11, 0.07, 0.24), shoe, s * 0.1, 0.035, -0.04);
  }
  add(new THREE.CapsuleGeometry(0.19, 0.38, 8, 16), shirt, 0, 1.08, 0);
  const head = add(new THREE.SphereGeometry(0.135, 24, 16), skin, 0, 1.55, 0);
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.14, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.55),
    new THREE.MeshStandardMaterial({ color: '#3b2a20', roughness: 0.9 }));
  hair.position.y = 0.015; hair.rotation.x = 0.25; head.add(hair);
  // linker Arm (ruhig)
  const la = new THREE.Group(); la.position.set(-0.25, 1.3, 0); la.rotation.z = -0.25; g.add(la);
  add(new THREE.CapsuleGeometry(0.055, 0.5, 6, 12), shirt, 0, -0.3, 0, la);
  add(new THREE.SphereGeometry(0.06, 12, 8), skin, 0, -0.6, 0, la);
  // rechter Arm (Wurfarm) mit Drehpunkt an der Schulter
  const ra = new THREE.Group(); ra.position.set(0.25, 1.3, 0); g.add(ra);
  add(new THREE.CapsuleGeometry(0.055, 0.5, 6, 12), shirt, 0, -0.3, 0, ra);
  add(new THREE.SphereGeometry(0.06, 12, 8), skin, 0, -0.6, 0, ra);
  const hand = new THREE.Group(); hand.position.set(0, -0.6 - L.ballR, 0); ra.add(hand);
  g.userData = { arm: ra, leftArm: la, hand, shirt };
  return g;
}

// ---------- Szene ----------

export class LaneScene {
  constructor(container) {
    this.container = container;
    const r = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    container.appendChild(r.domElement);
    this.renderer = r;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#140d24');
    this.scene.fog = new THREE.Fog('#140d24', 22, 40);
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.05, 80);
    this.camPos = new THREE.Vector3(0, 1.5, 3.6);
    this.camLook = new THREE.Vector3(0, 0.1, -12);
    this.camera.position.copy(this.camPos);

    this.buildLights();
    this.buildRoom();
    this.buildLane(0, true);
    for (const x of [-2.1, 2.1, -4.2, 4.2]) this.buildLane(x, false);
    this.buildDynamic();

    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    // Hochformat (iPad hochkant): etwas mehr Sichtfeld
    this.baseFov = w / h < 1 ? 74 : 58;
    this.camera.fov = this.baseFov;
    this.camera.updateProjectionMatrix();
  }

  buildLights() {
    const s = this.scene;
    s.add(new THREE.HemisphereLight('#ffd9b0', '#3a2050', 1.1));
    const key = new THREE.DirectionalLight('#fff1dd', 1.1);
    key.position.set(-2, 6, 4);
    s.add(key);
    // Spot auf die Pins mit Schatten
    const spot = new THREE.SpotLight('#fff4e6', 40, 9, 0.55, 0.5, 1.2);
    spot.position.set(0, 3.2, -16.2);
    spot.target.position.set(0, 0, -18.7);
    spot.castShadow = true;
    spot.shadow.mapSize.set(1024, 1024);
    spot.shadow.bias = -0.0004;
    spot.shadow.camera.near = 0.5; spot.shadow.camera.far = 8;
    s.add(spot, spot.target);
    // Lichter über der Bahn
    for (let z = -2; z > -16; z -= 4.5) {
      const p = new THREE.PointLight('#ffe2c0', 6, 7, 1.6);
      p.position.set(0, 2.6, z);
      s.add(p);
    }
  }

  buildRoom() {
    const s = this.scene;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 40),
      new THREE.MeshStandardMaterial({ color: '#1d1330', roughness: 0.95 }));
    floor.rotation.x = -Math.PI / 2; floor.position.set(0, -0.12, -10);
    s.add(floor);
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(30, 40),
      new THREE.MeshStandardMaterial({ color: '#0f0a1c', roughness: 1 }));
    ceil.rotation.x = Math.PI / 2; ceil.position.set(0, 3.2, -10);
    s.add(ceil);
    // Neon-Streifen an der Decke in Sonnenuntergangsfarben
    const neon = ['#ff8a3d', '#ff4f8b', '#b45cff', '#38d9ff'];
    neon.forEach((c, i) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(12, 0.04, 0.06), new THREE.MeshBasicMaterial({ color: c }));
      m.position.set(0, 3.05, -3 - i * 4.2);
      s.add(m);
    });
    // Schild über den Pins
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(10.4, 2.6),
      new THREE.MeshBasicMaterial({ map: signTexture(), toneMapped: false }));
    sign.position.set(0, 2.05, L.deckEnd - 0.05);
    s.add(sign);
    const mask = new THREE.Mesh(new THREE.BoxGeometry(10.8, 0.2, 1.2),
      new THREE.MeshStandardMaterial({ color: '#241638', roughness: 0.8 }));
    mask.position.set(0, 0.7, L.deckEnd - 0.6);
    s.add(mask);
    // dunkle Grube hinter den Pins
    const pit = new THREE.Mesh(new THREE.BoxGeometry(10.8, 1.6, 0.1),
      new THREE.MeshStandardMaterial({ color: '#07040d', roughness: 1 }));
    pit.position.set(0, -0.1, L.deckEnd - 1.3);
    s.add(pit);
  }

  buildLane(x0, main) {
    const s = this.scene;
    const group = new THREE.Group();
    group.position.x = x0;
    const laneLen = -L.deckEnd;
    const lane = new THREE.Mesh(new THREE.PlaneGeometry(L.half * 2, laneLen),
      new THREE.MeshStandardMaterial({ map: this.laneTex ??= laneTexture(), roughness: 0.22, metalness: 0.05 }));
    lane.rotation.x = -Math.PI / 2;
    lane.position.set(0, 0, -laneLen / 2);
    lane.receiveShadow = true;
    group.add(lane);
    const appr = new THREE.Mesh(new THREE.PlaneGeometry(L.half * 2 + 0.5, 4.6),
      new THREE.MeshStandardMaterial({ map: this.apprTex ??= approachTexture(), roughness: 0.35 }));
    appr.rotation.x = -Math.PI / 2;
    appr.position.set(0, 0, 2.3);
    appr.receiveShadow = true;
    group.add(appr);
    const gutterMat = this.gutterMat ??= new THREE.MeshStandardMaterial({ color: '#3a3f4b', roughness: 0.35, metalness: 0.6, side: THREE.DoubleSide });
    const capMat = this.capMat ??= new THREE.MeshStandardMaterial({ color: '#2d1f45', roughness: 0.6 });
    for (const sgn of [-1, 1]) {
      const gut = new THREE.Mesh(new THREE.CylinderGeometry(L.gutterHalf, L.gutterHalf, laneLen, 16, 1, true, -Math.PI / 2, Math.PI), gutterMat);
      gut.rotation.x = Math.PI / 2;
      gut.position.set(sgn * L.gutterX, 0.045, -laneLen / 2);
      gut.receiveShadow = true;
      group.add(gut);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, laneLen + 4.6), capMat);
      cap.position.set(sgn * (L.gutterX + L.gutterHalf + 0.06), 0.0, -laneLen / 2 + 2.3);
      group.add(cap);
      const kick = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.62, 2.6),
        new THREE.MeshStandardMaterial({ color: sgn < 0 ? '#ff6b4a' : '#7b4dff', roughness: 0.5 }));
      kick.position.set(sgn * 0.82, 0.21, -18.55);
      kick.receiveShadow = true;
      group.add(kick);
    }
    // Lane-Nummer-Lichter
    s.add(group);
    if (!main) {
      // Deko-Pins auf den Nachbarbahnen
      const geo = this.pinGeo ??= pinGeometry();
      const mat = this.pinMat ??= pinMaterial();
      for (const spot of PIN_SPOTS) {
        const m = new THREE.Mesh(geo, mat);
        m.position.set(spot.x, L.pinCom, spot.z);
        group.add(m);
      }
    }
  }

  buildDynamic() {
    const geo = this.pinGeo ??= pinGeometry();
    const mat = this.pinMat ??= pinMaterial();
    this.pinMeshes = PIN_SPOTS.map(() => {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = true; m.receiveShadow = true;
      this.scene.add(m);
      return m;
    });
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(L.ballR, 40, 28),
      new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.08 }));
    this.ball.castShadow = true;
    this.scene.add(this.ball);
    this.ballTextures = new Map();

    // Zielhilfe: Punkte auf der Bahn
    this.aimGroup = new THREE.Group();
    const dotGeo = new THREE.CircleGeometry(0.055, 20);
    this.aimMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.95, depthWrite: false, toneMapped: false });
    const stripeMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.18, depthWrite: false });
    const stripe = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 8), stripeMat);
    stripe.rotation.x = -Math.PI / 2;
    stripe.position.set(0, 0.003, -4.3);
    this.aimGroup.add(stripe);
    for (let i = 0; i < 14; i++) {
      const d = new THREE.Mesh(dotGeo, this.aimMat);
      d.rotation.x = -Math.PI / 2;
      d.position.set(0, 0.004, -0.6 - i * 0.55);
      d.scale.setScalar(1 - i * 0.04);
      this.aimGroup.add(d);
    }
    const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.34, 3), this.aimMat);
    arrow.rotation.x = -Math.PI / 2;
    arrow.position.set(0, 0.01, -8.4);
    this.aimGroup.add(arrow);
    this.scene.add(this.aimGroup);

    this.avatar = null;
  }

  setPlayer(color, skin = 'classic') {
    if (this.avatar) this.scene.remove(this.avatar);
    this.avatar = makeAvatar(color);
    // Ich-Perspektive: vom eigenen Körper sieht man nur den Wurfarm
    const arm = this.avatar.userData.arm;
    this.avatar.traverse((m) => {
      if (!m.isMesh) return;
      let o = m, inArm = false;
      while (o) { if (o === arm) { inArm = true; break; } o = o.parent; }
      if (!inArm) m.visible = false;
    });
    this.scene.add(this.avatar);
    const key = BALL_SKINS[skin] ? skin : `classic:${color}`;
    if (!this.ballTextures.has(key)) this.ballTextures.set(key, ballTexture(color, skin));
    const m = this.ball.material;
    m.map = this.ballTextures.get(key);
    m.metalness = BALL_SKINS[skin]?.metal ?? 0;
    m.roughness = BALL_SKINS[skin]?.gloss ?? 0.2;
    m.needsUpdate = true;
    this.aimMat.color.set(color).lerp(new THREE.Color('#ffffff'), 0.35);
    this.armAngle = 0;
    this.armTarget = 0;
    this.follow = 0;
    this.lunge = 0;
  }

  syncPhysics(phys) {
    phys.pins.forEach((p, i) => {
      const m = this.pinMeshes[i];
      m.visible = p.active;
      if (!p.active) return;
      m.position.copy(p.body.position);
      m.quaternion.copy(p.body.quaternion);
    });
    if (phys.state !== 'held') {
      this.ball.position.copy(phys.ball.position);
      this.ball.quaternion.copy(phys.ball.quaternion);
    }
  }

  /** mode: 'aim' | 'roll' | 'pins'; aim = { x, angle } */
  update(dt, { mode, aim, phys, swinging }) {
    const k = 1 - Math.exp(-dt * 4);
    const av = this.avatar;
    const aRad = (aim.angle * Math.PI) / 180;

    // Spielfigur und Wurfarm
    if (av) {
      const ud = av.userData;
      this.armAngle += (this.armTarget - this.armAngle) * (1 - Math.exp(-dt * 18));
      if (mode !== 'aim') this.follow = Math.min(1, this.follow + dt * 3);
      const armDeg = mode === 'aim' ? this.armAngle : -110 * this.follow;
      ud.arm.rotation.x = -(armDeg * Math.PI) / 180;
      ud.leftArm.rotation.x = Math.sin(performance.now() / 700) * 0.05 + (swinging ? -0.3 : 0);
      const lungeTarget = mode === 'aim' ? (swinging ? 0.4 : 0) : 1;
      this.lunge += (lungeTarget - this.lunge) * (1 - Math.exp(-dt * 6));
      av.position.set(aim.x - 0.25, -0.2 * this.lunge, 0.75 - this.lunge * 0.35);
      av.rotation.set(-0.25 * this.lunge, -aRad, 0);
    }

    // Ich-Perspektive: Kamera in den Augen der Spielfigur. Nach dem Wurf bleibt sie stehen,
    // schaut der Kugel hinterher und zoomt auf die Pins.
    const eyeX = (av ? av.position.x : aim.x - 0.25) + 0.05;
    const eyeY = 1.5 - 0.2 * (this.lunge || 0);
    const eyeZ = (av ? av.position.z : 0.75) + 0.02;
    let fovK = 1;
    if (mode === 'aim') {
      // Kugel in der Hand
      if (av) {
        av.updateMatrixWorld(true);
        av.userData.hand.getWorldPosition(this.ball.position);
        this.ball.position.y = Math.max(this.ball.position.y, L.ballR);
      }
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
    const fov = (this.baseFov || 58) * fovK;
    if (Math.abs(this.camera.fov - fov) > 0.05) {
      this.camera.fov += (fov - this.camera.fov) * Math.min(1, k * 1.2);
      this.camera.updateProjectionMatrix();
    }

    this.syncPhysics(phys);
    this.renderer.render(this.scene, this.camera);
  }
}
