// Strandwelt für Tischtennis, Basketball und Tennis: Himmel mit Sonne und Wolken, Meer mit Wellen und
// Schaum, Sandinsel mit weichem Ufer, Palmen, Schirme, Rettungsturm und Zuschauer.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { canvasTexture, normalFromHeight, seeded } from './core.js';
import { taperTube, Character, lookFor } from './avatar.js';

const SUN_DIR = new THREE.Vector3(-0.45, 0.62, -0.64).normalize();
export const SKY = { top: '#2f86dc', horizon: '#cdeeff', sun: '#fff1d0' };

// ---------- Himmel ----------

function skyMaterial(sunBoost = 1) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTop: { value: new THREE.Color(SKY.top) },
      uHorizon: { value: new THREE.Color(SKY.horizon) },
      uSunDir: { value: SUN_DIR.clone() },
      uSun: { value: new THREE.Color(SKY.sun).multiplyScalar(sunBoost) },
    },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = position;
        vec4 p = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * p;
        gl_Position.z = gl_Position.w * 0.99999;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uTop, uHorizon, uSunDir, uSun;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, 0.0, 1.0);
        vec3 col = mix(uHorizon, uTop, pow(h, 0.55));
        col = mix(col, uHorizon * 1.04, smoothstep(0.08, 0.0, d.y) * step(0.0, d.y));
        if (d.y < 0.0) col = uHorizon * 0.96;
        float s = max(dot(d, uSunDir), 0.0);
        col += uSun * (pow(s, 900.0) * 30.0 + pow(s, 40.0) * 0.5 + pow(s, 6.0) * 0.18);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
}

function makeCloud(rnd) {
  const parts = [];
  const n = 5 + Math.floor(rnd(0, 5));
  const w = rnd(14, 30);
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1) - 0.5;
    const r = rnd(5, 9) * (1 - Math.abs(t) * 0.8) + 3;
    const s = new THREE.SphereGeometry(r, 20, 14);
    s.translate(t * w + rnd(-2, 2), rnd(0, 3) + (1 - Math.abs(t) * 2) * 3, rnd(-3, 3));
    parts.push(s);
  }
  const g = mergeGeometries(parts);
  g.scale(1, 0.62, 0.8);
  return g;
}

// ---------- Wasser ----------

function waterMaterial(opts) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: SUN_DIR.clone() },
      uDeep: { value: new THREE.Color('#0a5d9c') },
      uMid: { value: new THREE.Color('#1597c4') },
      uShallow: { value: new THREE.Color('#5fe0dc') },
      uSky: { value: new THREE.Color(SKY.top) },
      uHorizon: { value: new THREE.Color(SKY.horizon) },
      uCenter: { value: new THREE.Vector2(opts.center[0], opts.center[1]) },
      uR0: { value: opts.R0 },
      uR1: { value: opts.R1 },
      uDrop: { value: opts.drop },
      uLevel: { value: opts.level },
    },
    vertexShader: /* glsl */`
      varying vec3 vWorld;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */`
      uniform float uTime, uR0, uR1, uDrop, uLevel;
      uniform vec3 uSunDir, uDeep, uMid, uShallow, uSky, uHorizon;
      uniform vec2 uCenter;
      varying vec3 vWorld;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
      }
      void main() {
        vec2 p = vWorld.xz;
        float r = length(p - uCenter);
        float sand = -uDrop * smoothstep(uR0, uR1, r) - 0.004 * r * step(uR1, r);
        float depth = uLevel - sand;
        // Wellen: Summe gerichteter Sinuswellen
        vec2 dh = vec2(0.0);
        vec4 dirs[4];
        dirs[0] = vec4(0.8, 0.6, 0.45, 1.1);
        dirs[1] = vec4(-0.5, 0.86, 0.9, 1.7);
        dirs[2] = vec4(0.2, -0.98, 1.6, 2.3);
        dirs[3] = vec4(-0.9, -0.3, 2.7, 3.1);
        for (int i = 0; i < 4; i++) {
          vec2 d = dirs[i].xy;
          float k = dirs[i].z, w = dirs[i].w;
          float a = 0.05 / k;
          dh += d * k * a * cos(dot(d, p) * k + uTime * w);
        }
        dh += (vec2(noise(p * 0.9 + uTime * 0.25), noise(p.yx * 0.9 - uTime * 0.2)) - 0.5) * 0.06;
        vec3 n = normalize(vec3(-dh.x, 1.0, -dh.y));
        vec3 V = normalize(cameraPosition - vWorld);
        float dist = length(cameraPosition - vWorld);
        vec3 base = mix(uShallow, uMid, smoothstep(0.0, 0.9, depth));
        base = mix(base, uDeep, smoothstep(0.9, 4.0, depth));
        vec3 R = reflect(-V, n);
        vec3 skyc = mix(uHorizon, uSky, pow(clamp(R.y, 0.0, 1.0), 0.6));
        float fres = 0.04 + 0.96 * pow(1.0 - max(dot(n, V), 0.0), 5.0);
        vec3 col = mix(base, skyc, clamp(fres * 0.9, 0.0, 1.0));
        float spec = pow(max(dot(R, uSunDir), 0.0), 220.0);
        col += vec3(1.0, 0.95, 0.85) * spec * 5.0;
        // Schaum am Ufer und auflaufende Wellen
        float nz = noise(p * 2.2 + vec2(uTime * 0.3, 0.0));
        float edge = smoothstep(0.1 + 0.05 * sin(uTime * 1.3 + r * 1.7), 0.0, depth + (nz - 0.5) * 0.06);
        float lines = smoothstep(0.9, 1.0, sin(r * 1.25 - uTime * 1.1 + nz * 1.5)) * smoothstep(0.9, 0.15, depth);
        col = mix(col, vec3(1.0), clamp(edge * 0.95 + lines * 0.55, 0.0, 1.0));
        col = mix(col, uHorizon, smoothstep(90.0, 520.0, dist));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

// ---------- Texturen ----------

function sandTexture(rnd) {
  return canvasTexture(1024, 1024, (g, W, H) => {
    g.fillStyle = '#f1dcae';
    g.fillRect(0, 0, W, H);
    for (let i = 0; i < 60000; i++) {
      const l = rnd(64, 92);
      g.fillStyle = `hsla(${rnd(33, 45)}, ${rnd(35, 65)}%, ${l}%, ${rnd(0.15, 0.5)})`;
      g.fillRect(rnd(0, W), rnd(0, H), rnd(1, 2.6), rnd(1, 2.6));
    }
    for (let i = 0; i < 400; i++) {
      g.fillStyle = `rgba(${rnd(150, 210)},${rnd(120, 170)},${rnd(90, 130)},${rnd(0.15, 0.4)})`;
      g.beginPath(); g.arc(rnd(0, W), rnd(0, H), rnd(1.5, 3.5), 0, Math.PI * 2); g.fill();
    }
  }, { repeat: [40, 40] });
}

function sandNormal(rnd) {
  return normalFromHeight(512, 512, (g, W, H) => {
    g.fillStyle = '#808080';
    g.fillRect(0, 0, W, H);
    // Rippel
    for (let y = 0; y < H; y += 2) {
      const v = 128 + Math.sin(y * 0.11 + Math.sin(y * 0.01) * 3) * 30;
      g.fillStyle = `rgb(${v},${v},${v})`;
      g.fillRect(0, y, W, 2);
    }
    for (let i = 0; i < 9000; i++) {
      const v = rnd(60, 200);
      g.fillStyle = `rgba(${v},${v},${v},0.5)`;
      g.fillRect(rnd(0, W), rnd(0, H), 2, 2);
    }
  }, 1.4, { repeat: [40, 40] });
}

function barkTexture() {
  return canvasTexture(512, 128, (g, W, H) => {
    g.fillStyle = '#9a7048';
    g.fillRect(0, 0, W, H);
    for (let x = 0; x < W; x += 32) {
      const grd = g.createLinearGradient(x, 0, x + 32, 0);
      grd.addColorStop(0, '#6f4d2e');
      grd.addColorStop(0.25, '#a57a4f');
      grd.addColorStop(0.8, '#8c6540');
      grd.addColorStop(1, '#6f4d2e');
      g.fillStyle = grd;
      g.fillRect(x, 0, 32, H);
    }
  }, { repeat: [1, 1] });
}

function frondTexture() {
  return canvasTexture(512, 128, (g, W, H) => {
    g.clearRect(0, 0, W, H);
    // Blättchen entlang der Mittelrippe
    for (let i = 0; i < 60; i++) {
      const u = i / 60;
      const x = 10 + u * (W - 20);
      const len = (H * 0.48) * Math.sin(Math.min(1, u * 1.15) * Math.PI) ** 0.6;
      for (const s of [-1, 1]) {
        const grd = g.createLinearGradient(x, H / 2, x + 18, H / 2 + s * len);
        grd.addColorStop(0, '#2f8f3e');
        grd.addColorStop(1, '#6fcf5a');
        g.strokeStyle = grd;
        g.lineWidth = 7 - u * 3;
        g.lineCap = 'round';
        g.beginPath();
        g.moveTo(x, H / 2);
        g.quadraticCurveTo(x + 10, H / 2 + s * len * 0.6, x + 22, H / 2 + s * len);
        g.stroke();
      }
    }
    g.strokeStyle = '#3d7a2a';
    g.lineWidth = 5;
    g.beginPath(); g.moveTo(0, H / 2); g.lineTo(W, H / 2); g.stroke();
  });
}

function stripeTexture(cols, n = 8) {
  return canvasTexture(512, 64, (g, W, H) => {
    for (let i = 0; i < n; i++) {
      g.fillStyle = cols[i % cols.length];
      g.fillRect((i / n) * W, 0, W / n + 1, H);
    }
  });
}

// ---------- Modelle ----------

function frondGeometry(len, width, droop) {
  const segs = 16, across = 4;
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const x = u * len;
    const y = Math.sin(u * Math.PI * 0.55) * len * 0.22 - droop * u * u * len * 0.55;
    const w = width * Math.sin(Math.min(1, u * 1.1) * Math.PI) ** 0.7 + 0.02;
    for (let j = 0; j <= across; j++) {
      const v = j / across - 0.5;
      const z = v * w;
      const fold = Math.abs(v) * w * 0.35; // V-Form
      pos.push(x, y - fold, z);
      uv.push(u, j / across);
    }
  }
  for (let i = 0; i < segs; i++) {
    for (let j = 0; j < across; j++) {
      const a = i * (across + 1) + j, b = a + across + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const shared = {};
function palmMats() {
  if (!shared.palm) {
    shared.palm = {
      bark: new THREE.MeshStandardMaterial({ map: barkTexture(), roughness: 0.9 }),
      frond: new THREE.MeshStandardMaterial({ map: frondTexture(), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.65 }),
      nut: new THREE.MeshStandardMaterial({ color: '#6b4a2a', roughness: 0.6 }),
    };
    shared.palm.bark.map.wrapS = shared.palm.bark.map.wrapT = THREE.RepeatWrapping;
  }
  return shared.palm;
}

export function makePalm(h = 5, lean = 1, rnd = Math.random) {
  const m = palmMats();
  const g = new THREE.Group();
  const top = new THREE.Vector3(lean * h * 0.22, h, lean * h * 0.05);
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.2, 0), new THREE.Vector3(lean * h * 0.02, h * 0.35, 0),
    new THREE.Vector3(lean * h * 0.1, h * 0.7, lean * h * 0.02), top,
  ]);
  const trunkGeo = taperTube(curve, (u) => 0.2 - u * 0.08 + Math.max(0, 0.04 - u * 0.4), 40, 14);
  // Ringe: v entlang des Stamms wiederholen
  const uvs = trunkGeo.attributes.uv;
  for (let i = 0; i < uvs.count; i++) uvs.setXY(i, uvs.getY(i), uvs.getX(i) * h * 3);
  const trunk = new THREE.Mesh(trunkGeo, m.bark);
  trunk.castShadow = true;
  g.add(trunk);
  const crown = new THREE.Group();
  crown.position.copy(top);
  g.add(crown);
  const n = 9;
  for (let i = 0; i < n; i++) {
    const fr = new THREE.Mesh(frondGeometry(2.4 + rnd() * 0.8, 0.85, 0.6 + rnd() * 0.5), m.frond);
    fr.castShadow = true;
    const piv = new THREE.Group();
    piv.rotation.y = (i / n) * Math.PI * 2 + rnd() * 0.3;
    piv.rotation.z = 0.15 + rnd() * 0.25;
    piv.add(fr);
    crown.add(piv);
  }
  for (let i = 0; i < 3; i++) {
    const c = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 10), m.nut);
    const a = (i / 3) * Math.PI * 2;
    c.position.set(Math.cos(a) * 0.13, -0.12, Math.sin(a) * 0.13);
    crown.add(c);
  }
  g.userData.crown = crown;
  g.userData.phase = rnd() * 6;
  return g;
}

export function makeUmbrella(cols = ['#ff6b6b', '#ffffff']) {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 2.4, 10), new THREE.MeshStandardMaterial({ color: '#f4f1ea', roughness: 0.4 }));
  pole.position.y = 1.15;
  pole.castShadow = true;
  const canopy = new THREE.Mesh(new THREE.ConeGeometry(1.35, 0.45, 16, 1, true), new THREE.MeshStandardMaterial({ map: stripeTexture(cols, 16), roughness: 0.75, side: THREE.DoubleSide }));
  canopy.position.y = 2.3;
  canopy.castShadow = true;
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 8), pole.material);
  knob.position.y = 2.55;
  g.add(pole, canopy, knob);
  return g;
}

function makeChair(col) {
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: '#c9935c', roughness: 0.7 });
  const cloth = new THREE.MeshStandardMaterial({ map: stripeTexture([col, '#ffffff'], 6), roughness: 0.8, side: THREE.DoubleSide });
  const seat = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 1.1, 1, 8), cloth);
  const pos = seat.geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) { const y = pos.getY(i); pos.setZ(i, -0.12 * Math.cos((y / 1.1) * Math.PI)); }
  seat.geometry.computeVertexNormals();
  seat.rotation.x = -1.0;
  seat.position.set(0, 0.42, 0);
  seat.castShadow = true;
  g.add(seat);
  for (const s of [-1, 1]) {
    const r1 = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 1.25), wood);
    r1.position.set(s * 0.3, 0.42, 0); r1.rotation.x = -1.0; g.add(r1);
    const r2 = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.9), wood);
    r2.position.set(s * 0.3, 0.3, 0.1); r2.rotation.x = 0.8; g.add(r2);
  }
  return g;
}

function makeTower() {
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: '#f2efe8', roughness: 0.6 });
  const red = new THREE.MeshStandardMaterial({ color: '#e84a3c', roughness: 0.6 });
  for (const x of [-0.8, 0.8]) for (const z of [-0.8, 0.8]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.2, 0.12), wood);
    leg.position.set(x, 1.1, z); leg.castShadow = true; g.add(leg);
  }
  const deck = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.12, 2.0), wood);
  deck.position.y = 2.2; deck.castShadow = true; g.add(deck);
  const hut = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.1, 1.6), red);
  hut.position.y = 2.82; hut.castShadow = true; g.add(hut);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(1.4, 0.6, 4), wood);
  roof.position.y = 3.68; roof.rotation.y = Math.PI / 4; roof.castShadow = true; g.add(roof);
  const win = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.45), new THREE.MeshStandardMaterial({ color: '#2a3a4a', roughness: 0.2 }));
  win.position.set(0, 2.95, 0.81); g.add(win);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.4, 6), wood);
  pole.position.set(0.7, 4.3, 0.7); g.add(pole);
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.32), new THREE.MeshStandardMaterial({ color: '#ffd166', side: THREE.DoubleSide }));
  flag.position.set(0.95, 4.85, 0.7); g.add(flag);
  g.userData.flag = flag;
  return g;
}

function makeBall(r = 0.22) {
  const tex = canvasTexture(512, 256, (g, W, H) => {
    const cols = ['#ff4d4d', '#ffffff', '#ffcc33', '#ffffff', '#3d8bff', '#ffffff'];
    for (let i = 0; i < 6; i++) { g.fillStyle = cols[i]; g.fillRect((i / 6) * W, 0, W / 6 + 1, H); }
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 32, 20), new THREE.MeshPhysicalMaterial({ map: tex, roughness: 0.3, clearcoat: 0.8 }));
  m.castShadow = true;
  return m;
}

function makeIsland(rnd, size) {
  const g = new THREE.Group();
  const hill = new THREE.Mesh(new THREE.SphereGeometry(size, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#4f9d5c', roughness: 0.95 }));
  hill.scale.set(1, 0.38 + rnd(0, 0.2), 0.8);
  const pos = hill.geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const k = 1 + Math.sin(x * 0.3 + z * 0.2) * 0.06 + Math.sin(z * 0.5) * 0.04;
    pos.setXYZ(i, x * k, y * k, z * k);
  }
  hill.geometry.computeVertexNormals();
  g.add(hill);
  const beach = new THREE.Mesh(new THREE.CircleGeometry(size * 1.15, 40), new THREE.MeshStandardMaterial({ color: '#f1dcae', roughness: 1 }));
  beach.rotation.x = -Math.PI / 2;
  beach.scale.set(1, 0.8, 1);
  beach.position.y = 0.05;
  g.add(beach);
  return g;
}

/**
 * Strandwelt aufbauen.
 * opts: { center: [x, z], R0 (flacher Sand bis), R1 (Uferlinie), shadow: { x: halbe Breite, z: halbe Tiefe, cx, cz },
 *         palms: [[x, z, h, lean]], umbrellas: [[x, z, colorA, colorB]], chairs, tower: [x, z, rotY], spectators: [[x, z, rotY]] }
 */
export function buildBeach(scene, gfx, opts = {}) {
  const rnd = seeded(opts.seed || 11);
  const R = (a, b) => rnd(a, b);
  const center = opts.center || [0, 0];
  const R0 = opts.R0 ?? 26, R1 = opts.R1 ?? 40;
  const out = { palms: [], spectators: [], clouds: [] };

  // Himmel + Umgebungslicht
  const skyGeo = new THREE.SphereGeometry(800, 48, 24);
  const sky = new THREE.Mesh(skyGeo, skyMaterial());
  sky.frustumCulled = false;
  scene.add(sky);
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(skyGeo, skyMaterial(0.25)));
  const ground = new THREE.Mesh(new THREE.CircleGeometry(700, 32), new THREE.MeshBasicMaterial({ color: '#e8d2a0' }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -2;
  envScene.add(ground);
  scene.environment = gfx.envFromScene(envScene, 0.05);
  scene.environmentIntensity = 0.55;
  scene.fog = new THREE.Fog(SKY.horizon, 140, 760);

  // Licht
  scene.add(new THREE.HemisphereLight('#d6ecff', '#ecd3a0', 0.75));
  const sun = new THREE.DirectionalLight('#fff0d8', 2.7);
  const sh = opts.shadow || { x: 8, z: 10, cx: 0, cz: 0 };
  sun.position.set(sh.cx + SUN_DIR.x * 40, SUN_DIR.y * 40, sh.cz + SUN_DIR.z * 40);
  sun.target.position.set(sh.cx, 0, sh.cz);
  sun.castShadow = true;
  const ss = gfx.settings.shadow;
  sun.shadow.mapSize.set(ss, ss);
  const ext = Math.max(sh.x, sh.z) * 1.15;
  Object.assign(sun.shadow.camera, { left: -ext, right: ext, top: ext, bottom: -ext, near: 10, far: 90 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  sun.shadow.radius = 3.5;
  scene.add(sun, sun.target);
  out.sun = sun;

  // Wolken
  const cloudMat = new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#dfe9f7', emissiveIntensity: 0.55, roughness: 1 });
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + R(-0.15, 0.15);
    const d = R(300, 520);
    const c = new THREE.Mesh(makeCloud(R), cloudMat);
    c.position.set(center[0] + Math.cos(a) * d, R(55, 140), center[1] + Math.sin(a) * d);
    c.lookAt(center[0], c.position.y, center[1]);
    c.scale.setScalar(R(1.1, 2.2));
    scene.add(c);
    out.clouds.push({ m: c, a, d, v: R(0.002, 0.005) });
  }

  // Sandinsel mit weichem Ufer
  const sandGeo = new THREE.CircleGeometry(R1 + 30, 160, 0, Math.PI * 2);
  // mehr Ringe für den Uferhang
  const ring = new THREE.RingGeometry(0.01, R1 + 30, 160, 60);
  const pos = ring.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const drop = 1.6;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i);
    const r = Math.hypot(x, y);
    const t = Math.min(1, Math.max(0, (r - R0) / (R1 - R0)));
    const s = t * t * (3 - 2 * t);
    pos.setZ(i, -drop * s - 0.004 * Math.max(0, r - R1));
    const wet = Math.min(1, Math.max(0, (r - (R1 - 6)) / 6));
    const k = 1 - wet * 0.22;
    colors[i * 3] = k; colors[i * 3 + 1] = k * 0.985; colors[i * 3 + 2] = k * 0.96;
  }
  ring.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  ring.computeVertexNormals();
  sandGeo.dispose();
  const sandMat = new THREE.MeshStandardMaterial({ map: sandTexture(R), normalMap: sandNormal(R), normalScale: new THREE.Vector2(0.6, 0.6), roughness: 0.96, vertexColors: true });
  const sand = new THREE.Mesh(ring, sandMat);
  sand.rotation.x = -Math.PI / 2;
  sand.position.set(center[0], 0, center[1]);
  sand.receiveShadow = true;
  scene.add(sand);
  out.sand = sand;
  const water = new THREE.Mesh(new THREE.PlaneGeometry(2400, 2400, 1, 1), waterMaterial({ center, R0, R1, drop, level: -0.42 }));
  water.rotation.x = -Math.PI / 2;
  water.position.set(center[0], -0.42, center[1]);
  scene.add(water);
  out.water = water;

  // Inseln am Horizont
  for (const [a, d, s] of [[-0.9, 330, 48], [0.6, 380, 64], [2.3, 300, 40], [3.6, 420, 70], [4.9, 350, 52]]) {
    const isl = makeIsland(R, s);
    isl.position.set(center[0] + Math.cos(a) * d, -0.5, center[1] + Math.sin(a) * d);
    isl.rotation.y = R(0, 6);
    scene.add(isl);
  }

  // Palmen, Schirme, Liegen, Turm, Wasserball
  for (const [x, z, h, l] of opts.palms || []) {
    const p = makePalm(h, l, () => R(0, 1));
    p.position.set(x, 0, z);
    p.rotation.y = R(0, Math.PI * 2);
    scene.add(p);
    out.palms.push(p);
  }
  for (const [x, z, a, b] of opts.umbrellas || []) {
    const u = makeUmbrella([a || '#ff6b6b', b || '#ffffff']);
    u.position.set(x, 0, z);
    u.rotation.set(R(-0.08, 0.08), R(0, 6), R(-0.08, 0.08));
    scene.add(u);
  }
  for (const [x, z, ry, col] of opts.chairs || []) {
    const c = makeChair(col || '#2bb3b1');
    c.position.set(x, 0, z);
    c.rotation.y = ry;
    scene.add(c);
  }
  if (opts.tower) {
    const t = makeTower();
    t.position.set(opts.tower[0], 0, opts.tower[1]);
    t.rotation.y = opts.tower[2] || 0;
    scene.add(t);
    out.tower = t;
  }
  for (const [x, z] of opts.balls || []) {
    const b = makeBall();
    b.position.set(x, 0.22, z);
    scene.add(b);
  }
  // Zuschauer
  const names = ['Mila', 'Jonas', 'Aylin', 'Noah', 'Lina', 'Elias', 'Sofia', 'Emil', 'Nele', 'Paul'];
  const cols = ['#ef476f', '#3a86ff', '#06d6a0', '#ffb703', '#8338ec', '#fb5607', '#118ab2', '#ff70a6'];
  (opts.spectators || []).forEach(([x, z, ry], i) => {
    const c = new Character(lookFor({ name: names[i % names.length] + i, color: cols[i % cols.length] }));
    c.root.position.set(x, 0, z);
    c.root.rotation.y = ry;
    scene.add(c.root);
    out.spectators.push(c);
  });

  out.time = 0;
  out.update = (dt, focus) => {
    out.time += dt;
    water.material.uniforms.uTime.value = out.time;
    for (const c of out.clouds) {
      c.a += c.v * dt * 0.2;
      c.m.position.x = center[0] + Math.cos(c.a) * c.d;
      c.m.position.z = center[1] + Math.sin(c.a) * c.d;
    }
    for (const p of out.palms) {
      const cr = p.userData.crown;
      cr.rotation.z = Math.sin(out.time * 0.9 + p.userData.phase) * 0.035;
      cr.rotation.x = Math.sin(out.time * 0.7 + p.userData.phase * 1.3) * 0.03;
    }
    if (out.tower) out.tower.userData.flag.rotation.y = Math.sin(out.time * 3) * 0.25;
    for (const s of out.spectators) {
      if (focus) s.lookAt(focus);
      s.update(dt);
    }
  };
  /** Zuschauer jubeln lassen */
  out.cheer = (kind = 'cheer') => {
    for (const s of out.spectators) setTimeout(() => s.play(kind, 1.4 + Math.random() * 0.6), Math.random() * 300);
  };
  return out;
}
