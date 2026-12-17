// Tennisplatz am Meer (Three.js): Hartplatz mit gestochen scharfen Linien (im Shader gezeichnet), Netz mit Band,
// Banden mit Werbebannern, Tribünen mit Zuschauern, Schiedsrichterstuhl, Anzeigetafeln.
// Ich-Perspektive: Schlägerhand im Bild, die Figur läuft von selbst zum Ball. Gegner in dritter Person.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { C, HL, HW, HWD, netHeight } from './sim.js';
import { getGfx, canvasTexture, normalFromHeight, seeded } from '../gfx/core.js';
import { Character, lookFor, makeFPHand, orientHand } from '../gfx/avatar.js';
import { buildBeach, makeUmbrella } from '../gfx/outdoor.js';
import { solveArm, aimPaddle, mixPose, newPose, copyPose } from '../pingpong/scene.js';

const LOOK = { exposure: 1.0, bloom: { strength: 0.16, radius: 0.4, threshold: 1.3 }, vibrance: 0.17, vignette: 0.18, contrast: 1.04 };
const BALL_VIS = 0.05; // sichtbarer Radius: etwas größer als echt, damit man ihn gut sieht
const BALL_MIN_ANG = 0.0062; // aus der Ferne nie kleiner als dieser Sehwinkel (Radius/Entfernung)
const EYE = 1.72;
const CAM_BACK = 1.25; // Kamera etwas hinter dem Körper: Treffpunkt bleibt im Bild
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const UPV = new THREE.Vector3(0, 1, 0);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const easeIO = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const PAVE = { x: C.bandX + 6.2, z: C.bandZ + 3.4 };

// ---------- Texturen ----------

function grainTexture() {
  return canvasTexture(512, 512, (g, w, h) => {
    const rnd = seeded(7);
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 26000; i++) {
      g.fillStyle = rnd() < 0.55 ? `rgba(0,0,0,${0.025 + rnd() * 0.05})` : `rgba(255,255,255,${0.05 + rnd() * 0.08})`;
      const s = 1 + rnd() * 2.2;
      g.fillRect(rnd() * w, rnd() * h, s, s);
    }
  }, { repeat: [1, 1] });
}

function grainNormal() {
  return normalFromHeight(256, 256, (g, w, h) => {
    const rnd = seeded(19);
    g.fillStyle = '#808080';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) {
      const v = Math.floor(90 + rnd() * 90);
      g.fillStyle = `rgb(${v},${v},${v})`;
      g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2, 1 + rnd() * 2);
    }
  }, 1.4, { repeat: [1, 1] });
}

/** Hartplatz: Farben und Linien werden pro Pixel aus der Weltposition berechnet – scharf in jeder Entfernung. */
function courtMaterial() {
  const m = new THREE.MeshStandardMaterial({ map: grainTexture(), normalMap: grainNormal(), normalScale: new THREE.Vector2(0.3, 0.3), roughness: 0.84 });
  const f = (v) => v.toFixed(4);
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uCourt = { value: new THREE.Color('#2e69b3') };
    sh.uniforms.uOut = { value: new THREE.Color('#3a9168') };
    sh.uniforms.uPave = { value: new THREE.Color('#e9dcc2') };
    sh.uniforms.uLine = { value: new THREE.Color('#f8fafc') };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vCourt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vCourt = (modelMatrix * vec4(position, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec3 uCourt, uOut, uPave, uLine;
        varying vec2 vCourt;
        float band(float v, float a, float b, float w) { return smoothstep(a - w, a + w, v) - smoothstep(b - w, b + w, v); }
        float upTo(float v, float b, float w) { return 1.0 - smoothstep(b - w, b + w, v); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec2 fw = fwidth(vCourt) * 0.8 + 1e-4;
        float ax = abs(vCourt.x), az = abs(vCourt.y);
        float inD = upTo(ax, ${f(HWD)}, fw.x) * upTo(az, ${f(HL)}, fw.y);
        float inB = upTo(ax, ${f(C.bandX + 0.25)}, fw.x) * upTo(az, ${f(C.bandZ + 0.25)}, fw.y);
        vec3 base = mix(uPave, mix(uOut, uCourt, inD), inB);
        float line = 0.0;
        line = max(line, band(az, ${f(HL - 0.1)}, ${f(HL)}, fw.y) * upTo(ax, ${f(HWD)}, fw.x));
        line = max(line, band(az, ${f(HL - 0.2)}, ${f(HL)}, fw.y) * upTo(ax, 0.025, fw.x));
        line = max(line, band(ax, ${f(HW - 0.05)}, ${f(HW)}, fw.x) * upTo(az, ${f(HL)}, fw.y));
        line = max(line, band(ax, ${f(HWD - 0.05)}, ${f(HWD)}, fw.x) * upTo(az, ${f(HL)}, fw.y));
        line = max(line, band(az, ${f(C.SL - 0.05)}, ${f(C.SL)}, fw.y) * upTo(ax, ${f(HW)}, fw.x));
        line = max(line, upTo(ax, 0.025, fw.x) * upTo(az, ${f(C.SL)}, fw.y));
        diffuseColor.rgb *= mix(base, uLine, line);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = mix(roughnessFactor, 0.62, line);');
  };
  m.customProgramCacheKey = () => 'tennisCourt';
  return m;
}

function netTexture() {
  // eine Masche (4,5 cm), wird über das Netz gekachelt
  const t = canvasTexture(64, 64, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.strokeStyle = 'rgba(255,255,255,1)';
    g.lineWidth = 5;
    g.strokeRect(0, 0, w, h);
  }, { repeat: [1, 1] });
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

const BANNERS = [
  { bg: '#16325c', fg: '#ffffff', ac: '#ffb703', text: 'SPORTSBAY' },
  { bg: '#0f8b8d', fg: '#ffffff', ac: '#ffe066', text: 'BEACH OPEN' },
  { bg: '#ff7a45', fg: '#ffffff', ac: '#16325c', text: 'SONNE · SAND · SPIEL' },
  { bg: '#ef476f', fg: '#ffffff', ac: '#ffe066', text: 'SPORTSBAY' },
];
function bannerTexture(b) {
  return canvasTexture(1024, 160, (g, w, h) => {
    g.fillStyle = b.bg; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,255,255,0.08)';
    for (let x = -h; x < w; x += 56) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + 28, h); g.lineTo(x + 28 + h, 0); g.lineTo(x + h, 0); g.fill(); }
    // Sonne
    g.fillStyle = b.ac;
    g.beginPath(); g.arc(92, h / 2, 42, 0, Math.PI * 2); g.fill();
    g.strokeStyle = b.ac; g.lineWidth = 7; g.lineCap = 'round';
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      g.beginPath(); g.moveTo(92 + Math.cos(a) * 54, h / 2 + Math.sin(a) * 54); g.lineTo(92 + Math.cos(a) * 66, h / 2 + Math.sin(a) * 66); g.stroke();
    }
    g.font = `700 ${b.text.length > 12 ? 68 : 86}px Fredoka, "Arial Rounded MT Bold", Arial, sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = b.fg;
    g.fillText(b.text, w / 2 + 50, h / 2 + 4);
  });
}

function ballTextures() {
  const map = canvasTexture(512, 256, (g, w, h) => {
    const rnd = seeded(3);
    g.fillStyle = '#d4ec2f'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 14000; i++) {
      g.fillStyle = rnd() < 0.5 ? 'rgba(255,255,210,0.16)' : 'rgba(110,130,0,0.12)';
      g.fillRect(rnd() * w, rnd() * h, 1.6, 1.6);
    }
    // Naht: zwei Bögen rund um den Ball
    g.strokeStyle = '#f4f7ea'; g.lineWidth = 9; g.lineCap = 'round';
    for (const dx of [0, w]) {
      g.beginPath();
      for (let x = 0; x <= w; x += 4) {
        const y = h * (0.5 + 0.27 * Math.sin((x / w) * Math.PI * 4));
        if (x === 0) g.moveTo(x - dx, y); else g.lineTo(x - dx, y);
      }
      g.stroke();
    }
  });
  const nrm = normalFromHeight(256, 128, (g, w, h) => {
    const rnd = seeded(5);
    g.fillStyle = '#808080'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 7000; i++) { const v = Math.floor(60 + rnd() * 140); g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(rnd() * w, rnd() * h, 1, 1); }
  }, 1.6);
  return { map, nrm };
}

function stringTexture() {
  const t = canvasTexture(256, 320, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.strokeStyle = 'rgba(245,245,240,0.95)';
    g.lineWidth = 2.2;
    for (let x = 8; x < w; x += 15) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    for (let y = 8; y < h; y += 15) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
  });
  return t;
}

function gripTexture() {
  return canvasTexture(64, 256, (g, w, h) => {
    g.fillStyle = '#f2f2f2'; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(0,0,0,0.18)'; g.lineWidth = 3;
    for (let y = -w; y < h + w; y += 14) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y + w * 0.5); g.stroke(); }
  });
}

function markTexture() {
  return canvasTexture(128, 128, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 4, w / 2, h / 2, w / 2);
    gr.addColorStop(0, 'rgba(255,255,255,0.0)');
    gr.addColorStop(0.55, 'rgba(255,255,255,0.0)');
    gr.addColorStop(0.72, 'rgba(255,255,255,0.85)');
    gr.addColorStop(0.86, 'rgba(255,255,255,0.0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
}

function shadowTexture() {
  return canvasTexture(64, 64, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 1, w / 2, h / 2, w / 2);
    gr.addColorStop(0, 'rgba(0,0,0,0.5)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
}

// ---------- Schläger ----------

const rm = {};
function makeRacket(accent = '#ff5a5f') {
  rm.frame ??= new THREE.MeshPhysicalMaterial({ color: '#1d2230', roughness: 0.32, metalness: 0.15, clearcoat: 0.9, clearcoatRoughness: 0.18 });
  rm.grip ??= new THREE.MeshStandardMaterial({ map: gripTexture(), roughness: 0.85 });
  rm.strings ??= new THREE.MeshStandardMaterial({ map: stringTexture(), transparent: true, alphaTest: 0.3, side: THREE.DoubleSide, roughness: 0.55 });
  rm.geo ??= (() => {
    const head = [];
    const cy = -0.47, ry = 0.165, rz = 0.132;
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      head.push(V(0, cy + Math.sin(a) * ry, Math.cos(a) * rz));
    }
    const ring = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(head, true), 120, 0.0095, 10, true);
    ring.scale(1.25, 1, 1); // im Querschnitt etwas breiter
    // Herz: zwei Streben vom Griff zum unteren Rand des Kopfes (dort ±35° neben der Mitte)
    const ja = (35 * Math.PI) / 180;
    const throat = (s) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(0, -0.115, 0), V(0, -0.17, s * 0.006), V(0, -0.24, s * 0.032), V(0, -0.29, s * 0.06), V(0, cy + ry * Math.cos(ja), s * rz * Math.sin(ja))]), 28, 0.0088, 8);
    const bridge = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(0, -0.115, 0), V(0, -0.13, 0)]), 2, 0.0105, 8);
    const grip = new THREE.CylinderGeometry(0.0165, 0.0178, 0.2, 8, 1);
    grip.translate(0, -0.02, 0);
    const butt = new THREE.CylinderGeometry(0.0195, 0.018, 0.018, 8);
    butt.translate(0, 0.088, 0);
    const strings = new THREE.CircleGeometry(1, 48);
    strings.scale(rz - 0.004, ry - 0.004, 1);
    strings.rotateY(Math.PI / 2);
    strings.translate(0, cy, 0);
    return { ring, throatL: throat(-1), throatR: throat(1), bridge, grip, butt, strings };
  })();
  const ac = new THREE.MeshPhysicalMaterial({ color: accent, roughness: 0.3, clearcoat: 0.9, clearcoatRoughness: 0.15 });
  const g = new THREE.Group();
  const G = rm.geo;
  const ring = new THREE.Mesh(G.ring, rm.frame);
  const tl = new THREE.Mesh(G.throatL, ac), tr = new THREE.Mesh(G.throatR, ac), br = new THREE.Mesh(G.bridge, ac);
  const grip = new THREE.Mesh(G.grip, rm.grip), butt = new THREE.Mesh(G.butt, ac);
  const str = new THREE.Mesh(G.strings, rm.strings);
  g.add(ring, tl, tr, br, grip, butt, str);
  for (const m of [ring, tl, tr, grip]) m.castShadow = true;
  return g;
}

// ---------- Schwünge der Figuren in dritter Person ----------

const v3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);
// Handpunkt w, Ellbogenrichtung pole, Schlägerrichtung b, Schlagfläche n, Oberkörperdrehung yaw (Rechtshänder, Blick nach -z)
const TKEY = {
  ready: { w: [0.2, 0.84, -0.3], pole: [0.8, -1, 0.5], b: [-0.35, 0.62, -0.7], n: [0, 0.2, -1], yaw: 0 },
  fh: {
    back: { w: [0.42, 0.95, 0.2], pole: [0.3, -1, 0.6], b: [0.55, 0.45, 0.7], n: [0.5, 0, -0.85], yaw: -0.65 },
    hit: { w: [0.38, 0.86, -0.32], pole: [0.6, -1, 0.3], b: [0.92, 0.12, -0.35], n: [-0.2, 0.1, -1], yaw: 0.1 },
    end: { w: [-0.2, 1.22, -0.25], pole: [0.9, -0.4, 0.2], b: [-0.6, 0.55, 0.55], n: [0.6, 0.1, -0.8], yaw: 0.85 },
  },
  bh: {
    back: { w: [-0.28, 0.92, 0.05], pole: [1, -0.3, -0.1], b: [-0.6, 0.35, 0.7], n: [0.2, 0.1, -1], yaw: 0.65 },
    hit: { w: [-0.1, 0.88, -0.38], pole: [1, -0.5, 0], b: [-0.9, 0.12, -0.4], n: [0.2, 0.1, -1], yaw: 0.05 },
    end: { w: [0.42, 1.2, -0.2], pole: [0.8, -0.6, 0.3], b: [0.6, 0.6, 0.45], n: [-0.5, 0.2, -0.85], yaw: -0.65 },
  },
  smash: {
    back: { w: [0.3, 1.32, 0.12], pole: [1, 0.2, 0.3], b: [0.1, -0.6, 0.75], n: [-1, 0, 0.1], yaw: -0.35 },
    hit: { w: [0.2, 1.62, -0.2], pole: [1, 0, 0.3], b: [0.05, 0.9, -0.4], n: [0, 0.3, -1], yaw: 0.2 },
    end: { w: [-0.15, 0.75, -0.3], pole: [0.8, -1, 0.2], b: [-0.4, -0.5, -0.7], n: [0, -0.5, -0.85], yaw: 0.55 },
  },
};
TKEY.serve = TKEY.smash;
for (const k of [TKEY.ready, ...Object.values(TKEY.fh), ...Object.values(TKEY.bh), ...Object.values(TKEY.smash)]) {
  k.w = v3(k.w); k.pole = v3(k.pole); k.n = v3(k.n); k.b = v3(k.b);
}

// ---------- Schwung in der Ich-Perspektive (Kamera-Koordinaten, Rechtshänder) ----------
// h: Hand, d: Schlägerrichtung (Griff → Kopf), n: Schlagfläche. Der Schläger im Bild ist etwas
// kleiner als echt (VM_SCALE), damit er den Platz nicht verdeckt; Kopfmitte = h + d * VM_HEAD.
const VM_SCALE = 0.85;
const VM_HEAD = 0.47 * VM_SCALE;
const VM_DIST = 1.0; // so weit vor der Kamera trifft der Schlägerkopf den Ball (auf dem Sehstrahl zum Ball)
const FP = {
  ready: { h: [0.37, -0.5, -0.68], d: [-0.25, 0.75, -0.6], n: [-0.98, -0.05, 0.34] },
  fh: {
    back: { h: [0.62, -0.38, -0.42], d: [0.55, 0.5, 0.65], n: [0.6, 0.15, -0.8] },
    hit: { h: [0.2, -0.52, -0.85], d: [0.92, 0.12, -0.36], n: [-0.36, 0.05, -0.93] },
    end: { h: [-0.3, -0.22, -0.64], d: [-0.6, 0.62, 0.5], n: [0.75, 0.15, 0.64] },
  },
  bh: {
    back: { h: [-0.42, -0.4, -0.46], d: [-0.6, 0.4, 0.7], n: [-0.75, 0.1, -0.65] },
    hit: { h: [-0.18, -0.52, -0.85], d: [-0.92, 0.12, -0.36], n: [0.36, 0.05, -0.93] },
    end: { h: [0.34, -0.2, -0.64], d: [0.55, 0.68, 0.45], n: [-0.8, 0.2, 0.68] },
  },
  smash: {
    back: { h: [0.5, -0.42, -0.36], d: [0.2, -0.45, 0.87], n: [-1, 0, 0.15] },
    hit: { h: [0.2, 0.12, -0.85], d: [0.05, 0.92, -0.38], n: [0, -0.38, -0.92] },
    end: { h: [-0.16, -0.58, -0.66], d: [-0.45, -0.4, -0.8], n: [0.3, -0.88, 0.3] },
  },
};
FP.serve = FP.smash;
for (const k of [FP.ready, ...Object.values(FP.fh), ...Object.values(FP.bh), ...Object.values(FP.smash)]) {
  k.h = v3(k.h); k.d = v3(k.d).normalize(); k.n = v3(k.n).normalize();
}
const fpMix = (out, a, b, t) => {
  out.h.lerpVectors(a.h, b.h, t);
  out.d.lerpVectors(a.d, b.d, t).normalize();
  out.n.lerpVectors(a.n, b.n, t).normalize();
  return out;
};
const fpNew = () => ({ h: new THREE.Vector3(), d: new THREE.Vector3(), n: new THREE.Vector3() });
const fpCopy = (p) => ({ h: p.h.clone(), d: p.d.clone(), n: p.n.clone() });
/** Bogen back → hit → end */
function fpArc(out, k, t) {
  const c = new THREE.Vector3().copy(k.hit.h).multiplyScalar(2).addScaledVector(k.back.h, -0.5).addScaledVector(k.end.h, -0.5);
  const s = 1 - t;
  out.h.copy(k.back.h).multiplyScalar(s * s).addScaledVector(c, 2 * s * t).addScaledVector(k.end.h, t * t);
  const h = t < 0.5 ? t * 2 : (t - 0.5) * 2;
  const [a, b] = t < 0.5 ? [k.back, k.hit] : [k.hit, k.end];
  out.d.lerpVectors(a.d, b.d, h).normalize();
  out.n.lerpVectors(a.n, b.n, h).normalize();
  return out;
}

// ---------- Szene ----------

export class TennisScene {
  constructor(container) {
    this.gfx = getGfx(container);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(58, 1, 0.03, 1500);
    this.camera.position.set(0, EYE, HL + 2.5);
    this.scene.add(this.camera); // Kamera im Szenengraph: der eigene Schläger hängt an ihr
    this.active = true;
    this.view = 'single';
    this.camSide = 'A';
    this.camSign = 1;
    this.time = 0;
    this.tmp = new THREE.Vector3();
    this.pose = newPose();
    const lite = this.gfx.tier === 'low';

    const spect = [];
    const rows = [[C.bandX + 1.75, 0.45], [C.bandX + 2.65, 0.9], [C.bandX + 3.55, 1.35]];
    const rnd = seeded(23);
    const count = lite ? 6 : 14;
    for (let i = 0; i < count; i++) {
      const s = i % 2 ? 1 : -1;
      const [x, y] = rows[Math.floor(rnd(0, 3))];
      const z = -13 + (26 * (Math.floor(i / 2) + rnd(0.1, 0.9))) / Math.ceil(count / 2);
      spect.push([s * x, z, s > 0 ? Math.PI / 2 : -Math.PI / 2, y]);
    }
    this.world = buildBeach(this.scene, this.gfx, {
      center: [0, 0], R0: 44, R1: 62, seed: 21,
      shadow: { x: 12, z: 21, cx: 0, cz: 0 },
      palms: [[-17.5, -14, 7.2, 1], [17.5, -12, 6.6, -1], [-18, 6, 6.4, 1], [18.5, 9, 7.4, -1], [-16, 22, 6.8, 1], [16.5, 23.5, 6.2, -1],
        [-13, -24.5, 7.8, 1], [12, -25.5, 6.9, -1], [-22, -3, 6.1, 1], [23, -2, 6.6, -1], [-27, 15, 7.2, 1], [28, -18, 7.6, -1]],
      umbrellas: [[-20.5, 12, '#ff6b6b', '#ffffff'], [21, 15, '#2bb3b1', '#ffffff'], [-21, -19, '#ffd166', '#ff6b6b'], [22, -9, '#7b8cff', '#ffffff']],
      chairs: [[-21.5, 14, 0.4, '#ff6b6b'], [22.5, 13, -0.6, '#2bb3b1']],
      tower: [-24, -27, 0.6],
      balls: [[19.5, 18]],
      spectators: spect.map(([x, z, ry]) => [x, z, ry]),
    });
    spect.forEach(([, , , y], i) => { const c = this.world.spectators[i]; if (c) { c.root.position.y = y; c.baseY = y; } });
    this.world.sand.position.y = -0.05;

    this.buildCourt();
    this.buildNet();
    this.buildBands();
    this.buildStands();
    this.buildUmpire(lite);
    this.buildBoards();
    this.buildBall();
    this.players = {};
    this.boardKey = '';
  }

  get canvas() { return this.gfx.canvas; }
  resize() {}
  setActive(on) { this.active = on; }

  onResize(w, h) {
    this.camera.fov = this.view === 'duo' ? (w / h < 1 ? 70 : 46) : (w / h < 1 ? 74 : 58);
  }

  // ---------- Aufbau ----------

  buildCourt() {
    const W = 2 * PAVE.x, L = 2 * PAVE.z;
    const geo = new THREE.PlaneGeometry(W, L, 1, 1);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position, uv = geo.attributes.uv;
    for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / 2.6, pos.getZ(i) / 2.6);
    const court = new THREE.Mesh(geo, courtMaterial());
    court.receiveShadow = true;
    this.scene.add(court);
    // Plattform-Kante
    const edge = new THREE.Mesh(new THREE.BoxGeometry(W + 0.3, 0.22, L + 0.3), new THREE.MeshStandardMaterial({ color: '#d9ccb2', roughness: 0.9 }));
    edge.position.y = -0.125;
    edge.receiveShadow = true;
    this.scene.add(edge);
  }

  buildNet() {
    const X = C.postX;
    const N = 72;
    // Netz
    const pos = [], uv = [], idx = [];
    for (let i = 0; i <= N; i++) {
      const x = -X + (2 * X * i) / N;
      const top = netHeight(x) - 0.06;
      pos.push(x, 0.025, 0, x, top, 0);
      uv.push(x / 0.045, 0.025 / 0.045, x / 0.045, top / 0.045);
      if (i < N) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    }
    const ng = new THREE.BufferGeometry();
    ng.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    ng.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    ng.setIndex(idx);
    ng.computeVertexNormals();
    const net = new THREE.Mesh(ng, new THREE.MeshStandardMaterial({ color: '#1c232c', alphaMap: netTexture(), transparent: true, side: THREE.DoubleSide, depthWrite: false, roughness: 0.9 }));
    net.renderOrder = 1;
    this.scene.add(net);
    // Netzband oben (vorne, hinten, oben)
    const bp = [], bi = [];
    const T = 0.007, H = 0.068;
    for (let i = 0; i <= N; i++) {
      const x = -X + (2 * X * i) / N;
      const y = netHeight(x);
      bp.push(x, y, T, x, y - H, T, x, y, -T, x, y - H, -T);
      if (i < N) {
        const a = i * 4, b = a + 4;
        bi.push(a, b, a + 1, a + 1, b, b + 1); // vorne
        bi.push(a + 2, a + 3, b + 2, a + 3, b + 3, b + 2); // hinten
        bi.push(a, a + 2, b, a + 2, b + 2, b); // oben
      }
    }
    const bg = new THREE.BufferGeometry();
    bg.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3));
    bg.setIndex(bi);
    bg.computeVertexNormals();
    const white = new THREE.MeshStandardMaterial({ color: '#f7f8fa', roughness: 0.55, side: THREE.DoubleSide });
    const tape = new THREE.Mesh(bg, white);
    tape.castShadow = true;
    this.scene.add(tape);
    // Mittelband
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.05, C.netH, 0.012), white);
    strap.position.set(0, C.netH / 2, 0);
    this.scene.add(strap);
    // Pfosten
    const postMat = new THREE.MeshPhysicalMaterial({ color: '#1f5a44', roughness: 0.35, metalness: 0.3, clearcoat: 0.6 });
    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, C.postH + 0.08, 20), postMat);
      post.position.set(s * (X + 0.05), (C.postH + 0.08) / 2, 0);
      post.castShadow = true;
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.052, 16, 10), postMat);
      cap.position.set(s * (X + 0.05), C.postH + 0.09, 0);
      const crank = new THREE.Mesh(new RoundedBoxGeometry(0.06, 0.12, 0.05, 2, 0.01), postMat);
      crank.position.set(s * (X + 0.11), 0.75, 0);
      this.scene.add(post, cap, crank);
    }
  }

  buildBands() {
    const tex = BANNERS.map(bannerTexture);
    const body = new THREE.MeshStandardMaterial({ color: '#13294b', roughness: 0.6 });
    const mats = tex.map((t) => new THREE.MeshStandardMaterial({ map: t, roughness: 0.55 }));
    let k = 0;
    const panel = (len, x, z, ry) => {
      const g = new THREE.Group();
      const b = new THREE.Mesh(new THREE.BoxGeometry(len, 0.92, 0.08), body);
      b.position.y = 0.46;
      b.castShadow = true;
      const f = new THREE.Mesh(new THREE.PlaneGeometry(len - 0.08, 0.78), mats[k++ % mats.length]);
      f.position.set(0, 0.47, 0.041);
      g.add(b, f);
      g.position.set(x, 0, z);
      g.rotation.y = ry;
      this.scene.add(g);
    };
    // hinten (Banner zeigt zum Platz)
    for (const s of [-1, 1]) {
      const n = 4, len = (2 * C.bandX) / n;
      for (let i = 0; i < n; i++) panel(len - 0.04, -C.bandX + len * (i + 0.5), s * (C.bandZ + 0.2), s > 0 ? Math.PI : 0);
    }
    // seitlich, mit Lücke am Netz (Schiedsrichter, Bänke)
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const z0 = 2.6, z1 = C.bandZ, n = 3, len = (z1 - z0) / n;
        for (let i = 0; i < n; i++) panel(len - 0.04, sx * (C.bandX + 0.2), sz * (z0 + len * (i + 0.5)), sx > 0 ? -Math.PI / 2 : Math.PI / 2);
      }
    }
  }

  buildStands() {
    const conc = new THREE.MeshStandardMaterial({ color: '#f1ece2', roughness: 0.85 });
    const len = 28;
    const seatCols = ['#2e86de', '#ff9f43', '#10ac84'];
    const seatGeo = new RoundedBoxGeometry(0.42, 0.08, 0.36, 2, 0.03);
    const perRow = Math.floor(len / 0.55);
    const seats = new THREE.InstancedMesh(seatGeo, new THREE.MeshStandardMaterial({ roughness: 0.5 }), perRow * 6);
    const m4 = new THREE.Matrix4(), col = new THREE.Color();
    let n = 0;
    for (const s of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        const h = 0.45 * (i + 1);
        const x = s * (C.bandX + 1.3 + i * 0.9 + 0.45);
        const step = new THREE.Mesh(new THREE.BoxGeometry(0.9, h, len), conc);
        step.position.set(x, h / 2, 0);
        step.receiveShadow = true; step.castShadow = true;
        this.scene.add(step);
        for (let j = 0; j < perRow; j++) {
          m4.makeTranslation(x + s * 0.12, h + 0.04, -len / 2 + 0.3 + j * 0.55);
          seats.setMatrixAt(n, m4);
          seats.setColorAt(n, col.set(seatCols[i]));
          n++;
        }
      }
    }
    seats.count = n;
    seats.castShadow = true;
    seats.receiveShadow = true;
    this.scene.add(seats);
  }

  buildUmpire(lite) {
    const x = -(C.postX + 1.25);
    const white = new THREE.MeshStandardMaterial({ color: '#f4f4f0', roughness: 0.5 });
    const g = new THREE.Group();
    for (const [dx, dz] of [[-0.35, -0.35], [0.35, -0.35], [-0.35, 0.35], [0.35, 0.35]]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 1.7, 10), white);
      leg.position.set(dx, 0.85, dz);
      leg.castShadow = true;
      g.add(leg);
    }
    for (let i = 1; i < 6; i++) {
      const rung = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.7, 8), white);
      rung.rotation.x = Math.PI / 2;
      rung.position.set(-0.35, i * 0.28, 0);
      g.add(rung);
    }
    const deck = new THREE.Mesh(new RoundedBoxGeometry(0.9, 0.08, 0.9, 2, 0.02), new THREE.MeshStandardMaterial({ color: '#16325c', roughness: 0.6 }));
    deck.position.y = 1.72;
    deck.castShadow = true;
    const back = new THREE.Mesh(new RoundedBoxGeometry(0.08, 0.6, 0.7, 2, 0.02), deck.material);
    back.position.set(-0.4, 2.05, 0);
    g.add(deck, back);
    const um = makeUmbrella(['#ff7a45', '#ffffff']);
    um.position.set(-0.3, 0.6, 0);
    um.scale.setScalar(0.75);
    g.add(um);
    g.position.set(x, 0, 0);
    this.scene.add(g);
    // Schiedsrichter sitzt oben und schaut dem Ball nach
    const ump = new Character(lookFor({ name: 'Schiri', color: '#16325c' }));
    ump.root.position.set(x - 0.05, 1.76 + 0.06 - 0.56, 0);
    ump.root.rotation.y = -Math.PI / 2;
    for (const s of [-1, 1]) ump.legs[s].hip.rotation.x = 1.35;
    this.scene.add(ump.root);
    this.umpire = ump;
    // Spielerbänke mit Handtuch und Kühlbox
    const benchMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.5 });
    for (const sz of [-1, 1]) {
      const b = new THREE.Group();
      const seat = new THREE.Mesh(new RoundedBoxGeometry(0.45, 0.06, 1.6, 2, 0.02), benchMat);
      seat.position.y = 0.45;
      seat.castShadow = true;
      b.add(seat);
      for (const dz of [-0.65, 0.65]) {
        const l = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.45, 0.05), benchMat);
        l.position.set(0, 0.225, dz);
        b.add(l);
      }
      const towel = new THREE.Mesh(new RoundedBoxGeometry(0.4, 0.03, 0.5, 2, 0.012), new THREE.MeshStandardMaterial({ color: sz > 0 ? '#ff5a5f' : '#2ec4b6', roughness: 0.95 }));
      towel.position.set(0, 0.495, 0.3 * sz);
      b.add(towel);
      if (!lite) {
        const box = new THREE.Mesh(new RoundedBoxGeometry(0.45, 0.32, 0.32, 3, 0.04), new THREE.MeshStandardMaterial({ color: '#4da3ff', roughness: 0.4 }));
        box.position.set(0.5, 0.16, -0.4 * sz);
        box.castShadow = true;
        b.add(box);
      }
      b.position.set(-(C.bandX - 0.6), 0, sz * 1.7);
      this.scene.add(b);
    }
  }

  buildBoards() {
    this.boardCanvas = document.createElement('canvas');
    this.boardCanvas.width = 1024; this.boardCanvas.height = 480;
    this.boardTex = new THREE.CanvasTexture(this.boardCanvas);
    this.boardTex.colorSpace = THREE.SRGBColorSpace;
    this.boardTex.anisotropy = 8;
    const frame = new THREE.MeshStandardMaterial({ color: '#13294b', roughness: 0.5 });
    const screen = new THREE.MeshStandardMaterial({ map: this.boardTex, emissiveMap: this.boardTex, emissive: '#ffffff', emissiveIntensity: 0.75, roughness: 0.6 });
    this.boards = {};
    for (const s of [-1, 1]) {
      const g = new THREE.Group();
      const box = new THREE.Mesh(new RoundedBoxGeometry(5.4, 2.6, 0.3, 3, 0.06), frame);
      box.position.y = 3.6;
      box.castShadow = true;
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(5.1, 2.39), screen);
      scr.position.set(0, 3.6, 0.155);
      g.add(box, scr);
      for (const dx of [-1.9, 1.9]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 2.4, 12), frame);
        leg.position.set(dx, 1.2, 0);
        leg.castShadow = true;
        g.add(leg);
      }
      g.position.set(s * 5.6, 0, s * (C.bandZ + 2.4));
      g.rotation.y = s > 0 ? Math.PI : 0;
      this.scene.add(g);
      this.boards[s > 0 ? 'A' : 'B'] = g;
    }
    this.setBoard({ players: [], call: '' });
  }

  /** Anzeigetafeln: { players: [{ name, color, games, pts, srv }], call, serveNo } */
  setBoard(d) {
    const key = JSON.stringify(d);
    if (key === this.boardKey) return;
    this.boardKey = key;
    const g = this.boardCanvas.getContext('2d');
    const w = this.boardCanvas.width, h = this.boardCanvas.height;
    const bg = g.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#0d1b33'); bg.addColorStop(1, '#122a4d');
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.font = '700 46px Fredoka, "Arial Rounded MT Bold", Arial, sans-serif';
    g.textBaseline = 'middle';
    g.fillStyle = '#ffb703';
    g.textAlign = 'left';
    g.fillText('SPORTSBAY TENNIS', 40, 56);
    g.textAlign = 'right';
    g.fillStyle = '#9fb3d1';
    g.fillText('SPIELE', 790, 56);
    g.fillText('PKT', 984, 56);
    (d.players || []).forEach((p, i) => {
      const y = 170 + i * 130;
      g.fillStyle = 'rgba(255,255,255,0.06)';
      g.fillRect(24, y - 56, w - 48, 112);
      g.fillStyle = p.color;
      g.fillRect(24, y - 56, 14, 112);
      if (p.srv) { g.fillStyle = '#d4ec2f'; g.beginPath(); g.arc(78, y, 16, 0, Math.PI * 2); g.fill(); }
      g.fillStyle = '#ffffff';
      g.textAlign = 'left';
      g.font = '700 64px Fredoka, "Arial Rounded MT Bold", Arial, sans-serif';
      let name = String(p.name || '').toUpperCase();
      while (g.measureText(name).width > 560 && name.length > 3) name = name.slice(0, -1);
      g.fillText(name, 112, y + 4);
      g.textAlign = 'right';
      g.fillStyle = '#ffd166';
      g.font = '700 84px Fredoka, "Arial Rounded MT Bold", Arial, sans-serif';
      g.fillText(String(p.games), 790, y + 4);
      g.fillStyle = '#7dff8a';
      g.fillText(String(p.pts), 984, y + 4);
    });
    g.textAlign = 'center';
    g.fillStyle = '#cfe0ff';
    g.font = '600 40px Fredoka, "Arial Rounded MT Bold", Arial, sans-serif';
    g.fillText(d.call || '', w / 2, h - 36);
    this.boardTex.needsUpdate = true;
  }

  buildBall() {
    const { map, nrm } = ballTextures();
    this.ballMat = new THREE.MeshPhysicalMaterial({ map, normalMap: nrm, normalScale: new THREE.Vector2(0.6, 0.6), roughness: 0.88, sheen: 1, sheenRoughness: 0.55, sheenColor: new THREE.Color('#f6ffb0'), emissive: '#a6c21a', emissiveIntensity: 0.12 });
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(BALL_VIS, 32, 20), this.ballMat);
    this.ball.castShadow = true;
    this.scene.add(this.ball);
    this.ballShadow = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.22), new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false }));
    this.ballShadow.rotation.x = -Math.PI / 2;
    this.scene.add(this.ballShadow);
    // Leuchtring, wenn der Ball schlagbereit ist
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.075, 0.095, 48),
      new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    this.ring.renderOrder = 3;
    this.scene.add(this.ring);
    // Spur
    this.trail = [];
    const trailMat = new THREE.MeshBasicMaterial({ color: '#f3ff9e', transparent: true, opacity: 0.3, depthWrite: false });
    for (let i = 0; i < 10; i++) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(BALL_VIS * (0.85 - i * 0.06), 12, 8), trailMat.clone());
      m.visible = false;
      this.scene.add(m);
      this.trail.push(m);
    }
    this.trailPts = [];
    // Aufsprung-Abdrücke
    const mt = markTexture();
    this.marks = [];
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.42), new THREE.MeshBasicMaterial({ map: mt, transparent: true, depthWrite: false, opacity: 0 }));
      m.rotation.x = -Math.PI / 2;
      m.visible = false;
      m.renderOrder = 2;
      this.scene.add(m);
      this.marks.push({ m, t: 9 });
    }
    this.markIdx = 0;
  }

  /** Abdruck beim Aufsprung (blendet langsam aus) */
  mark(p) {
    const k = this.marks[this.markIdx++ % this.marks.length];
    k.m.position.set(p[0], 0.004, p[2]);
    k.m.visible = true;
    k.t = 0;
  }

  // ---------- Spieler ----------

  setPlayers(list) {
    for (const p of Object.values(this.players)) { p.char.dispose(); if (p.vm) for (const o of [p.vm.group, p.vm.free.root, p.vm.arm, p.vm.freeArm]) o.removeFromParent(); }
    this.players = {};
    for (const p of list) {
      const look = lookFor(p);
      const char = new Character(look);
      const s = p.side === 'A' ? 1 : -1;
      char.root.position.set(0, 0, s * (HL + 1));
      char.root.rotation.y = p.side === 'A' ? 0 : Math.PI;
      this.scene.add(char.root);
      const armSide = p.hand === 'L' ? -1 : 1;
      const racket = makeRacket(p.color);
      char.arms[armSide].grip.add(racket);
      this.players[p.side] = {
        side: p.side, char, racket, look, hand: p.hand, armSide, color: p.color,
        x: 0, z: s * (HL + 1), tx: 0, tz: s * (HL + 1), vx: 0, vz: 0, run: 0, phase: 0,
        swing: null, idle: Math.random() * 6, prep: 0, prepStroke: 'fh', tossT: -1,
      };
    }
  }

  /** 'single': Ich-Perspektive des Spielers auf Seite `side`; 'duo': Fernsehkamera (beide spielen hier) */
  setView(v, side = 'A') {
    this.view = v;
    this.camSide = side;
    this.camSign = side === 'B' ? -1 : 1;
    // Fernsehkamera steht hinter Seite A: die Tafel dort würde das Bild verdecken
    if (this.boards) this.boards.A.visible = v !== 'duo';
    for (const p of Object.values(this.players)) { p.char.root.visible = true; if (p.vm) { for (const o of [p.vm.group, p.vm.free.root, p.vm.arm, p.vm.freeArm]) o.removeFromParent(); p.vm = null; } }
    if (v !== 'single') return;
    const a = this.players[side];
    if (!a) return;
    a.char.root.visible = false;
    const m = a.armSide;
    // Schläger in der Faust (Griff schräg durch die Faust), hängt an der Kamera
    const group = new THREE.Group();
    const racket = makeRacket(a.color);
    racket.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.frustumCulled = false; } });
    racket.scale.setScalar(VM_SCALE);
    group.add(racket);
    const fist = makeFPHand(a.look, m);
    fist.hand.setCurl(0.92, 0.35);
    // Unterarm (und Schweißband) zeigen immer zur Schulter, statt starr an der Faust zu hängen
    const arm = new THREE.Group();
    for (const o of fist.root.children.filter((c) => c !== fist.hand.group)) arm.add(o);
    const sb = Math.sin(0.62), cb = Math.cos(0.62);
    const xp = new THREE.Vector3(m, 0, 0), yp = new THREE.Vector3(0, sb, cb), zp = new THREE.Vector3(0, -m * cb, m * sb);
    const inHand = new THREE.Matrix4().makeBasis(xp, yp, zp);
    const gripC = new THREE.Vector3(-m * 0.021, -0.092, 0);
    inHand.setPosition(gripC.addScaledVector(yp, 0.03));
    inHand.invert().decompose(fist.root.position, fist.root.quaternion, fist.root.scale);
    racket.add(fist.root);
    // freie Hand: hält den Ball vor dem Aufschlag und wirft ihn hoch
    const free = makeFPHand(a.look, -m);
    free.hand.setCurl(0.4, 0.18);
    free.root.visible = false;
    const freeArm = new THREE.Group();
    for (const o of free.root.children.filter((c) => c !== free.hand.group)) freeArm.add(o);
    freeArm.visible = false;
    this.camera.add(group, free.root, arm, freeArm);
    a.vm = { group, racket, fist, arm, free, freeArm, pose: fpCopy(FP.ready), from: null, contact: null };
  }

  /** Unterarm vom Handgelenk (Ursprung von `handRoot`) zur Schulter ausrichten (alles in Kamera-Koordinaten) */
  aimForearm(arm, handRoot, shoulder) {
    handRoot.updateWorldMatrix(true, false);
    const wrist = this.camera.worldToLocal(handRoot.getWorldPosition(new THREE.Vector3()));
    const dir = shoulder.clone().sub(wrist).normalize();
    arm.position.copy(wrist);
    arm.quaternion.setFromUnitVectors(UPV, dir);
  }

  /** Schlagbewegung: kind 'fh' | 'bh' | 'smash' | 'serve', power 0..1 */
  swing(side, kind, power = 0.6) {
    const p = this.players[side];
    if (!p) return;
    const k = TKEY[kind] ? kind : 'fh';
    p.swing = { kind: k, power, t: 0, from: p.vm ? fpCopy(p.vm.pose) : p.lastPose ? copyPose(p.lastPose) : null };
    p.prep = 0;
    p.tossT = -1;
  }

  /** Aufschlag: Ball wird hochgeworfen */
  toss(side) {
    const p = this.players[side];
    if (p) p.tossT = 0;
  }

  /** Sofort hinstellen (bei großer Entfernung), sonst hingehen */
  place(side, x, z) {
    const p = this.players[side];
    if (!p) return;
    p.tx = x; p.tz = z;
    if (Math.hypot(p.x - x, p.z - z) > 7) { p.x = x; p.z = z; }
  }

  moveTo(side, x, z) {
    const p = this.players[side];
    if (!p) return;
    p.tx = x; p.tz = z;
  }

  /** Position der freien Hand (dort liegt der Ball vor dem Aufschlag) */
  handPos(side, out = new THREE.Vector3()) {
    const p = this.players[side];
    if (!p) return out.set(0, 1.2, HL);
    if (p.vm) {
      this.camera.updateMatrixWorld(true);
      return this.camera.localToWorld(out.set(-p.armSide * 0.2, -0.36, -0.6));
    }
    p.char.root.updateMatrixWorld(true);
    return p.char.arms[-p.armSide].hand.getWorldPosition(out).add(this.tmp.set(0, -0.02, 0));
  }

  // ---------- Bild für Bild ----------

  /** Läuft zum Ziel (begrenzte Geschwindigkeit), mit Laufanimation */
  movePlayer(p, dt) {
    const dx = p.tx - p.x, dz = p.tz - p.z;
    const d = Math.hypot(dx, dz);
    const vmax = 8.5;
    const want = Math.min(vmax, d * 6);
    const vx = d > 1e-4 ? (dx / d) * want : 0, vz = d > 1e-4 ? (dz / d) * want : 0;
    const k = 1 - Math.exp(-dt * 12);
    p.vx += (vx - p.vx) * k;
    p.vz += (vz - p.vz) * k;
    const sp = Math.hypot(p.vx, p.vz);
    if (sp * dt > d) { p.x = p.tx; p.z = p.tz; } else { p.x += p.vx * dt; p.z += p.vz * dt; }
    p.run += (clamp(sp / 5, 0, 1) - p.run) * k;
    p.phase += dt * (4 + sp * 1.6);
  }

  update(dt, st) {
    this.time += dt;
    const b = st.ball?.p;
    for (const [side, p] of Object.entries(this.players)) {
      this.movePlayer(p, dt);
      p.idle += dt;
      if (p.tossT >= 0) p.tossT += dt;
      const s = side === 'A' ? 1 : -1;
      const c = p.char;
      c.root.position.set(p.x, Math.abs(Math.sin(p.phase)) * 0.05 * p.run, p.z);
      c.root.rotation.y = side === 'A' ? 0 : Math.PI;
      if (!p.vm) {
        if (b && st.ballVisible) c.lookAt(this.tmp.set(b[0], b[1], b[2])); else c.lookAt(null);
        c.update(dt, { idleArms: false });
        // Beine beim Laufen
        const sw = Math.sin(p.phase) * 0.7 * p.run;
        c.legs[1].hip.rotation.set(sw, 0, 0.06);
        c.legs[-1].hip.rotation.set(-sw, 0, -0.06);
      }
      this.poseArm(p, dt, st, s);
    }
    this.umpire.lookAt(b && st.ballVisible ? this.tmp.set(b[0], b[1], b[2]) : null);
    this.umpire.update(dt, { idleArms: true });

    // Ball, Schatten, Spur, Ring
    this.ball.visible = !!(b && st.ballVisible);
    this.ballShadow.visible = this.ball.visible;
    if (b) {
      // aus der Ferne größer zeichnen, damit der Ball auch an der anderen Grundlinie gut zu sehen ist
      const dist = this.camera.position.distanceTo(this.tmp.set(b[0], b[1], b[2]));
      const bs = Math.max(1, (dist * BALL_MIN_ANG) / BALL_VIS);
      this.ball.scale.setScalar(bs);
      this.ball.position.set(b[0], b[1] + (BALL_VIS * bs - C.r), b[2]);
      this.ball.rotation.x += dt * 9;
      this.ball.rotation.y += dt * 4;
      const hgt = Math.max(0, b[1]);
      this.ballShadow.position.set(b[0] + hgt * 0.3, 0.006, b[2] - hgt * 0.35);
      const sc = 1 + hgt * 0.5;
      this.ballShadow.scale.set(sc, sc, sc);
      this.ballShadow.material.opacity = Math.max(0.12, 1 - hgt * 0.3);
      if (st.inFlight && !this.wasFlight) this.trailPts.length = 0; // neue Flugbahn: alte Spur weg
      this.wasFlight = !!st.inFlight;
      this.trailPts.unshift([...b]);
      this.trailPts.length = Math.min(this.trailPts.length, this.trail.length * 2);
      this.trail.forEach((m, i) => {
        const q = this.trailPts[i * 2 + 2];
        m.visible = !!q && this.ball.visible && st.inFlight;
        if (q) { m.position.set(q[0], q[1] + (BALL_VIS * bs - C.r), q[2]); m.scale.setScalar(bs); }
        m.material.opacity = 0.42 * (1 - i / this.trail.length);
      });
      this.ring.position.copy(this.ball.position);
      this.ring.quaternion.copy(this.camera.quaternion);
      const r = st.ready || 0;
      const rs = Math.max(1, bs * 0.8);
      if (st.smash) {
        const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 70);
        this.ring.material.opacity = 0.75 + pulse * 0.25;
        this.ring.material.color.set('#b14cff');
        this.ring.scale.setScalar((2.3 - r * 0.9 + pulse * 0.15) * rs);
        this.ballMat.emissiveIntensity = 0.45 + r * 0.6;
      } else {
        this.ring.material.opacity = r * 0.95;
        this.ring.material.color.set(r > 0.8 ? '#7dff8a' : '#ffffff');
        this.ring.scale.setScalar((1.8 - r * 0.8) * rs);
        this.ballMat.emissiveIntensity = 0.12 + r * 0.5;
      }
    }
    this.ring.visible = this.ball.visible;
    for (const k of this.marks) {
      if (!k.m.visible) continue;
      k.t += dt;
      k.m.material.opacity = Math.max(0, 0.9 - k.t * 0.45);
      const sc = 0.6 + Math.min(1, k.t * 5) * 0.4;
      k.m.scale.set(sc, sc, sc);
      if (k.t > 2.2) k.m.visible = false;
    }

    this.updateCamera(dt, st);
    this.world.update(dt, this.ball.visible ? this.ball.position : null);
    if (this.active) this.gfx.render(this.scene, this.camera, LOOK, (w, h) => this.onResize(w, h));
  }

  updateCamera(dt, st) {
    const k = 1 - Math.exp(-dt * 6);
    const b = st.ball?.p;
    if (this.view === 'duo') {
      this.camPos = V(0, 8.2, HL + 14.5);
      this.camLook = V(0, 0.2, -1.5);
    } else {
      const cs = this.camSign;
      const pa = this.players[this.camSide];
      const px = pa ? pa.x : 0, pz = pa ? pa.z : cs * (HL + 1);
      const bob = pa ? Math.sin(pa.phase * 2) * 0.03 * pa.run : 0;
      this.camPos = V(px, EYE + bob, pz + cs * CAM_BACK);
      // Grundblick über den Platz; Richtungen (nicht Punkte) mischen, sonst zieht der ferne Punkt alles an sich
      const dir = V(px * 0.35, 0.55, -cs * HL * 0.5).sub(this.camPos).normalize();
      const toBall = b ? V(b[0], b[1], b[2]).sub(this.camPos) : null;
      // beim eigenen Aufschlag dem hochgeworfenen Ball nachschauen, im Ballwechsel leicht mitgehen
      if (toBall && st.tossSide === this.camSide) dir.lerp(toBall.normalize(), 1).normalize();
      else if (toBall && st.serveSide === this.camSide) dir.y += 0.04;
      else if (toBall && st.inFlight && toBall.dot(dir) > 0.5) dir.lerp(toBall.normalize(), 0.22).normalize();
      dir.y = clamp(dir.y, -0.3, 0.85);
      this.camLook = this.camPos.clone().addScaledVector(dir.normalize(), 10);
    }
    this.camera.position.lerp(this.camPos, this.view === 'duo' ? k : 1 - Math.exp(-dt * 12));
    this.lookCur ??= this.camLook.clone();
    // beim Hochwerfen schneller nachführen, damit der Ball nicht oben aus dem Bild läuft
    this.lookCur.lerp(this.camLook, st.tossSide && st.tossSide === this.camSide && this.view !== 'duo' ? 1 - Math.exp(-dt * 11) : k);
    this.camera.lookAt(this.lookCur);
    this.camera.updateMatrixWorld(true);
  }

  /** Arm und Schläger: Ich-Perspektive (Schläger im Bild) oder Figur in dritter Person */
  poseArm(p, dt, st, s) {
    if (p.vm) { this.poseViewModel(p, dt, st); return; }
    const c = p.char;
    const m = p.armSide;
    const pose = this.pose;
    const prepIn = st.prep && st.prep.side === p.side ? st.prep.in : null;
    let prep = 0;
    if (prepIn !== null && prepIn > -0.05) {
      prep = clamp(1 - (prepIn - 0.15) / 0.55, 0, 1);
      if (st.prep.stroke) p.prepStroke = st.prep.stroke;
      else if (st.ball?.p && prep < 0.3) {
        const local = c.root.worldToLocal(this.tmp.set(st.ball.p[0], st.ball.p[1], st.ball.p[2]));
        p.prepStroke = local.x * m > -0.1 ? 'fh' : 'bh';
      }
    }
    if (st.tossSide === p.side) { prep = clamp(p.tossT / 0.5, 0, 1); p.prepStroke = 'serve'; }
    p.prep += (prep - p.prep) * (1 - Math.exp(-dt * 10));
    const k = TKEY[p.prepStroke] || TKEY.fh;
    if (p.swing) {
      p.swing.t += dt;
      const sk = TKEY[p.swing.kind];
      const t = p.swing.t;
      if (t < 0.08 && p.swing.from?.w) mixPose(pose, p.swing.from, sk.hit, easeIO(t / 0.08));
      else if (t < 0.28) arcPoseT(pose, sk, 0.5 + 0.5 * easeIO((t - 0.08) / 0.2));
      else if (t < 0.7) mixPose(pose, sk.end, TKEY.ready, easeIO((t - 0.28) / 0.42));
      else { mixPose(pose, TKEY.ready, TKEY.ready, 0); p.swing = null; }
    } else if (p.prep > 0.01) {
      const pr = p.prep;
      if (pr < 0.85) mixPose(pose, TKEY.ready, k.back, easeIO(pr / 0.85));
      else arcPoseT(pose, k, ((pr - 0.85) / 0.15) * 0.3);
    } else {
      mixPose(pose, TKEY.ready, TKEY.ready, 0);
      pose.w.y += Math.sin(p.idle * 4) * 0.012;
    }
    p.lastPose = copyPose(pose);
    if (m < 0) { pose.w.x *= -1; pose.pole.x *= -1; pose.n.x *= -1; pose.b.x *= -1; pose.yaw *= -1; }
    solveArm(c.arms[m], pose.w, pose.pole, pose.n, false);
    aimPaddle(c.arms[m], p.racket, pose.b, pose.n, false);
    c.body.rotation.y += (pose.yaw - c.body.rotation.y) * (1 - Math.exp(-dt * 16));
    c.body.rotation.x = -0.12;
    // freie Hand: wirft beim Aufschlag den Ball hoch, sonst Gleichgewicht
    const free = c.arms[-m];
    const tossing = st.tossSide === p.side || st.serveSide === p.side;
    if (tossing && st.tossSide === p.side) {
      const u = clamp(p.tossT / 0.3, 0, 1);
      free.upper.rotation.set(0.6 + u * 2.3, 0, -0.12 * m);
      free.elbow.rotation.set(0.5 - u * 0.45, 0, 0);
    } else if (tossing) {
      free.upper.rotation.set(0.75, 0, -0.1 * m);
      free.elbow.rotation.set(0.7, 0, 0);
    } else {
      free.upper.rotation.set(0.5 + p.run * 0.3, 0, -0.45 * m);
      free.elbow.rotation.set(0.9, 0, 0);
    }
    free.hand.rotation.set(0, 0, 0);
  }

  /** Eigener Schläger im Bild (Kamera-Koordinaten) */
  poseViewModel(p, dt, st) {
    const m = p.armSide;
    const vm = p.vm;
    const out = fpNew();
    const prepIn = st.prep && st.prep.side === p.side ? st.prep.in : null;
    let prep = 0;
    if (prepIn !== null && prepIn > -0.05) {
      prep = clamp(1 - (prepIn - 0.12) / 0.5, 0, 1);
      if (st.prep.stroke) p.prepStroke = st.prep.stroke;
      else if (st.ball?.p && prep < 0.3) {
        const local = this.camera.worldToLocal(this.tmp.set(st.ball.p[0], st.ball.p[1], st.ball.p[2]));
        p.prepStroke = local.x * m > -0.15 ? 'fh' : 'bh';
      }
      if (st.prep.p) { vm.contact = st.prep.p; vm.contactT = this.time; }
    }
    const tossing = st.tossSide === p.side;
    if (tossing) {
      prep = clamp((p.tossT - 0.1) / 0.45, 0, 1);
      p.prepStroke = 'serve';
      if (st.ball?.p) { vm.contact = [...st.ball.p]; vm.contactT = this.time; }
    }
    p.prep += (prep - p.prep) * (1 - Math.exp(-dt * 12));
    const key = FP[p.prepStroke] || FP.fh;
    if (p.swing) {
      const sk0 = FP[p.swing.kind] || FP.fh;
      // Treffpunkt im Bild: Schlägerkopf liegt im Moment des Schlags auf dem Sehstrahl zum Ball
      p.swing.key ??= { back: sk0.back, hit: this.alignHit(sk0.hit, vm, m), end: sk0.end };
      p.swing.t += dt;
      const sk = p.swing.key;
      const t = p.swing.t;
      if (t < 0.04 && p.swing.from) fpMix(out, p.swing.from, sk.hit, easeIO(t / 0.04));
      else if (t < 0.21) fpArc(out, sk, 0.5 + 0.5 * easeIO((t - 0.04) / 0.17));
      else if (t < 0.58) fpMix(out, sk.end, FP.ready, easeIO((t - 0.21) / 0.37));
      else { fpMix(out, FP.ready, FP.ready, 0); p.swing = null; vm.contact = null; }
    } else if (p.prep > 0.01) {
      const pr = p.prep;
      if (pr < 0.8) fpMix(out, FP.ready, key.back, easeIO(pr / 0.8));
      else fpArc(out, key, ((pr - 0.8) / 0.2) * 0.38);
    } else {
      fpMix(out, FP.ready, FP.ready, 0);
      out.h.y += Math.sin(p.idle * 2.2) * 0.005 + Math.sin(p.phase * 2) * 0.012 * p.run;
      out.h.x += Math.sin(p.phase) * 0.008 * p.run;
    }
    vm.pose = fpCopy(out);
    // Linkshänder: spiegeln
    if (m < 0) { out.h.x *= -1; out.d.x *= -1; out.n.x *= -1; }
    vm.group.position.copy(out.h);
    // Schläger-Basis: y = -Richtung (Kopf liegt bei -y), x = Schlagfläche
    const y = out.d.clone().negate();
    const x = out.n.clone().addScaledVector(y, -out.n.dot(y)).normalize();
    const z = new THREE.Vector3().crossVectors(x, y);
    vm.group.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
    this.aimForearm(vm.arm, vm.fist.root, this.tmp.set(0.26 * m, -0.55, 0.1));

    // freie Hand: hält den Ball, wirft ihn hoch und geht nach dem Schlag aus dem Bild
    const serving = st.serveSide === p.side || tossing;
    vm.freeVis = serving ? 1 : Math.max(0, (vm.freeVis ?? 0) - dt * 3.5);
    const fr = vm.free.root;
    fr.visible = vm.freeArm.visible = vm.freeVis > 0;
    if (fr.visible) {
      if (serving) vm.freeU = tossing ? clamp(p.tossT / 0.35, 0, 1) : 0;
      const u = vm.freeU ?? 0;
      const drop = easeIO(1 - vm.freeVis);
      const pos = V(-m * (0.2 + u * 0.1), -0.36 + easeIO(u) * 0.2 - drop * 0.75, -0.6 - u * 0.16);
      const palmN = V(0.1 * m, 0.95, 0.2 + u * 0.4).normalize();
      const fingerDir = V(0.25 * m, 0.25 + u * 0.6, -0.93).normalize();
      orientHand(fr, -m, palmN, fingerDir);
      fr.position.copy(pos).addScaledVector(palmN, -(0.017 + BALL_VIS)).addScaledVector(fingerDir, -0.05);
      vm.free.hand.setCurl(0.4 - u * 0.25, 0.18);
      this.aimForearm(vm.freeArm, fr, this.tmp.set(-0.26 * m, -0.55, 0.1));
    }
  }

  /** Treffer-Haltung so verschieben, dass der Schlägerkopf auf dem Sehstrahl zum Treffpunkt liegt */
  alignHit(hit, vm, m) {
    const cw = vm.contact;
    if (!cw || this.time - (vm.contactT || 0) > 0.6) return hit;
    const c = this.camera.worldToLocal(new THREE.Vector3(cw[0], cw[1], cw[2]));
    if (c.z > -0.4) return hit;
    c.x *= m;
    c.normalize().multiplyScalar(VM_DIST);
    const h = c.addScaledVector(hit.d, -VM_HEAD);
    h.set(clamp(h.x, -0.7, 0.8), clamp(h.y, -0.8, 0.7), clamp(h.z, -1.2, -0.4));
    return { h, d: hit.d, n: hit.n };
  }

  cheer(kind = 'cheer') { this.world.cheer(kind); }
}

/** Bogen durch den Treffpunkt für die Figuren (wie beim Tischtennis, mit Tennis-Haltungen) */
function arcPoseT(out, k, t) {
  const c = new THREE.Vector3().copy(k.hit.w).multiplyScalar(2).addScaledVector(k.back.w, -0.5).addScaledVector(k.end.w, -0.5);
  const s = 1 - t;
  out.w.copy(k.back.w).multiplyScalar(s * s).addScaledVector(c, 2 * s * t).addScaledVector(k.end.w, t * t);
  const h = t < 0.5 ? t * 2 : (t - 0.5) * 2;
  const [a, b] = t < 0.5 ? [k.back, k.hit] : [k.hit, k.end];
  out.pole.lerpVectors(a.pole, b.pole, h);
  out.n.lerpVectors(a.n, b.n, h);
  out.b.lerpVectors(a.b, b.b, h);
  out.yaw = a.yaw + (b.yaw - a.yaw) * h;
  out.black = false;
  return out;
}
