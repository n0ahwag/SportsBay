// 3D-Darstellung Tischtennis am Strand (Three.js). Die Physik kommt aus sim.js.
import * as THREE from 'three';
import { T, HL, HW } from './sim.js';

const rand = (a, b) => a + Math.random() * (b - a);
const BALL_VIS = 0.034; // sichtbarer Radius: etwas größer als echt, damit man ihn gut sieht

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function skyTexture() {
  return canvasTex(16, 512, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#3fa9ef');
    gr.addColorStop(0.55, '#8fd6fb');
    gr.addColorStop(1, '#d9f3ff');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
  });
}

function sandTexture() {
  const t = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#efd39c';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) {
      g.fillStyle = `hsla(${rand(34, 44)}, ${rand(40, 70)}%, ${rand(62, 86)}%, ${rand(0.25, 0.6)})`;
      g.fillRect(rand(0, w), rand(0, h), rand(1, 2.5), rand(1, 2.5));
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(10, 10);
  return t;
}

function deckTexture() {
  const t = canvasTex(512, 512, (g, w, h) => {
    const n = 8, bw = w / n;
    for (let i = 0; i < n; i++) {
      const l = rand(56, 64);
      g.fillStyle = `hsl(${rand(26, 32)}, ${rand(42, 52)}%, ${l}%)`;
      g.fillRect(i * bw, 0, bw, h);
      for (let k = 0; k < 5; k++) {
        g.strokeStyle = `hsla(25, 45%, ${l - 15}%, ${rand(0.1, 0.22)})`;
        g.beginPath();
        const x = i * bw + rand(2, bw - 2);
        g.moveTo(x, 0);
        for (let y = 0; y <= h; y += 32) g.lineTo(x + Math.sin(y * 0.02 + k) * 2, y);
        g.stroke();
      }
      g.fillStyle = 'rgba(70,40,15,0.35)';
      g.fillRect(i * bw, 0, 2, h);
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2, 2);
  return t;
}

function netTexture() {
  const t = canvasTex(256, 32, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.strokeStyle = 'rgba(255,255,255,0.75)';
    g.lineWidth = 1;
    for (let x = 0; x <= w; x += 4) { g.beginPath(); g.moveTo(x + 0.5, 0); g.lineTo(x + 0.5, h); g.stroke(); }
    for (let y = 0; y <= h; y += 4) { g.beginPath(); g.moveTo(0, y + 0.5); g.lineTo(w, y + 0.5); g.stroke(); }
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, w, 4);
  });
  t.wrapS = THREE.RepeatWrapping;
  t.repeat.set(4, 1);
  return t;
}

function shadowTexture() {
  return canvasTex(64, 64, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    gr.addColorStop(0, 'rgba(0,0,0,0.55)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
  });
}

// ---------- Spielfigur mit Schläger ----------

function makePlayer(color) {
  const g = new THREE.Group();
  const skin = new THREE.MeshStandardMaterial({ color: '#f2c29b', roughness: 0.7 });
  const shirt = new THREE.MeshStandardMaterial({ color, roughness: 0.55 });
  const shorts = new THREE.MeshStandardMaterial({ color: '#2b2d42', roughness: 0.8 });
  const shoe = new THREE.MeshStandardMaterial({ color: '#f5f5f5', roughness: 0.6 });
  const add = (geo, mat, x, y, z, parent = g) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m;
  };
  const body = new THREE.Group(); g.add(body);
  for (const s of [-1, 1]) {
    add(new THREE.CapsuleGeometry(0.07, 0.36, 6, 12), skin, s * 0.11, 0.3, 0);
    add(new THREE.CapsuleGeometry(0.085, 0.18, 6, 12), shorts, s * 0.1, 0.62, 0);
    add(new THREE.BoxGeometry(0.11, 0.07, 0.24), shoe, s * 0.11, 0.035, -0.04);
  }
  add(new THREE.CapsuleGeometry(0.19, 0.36, 8, 16), shirt, 0, 1.05, 0, body);
  const head = add(new THREE.SphereGeometry(0.135, 24, 16), skin, 0, 1.52, 0, body);
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.142, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), shirt);
  cap.position.y = 0.02; head.add(cap);
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.015, 20, 1, false, 0, Math.PI), shirt);
  brim.rotation.y = Math.PI / 2; brim.position.set(0, 0.03, -0.1); head.add(brim);

  // Arme: Drehpunkt an der Schulter. side = +1 rechts, -1 links (im Körper-System, Blick nach -z)
  const arms = {};
  for (const s of [-1, 1]) {
    const sh = new THREE.Group(); sh.position.set(s * 0.25, 1.27, 0); body.add(sh);
    const upper = new THREE.Group(); sh.add(upper);
    add(new THREE.CapsuleGeometry(0.05, 0.26, 6, 12), shirt, 0, -0.16, 0, upper);
    const elbow = new THREE.Group(); elbow.position.y = -0.32; upper.add(elbow);
    add(new THREE.CapsuleGeometry(0.045, 0.24, 6, 12), skin, 0, -0.14, 0, elbow);
    const hand = new THREE.Group(); hand.position.y = -0.3; elbow.add(hand);
    add(new THREE.SphereGeometry(0.05, 12, 8), skin, 0, 0, 0, hand);
    arms[s] = { sh, upper, elbow, hand };
  }
  // Schläger
  const paddle = new THREE.Group();
  const red = new THREE.MeshStandardMaterial({ color: '#d62839', roughness: 0.6 });
  const black = new THREE.MeshStandardMaterial({ color: '#1d1d24', roughness: 0.6 });
  const wood = new THREE.MeshStandardMaterial({ color: '#d9a066', roughness: 0.7 });
  const face1 = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.078, 0.006, 28), red);
  face1.position.y = 0.0035;
  const face2 = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.078, 0.006, 28), black);
  face2.position.y = -0.0035;
  const blade = new THREE.Group();
  blade.add(face1, face2);
  blade.rotation.z = Math.PI / 2; // Schlagfläche steht senkrecht
  blade.position.y = -0.17;
  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.1, 0.022), wood);
  handle.position.y = -0.05;
  paddle.add(blade, handle);
  for (const m of [face1, face2, handle]) m.castShadow = true;
  g.userData = { body, arms, paddle, shirt };
  return g;
}

function makePalm(h, lean) {
  const g = new THREE.Group();
  const trunkMat = new THREE.MeshStandardMaterial({ color: '#9b7048', roughness: 0.9 });
  const leafMat = new THREE.MeshStandardMaterial({ color: '#2f9e44', roughness: 0.7, side: THREE.DoubleSide });
  const n = 7;
  let x = 0, y = 0;
  for (let i = 0; i < n; i++) {
    const seg = new THREE.Mesh(new THREE.CylinderGeometry(0.13 - i * 0.008, 0.16 - i * 0.008, h / n + 0.04, 10), trunkMat);
    x += lean * (i / n) * 0.18;
    y += h / n;
    seg.position.set(x, y - h / n / 2, 0);
    seg.rotation.z = -lean * 0.12 * (i / n);
    seg.castShadow = true;
    g.add(seg);
  }
  for (let i = 0; i < 7; i++) {
    const leaf = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.42, 6, 1), leafMat);
    const pos = leaf.geometry.attributes.position;
    for (let k = 0; k < pos.count; k++) {
      const lx = pos.getX(k);
      pos.setY(k, pos.getY(k) * (1 - Math.abs(lx) / 0.95));
      pos.setZ(k, -Math.pow(Math.max(0, lx + 0.85) / 1.7, 2) * 0.7);
    }
    leaf.geometry.computeVertexNormals();
    leaf.geometry.translate(0.85, 0, 0);
    const piv = new THREE.Group();
    piv.position.set(x, y, 0);
    piv.rotation.y = (i / 7) * Math.PI * 2 + rand(-0.2, 0.2);
    leaf.rotation.x = Math.PI / 2;
    leaf.rotation.y = rand(0.15, 0.4);
    piv.add(leaf);
    leaf.castShadow = true;
    g.add(piv);
  }
  return g;
}

// ---------- Szene ----------

export class PongScene {
  constructor(container) {
    this.container = container;
    const r = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.0;
    container.appendChild(r.domElement);
    this.renderer = r;
    this.canvas = r.domElement;

    this.scene = new THREE.Scene();
    this.scene.background = skyTexture();
    this.scene.fog = new THREE.Fog('#bfe8fb', 26, 70);
    this.camera = new THREE.PerspectiveCamera(48, 1, 0.05, 120);
    this.camPos = new THREE.Vector3(0, 2.1, 4.4);
    this.camLook = new THREE.Vector3(0, 0.75, -1.1);
    this.camera.position.copy(this.camPos);
    this.scene.add(this.camera); // Kamera im Szenengraph: der eigene Schläger hängt an ihr
    this.view = 'single';

    this.buildWorld();
    this.buildTable();
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(BALL_VIS, 24, 16),
      new THREE.MeshStandardMaterial({ color: '#ff9426', roughness: 0.35, emissive: '#ff7a00', emissiveIntensity: 0.15 }));
    this.ball.castShadow = true;
    this.scene.add(this.ball);
    this.ballShadow = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.16),
      new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false }));
    this.ballShadow.rotation.x = -Math.PI / 2;
    this.scene.add(this.ballShadow);
    // Leuchtring, wenn der Ball schlagbereit ist
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.06, 0.075, 32),
      new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    this.scene.add(this.ring);
    // Spur
    this.trail = [];
    const trailMat = new THREE.MeshBasicMaterial({ color: '#ffd29a', transparent: true, opacity: 0.35, depthWrite: false });
    for (let i = 0; i < 10; i++) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(BALL_VIS * (0.85 - i * 0.06), 10, 8), trailMat.clone());
      m.visible = false;
      this.scene.add(m);
      this.trail.push(m);
    }
    this.trailPts = [];
    this.players = {};

    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.fov = w / h < 1 ? 78 : 62;
    this.camera.updateProjectionMatrix();
  }

  buildWorld() {
    const s = this.scene;
    s.add(new THREE.HemisphereLight('#ffffff', '#e3c48c', 1.25));
    const sun = new THREE.DirectionalLight('#fff3dc', 2.1);
    sun.position.set(-4, 9, 5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -6; sun.shadow.camera.right = 6;
    sun.shadow.camera.top = 6; sun.shadow.camera.bottom = -6;
    sun.shadow.camera.near = 1; sun.shadow.camera.far = 25;
    sun.shadow.bias = -0.0005;
    s.add(sun);

    const sand = new THREE.Mesh(new THREE.PlaneGeometry(140, 140),
      new THREE.MeshStandardMaterial({ map: sandTexture(), roughness: 1 }));
    sand.rotation.x = -Math.PI / 2;
    sand.position.y = -0.02;
    sand.receiveShadow = true;
    s.add(sand);
    // Holzplattform unter dem Tisch
    const deck = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.06, 9),
      new THREE.MeshStandardMaterial({ map: deckTexture(), roughness: 0.85 }));
    deck.position.y = -0.03;
    deck.receiveShadow = true;
    s.add(deck);
    // Meer am Horizont
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(260, 80),
      new THREE.MeshStandardMaterial({ color: '#2fb3d9', roughness: 0.25, metalness: 0.1 }));
    sea.rotation.x = -Math.PI / 2;
    sea.position.set(0, 0.0, -62);
    s.add(sea);
    const foam = new THREE.Mesh(new THREE.PlaneGeometry(260, 1.2),
      new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.7 }));
    foam.rotation.x = -Math.PI / 2;
    foam.position.set(0, 0.01, -22.2);
    s.add(foam);
    this.foam = foam;
    // Meer auch hinter Seite A (Blick von Spieler B)
    const sea2 = sea.clone();
    sea2.position.set(0, 0, 62);
    s.add(sea2);
    const foam2 = foam.clone();
    foam2.position.z = 22.2;
    s.add(foam2);
    // Insel mit Vulkan in der Ferne
    const island = new THREE.Mesh(new THREE.ConeGeometry(9, 6, 24),
      new THREE.MeshStandardMaterial({ color: '#4f9a5a', roughness: 1 }));
    island.position.set(-22, 1.5, -78);
    s.add(island);
    // Palmen
    const palms = [[-4.6, -3.2, 5.2, 1], [4.8, -4.6, 6, -1], [-5.6, 2.6, 4.6, 1], [5.4, 1.8, 4.2, -1], [-9, -9, 6.5, 1], [10, -11, 7, -1]];
    for (const [x, z, h, l] of palms) {
      const p = makePalm(h, l);
      p.position.set(x, 0, z);
      p.rotation.y = rand(0, Math.PI * 2);
      s.add(p);
    }
    // Sonnenschirm und Handtuch als Deko
    const umb = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.4, 8), new THREE.MeshStandardMaterial({ color: '#eeeeee' }));
    pole.position.y = 1.2;
    const top = new THREE.Mesh(new THREE.ConeGeometry(1.3, 0.5, 12, 1, true),
      new THREE.MeshStandardMaterial({ color: '#ff6b6b', roughness: 0.7, side: THREE.DoubleSide }));
    top.position.y = 2.35;
    pole.castShadow = top.castShadow = true;
    umb.add(pole, top);
    umb.position.set(3.6, 0, -1.2);
    s.add(umb);
  }

  buildTable() {
    const s = this.scene;
    const top = new THREE.Mesh(new THREE.BoxGeometry(T.W, 0.03, T.L),
      new THREE.MeshStandardMaterial({ color: '#1d5fbf', roughness: 0.45 }));
    top.position.y = T.H - 0.015;
    top.castShadow = true; top.receiveShadow = true;
    s.add(top);
    const white = new THREE.MeshBasicMaterial({ color: '#ffffff' });
    const line = (w, d, x, z) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), white);
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, T.H + 0.001, z);
      s.add(m);
    };
    line(T.W, 0.02, 0, HL - 0.01); line(T.W, 0.02, 0, -HL + 0.01);
    line(0.02, T.L, HW - 0.01, 0); line(0.02, T.L, -HW + 0.01, 0);
    line(0.004, T.L, 0, 0);
    const legMat = new THREE.MeshStandardMaterial({ color: '#3a3f4b', roughness: 0.5, metalness: 0.5 });
    for (const x of [-HW + 0.15, HW - 0.15]) for (const z of [-HL + 0.25, HL - 0.25]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, T.H - 0.03, 0.05), legMat);
      leg.position.set(x, (T.H - 0.03) / 2, z);
      leg.castShadow = true;
      s.add(leg);
    }
    const net = new THREE.Mesh(new THREE.PlaneGeometry(T.W + 0.3, T.net),
      new THREE.MeshBasicMaterial({ map: netTexture(), transparent: true, side: THREE.DoubleSide, depthWrite: false }));
    net.position.set(0, T.H + T.net / 2, 0);
    s.add(net);
    for (const x of [-(HW + 0.15), HW + 0.15]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, T.net + 0.02, 8), legMat);
      post.position.set(x, T.H + T.net / 2, 0);
      s.add(post);
    }
  }

  /** Spielfiguren anlegen: list = [{ side: 'A'|'B', color, hand: 'R'|'L' }] */
  setPlayers(list) {
    for (const p of Object.values(this.players)) this.scene.remove(p.obj);
    this.players = {};
    for (const p of list) {
      const obj = makePlayer(p.color);
      const s = p.side === 'A' ? 1 : -1;
      obj.position.set(0, 0, s * (HL + 0.55));
      obj.rotation.y = p.side === 'A' ? 0 : Math.PI;
      this.scene.add(obj);
      const armSide = p.hand === 'L' ? -1 : 1;
      const arm = obj.userData.arms[armSide];
      arm.hand.add(obj.userData.paddle);
      this.players[p.side] = { obj, hand: p.hand, armSide, x: 0, tx: 0, swing: null, idle: rand(0, 6) };
    }
  }

  /** Ich-Perspektive aus den Augen des Spielers auf Seite `side`. Vom eigenen Körper sieht man nur Hand und Schläger. */
  setView(v, side = 'A') {
    this.view = v;
    this.camSide = side;
    this.camSign = side === 'B' ? -1 : 1; // Bildschirm rechts = Welt +x (Blick von A) oder -x (Blick von B)
    const a = this.players[side];
    if (!a) return;
    a.obj.traverse((m) => { if (m.isMesh) m.visible = false; });
    // Eigener Schläger als „Hand im Bild“ unten an der Kamera (Griff unten, Schlagfläche zum Netz)
    for (const old of this.vmGroups || []) this.camera.remove(old);
    const vm = new THREE.Group();
    const tilt = new THREE.Group();
    const flip = new THREE.Group();
    flip.rotation.x = Math.PI;
    tilt.rotation.y = Math.PI / 2;
    const paddle = a.obj.userData.paddle;
    paddle.removeFromParent();
    paddle.position.set(0, 0, 0);
    paddle.rotation.set(0, 0, 0);
    paddle.traverse((m) => { if (m.isMesh) { m.visible = true; m.castShadow = false; } });
    flip.add(paddle);
    tilt.add(flip);
    vm.add(tilt);
    this.camera.add(vm);
    this.vmGroups = [vm];
    a.vm = { group: vm, tilt };
    this.camera.position.set(0, 1.5, this.camSign * (HL + 0.7));
  }

  /** Schlagbewegung abspielen: stroke 'fh' | 'bh', power 0..1 */
  swing(side, stroke, power = 0.6) {
    const p = this.players[side];
    if (p) p.swing = { stroke, power, t: 0 };
  }

  moveTo(side, x) {
    const p = this.players[side];
    if (p) p.tx = Math.max(-HW - 0.9, Math.min(HW + 0.9, x));
  }

  /** Aktuelle Position der Schlägerhand (für den Ball beim Aufschlag) */
  handPos(side, out = new THREE.Vector3()) {
    const p = this.players[side];
    if (!p) return out.set(0, T.H + 0.2, 0);
    if (p.vm) {
      // Ich-Perspektive: Ball gut sichtbar vor dir, auf der Seite der freien Hand
      this.camera.updateMatrixWorld(true);
      return this.camera.localToWorld(out.set(-p.armSide * 0.16, -0.2, -0.62));
    }
    p.obj.updateMatrixWorld(true);
    return p.obj.userData.arms[-p.armSide].hand.getWorldPosition(out);
  }

  /** Eigener Schläger im Bild: Ruhe rechts unten (Linkshänder links), Schwung quer durchs Bild */
  poseViewModel(p, dt) {
    const m = p.armSide;
    let x = 0.27 * m, y = -0.27, z = -0.55, yaw = 0, roll = -0.25 * m;
    if (p.swing) {
      p.swing.t += dt;
      const u = Math.min(1, p.swing.t / 0.32);
      const amp = 0.75 + p.swing.power * 0.5;
      const back = u < 0.22 ? u / 0.22 : Math.max(0, 1 - (u - 0.22) / 0.2);
      const thru = u < 0.22 ? 0 : (u - 0.22) / 0.78;
      const ease = thru * thru * (3 - 2 * thru);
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
    p.vm.group.position.set(x, y, z);
    p.vm.tilt.rotation.set(0, Math.PI / 2 + yaw, roll);
  }

  poseArm(p, dt) {
    if (p.vm) { this.poseViewModel(p, dt); return; }
    const ud = p.obj.userData;
    const a = ud.arms[p.armSide];
    const free = ud.arms[-p.armSide];
    const m = p.armSide; // Spiegelung für Linkshänder
    // Grundhaltung: Schläger vor dem Körper auf Tischhöhe
    let yaw = 0.25, lift = 1.0, elbow = -0.9, twist = 0, bodyYaw = 0;
    if (p.swing) {
      p.swing.t += dt;
      const dur = 0.34;
      const u = Math.min(1, p.swing.t / dur);
      const fh = p.swing.stroke === 'fh';
      // Ausholen -> durchziehen
      const e = u < 0.25 ? -u / 0.25 : -1 + (u - 0.25) / 0.75 * 2.2;
      const amp = 0.7 + p.swing.power * 0.6;
      if (fh) { yaw = 0.25 - e * 1.1 * amp; bodyYaw = -e * 0.35; twist = 0; }
      else { yaw = -0.35 + e * 1.0 * amp; bodyYaw = e * 0.3; twist = Math.PI; elbow = -1.5; }
      lift = 1.0 + Math.max(0, e) * 0.35;
      if (u >= 1) p.swing = null;
    }
    a.sh.rotation.set(0, 0, 0);
    a.upper.rotation.set(-lift, yaw * m, 0.25 * m);
    a.elbow.rotation.set(elbow, 0, 0);
    ud.paddle.rotation.set(0, twist, 0);
    ud.body.rotation.y = bodyYaw * m;
    free.upper.rotation.set(-0.5, 0, -0.35 * m);
    free.elbow.rotation.set(-0.8, 0, 0);
  }

  /**
   * state: { ball: {p}, ballVisible, ready (0..1 schlagbereit), readySide, follow: x, serveSide }
   */
  update(dt, st) {
    const k = 1 - Math.exp(-dt * 7);
    for (const [side, p] of Object.entries(this.players)) {
      p.x += (p.tx - p.x) * (1 - Math.exp(-dt * 5));
      p.idle += dt;
      const s = side === 'A' ? 1 : -1;
      p.obj.position.x = p.x;
      p.obj.position.y = Math.abs(Math.sin(p.idle * 4)) * 0.015;
      p.obj.position.z = s * (HL + 0.55);
      this.poseArm(p, dt);
    }

    const b = st.ball?.p;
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

    // Kamera
    // Ich-Perspektive: Augen der eigenen Figur, Blick über den Tisch
    const cs = this.camSign || 1;
    const pa = this.players[this.camSide || 'A'];
    const fx = pa ? pa.x : 0;
    this.camPos.set(fx * 0.85, 1.5, cs * (HL + 0.7));
    this.camLook.set(fx * 0.3, T.H - 0.05, -cs * HL * 0.55);
    this.camera.position.lerp(this.camPos, k);
    this.lookCur ??= this.camLook.clone();
    this.lookCur.lerp(this.camLook, k);
    this.camera.lookAt(this.lookCur);
    this.foam.position.z = -22.2 + Math.sin(performance.now() / 1400) * 0.5;
    this.renderer.render(this.scene, this.camera);
  }
}
