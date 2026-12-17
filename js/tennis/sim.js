// Tennis-Physik: Ballflug mit Drall, Aufsprung auf dem Hartplatz, Netz und Bande.
// Bewusst einfach und vorhersagbar, damit Schläge exakt berechnet (Ziel treffen)
// und Flugbahnen für die Laufwege vorausberechnet werden können.
//
// Koordinaten: Platzmitte = Ursprung am Boden, x = quer, y = hoch, z = längs.
// Seite A (z > 0) steht vorne beim Bildschirm-Betrachter, Seite B (z < 0) hinten.

export const C = {
  L: 23.77,    // Grundlinie bis Grundlinie
  W: 8.23,     // Einzelfeld-Breite
  WD: 10.97,   // Doppelfeld-Breite (nur Linien)
  SL: 6.4,     // Aufschlaglinie: Abstand zum Netz
  netH: 0.914, // Netzhöhe Mitte
  postH: 1.07, // Netzhöhe an den Pfosten
  postX: 6.4,  // Pfosten: Abstand zur Mitte
  r: 0.034,    // Ballradius
  bandX: 9.4,  // Bande seitlich
  bandZ: 18.2, // Bande hinter der Grundlinie
};
export const HL = C.L / 2;
export const HW = C.W / 2;
export const HWD = C.WD / 2;
export const G = 9.81;
export const STEP = 1 / 240;
const COURT_E = 0.72; // Sprungkraft senkrecht
const COURT_F = 0.7;  // Abbremsen waagrecht beim Aufsprung
export const DRAG = 0.3; // Luftwiderstand (linear, 1/s): der Ball wird im Flug langsamer
const DF = Math.exp(-DRAG * STEP);
const DE = (1 - DF) / DRAG;

// Treffpunkt nach dem Aufsprung: höchster Punkt, wenn er nicht höher als `top` ist, sonst beim Fallen auf `h`;
// spätestens `back` Meter hinter der Grundlinie. Ab `smash` Höhe gibt es einen Schmetterball.
export const HIT = { h: 1.3, top: 1.5, back: 3.2, smash: 2.0 };

/** Wirksame Erdbeschleunigung: Vorwärtsdrall (spin > 0) zieht den Ball nach unten, Slice (spin < 0) trägt ihn. */
export function gEff(spin) { return G + spin * 4.5; }

export const sideOfZ = (z) => (z >= 0 ? 'A' : 'B');
export const zSign = (side) => (side === 'A' ? 1 : -1);

/** Oberkante des Netzes an der Stelle x (hängt zur Mitte hin durch) */
export function netHeight(x) {
  const k = Math.min(1, Math.abs(x) / C.postX);
  return C.netH + (C.postH - C.netH) * k * k;
}

export function makeBall() {
  return { p: [0, 1, HL], v: [0, 0, 0], spin: 0, bounces: 0, rest: false };
}

export function cloneBall(b) {
  return { p: [...b.p], v: [...b.v], spin: b.spin, bounces: b.bounces, rest: b.rest };
}

/** Liegt der Aufsprungpunkt im Einzelfeld? (Linie = drin) */
export function inCourt(p) { return Math.abs(p[0]) <= HW + 0.025 && Math.abs(p[2]) <= HL + 0.025; }

/** Liegt der Aufsprungpunkt im Aufschlagfeld auf Seite `side`, Hälfte `sx` (+1 / -1 = x-Vorzeichen)? */
export function inBox(p, side, sx) {
  return p[2] * zSign(side) >= 0 && Math.abs(p[2]) <= C.SL + 0.025 && p[0] * sx >= -0.025 && Math.abs(p[0]) <= HW + 0.025;
}

/** Ein Zeitschritt. Ereignis: null | { type: 'bounce' } | { type: 'net' } | { type: 'band' } */
export function step(b, dt = STEP) {
  if (b.rest) return null;
  const p = b.p, v = b.v;
  const g = gEff(b.spin);
  const pz = p[2];
  // exakt integriert mit linearem Luftwiderstand
  const f = dt === STEP ? DF : Math.exp(-DRAG * dt);
  const E = dt === STEP ? DE : (1 - f) / DRAG;
  const gk = g / DRAG;
  p[0] += v[0] * E;
  p[2] += v[2] * E;
  p[1] += (v[1] + gk) * E - gk * dt;
  v[0] *= f; v[2] *= f;
  v[1] = (v[1] + gk) * f - gk;

  // Netz (zwischen den Pfosten)
  if ((pz > 0) !== (p[2] > 0) && Math.abs(p[0]) < C.postX + 0.05 && p[1] - C.r < netHeight(p[0])) {
    p[2] = pz > 0 ? 0.06 : -0.06;
    v[2] *= -0.12; v[0] *= 0.3; v[1] = Math.min(v[1], 0) * 0.2;
    b.spin = 0;
    return { type: 'net' };
  }
  // Boden
  if (v[1] < 0 && p[1] - C.r <= 0) {
    p[1] = C.r;
    const e = COURT_E + Math.max(-0.4, Math.min(0.8, b.spin)) * 0.06;
    v[1] = -v[1] * e;
    const hs = Math.hypot(v[0], v[2]);
    v[0] *= COURT_F; v[2] *= COURT_F;
    if (hs > 0.5) {
      // Vorwärtsdrall springt nach vorne ab, Slice bleibt flach und wird langsamer
      const kick = (b.spin * 1.3) / hs;
      v[0] += v[0] * kick; v[2] += v[2] * kick;
    }
    b.spin *= 0.4;
    b.bounces++;
    if (b.bounces > 7 || v[1] < 0.25) { b.rest = true; v[0] = v[1] = v[2] = 0; }
    return { type: 'bounce' };
  }
  // Bande
  if (Math.abs(p[2]) > C.bandZ && p[2] * v[2] > 0) {
    v[2] *= -0.15; v[0] *= 0.4; b.spin = 0;
    return { type: 'band' };
  }
  if (Math.abs(p[0]) > C.bandX && p[0] * v[0] > 0) {
    v[0] *= -0.15; v[2] *= 0.4; b.spin = 0;
    return { type: 'band' };
  }
  return null;
}

/** Weg-Faktor mit Luftwiderstand nach der Zeit t: x(t) = x0 + v0 * flyE(t) */
const flyE = (t) => (1 - Math.exp(-DRAG * t)) / DRAG;

/** Geschwindigkeit, um von p0 in der Zeit t den Punkt target zu erreichen. */
export function launch(p0, target, t, spin) {
  const gk = gEff(spin) / DRAG;
  const E = flyE(t);
  return [(target[0] - p0[0]) / E, (target[1] - p0[1] + gk * t) / E - gk, (target[2] - p0[2]) / E];
}

/** Position nach der Zeit t (ohne Aufsprung) */
export function flyTo(p0, v, spin, t) {
  const gk = gEff(spin) / DRAG;
  const E = flyE(t);
  return [p0[0] + v[0] * E, p0[1] + (v[1] + gk) * E - gk * t, p0[2] + v[2] * E];
}

/** Höhe des Balls über der Netzkante beim Überqueren (negativ = Netz), oder null wenn er nicht übers Netz fliegt. */
export function netClearance(p0, v, spin) {
  if (Math.abs(v[2]) < 1e-6 || (p0[2] > 0) === (v[2] > 0)) return null;
  const a = 1 + (DRAG * p0[2]) / v[2];
  if (a <= 0) return -9; // erreicht das Netz nie
  const t = -Math.log(a) / DRAG;
  const q = flyTo(p0, v, spin, t);
  return q[1] - C.r - netHeight(q[0]);
}

/**
 * Schlag so berechnen, dass er (sofern möglich) über das Netz geht und auf target landet.
 * Ist der Ball zu flach, wird die Flugzeit verlängert (höherer Bogen).
 */
export function solveShot(p0, target, t, spin, minClear = 0.15) {
  let v = launch(p0, target, t, spin);
  for (let i = 0; i < 40; i++) {
    const c = netClearance(p0, v, spin);
    if (c === null || c >= minClear) break;
    t *= 1.05;
    v = launch(p0, target, t, spin);
  }
  return { v, t };
}

/** Flugbahn vorausberechnen: Ereignisse mit Zeit und Position. */
export function predict(b0, maxT = 4, stopAfter = 4) {
  const b = cloneBall(b0);
  const events = [];
  let t = 0;
  while (t < maxT && events.length < stopAfter && !b.rest) {
    const e = step(b);
    t += STEP;
    if (e) events.push({ ...e, t, p: [...b.p], v: [...b.v] });
  }
  return events;
}

/**
 * Wann und wo schlägt der Spieler auf Seite `side` den Ball? Der Ball ist gerade dort aufgesprungen.
 * Ideal: wenn er nach dem höchsten Punkt wieder auf Hüfthöhe fällt. Hohe Bälle (Schmetterball-Chance)
 * nimmt der Spieler am höchsten Punkt, tiefe Bälle spätestens ein paar Meter hinter der Grundlinie.
 */
export function hitPoint(b0, side) {
  const b = cloneBall(b0);
  const s = zSign(side);
  let t = 0, apex = false;
  while (t < 3.5 && !b.rest) {
    const e = step(b);
    t += STEP;
    const p = b.p;
    if (!apex && b.v[1] < 0) {
      apex = true;
      // nicht zu hoch: am höchsten Punkt nehmen; sehr hoch: Schmetterball
      if (p[1] <= HIT.top) return { t, p: [...p], high: p[1] };
      if (p[1] >= HIT.smash + 0.3 && p[2] * s <= HL + HIT.back) return { t, p: [...p], high: p[1], smash: true };
    }
    if (p[2] * s >= HL + HIT.back) return { t, p: [...p], high: p[1], smash: p[1] >= HIT.smash };
    if (apex && p[1] <= HIT.h) return { t, p: [...p], high: p[1] };
    if (e) return { t, p: [...p], high: p[1] };
  }
  return null;
}

/** Wo wird der Spieler auf Seite `side` den Ball schlagen, nachdem er dort aufgesprungen ist? (für die Laufwege) */
export function hitAfterBounce(b0, side) {
  const b = cloneBall(b0);
  let t = 0;
  while (t < 4 && !b.rest) {
    const e = step(b);
    t += STEP;
    if (!e) continue;
    if (e.type === 'bounce' && sideOfZ(b.p[2]) === side) {
      const hp = hitPoint(b, side);
      return hp ? { ...hp, t: hp.t + t, bounce: [...b.p] } : null;
    }
    return null;
  }
  return null;
}
