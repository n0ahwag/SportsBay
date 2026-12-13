// Schwungerkennung. Zwei Varianten mit gleicher Schnittstelle:
//  - GyroSwing: Handy-Gyroskop (devicemotion.rotationRate, Grad/Sekunde)
//  - PointerSwing: Wischen/Maus als Ersatz, wenn keine Sensoren da sind
//
// Ablauf: begin() beim Drücken, feed...() während der Bewegung, end() beim Loslassen.
// armAngle (Grad): positiv = Arm hinten (Ausholen), negativ = Arm vorne.
// end() liefert { ok, power (0..1), spin (-1..1), dir (Grad, + = rechts), reason }.

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export const SWING = {
  minForward: 110,   // Grad/s: darunter zählt es nicht als Wurf
  fullForward: 620,  // Grad/s: ab hier volle Kraft
  twistFull: 75,     // Grad Unterarm-Drehung für vollen Drall
  twistDead: 8,      // Grad: kleine Drehungen ignorieren
  maxDir: 20,        // Grad: größte gemessene Richtungsabweichung
};

const D2R = Math.PI / 180;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// Quaternionen [w, x, y, z]
const qmul = (a, b) => [
  a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3],
  a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
  a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1],
  a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0],
];
const qrot = (q, v) => {
  const p = qmul(qmul(q, [0, v[0], v[1], v[2]]), [q[0], -q[1], -q[2], -q[3]]);
  return [p[1], p[2], p[3]];
};
const qnorm = (q) => { const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1; return q.map((v) => v / l); };

/** "Oben" im Koordinatensystem des Handys aus deviceorientation (beta, gamma in Grad). */
export function upFromOrientation(beta, gamma) {
  const b = beta * D2R, g = gamma * D2R;
  return norm([-Math.cos(b) * Math.sin(g), Math.sin(b), Math.cos(b) * Math.cos(g)]);
}

export class GyroSwing {
  constructor() {
    this.invertSpin = false;
    this.up = null; // aktuelle Richtung "oben" im Handy-System (aus deviceorientation)
    this.reset();
  }

  /** Aus einem deviceorientation-Event aufrufen. */
  setOrientation(beta, gamma) {
    if (beta === null || gamma === null || beta === undefined) return;
    this.up = upFromOrientation(beta, gamma);
  }

  reset() {
    this.active = false;
    this.samples = [];
    this.back = null;      // Einheitsvektor der Ausholbewegung in der (alpha, beta)-Ebene
    this.backAcc = [0, 0];
    this.armAngle = 0;
    this.lastT = 0;
    this.q = [1, 0, 0, 0]; // Lage des Handys relativ zum Moment des Drückens
    this.up0 = null;
  }

  begin() {
    this.reset();
    this.active = true;
    this.lastT = performance.now();
    // Beim Drücken zeigt das Handy Richtung Bildschirm: das ist "geradeaus"
    this.up0 = this.up ? [...this.up] : null;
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

    // Drehgeschwindigkeit im Handy-System (x = beta, y = gamma, z = alpha), umgerechnet
    // ins System vom Moment des Drückens. Daraus lässt sich die Schwungrichtung im Raum bestimmen.
    const wDev = [b * D2R, g * D2R, a * D2R];
    const wRef = qrot(this.q, wDev);
    const ang = len(wDev) * dt;
    if (ang > 0) {
      const ax = norm(wDev), s = Math.sin(ang / 2);
      this.q = qnorm(qmul(this.q, [Math.cos(ang / 2), ax[0] * s, ax[1] * s, ax[2] * s]));
    }
    this.samples.push({ t, along, g, dt, wRef });
    if (this.samples.length > 400) this.samples.shift();
  }

  /** Richtung des Vorschwungs relativ zu "geradeaus" in Grad (positiv = rechts), oder null. */
  direction(recent) {
    const u = this.up0;
    if (!u) return null;
    // Hand bewegt sich in Richtung d = oben x w (Pendel um die Schulter)
    let acc = [0, 0, 0];
    const peak = Math.max(...recent.map((s) => -s.along), 1);
    for (const s of recent) {
      if (-s.along < peak * 0.5) continue;
      const wh = sub(s.wRef, scale(u, dot(s.wRef, u)));
      acc = [acc[0] + cross(u, wh)[0], acc[1] + cross(u, wh)[1], acc[2] + cross(u, wh)[2]];
    }
    if (len(acc) < 1e-6) return null;
    const d = norm(acc);
    // "Geradeaus" = Richtung, in die das Handy beim Drücken zeigte (Oberkante, sonst Rückseite)
    let f = sub([0, 1, 0], scale(u, u[1]));
    if (len(f) < 0.5) f = sub([0, 0, -1], scale(u, -u[2]));
    f = norm(f);
    if (dot(d, f) < 0) f = scale(f, -1); // Handy wurde andersherum gehalten
    const r = cross(f, u);
    return Math.atan2(dot(d, r), dot(d, f)) / D2R;
  }

  end(t = performance.now()) {
    if (!this.active) return { ok: false, reason: 'idle' };
    this.active = false;
    if (!this.back) return { ok: false, reason: 'weak' };

    const recent = this.samples.filter((s) => t - s.t <= 250);
    let forward = 0;
    for (const s of recent) forward = Math.max(forward, -s.along);
    if (forward < SWING.minForward) return { ok: false, reason: 'weak', forward };

    // Drall = Unterarm drehen wie einen Türknauf, kurz vor dem Loslassen.
    // Der Arm hängt dabei senkrecht, also ist das eine Drehung um die senkrechte Achse.
    // Der Schwung selbst dreht nur um waagerechte Achsen, deshalb stören sich die beiden nicht.
    // Gegen den Uhrzeigersinn (von oben) = Kurve nach links.
    let twist = 0;
    for (const s of this.samples) {
      if (t - s.t > 300) continue;
      twist += this.up0 ? -dot(s.wRef, this.up0) / D2R * s.dt : s.g * s.dt;
    }
    if (this.invertSpin) twist = -twist;
    const spin = Math.abs(twist) < SWING.twistDead ? 0
      : clamp((twist - Math.sign(twist) * SWING.twistDead) / SWING.twistFull, -1, 1);

    const power = clamp((forward - SWING.minForward) / (SWING.fullForward - SWING.minForward), 0, 1);
    const raw = this.direction(recent);
    const dir = raw === null ? 0 : clamp(raw, -SWING.maxDir, SWING.maxDir);
    return { ok: true, power, spin, dir, forward, twist };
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
    // Richtung: Winkel des Schnippens (schräg nach oben = schräger Wurf)
    const dir = clamp(Math.atan2(vx, vy) / D2R, -SWING.maxDir, SWING.maxDir);
    // Drall: Krümmung am Ende (seitliche Geschwindigkeit ändert sich)
    let spin = 0;
    if (pts.length >= 4) {
      const m = pts[Math.floor(pts.length / 2)];
      const v1 = (m.x - a.x) / Math.max(8, m.t - a.t), v2 = (b.x - m.x) / Math.max(8, b.t - m.t);
      spin = clamp(((v2 - v1) / Math.max(vy, 0.5)) * 1.5, -1, 1);
    }
    return { ok: true, power, spin: Math.abs(spin) < 0.1 ? 0 : spin, dir };
  }
}
