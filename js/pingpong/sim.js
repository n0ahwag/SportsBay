// Tischtennis-Physik: Ballflug, Aufsprünge, Netz, Boden. Bewusst einfach und vorhersagbar,
// damit Schläge exakt berechnet (Ziel treffen) und Flugbahnen vorhergesagt werden können.
//
// Koordinaten: Tischmitte = Ursprung am Boden, x = quer, y = hoch, z = längs.
// Seite A (z > 0) steht vorne beim Bildschirm-Betrachter, Seite B (z < 0) hinten.

export const T = { L: 2.74, W: 1.525, H: 0.76, net: 0.1525, r: 0.02 };
export const HL = T.L / 2;
export const HW = T.W / 2;
export const NET_TOP = T.H + T.net;
export const G = 9.81;
export const STEP = 1 / 240;
const TABLE_E = 0.88;  // Sprungkraft Tisch
const FLOOR_E = 0.55;

/** Wirksame Erdbeschleunigung: Vorwärtsdrall (spin > 0) drückt den Ball nach unten, Rückwärtsdrall trägt ihn. */
export function gEff(spin) { return G + spin * 5.5; }

export const sideOfZ = (z) => (z >= 0 ? 'A' : 'B');
export const zSign = (side) => (side === 'A' ? 1 : -1);

export function makeBall() {
  return { p: [0, T.H + 0.3, HL], v: [0, 0, 0], spin: 0, floorHits: 0, rest: false };
}

export function cloneBall(b) {
  return { p: [...b.p], v: [...b.v], spin: b.spin, floorHits: b.floorHits, rest: b.rest };
}

/** Ein Zeitschritt. Gibt ein Ereignis zurück: null | { type: 'table', side } | { type: 'net' } | { type: 'floor' } */
export function step(b, dt = STEP) {
  if (b.rest) return null;
  const p = b.p, v = b.v;
  const g = gEff(b.spin);
  const pz = p[2], py = p[1];
  p[0] += v[0] * dt;
  p[2] += v[2] * dt;
  p[1] += v[1] * dt - 0.5 * g * dt * dt;
  v[1] -= g * dt;

  // Netz (inkl. etwas Überstand der Pfosten)
  if ((pz > 0) !== (p[2] > 0) && Math.abs(p[0]) < HW + 0.15 && p[1] - T.r < NET_TOP && p[1] > T.H - 0.05) {
    p[2] = pz > 0 ? 0.03 : -0.03;
    v[2] *= -0.22; v[0] *= 0.4; v[1] = Math.min(v[1], 0) * 0.3;
    b.spin = 0;
    return { type: 'net' };
  }
  // Tisch
  if (v[1] < 0 && p[1] - T.r <= T.H && py - T.r >= T.H - 0.03 && Math.abs(p[0]) <= HW && Math.abs(p[2]) <= HL) {
    p[1] = T.H + T.r;
    v[1] = -v[1] * TABLE_E;
    v[0] *= 0.96; v[2] *= 0.96;
    v[2] += Math.sign(v[2]) * b.spin * 0.7; // Vorwärtsdrall springt nach vorne ab
    b.spin *= 0.5;
    return { type: 'table', side: sideOfZ(p[2]) };
  }
  // Boden
  if (v[1] < 0 && p[1] - T.r <= 0) {
    p[1] = T.r;
    v[1] = -v[1] * FLOOR_E;
    v[0] *= 0.8; v[2] *= 0.8;
    b.spin = 0;
    b.floorHits++;
    if (b.floorHits > 5 || Math.abs(v[1]) < 0.3) { b.rest = true; v[0] = v[1] = v[2] = 0; }
    return { type: 'floor' };
  }
  return null;
}

/** Geschwindigkeit, um von p0 in der Zeit t den Punkt target (auf Tischhöhe) zu erreichen. */
export function launch(p0, target, t, spin) {
  const g = gEff(spin);
  return [(target[0] - p0[0]) / t, (target[1] - p0[1]) / t + 0.5 * g * t, (target[2] - p0[2]) / t];
}

/** Höhe des Balls über dem Netz beim Überqueren (negativ = bleibt hängen), oder null wenn er nicht übers Netz fliegt. */
export function netClearance(p0, v, spin) {
  if (Math.abs(v[2]) < 1e-6 || (p0[2] > 0) === (v[2] > 0)) return null;
  const t = -p0[2] / v[2];
  const y = p0[1] + v[1] * t - 0.5 * gEff(spin) * t * t;
  return y - T.r - NET_TOP;
}

/**
 * Schlag so berechnen, dass er (sofern möglich) über das Netz geht und auf target landet.
 * Ist der Ball zu flach, wird die Flugzeit verlängert (höherer Bogen).
 */
export function solveShot(p0, target, t, spin, minClear = 0.04) {
  let v = launch(p0, target, t, spin);
  for (let i = 0; i < 30; i++) {
    const c = netClearance(p0, v, spin);
    if (c === null || c >= minClear) break;
    t *= 1.07;
    v = launch(p0, target, t, spin);
  }
  return { v, t };
}

/** Flugbahn vorausberechnen: liefert Ereignisse mit Zeit und Position. */
export function predict(b0, maxT = 3, stopAfter = 4) {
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
 * Wann und wo soll der Spieler auf Seite `side` den Ball schlagen? Der Ball ist gerade auf seiner Seite
 * aufgesprungen. Idealer Moment: wenn der Ball die Schlagebene hinter dem Tisch erreicht oder – bei
 * kurzen Bällen – nach dem höchsten Punkt wieder auf etwa 14 cm über den Tisch fällt.
 */
export function hitPoint(b0, side) {
  const b = cloneBall(b0);
  const s = zSign(side);
  const plane = HL + 0.22;
  let t = 0, apex = null;
  while (t < 2.5 && !b.rest) {
    const e = step(b);
    t += STEP;
    const p = b.p;
    if (apex === null && b.v[1] < 0) apex = t;
    if (p[2] * s >= plane) return { t, p: [...p], high: p[1] - T.H };
    if (apex !== null && p[1] <= T.H + 0.14 && Math.abs(p[2]) <= HL + 0.05) return { t, p: [...p], high: p[1] - T.H };
    if (e && (e.type === 'floor' || (e.type === 'table' && e.side === side))) return { t, p: [...p], high: p[1] - T.H };
  }
  return null;
}

/** Wo wird der Spieler auf Seite `side` den Ball schlagen, nachdem er dort aufgesprungen ist? (für die Laufwege) */
export function hitAfterBounce(b0, side) {
  const b = cloneBall(b0);
  let t = 0;
  while (t < 2.5 && !b.rest) {
    const e = step(b);
    t += STEP;
    if (!e) continue;
    if (e.type === 'table' && e.side === side) {
      const hp = hitPoint(b, side);
      return hp ? { ...hp, t: hp.t + t } : null;
    }
    if (e.type === 'floor' || e.type === 'table') return null;
  }
  return null;
}
