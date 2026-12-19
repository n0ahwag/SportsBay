// Beachvolleyball am Meer (Three.js): Sandfeld mit blauen Linienbändern (im Sand-Shader gezeichnet, gestochen
// scharf), Netz mit Band, Seitenbändern und rot-weißen Antennen, gepolsterte Pfosten mit Abspannseilen,
// Werbebanden, Tribünen mit Zuschauern, Schiedsrichterpodest, zwei Anzeigetafeln. Fußspuren und Sandwolken.
//
// Ich-Perspektive: beide Hände im Bild (Bagger, Pritschen, Schmettern, Aufschlag mit Hochwurf), die Figur läuft
// von selbst zum Ball und springt beim Angriff. Mitspieler und Gegner in dritter Person: Laufen, Anlauf und
// Sprung, Block am Netz, Hechtbagger, Jubel.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { C, HL, HW, zSign } from './sim.js';
import { getGfx, canvasTexture, seeded } from '../gfx/core.js';
import { Character, lookFor, makeFPHand, orientHand } from '../gfx/avatar.js';
import { buildBeach } from '../gfx/outdoor.js';
import { solveArm } from '../pingpong/scene.js';

const LOOK = { exposure: 1.0, bloom: { strength: 0.16, radius: 0.4, threshold: 1.3 }, vibrance: 0.18, vignette: 0.18, contrast: 1.04 };
const BALL_VIS = 0.112;      // sichtbarer Radius (echt 0,105)
const BALL_MIN_ANG = 0.0085; // aus der Ferne nie kleiner als dieser Sehwinkel
const EYE = 1.66;            // Kamerahöhe in der Ich-Perspektive (etwas über dem Kopf der Figur)
const CAM_BACK = 1.0;        // Kamera etwas hinter dem Körper: der Treffpunkt vor dem Körper bleibt im Bild
const GRAV = 9.81;
const REACH = 1.6;           // so hoch reicht die Hand der Figur im Stand
const HIP = 0.56;
const LINE_W = 0.065;        // Linienband
const DET = { w: 15, l: 25 }; // Fläche der Sand-Detailtextur (Fußspuren, Harkspuren)
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UPV = new THREE.Vector3(0, 1, 0);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const easeIO = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const FONT = 'Fredoka, "Arial Rounded MT Bold", Arial, sans-serif';
const SUN2 = new THREE.Vector2(-0.45, -0.64).normalize(); // Sonnenrichtung am Boden (wie in outdoor.js)

// ---------- Texturen ----------

function netTexture() {
  // eine Masche (10 cm), wird über das Netz gekachelt
  const t = canvasTexture(64, 64, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.strokeStyle = 'rgba(255,255,255,1)';
    g.lineWidth = 4;
    g.strokeRect(0, 0, w, h);
  }, { repeat: [1, 1] });
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

/** Netzband oben: dunkelblau mit Schriftzug (die Leinwand ist breit, die Schrift wird passend gestaucht) */
function bandTexture() {
  return canvasTexture(2048, 64, (g, w, h) => {
    g.fillStyle = '#16325c'; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,255,255,0.9)';
    g.fillRect(0, 0, w, 4); g.fillRect(0, h - 4, w, 4);
    const sx = (h / w) / (0.075 / C.netW); // Bandbreite 7,5 cm über die ganze Netzbreite
    g.save();
    g.scale(1 / sx, 1);
    g.font = `700 44px ${FONT}`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let i = 0; i < 5; i++) {
      g.fillStyle = i % 2 ? '#ffb703' : '#ffffff';
      g.fillText('SPORTSBAY', ((i + 0.5) * w / 5) * sx, h / 2 + 2);
    }
    g.restore();
  });
}

function antennaTexture() {
  return canvasTexture(16, 256, (g, w, h) => {
    const n = 18;
    for (let i = 0; i < n; i++) {
      g.fillStyle = i % 2 ? '#ffffff' : '#e63946';
      g.fillRect(0, (i * h) / n, w, h / n + 1);
    }
  });
}

function padTexture() {
  return canvasTexture(256, 512, (g, w, h) => {
    g.fillStyle = '#ff7a45'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#16325c';
    g.fillRect(0, h * 0.08, w, h * 0.1);
    g.fillRect(0, h * 0.82, w, h * 0.1);
    g.fillStyle = 'rgba(255,255,255,0.9)';
    g.fillRect(0, h * 0.2, w, 8); g.fillRect(0, h * 0.79, w, 8);
    g.save();
    g.translate(w / 2, h / 2);
    g.rotate(-Math.PI / 2);
    g.font = `700 54px ${FONT}`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#ffffff';
    g.fillText('SPORTSBAY', 0, 4);
    g.restore();
  });
}

const BANNERS = [
  { bg: '#16325c', fg: '#ffffff', ac: '#ffb703', text: 'SPORTSBAY' },
  { bg: '#0f8b8d', fg: '#ffffff', ac: '#ffe066', text: 'BEACH VOLLEY' },
  { bg: '#ff7a45', fg: '#ffffff', ac: '#16325c', text: 'SONNE · SAND · SPIEL' },
  { bg: '#ef476f', fg: '#ffffff', ac: '#ffe066', text: 'SPORTSBAY' },
];
function bannerTexture(b) {
  return canvasTexture(1024, 160, (g, w, h) => {
    g.fillStyle = b.bg; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,255,255,0.08)';
    for (let x = -h; x < w; x += 56) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + 28, h); g.lineTo(x + 28 + h, 0); g.lineTo(x + h, 0); g.fill(); }
    // kleiner Ball statt Sonne
    const cx = 92, cy = h / 2, r = 46;
    g.fillStyle = '#ffffff';
    g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
    g.strokeStyle = b.ac; g.lineWidth = 9;
    for (const a of [0.3, 2.4, 4.5]) { g.beginPath(); g.arc(cx + Math.cos(a) * r * 0.9, cy + Math.sin(a) * r * 0.9, r * 0.9, a + 2.2, a + 4.1); g.stroke(); }
    g.font = `700 ${b.text.length > 12 ? 68 : 86}px ${FONT}`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = b.fg;
    g.fillText(b.text, w / 2 + 50, h / 2 + 4);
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

/** Abdruck des Balls im Sand: dunkle Mulde mit hellem Rand */
function craterTexture() {
  return canvasTexture(128, 128, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2);
    gr.addColorStop(0, 'rgba(80,55,30,0.55)');
    gr.addColorStop(0.45, 'rgba(90,62,34,0.35)');
    gr.addColorStop(0.62, 'rgba(255,248,230,0.45)');
    gr.addColorStop(0.8, 'rgba(255,248,230,0.12)');
    gr.addColorStop(1, 'rgba(255,248,230,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
}

/** Fußabdruck (Spitze zeigt zu -y der Leinwand = Laufrichtung) */
function footTexture() {
  return canvasTexture(64, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,255,255,1)';
    g.filter = 'blur(2px)';
    g.beginPath(); g.ellipse(w * 0.5, h * 0.62, w * 0.25, h * 0.3, 0, 0, Math.PI * 2); g.fill();
    for (let i = 0; i < 5; i++) {
      g.beginPath(); g.arc(w * (0.3 + i * 0.1), h * (0.24 + Math.abs(i - 1.2) * 0.025), w * (i === 0 ? 0.085 : 0.06), 0, Math.PI * 2); g.fill();
    }
  });
}

function puffTexture() {
  return canvasTexture(64, 64, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 1, w / 2, h / 2, w / 2);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.5, 'rgba(255,255,255,0.55)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
}

/**
 * Detailtextur für den Sand rund ums Feld (Grau 128 = neutral): im Feld zertrampelt (Fußspuren und Mulden,
 * Licht von der Sonnenseite), außen frisch geharkt. Weltkoordinaten: Mitte = Platzmitte.
 */
function courtDetail(lite) {
  const W = lite ? 512 : 1024, H = lite ? 854 : 1708;
  return canvasTexture(W, H, (g) => {
    const rnd = seeded(41);
    g.fillStyle = '#808080';
    g.fillRect(0, 0, W, H);
    const sx = W / DET.w, sz = H / DET.l;
    g.setTransform(sx, 0, 0, -sz, W / 2, H / 2); // Welt (x, z) → Leinwand
    const lx = SUN2.x * 0.012, lz = SUN2.y * 0.012;
    // geharkt: feine Rillen außerhalb des Felds, zum Rand der Textur hin ausgeblendet
    for (let z = -DET.l / 2; z < DET.l / 2; z += 0.045) {
      for (let x = -DET.w / 2; x < DET.w / 2; x += 0.5) {
        const inC = Math.abs(x) < HW + 0.6 && Math.abs(z) < HL + 0.6;
        if (inC) continue;
        const edge = Math.min(DET.w / 2 - Math.abs(x), DET.l / 2 - Math.abs(z));
        const a = clamp(edge / 1.6, 0, 1) * 0.09;
        g.fillStyle = `rgba(0,0,0,${a})`;
        g.fillRect(x, z + Math.sin(x * 0.8 + z) * 0.01, 0.52, 0.012);
        g.fillStyle = `rgba(255,255,255,${a * 1.1})`;
        g.fillRect(x, z + 0.016 + Math.sin(x * 0.8 + z) * 0.01, 0.52, 0.01);
      }
    }
    // zertrampelt: Fußabdrücke (paarweise) und ein paar flache Mulden, dichter in den typischen Laufzonen
    const zones = [[0, 5.6, 3.2, 2.4], [0, -5.6, 3.2, 2.4], [0, 1.2, 3.4, 1.0], [0, -1.2, 3.4, 1.0], [0, 3.4, 3.2, 1.6], [0, -3.4, 3.2, 1.6]];
    const prints = lite ? 900 : 1800;
    const dent = (x, z, rot, rx, rz, a) => {
      g.save();
      g.translate(x, z);
      g.rotate(rot);
      g.fillStyle = `rgba(70,45,20,${a})`;
      g.beginPath(); g.ellipse(-lx * 0.6, -lz * 0.6, rx, rz, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = `rgba(255,255,255,${a * 1.1})`;
      g.beginPath(); g.ellipse(lx * 0.8, lz * 0.8, rx * 0.8, rz * 0.8, 0, 0, Math.PI * 2); g.fill();
      g.restore();
    };
    for (let i = 0; i < prints; i++) {
      const zn = zones[i % zones.length];
      const x = clamp(zn[0] + (rnd() + rnd() - 1) * zn[2] * 1.4, -HW - 0.8, HW + 0.8);
      const z = clamp(zn[1] + (rnd() + rnd() - 1) * zn[3] * 1.4, -HL - 0.8, HL + 0.8);
      const rot = rnd(0, Math.PI * 2);
      if (rnd() < 0.05) { dent(x, z, rot, rnd(0.08, 0.18), rnd(0.14, 0.3), 0.035); continue; }
      // ein Fußpaar: Ballen und Ferse
      for (const fs of [-1, 1]) {
        const ox = Math.cos(rot) * fs * 0.1, oz = Math.sin(rot) * fs * 0.1;
        dent(x + ox, z + oz, rot, 0.04, 0.09, 0.05);
      }
    }
    // lose Sandkörnchen
    for (let i = 0; i < (lite ? 3000 : 7000); i++) {
      const x = rnd(-HW - 1, HW + 1), z = rnd(-HL - 1, HL + 1);
      g.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.1)';
      g.fillRect(x, z, 0.025, 0.025);
    }
  }, { linear: true }); // Daten (128 = neutral), keine Farbe
}

/** Sand-Material der Strandwelt um Linien und Detailtextur ergänzen (Linien pro Pixel aus der Weltposition) */
function courtSand(mat, detail) {
  const f = (v) => v.toFixed(4);
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uLine = { value: new THREE.Color('#1f63d8') };
    sh.uniforms.uDetail = { value: detail };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vCourt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vCourt = (modelMatrix * vec4(position, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec3 uLine;
        uniform sampler2D uDetail;
        varying vec2 vCourt;
        float band(float v, float a, float b, float w) { return smoothstep(a - w, a + w, v) - smoothstep(b - w, b + w, v); }
        float upTo(float v, float b, float w) { return 1.0 - smoothstep(b - w, b + w, v); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec2 dUv = vec2(vCourt.x / ${f(DET.w)} + 0.5, vCourt.y / ${f(DET.l)} + 0.5);
        if (dUv.x > 0.0 && dUv.x < 1.0 && dUv.y > 0.0 && dUv.y < 1.0) diffuseColor.rgb *= texture(uDetail, dUv).rgb * 2.0;
        vec2 fw = fwidth(vCourt) * 0.8 + 1e-4;
        float ax = abs(vCourt.x), az = abs(vCourt.y);
        float line = max(band(ax, ${f(HW - LINE_W)}, ${f(HW)}, fw.x) * upTo(az, ${f(HL)}, fw.y), band(az, ${f(HL - LINE_W)}, ${f(HL)}, fw.y) * upTo(ax, ${f(HW)}, fw.x));
        float lum = dot(diffuseColor.rgb, vec3(0.3333));
        diffuseColor.rgb = mix(diffuseColor.rgb, uLine * (0.8 + 0.3 * lum), line);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = mix(roughnessFactor, 0.5, line);');
  };
  mat.customProgramCacheKey = () => 'vbSand';
  mat.needsUpdate = true;
}

/** Volleyball: 18 Felder (6 Gruppen zu je 3 Streifen wie bei einem Würfel), Farben pro Gruppe, dunkle Nähte */
function ballMaterial() {
  const m = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.46, clearcoat: 0.35, clearcoatRoughness: 0.45, sheen: 0.25, sheenRoughness: 0.6, emissive: '#ffffff', emissiveIntensity: 0.04 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uC1 = { value: new THREE.Color('#ffc61a') };
    sh.uniforms.uC2 = { value: new THREE.Color('#1d5fd6') };
    sh.uniforms.uC3 = { value: new THREE.Color('#ffc61a') };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObj;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vObj = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vObj;
        uniform vec3 uC1, uC2, uC3;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec3 bn = normalize(vObj);
        vec3 ba = abs(bn);
        float su; vec3 pc; float edge;
        if (ba.x >= ba.y && ba.x >= ba.z) { su = atan(bn.y, ba.x); pc = uC1; edge = min(ba.x - ba.y, ba.x - ba.z); }
        else if (ba.y >= ba.z) { su = atan(bn.z, ba.y); pc = uC2; edge = min(ba.y - ba.x, ba.y - ba.z); }
        else { su = atan(bn.x, ba.z); pc = uC3; edge = min(ba.z - ba.x, ba.z - ba.y); }
        float sk = abs(su / (PI * 0.25));
        vec3 pcol = sk < 0.3333 ? pc : vec3(0.97, 0.97, 0.95);
        float sw = fwidth(sk) * 1.3 + 0.018;
        float seam = 1.0 - smoothstep(0.0, sw, abs(sk - 0.3333));
        float ew = fwidth(edge) * 1.3 + 0.008;
        seam = max(seam, 1.0 - smoothstep(0.0, ew, edge));
        pcol = mix(pcol, pcol * 0.42, seam);
        diffuseColor.rgb *= pcol;`);
  };
  m.customProgramCacheKey = () => 'volleyBall';
  return m;
}

function numberTexture(n) {
  return canvasTexture(128, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.font = `700 112px ${FONT}`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 10; g.strokeStyle = 'rgba(10,20,40,0.55)';
    g.strokeText(String(n), w / 2, h / 2 + 8);
    g.fillStyle = '#ffffff';
    g.fillText(String(n), w / 2, h / 2 + 8);
  });
}

const numTex = {};
const numGeo = {};
/** Rückennummer und Brustnummer (gebogenes Stück, passend zum Oberkörper), Schirmmütze für Platz 2 */
function dress(char, slot) {
  const n = slot + 1;
  numTex[n] ??= numberTexture(n);
  const mat = new THREE.MeshStandardMaterial({ map: numTex[n], transparent: true, roughness: 0.75, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  const patch = (key, theta, len, y, h) => {
    numGeo[key] ??= (() => {
      const g = new THREE.CylinderGeometry(0.1725, 0.1725, h, 20, 1, true, theta - len / 2, len);
      g.scale(1, 1, 0.8);
      return g;
    })();
    const m = new THREE.Mesh(numGeo[key], mat);
    m.position.y = y;
    m.renderOrder = 1;
    char.torso.add(m);
  };
  patch('back', 0, 1.3, 0.9, 0.2);
  patch('front', Math.PI - 0.3, 0.6, 0.93, 0.09);
  if (slot === 1) {
    const vm = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.5 });
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.186, 0.016, 10, 40), vm);
    band.rotation.x = Math.PI / 2;
    band.position.y = 0.05;
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.012, 28, 1, false, Math.PI / 2, Math.PI), vm);
    brim.scale.set(1.15, 1, 0.9);
    brim.position.set(0, 0.035, -0.16);
    brim.rotation.x = 0.16;
    char.head.add(band, brim);
  }
}

// ---------- Haltungen der Figuren (dritte Person) ----------
// Körperkoordinaten eines Rechtshänders (Blick nach -z): H = Schlagarm (rechts), O = anderer Arm (fehlt er,
// wird H gespiegelt). w: Handgelenk, p: Ellbogenrichtung, n: Handfläche, lean: Vorbeugen, yaw: Oberkörper,
// c: Ballmitte im Treffmoment (zum Ausrichten auf den echten Ball).
const v3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const mirrorV = (v) => new THREE.Vector3(-v.x, v.y, v.z);
function armKey(a) { return { w: v3(a.w), p: v3(a.p).normalize(), n: v3(a.n).normalize() }; }
function mirrorArm(k) { return { w: mirrorV(k.w), p: mirrorV(k.p), n: mirrorV(k.n) }; }
function key3(d) {
  const H = armKey(d.H);
  return { H, O: d.O ? armKey(d.O) : mirrorArm(H), lean: d.lean ?? 0, yaw: d.yaw ?? 0, c: d.c ? v3(d.c) : null };
}
const K3 = {
  ready: key3({ H: { w: [0.2, 0.8, -0.25], p: [0.7, -0.6, 0.4], n: [-0.8, 0.2, -0.5] }, lean: 0.22 }),
  platform: key3({ H: { w: [0.03, 0.75, -0.25], p: [1, -0.3, 0.3], n: [-0.6, 0.75, -0.25] }, lean: 0.4, c: [0, 0.93, -0.2] }),
  platUp: key3({ H: { w: [0.03, 0.88, -0.33], p: [1, -0.3, 0.3], n: [-0.6, 0.75, -0.3] }, lean: 0.16 }),
  setPre: key3({ H: { w: [0.1, 1.43, -0.16], p: [1, -0.4, 0.2], n: [-0.35, 0.7, -0.6] }, lean: -0.04, c: [0, 1.58, -0.24] }),
  setEnd: key3({ H: { w: [0.08, 1.53, -0.24], p: [1, -0.2, 0.2], n: [-0.2, 0.5, -0.85] }, lean: -0.1 }),
  back: key3({ H: { w: [0.2, 0.74, 0.26], p: [0.3, 0, -1], n: [-1, 0, 0] }, lean: 0.42 }),
  cock: key3({ H: { w: [0.26, 1.4, 0.1], p: [1, 0.5, 0.6], n: [-0.2, 0.2, -1] }, O: { w: [-0.1, 1.5, -0.2], p: [-1, -0.3, 0.2], n: [0.3, 0.3, -0.9] }, lean: -0.18, yaw: -0.4 }),
  hit: key3({ H: { w: [0.12, 1.5, -0.2], p: [1, 0, 0.4], n: [0, 0.25, -1] }, O: { w: [-0.18, 0.95, -0.22], p: [-1, -0.6, 0.2], n: [0.8, 0.3, -0.3] }, yaw: 0.1, c: [0.12, 1.62, -0.3] }),
  end: key3({ H: { w: [-0.06, 0.86, -0.28], p: [1, -0.6, 0.2], n: [0.3, -0.3, -0.9] }, O: { w: [-0.22, 0.85, -0.05], p: [-1, -0.5, 0.3], n: [1, 0, 0] }, lean: 0.32, yaw: 0.35 }),
  hold: key3({ H: { w: [0.22, 0.85, -0.1], p: [0.7, -0.7, 0.3], n: [-1, 0, -0.2] }, O: { w: [-0.05, 0.98, -0.3], p: [-1, -1, 0.3], n: [0, 1, 0] }, lean: 0.08 }),
  toss: key3({ H: { w: [0.26, 1.4, 0.1], p: [1, 0.5, 0.6], n: [-0.2, 0.2, -1] }, O: { w: [-0.1, 1.52, -0.18], p: [-1, -0.2, 0.2], n: [0, 0.6, -0.8] }, lean: -0.05, yaw: -0.3 }),
  block: key3({ H: { w: [0.12, 1.53, -0.1], p: [1, 0, 0.3], n: [0, 0, -1] }, lean: -0.02 }),
  dive: key3({ H: { w: [0.1, 1.52, -0.12], p: [1, -0.3, 0.3], n: [-0.6, 0.6, -0.5] } }),
};
const p3New = () => ({ H: { w: V(), p: V(), n: V() }, O: { w: V(), p: V(), n: V() }, lean: 0, yaw: 0, c: null });
function p3Copy(out, k) {
  for (const r of ['H', 'O']) { out[r].w.copy(k[r].w); out[r].p.copy(k[r].p); out[r].n.copy(k[r].n); }
  out.lean = k.lean; out.yaw = k.yaw; out.c = k.c;
  return out;
}
function p3Mix(out, a, b, t) {
  for (const r of ['H', 'O']) {
    out[r].w.lerpVectors(a[r].w, b[r].w, t);
    out[r].p.lerpVectors(a[r].p, b[r].p, t);
    out[r].n.lerpVectors(a[r].n, b[r].n, t);
  }
  out.lean = lerp(a.lean, b.lean, t);
  out.yaw = lerp(a.yaw, b.yaw, t);
  return out;
}

// ---------- Hände in der Ich-Perspektive ----------
// Kamera-Koordinaten eines Rechtshänders: h Handgelenk, n Handfläche, f Fingerrichtung; c: Fingerkrümmung;
// sh: Schulterpunkt (dorthin zeigt der Unterarm).
function handKey(a) { return { h: v3(a.h), n: v3(a.n).normalize(), f: v3(a.f).normalize() }; }
function mirrorHand(k) { return { h: mirrorV(k.h), n: mirrorV(k.n), f: mirrorV(k.f) }; }
function keyF(d) {
  const H = handKey(d.H);
  return { H, O: d.O ? handKey(d.O) : mirrorHand(H), c: d.c ?? 0.35, sh: v3(d.sh || [0.25, -0.58, 0.08]) };
}
const KF = {};
KF.ready = keyF({ H: { h: [0.27, -0.5, -0.6], n: [-0.6, 0.7, -0.35], f: [-0.15, 0.35, -0.92] }, c: 0.35 });
KF.plat = keyF({ H: { h: [0.036, -0.365, -0.63], n: [-0.75, 0.62, 0.2], f: [-0.22, -0.8, -0.55] }, O: { h: [-0.036, -0.38, -0.62], n: [0.75, 0.62, 0.2], f: [0.22, -0.8, -0.55] }, c: 0.5, sh: [0.2, -0.66, 0.05] });
KF.platUp = keyF({ H: { h: [0.036, -0.24, -0.69], n: [-0.75, 0.62, 0.05], f: [-0.22, -0.6, -0.77] }, O: { h: [-0.036, -0.255, -0.68], n: [0.75, 0.62, 0.05], f: [0.22, -0.6, -0.77] }, c: 0.5, sh: [0.2, -0.66, 0.05] });
KF.set = keyF({ H: { h: [0.11, 0.0, -0.46], n: [-0.45, 0.35, -0.82], f: [-0.3, 0.95, 0.05] }, c: 0.22, sh: [0.24, -0.5, 0.06] });
KF.setEnd = keyF({ H: { h: [0.1, 0.2, -0.62], n: [-0.25, 0.3, -0.92], f: [-0.15, 0.9, -0.4] }, c: 0.2, sh: [0.24, -0.5, 0.06] });
KF.back = keyF({ H: { h: [0.36, 0.16, -0.12], n: [-0.3, 0.2, -0.93], f: [0.15, 1, 0.25] }, O: { h: [-0.17, 0.12, -0.56], n: [0.3, 0.1, -0.95], f: [0.05, 1, -0.2] }, c: 0.15 });
KF.hit = keyF({ H: { h: [0.1, 0.06, -0.6], n: [0, -0.1, -1], f: [-0.05, 1, -0.3] }, O: { h: [-0.27, -0.38, -0.42], n: [0.6, 0.6, -0.4], f: [0.1, 0.3, -0.95] }, c: 0.05 });
KF.end = keyF({ H: { h: [-0.12, -0.5, -0.5], n: [0.3, -0.3, -0.9], f: [-0.25, -0.7, -0.65] }, O: { h: [-0.3, -0.52, -0.4], n: [0.6, 0.6, -0.4], f: [0.1, 0.2, -0.97] }, c: 0.3 });
KF.hold = keyF({ H: { h: [0.27, -0.5, -0.6], n: [-0.6, 0.7, -0.35], f: [-0.15, 0.35, -0.92] }, O: { h: [-0.2, -0.36, -0.82], n: [0.1, 0.95, 0.25], f: [0.25, 0.25, -0.93] }, c: 0.4 });
KF.toss = keyF({ H: { h: [0.36, 0.16, -0.12], n: [-0.3, 0.2, -0.93], f: [0.15, 1, 0.25] }, O: { h: [-0.17, -0.06, -0.78], n: [0.1, 0.8, 0.55], f: [0.2, 0.85, -0.5] }, c: 0.25 });
KF.cheer = keyF({ H: { h: [0.26, 0.1, -0.5], n: [-0.3, 0.1, -0.95], f: [0.1, 1, 0.1] }, c: 0.95, sh: [0.25, -0.5, 0.08] });
KF.dive = keyF({ H: { h: [0.05, -0.33, -0.78], n: [-0.7, 0.7, 0], f: [-0.3, -0.3, -0.9] }, c: 0.45, sh: [0.2, -0.66, 0.05] });
const kfNew = () => ({ H: { h: V(), n: V(), f: V() }, O: { h: V(), n: V(), f: V() }, c: 0.35, sh: V() });
function kfCopy(out, k) {
  for (const r of ['H', 'O']) { out[r].h.copy(k[r].h); out[r].n.copy(k[r].n); out[r].f.copy(k[r].f); }
  out.c = k.c; out.sh.copy(k.sh);
  return out;
}
function kfMix(out, a, b, t) {
  for (const r of ['H', 'O']) {
    out[r].h.lerpVectors(a[r].h, b[r].h, t);
    out[r].n.lerpVectors(a[r].n, b[r].n, t).normalize();
    out[r].f.lerpVectors(a[r].f, b[r].f, t).normalize();
  }
  out.c = lerp(a.c, b.c, t);
  out.sh.lerpVectors(a.sh, b.sh, t);
  return out;
}
/** Schlagbogen h → e über den Treffpunkt k (quadratisch durch k bei t = 0,5) */
function kfArc(out, a, b, t) {
  kfMix(out, a, b, t);
  const bulge = 4 * t * (1 - t) * 0.08; // Hand schwingt etwas nach vorn
  out.H.h.z -= bulge;
  return out;
}

// ---------- Szene ----------

export class VolleyScene {
  constructor(container) {
    this.gfx = getGfx(container);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.03, 1500);
    this.camera.position.set(0, EYE, HL + 2.5);
    this.scene.add(this.camera); // Kamera im Szenengraph: die eigenen Hände hängen an ihr
    this.active = true;
    this.view = 'single';
    this.camKey = 'A0';
    this.camSign = 1;
    this.time = 0;
    this.tmp = V();
    this.tmp2 = V();
    this.lite = this.gfx.tier === 'low';

    const spect = [];
    const rnd = seeded(29);
    const count = this.lite ? 8 : 18;
    for (let i = 0; i < count; i++) {
      const s = i % 2 ? 1 : -1;
      const row = Math.floor(rnd(0, 3));
      const x = C.sandX + 1.45 + row * 0.9;
      const z = -12 + (24 * (Math.floor(i / 2) + rnd(0.15, 0.85))) / Math.ceil(count / 2);
      spect.push([s * x, z, s > 0 ? Math.PI / 2 : -Math.PI / 2, 0.45 * (row + 1)]);
    }
    this.world = buildBeach(this.scene, this.gfx, {
      center: [0, 0], R0: 46, R1: 64, seed: 31,
      shadow: { x: 14, z: 17, cx: 0, cz: 0 },
      palms: [[-19, -15, 7.2, 1], [19, -13, 6.6, -1], [-19.5, 5, 6.4, 1], [20, 8, 7.4, -1], [-18, 22, 6.8, 1], [18.5, 23.5, 6.2, -1],
        [-14, -26, 7.8, 1], [13, -27, 6.9, -1], [-24, -3, 6.1, 1], [25, -2, 6.6, -1], [-28, 15, 7.2, 1], [29, -18, 7.6, -1]],
      umbrellas: [[-22, 12, '#ff6b6b', '#ffffff'], [22.5, 15, '#2bb3b1', '#ffffff'], [-22.5, -19, '#ffd166', '#ff6b6b'], [23.5, -9, '#7b8cff', '#ffffff']],
      chairs: [[-23, 14, 0.4, '#ff6b6b'], [24, 13, -0.6, '#2bb3b1']],
      tower: [-26, -28, 0.6],
      balls: [[21, 19]],
      spectators: spect.map(([x, z, ry]) => [x, z, ry]),
    });
    spect.forEach(([, , , y], i) => { const c = this.world.spectators[i]; if (c) { c.root.position.y = y; c.baseY = y; } });

    courtSand(this.world.sand.material, courtDetail(this.lite));
    this.buildNet();
    this.buildBands();
    this.buildStands();
    this.buildReferee();
    this.buildBoards();
    this.buildBall();
    this.buildSandFx();
    this.ath = {};
    this.boardKey = '';
  }

  get canvas() { return this.gfx.canvas; }
  resize() {}
  setActive(on) { this.active = on; }

  onResize(w, h) {
    this.camera.fov = this.view === 'duo' ? (w / h < 1 ? 78 : 50) : (w / h < 1 ? 76 : 62);
  }

  // ---------- Aufbau ----------

  buildNet() {
    const NW = C.netW, top = C.netH, bot = C.netH - C.netDepth;
    // Netz (verformbar, wenn der Ball hineinfliegt)
    const nx = 86, ny = 10;
    const geo = new THREE.PlaneGeometry(NW, C.netDepth - 0.09, nx, ny);
    geo.translate(0, (top - 0.075 + bot + 0.05) / 2, 0);
    const pos = geo.attributes.position, uv = geo.attributes.uv;
    for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / 0.1, pos.getY(i) / 0.1);
    this.netBase = Float32Array.from(pos.array);
    const net = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: '#15191f', alphaMap: netTexture(), transparent: true, side: THREE.DoubleSide, depthWrite: false, roughness: 0.9 }));
    net.renderOrder = 1;
    this.scene.add(net);
    this.net = net;
    this.netShake = null;
    // Band oben (mit Schriftzug), Band unten, Seitenbänder
    const bandMat = new THREE.MeshStandardMaterial({ map: bandTexture(), roughness: 0.55 });
    const plain = new THREE.MeshStandardMaterial({ color: '#16325c', roughness: 0.6 });
    const topBand = new THREE.Mesh(new THREE.BoxGeometry(NW, 0.075, 0.012), [plain, plain, plain, plain, bandMat, bandMat]);
    topBand.position.set(0, top - 0.0375, 0);
    topBand.castShadow = true;
    const botBand = new THREE.Mesh(new THREE.BoxGeometry(NW, 0.05, 0.01), plain);
    botBand.position.set(0, bot + 0.025, 0);
    this.scene.add(topBand, botBand);
    const white = new THREE.MeshStandardMaterial({ color: '#f7f8fa', roughness: 0.55 });
    for (const s of [-1, 1]) {
      const side = new THREE.Mesh(new THREE.BoxGeometry(0.05, C.netDepth, 0.014), white);
      side.position.set(s * (HW + 0.025), bot + C.netDepth / 2, 0);
      this.scene.add(side);
      // Antenne: 1,8 m, ragt 0,8 m übers Netz
      const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 1.8, 10), new THREE.MeshStandardMaterial({ map: antennaTexture(), roughness: 0.4 }));
      ant.position.set(s * (HW + 0.05), top + C.antH - 0.9, 0.012);
      ant.castShadow = true;
      this.scene.add(ant);
    }
    // Pfosten mit Polster, Seile zu den Pfosten und Abspannseile
    const postMat = new THREE.MeshPhysicalMaterial({ color: '#d7dde5', roughness: 0.3, metalness: 0.6, clearcoat: 0.5 });
    const padMat = new THREE.MeshStandardMaterial({ map: padTexture(), roughness: 0.65 });
    const rope = new THREE.MeshStandardMaterial({ color: '#e9e4d6', roughness: 0.8 });
    const cyl = (a, b, r, mat) => {
      const d = b.clone().sub(a);
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, d.length(), 6), mat);
      m.position.copy(a).addScaledVector(d, 0.5);
      m.quaternion.setFromUnitVectors(UPV, d.normalize());
      return m;
    };
    for (const s of [-1, 1]) {
      const x = s * C.postX;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 2.55, 18), postMat);
      post.position.set(x, 1.275, 0);
      post.castShadow = true;
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 1.9, 24), s > 0 ? padMat.clone() : padMat);
      pad.position.set(x, 0.95, 0);
      pad.castShadow = true;
      pad.rotation.y = s > 0 ? Math.PI : 0;
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.055, 14, 10), postMat);
      cap.position.set(x, 2.56, 0);
      this.scene.add(post, pad, cap);
      if (s > 0) { post.material = postMat.clone(); cap.material = post.material; this.nearPost = [post, pad, cap]; }
      this.scene.add(cyl(V(s * NW / 2, top - 0.035, 0), V(x, top - 0.035, 0), 0.005, rope));
      this.scene.add(cyl(V(s * NW / 2, bot + 0.02, 0), V(x, bot + 0.02, 0), 0.005, rope));
      for (const dz of [-0.9, 0.9]) {
        const end = V(s * (C.postX + 1.7), 0.02, dz);
        this.scene.add(cyl(V(x, 2.45, 0), end, 0.006, rope));
        const peg = new THREE.Mesh(new RoundedBoxGeometry(0.12, 0.06, 0.12, 2, 0.02), plain);
        peg.position.copy(end);
        this.scene.add(peg);
      }
    }
  }

  buildBands() {
    const tex = BANNERS.map(bannerTexture);
    const body = new THREE.MeshStandardMaterial({ color: '#13294b', roughness: 0.6 });
    const mats = tex.map((t) => new THREE.MeshStandardMaterial({ map: t, roughness: 0.55 }));
    let k = 0;
    const panel = (len, x, z, ry) => {
      const g = new THREE.Group();
      const b = new THREE.Mesh(new RoundedBoxGeometry(len, 0.86, 0.12, 2, 0.03), body);
      b.position.y = 0.43;
      b.castShadow = true;
      const f = new THREE.Mesh(new THREE.PlaneGeometry(len - 0.1, 0.72), mats[k++ % mats.length]);
      f.position.set(0, 0.44, 0.062);
      g.add(b, f);
      g.position.set(x, 0, z);
      g.rotation.y = ry;
      this.scene.add(g);
    };
    const BX = C.sandX + 0.4, BZ = C.sandZ + 0.4;
    for (const s of [-1, 1]) {
      const n = 4, len = (2 * BX) / n;
      for (let i = 0; i < n; i++) panel(len - 0.06, -BX + len * (i + 0.5), s * BZ, s > 0 ? Math.PI : 0);
    }
    // seitlich, mit Lücke am Netz (Schiedsrichter)
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const z0 = 2.2, z1 = BZ, n = 3, len = (z1 - z0) / n;
        for (let i = 0; i < n; i++) panel(len - 0.06, sx * BX, sz * (z0 + len * (i + 0.5)), sx > 0 ? -Math.PI / 2 : Math.PI / 2);
      }
    }
  }

  buildStands() {
    const conc = new THREE.MeshStandardMaterial({ color: '#f1ece2', roughness: 0.85 });
    const len = 26;
    const seatCols = ['#2e86de', '#ff9f43', '#10ac84'];
    const seatGeo = new RoundedBoxGeometry(0.42, 0.08, 0.36, 2, 0.03);
    const perRow = Math.floor(len / 0.55);
    const seats = new THREE.InstancedMesh(seatGeo, new THREE.MeshStandardMaterial({ roughness: 0.5 }), perRow * 6);
    const m4 = new THREE.Matrix4(), col = new THREE.Color();
    let n = 0;
    for (const s of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        const h = 0.45 * (i + 1);
        const x = s * (C.sandX + 1.0 + i * 0.9 + 0.45);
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

  buildReferee() {
    const x = -(C.postX + 0.8);
    const white = new THREE.MeshPhysicalMaterial({ color: '#f4f4f0', roughness: 0.35, metalness: 0.25, clearcoat: 0.4 });
    const g = new THREE.Group();
    const H = 1.25;
    for (const [dx, dz] of [[-0.3, -0.32], [0.3, -0.32], [-0.3, 0.32], [0.3, 0.32]]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, H, 10), white);
      leg.position.set(dx, H / 2, dz);
      leg.castShadow = true;
      g.add(leg);
    }
    for (let i = 1; i < 5; i++) {
      const rung = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.64, 8), white);
      rung.rotation.x = Math.PI / 2;
      rung.position.set(-0.3, i * 0.25, 0);
      g.add(rung);
    }
    const deck = new THREE.Mesh(new RoundedBoxGeometry(0.78, 0.06, 0.82, 2, 0.02), new THREE.MeshStandardMaterial({ color: '#16325c', roughness: 0.6 }));
    deck.position.y = H;
    deck.castShadow = true;
    g.add(deck);
    // Geländer
    for (const dz of [-0.38, 0.38]) {
      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.72, 8), white);
      rail.rotation.z = Math.PI / 2;
      rail.position.set(0, H + 0.62, dz);
      g.add(rail);
      for (const dx of [-0.36, 0.36]) {
        const p = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.62, 8), white);
        p.position.set(dx, H + 0.31, dz);
        g.add(p);
      }
    }
    const front = new THREE.Mesh(new RoundedBoxGeometry(0.06, 0.42, 0.8, 2, 0.02), new THREE.MeshStandardMaterial({ map: bannerTexture(BANNERS[0]), roughness: 0.55 }));
    front.position.set(0.37, H + 0.32, 0);
    g.add(front);
    g.position.set(x, 0, 0);
    this.scene.add(g);
    const ref = new Character(lookFor({ name: 'Schiri', color: '#16325c' }));
    ref.root.position.set(x - 0.05, H + 0.03, 0);
    ref.root.rotation.y = -Math.PI / 2;
    ref.baseY = H + 0.03;
    this.scene.add(ref.root);
    this.referee = ref;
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
      g.position.set(s * 5.2, 0, s * (C.sandZ + 3.4));
      g.rotation.y = s > 0 ? Math.PI : 0;
      this.scene.add(g);
      this.boards[s > 0 ? 'A' : 'B'] = g;
    }
    this.setBoard({ players: [], call: '' });
  }

  /** Anzeigetafeln: { players: [{ name, color, pts, srv }], call, target } */
  setBoard(d) {
    const key = JSON.stringify(d);
    if (key === this.boardKey) return;
    this.boardKey = key;
    const g = this.boardCanvas.getContext('2d');
    const w = this.boardCanvas.width, h = this.boardCanvas.height;
    const bg = g.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#0d1b33'); bg.addColorStop(1, '#122a4d');
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.font = `700 46px ${FONT}`;
    g.textBaseline = 'middle';
    g.fillStyle = '#ffb703';
    g.textAlign = 'left';
    g.fillText('SPORTSBAY BEACH VOLLEY', 40, 56);
    g.textAlign = 'right';
    g.fillStyle = '#9fb3d1';
    if (d.target) g.fillText(`BIS ${d.target}`, 984, 56);
    (d.players || []).forEach((p, i) => {
      const y = 170 + i * 130;
      g.fillStyle = 'rgba(255,255,255,0.06)';
      g.fillRect(24, y - 56, w - 48, 112);
      g.fillStyle = p.color;
      g.fillRect(24, y - 56, 14, 112);
      if (p.srv) {
        g.fillStyle = '#ffffff'; g.beginPath(); g.arc(80, y, 20, 0, Math.PI * 2); g.fill();
        g.strokeStyle = '#ffc61a'; g.lineWidth = 6; g.beginPath(); g.arc(80, y, 13, 0.4, 2.6); g.stroke();
        g.strokeStyle = '#1d5fd6'; g.beginPath(); g.arc(80, y, 13, 3.5, 5.7); g.stroke();
      }
      g.fillStyle = '#ffffff';
      g.textAlign = 'left';
      g.font = `700 64px ${FONT}`;
      let name = String(p.name || '').toUpperCase();
      while (g.measureText(name).width > 640 && name.length > 3) name = name.slice(0, -1);
      g.fillText(name, 120, y + 4);
      g.textAlign = 'right';
      g.fillStyle = '#7dff8a';
      g.font = `700 96px ${FONT}`;
      g.fillText(String(p.pts), 984, y + 6);
    });
    g.textAlign = 'center';
    g.fillStyle = '#cfe0ff';
    g.font = `600 40px ${FONT}`;
    g.fillText(d.call || '', w / 2, h - 36);
    this.boardTex.needsUpdate = true;
  }

  buildBall() {
    this.ballMat = ballMaterial();
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(BALL_VIS, 48, 32), this.ballMat);
    this.ball.castShadow = true;
    this.scene.add(this.ball);
    this.ballShadow = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.42), new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false }));
    this.ballShadow.rotation.x = -Math.PI / 2;
    this.ballShadow.renderOrder = 2;
    this.scene.add(this.ballShadow);
    // Leuchtring, wenn der Ball schlagbereit ist
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.15, 0.185, 56),
      new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    this.ring.renderOrder = 3;
    this.scene.add(this.ring);
    // Spur
    this.trail = [];
    const trailMat = new THREE.MeshBasicMaterial({ color: '#fff4c2', transparent: true, opacity: 0.3, depthWrite: false });
    for (let i = 0; i < 8; i++) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(BALL_VIS * (0.42 - i * 0.04), 12, 8), trailMat.clone());
      m.visible = false;
      this.scene.add(m);
      this.trail.push(m);
    }
    this.trailPts = [];
    this.ballQ = new THREE.Quaternion();
  }

  buildSandFx() {
    // Mulden, wo der Ball aufkommt
    const ct = craterTexture();
    this.marks = [];
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.62), new THREE.MeshLambertMaterial({ map: ct, transparent: true, depthWrite: false, opacity: 0, polygonOffset: true, polygonOffsetFactor: -2 }));
      m.rotation.x = -Math.PI / 2;
      m.visible = false;
      m.renderOrder = 1;
      m.receiveShadow = true;
      this.scene.add(m);
      this.marks.push({ m, t: 99 });
    }
    this.markIdx = 0;
    // Sandwolke beim Aufprall
    const pt = puffTexture();
    this.puffs = [];
    for (let k = 0; k < 2; k++) {
      const n = 22;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
      const pts = new THREE.Points(geo, new THREE.PointsMaterial({ map: pt, color: '#ead6ac', size: 0.11, transparent: true, opacity: 0, depthWrite: false }));
      pts.visible = false;
      pts.frustumCulled = false;
      this.scene.add(pts);
      this.puffs.push({ pts, vel: new Float32Array(n * 3), t: 99, n });
    }
    this.puffIdx = 0;
    // Fußspuren
    const N = this.lite ? 120 : 260;
    const fg = new THREE.PlaneGeometry(0.1, 0.22);
    fg.rotateX(-Math.PI / 2);
    this.feet = new THREE.InstancedMesh(fg, new THREE.MeshLambertMaterial({ color: '#9c7d52', map: footTexture(), transparent: true, opacity: 0.42, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }), N);
    this.feet.receiveShadow = true;
    this.feet.renderOrder = 1;
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < N; i++) this.feet.setMatrixAt(i, zero);
    this.feet.frustumCulled = false;
    this.scene.add(this.feet);
    this.feetIdx = 0;
    this.feetN = N;
    this._m4 = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
  }

  /** Abdruck und Sandwolke beim Aufkommen des Balls */
  mark(p) {
    const k = this.marks[this.markIdx++ % this.marks.length];
    k.m.position.set(p[0], 0.006, p[2]);
    k.m.rotation.z = Math.random() * 6;
    k.m.visible = true;
    k.t = 0;
    const pf = this.puffs[this.puffIdx++ % this.puffs.length];
    const pos = pf.pts.geometry.attributes.position;
    const bv = this.ballRef?.v || [0, 0, 0];
    const hx = bv[0] * 0.12, hz = bv[2] * 0.12;
    for (let i = 0; i < pf.n; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.random();
      pos.setXYZ(i, p[0] + Math.cos(a) * 0.08 * r, 0.04, p[2] + Math.sin(a) * 0.08 * r);
      pf.vel[i * 3] = Math.cos(a) * (0.4 + r * 1.1) + hx;
      pf.vel[i * 3 + 1] = 1.0 + Math.random() * 1.8;
      pf.vel[i * 3 + 2] = Math.sin(a) * (0.4 + r * 1.1) + hz;
    }
    pos.needsUpdate = true;
    pf.t = 0;
    pf.pts.visible = true;
  }

  /** Ball im Netz: Netz beult aus und schwingt nach */
  netHit(p) {
    this.netShake = { x: p[0], y: clamp(p[1], C.netH - C.netDepth + 0.1, C.netH - 0.1), t: 0, dir: p[2] >= 0 ? -1 : 1 };
  }

  footprint(x, z, ang) {
    const i = this.feetIdx++ % this.feetN;
    this._q.setFromAxisAngle(UPV, ang);
    this._m4.compose(this.tmp2.set(x, 0.004, z), this._q, this.tmp.set(1, 1, 1));
    this.feet.setMatrixAt(i, this._m4);
    this.feet.instanceMatrix.needsUpdate = true;
  }

  // ---------- Spieler ----------

  /** list: [{ key, side, slot, color, name, hand, human, look }] */
  setPlayers(list) {
    this.disposeVM();
    for (const a of Object.values(this.ath)) a.char.dispose();
    this.ath = {};
    for (const p of list) {
      const look = { ...lookFor({ look: p.look, name: p.name, color: p.color }), barefoot: true };
      const char = new Character(look);
      dress(char, p.slot);
      const s = zSign(p.side);
      const x = (p.slot === 0 ? 1 : -1) * s * 2, z = s * 5.6;
      char.root.position.set(x, 0, z);
      char.root.rotation.y = p.side === 'A' ? 0 : Math.PI;
      this.scene.add(char.root);
      this.ath[p.key] = {
        key: p.key, side: p.side, slot: p.slot, s, char, look, human: !!p.human, m: p.hand === 'L' ? -1 : 1, color: p.color,
        x, z, tx: x, tz: z, vx: 0, vz: 0, run: 0, phase: Math.random() * 6, steps: 0,
        jy: 0, jvy: 0, air: false, land: 0, act: null, dive: null, divedFor: null, tossT: -1,
        idle: Math.random() * 6, yaw: 0, lean: 0.2, byaw: 0, last: null, vm: null, cheer: 0, p3: p3New(), base: p3New(),
      };
    }
  }

  /** 'single': Ich-Perspektive der Figur `key`; 'duo': Fernsehkamera von der Seite (beide Teams spielen hier) */
  setView(v, key = 'A0') {
    this.view = v;
    this.camKey = key;
    const a = this.ath[key];
    this.camSign = a ? a.s : 1;
    this.disposeVM();
    for (const b of Object.values(this.ath)) b.char.root.visible = true;
    this.lookCur = null;
    // Fernsehkamera steht seitlich hinter dem Pfosten: den nahen Pfosten durchsichtig machen
    for (const o of this.nearPost || []) {
      o.material.transparent = v === 'duo';
      o.material.opacity = v === 'duo' ? 0.22 : 1;
      o.material.depthWrite = v !== 'duo';
      o.castShadow = v !== 'duo';
    }
    if (v !== 'single' || !a) return;
    a.char.root.visible = false;
    const mk = (side) => {
      const fp = makeFPHand(a.look, side);
      const arm = new THREE.Group();
      for (const o of fp.root.children.filter((c) => c !== fp.hand.group)) arm.add(o);
      this.camera.add(fp.root, arm);
      return { fp, arm, side };
    };
    a.vm = { hands: { 1: mk(1), [-1]: mk(-1) }, pose: kfCopy(kfNew(), KF.ready), base: kfNew(), out: kfNew(), act: null };
  }

  disposeVM() {
    for (const a of Object.values(this.ath)) {
      if (!a.vm) continue;
      for (const h of Object.values(a.vm.hands)) { h.fp.root.removeFromParent(); h.arm.removeFromParent(); }
      a.vm = null;
    }
  }

  /** Sofort hinstellen (bei größerer Entfernung), sonst hingehen */
  place(key, x, z) {
    const a = this.ath[key];
    if (!a) return;
    a.tx = x; a.tz = z;
    if (Math.hypot(a.x - x, a.z - z) > 3) { a.x = x; a.z = z; a.vx = a.vz = 0; a.dive = null; }
  }

  moveTo(key, x, z) {
    const a = this.ath[key];
    if (!a) return;
    a.tx = x; a.tz = z;
  }

  /**
   * Ballkontakt: kind 'serve' | 'bagger' | 'set' | 'spike' | 'shot' | 'dive' | 'swing', power 0..1.
   * Wird im Moment des Kontakts aufgerufen (der Ball liegt dann am Treffpunkt).
   */
  act(key, kind, power = 0.6) {
    const a = this.ath[key];
    if (!a) return;
    if (kind === 'dive') {
      const pr = this.lastSt?.prep;
      const tp = pr && pr.key === key ? pr.p : this.ballRef?.p;
      this.startDive(a, tp ? tp[0] - a.x : 0, tp ? tp[2] - a.z : -a.s);
      return;
    }
    if (a.char.anim) { a.char.anim = null; a.char.setExpression('smile'); }
    const contact = this.ballRef ? [...this.ballRef.p] : null;
    a.act = { kind, t: 0, power, contact, from: a.vm ? kfCopy(kfNew(), a.vm.pose) : p3Copy(p3New(), a.last || K3.ready), key: null };
    a.tossT = -1;
  }

  /** Aufschlag: Ball wird hochgeworfen */
  toss(key) {
    const a = this.ath[key];
    if (a) { a.tossT = 0; a.act = null; }
  }

  /** Position der Hand, die vor dem Aufschlag den Ball hält */
  handPos(key, out = new THREE.Vector3()) {
    const a = this.ath[key];
    if (!a) return out.set(0, 1.2, HL);
    if (a.vm) {
      this.camera.updateMatrixWorld(true);
      return this.camera.localToWorld(out.set(-a.m * 0.175, -0.22, -0.835));
    }
    a.char.root.updateMatrixWorld(true);
    return a.char.arms[-a.m].hand.getWorldPosition(out).add(this.tmp.set(0, 0.115, 0));
  }

  startDive(a, dx, dz) {
    if (a.dive) return;
    const d = Math.hypot(dx, dz);
    if (d < 0.05) { dx = 0; dz = -a.s; } else { dx /= d; dz /= d; }
    a.dive = { t: 0, dx, dz, dist: clamp(d, 0.5, 1.3) };
    a.act = null;
    if (a.char.anim) a.char.anim = null;
  }

  /** Feiern nach einem Punkt (big: Spielende) */
  celebrate(side, big = false) {
    for (const a of Object.values(this.ath)) {
      if (a.side === side) {
        if (a.vm) a.cheer = a.cheer0 = big ? 2.6 : 1.3;
        else setTimeout(() => { if (!a.act && !a.dive) a.char.play('cheer', big ? 2.6 : 1.3); }, Math.random() * 220);
      } else if (big && !a.vm) a.char.play('sad', 2.4);
    }
  }

  cheer(kind = 'cheer') { this.world.cheer(kind); }

  // ---------- Bild für Bild ----------

  /** Läuft zum Ziel (Tempo passend zur Spielzeit), mit Laufanimation */
  movePlayer(a, dt, rate) {
    const dx = a.tx - a.x, dz = a.tz - a.z;
    const d = Math.hypot(dx, dz);
    const vmax = 7.4 * rate;
    const want = Math.min(vmax, d * 10 * Math.max(0.4, rate));
    const vx = d > 1e-4 ? (dx / d) * want : 0, vz = d > 1e-4 ? (dz / d) * want : 0;
    const k = 1 - Math.exp(-dt * 14);
    a.vx += (vx - a.vx) * k;
    a.vz += (vz - a.vz) * k;
    const sp = Math.hypot(a.vx, a.vz);
    if (sp * dt > d) { a.x = a.tx; a.z = a.tz; } else { a.x += a.vx * dt; a.z += a.vz * dt; }
    a.run += (clamp(sp / (4.5 * Math.max(0.4, rate)), 0, 1) - a.run) * k;
    const before = Math.floor(a.phase / Math.PI);
    a.phase += dt * (4 + (sp / Math.max(0.4, rate)) * 1.6) * Math.max(0.4, rate);
    // Fußspuren bei jedem Schritt
    if (Math.floor(a.phase / Math.PI) !== before && a.run > 0.25 && !a.air) {
      a.steps++;
      const ang = Math.atan2(-a.vx, -a.vz);
      const fs = a.steps % 2 ? 1 : -1;
      this.footprint(a.x + Math.cos(ang) * fs * 0.09, a.z - Math.sin(ang) * fs * 0.09, ang);
    }
  }

  stepJump(a, dtg, st) {
    let crouch = 0;
    if (!a.air && !a.dive && a.land <= 0.05) {
      const pr = st.prep && st.prep.key === a.key ? st.prep : null;
      if (pr && pr.kind === 'attack' && !pr.low && pr.reach !== false && !a.act) {
        const H = clamp(pr.p[1] - REACH, 0, 0.95);
        const tUp = Math.sqrt((2 * H) / GRAV);
        // kurz in die Knie gehen, dann abspringen
        if (H > 0.1 && pr.in > tUp) crouch = clamp(1 - (pr.in - tUp) / 0.32, 0, 1);
        if (H > 0.1 && pr.in <= tUp && pr.in > 0.03) this.launch(a, pr.in);
      }
      const bk = st.block && st.block.key === a.key ? st.block : null;
      if (bk && bk.in <= 0.34 && bk.in > 0.03) this.launch(a, bk.in);
      if (st.tossKey === a.key && st.ball && a.tossT > 0.15) {
        const b = st.ball;
        const vy = b.v[1];
        if (vy > -0.5) {
          const A = b.p[1] + (Math.max(0, vy) ** 2) / (2 * GRAV);
          const tHit = Math.max(0, vy) / GRAV + 0.156;
          const H = clamp(A - 0.12 - REACH, 0, 0.8);
          if (H > 0.1 && tHit <= Math.sqrt((2 * H) / GRAV)) this.launch(a, tHit);
        }
      }
    }
    if (a.air) {
      a.jy += a.jvy * dtg - 0.5 * GRAV * dtg * dtg;
      a.jvy -= GRAV * dtg;
      if (a.jy <= 0) { a.jy = 0; a.jvy = 0; a.air = false; a.land = 0.2; }
    }
    if (a.land > 0) a.land -= dtg;
    a.crouch = (a.crouch || 0) + (crouch - (a.crouch || 0)) * (1 - Math.exp(-dtg * (crouch > (a.crouch || 0) ? 14 : 20)));
  }

  launch(a, T) {
    a.air = true;
    a.jvy = GRAV * Math.max(0.12, T);
    a.jy = 0.001;
  }

  /** Neigung beim Hechten (0..1) */
  diveTilt(a) {
    const d = a.dive;
    if (!d) return 0;
    if (d.t < 0.26) return easeIO(d.t / 0.26);
    if (d.t < 0.75) return 1;
    return 1 - easeIO((d.t - 0.75) / 0.45);
  }

  stepDive(a, dtg) {
    const d = a.dive;
    d.t += dtg;
    if (d.t < 0.3) {
      const v = d.dist / 0.3;
      a.x += d.dx * v * dtg;
      a.z += d.dz * v * dtg;
    }
    a.vx = a.vz = 0;
    a.run = Math.max(0, a.run - dtg * 6);
    if (d.t > 1.2) a.dive = null;
  }

  update(dt, st) {
    this.time += dt;
    this.lastSt = st;
    this.ballRef = st.ball;
    const rate = st.rate ?? 1;
    const dtg = dt * rate;
    const b = st.ball?.p;
    this.ballV ??= V();
    const bv = b && st.ballVisible ? this.ballV.set(b[0], b[1], b[2]) : null;

    for (const a of Object.values(this.ath)) {
      // Hechtbagger, wenn der Ball nur so zu erreichen ist
      const pr = st.prep && st.prep.key === a.key ? st.prep : null;
      if (pr && pr.dive && !a.dive && pr.in < 0.3 && pr.in > 0 && a.divedFor !== pr.p) {
        a.divedFor = pr.p;
        this.startDive(a, pr.p[0] - a.x, pr.p[2] - a.z);
      }
      if (a.dive) this.stepDive(a, dtg); else this.movePlayer(a, dt, rate);
      this.stepJump(a, dtg, st);
      a.idle += dt;
      if (a.tossT >= 0) a.tossT += dtg;
      if (a.act) a.act.t += dtg;
      if (a.cheer > 0) a.cheer -= dt;
      if (!a.vm) this.updateFigure(a, dt, dtg, st, bv);
    }
    this.referee.lookAt(bv ? bv.clone() : null);
    this.referee.update(dt, { idleArms: true });

    this.updateBall(dt, st);
    this.updateFx(dt, dtg);
    this.updateCamera(dt, st);
    const me = this.view === 'single' ? this.ath[this.camKey] : null;
    if (me?.vm) this.updateViewModel(me, dtg, st);
    this.world.update(dt, this.ball.visible ? this.ball.position : null);
    if (this.active) this.gfx.render(this.scene, this.camera, LOOK, (w, h) => this.onResize(w, h));
  }

  // ---------- Figuren in dritter Person ----------

  updateFigure(a, dt, dtg, st, bv) {
    const c = a.char;
    const baseYaw = a.side === 'A' ? 0 : Math.PI;
    // zum Ball drehen, solange er auf der eigenen Seite ist
    let turn = 0;
    if (bv && st.inFlight && Math.sign(bv.z || 1) === a.s && !a.dive) {
      const want = Math.atan2(-(bv.x - a.x), -(bv.z - a.z)) - baseYaw;
      turn = clamp(Math.atan2(Math.sin(want), Math.cos(want)), -0.75, 0.75) * 0.6;
    }
    if (st.serveKey === a.key || st.tossKey === a.key) turn = 0;
    a.yaw += (turn - a.yaw) * (1 - Math.exp(-dt * 6));
    const tilt = this.diveTilt(a);
    const bob = Math.abs(Math.sin(a.phase)) * 0.05 * a.run;
    c.root.position.set(a.x, a.jy + bob + tilt * 0.14, a.z);
    const qy = this._q.setFromAxisAngle(UPV, baseYaw + a.yaw);
    if (tilt > 0) {
      const q = new THREE.Quaternion().setFromAxisAngle(this.tmp2.set(a.dive.dz, 0, -a.dive.dx), tilt * 1.32);
      c.root.quaternion.copy(q.multiply(qy));
    } else c.root.quaternion.copy(qy);
    if (bv) c.lookAt(bv.clone()); else c.lookAt(null);
    c.update(dt, { idleArms: false });
    if (c.anim) { a.lean = 0; a.byaw = 0; this.setLean(c, 0, 0); this.legs(a, tilt); return; } // Jubel steuert die Arme selbst
    // Oberkörper aus dem letzten Bild (für die Umrechnung des Treffpunkts in Körperkoordinaten)
    this.setLean(c, a.lean, a.byaw);
    c.root.updateMatrixWorld(true);
    const pose = this.pose3(a, st, tilt);
    a.last = p3Copy(a.last || p3New(), pose);
    const k = 1 - Math.exp(-dt * 14);
    a.lean += (pose.lean + (a.air ? -0.08 : 0.1 * a.run) - a.lean) * k;
    a.byaw += (pose.yaw * a.m - a.byaw) * k;
    this.setLean(c, a.lean, a.byaw);
    // Linkshänder: Haltung spiegeln (Schlagarm links)
    const m = a.m;
    for (const role of ['H', 'O']) {
      const r = pose[role];
      const w = this.tmp2.copy(r.w), pl = V(r.p.x, r.p.y, r.p.z), n = V(r.n.x, r.n.y, r.n.z);
      if (m < 0) { w.x *= -1; pl.x *= -1; n.x *= -1; }
      const arm = c.arms[role === 'H' ? m : -m];
      solveArm(arm, w, pl, n, arm.side < 0);
    }
    this.legs(a, tilt);
  }

  setLean(c, lean, yaw) {
    c.body.rotation.set(-lean, yaw, 0);
    c.body.position.set(0, HIP - HIP * Math.cos(lean), HIP * Math.sin(lean));
  }

  legs(a, tilt) {
    const c = a.char;
    if (a.air) {
      c.legs[1].hip.rotation.set(0.42, 0, 0.06);
      c.legs[-1].hip.rotation.set(0.18, 0, -0.06);
    } else if (tilt > 0) {
      c.legs[1].hip.rotation.set(-0.12 * tilt, 0, 0.1);
      c.legs[-1].hip.rotation.set(0.08 * tilt, 0, -0.1);
    } else {
      const sw = Math.sin(a.phase) * 0.7 * a.run;
      const spread = 0.13 * (1 - a.run) + (a.land > 0 ? 0.06 : 0);
      c.legs[1].hip.rotation.set(sw, 0, 0.04 + spread);
      c.legs[-1].hip.rotation.set(-sw, 0, -0.04 - spread);
    }
  }

  /** Treffpunkt (Welt) in Körperkoordinaten umrechnen und eine Haltung dorthin verschieben */
  align3(a, key, world, both = true) {
    if (!world || !key.c) return key;
    const local = a.char.body.worldToLocal(this.tmp2.set(world[0], world[1], world[2]));
    if (a.m < 0) local.x *= -1;
    const dx = clamp(local.x - key.c.x, -0.22, 0.22);
    const dy = clamp(local.y - key.c.y, -0.24, 0.2);
    const dz = clamp(local.z - key.c.z, -0.22, 0.22);
    const out = p3Copy(p3New(), key);
    for (const r of both ? ['H', 'O'] : ['H']) out[r].w.add(this.tmp.set(dx, dy, dz));
    return out;
  }

  pose3(a, st, tilt) {
    const pr = st.prep && st.prep.key === a.key ? st.prep : null;
    const bk = st.block && st.block.key === a.key ? st.block : null;
    const base = a.base, out = a.p3;
    // Grundhaltung
    if (st.serveKey === a.key) p3Copy(base, K3.hold);
    else if (st.tossKey === a.key) p3Mix(base, K3.hold, K3.toss, easeIO(a.tossT / 0.32));
    else {
      p3Copy(base, K3.ready);
      if (a.run > 0.05 && !a.air) {
        const sw = Math.sin(a.phase) * 0.2 * a.run;
        base.H.w.z += sw; base.O.w.z -= sw;
        base.H.w.y -= 0.06 * a.run; base.O.w.y -= 0.06 * a.run;
        base.lean = lerp(base.lean, 0.1, a.run);
      }
      base.H.w.y += Math.sin(a.idle * 2) * 0.01;
      base.O.w.y += Math.sin(a.idle * 2 + 1) * 0.01;
    }
    p3Copy(out, base);
    const act = a.act;
    if (act) {
      const t = act.t;
      const k = act.kind;
      if (k === 'bagger' || k === 'swing') {
        act.key ??= k === 'swing' ? K3.platform : this.align3(a, K3.platform, act.contact);
        if (t < 0.05) p3Mix(out, act.from, act.key, easeIO(t / 0.05));
        else if (t < 0.3) p3Mix(out, act.key, K3.platUp, easeIO((t - 0.05) / 0.25));
        else if (t < 0.7) p3Mix(out, K3.platUp, base, easeIO((t - 0.3) / 0.4));
        else a.act = null;
      } else if (k === 'set') {
        act.key ??= this.align3(a, K3.setPre, act.contact);
        if (t < 0.05) p3Mix(out, act.from, act.key, easeIO(t / 0.05));
        else if (t < 0.22) p3Mix(out, act.key, K3.setEnd, easeIO((t - 0.05) / 0.17));
        else if (t < 0.6) p3Mix(out, K3.setEnd, base, easeIO((t - 0.22) / 0.38));
        else a.act = null;
      } else {
        // Schmettern, Angriff, Lob, Aufschlag: Schlagarm peitscht durch den Ball
        act.key ??= this.align3(a, K3.hit, act.contact, false);
        const soft = k === 'shot' ? 0.5 : 1;
        if (t < 0.05) p3Mix(out, act.from, act.key, easeIO(t / 0.05));
        else if (t < 0.25) p3Mix(out, act.key, K3.end, easeIO((t - 0.05) / 0.2) * soft);
        else if (t < 0.7) {
          const e = p3Mix(p3New(), act.key, K3.end, soft);
          p3Mix(out, e, base, easeIO((t - 0.25) / 0.45));
        } else a.act = null;
      }
    } else if (pr) {
      if (pr.kind === 'recv' || pr.kind === 'dig') {
        const w = clamp(1 - (pr.in - 0.06) / 0.4, 0, 1);
        if (w > 0) p3Mix(out, base, this.align3(a, K3.platform, pr.p), easeIO(w));
      } else if (pr.kind === 'set') {
        const w = clamp(1 - (pr.in - 0.08) / 0.5, 0, 1);
        if (w > 0) p3Mix(out, base, this.align3(a, K3.setPre, pr.p), easeIO(w));
      } else if (pr.kind === 'attack') {
        if (!pr.low) {
          const H = clamp(pr.p[1] - REACH, 0, 0.95), tUp = Math.max(0.12, Math.sqrt((2 * H) / GRAV));
          if (a.air) p3Mix(out, K3.back, K3.cock, easeIO(clamp((1 - pr.in / tUp) * 1.7, 0, 1)));
          else {
            const w = clamp(1 - (pr.in - tUp) / 0.32, 0, 1);
            if (w > 0) p3Mix(out, base, K3.back, easeIO(w));
          }
        } else {
          const w = clamp(1 - (pr.in - 0.08) / 0.45, 0, 1);
          if (w > 0) p3Mix(out, base, K3.cock, easeIO(w));
        }
      }
    }
    if (bk && !act) {
      const w = a.air ? 1 : clamp(1 - (bk.in - 0.1) / 0.4, 0, 1);
      if (w > 0) {
        const blk = p3Copy(p3New(), K3.block);
        const local = a.char.body.worldToLocal(this.tmp2.set(bk.x, 2.2, 0));
        const dx = clamp((a.m < 0 ? -local.x : local.x) * 0.5, -0.2, 0.2);
        blk.H.w.x += dx; blk.O.w.x += dx;
        p3Mix(out, out, blk, easeIO(w));
      }
    } else if (a.air && !act && !(pr && pr.kind === 'attack') && st.tossKey !== a.key) {
      // nach dem Block noch in der Luft: Arme oben lassen
      p3Mix(out, out, K3.block, 0.85);
    }
    if (tilt > 0) p3Mix(out, out, K3.dive, tilt);
    return out;
  }

  // ---------- Ball und Effekte ----------

  updateBall(dt, st) {
    const b = st.ball?.p;
    this.ball.visible = !!(b && st.ballVisible);
    this.ballShadow.visible = this.ball.visible;
    if (b) {
      const dist = this.camera.position.distanceTo(this.tmp.set(b[0], b[1], b[2]));
      const bs = Math.max(1, (dist * BALL_MIN_ANG) / BALL_VIS);
      this.ball.scale.setScalar(bs);
      // vergrößerter Ball darf nicht im Sand versinken
      this.ball.position.set(b[0], b[1] + (BALL_VIS * bs - C.r) * clamp(1 - (b[1] - C.r) / 0.6, 0, 1), b[2]);
      // Drall: um die Achse quer zur Flugrichtung
      const v = st.ball.v;
      const hs = Math.hypot(v[0], v[2]);
      if (hs > 0.3 && st.inFlight) {
        this.ballQ.setFromAxisAngle(this.tmp2.set(v[2] / hs, 0, -v[0] / hs), -hs * 1.6 * dt * (st.rate ?? 1));
        this.ball.quaternion.premultiply(this.ballQ);
      }
      const hgt = Math.max(0, b[1]);
      this.ballShadow.position.set(b[0], 0.01, b[2]);
      const sc = 0.7 + hgt * 0.25;
      this.ballShadow.scale.set(sc, sc, sc);
      this.ballShadow.material.opacity = clamp(1 - hgt * 0.16, 0.18, 1);
      if (st.inFlight && !this.wasFlight) this.trailPts.length = 0;
      this.wasFlight = !!st.inFlight;
      this.trailPts.unshift([...b]);
      this.trailPts.length = Math.min(this.trailPts.length, this.trail.length * 2);
      // Spur nur bei schnellen Bällen (Schmetterball, harter Aufschlag)
      const fastB = Math.hypot(v[0], v[1], v[2]) > 13;
      this.trail.forEach((m, i) => {
        const q = this.trailPts[i * 2 + 2];
        m.visible = !!q && this.ball.visible && st.inFlight && fastB;
        if (q) { m.position.set(q[0], q[1], q[2]); m.scale.setScalar(bs); }
        m.material.opacity = 0.3 * (1 - i / this.trail.length);
      });
      this.ring.position.copy(this.ball.position);
      this.ring.quaternion.copy(this.camera.quaternion);
      const r = st.ready || 0;
      const rs = Math.max(1, bs * 0.85);
      if (st.smash) {
        const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 70);
        this.ring.material.opacity = 0.75 + pulse * 0.25;
        this.ring.material.color.set('#b14cff');
        this.ring.scale.setScalar((2.1 - r * 0.8 + pulse * 0.15) * rs);
        this.ballMat.emissiveIntensity = 0.3 + r * 0.45;
        this.ballMat.emissive.set('#e2b8ff');
      } else {
        this.ring.material.opacity = r * 0.95;
        this.ring.material.color.set(r > 0.8 ? '#7dff8a' : '#ffffff');
        this.ring.scale.setScalar((1.7 - r * 0.7) * rs);
        this.ballMat.emissiveIntensity = 0.04 + r * 0.3;
        this.ballMat.emissive.set('#ffffff');
      }
    }
    this.ring.visible = this.ball.visible;
  }

  updateFx(dt, dtg) {
    for (const k of this.marks) {
      if (!k.m.visible) continue;
      k.t += dt;
      k.m.material.opacity = Math.max(0, Math.min(1, k.t * 8) - Math.max(0, k.t - 3) * 0.5);
      if (k.t > 5) k.m.visible = false;
    }
    for (const pf of this.puffs) {
      if (!pf.pts.visible) continue;
      pf.t += dtg;
      const pos = pf.pts.geometry.attributes.position;
      for (let i = 0; i < pf.n; i++) {
        const y = pos.getY(i);
        if (y <= 0.01 && pf.vel[i * 3 + 1] < 0) continue;
        pf.vel[i * 3 + 1] -= 6 * dtg;
        pos.setXYZ(i, pos.getX(i) + pf.vel[i * 3] * dtg, Math.max(0.01, y + pf.vel[i * 3 + 1] * dtg), pos.getZ(i) + pf.vel[i * 3 + 2] * dtg);
      }
      pos.needsUpdate = true;
      pf.pts.material.opacity = 0.85 * Math.max(0, 1 - pf.t / 0.9);
      if (pf.t > 0.9) pf.pts.visible = false;
    }
    // Netz schwingt nach
    const ns = this.netShake;
    if (ns) {
      ns.t += dtg;
      const pos = this.net.geometry.attributes.position;
      const base = this.netBase;
      const top = C.netH - 0.075, bot = C.netH - C.netDepth + 0.05;
      const amp = 0.16 * Math.exp(-ns.t * 3.2) * Math.cos(ns.t * 15);
      for (let i = 0; i < pos.count; i++) {
        const x = base[i * 3], y = base[i * 3 + 1];
        const v = (y - bot) / (top - bot);
        const g = Math.exp(-((x - ns.x) ** 2) / 0.9 - ((y - ns.y) ** 2) / 0.35);
        pos.setZ(i, ns.dir * amp * g * Math.sin(Math.PI * clamp(v, 0, 1)));
      }
      pos.needsUpdate = true;
      if (ns.t > 1.6) {
        for (let i = 0; i < pos.count; i++) pos.setZ(i, 0);
        pos.needsUpdate = true;
        this.netShake = null;
      }
    }
  }

  // ---------- Kamera ----------

  updateCamera(dt, st) {
    const k = 1 - Math.exp(-dt * 6);
    const b = st.ball?.p;
    let fast = false;
    if (this.view === 'duo') {
      this.camPos = V(13.6, 7.0, 0);
      this.camLook = V(0, 0.5, 0);
      this.camera.position.lerp(this.camPos, k);
    } else {
      const a = this.ath[this.camKey];
      const s = a ? a.s : 1;
      const px = a ? a.x : 0, pz = a ? a.z : s * (HL + 1);
      const bob = a ? Math.sin(a.phase * 2) * 0.03 * a.run : 0;
      const tilt = a ? this.diveTilt(a) : 0;
      this.camPos = V(px, EYE + (a ? a.jy : 0) + bob - tilt * 0.8, pz + s * CAM_BACK * (1 - tilt * 0.4));
      // Grundblick über das Netz; Richtungen (nicht Punkte) mischen, sonst zieht der ferne Punkt alles an sich
      const dir = V(px * 0.3, 0.6, -s * HL * 0.55).sub(this.camPos).normalize();
      const toBall = b && st.ballVisible ? V(b[0], b[1], b[2]).sub(this.camPos).normalize() : null;
      const pr = st.prep && a && st.prep.key === a.key ? st.prep : null;
      let track = false;
      if (toBall && st.tossKey === this.camKey) { dir.copy(toBall); fast = true; }
      else if (toBall && st.serveKey === this.camKey) dir.y += 0.02;
      else if (toBall && st.inFlight) {
        if (pr && (pr.kind === 'set' || pr.kind === 'attack')) {
          // Pritschen und Schmettern: Kopf dreht sich mit dem Ball – auch wenn das Zuspiel von der Seite oder von hinten kommt.
          // Leicht in Richtung Treffpunkt gemischt, damit der Ball knapp unter der Bildmitte bleibt (nicht hinter der Anzeige oben).
          const toC = V(pr.p[0], pr.p[1], pr.p[2]).sub(this.camPos).normalize();
          dir.copy(toBall);
          if (toC.dot(toBall) > 0.3) dir.lerp(toC, 0.2).normalize();
          dir.y += 0.06;
          track = true;
        } else if (pr) {
          // eigener Ballkontakt steht an: zum Treffpunkt schauen (der Ball fällt von oben ins Bild)
          const toC = V(pr.p[0], pr.p[1], pr.p[2]).sub(this.camPos).normalize();
          if (toC.dot(dir) > -0.2) dir.lerp(toC, 0.35 + 0.45 * clamp(1 - pr.in / 1.2, 0, 1)).normalize();
          if (toBall.dot(dir) > 0.2) dir.lerp(toBall, 0.14).normalize();
        } else {
          const w = Math.sign(b[2] || 1) === s ? 0.4 : 0.22;
          if (toBall.dot(dir) > -0.1) dir.lerp(toBall, w).normalize();
        }
      }
      dir.normalize();
      // Kopfdrehung als Winkel glätten: so kann sich der Blick auch weit zur Seite oder nach hinten drehen
      const yaw = Math.atan2(dir.x, dir.z);
      const pitch = Math.asin(clamp(dir.y, -0.62, track ? 0.96 : 0.9));
      if (this.camYaw === undefined || this.camViewKey !== this.camKey) { this.camYaw = yaw; this.camPitch = pitch; this.camViewKey = this.camKey; }
      const ka = 1 - Math.exp(-dt * (fast ? 11 : track ? 9 : 6));
      let dy = yaw - this.camYaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      this.camYaw += dy * ka;
      this.camPitch += (pitch - this.camPitch) * ka;
      const cp = Math.cos(this.camPitch);
      const look = V(Math.sin(this.camYaw) * cp, Math.sin(this.camPitch), Math.cos(this.camYaw) * cp);
      // Ducken vor dem Absprung und beim Landen
      const crouch = a ? (a.crouch || 0) * 0.24 + Math.max(0, a.land) * 0.6 : 0;
      this.camPos.y -= crouch;
      this.camLook = this.camPos.clone().addScaledVector(look, 10);
      // seitlich sanft nachführen, Höhe (Sprung) sofort
      const kp = 1 - Math.exp(-dt * 12);
      this.camera.position.x += (this.camPos.x - this.camera.position.x) * kp;
      this.camera.position.z += (this.camPos.z - this.camera.position.z) * kp;
      this.camera.position.y = this.camPos.y;
      this.lookCur = this.camLook.clone();
      this.camera.lookAt(this.lookCur);
      this.camera.updateMatrixWorld(true);
      return;
    }
    this.lookCur ??= this.camLook.clone();
    this.lookCur.lerp(this.camLook, fast ? 1 - Math.exp(-dt * 11) : k);
    this.camera.lookAt(this.lookCur);
    this.camera.updateMatrixWorld(true);
  }

  // ---------- Eigene Hände (Ich-Perspektive) ----------

  /** Haltung so verschieben, dass der Treffpunkt der Hände auf dem Sehstrahl zum Ball liegt */
  alignFP(a, key, world, type) {
    if (!world) return key;
    const c = this.camera.worldToLocal(this.tmp2.set(world[0], world[1], world[2]));
    if (c.z > -0.35) return key;
    c.x *= a.m;
    const nom = V();
    if (type === 'plat') {
      const mid = V().addVectors(key.H.h, key.O.h).multiplyScalar(0.5);
      const fore = key.sh.clone().setX(0).sub(mid).normalize();
      nom.copy(mid).addScaledVector(fore, 0.17).add(this.tmp.set(0, 0.07, 0));
    } else if (type === 'set') {
      const mid = V().addVectors(key.H.h, key.O.h).multiplyScalar(0.5);
      const n = V().addVectors(key.H.n, key.O.n).normalize(), f = V().addVectors(key.H.f, key.O.f).normalize();
      nom.copy(mid).addScaledVector(n, 0.075).addScaledVector(f, 0.07);
    } else {
      nom.copy(key.H.h).addScaledVector(key.H.f, 0.06).addScaledVector(key.H.n, 0.085);
    }
    const want = c.normalize().multiplyScalar(nom.length());
    if (type === 'plat') want.y -= 0.02;
    const off = want.sub(nom);
    if (off.length() > 0.32) off.setLength(0.32);
    const out = kfCopy(kfNew(), key);
    for (const r of type === 'hit' ? ['H'] : ['H', 'O']) {
      const h = out[r].h.add(off);
      h.set(clamp(h.x, -0.55, 0.55), clamp(h.y, -0.62, 0.42), clamp(h.z, -1.0, -0.3));
    }
    return out;
  }

  updateViewModel(a, dtg, st) {
    const vm = a.vm;
    const pr = st.prep && st.prep.key === a.key ? st.prep : null;
    const base = vm.base, out = vm.out;
    // Grundhaltung: bereit, Ball halten oder hochwerfen
    if (st.serveKey === a.key) kfCopy(base, KF.hold);
    else if (st.tossKey === a.key) {
      kfMix(base, KF.hold, KF.toss, easeIO(a.tossT / 0.3));
      if (a.tossT > 0.42) base.O.h.y -= easeIO((a.tossT - 0.42) / 0.35) * 0.55; // Wurfhand geht aus dem Bild
    } else {
      kfCopy(base, KF.ready);
      const by = Math.sin(a.idle * 2.2) * 0.006 + Math.sin(a.phase * 2) * 0.014 * a.run;
      base.H.h.y += by; base.O.h.y += by;
      base.H.h.x += Math.sin(a.phase) * 0.008 * a.run;
      base.O.h.x += Math.sin(a.phase) * 0.008 * a.run;
    }
    kfCopy(out, base);
    const act = a.act;
    if (act) {
      const t = act.t;
      const k = act.kind;
      if (k === 'bagger' || k === 'swing') {
        act.key ??= k === 'swing' ? KF.plat : this.alignFP(a, KF.plat, act.contact, 'plat');
        if (t < 0.05) kfMix(out, act.from, act.key, easeIO(t / 0.05));
        else if (t < 0.28) kfMix(out, act.key, KF.platUp, easeIO((t - 0.05) / 0.23));
        else if (t < 0.62) kfMix(out, KF.platUp, base, easeIO((t - 0.28) / 0.34));
        else a.act = null;
      } else if (k === 'set') {
        act.key ??= this.alignFP(a, KF.set, act.contact, 'set');
        if (t < 0.05) kfMix(out, act.from, act.key, easeIO(t / 0.05));
        else if (t < 0.22) kfMix(out, act.key, KF.setEnd, easeIO((t - 0.05) / 0.17));
        else if (t < 0.6) kfMix(out, KF.setEnd, base, easeIO((t - 0.22) / 0.38));
        else a.act = null;
      } else {
        act.key ??= this.alignFP(a, KF.hit, act.contact, 'hit');
        const soft = k === 'shot' ? 0.55 : 1;
        if (t < 0.04) kfMix(out, act.from, act.key, easeIO(t / 0.04));
        else if (t < 0.22) {
          const e = kfMix(kfNew(), act.key, KF.end, soft);
          kfArc(out, act.key, e, easeIO((t - 0.04) / 0.18));
        } else if (t < 0.6) {
          const e = kfMix(kfNew(), act.key, KF.end, soft);
          kfMix(out, e, base, easeIO((t - 0.22) / 0.38));
        } else a.act = null;
      }
    } else if (pr) {
      if (pr.kind === 'recv' || pr.kind === 'dig') {
        const w = clamp(1 - (pr.in - 0.1) / 0.45, 0, 1);
        if (w > 0) kfMix(out, base, this.alignFP(a, KF.plat, pr.p, 'plat'), easeIO(w));
      } else if (pr.kind === 'set') {
        const w = clamp(1 - (pr.in - 0.1) / 0.5, 0, 1);
        if (w > 0) kfMix(out, base, this.alignFP(a, KF.set, pr.p, 'set'), easeIO(w));
      } else if (pr.kind === 'attack') {
        const w = clamp(1 - (pr.in - 0.06) / 0.6, 0, 1);
        if (w > 0) kfMix(out, base, KF.back, easeIO(w));
      }
    }
    const tilt = this.diveTilt(a);
    if (tilt > 0) kfMix(out, out, KF.dive, tilt);
    if (a.cheer > 0) kfMix(out, out, KF.cheer, easeIO(Math.min(1, a.cheer * 3, (a.cheer0 - a.cheer) * 5)));
    kfCopy(vm.pose, out);
    // auf die beiden Hände anwenden (Linkshänder gespiegelt)
    const m = a.m;
    for (const role of ['H', 'O']) {
      const r = out[role];
      const side = role === 'H' ? m : -m;
      const h = V(r.h.x * m, r.h.y, r.h.z), n = V(r.n.x * m, r.n.y, r.n.z), f = V(r.f.x * m, r.f.y, r.f.z);
      const hand = vm.hands[side];
      orientHand(hand.fp.root, side, n, f);
      hand.fp.root.position.copy(h);
      hand.fp.hand.setCurl(out.c, Math.min(1, out.c * 0.8 + 0.1));
      const sh = V((role === 'H' ? 1 : -1) * Math.abs(out.sh.x) * m, out.sh.y, out.sh.z);
      this.aimForearm(hand.arm, hand.fp.root, sh);
    }
  }

  /** Unterarm vom Handgelenk (Ursprung von `handRoot`) zur Schulter ausrichten (Kamera-Koordinaten) */
  aimForearm(arm, handRoot, shoulder) {
    const wrist = handRoot.position;
    const dir = shoulder.clone().sub(wrist).normalize();
    arm.position.copy(wrist);
    arm.quaternion.setFromUnitVectors(UPV, dir);
  }
}
