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

// Wie rotationRate (alpha, beta, gamma) auf die Handy-Achsen (x, y, z) abgebildet wird.
// Laut Web-Standard: alpha = z, beta = x, gamma = y. Safari auf dem iPhone liefert dagegen
// alpha = x, beta = y, gamma = z, und je nach Browser-Version weicht auch Android ab.
// Deshalb wird die passende Belegung bei jedem Schwung anhand der Lage-Sensoren erkannt.
const AXIS_MAPS = {
  spec: (a, b, g) => [b, g, a],
  webkit: (a, b, g) => [a, b, g],
  specNeg: (a, b, g) => [-b, -g, -a],
  webkitNeg: (a, b, g) => [-a, -b, -g],
};
const IS_IOS = typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function';

export class GyroSwing {
  constructor() {
    this.invertSpin = false;
    this.up = null; // aktuelle Richtung "oben" im Handy-System (aus deviceorientation)
    this.axisMap = (typeof localStorage !== 'undefined' && localStorage.getItem('sb-axismap')) || (IS_IOS ? 'webkit' : 'spec');
    this.lastDetect = null; // Info zur letzten Erkennung (für Fehlersuche)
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
    this.back = null;      // Richtung der Ausholbewegung (in Rohwerten alpha/beta/gamma)
    this.backAcc = [0, 0, 0];
    this.armAngle = 0;
    this.lastT = 0;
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
    const raw = [rate.alpha || 0, rate.beta || 0, rate.gamma || 0];
    const dt = clamp((t - this.lastT) / 1000, 0, 0.1);
    this.lastT = t;

    // Die erste deutliche Bewegung ist das Ausholen: daraus die Schwungachse bestimmen.
    // Alle drei Achsen zusammen, damit es mit jeder Achsenbelegung und Haltung funktioniert.
    if (!this.back && len(raw) > 60) {
      this.backAcc = [this.backAcc[0] + raw[0], this.backAcc[1] + raw[1], this.backAcc[2] + raw[2]];
      if (len(this.backAcc) > 250) this.back = norm(this.backAcc);
    }
    const along = this.back ? dot(raw, this.back) : 0;
    this.armAngle = clamp(this.armAngle + along * dt, -120, 140);

    this.samples.push({ t, along, raw, dt, up: this.up ? [...this.up] : null });
    if (this.samples.length > 500) this.samples.shift();
  }

  /** Welche Achsenbelegung passt zu den Lage-Sensoren? Vergleicht die vom Gyroskop
   *  vorhergesagte Richtung von "oben" mit der gemessenen. */
  detectAxisMap() {
    const first = this.samples.findIndex((s) => s.up);
    if (first < 0) return this.axisMap;
    const errs = {};
    for (const [name, map] of Object.entries(AXIS_MAPS)) {
      let u = [...this.samples[first].up], err = 0, n = 0;
      for (let i = first + 1; i < this.samples.length; i++) {
        const s = this.samples[i];
        const w = scale(map(...s.raw), D2R);
        // Ein raumfester Vektor dreht sich im Handy-System entgegengesetzt: du/dt = -w x u
        u = norm(sub(u, scale(cross(w, u), s.dt)));
        if (s.up) { err += 1 - dot(u, s.up); n++; }
      }
      errs[name] = n ? err / n : Infinity;
    }
    const ranked = Object.entries(errs).sort((a, b) => a[1] - b[1]);
    const [best, bestErr] = ranked[0];
    const second = ranked[1][1];
    this.lastDetect = { best, errs };
    // Nur bei eindeutigem Ergebnis übernehmen und merken
    if (bestErr < 0.08 && second > bestErr * 3) {
      this.axisMap = best;
      try { localStorage.setItem('sb-axismap', best); } catch { /* egal */ }
    }
    return this.axisMap;
  }

  /** Drehgeschwindigkeiten im System vom Moment des Drückens (rad/s). */
  referenceRates(mapName) {
    const map = AXIS_MAPS[mapName] || AXIS_MAPS.spec;
    let q = [1, 0, 0, 0];
    return this.samples.map((s) => {
      const wDev = scale(map(...s.raw), D2R);
      const wRef = qrot(q, wDev);
      const ang = len(wDev) * s.dt;
      if (ang > 0) {
        const ax = norm(wDev), sn = Math.sin(ang / 2);
        q = qnorm(qmul(q, [Math.cos(ang / 2), ax[0] * sn, ax[1] * sn, ax[2] * sn]));
      }
      return wRef;
    });
  }

  /** Senkrechte Achse für den Drall: "oben" beim Drücken, rechtwinklig zur Schwungachse gemacht.
   *  Die Schwungachse stammt vom Ausholen: da dreht noch niemand das Handgelenk, und das Handy hat
   *  sich bis dahin kaum gedreht (Gerät ≈ Bezugssystem beim Drücken). */
  twistAxis(mapName) {
    const u = this.up0;
    if (!u || !this.back) return u;
    const map = AXIS_MAPS[mapName] || AXIS_MAPS.spec;
    const axis = norm(map(...this.back));
    const v = sub(u, scale(axis, dot(u, axis)));
    return len(v) > 0.3 ? norm(v) : u;
  }

  /** Richtung des Vorschwungs relativ zu "geradeaus" in Grad (positiv = rechts), oder null. */
  direction(idx, wRefs) {
    const u = this.up0;
    if (!u || !idx.length) return null;
    // Hand bewegt sich in Richtung d = oben x w (Pendel um die Schulter)
    let acc = [0, 0, 0];
    const peak = Math.max(...idx.map((i) => -this.samples[i].along), 1);
    for (const i of idx) {
      if (-this.samples[i].along < peak * 0.5) continue;
      const w = wRefs[i];
      const c = cross(u, sub(w, scale(u, dot(w, u))));
      acc = [acc[0] + c[0], acc[1] + c[1], acc[2] + c[2]];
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

    const recentIdx = [];
    this.samples.forEach((s, i) => { if (t - s.t <= 250) recentIdx.push(i); });
    let forward = 0;
    for (const i of recentIdx) forward = Math.max(forward, -this.samples[i].along);
    if (forward < SWING.minForward) return { ok: false, reason: 'weak', forward };

    const map = this.detectAxisMap();
    const wRefs = this.referenceRates(map);

    // Drall = Unterarm drehen wie einen Türknauf, kurz vor dem Loslassen.
    // Der Arm hängt dabei etwa senkrecht, also ist das eine Drehung um die senkrechte Achse.
    // Gegen den Uhrzeigersinn (von oben) = Kurve nach links.
    // Der Lage-Sensor ist oft einige Grad ungenau. Weil der Vorschwung sehr schnell ist, würde schon
    // ein kleiner Fehler Schwung in den Drall "einsickern" lassen (immer in dieselbe Richtung).
    // Deshalb wird "senkrecht" genau rechtwinklig zur gemessenen Schwungachse ausgerichtet.
    const vert = this.twistAxis(map);
    let twist = 0;
    this.samples.forEach((s, i) => {
      if (t - s.t > 300) return;
      twist += vert ? -dot(wRefs[i], vert) / D2R * s.dt : s.raw[2] * s.dt;
    });
    if (this.invertSpin) twist = -twist;
    const spin = Math.abs(twist) < SWING.twistDead ? 0
      : clamp((twist - Math.sign(twist) * SWING.twistDead) / SWING.twistFull, -1, 1);

    const power = clamp((forward - SWING.minForward) / (SWING.fullForward - SWING.minForward), 0, 1);
    const raw = this.direction(recentIdx, wRefs);
    const dir = raw === null ? 0 : clamp(raw, -SWING.maxDir, SWING.maxDir);
    return { ok: true, power, spin, dir, forward, twist, axisMap: map, rawDir: raw };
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

// ---------- Tischtennis: Schläger-Schwung ----------

export const PADDLE = {
  start: 260,  // Grad/s: ab hier beginnt ein Schlag
  full: 1350,  // Grad/s: volle Kraft
  cool: 300,   // ms Pause nach einem Schlag
  hold: 170,   // ms: so lange wartet ein Schwung, ob er nur das Ausholen war
};

/**
 * Erkennt Schläge ohne Knopf: Sobald das Handy schnell gedreht wird, wird der Schlag ausgewertet.
 * Vorhand oder Rückhand ergibt sich aus der Drehrichtung um die senkrechte Achse:
 * Rechtshänder-Vorhand zieht von rechts nach links (von oben gesehen gegen den Uhrzeigersinn),
 * die Rückhand von links nach rechts. Bei Linkshändern ist es umgekehrt.
 * onStroke({ stroke: 'fh'|'bh', power, yaw, peak, t }) wird beim Schlag aufgerufen – das Ausholen davor wird verworfen.
 */
export class PaddleSwing {
  constructor() {
    this.hand = 'R';
    this.swap = false;
    this.up = null;
    this.axisMap = (typeof localStorage !== 'undefined' && localStorage.getItem('sb-axismap')) || (IS_IOS ? 'webkit' : 'spec');
    this.buf = [];
    this.peak = null;
    this.coolUntil = 0;
    this.lastT = 0;
    this.pending = null;   // fertiger Schwung, der noch ein Ausholen sein könnte
    this.pendTimer = 0;
    this.onStroke = null;
    this.enabled = false;
  }

  setOrientation(beta, gamma) {
    if (beta === null || gamma === null || beta === undefined) return;
    this.up = upFromOrientation(beta, gamma);
  }

  feed(rate, t = performance.now()) {
    if (!rate) return;
    const raw = [rate.alpha || 0, rate.beta || 0, rate.gamma || 0];
    const dt = clamp((t - (this.lastT || t)) / 1000, 0, 0.1);
    this.lastT = t;
    const w = (AXIS_MAPS[this.axisMap] || AXIS_MAPS.spec)(...raw);
    const mag = len(w);
    this.buf.push({ t, raw, w, mag, dt, up: this.up ? [...this.up] : null });
    while (this.buf.length && t - this.buf[0].t > 700) this.buf.shift();
    if (!this.enabled) { this.pending = null; return; }
    if (!this.peak) {
      if (mag > PADDLE.start && t > this.coolUntil) this.peak = { t0: t, t, max: mag };
      else if (this.pending && t - this.pending.end > PADDLE.hold) this.release(t);
      return;
    }
    if (mag > this.peak.max) { this.peak.max = mag; this.peak.t = t; }
    if (mag < this.peak.max * 0.45 || t - this.peak.t0 > 320) this.finish(t);
  }

  finish(t) {
    const pk = this.peak;
    this.peak = null;
    // Beginn der Bewegung suchen (ruhiger Moment davor liefert die Richtung "oben")
    let i0 = this.buf.findIndex((s) => s.t >= pk.t0);
    while (i0 > 0 && this.buf[i0 - 1].mag > 60 && pk.t0 - this.buf[i0 - 1].t < 350) i0--;
    const seg = this.buf.slice(i0);
    let u = (this.buf[Math.max(0, i0 - 1)] || {}).up || this.up;
    if (!u) u = [0, 1, 0];
    // "Oben" mit dem Gyroskop mitdrehen und Drehung um die Senkrechte aufsummieren
    let yaw = 0;
    for (const s of seg) {
      const wr = scale(s.w, D2R);
      yaw += dot(wr, u) * s.dt;
      u = norm(sub(u, scale(cross(wr, u), s.dt)));
    }
    this.detectAxisMap(seg);
    const yawDeg = yaw / D2R;
    let fh = yawDeg > 0;
    if (this.hand === 'L') fh = !fh;
    if (this.swap) fh = !fh;
    const power = clamp(0.08 + (pk.max - PADDLE.start) / (PADDLE.full - PADDLE.start) * 0.92, 0.08, 1);
    const r = { stroke: fh ? 'fh' : 'bh', power, yaw: Math.round(yawDeg), peak: Math.round(pk.max), t: pk.t, end: t };
    // Ausholen und Schlag drehen in entgegengesetzte Richtungen. Darum wird jeder Schwung kurz zurückgehalten:
    // folgt sofort ein Schwung in die Gegenrichtung, war der erste nur das Ausholen.
    const pend = this.pending;
    if (pend) {
      this.pending = null;
      const opposite = Math.sign(pend.yaw || 1) !== Math.sign(r.yaw || 1);
      if (opposite && r.peak >= pend.peak * 0.55) { this.emit(r); return; }     // erster war das Ausholen
      this.emit(pend);
      if (opposite) return;                                                    // zweiter war nur das Zurückschwingen
    }
    this.pending = r;
    clearTimeout(this.pendTimer);
    this.pendTimer = setTimeout(() => { if (this.pending === r && !this.peak) this.release(performance.now()); }, PADDLE.hold + 40);
  }

  release(t) {
    const r = this.pending;
    this.pending = null;
    if (r) this.emit(r, Math.max(t, r.end));
  }

  emit(r, t = r.end) {
    this.coolUntil = Math.max(this.coolUntil, t + PADDLE.cool);
    const { end, ...out } = r;
    this.onStroke?.(out);
  }

  /** Achsenbelegung wie beim Bowling an den Lage-Sensoren prüfen (nur bei eindeutigem Ergebnis übernehmen). */
  detectAxisMap(seg) {
    const first = seg.findIndex((s) => s.up);
    if (first < 0 || seg.length < 6) return;
    const errs = {};
    for (const [name, map] of Object.entries(AXIS_MAPS)) {
      let u = [...seg[first].up], err = 0, n = 0;
      for (let i = first + 1; i < seg.length; i++) {
        const s = seg[i];
        const w = scale(map(...s.raw), D2R);
        u = norm(sub(u, scale(cross(w, u), s.dt)));
        if (s.up) { err += 1 - dot(u, s.up); n++; }
      }
      errs[name] = n ? err / n : Infinity;
    }
    const ranked = Object.entries(errs).sort((a, b) => a[1] - b[1]);
    if (ranked[0][1] < 0.08 && ranked[1][1] > ranked[0][1] * 3 && ranked[0][0] !== this.axisMap) {
      this.axisMap = ranked[0][0];
      try { localStorage.setItem('sb-axismap', this.axisMap); } catch { /* egal */ }
    }
  }
}
