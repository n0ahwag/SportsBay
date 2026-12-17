// Die Bowlinghalle „SportsBay Lanes“: helle Strandhalle mit glänzenden Ahornbahnen, Fenstern zum Meer,
// Holzdecke mit Lichtern, Kunsttafel über den Pins und Anzeigetafeln. Nur der unbewegte Teil der Szene.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { L, PIN_SPOTS } from './physics.js';
import { canvasTexture, normalFromHeight, seeded } from '../gfx/core.js';

export const LANE_PITCH = 1.95;
export const LANE_X = [-3, -2, -1, 0, 1, 2, 3].map((k) => k * LANE_PITCH);
export const PLAYER_LANE = 4; // Bahnnummer der Spielerbahn (x = 0)
export const HALL = { wallX: 7.6, ceil: 4.4, maskZ: -17.3, maskBottom: 1.05, maskTop: 2.75, backZ: -20.3 };
const LANE_LEN = -L.deckEnd;
const DECK_START = -17.35;
const R = seeded(7);

// ---------- Texturen ----------

function maple(g, x, y, w, h, light, rnd, opts = {}) {
  const hue = 33 + rnd(-3, 3);
  const sat = 52 + rnd(-6, 6);
  const grd = g.createLinearGradient(x, 0, x + w, 0);
  grd.addColorStop(0, `hsl(${hue}, ${sat}%, ${light - 2}%)`);
  grd.addColorStop(0.5, `hsl(${hue + 1}, ${sat}%, ${light + 1.5}%)`);
  grd.addColorStop(1, `hsl(${hue}, ${sat}%, ${light - 2.5}%)`);
  g.fillStyle = grd;
  g.fillRect(x, y, w, h);
  // feine Maserung
  const lines = opts.lines ?? 7;
  for (let k = 0; k < lines; k++) {
    g.strokeStyle = `hsla(${hue - 6}, 55%, ${light - 22}%, ${rnd(0.05, 0.14)})`;
    g.lineWidth = rnd(0.6, 1.6);
    g.beginPath();
    let lx = x + rnd(1, w - 1);
    const ph = rnd(0, 6), fr = rnd(0.002, 0.006), amp = rnd(0.4, 1.6);
    g.moveTo(lx, y);
    for (let yy = y; yy <= y + h; yy += 24) g.lineTo(lx + Math.sin(yy * fr + ph) * amp, yy);
    g.stroke();
  }
  // kleine Flecken/Poren
  for (let k = 0; k < (opts.pores ?? 40); k++) {
    g.fillStyle = `hsla(${hue - 8}, 50%, ${light - 25}%, ${rnd(0.05, 0.15)})`;
    g.fillRect(x + rnd(0, w), y + rnd(0, h), rnd(0.6, 1.4), rnd(2, 8));
  }
}

function laneTexture() {
  const W = 1024, H = 4096;
  const boards = 39;
  return canvasTexture(W, H, (g) => {
    const bw = W / boards;
    const zToY = (dist) => H * (1 - dist / LANE_LEN); // Abstand von der Foul-Linie → Pixel
    for (let i = 0; i < boards; i++) {
      const x = i * bw;
      maple(g, x, 0, bw + 0.5, H, 73 + R(-4, 3), R, { lines: 9, pores: 160 });
      // Stoßfugen
      let yy = R(0, 900);
      while (yy < H) {
        g.fillStyle = 'rgba(90,55,25,0.35)';
        g.fillRect(x, yy, bw, 1.2);
        yy += R(700, 1300);
      }
      g.fillStyle = 'rgba(80,45,20,0.28)';
      g.fillRect(x, 0, 1, H);
    }
    // Pin-Deck: heller und mit eigener Fuge
    const deckY = zToY(-DECK_START);
    g.fillStyle = 'rgba(255,246,230,0.18)';
    g.fillRect(0, 0, W, deckY);
    g.fillStyle = 'rgba(70,40,18,0.5)';
    g.fillRect(0, deckY - 1, W, 2.5);
    // Pfeile (15 Fuß) als V
    g.fillStyle = 'rgba(46,22,12,0.92)';
    for (const b of [5, 10, 15, 20, 25, 30, 35]) {
      const off = Math.abs(b - 20) / 15;
      const y = zToY(4.57 - off * 0.9);
      const x = (b - 0.5) * bw;
      g.beginPath();
      g.moveTo(x, y - 70); g.lineTo(x - bw * 0.52, y + 16); g.lineTo(x, y + 2); g.lineTo(x + bw * 0.52, y + 16);
      g.closePath(); g.fill();
    }
    // Punkte (7 Fuß)
    for (const b of [3, 5, 8, 11, 14, 26, 29, 32, 35, 37]) {
      g.beginPath(); g.arc((b - 0.5) * bw, zToY(2.13), 5.5, 0, Math.PI * 2); g.fill();
    }
    // Range Finder (34–40 Fuß)
    for (const b of [10, 30]) {
      g.fillRect((b - 0.5) * bw - 2, zToY(12.2), 4, zToY(10.4) - zToY(12.2));
    }
    // Pin-Markierungen
    g.fillStyle = 'rgba(40,22,12,0.75)';
    for (const s of PIN_SPOTS) {
      const x = (s.x / (2 * L.half) + 0.5) * W;
      g.beginPath(); g.ellipse(x, zToY(-s.z), 13, 3.4, 0, 0, Math.PI * 2); g.fill();
    }
  });
}

function approachTexture() {
  const W = 1024, H = 2048; // 1,6 m × 5 m
  return canvasTexture(W, H, (g) => {
    const boards = 60;
    const bw = W / boards;
    for (let i = 0; i < boards; i++) maple(g, i * bw, 0, bw + 0.5, H, 79 + R(-3, 2), R, { lines: 5, pores: 60 });
    for (let i = 0; i < boards; i++) { g.fillStyle = 'rgba(80,45,20,0.25)'; g.fillRect(i * bw, 0, 1, H); }
    // Foul-Linie
    g.fillStyle = '#1b1b22';
    g.fillRect(0, 0, W, 14);
    g.fillStyle = '#e8443a';
    g.fillRect(0, 14, W, 6);
    // Punkte bei 12 und 15 Fuß
    g.fillStyle = 'rgba(46,22,12,0.85)';
    const laneW = 2 * L.half, total = 1.6;
    const x0 = ((total - laneW) / 2 / total) * W;
    const lb = (laneW / total) * W / 39;
    for (const d of [3.66, 4.57]) {
      for (const b of [3, 5, 8, 11, 14, 20, 26, 29, 32, 35, 37]) {
        g.beginPath(); g.arc(x0 + (b - 0.5) * lb, (d / 5) * H, 6.5, 0, Math.PI * 2); g.fill();
      }
    }
  });
}

/** Kunsttafel über den Pins: Sonnenuntergang am Meer mit Logo und Bahnnummern */
function maskingTexture() {
  const W = 4096, H = 464;
  const span = 2 * HALL.wallX;
  return canvasTexture(W, H, (g) => {
    const sky = g.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#2b6fb3');
    sky.addColorStop(0.32, '#7fb6e6');
    sky.addColorStop(0.55, '#ffc58a');
    sky.addColorStop(0.72, '#ff8a6b');
    sky.addColorStop(1, '#ff6f61');
    g.fillStyle = sky;
    g.fillRect(0, 0, W, H);
    // Sonne mit Streifen
    const sx = W / 2, sy = H * 0.74;
    const sun = g.createRadialGradient(sx, sy, 10, sx, sy, 300);
    sun.addColorStop(0, 'rgba(255,248,214,1)');
    sun.addColorStop(0.55, 'rgba(255,214,140,0.9)');
    sun.addColorStop(1, 'rgba(255,214,140,0)');
    g.fillStyle = sun;
    g.beginPath(); g.arc(sx, sy, 300, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#fff1c2';
    g.beginPath(); g.arc(sx, sy, 150, Math.PI, 0); g.fill();
    g.fillStyle = 'rgba(255,138,107,0.9)';
    for (let i = 0; i < 5; i++) g.fillRect(sx - 160, sy - 18 - i * 26, 320, 5 + i * 1.5);
    // Wolken
    const cloud = (x, y, s) => {
      g.fillStyle = 'rgba(255,255,255,0.85)';
      for (const [dx, dy, r] of [[0, 0, 30], [32, -12, 36], [70, 0, 28], [36, 8, 30]]) {
        g.beginPath(); g.arc(x + dx * s, y + dy * s, r * s, 0, Math.PI * 2); g.fill();
      }
    };
    cloud(420, 110, 1.2); cloud(1180, 70, 0.9); cloud(2800, 95, 1.1); cloud(3500, 60, 0.8); cloud(1900, 150, 0.7);
    // Meer mit Wellenbändern
    const seaY = H * 0.74;
    const sea = g.createLinearGradient(0, seaY, 0, H);
    sea.addColorStop(0, '#1fa8c9');
    sea.addColorStop(1, '#0f6f96');
    g.fillStyle = sea;
    g.fillRect(0, seaY, W, H - seaY);
    g.strokeStyle = 'rgba(255,255,255,0.55)';
    g.lineWidth = 4;
    for (let row = 0; row < 3; row++) {
      g.beginPath();
      for (let x = 0; x <= W; x += 8) g.lineTo(x, seaY + 22 + row * 34 + Math.sin(x / 60 + row) * 6);
      g.stroke();
    }
    // Inseln mit Palmen
    const palm = (x, base, s, lean) => {
      g.strokeStyle = '#3c2a44'; g.fillStyle = '#3c2a44';
      g.lineWidth = 11 * s;
      g.lineCap = 'round';
      const tx = x + lean * 60 * s, ty = base - 210 * s;
      g.beginPath(); g.moveTo(x, base); g.quadraticCurveTo(x + lean * 10 * s, base - 120 * s, tx, ty); g.stroke();
      for (let k = 0; k < 7; k++) {
        const a = -Math.PI / 2 + (k - 3) * 0.5;
        g.lineWidth = 10 * s;
        g.beginPath();
        g.moveTo(tx, ty);
        g.quadraticCurveTo(tx + Math.cos(a) * 80 * s, ty + Math.sin(a) * 50 * s - 26 * s, tx + Math.cos(a) * 150 * s, ty + Math.sin(a) * 30 * s + 40 * s);
        g.stroke();
      }
    };
    const island = (x, w, h) => {
      g.fillStyle = '#3c2a44';
      g.beginPath(); g.ellipse(x, seaY + 4, w, h, 0, Math.PI, 0); g.fill();
    };
    island(330, 280, 50); palm(260, seaY - 20, 1.05, 0.4); palm(400, seaY - 30, 0.8, -0.5);
    island(3760, 300, 60); palm(3700, seaY - 30, 1.1, -0.4); palm(3850, seaY - 20, 0.75, 0.6);
    // Logo
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '800 150px "Fredoka", "Trebuchet MS", sans-serif';
    g.lineJoin = 'round';
    g.lineWidth = 22;
    g.strokeStyle = '#3c2a44';
    g.strokeText('SportsBay Lanes', W / 2, H * 0.36);
    g.fillStyle = '#fffaf0';
    g.fillText('SportsBay Lanes', W / 2, H * 0.36);
    // Bahnnummern (Kreise) über jeder Bahn
    LANE_X.forEach((x, i) => {
      const u = ((x + HALL.wallX) / span) * W;
      const y = H - 52;
      g.fillStyle = i + 1 === PLAYER_LANE ? '#ffd166' : '#fffaf0';
      g.beginPath(); g.arc(u, y, 36, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#3c2a44';
      g.font = '800 46px "Fredoka", "Trebuchet MS", sans-serif';
      g.fillText(String(i + 1), u, y + 2);
    });
  });
}

/** Strand hinter den Fenstern */
function beachTexture() {
  return canvasTexture(2048, 1024, (g, W, H) => {
    const sky = g.createLinearGradient(0, 0, 0, H * 0.62);
    sky.addColorStop(0, '#4aa6ec');
    sky.addColorStop(1, '#c9ecff');
    g.fillStyle = sky;
    g.fillRect(0, 0, W, H);
    const cloud = (x, y, s) => {
      g.fillStyle = 'rgba(255,255,255,0.95)';
      for (const [dx, dy, r] of [[0, 0, 40], [45, -18, 50], [100, 0, 38], [50, 12, 40], [-40, 8, 30]]) {
        g.beginPath(); g.arc(x + dx * s, y + dy * s, r * s, 0, Math.PI * 2); g.fill();
      }
    };
    cloud(300, 220, 1.3); cloud(900, 150, 1); cloud(1500, 260, 1.4); cloud(1850, 120, 0.8);
    const seaY = H * 0.6;
    const sea = g.createLinearGradient(0, seaY, 0, H * 0.75);
    sea.addColorStop(0, '#1b9cc4'); sea.addColorStop(1, '#3fd0d8');
    g.fillStyle = sea;
    g.fillRect(0, seaY, W, H * 0.15);
    g.fillStyle = '#ffffff';
    for (let x = 0; x < W; x += 6) g.fillRect(x, H * 0.75 + Math.sin(x / 40) * 4, 6, 6);
    const sand = g.createLinearGradient(0, H * 0.75, 0, H);
    sand.addColorStop(0, '#f3dcaa'); sand.addColorStop(1, '#e3c385');
    g.fillStyle = sand;
    g.fillRect(0, H * 0.755, W, H);
    // Palmen
    const palm = (x, s) => {
      const base = H * 0.95, tx = x + 40 * s, ty = base - 520 * s;
      g.strokeStyle = '#8a6240'; g.lineWidth = 26 * s; g.lineCap = 'round';
      g.beginPath(); g.moveTo(x, base); g.quadraticCurveTo(x + 10 * s, base - 300 * s, tx, ty); g.stroke();
      g.strokeStyle = '#2f9e55';
      for (let k = 0; k < 8; k++) {
        const a = -Math.PI / 2 + (k - 3.5) * 0.48;
        g.lineWidth = 22 * s;
        g.beginPath(); g.moveTo(tx, ty);
        g.quadraticCurveTo(tx + Math.cos(a) * 150 * s, ty + Math.sin(a) * 90 * s - 40 * s, tx + Math.cos(a) * 280 * s, ty + Math.sin(a) * 60 * s + 90 * s);
        g.stroke();
      }
    };
    palm(180, 1); palm(760, 0.75); palm(1300, 1.1); palm(1880, 0.85);
  });
}

function carpetTexture() {
  return canvasTexture(512, 512, (g, W, H) => {
    g.fillStyle = '#1f4e5f';
    g.fillRect(0, 0, W, H);
    const cols = ['#ff8a6b', '#ffd166', '#5ad1c8', '#ffffff'];
    for (let i = 0; i < 60; i++) {
      g.strokeStyle = cols[i % cols.length];
      g.globalAlpha = 0.55;
      g.lineWidth = 5;
      const x = R(0, W), y = R(0, H), a = R(0, Math.PI);
      g.beginPath();
      if (i % 3 === 0) g.arc(x, y, 10, 0, Math.PI * 2);
      else { g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * 20, y + Math.sin(a) * 20 + 14, x + Math.cos(a) * 34, y + Math.sin(a) * 34); }
      g.stroke();
    }
    g.globalAlpha = 1;
  }, { repeat: [10, 10] });
}

function kickbackTexture(color) {
  return canvasTexture(512, 256, (g, W, H) => {
    g.fillStyle = color;
    g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(255,255,255,0.55)';
    g.lineWidth = 9;
    for (let k = 0; k < 3; k++) {
      g.beginPath();
      for (let x = 0; x <= W; x += 8) g.lineTo(x, H * 0.32 + k * 42 + Math.sin(x / 34) * 10);
      g.stroke();
    }
    g.fillStyle = 'rgba(0,0,0,0.12)';
    g.fillRect(0, H - 18, W, 18);
  });
}

// ---------- Spiegelnde Böden ----------

/**
 * Glänzender Boden, der die Spiegelung (planare Reflexion) einmischt.
 * refl: { tex: {value}, mat: {value}, on: {value} } wird vom Szenenobjekt jedes Bild aktualisiert.
 */
export function reflectiveMaterial(params, refl, strength = 0.32, blur = 0.0035) {
  const m = new THREE.MeshPhysicalMaterial(params);
  m.onBeforeCompile = (sh) => {
    sh.uniforms.tRefl = refl.tex;
    sh.uniforms.uReflMat = refl.mat;
    sh.uniforms.uReflOn = refl.on;
    sh.uniforms.uReflStrength = { value: strength };
    sh.uniforms.uReflBlur = { value: blur };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform mat4 uReflMat;\nvarying vec4 vReflCoord;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n  vReflCoord = uReflMat * (modelMatrix * vec4(transformed, 1.0));');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D tRefl;\nuniform float uReflStrength, uReflBlur, uReflOn;\nvarying vec4 vReflCoord;')
      .replace('#include <opaque_fragment>', `
        if (uReflOn > 0.5) {
          vec2 ruv = vReflCoord.xy / vReflCoord.w;
          vec2 bl = vec2(uReflBlur, uReflBlur * 1.8);
          vec3 rc = texture2D(tRefl, ruv).rgb * 0.28;
          rc += texture2D(tRefl, ruv + vec2(bl.x, 0.0)).rgb * 0.18;
          rc += texture2D(tRefl, ruv - vec2(bl.x, 0.0)).rgb * 0.18;
          rc += texture2D(tRefl, ruv + vec2(0.0, bl.y)).rgb * 0.18;
          rc += texture2D(tRefl, ruv - vec2(0.0, bl.y)).rgb * 0.18;
          float rf = 0.3 + 0.7 * pow(1.0 - saturate(dot(normal, geometryViewDir)), 3.0);
          outgoingLight = mix(outgoingLight, rc, uReflStrength * rf);
        }
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'reflfloor';
  return m;
}

// ---------- Aufbau ----------

/**
 * Baut die Halle in die Szene. Gibt Teile zurück, die die Szene später braucht:
 * { floors: Gruppe der spiegelnden Böden, monitors: [{ x, mesh, tex, canvas }], pinSpots }
 */
export function buildHall(scene, refl, opts = {}) {
  const out = { floors: new THREE.Group(), monitors: [], lights: [] };
  scene.add(out.floors);
  const shadowSize = opts.shadowSize || 2048;

  // --- Licht ---
  scene.add(new THREE.HemisphereLight('#fff4e4', '#5a4030', 0.55));
  // Deckenlicht von oben (wirft die Schatten von Kugel und Arm auf die Bahn)
  const top = new THREE.DirectionalLight('#fff3e2', 1.5);
  top.position.set(0.6, 12, -8.5);
  top.target.position.set(0, 0, -8.5);
  top.castShadow = true;
  top.shadow.mapSize.set(Math.min(1024, shadowSize), Math.min(4096, shadowSize * 2));
  top.shadow.camera.up.set(0, 0, -1); // Schattenkarte entlang der Bahn ausrichten
  Object.assign(top.shadow.camera, { left: -1.6, right: 1.6, top: 11.5, bottom: -11.5, near: 4, far: 16 });
  top.shadow.bias = -0.0004;
  top.shadow.normalBias = 0.015;
  top.shadow.radius = 3;
  scene.add(top, top.target);
  // Licht unter der Kunsttafel auf die Pins der Spielerbahn
  const spot = new THREE.SpotLight('#fff6ea', 22, 9, 0.62, 0.7, 1.6);
  spot.position.set(0, 2.1, -16.6);
  spot.target.position.set(0, 0, -18.7);
  spot.castShadow = true;
  spot.shadow.mapSize.set(1024, 1024);
  spot.shadow.bias = -0.0005;
  spot.shadow.radius = 3;
  spot.shadow.camera.near = 0.5; spot.shadow.camera.far = 6;
  scene.add(spot, spot.target);
  for (const x of LANE_X) {
    if (x === 0) continue;
    if (Math.abs(x) > 4.5) continue;
    const p = new THREE.PointLight('#fff1de', 3, 5, 1.6);
    p.position.set(x, 0.9, -17.7);
    scene.add(p);
  }
  // Fensterlicht von den Seiten
  for (const s of [-1, 1]) {
    const w = new THREE.DirectionalLight('#dff1ff', 0.45);
    w.position.set(s * 10, 4, -6);
    w.target.position.set(0, 0, -8);
    scene.add(w, w.target);
  }

  // --- Materialien ---
  const laneMat = reflectiveMaterial({ map: laneTexture(), roughness: 0.36, clearcoat: 1, clearcoatRoughness: 0.05 }, refl, 0.34, 0.0028);
  const apprMat = reflectiveMaterial({ map: approachTexture(), roughness: 0.42, clearcoat: 0.8, clearcoatRoughness: 0.12 }, refl, 0.2, 0.005);
  const gutterMat = new THREE.MeshPhysicalMaterial({ color: '#7d8a96', roughness: 0.3, metalness: 0.65, clearcoat: 0.6, side: THREE.DoubleSide });
  const capMat = new THREE.MeshPhysicalMaterial({ color: '#1d8f93', roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.08 });
  const capStripe = new THREE.MeshPhysicalMaterial({ color: '#f6efe2', roughness: 0.35, clearcoat: 0.6 });
  const kickMats = [new THREE.MeshStandardMaterial({ map: kickbackTexture('#ff7b6b'), roughness: 0.55 }), new THREE.MeshStandardMaterial({ map: kickbackTexture('#2bb3b1'), roughness: 0.55 })];
  const darkMat = new THREE.MeshStandardMaterial({ color: '#10161d', roughness: 0.95 });

  // --- Bahnen ---
  for (const [i, x0] of LANE_X.entries()) {
    const lane = new THREE.Mesh(new THREE.PlaneGeometry(2 * L.half, LANE_LEN), laneMat);
    lane.rotation.x = -Math.PI / 2;
    lane.position.set(x0, 0, -LANE_LEN / 2);
    lane.receiveShadow = true;
    out.floors.add(lane);
    const appr = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 5), apprMat);
    appr.rotation.x = -Math.PI / 2;
    appr.position.set(x0, 0, 2.5);
    appr.receiveShadow = true;
    out.floors.add(appr);
    for (const s of [-1, 1]) {
      const gut = new THREE.Mesh(new THREE.CylinderGeometry(L.gutterHalf, L.gutterHalf, LANE_LEN + 0.6, 28, 1, true, Math.PI / 2, Math.PI), gutterMat);
      gut.rotation.x = Math.PI / 2;
      gut.position.set(x0 + s * L.gutterX, 0, -LANE_LEN / 2 - 0.3);
      gut.receiveShadow = true;
      scene.add(gut);
    }
    // Kickbacks am Pin-Deck
    for (const s of [-1, 1]) {
      const kb = new THREE.Mesh(new THREE.BoxGeometry(0.05, HALL.maskBottom, 2.9), kickMats[(i + (s > 0 ? 1 : 0)) % 2]);
      kb.position.set(x0 + s * 0.79, HALL.maskBottom / 2, -18.75);
      kb.receiveShadow = true;
      scene.add(kb);
    }
    // Pin-Deck-Rückwand und Grube
    const pit = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.3, 1.2), darkMat);
    pit.position.set(x0, -0.2, -19.8);
    scene.add(pit);
  }
  // Abdeckungen zwischen den Bahnen (mit hellem Streifen und Bahnnummer)
  const capGeo = new RoundedBoxGeometry(0.36, 0.05, LANE_LEN + 5.2, 3, 0.02);
  const stripeGeo = new THREE.BoxGeometry(0.04, 0.004, LANE_LEN + 5.2);
  const bounds = [];
  for (let k = 0; k <= LANE_X.length; k++) bounds.push(LANE_X[0] - LANE_PITCH / 2 + k * LANE_PITCH);
  for (const bx of bounds) {
    const cap = new THREE.Mesh(capGeo, capMat);
    cap.position.set(bx, 0.012, -LANE_LEN / 2 + 2.6);
    cap.receiveShadow = true;
    scene.add(cap);
    const st = new THREE.Mesh(stripeGeo, capStripe);
    st.position.set(bx, 0.039, -LANE_LEN / 2 + 2.6);
    scene.add(st);
  }

  // --- Boden außerhalb der Bahnen, Wände, Decke ---
  const carpet = new THREE.Mesh(new THREE.PlaneGeometry(40, 50), new THREE.MeshStandardMaterial({ map: carpetTexture(), roughness: 0.95 }));
  carpet.rotation.x = -Math.PI / 2;
  carpet.position.set(0, -0.01, -6);
  carpet.receiveShadow = true;
  scene.add(carpet);

  const plaster = new THREE.MeshStandardMaterial({ color: '#f4ead8', roughness: 0.9 });
  const woodPanel = new THREE.MeshStandardMaterial({ map: canvasTexture(1024, 256, (g, W, H) => {
    for (let i = 0; i < 16; i++) maple(g, i * (W / 16), 0, W / 16 + 0.5, H, 48 + R(-5, 5), R, { lines: 4, pores: 20 });
    for (let i = 0; i < 16; i++) { g.fillStyle = 'rgba(40,20,8,0.5)'; g.fillRect(i * (W / 16), 0, 2, H); }
  }, { repeat: [6, 1] }), roughness: 0.6 });
  const frameMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.4 });
  const beach = new THREE.MeshBasicMaterial({ map: beachTexture(), fog: false });
  beach.color.setScalar(1.25);
  const zFront = 6, zBack = HALL.maskZ;
  const wallLen = zFront - zBack;
  const winZ = [-2.4, -6.2, -10.0, -13.8];
  const winW = 2.6, winY0 = 1.5, winY1 = 3.7;
  for (const s of [-1, 1]) {
    const x = s * HALL.wallX;
    const add = (w, h, d, px, py, pz, m) => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
      b.position.set(px, py, pz);
      b.receiveShadow = true;
      scene.add(b);
      return b;
    };
    add(0.2, 1.1, wallLen, x + s * 0.1, 0.55, (zFront + zBack) / 2, woodPanel);
    add(0.2, winY0 - 1.1, wallLen, x + s * 0.1, (1.1 + winY0) / 2, (zFront + zBack) / 2, plaster);
    add(0.2, HALL.ceil - winY1, wallLen, x + s * 0.1, (winY1 + HALL.ceil) / 2, (zFront + zBack) / 2, plaster);
    // Pfeiler zwischen den Fenstern
    let prev = zFront;
    for (const wz of winZ) {
      const a = wz + winW / 2;
      if (prev > a) add(0.2, winY1 - winY0, prev - a, x + s * 0.1, (winY0 + winY1) / 2, (prev + a) / 2, plaster);
      prev = wz - winW / 2;
      // Fensterrahmen
      for (const [w, h, d, py, pz] of [
        [0.26, 0.08, winW, winY0, wz], [0.26, 0.08, winW, winY1, wz],
        [0.26, winY1 - winY0, 0.08, (winY0 + winY1) / 2, wz - winW / 2], [0.26, winY1 - winY0, 0.08, (winY0 + winY1) / 2, wz + winW / 2],
        [0.18, winY1 - winY0, 0.05, (winY0 + winY1) / 2, wz], [0.18, 0.05, winW, winY0 + (winY1 - winY0) * 0.62, wz],
      ]) add(w, h, d, x, py, pz, frameMat);
    }
    if (prev > zBack) add(0.2, winY1 - winY0, prev - zBack, x + s * 0.1, (winY0 + winY1) / 2, (prev + zBack) / 2, plaster);
    // Strand draußen
    const view = new THREE.Mesh(new THREE.PlaneGeometry(30, 12), beach);
    view.position.set(s * 13, 3.2, -7);
    view.rotation.y = -s * Math.PI / 2;
    scene.add(view);
  }
  // Decke mit Holzlamellen und runden Lichtern
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(2 * HALL.wallX + 0.4, 30), new THREE.MeshStandardMaterial({ color: '#1e3a4c', roughness: 0.9 }));
  ceil.rotation.x = Math.PI / 2;
  ceil.position.set(0, HALL.ceil, -6);
  scene.add(ceil);
  const slatMat = new THREE.MeshStandardMaterial({ map: canvasTexture(1024, 64, (g, W, H) => maple(g, 0, 0, W, H, 55, R, { lines: 3, pores: 30 }), {}), roughness: 0.55 });
  const slatGeo = new THREE.BoxGeometry(2 * HALL.wallX, 0.16, 0.22);
  const lightGeo = new THREE.CircleGeometry(0.16, 32);
  const lampMat = new THREE.MeshBasicMaterial({ color: '#fff1d6' });
  lampMat.color.setScalar(3.2);
  const ringMat = new THREE.MeshStandardMaterial({ color: '#d9dde2', roughness: 0.3, metalness: 0.6 });
  const ringGeo = new THREE.TorusGeometry(0.17, 0.025, 10, 32);
  for (let z = 4; z > -17; z -= 1.5) {
    const slat = new THREE.Mesh(slatGeo, slatMat);
    slat.position.set(0, HALL.ceil - 0.09, z);
    scene.add(slat);
    if (z < 3 && z > -16.5) {
      for (const x of LANE_X) {
        const l = new THREE.Mesh(lightGeo, lampMat);
        l.rotation.x = Math.PI / 2;
        l.position.set(x, HALL.ceil - 0.012, z - 0.75);
        scene.add(l);
        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.rotation.x = Math.PI / 2;
        ring.position.copy(l.position);
        scene.add(ring);
      }
    }
  }
  // Leuchtbänder an den Wänden oben
  for (const s of [-1, 1]) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, wallLen), new THREE.MeshBasicMaterial({ color: s < 0 ? '#ff8a6b' : '#5ad1c8' }));
    strip.material.color.multiplyScalar(2.4);
    strip.position.set(s * (HALL.wallX - 0.06), 3.95, (zFront + zBack) / 2);
    scene.add(strip);
  }

  // --- Kunsttafel über den Pins, Pinsetter-Verkleidung ---
  const maskW = 2 * HALL.wallX;
  const maskH = HALL.maskTop - HALL.maskBottom;
  const maskTex = maskingTexture();
  const maskMat = new THREE.MeshStandardMaterial({ map: maskTex, emissiveMap: maskTex, emissive: '#ffffff', emissiveIntensity: 0.55, roughness: 0.6 });
  const mask = new THREE.Mesh(new THREE.PlaneGeometry(maskW, maskH), maskMat);
  mask.position.set(0, (HALL.maskBottom + HALL.maskTop) / 2, HALL.maskZ);
  scene.add(mask);
  const maskFrame = new THREE.Mesh(new THREE.BoxGeometry(maskW, 0.08, 0.3), new THREE.MeshStandardMaterial({ color: '#fbf6ec', roughness: 0.5 }));
  maskFrame.position.set(0, HALL.maskBottom - 0.04, HALL.maskZ - 0.1);
  scene.add(maskFrame);
  const maskFrame2 = maskFrame.clone();
  maskFrame2.position.y = HALL.maskTop + 0.04;
  scene.add(maskFrame2);
  // Leuchtleiste unter der Tafel
  const glow = new THREE.Mesh(new THREE.BoxGeometry(maskW, 0.03, 0.06), new THREE.MeshBasicMaterial({ color: '#fff3dc' }));
  glow.material.color.multiplyScalar(1.6);
  glow.position.set(0, HALL.maskBottom - 0.09, HALL.maskZ - 0.15);
  scene.add(glow);
  // Wand über der Tafel und Gehäuse dahinter
  const above = new THREE.Mesh(new THREE.PlaneGeometry(maskW, HALL.ceil - HALL.maskTop), new THREE.MeshStandardMaterial({ color: '#1e3a4c', roughness: 0.85 }));
  above.position.set(0, (HALL.maskTop + HALL.ceil) / 2, HALL.maskZ - 0.02);
  scene.add(above);
  const housing = new THREE.Mesh(new THREE.BoxGeometry(maskW, 3.0, 3.2), new THREE.MeshStandardMaterial({ color: '#141c24', roughness: 0.9, side: THREE.BackSide }));
  housing.position.set(0, 1.4, -19.0);
  scene.add(housing);
  const curtain = new THREE.Mesh(new THREE.PlaneGeometry(maskW, 1.6), new THREE.MeshStandardMaterial({ color: '#07090c', roughness: 1 }));
  curtain.position.set(0, 0.6, HALL.backZ);
  scene.add(curtain);

  // --- Anzeigetafeln über den Bahnen ---
  const monFrame = new RoundedBoxGeometry(1.42, 0.66, 0.08, 4, 0.03);
  const monFrameMat = new THREE.MeshStandardMaterial({ color: '#20262e', roughness: 0.4, metalness: 0.3 });
  const rodMat = new THREE.MeshStandardMaterial({ color: '#c9ced6', roughness: 0.3, metalness: 0.8 });
  for (const [i, x] of LANE_X.entries()) {
    const g = new THREE.Group();
    g.position.set(x, 2.95, -5.6);
    g.rotation.x = 0.12;
    const frame = new THREE.Mesh(monFrame, monFrameMat);
    g.add(frame);
    const canvas = document.createElement('canvas');
    canvas.width = 1024; canvas.height = 448;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const screenMat = new THREE.MeshBasicMaterial({ map: tex });
    screenMat.color.setScalar(1.15);
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(1.32, 0.578), screenMat);
    screen.position.z = 0.042;
    g.add(screen);
    for (const s of [-1, 1]) {
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, HALL.ceil - 2.95, 8), rodMat);
      rod.position.set(s * 0.5, (HALL.ceil - 2.95) / 2 + 0.3, 0);
      g.add(rod);
    }
    scene.add(g);
    out.monitors.push({ lane: i + 1, x, canvas, tex });
  }

  // --- Wimpelketten ---
  const flagCols = ['#ff7b6b', '#ffd166', '#2bb3b1', '#ffffff', '#7b8cff'];
  const tri = new THREE.Shape();
  tri.moveTo(-0.09, 0); tri.lineTo(0.09, 0); tri.lineTo(0, -0.2); tri.closePath();
  const flagGeo = new THREE.ShapeGeometry(tri);
  const flagMat = new THREE.MeshStandardMaterial({ roughness: 0.7, side: THREE.DoubleSide });
  const rows = [-1.2, -9.5];
  const perRow = 58;
  const flags = new THREE.InstancedMesh(flagGeo, flagMat, rows.length * perRow);
  const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), sc = new THREE.Vector3(1, 1, 1);
  let n = 0;
  for (const z of rows) {
    for (let k = 0; k < perRow; k++) {
      const t = k / (perRow - 1);
      const x = -HALL.wallX + t * 2 * HALL.wallX;
      const sag = 0.55 * (1 - (2 * t - 1) ** 2);
      pos.set(x, 4.05 - sag, z);
      q.setFromEuler(new THREE.Euler(0, R(-0.25, 0.25), R(-0.06, 0.06)));
      mtx.compose(pos, q, sc);
      flags.setMatrixAt(n, mtx);
      flags.setColorAt(n, new THREE.Color(flagCols[k % flagCols.length]));
      n++;
    }
    const pts = [];
    for (let k = 0; k <= 40; k++) {
      const t = k / 40;
      pts.push(new THREE.Vector3(-HALL.wallX + t * 2 * HALL.wallX, 4.05 - 0.55 * (1 - (2 * t - 1) ** 2), z));
    }
    const line = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 60, 0.006, 5), rodMat);
    scene.add(line);
  }
  scene.add(flags);

  out.spot = spot;
  out.top = top;
  out.mask = mask;
  return out;
}

/** Anzeigetafel zeichnen. data: { title, rows: [{ name, color, frames: [{marks, score}], total, active }] } */
export function drawMonitor(mon, data) {
  const c = mon.canvas;
  const g = c.getContext('2d');
  const W = c.width, H = c.height;
  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#16324a');
  bg.addColorStop(1, '#0c1d2c');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#ffd166';
  g.fillRect(0, 0, W, 56);
  g.fillStyle = '#16324a';
  g.font = '800 34px "Fredoka", "Trebuchet MS", sans-serif';
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  g.fillText(`Bahn ${mon.lane}`, 22, 30);
  g.textAlign = 'right';
  g.fillText(data.title || 'SportsBay Lanes', W - 22, 30);
  const rows = (data.rows || []).slice(0, 4);
  const nF = data.frames || 10;
  const top = 70;
  const rowH = Math.min(92, (H - top - 10) / Math.max(1, rows.length));
  rows.forEach((r, i) => {
    const y = top + i * rowH;
    g.fillStyle = r.active ? 'rgba(255,209,102,0.18)' : 'rgba(255,255,255,0.05)';
    g.fillRect(10, y, W - 20, rowH - 8);
    g.fillStyle = r.color || '#fff';
    g.beginPath(); g.arc(40, y + (rowH - 8) / 2, 15, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#ffffff';
    g.textAlign = 'left';
    g.font = `700 ${Math.round(rowH * 0.34)}px "Fredoka", "Trebuchet MS", sans-serif`;
    const name = (r.name || '').slice(0, 10);
    g.fillText(name, 64, y + (rowH - 8) / 2);
    const fx0 = 250, fw = (W - fx0 - 120) / nF;
    for (let f = 0; f < nF; f++) {
      const fr = r.frames?.[f];
      const x = fx0 + f * fw;
      g.strokeStyle = 'rgba(255,255,255,0.25)';
      g.lineWidth = 2;
      g.strokeRect(x + 2, y + 4, fw - 4, rowH - 16);
      if (!fr) continue;
      g.fillStyle = '#ffffff';
      g.textAlign = 'center';
      g.font = `700 ${Math.round(rowH * 0.24)}px "Fredoka", sans-serif`;
      g.fillText((fr.marks || []).join(' '), x + fw / 2, y + rowH * 0.3);
      if (fr.score != null) {
        g.fillStyle = '#ffd166';
        g.font = `800 ${Math.round(rowH * 0.28)}px "Fredoka", sans-serif`;
        g.fillText(String(fr.score), x + fw / 2, y + rowH * 0.62);
      }
    }
    g.textAlign = 'right';
    g.fillStyle = '#ffffff';
    g.font = `800 ${Math.round(rowH * 0.4)}px "Fredoka", sans-serif`;
    g.fillText(String(r.total ?? 0), W - 24, y + (rowH - 8) / 2);
  });
  if (!rows.length) {
    g.textAlign = 'center';
    g.fillStyle = '#ffffff';
    g.font = '800 64px "Fredoka", sans-serif';
    g.fillText('Willkommen!', W / 2, H * 0.55);
  }
  mon.tex.needsUpdate = true;
}
