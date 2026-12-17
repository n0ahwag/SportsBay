// Gemeinsame Grafik für alle Spiele: ein Renderer, Nachbearbeitung (Kantenglättung, Umgebungsverdeckung,
// Glühen, Farbabstimmung) und eine Qualitätsstufe, die sich bei langsamen Geräten selbst herunterregelt.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

// pr: Pixeldichte [min, max] (min > Bildschirm = Supersampling), msaa: Kantenglättung, ao: Umgebungsverdeckung
export const TIERS = {
  high: { pr: [1.35, 2], msaa: 4, ao: true, bloom: true, shadow: 4096, label: 'Hoch' },
  medium: { pr: [1, 1.6], msaa: 4, ao: false, bloom: true, shadow: 2048, label: 'Mittel' },
  low: { pr: [0.9, 1], msaa: 0, ao: false, bloom: false, shadow: 1024, label: 'Niedrig' },
};
const ORDER = ['high', 'medium', 'low'];
const PREF_KEY = 'sb-gfx';
const AUTO_KEY = 'sb-gfx-auto';

// Letzter Schliff im Bildraum: etwas mehr Farbe, Kontrast und eine leichte Vignette
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    vibrance: { value: 0.18 },
    contrast: { value: 1.04 },
    vignette: { value: 0.22 },
    lift: { value: 0.0 },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform float vibrance, contrast, vignette, lift;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      vec3 col = c.rgb;
      float mx = max(col.r, max(col.g, col.b));
      float mn = min(col.r, min(col.g, col.b));
      float l = dot(col, vec3(0.299, 0.587, 0.114));
      col = mix(vec3(l), col, 1.0 + vibrance * (1.0 - (mx - mn)));
      col = (col - 0.5) * contrast + 0.5 + lift;
      vec2 d = vUv - 0.5;
      col *= 1.0 - vignette * smoothstep(0.18, 0.75, dot(d, d) * 2.2);
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), c.a);
    }`,
};

// Umgebungsverdeckung in halber Auflösung (deutlich schneller, kaum sichtbarer Unterschied)
class HalfGTAOPass extends GTAOPass {
  setSize(w, h) { super.setSize(Math.max(1, Math.round(w * 0.5)), Math.max(1, Math.round(h * 0.5))); }
}

let instance = null;

/** Der eine Renderer der Seite. container: das Element, das die Zeichenfläche aufnimmt (#view). */
export function getGfx(container) {
  if (!instance) instance = new Gfx(container || document.getElementById('view'));
  return instance;
}

class Gfx {
  constructor(container) {
    this.container = container;
    const r = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false });
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.NeutralToneMapping;
    r.toneMappingExposure = 1.0;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.domElement.classList.add('gfx-canvas');
    container.appendChild(r.domElement);
    this.renderer = r;
    this.canvas = r.domElement;
    this.maxAniso = r.capabilities.getMaxAnisotropy();
    this.pmrem = new THREE.PMREMGenerator(r);

    const url = new URLSearchParams(location.search);
    this.pref = url.get('q') || localStorage.getItem(PREF_KEY) || 'auto';
    this.tier = this.pref !== 'auto' && TIERS[this.pref] ? this.pref : (localStorage.getItem(AUTO_KEY) || 'high');
    if (!TIERS[this.tier]) this.tier = 'high';

    this.w = 0; this.h = 0;
    this.frameMs = 16;
    this.slowFor = 0;
    this.lastT = 0;
    this.warm = 0;
    this.listeners = new Set();
    this.setupPipeline();
  }

  get settings() { return TIERS[this.tier]; }

  /** Gewählte Qualität: 'auto' | 'high' | 'medium' | 'low' */
  setPreference(p) {
    this.pref = TIERS[p] ? p : 'auto';
    localStorage.setItem(PREF_KEY, this.pref);
    const t = this.pref === 'auto' ? (localStorage.getItem(AUTO_KEY) || 'high') : this.pref;
    this.setTier(TIERS[t] ? t : 'high');
  }

  setTier(t) {
    if (t === this.tier && this.composer) return;
    this.tier = t;
    this.setupPipeline();
    for (const fn of this.listeners) fn(t);
  }

  onTier(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }

  setupPipeline() {
    const s = this.settings;
    const r = this.renderer;
    this.composer?.dispose?.();
    this.composer = null;
    this.w = 0; // Größe beim nächsten Bild neu setzen
    if (s.msaa === 0 && !s.bloom && !s.ao) return; // niedrig: direkt auf den Bildschirm
    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: s.msaa });
    const c = new EffectComposer(r, rt);
    this.renderPass = new RenderPass(new THREE.Scene(), new THREE.PerspectiveCamera());
    c.addPass(this.renderPass);
    this.gtao = null;
    if (s.ao) {
      this.gtao = new HalfGTAOPass(this.renderPass.scene, this.renderPass.camera, 64, 64);
      this.gtao.output = GTAOPass.OUTPUT.Default;
      this.gtao.blendIntensity = 0.85;
      this.gtao.updateGtaoMaterial({ radius: 0.32, distanceExponent: 1.6, thickness: 1.2, scale: 1.15, samples: 12, distanceFallOff: 1.0 });
      this.gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 5, rings: 2, samples: 12 });
      c.addPass(this.gtao);
    }
    this.bloom = null;
    if (s.bloom) {
      this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.25, 0.4, 1.3);
      c.addPass(this.bloom);
    }
    c.addPass(new OutputPass());
    this.grade = new ShaderPass(GradeShader);
    c.addPass(this.grade);
    this.composer = c;
  }

  /** Pixel der Zeichenfläche (CSS-Pixel) */
  size() {
    return { w: this.container.clientWidth || window.innerWidth, h: this.container.clientHeight || window.innerHeight };
  }

  ensureSize(camera, onResize) {
    const { w, h } = this.size();
    const dpr = window.devicePixelRatio || 1;
    const [lo, hi] = this.settings.pr;
    const pr = Math.min(hi, Math.max(lo, dpr));
    if (w !== this.w || h !== this.h || pr !== this.pr) {
      this.w = w; this.h = h; this.pr = pr;
      this.renderer.setPixelRatio(pr);
      this.renderer.setSize(w, h);
      if (this.composer) {
        this.composer.setPixelRatio(pr);
        this.composer.setSize(w, h);
      }
    }
    if (camera && camera.isPerspectiveCamera && Math.abs(camera.aspect - w / h) > 1e-4) {
      camera.aspect = w / h;
      onResize?.(w, h);
      camera.updateProjectionMatrix();
    }
  }

  /**
   * Ein Bild zeichnen.
   * look: { bloom: {strength, radius, threshold}, exposure, vibrance, vignette, ao: 0..1 }
   */
  render(scene, camera, look = {}, onResize) {
    this.ensureSize(camera, onResize);
    this.measure();
    const r = this.renderer;
    r.toneMappingExposure = look.exposure ?? 1.0;
    if (!this.composer) {
      r.render(scene, camera);
      return;
    }
    this.renderPass.scene = scene;
    this.renderPass.camera = camera;
    if (this.gtao) {
      this.gtao.scene = scene;
      this.gtao.camera = camera;
      this.gtao.enabled = (look.ao ?? 1) > 0;
      this.gtao.blendIntensity = 0.85 * (look.ao ?? 1);
    }
    if (this.bloom) {
      const b = look.bloom || {};
      this.bloom.strength = b.strength ?? 0.25;
      this.bloom.radius = b.radius ?? 0.4;
      this.bloom.threshold = b.threshold ?? 1.3;
    }
    const gu = this.grade.uniforms;
    gu.vibrance.value = look.vibrance ?? 0.18;
    gu.contrast.value = look.contrast ?? 1.04;
    gu.vignette.value = look.vignette ?? 0.22;
    this.composer.render();
  }

  // Bildzeit messen; bei Dauerruckeln eine Stufe herunterschalten (nur bei „Automatisch“)
  measure() {
    const now = performance.now();
    const dt = this.lastT ? now - this.lastT : 16;
    this.lastT = now;
    if (dt > 1500 || document.hidden) { this.warm = 0; return; } // Pause, Tab im Hintergrund
    this.warm += dt;
    this.frameMs += (dt - this.frameMs) * 0.05;
    if (this.pref !== 'auto' || this.warm < 2500) return;
    if (this.frameMs > 27) this.slowFor += dt; else this.slowFor = Math.max(0, this.slowFor - dt * 0.5);
    if (this.slowFor > 2500) {
      const i = ORDER.indexOf(this.tier);
      if (i < ORDER.length - 1) {
        const next = ORDER[i + 1];
        localStorage.setItem(AUTO_KEY, next);
        this.slowFor = 0; this.warm = 0; this.frameMs = 16;
        this.setTier(next);
      }
    }
  }

  /** Umgebungslicht für Innenräume (weiche Reflexionen, z. B. Bowlinghalle) */
  roomEnvironment(intensity = 1) {
    if (!this.roomEnv) {
      const env = new RoomEnvironment();
      this.roomEnv = this.pmrem.fromScene(env, 0.035).texture;
      env.dispose?.();
    }
    return this.roomEnv;
  }

  /** Umgebungslicht aus einer eigenen kleinen Szene (z. B. Himmel) */
  envFromScene(scene, blur = 0.04) {
    return this.pmrem.fromScene(scene, blur).texture;
  }
}

// ---------- Hilfen für Texturen und Materialien ----------

/** Zeichnet eine Textur auf einer Leinwand. opts: { repeat: [x, y], linear: true (Daten statt Farbe), mipmaps } */
export function canvasTexture(w, h, draw, opts = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  if (!opts.linear) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = instance ? instance.maxAniso : 8;
  if (opts.repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(opts.repeat[0], opts.repeat[1]);
  }
  return t;
}

/** Normal-Map aus einer Höhen-Zeichnung (Graustufen) */
export function normalFromHeight(w, h, drawHeight, strength = 2, opts = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  drawHeight(g, w, h);
  const src = g.getImageData(0, 0, w, h).data;
  const out = g.createImageData(w, h);
  const H = (x, y) => src[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (H(x - 1, y) - H(x + 1, y)) * strength;
      const dy = (H(x, y - 1) - H(x, y + 1)) * strength;
      const l = Math.hypot(dx, dy, 1);
      const i = (y * w + x) * 4;
      out.data[i] = (dx / l * 0.5 + 0.5) * 255;
      out.data[i + 1] = (dy / l * 0.5 + 0.5) * 255;
      out.data[i + 2] = (1 / l * 0.5 + 0.5) * 255;
      out.data[i + 3] = 255;
    }
  }
  g.putImageData(out, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = instance ? instance.maxAniso : 8;
  if (opts.repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(opts.repeat[0], opts.repeat[1]);
  }
  return t;
}

/**
 * Weicher Lichtsaum am Rand (macht Figuren „spielzeughaft“ und hebt sie vom Hintergrund ab).
 * Funktioniert mit MeshStandardMaterial und MeshPhysicalMaterial.
 */
export function addRim(mat, { color = '#ffffff', strength = 0.35, power = 2.6 } = {}) {
  const rimColor = new THREE.Color(color);
  mat.userData.rim = { color: rimColor, strength, power };
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uRimColor = { value: rimColor };
    sh.uniforms.uRimStrength = { value: strength };
    sh.uniforms.uRimPower = { value: power };
    mat.userData.rimUniforms = sh.uniforms;
    sh.fragmentShader = sh.fragmentShader
      .replace('void main() {', 'uniform vec3 uRimColor;\nuniform float uRimStrength;\nuniform float uRimPower;\nvoid main() {')
      .replace('#include <opaque_fragment>', `
        float rimF = pow(1.0 - saturate(dot(normal, geometryViewDir)), uRimPower);
        outgoingLight += uRimColor * rimF * uRimStrength;
        #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'rim';
  return mat;
}

export const rand = (a, b) => a + Math.random() * (b - a);

/** Zufallszahlen mit festem Startwert (gleiche Deko bei jedem Start) */
export function seeded(seed = 1) {
  let s = seed >>> 0 || 1;
  return (a = 0, b = 1) => {
    s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
    return a + (s / 4294967296) * (b - a);
  };
}
