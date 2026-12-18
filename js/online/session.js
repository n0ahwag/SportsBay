// Online-Lobby über Firebase Realtime Database.
//
// lobbies/<CODE>/meta              Name, Gastgeber, Sichtbarkeit, Frames, max. Spieler, Status
// lobbies/<CODE>/screens/<sid>     ein Eintrag pro Bildschirm (verschwindet automatisch bei Abbruch)
//                       .../players die Spieler an diesem Bildschirm
// lobbies/<CODE>/game              Spielstand: Reihenfolge, Würfe (rolls/<pid>/<i>), ausgeschiedene Spieler
// lobbies/<CODE>/stream/<sid>      Live-Bild als Ersatz, falls keine Direktverbindung klappt
// publicLobbies/<CODE>             Eintrag in der Liste offener Lobbys
// signal/<sid>                     Verbindungsaufbau zwischen Bildschirmen (WebRTC)
import { loadFirebase, fb, db, profile } from './fb.js';
import { Mesh } from './mesh.js';
import { userData, ensureUser } from './profile.js';

const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LEN = 5;
const STALE_MS = 6 * 3600 * 1000;
const RELAY_MS = 100; // höchstens 10 Ersatz-Bilder pro Sekunde über Firebase
export const MAX_ONLINE = 8;
export const MAX_PER_SCREEN = 4;

function randomCode() {
  let s = '';
  for (let i = 0; i < CODE_LEN; i++) s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  return s;
}

function makeSid(uid) {
  const old = sessionStorage.getItem('sb-sid');
  if (old && old.startsWith(uid + '_')) return old;
  const sid = `${uid}_${Math.random().toString(36).slice(2, 8)}`;
  sessionStorage.setItem('sb-sid', sid);
  return sid;
}

export function normalizeCode(c) {
  return String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LEN);
}

export async function listPublicLobbies() {
  await loadFirebase();
  const snap = await fb.get(fb.ref(db, 'publicLobbies'));
  const now = Date.now();
  const out = [];
  snap.forEach((c) => {
    const v = c.val();
    if (v && now - (v.updated || 0) < STALE_MS) out.push({ code: c.key, ...v });
  });
  return out.sort((a, b) => (a.status === 'open' ? 0 : 1) - (b.status === 'open' ? 0 : 1) || b.updated - a.updated);
}

export class OnlineSession {
  /** Neue Lobby anlegen; dieser Bildschirm ist Gastgeber. */
  static async create(settings) {
    await ensureUser();
    const me = profile();
    const sid = makeSid(me.uid);
    for (let tries = 0; tries < 8; tries++) {
      const code = randomCode();
      const metaRef = fb.ref(db, `lobbies/${code}/meta`);
      const pp = settings.game === 'pingpong';
      const game = ['pingpong', 'basketball', 'tennis', 'volleyball'].includes(settings.game) ? settings.game : 'bowling';
      const duel = pp || game === 'tennis' || game === 'volleyball'; // Duell: genau 2 Bildschirme/Spieler
      const meta = {
        name: settings.name, host: sid, visibility: settings.visibility, game,
        frames: game !== 'bowling' ? 10 : settings.ranked ? 10 : settings.frames, max: duel ? 2 : settings.max, status: 'open', created: fb.serverTimestamp(),
        ranked: !!settings.ranked && game === 'bowling',
      };
      if (pp) meta.points = [5, 11, 21].includes(settings.points) ? settings.points : 11;
      if (game === 'volleyball') meta.points = [7, 15, 21].includes(settings.points) ? settings.points : 15;
      const res = await fb.runTransaction(metaRef, (cur) => (cur ? undefined : meta), { applyLocally: false }).catch(() => null);
      if (res?.committed) {
        const s = new OnlineSession(code, sid);
        await s.enter();
        return s;
      }
    }
    throw new Error('Kein freier Lobby-Code gefunden.');
  }

  /** Einer bestehenden Lobby beitreten. Fehler: notfound | playing | full */
  static async join(code) {
    await ensureUser();
    code = normalizeCode(code);
    const snap = await fb.get(fb.ref(db, `lobbies/${code}`));
    const v = snap.val();
    if (!v?.meta) throw Object.assign(new Error('notfound'), { code: 'notfound' });
    const screens = v.screens || {};
    if (!Object.keys(screens).length) throw Object.assign(new Error('notfound'), { code: 'notfound' });
    const sid = makeSid(profile().uid);
    if (v.meta.ranked) {
      const u = userData();
      if (!u || u.guest) throw Object.assign(new Error('ranked-guest'), { code: 'ranked-guest' });
      if (u.level < 3) throw Object.assign(new Error('ranked-level'), { code: 'ranked-level' });
    }
    if (!screens[sid]) {
      if (v.meta.status === 'playing') throw Object.assign(new Error('playing'), { code: 'playing' });
      const count = Object.values(screens).reduce((n, s) => n + Object.keys(s.players || {}).length, 0);
      if (count >= (v.meta.max || MAX_ONLINE)) throw Object.assign(new Error('full'), { code: 'full' });
    }
    const s = new OnlineSession(code, sid);
    await s.enter();
    return s;
  }

  constructor(code, sid) {
    this.code = code;
    this.sid = sid;
    this.meta = null;
    this.screens = {};
    this.game = null;
    this.localPlayers = [];
    this.handlers = {};
    this.unsubs = [];
    this.lastRelay = 0;
    this.relayTimer = null;
    this.closed = false;
  }

  on(name, fn) { this.handlers[name] = fn; return this; }
  emit(name, ...a) { this.handlers[name]?.(...a); }

  get isHost() { return this.meta?.host === this.sid; }
  get base() { return `lobbies/${this.code}`; }
  ref(p) { return fb.ref(db, `${this.base}/${p}`); }
  get screenIds() { return Object.keys(this.screens); }

  async enter() {
    const me = profile();
    const screenRef = this.ref(`screens/${this.sid}`);
    const present = async () => {
      await fb.onDisconnect(screenRef).remove();
      const u = userData() || {};
      await fb.update(screenRef, {
        uid: me.uid, name: (u.name || profile().name || 'Bildschirm').slice(0, 40), photo: u.usePhoto ? u.photo : null,
        level: u.level || 1, google: !u.guest, joined: this.joinedAt ?? fb.serverTimestamp(),
      });
      this.pushPlayers();
    };
    await present();
    // Nach einem Verbindungsabbruch wieder eintragen
    let first = true;
    this.unsubs.push(fb.onValue(fb.ref(db, '.info/connected'), (s) => {
      if (s.val() === true && !first && !this.closed) present().catch(() => {});
      first = false;
    }));

    this.mesh = new Mesh(this.code, this.sid, {
      onMessage: (from, m) => this.emit('stream', from, m),
      onChange: () => this.emit('mesh'),
    });

    this.unsubs.push(fb.onValue(this.ref('meta'), (s) => {
      const had = this.meta;
      this.meta = s.val();
      if (!this.meta) { if (had) this.end('closed'); return; }
      this.emit('meta', this.meta);
      this.updatePublic();
    }));
    this.unsubs.push(fb.onValue(this.ref('screens'), (s) => {
      this.screens = s.val() || {};
      if (!this.screens[this.sid] && !this.closed && this.wasIn) { this.end('kicked'); return; }
      if (this.screens[this.sid]) { this.wasIn = true; this.joinedAt ??= this.screens[this.sid].joined; }
      this.mesh.setPeers(this.screenIds);
      this.checkHost();
      this.checkGone();
      this.updatePublic();
      this.emit('screens', this.screens);
    }));
    this.unsubs.push(fb.onValue(this.ref('game/info'), (s) => {
      const g = s.val();
      const prevRound = this.game?.round;
      this.game = g;
      this.listenRolls(g);
      this.listenEvents(g);
      if (g && g.round !== prevRound) this.emit('game', g);
      if (!g && prevRound) this.emit('game', null);
    }));
    this.unsubs.push(fb.onValue(this.ref('game/gone'), (s) => this.emit('gone', s.val() || {})));
    this.unsubs.push(fb.onValue(this.ref('stream'), (s) => {
      const all = s.val() || {};
      for (const [from, m] of Object.entries(all)) {
        if (from === this.sid || !m || this.mesh.isOpen(from)) continue;
        if (m.seq && this.relaySeen?.[from] === m.seq) continue;
        (this.relaySeen ??= {})[from] = m.seq;
        this.emit('stream', from, m.d);
      }
    }));
  }

  /** Würfe der laufenden Runde einzeln empfangen (nur neue Würfe werden geladen). */
  listenRolls(g) {
    const key = g ? `${g.round}` : null;
    if (this.rollKey === key) return;
    for (const u of this.rollUnsubs || []) u();
    this.rollUnsubs = [];
    this.rollKey = key;
    if (!g) return;
    for (const pid of g.order || []) {
      this.rollUnsubs.push(fb.onChildAdded(this.ref(`game/rolls/${pid}`), (s) => {
        this.emit('roll', pid, Number(s.key), s.val());
      }));
    }
  }

  /** Tischtennis, Tennis und Volleyball: Schläge und Punkte (zusätzlich zur Direktverbindung zuverlässig über Firebase) */
  listenEvents(g) {
    const key = ['pingpong', 'tennis', 'volleyball'].includes(g?.game) ? `${g.round}` : null;
    if (this.evKey === key) return;
    this.evUnsub?.();
    this.evUnsub = null;
    this.evKey = key;
    if (!key) return;
    this.evUnsub = fb.onChildAdded(this.ref('game/ev'), (s) => this.emit('ppev', s.val(), 'fb'));
  }

  ppEvent(ev) {
    if (this.closed) return;
    this.mesh.broadcast({ ppEv: ev }, this.screenIds);
    // JSON-Runde entfernt undefined/NaN, die Firebase sonst mit einer Ausnahme ablehnt
    let data;
    try { data = JSON.parse(JSON.stringify({ ...ev, sid: this.sid })); } catch { return; }
    try { fb.set(this.ref(`game/ev/${ev.n}`), data).catch((e) => console.warn('ev', e)); } catch (e) { console.warn('ev', e); }
  }

  // ---------- eigene Spieler ----------

  setLocalPlayers(list) {
    this.localPlayers = list;
    this.pushPlayers();
  }

  pushPlayers() {
    if (this.closed) return;
    const obj = {};
    for (const p of this.localPlayers) {
      obj[p.id] = { name: p.name.slice(0, 20), phone: !!p.phone, connected: !!p.connected, order: p.order || 0, me: !!p.me, ball: p.ball || 'classic', hand: p.hand === 'L' ? 'L' : 'R' };
      if (p.me && typeof p.rating === 'number') obj[p.id].rating = p.rating;
    }
    fb.set(this.ref(`screens/${this.sid}/players`), obj).catch((e) => console.warn('players', e));
  }

  /** Alle Spieler aller Bildschirme in stabiler Reihenfolge (Beitrittszeit des Bildschirms). */
  allPlayers() {
    const list = [];
    const screens = Object.entries(this.screens).sort((a, b) => (a[1].joined || 0) - (b[1].joined || 0) || a[0].localeCompare(b[0]));
    for (const [sid, s] of screens) {
      const ps = Object.entries(s.players || {}).sort((a, b) => (a[1].order || 0) - (b[1].order || 0));
      for (const [id, p] of ps) list.push({ pid: `${sid}~${id}`, localId: id, sid, ...p, screenName: s.name });
    }
    return list;
  }

  // ---------- Gastgeber ----------

  /** Ist der Gastgeber weg, übernimmt der am längsten anwesende Bildschirm. */
  checkHost() {
    if (!this.meta || this.screens[this.meta.host]) { clearTimeout(this.hostTimer); this.hostTimer = null; return; }
    if (this.hostTimer) return;
    this.hostTimer = setTimeout(() => {
      this.hostTimer = null;
      if (!this.meta || this.screens[this.meta.host]) return;
      const next = Object.entries(this.screens).sort((a, b) => (a[1].joined || 0) - (b[1].joined || 0))[0]?.[0];
      if (next === this.sid) fb.update(this.ref('meta'), { host: this.sid }).catch((e) => console.warn('host', e));
    }, 4000);
  }

  /** Gastgeber: Spieler von Bildschirmen, die das laufende Spiel verlassen haben, überspringen. */
  checkGone() {
    if (!this.isHost || !this.game || this.meta?.status !== 'playing') return;
    clearTimeout(this.goneTimer);
    this.goneTimer = setTimeout(() => {
      if (!this.isHost || !this.game) return;
      const upd = {};
      for (const pid of this.game.order || []) {
        const sid = this.game.players?.[pid]?.sid;
        if (sid && !this.screens[sid]) upd[pid] = true;
      }
      if (Object.keys(upd).length) fb.update(this.ref('game/gone'), upd).catch(() => {});
    }, 6000);
  }

  updatePublic() {
    if (!this.isHost || !this.meta || this.closed) return;
    const pubRef = fb.ref(db, `publicLobbies/${this.code}`);
    if (this.meta.visibility !== 'public') { fb.remove(pubRef).catch(() => {}); return; }
    const count = this.allPlayers().length;
    const hostName = this.screens[this.sid]?.name || '';
    const entry = { name: this.meta.name, host: hostName, count, max: this.meta.max, game: this.meta.game, status: this.meta.status, frames: this.meta.frames, ranked: !!this.meta.ranked };
    if (this.meta.points) entry.points = this.meta.points;
    const key = JSON.stringify(entry);
    if (key === this.pubKey && Date.now() - this.pubAt < 10 * 60 * 1000) return;
    this.pubKey = key;
    this.pubAt = Date.now();
    fb.onDisconnect(pubRef).remove().catch(() => {});
    fb.set(pubRef, { ...entry, updated: fb.serverTimestamp() }).catch((e) => console.warn('public', e));
  }

  updateMeta(part) {
    if (!this.isHost) return Promise.resolve();
    return fb.update(this.ref('meta'), part);
  }

  /** Name, Bild und Level dieses Bildschirms aktualisieren (nach Profiländerung) */
  refreshScreen() {
    if (this.closed || !this.screens[this.sid]) return;
    const u = userData() || {};
    fb.update(this.ref(`screens/${this.sid}`), {
      name: String(u.name || 'Bildschirm').slice(0, 40), photo: u.usePhoto ? u.photo : null, level: u.level || 1, google: !u.guest,
    }).catch(() => {});
  }

  kick(sid) {
    if (!this.isHost || sid === this.sid) return;
    fb.remove(this.ref(`screens/${sid}`)).catch(() => {});
  }

  async startGame(colors) {
    if (!this.isHost) return;
    const all = this.allPlayers();
    if (!all.length) return;
    const players = {};
    all.forEach((p, i) => {
      players[p.pid] = { sid: p.sid, name: p.name, color: colors[i % colors.length], phone: !!p.phone, me: !!p.me, ball: p.ball || 'classic', hand: p.hand === 'L' ? 'L' : 'R' };
      if (typeof p.rating === 'number') players[p.pid].rating = p.rating;
    });
    const round = (this.game?.round || 0) + 1;
    await fb.set(this.ref('game'), {
      info: { round, game: this.meta.game || 'bowling', points: this.meta.points || 11, frames: this.meta.frames, order: all.map((p) => p.pid), players, startedAt: fb.serverTimestamp() },
    });
    await fb.update(this.ref('meta'), { status: 'playing' });
  }

  async finishGame() {
    if (this.isHost && this.meta?.status === 'playing') await fb.update(this.ref('meta'), { status: 'over' });
  }

  async backToLobby() {
    if (!this.isHost) return;
    await fb.update(this.ref('meta'), { status: 'open' });
    await fb.remove(this.ref('game'));
  }

  /** Ergebnis eines eigenen Wurfs eintragen (k = umgeworfene Pins, snap = Endlage der Pins). */
  roll(pid, i, k, snap, gutter) {
    return fb.set(this.ref(`game/rolls/${pid}/${i}`), { k, s: snap, g: !!gutter }).catch((e) => console.warn('roll', e));
  }

  // ---------- Live-Bild ----------

  /** An alle anderen Bildschirme: direkt, und wer nicht direkt erreichbar ist, über Firebase. */
  publish(msg, { important = false } = {}) {
    if (this.closed) return;
    const missed = this.mesh.broadcast(msg, this.screenIds);
    if (!missed.length) return;
    this.pendingRelay = msg;
    const now = performance.now();
    const due = important ? 0 : Math.max(0, RELAY_MS - (now - this.lastRelay));
    if (this.relayTimer && !important) return;
    clearTimeout(this.relayTimer);
    this.relayTimer = setTimeout(() => {
      this.relayTimer = null;
      this.lastRelay = performance.now();
      this.relaySeq = (this.relaySeq || 0) + 1;
      fb.set(this.ref(`stream/${this.sid}`), { seq: this.relaySeq, d: this.pendingRelay }).catch(() => {});
    }, due);
  }

  connectionOf(sid) {
    return sid === this.sid ? 'self' : this.mesh?.status(sid) || 'none';
  }

  // ---------- Verlassen ----------

  end(reason) {
    if (this.closed) return;
    this.cleanup();
    this.emit('closed', reason);
  }

  cleanup() {
    this.closed = true;
    for (const u of this.unsubs) u();
    for (const u of this.rollUnsubs || []) u();
    this.evUnsub?.();
    clearTimeout(this.relayTimer);
    clearTimeout(this.hostTimer);
    clearTimeout(this.goneTimer);
    this.mesh?.close();
  }

  async leave() {
    const wasHost = this.isHost;
    const alone = this.screenIds.filter((s) => s !== this.sid).length === 0;
    this.cleanup();
    try {
      if (wasHost) await fb.remove(fb.ref(db, `publicLobbies/${this.code}`));
      await fb.remove(this.ref(`stream/${this.sid}`));
      await fb.remove(this.ref(`screens/${this.sid}`));
      await fb.onDisconnect(this.ref(`screens/${this.sid}`)).cancel();
      if (alone && wasHost) { await fb.remove(this.ref('game')); await fb.remove(this.ref('meta')); }
    } catch (e) { console.warn('leave', e); }
    sessionStorage.removeItem('sb-lobby');
  }
}
