// Basketball-Physik: Ball (Kugel) gegen Ring (Torus), Brett, Korbanlage und Boden.
// Feste Rechenschritte, damit jeder Bildschirm aus denselben Startwerten dieselbe Flugbahn rechnet.

export const G = 9.81;
export const BALL_R = 0.12;
export const HOOP = {
  x: 0, y: 3.05, z: 0,      // Ringmitte
  r: 0.2286,                // Ring-Innenradius (45,7 cm Durchmesser)
  tube: 0.011,              // Dicke des Ringrohrs
  board: { cx: 0, cy: 3.435, cz: -0.395, hx: 0.915, hy: 0.535, hz: 0.016 }, // Brett (Mitte, halbe Maße)
  arm: { cx: 0, cy: 3.43, cz: -0.86, hx: 0.07, hy: 0.09, hz: 0.45 },
  pole: { x: 0, z: -1.38, r: 0.11, top: 3.6 },
  netDepth: 0.42,
};
// Spielfeld (Hartplatz) – außerhalb liegt Sand
export const COURT = { x0: -8, x1: 8, z0: -2.2, z1: 13.8 };

/** 5 Wurfpositionen im Bogen um den Korb: Winkel (Grad, 0 = gerade vor dem Korb, + = rechts vom Korb aus gesehen) und Abstand */
export const SPOTS = [
  { a: 72, d: 4.3, name: 'Rechte Ecke' },
  { a: 38, d: 4.9, name: 'Rechter Flügel' },
  { a: 0, d: 5.4, name: 'Mitte' },
  { a: -38, d: 4.9, name: 'Linker Flügel' },
  { a: -72, d: 4.3, name: 'Linke Ecke' },
];
export const BALLS_PER_SPOT = 5;

export function spotPos(i) {
  const s = SPOTS[i];
  const a = (s.a * Math.PI) / 180;
  return { x: HOOP.x + Math.sin(a) * s.d, z: HOOP.z + Math.cos(a) * s.d, yaw: a };
}

/** Ideale Wurfkraft (0..1) für eine Position: weiter weg = etwas mehr Kraft */
export function idealPower(i) {
  return 0.5 + (SPOTS[i].d - 4.9) * 0.08;
}

// Wie genau man treffen muss
export const ASSIST = {
  dead: 0.025,    // so viel Kraft-Abweichung zählt als perfekt
  depth: 2.2,     // m Weitenfehler pro Kraft-Einheit (außerhalb der perfekten Zone)
  center: 0.048,  // Zielpunkt hinter der Ringmitte: dort ist der Swish-Bereich am breitesten
  good: 0.05,     // Kraft-Abweichung, bei der es meist ein Swish wird (für die Anzeige)
  ok: [-0.06, 0.09], // Bereich, in dem der Ball oft noch über den Ring reinfällt
  entry: 47,      // Einfallswinkel am Ring in Grad (hoher Bogen, gleich für alle Positionen)
};
export const DIR_SENS = {
  low: { dead: 3, k: 0.013 },
  mid: { dead: 1.5, k: 0.021 },
  high: { dead: 0.5, k: 0.03 },
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/**
 * Wurf aus Kraft und Richtung: Zielpunkt in Ringhöhe (mit Fehler) und Abwurfgeschwindigkeit dorthin.
 * from: Abwurfpunkt {x,y,z}; power 0..1; dir Grad (+ = rechts); spot: Index der Position.
 * Liefert { v: [vx,vy,vz], depthErr, sideErr, ideal }
 */
export function solveShot(from, { power, dir = 0, sens = 'mid', spot = 2 }) {
  const ideal = idealPower(spot);
  const dev = clamp(power, 0, 1) - ideal;
  const depthErr = Math.sign(dev) * Math.max(0, Math.abs(dev) - ASSIST.dead) * ASSIST.depth;
  const ds = DIR_SENS[sens] || DIR_SENS.mid;
  const sideErr = Math.sign(dir) * Math.max(0, Math.abs(dir) - ds.dead) * ds.k;
  // Richtung zum Korb (waagerecht) und quer dazu
  let fx = HOOP.x - from.x, fz = HOOP.z - from.z;
  const fl = Math.hypot(fx, fz) || 1;
  fx /= fl; fz /= fl;
  const rx = -fz, rz = fx; // rechts (vom Werfer aus)
  // Zielpunkt: knapp hinter der Ringmitte, plus Fehler
  const aim = ASSIST.center + depthErr;
  const tx = HOOP.x + fx * aim + rx * sideErr;
  const tz = HOOP.z + fz * aim + rz * sideErr;
  const ty = HOOP.y;
  const dx = tx - from.x, dz = tz - from.z;
  const D = Math.hypot(dx, dz);
  const H = ty - from.y;
  // Flugbahn so wählen, dass der Ball unter einem festen Winkel von oben in den Ring fällt
  const tanB = Math.tan((ASSIST.entry * Math.PI) / 180);
  const t = Math.sqrt((2 * Math.max(0.05, H + D * tanB)) / G);
  const vh = D / t;
  const vy = G * t - vh * tanB;
  return { v: [(dx / D) * vh, vy, (dz / D) * vh], depthErr, sideErr, ideal, flight: t };
}

/** Kürzester Abstand Punkt–Quader; liefert Normale (vom Quader weg) und Abstand */
function boxContact(p, b, out) {
  const qx = clamp(p.x, b.cx - b.hx, b.cx + b.hx);
  const qy = clamp(p.y, b.cy - b.hy, b.cy + b.hy);
  const qz = clamp(p.z, b.cz - b.hz, b.cz + b.hz);
  let nx = p.x - qx, ny = p.y - qy, nz = p.z - qz;
  let d = Math.hypot(nx, ny, nz);
  if (d < 1e-6) {
    // Mittelpunkt im Quader: zur nächsten Seite hinaus
    const ex = b.hx - Math.abs(p.x - b.cx), ey = b.hy - Math.abs(p.y - b.cy), ez = b.hz - Math.abs(p.z - b.cz);
    nx = ny = nz = 0;
    if (ez <= ex && ez <= ey) nz = Math.sign(p.z - b.cz) || 1;
    else if (ex <= ey) nx = Math.sign(p.x - b.cx) || 1;
    else ny = Math.sign(p.y - b.cy) || 1;
    d = -Math.min(ex, ey, ez);
    out.nx = nx; out.ny = ny; out.nz = nz; out.d = d;
    return out;
  }
  out.nx = nx / d; out.ny = ny / d; out.nz = nz / d; out.d = d;
  return out;
}

export const STEP = 1 / 240;

/** Ein Ball im Flug. Ereignisse (für Ton und Anzeige) landen in events. */
export class BallSim {
  constructor() {
    this.p = { x: 0, y: 0, z: 0 };
    this.v = { x: 0, y: 0, z: 0 };
    this.spin = { x: 0, y: 0, z: 0 }; // nur für die Darstellung (rad/s)
    this.events = [];
    this.reset();
  }

  reset() {
    this.active = false;
    this.t = 0;
    this.acc = 0;
    this.made = false;
    this.madeAt = null;
    this.rimHits = 0;
    this.boardHits = 0;
    this.groundHits = 0;
    this.touchedBeforeMake = false;
    this.boardBeforeMake = false;
    this.inNet = 0;
    this.done = false;
    this.rest = false;
  }

  launch(p, v) {
    this.reset();
    Object.assign(this.p, { x: p[0], y: p[1], z: p[2] });
    Object.assign(this.v, { x: v[0], y: v[1], z: v[2] });
    // Rückwärtsdrall: Achse quer zur Flugrichtung
    const h = Math.hypot(v[0], v[2]) || 1;
    Object.assign(this.spin, { x: (-v[2] / h) * 18, y: 0, z: (v[0] / h) * 18 });
    this.active = true;
  }

  /** Echtzeit dt; rechnet in festen Schritten */
  update(dt) {
    if (!this.active) return;
    this.acc += Math.min(dt, 0.1);
    while (this.acc >= STEP) {
      this.acc -= STEP;
      this.step(STEP);
    }
  }

  step(h) {
    const p = this.p, v = this.v;
    this.t += h;
    const py = p.y;
    v.y -= G * h;
    p.x += v.x * h; p.y += v.y * h; p.z += v.z * h;

    // Korb: Mittelpunkt fällt innerhalb des Rings durch die Ringebene
    const hx = p.x - HOOP.x, hz = p.z - HOOP.z;
    const rho = Math.hypot(hx, hz);
    if (!this.made && py >= HOOP.y && p.y < HOOP.y && v.y < 0 && rho < HOOP.r) {
      this.made = true;
      this.madeAt = this.t;
      this.touchedBeforeMake = this.rimHits + this.boardHits > 0;
      this.boardBeforeMake = this.boardHits > 0;
      this.events.push({ k: 'made', swish: !this.touchedBeforeMake, s: Math.hypot(v.x, v.y, v.z) });
    }

    // Netz: bremst und hält den Ball mittig
    const depth = HOOP.y - p.y;
    if (depth > -0.02 && depth < HOOP.netDepth + 0.1 && rho < HOOP.r + 0.02) {
      const netR = HOOP.r - (Math.min(depth, HOOP.netDepth) / HOOP.netDepth) * 0.07;
      const lim = Math.max(0.01, netR - BALL_R * 0.55);
      if (rho > lim && depth > 0.03) {
        const k = (rho - lim) / rho;
        p.x -= hx * k * 0.5; p.z -= hz * k * 0.5;
        const vr = (v.x * hx + v.z * hz) / (rho || 1);
        if (vr > 0) { v.x -= (hx / rho) * vr * 0.9; v.z -= (hz / rho) * vr * 0.9; }
      }
      if (depth > 0.04) {
        const kk = Math.exp(-6 * h);
        v.x *= kk; v.z *= kk;
        v.y *= Math.exp(-1.6 * h);
        this.inNet = Math.max(this.inNet, 1);
      }
    }

    // Ring (Torus): nächster Punkt auf dem Ringkreis
    {
      const dy = p.y - HOOP.y;
      let kx, kz;
      if (rho > 1e-5) { kx = HOOP.x + (hx / rho) * HOOP.r; kz = HOOP.z + (hz / rho) * HOOP.r; } else { kx = HOOP.x + HOOP.r; kz = HOOP.z; }
      const nx = p.x - kx, ny = dy, nz = p.z - kz;
      const d = Math.hypot(nx, ny, nz);
      const minD = BALL_R + HOOP.tube;
      if (d < minD && d > 1e-6) this.bounce(nx / d, ny / d, nz / d, minD - d, 0.52, 0.12, 'rim');
    }
    // Brett, Halterung, Mast
    const c = this._c || (this._c = {});
    boxContact(p, HOOP.board, c);
    if (c.d < BALL_R) this.bounce(c.nx, c.ny, c.nz, BALL_R - c.d, 0.58, 0.08, 'board');
    boxContact(p, HOOP.arm, c);
    if (c.d < BALL_R) this.bounce(c.nx, c.ny, c.nz, BALL_R - c.d, 0.4, 0.1, 'pole');
    {
      const pl = HOOP.pole;
      const qx = p.x - pl.x, qz = p.z - pl.z;
      const d = Math.hypot(qx, qz);
      if (p.y < pl.top && d < pl.r + BALL_R && d > 1e-6) this.bounce(qx / d, 0, qz / d, pl.r + BALL_R - d, 0.45, 0.1, 'pole');
    }
    // Boden: Hartplatz springt gut, Sand schluckt
    if (p.y < BALL_R) {
      const onCourt = p.x > COURT.x0 && p.x < COURT.x1 && p.z > COURT.z0 && p.z < COURT.z1;
      p.y = BALL_R;
      if (v.y < 0) {
        const s = -v.y;
        const e = onCourt ? 0.8 : 0.3;
        v.y = s * e < 0.35 ? 0 : s * e;
        const f = onCourt ? 0.9 : 0.55;
        v.x *= f; v.z *= f;
        if (s > 0.4) { this.groundHits++; this.events.push({ k: onCourt ? 'bounce' : 'sand', s }); }
      }
      // Rollen
      const fr = Math.exp(-(onCourt ? 0.5 : 3.5) * h);
      v.x *= fr; v.z *= fr;
      if (v.y === 0) {
        // Drall passt sich dem Rollen an
        this.spin.x = v.z / BALL_R; this.spin.z = -v.x / BALL_R;
        if (Math.hypot(v.x, v.z) < 0.05) { v.x = 0; v.z = 0; this.rest = true; }
      }
    }
    // Feldrand: unsichtbare Bande weit draußen
    if (Math.abs(p.x) > 14) { p.x = Math.sign(p.x) * 14; v.x *= -0.4; }
    if (p.z > 20) { p.z = 20; v.z *= -0.4; }
    if (p.z < -6) { p.z = -6; v.z *= -0.4; }
  }

  bounce(nx, ny, nz, pen, e, mu, kind) {
    const p = this.p, v = this.v;
    p.x += nx * pen; p.y += ny * pen; p.z += nz * pen;
    const vn = v.x * nx + v.y * ny + v.z * nz;
    if (vn >= 0) return;
    // Normalanteil zurückwerfen, Tangentialanteil etwas bremsen
    const tx = v.x - vn * nx, ty = v.y - vn * ny, tz = v.z - vn * nz;
    const k = 1 - mu;
    v.x = tx * k - vn * e * nx;
    v.y = ty * k - vn * e * ny;
    v.z = tz * k - vn * e * nz;
    if (-vn > 0.25) {
      if (kind === 'rim') this.rimHits++;
      if (kind === 'board') this.boardHits++;
      this.events.push({ k: kind, s: -vn });
      // Drall ändert sich beim Aufprall
      this.spin.x *= 0.6; this.spin.y += (Math.random() - 0.5) * 4; this.spin.z *= 0.6;
    }
  }

  /** Ist der Wurf entschieden? (getroffen und unter dem Ring, oder sicher daneben) */
  get decided() {
    if (this.made) return this.p.y < HOOP.y - 0.9 || this.t - this.madeAt > 0.9;
    if (this.groundHits > 0) return true;
    if (this.t > 5) return true;
    // Weit unter dem Ring und außerhalb des Korbs
    return this.p.y < 1.6 && this.v.y < 0;
  }
}
