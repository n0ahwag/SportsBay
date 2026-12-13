// Fortschritt: XP, Level, Freischaltungen, Ranglisten-Wertung (Elo) und Ränge.
// Reine Rechenfunktionen ohne Netzwerk, damit Bildschirm und Tests sie gleich nutzen.

export const MAX_LEVEL = 50;

/** XP, die man für den Schritt von Level n auf n+1 braucht. */
export function xpForNext(n) {
  return 120 + (n - 1) * 40;
}

/** Gesamt-XP, ab der Level n erreicht ist. */
export function xpAtLevel(n) {
  let t = 0;
  for (let i = 1; i < n; i++) t += xpForNext(i);
  return t;
}

/** { level, into, need, pct } aus Gesamt-XP */
export function levelInfo(xp = 0) {
  let level = 1;
  while (level < MAX_LEVEL && xp >= xpAtLevel(level + 1)) level++;
  const base = xpAtLevel(level);
  const need = level >= MAX_LEVEL ? 1 : xpForNext(level);
  const into = level >= MAX_LEVEL ? 1 : xp - base;
  return { level, into, need, pct: Math.max(0, Math.min(1, into / need)) };
}

// Kugel-Designs (kind: 'ball'), Spiele und Funktionen, die mit dem Level freigeschaltet werden.
export const UNLOCKS = [
  { level: 1, kind: 'ball', id: 'classic', name: 'Klassik', desc: 'Marmoriert in deiner Spielerfarbe' },
  { level: 2, kind: 'ball', id: 'ocean', name: 'Ozean', desc: 'Tiefblau mit Wellen' },
  { level: 3, kind: 'feature', id: 'ranked', name: 'Ranked', desc: 'Gewertete Online-Spiele mit Rang' },
  { level: 4, kind: 'ball', id: 'flame', name: 'Flamme', desc: 'Glühendes Orange' },
  { level: 6, kind: 'ball', id: 'galaxy', name: 'Galaxie', desc: 'Sterne und Nebel' },
  { level: 8, kind: 'ball', id: 'ice', name: 'Eis', desc: 'Kühles Türkis mit Frost' },
  { level: 10, kind: 'ball', id: 'gold', name: 'Gold', desc: 'Glänzendes Gold' },
  { level: 12, kind: 'game', id: 'next-game', name: 'Neues Spiel', desc: 'Das nächste Spiel, sobald es fertig ist' },
  { level: 15, kind: 'ball', id: 'neon', name: 'Neon', desc: 'Schwarz mit Leuchtlinien' },
  { level: 20, kind: 'ball', id: 'rainbow', name: 'Regenbogen', desc: 'Alle Farben auf einmal' },
  { level: 30, kind: 'ball', id: 'champion', name: 'Champion', desc: 'Schwarz-Gold für echte Profis' },
];

export function isUnlocked(id, level) {
  const u = UNLOCKS.find((x) => x.id === id);
  return !!u && level >= u.level;
}

export const BALLS = UNLOCKS.filter((u) => u.kind === 'ball');

/** Was zwischen zwei Leveln neu freigeschaltet wurde. */
export function newUnlocks(fromLevel, toLevel) {
  return UNLOCKS.filter((u) => u.level > fromLevel && u.level <= toLevel);
}

/**
 * XP für ein beendetes Spiel.
 * r: { frames, score, strikes, spares, place, players, ranked }
 */
export function gameXp(r) {
  const parts = [];
  const full = r.frames !== 5;
  parts.push(['Spiel beendet', full ? 50 : 25]);
  if (r.strikes) parts.push([`${r.strikes} × Strike`, r.strikes * 10]);
  if (r.spares) parts.push([`${r.spares} × Spare`, r.spares * 5]);
  const pts = Math.round(r.score / (full ? 5 : 2.5));
  if (pts) parts.push([`${r.score} Punkte`, pts]);
  if (r.players > 1 && r.place === 1) parts.push(['Sieg', 40]);
  let total = parts.reduce((a, p) => a + p[1], 0);
  if (r.ranked) { const bonus = Math.round(total * 0.5); parts.push(['Ranked-Bonus', bonus]); total += bonus; }
  return { total: Math.min(total, 600), parts };
}

/** Strikes und Spares aus der Wurfliste zählen (passend zur Zählung in score.js). */
export function countMarks(rolls, n = 10) {
  let strikes = 0, spares = 0, i = 0;
  for (let f = 0; f < n && i < rolls.length; f++) {
    if (f < n - 1) {
      if (rolls[i] === 10) { strikes++; i++; continue; }
      if (rolls[i] + (rolls[i + 1] ?? 0) === 10 && rolls[i + 1] !== undefined) spares++;
      i += 2;
    } else {
      const r = rolls.slice(i, i + 3);
      let standing = 10;
      for (const k of r) {
        if (k === standing && standing === 10) strikes++;
        else if (k === standing) spares++;
        standing = k === standing ? 10 : standing - k;
      }
      i += 3;
    }
  }
  return { strikes, spares };
}

// ---------- Ranked ----------

export const START_RATING = 1000;

export const TIERS = [
  { min: 0, name: 'Bronze', color: '#c98a5a' },
  { min: 1100, name: 'Silber', color: '#b9c3d3' },
  { min: 1250, name: 'Gold', color: '#f1c24e' },
  { min: 1400, name: 'Platin', color: '#5fd3c4' },
  { min: 1550, name: 'Diamant', color: '#78a8ff' },
  { min: 1700, name: 'Champion', color: '#ff6fae' },
];

export function tierOf(rating = START_RATING) {
  let t = TIERS[0];
  for (const x of TIERS) if (rating >= x.min) t = x;
  const next = TIERS[TIERS.indexOf(t) + 1];
  return { ...t, next: next || null };
}

/**
 * Neue Wertung nach einem Spiel mit mehreren Spielern (Elo, paarweise verglichen).
 * me: { rating, score }, others: [{ rating, score }]
 * Neue Spieler (wenige Spiele) bewegen sich schneller, damit sie schnell ihren Platz finden.
 */
export function eloUpdate(me, others, gamesPlayed = 0) {
  if (!others.length) return { rating: me.rating, delta: 0 };
  const K = gamesPlayed < 10 ? 48 : 32;
  let sum = 0;
  for (const o of others) {
    const expected = 1 / (1 + 10 ** ((o.rating - me.rating) / 400));
    const actual = me.score > o.score ? 1 : me.score === o.score ? 0.5 : 0;
    sum += actual - expected;
  }
  const delta = Math.round((K * sum) / others.length * Math.min(2, Math.sqrt(others.length)));
  return { rating: Math.max(100, me.rating + delta), delta };
}

/** Name der Wertung für einen Spielmodus */
export const RANKED_MODES = [{ id: 'bowling', name: 'Bowling', desc: '10 Frames' }];
