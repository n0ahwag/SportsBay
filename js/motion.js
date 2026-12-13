// Schwungerkennung. Zwei Varianten mit gleicher Schnittstelle:
//  - GyroSwing: Handy-Gyroskop (devicemotion.rotationRate, Grad/Sekunde)
//  - PointerSwing: Wischen/Maus als Ersatz, wenn keine Sensoren da sind
//
// Ablauf: begin() beim Drücken, feed...() während der Bewegung, end() beim Loslassen.
// armAngle (Grad): positiv = Arm hinten (Ausholen), negativ = Arm vorne.
// end() liefert { ok, power (0..1), spin (-1..1), reason }.

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export const SWING = {
  minForward: 110,   // Grad/s: darunter zählt es nicht als Wurf
  fullForward: 620,  // Grad/s: ab hier volle Kraft
  twistFull: 75,     // Grad Handgelenk-Drehung für vollen Drall
  twistDead: 8,      // Grad: kleine Drehungen ignorieren
};

export class GyroSwing {
  constructor() {
    this.invertSpin = false;
    this.reset();
  }

  reset() {
    this.active = false;
    this.samples = [];
    this.back = null;      // Einheitsvektor der Ausholbewegung in der (alpha, beta)-Ebene
    this.backAcc = [0, 0];
    this.armAngle = 0;
    this.lastT = 0;
  }

  begin() {
    this.reset();
    this.active = true;
    this.lastT = performance.now();
  }

  /** rotationRate aus einem devicemotion-Event (alpha, beta, gamma in Grad/s). */
  feed(rate, t = performance.now()) {
    if (!this.active || !rate) return;
    const a = rate.alpha || 0, b = rate.beta || 0, g = rate.gamma || 0;
    const dt = clamp((t - this.lastT) / 1000, 0, 0.1);
    this.lastT = t;

    // Die erste deutliche Bewegung ist das Ausholen: daraus die Schwungachse bestimmen.
    // Das funktioniert unabhängig davon, wie das Handy gehalten wird.
    const mag = Math.hypot(a, b);
    if (!this.back && mag > 60) {
      this.backAcc[0] += a; this.backAcc[1] += b;
      const n = Math.hypot(this.backAcc[0], this.backAcc[1]);
      if (n > 250) this.back = [this.backAcc[0] / n, this.backAcc[1] / n];
    }
    const along = this.back ? a * this.back[0] + b * this.back[1] : 0;
    this.armAngle = clamp(this.armAngle + along * dt, -120, 140);
    this.samples.push({ t, along, g, dt });
    if (this.samples.length > 400) this.samples.shift();
  }

  end(t = performance.now()) {
    if (!this.active) return { ok: false, reason: 'idle' };
    this.active = false;
    if (!this.back) return { ok: false, reason: 'weak' };

    const recent = this.samples.filter((s) => t - s.t <= 250);
    let forward = 0;
    for (const s of recent) forward = Math.max(forward, -s.along);
    if (forward < SWING.minForward) return { ok: false, reason: 'weak', forward };

    // Handgelenk-Drehung kurz vor dem Loslassen = Drall
    let twist = 0;
    for (const s of this.samples) if (t - s.t <= 300) twist += s.g * s.dt;
    if (this.invertSpin) twist = -twist;
    const spin = Math.abs(twist) < SWING.twistDead ? 0
      : clamp((twist - Math.sign(twist) * SWING.twistDead) / SWING.twistFull, -1, 1);

    const power = clamp((forward - SWING.minForward) / (SWING.fullForward - SWING.minForward), 0, 1);
    return { ok: true, power, spin, forward, twist };
  }
}

/** Ersatzsteuerung per Finger oder Maus: drücken, nach unten ziehen (ausholen), nach oben schnippen, loslassen. */
export class PointerSwing {
  constructor() { this.reset(); }

  reset() {
    this.active = false;
    this.pts = [];
    this.armAngle = 0;
    this.y0 = 0;
    this.maxDown = 0;
  }

  begin(x, y, t = performance.now()) {
    this.reset();
    this.active = true;
    this.y0 = y;
    this.pts.push({ x, y, t });
  }

  /** scale: Pixel, die einem vollen Ausholen (90°) entsprechen. */
  move(x, y, t = performance.now(), scale = 220) {
    if (!this.active) return;
    this.pts.push({ x, y, t });
    if (this.pts.length > 200) this.pts.shift();
    const down = y - this.y0;
    this.maxDown = Math.max(this.maxDown, down);
    this.armAngle = clamp((down / scale) * 90, -110, 120);
  }

  end(t = performance.now(), scale = 220) {
    if (!this.active) return { ok: false, reason: 'idle' };
    this.active = false;
    let pts = this.pts.filter((p) => t - p.t <= 120);
    // Bei seltenen Events (langsames Gerät): die letzten zwei Punkte nehmen
    if (pts.length < 2) pts = this.pts.slice(-2);
    if (pts.length < 2 || this.maxDown < scale * 0.15) return { ok: false, reason: 'weak' };
    const a = pts[0], b = pts[pts.length - 1];
    const dtt = Math.max(16, b.t - a.t);
    const vy = (a.y - b.y) / dtt * (220 / scale); // px/ms nach oben, normiert
    const vx = (b.x - a.x) / dtt * (220 / scale);
    if (vy < 0.35) return { ok: false, reason: 'weak' };
    const power = clamp((vy - 0.35) / (2.6 - 0.35), 0, 1);
    const spin = clamp((vx / Math.max(vy, 0.5)) * 1.6, -1, 1);
    return { ok: true, power, spin: Math.abs(spin) < 0.08 ? 0 : spin };
  }
}
