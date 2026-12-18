// Spielablauf Beachvolleyball, 2 gegen 2: Aufschlag (hochwerfen + schlagen), Annahme (Bagger), Zuspiel (Pritschen),
// Angriff (Schmetterball, Angriff oder Lob), Block und Abwehr. Rally-Punkt-Zählung: ein Satz bis 7, 15 oder 21,
// mit 2 Punkten Vorsprung. Wer den Punkt macht, hat den Aufschlag; im Team schlagen beide abwechselnd auf.
//
// Jeder Spieler hat einen Computer-Partner. Die Figuren laufen von selbst zum Ball; der Spieler entscheidet,
// wann er den Ball spielt (Timing) und beim Angriff, wie fest (fest = Schmetterball, leicht = Lob).
// Wie beim Beachvolleyball üblich: Wer annimmt, greift auch an; der Partner spielt zu. Der Partner blockt,
// der Spieler wehrt hinten ab.
import { C, HL, HW, STEP, makeBall, step, predict, posAt, apexOf, timeToHeight, solveTime, solveApex, solveOver, sideOfZ, zSign, inCourt, outBy } from './sim.js';
import { VolleyScene } from './scene.js';

export const WIN = { perfect: 0.08, good: 0.16, ok: 0.26, max: 0.36 };
const DIG_WIN = { perfect: 0.1, good: 0.2, ok: 0.32, max: 0.45 }; // Abwehr harter Bälle: etwas großzügiger
const SERVE_WIN = { perfect: 0.07, good: 0.14, ok: 0.23, max: 0.32 };
export const CPU_LEVELS = {
  easy: { name: 'Leicht', recv: 0.56, dig: 0.3, digQ: 0.5, set: 0.7, smash: 0.25, err: 0.16, aim: 0.12, stuff: 0.03, touchB: 0.1, serve: [0.3, 0.55], serveErr: 0.16, sd: 0.2, react: 0.32 },
  mid: { name: 'Mittel', recv: 0.74, dig: 0.52, digQ: 0.62, set: 0.84, smash: 0.56, err: 0.09, aim: 0.4, stuff: 0.09, touchB: 0.15, serve: [0.45, 0.8], serveErr: 0.09, sd: 0.15, react: 0.26 },
  hard: { name: 'Schwer', recv: 0.85, dig: 0.7, digQ: 0.72, set: 0.92, smash: 0.82, err: 0.055, aim: 0.75, stuff: 0.14, touchB: 0.18, serve: [0.6, 0.95], serveErr: 0.065, sd: 0.1, react: 0.2 },
};
// Der Partner des Spielers: spielt gute Zuspiele, damit der Spieler schmettern kann
const PARTNER = { name: 'Partner', recv: 0.8, dig: 0.6, digQ: 0.68, set: 0.93, smash: 0.62, err: 0.075, aim: 0.55, stuff: 0.09, touchB: 0.16, serve: [0.4, 0.7], serveErr: 0.07, sd: 0.12, react: 0.24 };
const MATES = ['Kai', 'Mia', 'Ben', 'Ida', 'Leo', 'Zoe', 'Tim', 'Ava', 'Jan', 'Ela'];
const CPU_NAMES = ['Rio', 'Sam'];
const RIVALS = ['#ff9f1c', '#2ec4b6', '#8338ec', '#3a86ff', '#ef476f', '#06d6a0'];

// Spieltempo: Ein Ballwechsel startet langsamer und wird mit jedem Seitenwechsel des Balls schneller
export const SPEED = { start: 0.74, step: 0.04, max: 1 };
const speedFor = (n) => Math.min(SPEED.max, SPEED.start + n * SPEED.step);
const SLOWMO = 0.3;      // Zeitlupe bei Schmetterball-Chance
const SLOWMO_SPAN = 0.4; // s Spielzeit vor und nach dem idealen Treffmoment
const RUN = 6.2;         // m/s im Sand (Spielzeit)
const DIVE = 1.3;        // Hechtbagger: so viel weiter reicht die Abwehr
const HGT = { recv: 0.78, dig: 0.68, set: 1.62, bump: 0.92, attack: 2.45 };
const POS = { recvZ: 5.6, defZ: 5.7, netZ: 0.55, setZ: 1.5, attackZ: 0.8, approachZ: 3.4, serveZ: HL + 1.0, coverZ: 3.0 };
const TYPE = { pass: 'Annahme', dig: 'Abwehr', set: 'Zuspiel', bump: 'Bagger-Zuspiel', smash: 'Schmetterball', attack: 'Angriff', shot: 'Lob', free: 'Freeball', shank: 'Verschlagen', mishit: 'Verschlagen', serve: 'Aufschlag', block: 'Block' };
const ANIM = { serve: 'serve', pass: 'bagger', dig: 'bagger', bump: 'bagger', set: 'set', smash: 'spike', attack: 'spike', mishit: 'spike', shot: 'shot', free: 'shot' };

const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const round2 = (v) => Math.round(v * 100) / 100;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function gauss() { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
function hashStr(s) { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
function rgb(c) { const n = parseInt(String(c).replace('#', '').slice(0, 6), 16) || 0; return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
/** Trikotfarbe für das CPU-Team: möglichst weit weg von der Farbe des Spielers */
function rivalColor(c) {
  const a = rgb(c);
  let best = RIVALS[0], bd = -1;
  for (const r of RIVALS) { const b = rgb(r); const d = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); if (d > bd) { bd = d; best = r; } }
  return best;
}

export class VolleyGame {
  /** hud: { root, scoreboard, turn, hint, big, info } */
  constructor({ container, hud, sound, onState, onBuzz }) {
    this.kind = 'volleyball';
    this.hud = hud;
    this.sound = sound;
    this.onState = onState;
    this.onBuzz = onBuzz;
    this.view = new VolleyScene(container);
    this.ball = makeBall();
    this.players = []; // ein Eintrag pro Team: der Spieler (oder das CPU-Team)
    this.ath = {};     // die vier Figuren: A0, A1, B0, B1 (Platz 0 = Spieler, Platz 1 = Partner/Blocker)
    this.phase = 'idle';
    this.time = 0;
    this.acc = 0;
    this.speed = 1;
    this.slow = 1;
    this.active = true;
    this.lastText = '';
    this.plan = null;
    this.flight = null;
    this.rally = null;
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  // Für die gemeinsame Steuerung in app.js (Bowling-Begriffe): hier gibt es keinen „Spieler am Zug“
  get cur() { return null; }
  get isRemote() { return false; }
  get rate() { return this.speed * this.slow; }

  setActive(on) {
    this.active = on;
    this.view.setActive(on);
  }

  /**
   * players: [{ id, name, color, guest?, hand: 'R'|'L', local? }] – die ersten zwei bilden je ein Team (mit Computer-Partner);
   * mit einem Spieler gegen ein CPU-Team. opts: { cpu: 'easy'|'mid'|'hard', points: 7|15|21, net }
   */
  start(list, opts = {}) {
    clearTimeout(this.nextTimer);
    const lvl = CPU_LEVELS[opts.cpu] ? opts.cpu : 'mid';
    this.cpu = CPU_LEVELS[lvl];
    this.target = [7, 15, 21].includes(Number(opts.points)) ? Number(opts.points) : 15;
    this.net = opts.net || null; // online: { send(ev) }
    this.evN = 0;
    this.evBuf = new Map();
    this.owd = 0.05;
    const ps = list.slice(0, 2).map((p) => ({ id: p.id, name: p.name, color: p.color, guest: !!p.guest, hand: p.hand === 'L' ? 'L' : 'R', cpu: false, local: p.local !== false }));
    if (ps.length === 1) ps.push({ id: 'cpu', name: `CPU (${this.cpu.name})`, color: rivalColor(ps[0].color), guest: false, hand: 'R', cpu: true, local: true });
    ps.forEach((p, i) => Object.assign(p, { side: i === 0 ? 'A' : 'B', total: 0, won: 0, gone: false }));
    this.players = ps;
    this.ath = {};
    for (const p of ps) {
      const s = zSign(p.side);
      for (const slot of [0, 1]) {
        const human = !p.cpu && slot === 0;
        const key = p.side + slot;
        this.ath[key] = {
          key, side: p.side, slot, team: p, human, ctrl: p.local, cpuCtl: !human,
          skill: human ? null : p.cpu ? this.cpu : PARTNER,
          name: human ? p.name : p.cpu ? CPU_NAMES[slot] : MATES[hashStr(p.id) % MATES.length],
          hand: human ? p.hand : p.cpu && slot === 1 ? 'L' : 'R',
          zone: (slot === 0 ? 1 : -1) * s, // Annahme-Zone (Weltrichtung x): Platz 0 rechts, Platz 1 links
          x: (slot === 0 ? 1 : -1) * s * 2, z: s * POS.recvZ,
          aces: 0, kills: 0, digs: 0, blocks: 0, smashes: 0, touches: 0,
        };
      }
    }
    this.server = 'A0';
    this.nextSrv = { A: 1, B: 0 };
    this.view.setPlayers(Object.values(this.ath).map((a) => ({ key: a.key, side: a.side, slot: a.slot, color: a.team.color, name: a.name, hand: a.hand, human: a.human, look: a.human ? a.team.name : `${a.name}-${a.team.id}` })));
    // Ich-Perspektive des eigenen Spielers; spielen zwei an diesem Bildschirm, Fernsehkamera
    const mine = Object.values(this.ath).filter((a) => a.human && a.ctrl);
    this.view.setView(mine.length === 1 ? 'single' : 'duo', mine.length === 1 ? mine[0].key : 'A0');
    this.hud.root.classList.remove('hidden');
    this.hud.root.classList.add('pp', 'vb');
    this.hud.info.classList.add('hidden');
    this.ranking = null;
    this.beginServe();
  }

  stop() {
    clearTimeout(this.nextTimer);
    this.phase = 'idle';
    this.plan = null;
    this.cpuAct = null;
    this.toss = null;
    this.flight = null;
    this.hud.root.classList.remove('pp', 'vb');
    this.slow = 1;
    document.body.classList.remove('pp-slowmo');
  }

  updatePlayer(id, data) {
    const p = this.players.find((q) => q.id === id);
    if (!p) return;
    p.name = data.name ?? p.name;
    const me = this.ath[p.side + '0'];
    if (me?.human) me.name = p.name;
    this.renderScore();
  }

  bySide(side) { return this.players.find((p) => p.side === side); }
  other(side) { return side === 'A' ? 'B' : 'A'; }
  team(side) { return [this.ath[side + '0'], this.ath[side + '1']]; }
  mate(a) { return this.ath[a.side + (1 - a.slot)]; }
  /** Der Blocker eines Teams ist immer der Partner (Platz 1); der Spieler selbst wehrt hinten ab. */
  blockerOf(side) { return this.ath[side + '1']; }
  /** Für die gemeinsame Wisch-Steuerung in app.js: Richtung spielt beim Volleyball keine Rolle */
  fhSign() { return 1; }

  // ---------- Ablauf ----------

  beginServe() {
    this.phase = 'serve';
    this.speed = SPEED.start;
    this.plan = null;
    this.cpuAct = null;
    this.flight = null;
    this.rally = null;
    this.lastTouch = null;
    this.toss = null;
    const srv = this.ath[this.server];
    const s = zSign(srv.side);
    this.place(srv.key, srv.zone * 1.7, s * POS.serveZ);
    const mate = this.mate(srv);
    this.place(mate.key, mate.zone * 1.4, s * 2.4);
    for (const a of this.team(this.other(srv.side))) this.place(a.key, a.zone * 2.0, -s * POS.recvZ);
    this.serveSince = this.time;
    this.cpuServeAt = srv.cpuCtl && srv.ctrl ? this.time + rand(1.4, 2.1) : null;
    this.sound?.volley?.('whistle', 0.5);
    this.renderScore();
    this.renderTurn();
    this.showHint();
    if (srv.human && srv.ctrl) this.onBuzz?.(srv.team.id, 'turn');
    this.emit();
  }

  place(key, x, z) {
    const a = this.ath[key];
    a.x = x; a.z = z;
    this.view.place(key, x, z);
  }

  moveTo(key, x, z) {
    const a = this.ath[key];
    const s = zSign(a.side);
    const cx = clamp(x, -C.sandX + 0.5, C.sandX - 0.5);
    const cz = clamp(z * s, 0.35, C.sandZ - 0.5) * s; // nie auf die andere Netzseite
    a.x = cx; a.z = cz;
    this.view.moveTo(key, cx, cz);
  }

  showHint(text) {
    const srv = this.ath[this.server];
    let t = text;
    if (t === undefined) {
      const humans = this.players.filter((p) => !p.cpu);
      if ((this.phase === 'serve' || this.phase === 'toss') && srv?.human && !srv.ctrl) t = `${srv.name} schlägt am anderen Bildschirm auf.`;
      else if (this.phase === 'serve' && srv?.human) {
        t = srv.team.guest
          ? `${srv.name}: Wischen (oder Taste ${this.keyHint(srv.team)}) wirft den Ball hoch. Nochmal, wenn er oben ist: Aufschlag!`
          : `${srv.name}: Handy schwingen = Ball hochwerfen. Nochmal schwingen, wenn er oben ist = Aufschlag!`;
      } else if (this.phase === 'serve') {
        t = humans.some((p) => p.guest)
          ? 'Wischen oder Taste, wenn der Ball bei dir ist. Beim Angriff schnell wischen = Schmetterball, langsam = Lob. Tasten: ' + humans.filter((p) => p.guest).map((p) => `${p.name} ${this.keyHint(p)}`).join(' · ')
          : 'Schwingen, wenn der Ball bei dir ist: Annahme, Zuspiel oder Angriff. Beim Angriff fest = Schmetterball, leicht = Lob.';
      } else t = '';
    }
    this.hud.hint.textContent = t;
    this.hud.hint.classList.toggle('hidden', !t);
  }

  keyHint(p) {
    const idx = this.players.filter((q) => q.guest).indexOf(p);
    return idx === 0 ? 'F (D = Lob)' : 'J (K = Lob)';
  }

  emit() { this.onState?.(); }

  /** Bewegung eines Spielers. data: { stroke, power: 0..1, lat: Sekunden Verzögerung (Handy) } */
  stroke(pid, data) {
    const team = this.players.find((p) => p.id === pid);
    if (!team || team.cpu || !team.local) return null;
    const me = this.ath[team.side + '0'];
    const power = clamp(Number(data.power) || 0, 0, 1);
    const lat = clamp(Number(data.lat) || 0, 0, 0.2);
    if (this.phase === 'serve' && this.server === me.key) {
      if (this.time - this.serveSince < 0.5) return { kind: 'wait' };
      this.startToss(me);
      return { kind: 'toss' };
    }
    if (this.phase === 'toss' && this.server === me.key && this.toss) {
      const dt = this.time - lat - this.toss.ideal;
      if (dt < -SERVE_WIN.max) return { kind: 'early', serve: true };
      return { kind: 'serve', ...this.serveHit(me, power, dt) };
    }
    const pl = this.plan;
    const mine = this.phase === 'rally' && pl && !pl.done && pl.reach && pl.ath === me.key;
    if (!mine) { this.view.act(me.key, 'swing', power); return { kind: 'idle' }; }
    const win = pl.kind === 'dig' ? DIG_WIN : WIN;
    const dt = this.time - lat * this.rate - pl.t;
    if (dt < -win.max) { this.view.act(me.key, 'swing', power); return { kind: 'early' }; }
    if (dt > win.max) return { kind: 'late' };
    const adt = Math.abs(dt);
    const q = adt <= win.perfect ? 1 : adt <= win.good ? 0.8 : adt <= win.ok ? 0.55 : 0.3;
    const timing = adt <= win.perfect ? 'Perfekt' : adt <= win.good ? 'Gut' : dt < 0 ? 'Zu früh' : 'Zu spät';
    const want = pl.kind;
    const lh = this.doTouch(me, q, { power, timing });
    return { kind: 'hit', type: lh.type, timing, kmh: lh.kmh, stroke: 'fh', want };
  }

  /** Welcher Spieler ohne Handy ist gerade gefragt (für Maus/Tastatur)? */
  localTarget(n = 0) {
    const guests = this.players.filter((p) => p.guest && p.local);
    if (n > 0) return guests[n] || null;
    const srv = this.ath[this.server];
    if ((this.phase === 'serve' || this.phase === 'toss') && srv?.human && srv.team.guest && srv.team.local) return srv.team;
    const pl = this.plan;
    if (pl && !pl.done) {
      const a = this.ath[pl.ath];
      if (a?.human && a.team.guest && a.team.local) return a.team;
    }
    return guests[0] || null;
  }

  // ---------- Aufschlag ----------

  startToss(a, data) {
    const b = this.ball;
    const s = zSign(a.side);
    if (data) {
      b.p = [...data.p]; b.v = [...data.v];
    } else {
      const hp = this.view.handPos(a.key);
      b.p = [hp.x, Math.max(1.0, hp.y), hp.z];
      // hoch und etwas vor den Körper, über die Schlagschulter
      const rs = s * (a.hand === 'L' ? -1 : 1); // Weltrichtung der Schlaghand
      const tx = a.x + rs * 0.2;
      b.v = [(tx - b.p[0]) * 1.4, 4.7, -s * 0.32];
    }
    b.rest = false;
    b.landed = 0;
    // idealer Treffmoment: kurz nach dem höchsten Punkt
    const ap = apexOf(b);
    const tIdeal = timeToHeight(b, ap.y - 0.12) ?? ap.t + 0.15;
    this.toss = { key: a.key, t0: this.time, ideal: this.time + tIdeal, apex: ap.y };
    if (a.cpuCtl) {
      this.toss.cpuAt = this.toss.ideal + clamp(gauss() * 0.05, -0.15, 0.15);
      this.toss.cpuPower = rand(a.skill.serve[0], a.skill.serve[1]);
    }
    this.phase = 'toss';
    this.speed = 1;
    this.cpuServeAt = null;
    this.view.toss(a.key);
    this.sound?.volley?.('toss');
    if (!data) this.send({ k: 'toss', ath: a.key, p: [...b.p], v: [...b.v] });
    this.showHint('');
    this.emit();
  }

  /** Ball nicht geschlagen: fangen und neu hochwerfen */
  catchToss(remote = false) {
    if (this.phase !== 'toss') return;
    const srv = this.ath[this.server];
    this.phase = 'serve';
    this.toss = null;
    this.serveSince = this.time;
    if (!remote) this.send({ k: 'catch' });
    if (srv.cpuCtl && srv.ctrl) this.cpuServeAt = this.time + rand(0.6, 1.0);
    else if (srv.human && srv.ctrl) this.info('Ball gefangen – nochmal hochwerfen und oben schlagen!');
    this.showHint();
    this.emit();
  }

  serveHit(a, power, dt) {
    const b = this.ball;
    const adt = Math.abs(dt);
    const q = adt <= SERVE_WIN.perfect ? 1 : adt <= SERVE_WIN.good ? 0.82 : adt <= SERVE_WIN.ok ? 0.6 : 0.35;
    const timing = adt <= SERVE_WIN.perfect ? 'Perfekt' : adt <= SERVE_WIN.good ? 'Gut' : dt < 0 ? 'Zu früh' : 'Zu spät';
    const s = zSign(a.side);
    const p0 = [...b.p];
    // Ziel: gute Aufschläge gehen tief an die Linien oder kurz hinters Netz
    const edge = q >= 0.8 ? rand(0.35, 1.0) : rand(0.9, 2.4);
    // fest geschlagen meist tief und schnell, locker auch mal kurz hinters Netz (dann langsamer, über das Netz gehoben)
    const deep = Math.random() < (power >= 0.5 ? 0.88 : 0.45);
    let tx = (Math.random() < 0.5 ? -1 : 1) * clamp(HW - edge * rand(0.6, 1.6), 0.3, HW - 0.25);
    let tz = -s * (deep ? HL - edge * 0.8 : rand(2.4, 4.2));
    const vh = 9 + power * 8.5;
    let err = 0.03 + (1 - q) * 0.42 + Math.max(0, power - 0.85) * 0.7;
    if (a.cpuCtl) err = a.skill.serveErr;
    let errKind = null;
    if (Math.random() < err) {
      const r = Math.random();
      errKind = r < 0.4 ? 'net' : r < 0.75 ? 'long' : 'wide';
      if (errKind === 'long') tz = -s * (HL + rand(0.4, 1.6));
      if (errKind === 'wide') tx = Math.sign(tx) * (HW + rand(0.35, 1.3));
    }
    const sol = errKind === 'net'
      ? solveTime(p0, [tx * 0.45 + p0[0] * 0.55, C.netH - rand(0.12, 0.5), -s * 0.08], Math.abs(p0[2]) / vh)
      : solveOver(p0, [tx, C.r, tz], Math.hypot(tx - p0[0], tz - p0[2]) / vh, 0.1 + (1 - q) * 0.35 + (power < 0.35 ? 0.35 : 0));
    const v = sol.v;
    const kmh = Math.round(Math.hypot(v[0], v[1], v[2]) * 3.6);
    const lh = { type: 'serve', timing, q, power: Math.round(power * 100), kmh };
    const shot = { side: a.side, ath: a.key, kind: 'serve', p: p0, v, lh };
    this.applyShot(shot, 0);
    this.send({ k: 'shot', ...shot });
    if (a.human && a.ctrl) {
      this.onBuzz?.(a.team.id, 'hit');
      this.info(`Aufschlag · ${timing} · ${kmh} km/h`);
    }
    return { timing, kmh };
  }

  // ---------- Ballkontakte ----------

  /** Ball spielen (Spieler oder CPU). q: Qualität 0..1 */
  doTouch(a, q, o = {}) {
    const pl = this.plan;
    pl.done = true;
    this.cpuAct = null;
    const p0 = [...this.ball.p];
    let shot;
    if (pl.kind === 'recv' || pl.kind === 'dig') shot = this.passShot(a, p0, q, pl.kind);
    else if (pl.kind === 'set') shot = this.setShot(a, p0, q);
    else shot = this.attackShot(a, p0, q, o.power);
    shot.lh.timing = o.timing || null;
    this.applyShot(shot, 0);
    this.send({ k: 'shot', ...shot });
    if (a.human && a.ctrl) {
      const lh = shot.lh;
      this.onBuzz?.(a.team.id, lh.type === 'smash' ? 'strike' : 'hit');
      this.info(`${TYPE[lh.type] || ''} · ${o.timing || ''}${pl.kind === 'attack' && lh.kmh ? ` · ${lh.kmh} km/h` : ''}`);
    }
    return shot.lh;
  }

  /** Annahme oder Abwehr (Bagger): zum Zuspieler ans Netz */
  passShot(a, p0, q, kind) {
    const s = zSign(a.side);
    if (kind === 'dig' && this.lastTouch?.type === 'smash') q *= 0.88;
    let type = kind === 'dig' ? 'dig' : 'pass';
    let tx = clamp(p0[0] * 0.35, -2, 2), tz = s * POS.setZ;
    let H = (kind === 'dig' ? 3.6 : 4.2) + rand(-0.2, 0.4);
    const off = (1 - q) * (kind === 'dig' ? 3.2 : 2.8) * rand(0.5, 1.1) + rand(0, 0.2);
    const ang = rand(0, Math.PI * 2);
    tx += Math.cos(ang) * off;
    tz += Math.sin(ang) * off * 0.8;
    tz = s * clamp(tz * s, 0.6, HL + 1.5);
    let target = [tx, HGT.set, tz];
    if (q <= 0.3 && Math.random() < 0.55) {
      // verschlagen: der Ball springt vom Unterarm ins Aus
      type = 'shank';
      target = [(Math.sign(p0[0]) || (Math.random() < 0.5 ? -1 : 1)) * rand(HW + 1, HW + 4.5), C.r, s * rand(1.5, HL + 2.5)];
      H = rand(2.2, 4.8);
    }
    const sol = solveApex(p0, target, H);
    return { side: a.side, ath: a.key, kind, p: p0, v: sol.v, lh: { type, q: round2(q), kmh: 0 } };
  }

  /** Zuspiel (Pritschen, bei tiefen Bällen Bagger) zum Angreifer vors Netz */
  setShot(a, p0, q) {
    const s = zSign(a.side);
    const atk = this.ath[this.rally.first] && this.rally.first !== a.key ? this.ath[this.rally.first] : this.mate(a);
    const bump = p0[1] < 1.25;
    if (bump) q *= 0.88;
    let type = bump ? 'bump' : 'set';
    let ax = clamp(a.x + Math.sign(atk.x - a.x || atk.zone) * 1.4, -3.2, 3.2);
    let az = s * POS.attackZ;
    let H = 3.75 + rand(-0.1, 0.25);
    const off = (1 - q) * 2.2 * rand(0.5, 1.1);
    ax += rand(-1, 1) * off * 0.7;
    az += s * off * rand(0.3, 1.0); // schlechtes Zuspiel: zu weit weg vom Netz
    H -= (1 - q) * rand(0, 0.9);
    let target = [clamp(ax, -HW - 1, HW + 1), HGT.attack, az];
    if (q <= 0.3 && Math.random() < 0.45) {
      type = 'shank';
      target = [rand(-HW - 3, HW + 3), C.r, s * rand(0.8, HL + 2)];
      H = rand(2.4, 4.4);
    }
    const sol = solveApex(p0, target, H);
    return { side: a.side, ath: a.key, kind: 'set', p: p0, v: sol.v, lh: { type, q: round2(q), kmh: 0 } };
  }

  /** Angriff: Schmetterball, Angriff (platziert), Lob über den Block oder Freeball */
  attackShot(a, p0, q, power) {
    const opp = this.other(a.side);
    const so = zSign(opp);
    const setQ = this.plan.setQ ?? 0.7;
    const high = !this.plan.low && p0[1] >= 1.6; // im Sprung über dem Netz (etwas zu spät ist noch hoch genug)
    let type;
    if (a.cpuCtl) {
      const sk = a.skill;
      const r = Math.random();
      if (!high || setQ < 0.35) type = r < 0.5 ? 'shot' : 'free';
      else if (setQ >= 0.55 && r < sk.smash) type = 'smash';
      else type = Math.random() < 0.72 ? 'attack' : 'shot';
      q = clamp((0.72 + gauss() * sk.sd * 0.6) * (0.7 + setQ * 0.3), 0.35, 1);
    } else {
      const pw = power ?? 0.6;
      if (q <= 0.3) type = 'mishit';
      else if (pw < 0.33 || !high) type = 'shot';
      else if (pw >= 0.5 && this.plan.ring) type = 'smash';
      else type = 'attack';
    }
    const aim = a.cpuCtl ? a.skill.aim : q >= 1 ? 0.85 : q >= 0.8 ? 0.65 : 0.35;
    const t = type === 'mishit' ? [rand(-HW - 2, HW + 2), C.r, so * rand(1, HL + 2.5)] : this.aimAt(opp, type, aim);
    // Fehler: ins Netz, zu lang oder seitlich ins Aus
    let err = { smash: 0.05 + (1 - q) * 0.32, attack: 0.03 + (1 - q) * 0.22, shot: 0.03 + (1 - q) * 0.18, free: 0.02, mishit: 0.35 }[type];
    if (type === 'smash' && (power ?? 0) > 0.92) err += 0.05;
    if (a.cpuCtl) err = a.skill.err * (type === 'smash' ? 1.25 : type === 'shot' || type === 'free' ? 0.5 : 1);
    if (setQ < 0.5) err *= 1.5;
    let errKind = null;
    if (Math.random() < err) {
      const r = Math.random();
      errKind = type === 'shot' || type === 'free' ? (r < 0.6 ? 'long' : 'wide') : r < 0.38 ? 'net' : r < 0.72 ? 'long' : 'wide';
      if (errKind === 'long') t[2] = so * (HL + rand(0.3, 1.6));
      if (errKind === 'wide') t[0] = (Math.sign(t[0]) || 1) * (HW + rand(0.3, 1.4));
    }
    const d = Math.hypot(t[0] - p0[0], t[2] - p0[2]);
    let sol;
    if (errKind === 'net') sol = solveTime(p0, [t[0] * 0.3 + p0[0] * 0.7, C.netH - rand(0.15, 0.6), so * 0.06], Math.abs(p0[2]) / rand(9, 14));
    else if (type === 'smash') sol = solveOver(p0, t, d / (a.cpuCtl ? rand(14, 17.5) : 13.5 + (power ?? 0.7) * 4.5), 0.06);
    else if (type === 'attack') sol = solveOver(p0, t, d / rand(9.5, 12), 0.15);
    else if (type === 'shot') sol = solveApex(p0, t, Math.max(p0[1] + 0.6, rand(3.3, 3.9)));
    else sol = solveApex(p0, t, rand(3.6, 4.6));
    const v = sol.v;
    const kmh = Math.round(Math.hypot(v[0], v[1], v[2]) * 3.6);
    // Block: der Partner des anderen Teams steht am Netz und springt mit
    let blk = null;
    const blocker = this.blockerOf(opp);
    if ((type === 'smash' || type === 'attack') && !errKind && blocker && Math.abs(blocker.z) < 1.4 && Math.abs(blocker.x - p0[0]) < 1.6) {
      const bs = blocker.skill || PARTNER;
      const pStuff = bs.stuff * (type === 'smash' ? 1.35 - q * 0.65 : 0.75) * (setQ < 0.6 ? 1.6 : 1);
      const pTouch = bs.touchB * (type === 'smash' ? 1 : 1.2);
      const r = Math.random();
      const res = r < pStuff ? 'stuff' : r < pStuff + pTouch ? 'touch' : null;
      if (res) blk = this.blockFlight(res, p0, v, a.side, blocker.key);
    }
    return { side: a.side, ath: a.key, kind: 'attack', p: p0, v, lh: { type, q: round2(q), power: Math.round((power ?? 0.7) * 100), kmh }, blk };
  }

  /** Wohin greift man an? Möglichst weit weg vom Abwehrspieler und nicht in den Block. aim: wie gut das gelingt */
  aimAt(side, type, aim) {
    const s = zSign(side);
    const blk = this.blockerOf(side), def = this.mate(blk);
    const xs = [-3.3, -2.2, -1.1, 0, 1.1, 2.2, 3.3];
    const zs = type === 'shot' ? [1.8, 2.4, 6.6, 7.3] : type === 'smash' ? [3.2, 4.4, 5.6, 6.8] : type === 'free' ? [4, 5.5, 7] : [3.6, 5, 6.4, 7.4];
    const cands = [];
    for (const x of xs) {
      for (const z of zs) {
        let score = Math.hypot(x - def.x, z * s - def.z);
        if (type === 'shot') score += Math.hypot(x - blk.x, z * s - blk.z) * 0.6;
        else if (Math.abs(x - blk.x) < 0.9 && Math.abs(blk.z) < 1.5 && z < 4.5) score -= 2; // Blockschatten
        cands.push({ x, z: z * s, score });
      }
    }
    cands.sort((u, v) => v.score - u.score);
    const pick = Math.random() < aim ? cands[Math.floor(Math.random() * 3)] : cands[Math.floor(Math.random() * cands.length)];
    return [clamp(pick.x + rand(-0.35, 0.35), -HW + 0.2, HW - 0.2), C.r, pick.z + rand(-0.3, 0.3) * s];
  }

  /** Abprall am Block: 'stuff' = zurück auf die Seite des Angreifers, 'touch' = abgefälscht, hoch auf die eigene Seite */
  blockFlight(res, p0, v, attSide, key) {
    const sa = zSign(attSide);
    const zb = res === 'stuff' ? sa * 0.08 : -sa * 0.14;
    const t = (zb - p0[2]) / v[2];
    if (!(t > 0)) return null;
    const p = posAt({ p: p0, v }, t);
    if (p[1] < C.netH - 0.05 || p[1] > C.netH + 0.55) return null; // über die Hände hinweg oder darunter durch
    const nv = res === 'stuff'
      ? [v[0] * 0.25 + rand(-1, 1), -rand(1.5, 3.2), -v[2] * rand(0.25, 0.4)]
      : [v[0] * 0.3 + rand(-1.2, 1.2), rand(3.0, 4.6), v[2] * rand(0.1, 0.2)];
    return { res, at: t, p: [p[0], p[1], zb], v: nv, key };
  }

  /**
   * Ballkontakt ausführen – eigener oder von einem anderen Bildschirm.
   * ff: Sekunden, um die der Ball vorgespult wird (Übertragungszeit).
   */
  applyShot(shot, ff = 0) {
    clearTimeout(this.nextTimer);
    const a = this.ath[shot.ath];
    if (!a) return;
    const b = this.ball;
    b.p = [...shot.p];
    b.v = [...shot.v];
    b.rest = false;
    b.landed = 0;
    const lh = shot.lh || {};
    if (shot.kind === 'serve' || !this.rally) {
      this.rally = { touchSide: a.side, touches: 0, first: null, crossings: 0, serve: true, lastAth: a.key, lastType: 'serve', next: this.other(a.side), setQ: 0.7, stuffed: false, hits: 1 };
    } else {
      const r = this.rally;
      if (r.touchSide !== a.side) { r.touchSide = a.side; r.touches = 0; r.first = a.key; }
      r.touches++;
      r.serve = false;
      r.lastAth = a.key;
      r.lastType = lh.type;
      r.hits++;
      r.netFault = false;
      r.outside = false;
      if (shot.kind === 'set') r.setQ = lh.q ?? 0.7;
      if (lh.type === 'dig') a.digs++;
      if (lh.type === 'smash') a.smashes++;
      a.touches++;
    }
    this.lastTouch = { ...lh, side: a.side, ath: a.key, kind: shot.kind };
    if (this.plan) this.plan.done = true;
    this.plan = null;
    this.cpuAct = null;
    this.toss = null;
    this.cpuServeAt = null;
    this.phase = 'rally';
    this.flight = { t0: this.time, blk: shot.blk || null, blkDone: false };
    const anim = shot.kind === 'set' && lh.type === 'shank' ? 'set' : ANIM[lh.type] || 'bagger';
    this.view.act(a.key, anim, (lh.power ?? 60) / 100);
    const snd = shot.kind === 'serve' || shot.kind === 'attack' ? 'hit' : lh.type === 'set' ? 'set' : 'bump';
    const str = lh.type === 'smash' ? 1 : lh.type === 'attack' ? 0.75 : lh.type === 'shot' || lh.type === 'free' ? 0.35 : shot.kind === 'serve' ? 0.4 + (lh.power ?? 60) / 200 : 0.55;
    this.sound?.volley?.(snd, str);
    if (lh.type === 'smash') this.showBig('SCHMETTERBALL!', 'strike', 900);
    let el = 0;
    for (; el < ff && this.phase === 'rally'; el += STEP) this.advance(el + STEP);
    this.flight.t0 = this.time - el;
    this.planNext();
    this.showHint('');
    this.renderTurn();
    this.emit();
  }

  /** Ein Zeitschritt des Balls im Flug (mit Block, sobald er das Netz erreicht) */
  advance(el) {
    const f = this.flight;
    if (f && f.blk && !f.blkDone && el >= f.blk.at) { this.applyBlock(); return; }
    const e = step(this.ball);
    if (e) this.onEvent(e);
  }

  applyBlock() {
    const f = this.flight, blk = f.blk;
    f.blkDone = true;
    if (this.phase !== 'rally') return;
    const b = this.ball;
    b.p = [...blk.p];
    b.v = [...blk.v];
    b.rest = false;
    b.landed = 0;
    const r = this.rally;
    const bl = this.ath[blk.key];
    r.touchSide = bl.side;
    r.first = bl.key;
    r.lastAth = bl.key;
    r.lastType = 'block';
    r.touches = blk.res === 'touch' ? 1 : 3;
    r.stuffed = blk.res === 'stuff';
    this.lastTouch = { type: 'block', side: bl.side, ath: bl.key, kind: 'block', res: blk.res };
    this.sound?.volley?.('block', 0.9);
    if (blk.res === 'stuff') this.showBig('BLOCK!', 'strike', 900);
    else this.info('Am Block abgefälscht!');
    this.planNext();
    this.emit();
  }

  /** Wer spielt den Ball als Nächstes, wann und wo? Läuft auf allen Bildschirmen gleich (Laufwege); ausführen darf nur der zuständige. */
  planNext() {
    this.plan = null;
    this.cpuAct = null;
    const r = this.rally, b = this.ball;
    if (!r) return;
    const pr = predict(b);
    const cur = sideOfZ(b.p[2]);
    const crossing = !!pr.cross;
    const side = crossing ? this.other(cur) : cur;
    r.next = pr.net || pr.outside ? this.other(r.touchSide) : side;
    if (pr.net || pr.outside || r.stuffed || !pr.land) { this.formation(null); return; }
    const touch = side === r.touchSide ? r.touches + 1 : 1;
    if (touch > 3) { this.formation(null); return; }
    // klar im Aus: laufen lassen
    if (crossing && outBy(pr.land.p) > 0.3) {
      this.formation(null);
      if (this.team(side).some((a) => a.human && a.ctrl)) this.info('Aus – laufen lassen!');
      return;
    }
    const inc = r.lastType;
    const kind = touch === 1 ? (r.serve || ['free', 'pass', 'set', 'bump', 'shank'].includes(inc) ? 'recv' : 'dig') : touch === 2 ? 'set' : 'attack';
    const ap = apexOf(b);
    let hc, low = false;
    if (kind === 'attack') {
      hc = Math.min(HGT.attack, ap.y - 0.03);
      if (hc < 2.1) { low = true; hc = Math.min(1.7, ap.y - 0.03); }
    } else if (kind === 'set') hc = ap.y >= 2.4 ? HGT.set : HGT.bump;
    else hc = kind === 'dig' ? HGT.dig : HGT.recv;
    let tc = timeToHeight(b, hc);
    if (tc === null) tc = ap.t;
    tc = Math.min(tc, pr.land.t - 0.02);
    const p = posAt(b, tc);
    const who = touch === 1 ? this.chooseReceiver(side, p, kind) : touch === 2 ? this.mate(this.ath[r.first] || this.ath[side + '0']) : this.ath[r.first] || this.ath[side + '0'];
    const st = this.standFor(who, p, kind);
    const react = who.cpuCtl ? who.skill.react : 0.15;
    const d = Math.hypot(st.x - who.x, st.z - who.z);
    const runR = RUN * Math.max(0, tc - react);
    const extra = kind === 'dig' ? DIVE : kind === 'recv' ? 0.6 : 0.35;
    const reach = d <= runR + extra;
    const dive = reach && d > runR + 0.3;
    if (reach) this.moveTo(who.key, st.x, st.z);
    else {
      const k = Math.min(1, (RUN * tc) / Math.max(0.01, d));
      this.moveTo(who.key, who.x + (st.x - who.x) * k, who.z + (st.z - who.z) * k);
    }
    const setQ = kind === 'attack' ? r.setQ ?? 0.7 : null;
    this.plan = { side, ath: who.key, kind, touch, t: this.time + tc, p, stand: st, reach, low, dive, setQ, done: false, ring: false };
    if (kind === 'attack' && who.human && who.ctrl && reach && !low && setQ >= 0.55) this.plan.ring = true;
    if (who.cpuCtl && who.ctrl && reach) this.planCpu();
    if (who.human && who.ctrl) this.cue();
    this.formation(this.plan);
  }

  /** Wer nimmt an? Aufschlag: der Spieler in seiner Zone; Angriff: der Abwehrspieler, kurze Bälle hinter dem Block der Blocker */
  chooseReceiver(side, p, kind) {
    const [a0, a1] = this.team(side);
    if (kind === 'dig') {
      const blk = this.blockerOf(side), def = this.mate(blk);
      const dDef = Math.hypot(p[0] - def.x, p[2] - def.z), dBlk = Math.hypot(p[0] - blk.x, p[2] - blk.z);
      return dBlk + 0.8 < dDef ? blk : def;
    }
    if (Math.abs(p[0]) > 0.6) return Math.sign(p[0]) === a0.zone ? a0 : a1;
    return Math.hypot(p[0] - a0.x, p[2] - a0.z) <= Math.hypot(p[0] - a1.x, p[2] - a1.z) ? a0 : a1;
  }

  /** Standpunkt beim Ballkontakt: Bagger vor dem Körper, Pritschen über dem Kopf, Angriff über der Schlagschulter */
  standFor(a, p, kind) {
    const s = zSign(a.side);
    const rs = s * (a.hand === 'L' ? -1 : 1);
    if (kind === 'attack') return { x: p[0] - rs * 0.22, z: p[2] + s * 0.32 };
    if (kind === 'set') return { x: p[0], z: p[2] + s * 0.18 };
    return { x: p[0], z: p[2] + s * 0.45 };
  }

  planCpu() {
    const pl = this.plan, a = this.ath[pl.ath], sk = a.skill;
    const inc = this.lastTouch?.type;
    if (pl.kind === 'dig') {
      const chance = inc === 'smash' ? sk.dig : inc === 'attack' ? Math.min(0.95, sk.dig + 0.25) : 0.97;
      if (Math.random() > (pl.dive ? chance * 0.75 : chance)) { this.cpuAct = null; return; }
    }
    const mean = pl.kind === 'set' ? sk.set : pl.kind === 'dig' ? sk.digQ : pl.kind === 'recv' ? sk.recv : 0.75;
    let q = mean + gauss() * sk.sd;
    if (pl.kind === 'recv' && inc === 'serve') q -= Math.max(0, ((this.lastTouch.kmh || 50) - 60) / 100); // harte Aufschläge sind schwerer
    this.cpuAct = { at: pl.t + clamp(gauss() * 0.03, -0.08, 0.08), q: clamp(q, 0.05, 1) };
  }

  /** Kurzer Hinweis für den Spieler, der gleich dran ist */
  cue() {
    const pl = this.plan;
    if (!pl.reach) return;
    const txt = pl.kind === 'attack'
      ? (pl.ring ? 'Schmetterball-Chance! Fest schlagen!' : pl.low ? 'Zuspiel zu tief – leicht spielen (Lob)!' : 'Angriff!')
      : pl.kind === 'set' ? 'Zuspiel – pritschen!'
      : pl.kind === 'dig' ? (this.lastTouch?.type === 'smash' ? 'Schmetterball kommt – abwehren!' : 'Abwehr!')
      : 'Annahme – baggern!';
    this.info(txt);
  }

  /** Laufwege: Angriffsaufbau beim Team am Ball, Block und Abwehr beim anderen Team */
  formation(pl) {
    const r = this.rally;
    if (!pl || !r) return;
    for (const side of ['A', 'B']) {
      const s = zSign(side);
      if (pl.side === side) {
        const who = this.ath[pl.ath], mate = this.mate(who);
        if (pl.touch === 1) this.moveTo(mate.key, clamp(pl.p[0] * 0.35, -2, 2), s * (POS.setZ + 0.25));
        else if (pl.touch === 2) { if (mate.key === r.first) this.moveTo(mate.key, clamp(mate.x, -3.2, 3.2), s * POS.approachZ); }
        else this.moveTo(mate.key, clamp(mate.x * 0.6, -2.5, 2.5), s * POS.coverZ);
      } else {
        const blk = this.blockerOf(side), def = this.mate(blk);
        if (pl.touch >= 2) {
          const ax = pl.touch === 3 ? pl.p[0] : clamp(this.ath[r.first]?.x ?? 0, -3, 3);
          this.moveTo(blk.key, clamp(ax, -3.3, 3.3), s * POS.netZ);
          this.moveTo(def.key, clamp(-ax * 0.3, -2.4, 2.4), s * POS.defZ);
        } else {
          this.moveTo(blk.key, clamp(blk.x * 0.5, -2, 2), s * 2.2);
          this.moveTo(def.key, clamp(def.x * 0.5, -2, 2), s * POS.defZ);
        }
      }
    }
  }

  onEvent(e) {
    const b = this.ball;
    if (e.type === 'land' && e.first) { this.sound?.volley?.('sand', 0.8); this.view.mark(b.p); }
    else if (e.type === 'net') { this.sound?.volley?.('net', 0.7); this.view.netHit(b.p); }
    if (this.phase !== 'rally' || !this.rally) return;
    const r = this.rally;
    if (e.type === 'net') { r.netFault = true; return; }
    if (e.type === 'outside') { r.outside = true; return; }
    if (e.type === 'over') { r.crossings++; this.speed = speedFor(r.crossings); return; }
    if (e.type === 'land' && e.first) this.landed(b.p);
  }

  /** Ball im Sand: wer bekommt den Punkt? */
  landed(P) {
    const r = this.rally;
    const X = sideOfZ(P[2]);
    if (r.serve) {
      const srvSide = r.touchSide, recv = this.other(srvSide);
      if (r.netFault) return this.point(recv, 'Netz!', 'error');
      if (r.outside) return this.point(recv, 'Aus!', 'error');
      if (X === srvSide) return this.point(recv, 'Fehler!', 'error');
      if (inCourt(P)) return this.point(srvSide, 'Ass!', 'ace', r.lastAth);
      return this.point(recv, 'Aus!', 'error');
    }
    const last = r.touchSide;
    const opp = this.other(last);
    if (r.netFault) return this.point(opp, 'Netz!', 'error');
    if (r.outside) return this.point(opp, 'Aus!', 'error');
    if (X === last) return this.point(opp, r.lastType === 'shank' ? 'Verschlagen!' : r.lastType === 'block' && !inCourt(P) ? 'Block-Aus!' : 'Ball am Boden!', 'error');
    if (!inCourt(P)) return this.point(opp, r.lastType === 'block' ? 'Block-Aus!' : 'Aus!', 'error');
    const lt = r.lastType;
    const text = lt === 'block' ? 'Block!' : lt === 'smash' ? 'Schmetterball!' : lt === 'shot' ? 'Lob!' : lt === 'attack' ? 'Angriffspunkt!' : 'Punkt!';
    const kind = lt === 'block' ? 'block' : ['smash', 'attack', 'shot', 'free', 'mishit'].includes(lt) ? 'kill' : 'point';
    return this.point(last, text, kind, r.lastAth);
  }

  // ---------- Punkte ----------

  point(side, text, kind, by = null) {
    if (!this.isAuthority()) return; // entscheidet der andere Bildschirm
    const ev = { k: 'call', what: 'point', side, text, kind, by, ...this.scoreAfter(side) };
    this.send(ev);
    this.applyCall(ev);
  }

  /** Spielstand nach einem Punkt für `side`; bei Aufschlagwechsel schlägt im Team der andere auf */
  scoreAfter(side) {
    const pts = this.players.map((p) => p.total);
    const i = this.players.findIndex((p) => p.side === side);
    pts[i]++;
    let srv = this.server;
    const nextSrv = { ...this.nextSrv };
    if (this.ath[srv].side !== side) { srv = side + nextSrv[side]; nextSrv[side] = 1 - nextSrv[side]; }
    const over = pts[i] >= this.target && pts[i] - pts[1 - i] >= 2;
    return { pts, srv, nextSrv, over };
  }

  applyCall(ev) {
    clearTimeout(this.nextTimer);
    this.phase = 'point';
    if (this.plan) this.plan.done = true;
    this.plan = null;
    this.cpuAct = null;
    this.toss = null;
    const w = this.bySide(ev.side);
    const l = this.bySide(this.other(ev.side));
    this.players.forEach((p, i) => { p.total = ev.pts[i]; p.won = p.total; });
    if (this.ath[ev.srv]) this.server = ev.srv;
    if (ev.nextSrv) this.nextSrv = { A: ev.nextSrv.A ?? 0, B: ev.nextSrv.B ?? 0 };
    const by = ev.by ? this.ath[ev.by] : null;
    if (by) {
      if (ev.kind === 'ace') by.aces++;
      else if (ev.kind === 'kill') by.kills++;
      else if (ev.kind === 'block') by.blocks++;
    }
    const strong = ev.kind === 'ace' || ev.kind === 'block' || (ev.kind === 'kill' && ev.text === 'Schmetterball!');
    const call = this.callText();
    this.lastText = `${ev.text} ${call}`;
    const big = ev.text === 'Ass!' ? 'ASS!' : ev.text === 'Block!' ? 'BLOCK!' : ev.text === 'Schmetterball!' ? 'SCHMETTERBALL!' : ev.text;
    this.showBig(big, strong ? 'strike' : ev.kind === 'error' ? 'gutter' : 'spare', 1700);
    if (strong || (this.rally?.hits ?? 0) >= 6) this.view.cheer(strong ? 'cheer' : 'clap');
    this.view.celebrate(ev.side);
    this.info(`${ev.text} Punkt für ${w.name} · ${call}`);
    this.sound?.jingle(ev.kind === 'error' ? 'turn' : strong ? 'strike' : 'spare');
    if (!w.cpu && w.local) this.onBuzz?.(w.id, 'spare');
    if (!l.cpu && l.local) this.onBuzz?.(l.id, 'gutter');
    this.renderScore();
    this.emit();
    this.nextTimer = setTimeout(() => (ev.over ? this.gameOver() : this.beginServe()), strong ? 2100 : 1800);
  }

  /** Spielstand mit Matchball-Ansage */
  callText() {
    const [a, b] = this.players;
    if (!a || !b) return '';
    const lead = a.total > b.total ? a : b.total > a.total ? b : null;
    const mp = lead && lead.total >= this.target - 1 && this.phase !== 'over';
    return `${a.total} : ${b.total}${mp ? ` · Matchball ${lead.name}` : ''}`;
  }

  gameOver() {
    this.phase = 'over';
    const r = [...this.players].sort((a, b) => (a.gone - b.gone) || b.total - a.total);
    this.ranking = r.map((p) => {
      const me = this.ath[p.side + '0'];
      return { id: p.id, name: p.name, color: p.color, total: p.total, won: p.total, aces: me.aces, kills: me.kills, digs: me.digs, blocks: this.ath[p.side + '1'].blocks, smashes: me.smashes, gone: p.gone, cpu: p.cpu };
    });
    this.showBig(`${r[0].name} gewinnt!`, 'strike', 2400);
    this.view.cheer('cheer');
    this.view.celebrate(r[0].side, true);
    this.sound?.jingle('win');
    this.showHint('');
    this.renderScore();
    this.emit();
  }

  // ---------- Online ----------

  send(ev) {
    if (!this.net) return;
    this.evN++;
    this.net.send({ ...ev, n: this.evN });
  }

  /** Ereignis von einem anderen Bildschirm (Direktverbindung oder Firebase, doppelt ankommende werden ignoriert). */
  remoteEvent(ev, via = 'mesh') {
    if (!this.net || !ev || typeof ev.n !== 'number' || this.phase === 'idle' || this.phase === 'over') return;
    if (ev.n <= this.evN) return;
    this.evBuf.set(ev.n, { ...ev, via });
    while (this.evBuf.has(this.evN + 1)) {
      const e = this.evBuf.get(this.evN + 1);
      this.evBuf.delete(this.evN + 1);
      this.evN++;
      if (e.k === 'shot') this.applyShot(e, clamp(this.owd + (e.via === 'fb' ? 0.08 : 0), 0, 0.35) * this.speed);
      else if (e.k === 'toss') { const a = this.ath[e.ath]; if (a) this.startToss(a, e); }
      else if (e.k === 'catch') this.catchToss(true);
      else if (e.k === 'call') this.applyCall(e);
    }
  }

  /** Halbe Laufzeit zum anderen Bildschirm (s), gemessen per Ping */
  setLatency(owd) { this.owd = this.owd * 0.7 + clamp(owd, 0, 0.5) * 0.3; }

  /** Über Punkte entscheidet der Bildschirm des Teams, das den Ball als Nächstes spielen müsste. */
  isAuthority() {
    if (!this.net || !this.rally) return true;
    return !!this.bySide(this.rally.next)?.local;
  }

  /** Spieler, deren Bildschirm das Spiel verlassen hat: Spiel endet, der andere gewinnt. */
  setGone(map) {
    let any = false;
    for (const p of this.players) if (map?.[p.id] && !p.gone) { p.gone = true; any = true; }
    if (!any || this.phase === 'over' || this.phase === 'idle') return;
    clearTimeout(this.nextTimer);
    this.info('Der Gegner hat das Spiel verlassen.');
    this.gameOver();
  }

  info(text) {
    this.hud.info.textContent = text;
    this.hud.info.classList.remove('hidden');
    clearTimeout(this.infoTimer);
    this.infoTimer = setTimeout(() => this.hud.info.classList.add('hidden'), 2200);
  }

  showBig(text, kind, ms = 1700) {
    const el = this.hud.big;
    el.textContent = text;
    el.className = 'big show ' + (kind || '');
    clearTimeout(this.bigTimer);
    this.bigTimer = setTimeout(() => { el.className = 'big'; }, ms);
  }

  publicState() {
    const srv = this.phase === 'idle' ? null : this.ath[this.server];
    const pl = this.plan;
    const wa = pl && !pl.done && pl.reach && this.phase === 'rally' ? this.ath[pl.ath] : null;
    return {
      kind: 'volleyball',
      phase: this.phase,
      turn: null,
      target: this.target,
      server: srv ? { id: srv.human ? srv.team.id : `${srv.key}-cpu`, name: srv.name } : null,
      serveNo: 1,
      toss: this.phase === 'toss',
      waiting: wa?.human ? wa.team.id : null,
      want: wa?.human ? pl.kind : null,
      ring: !!(wa?.human && pl.ring),
      players: this.players.map((p) => ({ id: p.id, name: p.name, color: p.color, total: p.total, pts: '', cpu: p.cpu, hand: p.hand })),
      call: this.players.length ? this.callText() : '',
      lastHit: this.lastTouch,
      lastText: this.lastText,
    };
  }

  // ---------- Anzeige ----------

  renderScore() {
    const srvSide = this.phase === 'over' ? null : this.ath[this.server]?.side;
    this.hud.scoreboard.innerHTML = `<div class="pp-board vb-board">${this.players.map((p) => `
      <div class="pp-row ${p.side === srvSide ? 'srv' : ''}"><span class="dot" style="background:${p.color}"></span>
      <span class="nm">${esc(p.name)}</span><span class="srv-ball" title="Aufschlag"></span><b>${p.total}</b></div>`).join('')}
      <div class="pp-foot">Satz bis ${this.target} · ${esc(this.callText())}</div></div>`;
    this.view.setBoard({
      players: this.players.map((p) => ({ name: p.name, color: p.color, pts: p.total, srv: p.side === srvSide })),
      call: this.callText(),
      target: this.target,
    });
  }

  renderTurn() {
    const a = this.ath[this.server];
    if (!a) return;
    this.hud.turn.innerHTML = `<span class="avatar" style="--c:${a.team.color}">${esc((a.name.trim()[0] || '?').toUpperCase())}</span>
      <div><div class="who">${esc(a.name)}</div><div class="sub">${a.human ? 'hat Aufschlag' : `hat Aufschlag · Team ${esc(a.team.name)}`}</div></div>`;
  }

  // ---------- Schleife ----------

  loop(ts) {
    requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, (ts - (this.last || ts)) / 1000);
    this.last = ts;
    if (!this.active) return;
    const pl = this.plan;
    const slowTarget = pl && pl.ring && !pl.done && this.phase === 'rally' && Math.abs(this.time - pl.t) < SLOWMO_SPAN ? SLOWMO : 1;
    this.slow += (slowTarget - this.slow) * (1 - Math.exp(-dt * (slowTarget < 1 ? 14 : 6)));
    this.acc += dt * this.rate;
    while (this.acc >= STEP) {
      this.acc -= STEP;
      this.time += STEP;
      if (this.phase === 'rally' || this.phase === 'point' || this.phase === 'over') this.advance(this.flight ? this.time - this.flight.t0 : 0);
      else if (this.phase === 'toss') this.tickToss();
      if (this.phase === 'rally') this.tick();
    }
    if (this.phase === 'serve') this.holdServeBall();
    if (this.phase === 'serve' && this.cpuServeAt !== null && this.time >= this.cpuServeAt) this.startToss(this.ath[this.server]);
    const srv = this.players.length ? this.ath[this.server] : null;
    const cur = this.plan;
    const wa = cur && !cur.done && cur.reach && this.phase === 'rally' ? this.ath[cur.ath] : null;
    let ready = 0;
    if (wa?.human && wa.ctrl) ready = clamp(1 - Math.abs(this.time - cur.t) / 0.45, 0, 1);
    if (this.phase === 'toss' && this.toss && srv?.human && srv.ctrl) ready = clamp(1 - Math.abs(this.time - this.toss.ideal) / 0.3, 0, 1);
    // Für die Bewegungen der Figuren: wann der nächste Ballkontakt ansteht (Spielzeit)
    let prep = null, block = null;
    if (cur && !cur.done && this.phase === 'rally') {
      const at = this.cpuAct ? this.cpuAct.at : cur.t;
      prep = { key: cur.ath, kind: cur.kind, in: at - this.time, p: cur.p, reach: cur.reach, low: cur.low, dive: cur.dive };
      // Blockspringer des anderen Teams springt beim Angriff mit
      if (cur.kind === 'attack' && !cur.low) {
        const blk = this.blockerOf(this.other(cur.side));
        if (blk && Math.abs(blk.z) < 1.4) block = { key: blk.key, in: at + 0.06 - this.time, x: cur.p[0] };
      }
    }
    this.view.update(dt, {
      ball: this.ball,
      ballVisible: this.phase !== 'idle',
      inFlight: this.phase === 'rally',
      ready,
      smash: !!(cur && cur.ring && !cur.done && this.phase === 'rally'),
      prep,
      block,
      rate: this.rate,
      serveKey: this.phase === 'serve' ? this.server : null,
      tossKey: this.phase === 'toss' ? this.server : null,
    });
    document.body.classList.toggle('pp-slowmo', this.slow < 0.7);
  }

  tickToss() {
    step(this.ball);
    const tz = this.toss;
    const srv = this.ath[this.server];
    if (!tz || !srv) return;
    if (srv.cpuCtl && srv.ctrl && this.time >= tz.cpuAt) {
      this.serveHit(srv, tz.cpuPower, this.time - tz.ideal);
      return;
    }
    if (this.ball.v[1] < 0 && this.ball.p[1] < 1.25 && srv.ctrl) this.catchToss();
  }

  tick() {
    const pl = this.plan;
    if (!pl || pl.done) return;
    const a = this.ath[pl.ath];
    const c = this.cpuAct;
    if (c && this.time >= c.at) { this.doTouch(a, c.q); return; }
    // nicht erreicht oder Abwehr verfehlt: hinterherhechten
    if (!c && !pl.dived && a.cpuCtl && a.ctrl && this.time >= pl.t - 0.12) { pl.dived = true; this.view.act(a.key, 'dive'); }
    const win = pl.kind === 'dig' ? DIG_WIN : WIN;
    if (this.time > pl.t + win.max) {
      pl.done = true;
      if (a.human && a.ctrl) this.info(pl.reach ? 'Verpasst!' : 'Nicht erreicht!');
    }
  }

  holdServeBall() {
    const hp = this.view.handPos(this.server);
    const t = this.time - this.serveSince;
    this.ball.p = [hp.x, hp.y + Math.sin(t * 3) * 0.006, hp.z];
    this.ball.v = [0, 0, 0];
  }
}
