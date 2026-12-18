// Beachvolleyball-Physik: Ballflug als Wurfparabel (exakt vorausberechenbar), Netz mit Antennen, weicher Sand.
// Bewusst einfach: Jeder Ballkontakt wird so berechnet, dass der Ball ein gewünschtes Ziel trifft;
// daraus ergeben sich Laufwege und Zeitpunkte für den nächsten Kontakt.
//
// Koordinaten wie beim Tennis: Platzmitte am Boden = Ursprung, x = quer, y = hoch, z = längs.
// Team A (z > 0) steht vorne beim Bildschirm-Betrachter, Team B (z < 0) auf der anderen Netzseite.

export const C = {
  L: 16,       // Feldlänge (2 × 8 m)
  W: 8,        // Feldbreite
  netH: 2.0,   // Netzoberkante (passend zu den Figuren verkleinert)
  netDepth: 1, // Netzhöhe (Maschen)
  netW: 8.5,   // Netzbreite
  antH: 0.8,   // Antennen ragen über das Netz hinaus
  postX: 4.85, // Pfosten: Abstand zur Mitte
  r: 0.105,    // Ballradius
  sandX: 9.5,  // Sandfläche zum Laufen (halbe Breite)
  sandZ: 13,   // Sandfläche zum Laufen (halbe Länge)
};
export const HL = C.L / 2;
export const HW = C.W / 2;
export const G = 9.81;
export const STEP = 1 / 240;

export const sideOfZ = (z) => (z >= 0 ? 'A' : 'B');
export const zSign = (side) => (side === 'A' ? 1 : -1);

export function makeBall() {
  return { p: [0, 1, HL + 1], v: [0, 0, 0], rest: false, landed: 0 };
}

export function cloneBall(b) {
  return { p: [...b.p], v: [...b.v], rest: b.rest, landed: b.landed };
}

/** Landet der Ball im Feld? Linien gehören zum Feld (Ball berührt die Linie). */
export function inCourt(p) { return Math.abs(p[0]) <= HW + C.r && Math.abs(p[2]) <= HL + C.r; }

/** Wie weit liegt ein Punkt außerhalb des Felds (0 = im Feld) */
export function outBy(p) { return Math.max(0, Math.abs(p[0]) - HW - C.r, Math.abs(p[2]) - HL - C.r); }

/**
 * Ein Zeitschritt (exakt für konstante Beschleunigung, daher deckungsgleich mit posAt()).
 * Ereignis: null | { type: 'over' } (sauber übers Netz) | { type: 'net' } | { type: 'outside' } (außerhalb der Antennen)
 *         | { type: 'land', first }
 */
export function step(b, dt = STEP) {
  if (b.rest) return null;
  const p = b.p, v = b.v;
  const pz = p[2];
  p[0] += v[0] * dt;
  p[2] += v[2] * dt;
  p[1] += v[1] * dt - 0.5 * G * dt * dt;
  v[1] -= G * dt;

  // Netzebene überquert
  if ((pz > 0) !== (p[2] > 0) && p[1] > C.r) {
    const ax = Math.abs(p[0]);
    if (ax <= C.netW / 2 && p[1] - C.r < C.netH) {
      // ins Netz: Ball fällt auf der Seite herunter, von der er kam
      p[2] = pz > 0 ? C.r + 0.02 : -(C.r + 0.02);
      v[2] = -v[2] * 0.12;
      v[0] *= 0.3;
      v[1] = Math.min(0, v[1]) * 0.3;
      return { type: 'net' };
    }
    if (ax > HW + C.r) return { type: 'outside' };
    return { type: 'over' };
  }

  // Sand: schluckt den Aufprall fast vollständig
  if (p[1] <= C.r) {
    p[1] = C.r;
    const first = b.landed === 0;
    b.landed++;
    v[1] = Math.abs(v[1]) * 0.14;
    v[0] *= 0.28;
    v[2] *= 0.28;
    if (v[1] < 0.45 || b.landed > 2) { b.rest = true; v[0] = v[1] = v[2] = 0; }
    return { type: 'land', first };
  }
  return null;
}

/** Position nach t Sekunden (ohne Netz und Boden) */
export function posAt(b, t) {
  return [b.p[0] + b.v[0] * t, b.p[1] + b.v[1] * t - 0.5 * G * t * t, b.p[2] + b.v[2] * t];
}

/** Höchster Punkt der Flugbahn: { t, y } (t = 0, wenn der Ball schon fällt) */
export function apexOf(b) {
  const t = Math.max(0, b.v[1] / G);
  return { t, y: b.p[1] + b.v[1] * t - 0.5 * G * t * t };
}

/** Zeit, bis der Ball im Fallen auf Höhe h ist; null, wenn er so hoch nicht kommt */
export function timeToHeight(b, h) {
  const disc = b.v[1] * b.v[1] + 2 * G * (b.p[1] - h);
  if (disc < 0) return null;
  return (b.v[1] + Math.sqrt(disc)) / G;
}

/** Flug vorausberechnen bis zum Aufprall: Netzüberquerung, Netz, außerhalb der Antennen, Landepunkt */
export function predict(b, tMax = 8) {
  const s = cloneBall(b);
  const out = { cross: null, net: null, outside: null, land: null };
  let t = 0;
  while (t < tMax && !s.rest) {
    const e = step(s);
    t += STEP;
    if (!e) continue;
    if (e.type === 'over') out.cross = { t, p: [...s.p] };
    else if (e.type === 'outside') out.outside = { t, p: [...s.p] };
    else if (e.type === 'net') out.net = { t, p: [...s.p] };
    else if (e.type === 'land') { out.land = { t, p: [...s.p] }; break; }
  }
  return out;
}

/** Flug von p0 nach p1 in T Sekunden */
export function solveTime(p0, p1, T) {
  return { v: [(p1[0] - p0[0]) / T, (p1[1] - p0[1] + 0.5 * G * T * T) / T, (p1[2] - p0[2]) / T], T };
}

/** Flug von p0 nach p1 mit Scheitelhöhe H (mindestens knapp über beiden Punkten); p1 wird im Fallen erreicht */
export function solveApex(p0, p1, H) {
  const h = Math.max(H, p0[1] + 0.05, p1[1] + 0.05);
  const vy = Math.sqrt(2 * G * (h - p0[1]));
  const T = (vy + Math.sqrt(2 * G * (h - p1[1]))) / G;
  return { v: [(p1[0] - p0[0]) / T, vy, (p1[2] - p0[2]) / T], T };
}

/**
 * Übers Netz nach p1 (auf der anderen Seite) in mindestens T Sekunden: Ist die Bahn zu flach,
 * wird sie langsamer (höherer Bogen), bis der Ball das Netz mit Abstand `clear` überquert.
 */
export function solveOver(p0, p1, T, clear = 0.1) {
  const f = p0[2] / (p0[2] - p1[2]); // Anteil des Wegs bis zur Netzebene (waagrecht gleichförmig)
  if (f > 0 && f < 1) {
    const need = C.netH + C.r + clear - (p0[1] * (1 - f) + p1[1] * f);
    if (need > 0) T = Math.max(T, Math.sqrt((2 * need) / (G * f * (1 - f))));
  }
  return solveTime(p0, p1, T);
}

/** Wo und wann überquert die Bahn die Netzebene? null, wenn nicht */
export function atNet(p0, v) {
  if (Math.abs(v[2]) < 1e-6 || p0[2] * v[2] >= 0) return null;
  const t = -p0[2] / v[2];
  return { t, x: p0[0] + v[0] * t, y: p0[1] + v[1] * t - 0.5 * G * t * t };
}
