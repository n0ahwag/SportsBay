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
  { level: 12, kind: 'game', id: 'next-game', name: 'Frisbee', desc: 'Das nächste Spiel, sobald es fertig ist' },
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
  if (r.game === 'pingpong') {
    parts.push(['Spiel beendet', 40]);
    if (r.score) parts.push([`${r.score} Punkte`, r.score * 2]);
    if (r.smashes) parts.push([`${r.smashes} × Schmetterball`, r.smashes * 5]);
    if (r.players > 1 && r.place === 1) parts.push([r.cpu === 'hard' ? 'Sieg gegen CPU (Schwer)' : 'Sieg', r.cpu === 'hard' ? 60 : r.cpu === 'easy' ? 25 : 40]);
    return { total: Math.min(parts.reduce((a, p) => a + p[1], 0), 600), parts };
  }
  if (r.game === 'tennis') {
    parts.push(['Match beendet', 40]);
    if (r.score) parts.push([`${r.score} × Spiel gewonnen`, r.score * 15]);
    if (r.won) parts.push([`${r.won} Punkte`, r.won]);
    if (r.aces) parts.push([`${r.aces} × Ass`, r.aces * 6]);
    if (r.winners) parts.push([`${r.winners} × Winner`, r.winners * 3]);
    if (r.smashes) parts.push([`${r.smashes} × Schmetterball`, r.smashes * 5]);
    if (r.players > 1 && r.place === 1) parts.push([r.cpu === 'hard' ? 'Sieg gegen CPU (Schwer)' : 'Sieg', r.cpu === 'hard' ? 60 : r.cpu === 'easy' ? 25 : 40]);
    return { total: Math.min(parts.reduce((a, p) => a + p[1], 0), 600), parts };
  }
  if (r.game === 'volleyball') {
    parts.push(['Satz beendet', 40]);
    if (r.score) parts.push([`${r.score} Punkte`, r.score * 2]);
    if (r.aces) parts.push([`${r.aces} × Ass`, r.aces * 6]);
    if (r.kills) parts.push([`${r.kills} × Angriffspunkt`, r.kills * 4]);
    if (r.smashes) parts.push([`${r.smashes} × Schmetterball`, r.smashes * 3]);
    if (r.digs) parts.push([`${r.digs} × Abwehr`, r.digs * 2]);
    if (r.players > 1 && r.place === 1) parts.push([r.cpu === 'hard' ? 'Sieg gegen CPU (Schwer)' : 'Sieg', r.cpu === 'hard' ? 60 : r.cpu === 'easy' ? 25 : 40]);
    return { total: Math.min(parts.reduce((a, p) => a + p[1], 0), 600), parts };
  }
  if (r.game === 'basketball') {
    parts.push(['Spiel beendet', 30]);
    if (r.score) parts.push([`${r.score} Treffer`, r.score * 4]);
    if (r.swishes) parts.push([`${r.swishes} × Swish`, r.swishes * 2]);
    if (r.perfect) parts.push([`${r.perfect} × 5 von 5`, r.perfect * 15]);
    if (r.players > 1 && r.place === 1) parts.push(['Sieg', 40]);
    return { total: Math.min(parts.reduce((a, p) => a + p[1], 0), 600), parts };
  }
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

// ---------- Tagesaufgaben ----------
// Jeden Tag 3 Aufgaben, für alle gleich (aus dem Datum gewürfelt). Fortschritt liegt im Profil unter daily.

export const QUESTS = [
  { id: 'strikes3', kind: 'strikes', target: 3, xp: 60, text: 'Wirf 3 Strikes' },
  { id: 'strikes6', kind: 'strikes', target: 6, xp: 100, text: 'Wirf 6 Strikes' },
  { id: 'spares3', kind: 'spares', target: 3, xp: 50, text: 'Wirf 3 Spares' },
  { id: 'spares5', kind: 'spares', target: 5, xp: 80, text: 'Wirf 5 Spares' },
  { id: 'games2', kind: 'games', target: 2, xp: 50, text: 'Spiele 2 Spiele zu Ende' },
  { id: 'games4', kind: 'games', target: 4, xp: 90, text: 'Spiele 4 Spiele zu Ende' },
  { id: 'score120', kind: 'score', target: 120, xp: 70, text: 'Erreiche 120 Punkte in einem Spiel' },
  { id: 'score160', kind: 'score', target: 160, xp: 110, text: 'Erreiche 160 Punkte in einem Spiel' },
  { id: 'win1', kind: 'win', target: 1, xp: 70, text: 'Gewinne ein Spiel gegen andere' },
  { id: 'online1', kind: 'online', target: 1, xp: 60, text: 'Spiele ein Online-Spiel' },
  { id: 'double1', kind: 'double', target: 1, xp: 70, text: 'Wirf zwei Strikes hintereinander' },
  { id: 'hoops12', kind: 'hoops', target: 12, xp: 70, text: 'Triff 12 Körbe in einem Basketball-Spiel' },
  { id: 'swish3', kind: 'swish', target: 3, xp: 60, text: 'Wirf 3 Swishes beim Basketball' },
  { id: 'aces2', kind: 'aces', target: 2, xp: 60, text: 'Schlage 2 Asse beim Tennis' },
  { id: 'kills3', kind: 'kills', target: 3, xp: 60, text: 'Mache 3 Angriffspunkte beim Volleyball' },
];
export const DAILY_BONUS = 100;
export const QUEST_ICONS = { strikes: 'bolt', spares: 'check', games: 'play', score: 'star', win: 'crown', online: 'globe', double: 'bolt', hoops: 'trophy', swish: 'star', aces: 'bolt', kills: 'bolt' };

/** Heutiges Datum (Gerätezeit) als 2026-12-14 */
export function todayKey(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Millisekunden bis Mitternacht (neue Aufgaben) */
export function msToNextDay(d = new Date()) {
  const n = new Date(d); n.setHours(24, 0, 0, 0);
  return n - d;
}

function hash(s) {
  let h = 2166136261;
  for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** Die 3 Aufgaben eines Tages, jede mit anderer Art */
export function dailyQuests(day = todayKey()) {
  let seed = hash('sportsbay:' + day);
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const pool = [...QUESTS];
  const out = [];
  while (out.length < 3 && pool.length) {
    const q = pool.splice(Math.floor(rnd() * pool.length), 1)[0];
    if (!out.some((o) => o.kind === q.kind || (o.kind === 'strikes' && q.kind === 'double') || (o.kind === 'double' && q.kind === 'strikes'))) out.push(q);
  }
  return out;
}

/** Zwei Strikes hintereinander (auch über Frames hinweg) */
export function countDoubles(rolls, n = 10) {
  const marks = [];
  let i = 0;
  for (let f = 0; f < n && i < rolls.length; f++) {
    if (f < n - 1) {
      if (rolls[i] === 10) { marks.push('X'); i++; } else { marks.push('-'); i += 2; }
    } else {
      let standing = 10;
      for (const k of rolls.slice(i, i + 3)) {
        marks.push(k === 10 && standing === 10 ? 'X' : '-');
        standing = k === standing ? 10 : standing - k;
      }
      i += 3;
    }
  }
  let d = 0;
  for (let j = 1; j < marks.length; j++) if (marks[j] === 'X' && marks[j - 1] === 'X') d++;
  return d;
}

/** Stand der heutigen Aufgaben (setzt sich bei neuem Tag zurück) */
export function questState(daily, day = todayKey()) {
  const cur = daily?.day === day ? daily : { day, p: {}, done: {}, bonus: false };
  return dailyQuests(day).map((q) => ({ ...q, progress: Math.min(cur.p?.[q.id] || 0, q.target), done: !!cur.done?.[q.id] }));
}

/**
 * Ergebnis eines Spiels auf die Aufgaben anwenden.
 * r: { score, strikes, spares, doubles, won, online, frames, hoops, swishes, aces, kills }
 * Liefert { daily, completed: [Aufgaben], bonus: bool, xp }
 */
export function applyQuests(daily, r, day = todayKey()) {
  const cur = daily?.day === day ? daily : { day, p: {}, done: {}, bonus: false };
  const next = { day, p: { ...(cur.p || {}) }, done: { ...(cur.done || {}) }, bonus: !!cur.bonus };
  const completed = [];
  const quests = dailyQuests(day);
  for (const q of quests) {
    const old = next.p[q.id] || 0;
    let v = old;
    if (q.kind === 'strikes') v = old + r.strikes;
    else if (q.kind === 'spares') v = old + r.spares;
    else if (q.kind === 'games') v = old + 1;
    else if (q.kind === 'score') v = Math.max(old, r.score);
    else if (q.kind === 'win') v = old + (r.won ? 1 : 0);
    else if (q.kind === 'online') v = old + (r.online ? 1 : 0);
    else if (q.kind === 'double') v = old + (r.doubles || 0);
    else if (q.kind === 'hoops') v = Math.max(old, r.hoops || 0);
    else if (q.kind === 'swish') v = old + (r.swishes || 0);
    else if (q.kind === 'aces') v = old + (r.aces || 0);
    else if (q.kind === 'kills') v = old + (r.kills || 0);
    next.p[q.id] = Math.min(v, 100000);
    if (!next.done[q.id] && v >= q.target) { next.done[q.id] = true; completed.push(q); }
  }
  let bonus = false;
  if (!next.bonus && quests.every((q) => next.done[q.id])) { next.bonus = true; bonus = true; }
  const xp = completed.reduce((a, q) => a + q.xp, 0) + (bonus ? DAILY_BONUS : 0);
  return { daily: next, completed, bonus, xp };
}
