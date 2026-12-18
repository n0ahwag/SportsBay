// Spielerprofil in Firebase: users/<uid>
//   name, color, usePhoto, ball, xp, stats/<spiel>{games, wins, best, total, strikes, spares}, ranked/<modus>{rating, games, wins, peak}
// Bestenliste: leaderboard/<modus>/<uid> { name, rating, games, photo?, color }
//
// Hinweis: Ohne eigenen Server (in Firebase kostenpflichtig) schreibt jeder Bildschirm seine Werte selbst.
// Die Sicherheitsregeln begrenzen, was geschrieben werden darf (nur eigenes Profil, XP nur steigend, Wertung in sinnvollen Grenzen).
import { loadFirebase, fb, db, profile as authProfile, onProfile } from './fb.js';
import { levelInfo, START_RATING, eloUpdate, gameXp, newUnlocks, applyQuests } from '../progress.js';

let data = null; // users/<uid>
let unsub = null;
let uidLoaded = null;
const listeners = new Set();

export function onUserData(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function emit() { for (const fn of listeners) fn(userData()); }

/** Zusammengeführtes Profil: Anmeldung + gespeicherte Daten */
export function userData() {
  const a = authProfile();
  if (!a) return null;
  const d = data || {};
  const name = d.name || a.name || '';
  const xp = d.xp || 0;
  return {
    uid: a.uid, guest: a.guest, name, color: d.color || '#ff7a45', photo: a.photo,
    usePhoto: d.usePhoto !== false && !!a.photo, ball: d.ball || 'classic',
    xp, ...levelInfo(xp), stats: d.stats || {}, ranked: d.ranked || {}, daily: d.daily || null, loaded: !!data,
  };
}

/** Profil laden und aktuell halten (nach dem Laden von Firebase aufrufen). */
export function watchUser() {
  const a = authProfile();
  if (!a || uidLoaded === a.uid) return;
  unsub?.();
  uidLoaded = a.uid;
  data = null;
  unsub = fb.onValue(fb.ref(db, `users/${a.uid}`), (s) => { data = s.val() || {}; emit(); }, () => { data = {}; emit(); });
}
onProfile(() => { if (fb) watchUser(); emit(); });

export async function ensureUser() {
  await loadFirebase();
  watchUser();
  await waitLoaded();
  return userData();
}

/** Name, Farbe, Profilbild an/aus, Kugel ändern */
export async function saveProfile(part) {
  await ensureUser();
  const u = userData();
  const upd = { seen: fb.serverTimestamp() };
  if (part.name !== undefined) {
    const n = String(part.name).replace(/\s+/g, ' ').trim().slice(0, 20);
    if (n.length < 2) throw new Error('Der Name braucht mindestens 2 Zeichen.');
    upd.name = n;
  }
  if (part.color) upd.color = part.color;
  if (part.usePhoto !== undefined) upd.usePhoto = !!part.usePhoto;
  if (part.ball) upd.ball = part.ball;
  if (!data?.name && !upd.name) upd.name = (u.name || 'Spieler').slice(0, 20);
  await fb.update(fb.ref(db, `users/${u.uid}`), upd);
  if (upd.name && u.ranked) {
    // Name auch in den Bestenlisten aktualisieren
    for (const mode of Object.keys(u.ranked)) {
      fb.update(fb.ref(db, `leaderboard/${mode}/${u.uid}`), { name: upd.name }).catch(() => {});
    }
  }
}

/**
 * Ergebnis eines beendeten Spiels für das eigene Profil verbuchen.
 * r: { game, frames, score, strikes, spares, place, players, ranked, rankedMode, opponents:[{rating, score}], ratingAtStart }
 * Liefert { xp, parts, levelBefore, levelAfter, unlocks, rating?, delta? }
 */
export async function recordGame(r) {
  await ensureUser();
  const u = userData();
  const { total: gameTotal, parts } = gameXp(r);
  // Tagesaufgaben
  const pp = r.game === 'pingpong';
  const hb = r.game === 'basketball';
  const tn = r.game === 'tennis';
  const vb = r.game === 'volleyball';
  const q = applyQuests(u.daily, {
    score: r.game === 'bowling' || !r.game ? r.score : 0, strikes: r.strikes || 0, spares: r.spares || 0, doubles: r.doubles || 0,
    won: r.players > 1 && r.place === 1, online: !!r.online, hoops: hb ? r.score : 0, swishes: hb ? r.swishes || 0 : 0,
    aces: tn ? r.aces || 0 : 0, kills: vb ? r.kills || 0 : 0,
  });
  const total = Math.min(gameTotal + q.xp, 900);
  const before = levelInfo(u.xp).level;
  const xp = u.xp + total;
  const after = levelInfo(xp).level;
  const st = u.stats[r.game] || {};
  const won = r.players > 1 && r.place === 1;
  const stats = hb ? {
    games: (st.games || 0) + 1,
    wins: (st.wins || 0) + (won ? 1 : 0),
    best: Math.max(st.best || 0, r.score),
    made: (st.made || 0) + r.score,
    shots: (st.shots || 0) + (r.shots || 25),
    swishes: (st.swishes || 0) + (r.swishes || 0),
    perfect: (st.perfect || 0) + (r.perfect || 0),
  } : tn ? {
    games: (st.games || 0) + 1,
    wins: (st.wins || 0) + (won ? 1 : 0),
    gamesWon: (st.gamesWon || 0) + (r.score || 0),
    points: (st.points || 0) + (r.won || 0),
    aces: (st.aces || 0) + (r.aces || 0),
    winners: (st.winners || 0) + (r.winners || 0),
    smashes: (st.smashes || 0) + (r.smashes || 0),
    hardWins: (st.hardWins || 0) + (r.cpu === 'hard' && won ? 1 : 0),
  } : vb ? {
    games: (st.games || 0) + 1,
    wins: (st.wins || 0) + (won ? 1 : 0),
    points: (st.points || 0) + (r.score || 0),
    aces: (st.aces || 0) + (r.aces || 0),
    kills: (st.kills || 0) + (r.kills || 0),
    digs: (st.digs || 0) + (r.digs || 0),
    blocks: (st.blocks || 0) + (r.blocks || 0),
    smashes: (st.smashes || 0) + (r.smashes || 0),
    hardWins: (st.hardWins || 0) + (r.cpu === 'hard' && won ? 1 : 0),
  } : pp ? {
    games: (st.games || 0) + 1,
    wins: (st.wins || 0) + (won ? 1 : 0),
    points: (st.points || 0) + r.score,
    smashes: (st.smashes || 0) + (r.smashes || 0),
    winners: (st.winners || 0) + (r.winners || 0),
    hardWins: (st.hardWins || 0) + (r.cpu === 'hard' && won ? 1 : 0),
  } : {
    games: (st.games || 0) + 1,
    wins: (st.wins || 0) + (r.players > 1 && r.place === 1 ? 1 : 0),
    best: Math.max(st.best || 0, r.frames === 10 ? r.score : 0),
    total: (st.total || 0) + (r.frames === 10 ? r.score : 0),
    full: (st.full || 0) + (r.frames === 10 ? 1 : 0),
    strikes: (st.strikes || 0) + r.strikes,
    spares: (st.spares || 0) + r.spares,
  };
  const upd = { xp, [`stats/${r.game}`]: stats, daily: q.daily, seen: fb.serverTimestamp() };
  if (!data?.name) upd.name = (u.name || 'Spieler').slice(0, 20);
  const out = { xp: total, parts, quests: q.completed, questBonus: q.bonus, levelBefore: before, levelAfter: after, unlocks: newUnlocks(before, after) };

  if (r.ranked && !u.guest) {
    const mode = r.rankedMode;
    const cur = u.ranked[mode] || {};
    const startRating = r.ratingAtStart ?? cur.rating ?? START_RATING;
    const { rating, delta } = eloUpdate({ rating: startRating, score: r.score }, r.opponents || [], cur.games || 0);
    const rk = { rating, games: (cur.games || 0) + 1, wins: (cur.wins || 0) + (r.place === 1 ? 1 : 0), peak: Math.max(cur.peak || START_RATING, rating) };
    upd[`ranked/${mode}`] = rk;
    out.rating = rating;
    out.delta = delta;
    out.ratingBefore = startRating;
    // Profil und Bestenliste in einem Schritt schreiben (die Regeln prüfen, dass beide zusammenpassen)
    const root = {};
    for (const [k, v] of Object.entries(upd)) root[`users/${u.uid}/${k}`] = v;
    root[`leaderboard/${mode}/${u.uid}`] = {
      name: (data?.name || u.name || 'Spieler').slice(0, 20), rating, games: rk.games, color: u.color,
      photo: u.usePhoto ? u.photo : null,
    };
    await fb.update(fb.ref(db), root);
    return out;
  }
  await fb.update(fb.ref(db, `users/${u.uid}`), upd);
  return out;
}

function waitLoaded() {
  if (data) return Promise.resolve();
  return new Promise((resolve) => {
    const off = onUserData(() => { if (data) { off(); resolve(); } });
    setTimeout(() => { off(); resolve(); }, 5000);
  });
}

/** Bestenliste eines Modus (beste zuerst) */
export async function leaderboard(mode, n = 50) {
  await loadFirebase();
  const q = fb.query(fb.ref(db, `leaderboard/${mode}`), fb.orderByChild('rating'), fb.limitToLast(n));
  const snap = await fb.get(q);
  const out = [];
  snap.forEach((c) => { out.push({ uid: c.key, ...c.val() }); });
  return out.sort((a, b) => b.rating - a.rating);
}
