// Spielablauf Tischtennis: Aufschlag, Ballwechsel, Schläge, Punkte, CPU-Gegner.
//
// Wie im Wii-Vorbild läuft die Spielfigur von selbst zum Ball. Der Spieler entscheidet nur:
//  - wann er schlägt (Timing: früh = Ball geht diagonal, spät = Ball geht longline),
//  - mit welcher Seite (Vorhand / Rückhand – muss zur Seite passen, auf der der Ball kommt),
//  - wie fest (leicht = kurzer Schupf, mittel = Konter, fest = Angriff, auf hohe Bälle = Schmetterball).
// Falsche Seite oder schlechtes Timing = „komisch“ getroffen: hoher Ball oder Fehler.
import { T, HL, HW, STEP, makeBall, step, solveShot, hitPoint, hitAfterBounce, zSign, predict } from './sim.js';
import { PongScene } from './scene.js';

export const WIN = { perfect: 0.07, good: 0.15, ok: 0.24, max: 0.34 };
export const CPU_LEVELS = {
  easy: { name: 'Leicht', sd: 0.12, side: 0.86, smash: 0.3, power: [0.3, 0.7], err: 0.16, reach: 0.25 },
  mid: { name: 'Mittel', sd: 0.075, side: 0.95, smash: 0.6, power: [0.4, 0.85], err: 0.09, reach: 0.45 },
  hard: { name: 'Schwer', sd: 0.045, side: 0.99, smash: 0.85, power: [0.5, 0.95], err: 0.05, reach: 0.65 },
};
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const w0Smash = (h) => h?.type === 'smash';
function gauss() { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

// Wie schwer ist der ankommende Ball zurückzuspielen? (vervielfacht die Fehlerquote)
const PRESSURE = { serve: 1, push: 0.8, drive: 1, attack: 1.8, smash: 3, mishit: 0.6 };
export const SMASH_HIGH = 0.42;
// Spieltempo: Ein Ballwechsel startet langsam und wird mit jedem Schlag schneller (1 = volle Geschwindigkeit)
export const SPEED = { start: 0.55, step: 0.04, max: 1 };
const speedFor = (hits) => Math.min(SPEED.max, SPEED.start + Math.max(0, hits - 1) * SPEED.step);
const SLOWMO = 0.3;      // Zeitlupe bei Schmetterball-Chance
const SLOWMO_SPAN = 0.4; // s Spielzeit vor und nach dem idealen Treffmoment // ab dieser Höhe über dem Tisch (m) ist ein Schmetterball möglich
const STROKE = { fh: 'Vorhand', bh: 'Rückhand' };
const TYPE = { smash: 'Schmetterball', attack: 'Angriff', drive: 'Konter', push: 'Schupf', mishit: 'Verschlagen', serve: 'Aufschlag' };

export class PongGame {
  /** hud: { root, scoreboard, turn, hint, big, info } */
  constructor({ container, hud, sound, onState, onBuzz }) {
    this.kind = 'pingpong';
    this.hud = hud;
    this.sound = sound;
    this.onState = onState;
    this.onBuzz = onBuzz;
    this.view = new PongScene(container);
    this.ball = makeBall();
    this.players = [];
    this.phase = 'idle';
    this.time = 0;
    this.acc = 0;
    this.speed = SPEED.start;
    this.slow = 1;
    this.active = true;
    this.lastText = '';
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  // Für die gemeinsame Steuerung in app.js (Bowling-Begriffe): hier gibt es keinen „Spieler am Zug“
  get cur() { return null; }
  get isRemote() { return false; }
  /** Spielzeit pro echter Sekunde (Tempo des Ballwechsels × Zeitlupe) */
  get rate() { return this.speed * this.slow; }

  setActive(on) {
    this.active = on;
    this.view.setActive(on);
  }

  /**
   * players: [{ id, name, color, guest?, hand: 'R'|'L' }] – die ersten zwei spielen; mit einem Spieler gegen den CPU.
   * opts: { cpu: 'easy'|'mid'|'hard', points: 11 }
   */
  start(list, opts = {}) {
    clearTimeout(this.nextTimer);
    const lvl = CPU_LEVELS[opts.cpu] ? opts.cpu : 'mid';
    this.cpu = CPU_LEVELS[lvl];
    this.target = opts.points === 5 || opts.points === 21 ? opts.points : 11;
    this.net = opts.net || null; // online: { send(ev) }
    this.evN = 0;
    this.evBuf = new Map();
    this.owd = 0.05;
    const ps = list.slice(0, 2).map((p) => ({ id: p.id, name: p.name, color: p.color, guest: !!p.guest, hand: p.hand === 'L' ? 'L' : 'R', cpu: false, local: p.local !== false }));
    if (ps.length === 1) ps.push({ id: 'cpu', name: `CPU (${this.cpu.name})`, color: '#5c677d', guest: false, hand: Math.random() < 0.2 ? 'L' : 'R', cpu: true });
    ps.forEach((p, i) => Object.assign(p, { side: i === 0 ? 'A' : 'B', points: 0, smashes: 0, winners: 0, hits: 0, gone: false }));
    this.players = ps;
    this.firstServer = 0;
    this.longest = 0;
    this.view.setPlayers(ps.map((p) => ({ side: p.side, color: p.color, hand: p.hand, name: p.name, id: p.id })));
    // Kamera hinter dem eigenen Spieler; spielen beide an diesem Bildschirm, von schräg oben
    const mine = ps.filter((p) => p.local && !p.cpu);
    this.view.setView(mine.length === 1 ? 'single' : 'duo', mine.length === 1 ? mine[0].side : 'A');
    this.hud.root.classList.remove('hidden');
    this.hud.root.classList.add('pp');
    this.hud.info.classList.add('hidden');
    this.ranking = null;
    this.beginServe();
  }

  stop() {
    clearTimeout(this.nextTimer);
    this.phase = 'idle';
    this.win = null;
    this.cpuHit = null;
    this.hud.root.classList.remove('pp');
    this.slow = 1;
    document.body.classList.remove('pp-slowmo');
  }

  updatePlayer(id, data) {
    const p = this.players.find((q) => q.id === id);
    if (!p) return;
    Object.assign(p, { name: data.name ?? p.name });
    this.renderScore();
  }

  bySide(side) { return this.players.find((p) => p.side === side); }
  other(side) { return side === 'A' ? 'B' : 'A'; }

  get server() {
    const [a, b] = [this.players[0].points, this.players[1].points];
    const total = a + b;
    const turns = a >= this.target - 1 && b >= this.target - 1 ? Math.floor((this.target - 1) * 2 / 2) + (total - (this.target - 1) * 2) : Math.floor(total / 2);
    return this.players[(this.firstServer + turns) % 2];
  }

  // ---------- Ablauf ----------

  beginServe() {
    this.phase = 'serve';
    this.speed = SPEED.start;
    this.win = null;
    this.cpuHit = null;
    this.rally = null;
    this.lastHit = null;
    const srv = this.server;
    this.serveSince = this.time;
    for (const p of this.players) this.view.moveTo(p.side, p === srv ? -this.fhSign(p) * 0.25 : 0);
    this.cpuServeAt = srv.cpu ? this.time + rand(1.0, 1.6) : null;
    this.renderScore();
    this.renderTurn();
    this.showHint();
    if (!srv.cpu && srv.local) this.onBuzz?.(srv.id, 'turn');
    this.emit();
  }

  showHint(text) {
    const srv = this.server;
    const humans = this.players.filter((p) => !p.cpu);
    let t = text;
    if (t === undefined) {
      if (this.phase === 'serve' && srv && !srv.cpu && !srv.local) {
        t = `${srv.name} schlägt am anderen Bildschirm auf.`;
      } else if (this.phase === 'serve' && srv && !srv.cpu) {
        t = srv.guest
          ? `${srv.name}: Aufschlag mit schneller Wischbewegung (oder Taste ${this.keyHint(srv)}).`
          : `${srv.name}: Handy wie einen Schläger halten und schwingen, um aufzuschlagen.`;
      } else if (this.phase === 'serve') {
        t = humans.some((p) => p.guest)
          ? 'Wischen: nach links/rechts = Vorhand oder Rückhand, schneller = fester. Tasten: ' + humans.filter((p) => p.guest).map((p) => `${p.name} ${this.keyHint(p)}`).join(' · ')
          : 'Ball kommt auf die Vorhand-Seite: Vorhand. Auf die Rückhand-Seite: Rückhand. Fest schlagen auf hohe Bälle = Schmetterball!';
      } else t = '';
    }
    this.hud.hint.textContent = t;
    this.hud.hint.classList.toggle('hidden', !t);
  }

  keyHint(p) {
    const idx = this.players.filter((q) => q.guest).indexOf(p);
    return idx === 0 ? 'F = Vorhand, D = Rückhand' : 'J = Vorhand, K = Rückhand';
  }

  emit() { this.onState?.(); }

  /** Weltrichtung (x) der Vorhand-Seite dieses Spielers */
  fhSign(p) { return zSign(p.side) * (p.hand === 'L' ? -1 : 1); }

  /** Schlag eines Spielers. data: { stroke: 'fh'|'bh', power: 0..1, lat: Sekunden Verzögerung (Handy) } */
  stroke(pid, data) {
    const pl = this.players.find((p) => p.id === pid);
    if (!pl || pl.cpu || !pl.local) return null;
    const stroke = data.stroke === 'bh' ? 'bh' : 'fh';
    const power = clamp(Number(data.power) || 0, 0, 1);
    const now = this.time - clamp(Number(data.lat) || 0, 0, 0.2) * this.rate;
    if (this.phase === 'serve' && this.server === pl) {
      if (this.time - this.serveSince < 0.5) return { kind: 'wait' };
      this.view.swing(pl.side, stroke, power);
      this.serve(pl, power);
      return { kind: 'serve' };
    }
    this.view.swing(pl.side, stroke, power);
    if (this.phase !== 'rally' || !this.win || this.win.side !== pl.side || this.win.done) return { kind: 'idle' };
    const dt = now - this.win.t;
    if (dt < -WIN.max) return { kind: 'early' }; // zu früh: zählt nicht, nochmal schwingen
    if (dt > WIN.max) return { kind: 'late' };
    return this.hit(pl, stroke, power, dt);
  }

  /** Welcher Spieler ohne Handy ist gerade gefragt (für Maus/Tastatur)? */
  localTarget(n = 0) {
    const guests = this.players.filter((p) => p.guest && p.local);
    if (n > 0) return guests[n] || null;
    if (this.phase === 'serve' && this.server.guest) return this.server;
    if (this.win && this.bySide(this.win.side)?.guest) return this.bySide(this.win.side);
    return guests[0] || null;
  }

  serve(pl, power) {
    const s = zSign(pl.side);
    const opp = this.other(pl.side);
    const p0 = [...this.ball.p];
    p0[2] = s * Math.max(Math.abs(p0[2]), HL + 0.06);
    p0[1] = Math.max(p0[1], T.H + 0.12);
    const target = [rand(-HW + 0.2, HW - 0.2), T.H, -s * rand(0.55, HL - 0.2)];
    const dx = target[0] - p0[0], dz = target[2] - p0[2];
    const d = Math.hypot(dx, dz);
    const spin = 0.1 + power * 0.3;
    // Gewünschtes Tempo zuerst; geht es so nicht (Ball wird in der Ich-Perspektive höher abgeworfen),
    // etwas langsamer, bis der Aufschlag erst auf der eigenen und dann auf der anderen Seite aufspringt.
    const base = 3.0 + power * 2.4;
    let best = null;
    for (const hs of [base, base * 0.88, base * 0.76, base * 0.66, 2.4, 2.0, 1.7]) {
      const vx = (dx / d) * hs, vz = (dz / d) * hs;
      for (let vy = -3; vy <= 1.6; vy += 0.04) {
        const ev = predict({ p: [...p0], v: [vx, vy, vz], spin, floorHits: 0, rest: false }, 2.5, 2);
        if (ev.length < 2 || ev[0].type !== 'table' || ev[0].side !== pl.side || ev[1].type !== 'table' || ev[1].side !== opp) continue;
        const err = Math.hypot(ev[1].p[0] - target[0], ev[1].p[2] - target[2]);
        if (!best || err < best.err) best = { vx, vy, vz, err };
      }
      if (best) break;
    }
    const v = best ? [best.vx, best.vy, best.vz] : [(dx / d) * base, -1, (dz / d) * base];
    const shot = { side: pl.side, p: p0, v, spin, serve: true, lh: { id: pl.id, side: pl.side, type: 'serve', stroke: null, power: Math.round(power * 100) } };
    this.applyShot(shot, 0);
    this.send({ k: 'shot', ...shot });
  }

  /** Ball treffen. dt: Abweichung vom idealen Moment (negativ = zu früh). */
  hit(pl, stroke, power, dt) {
    const win = this.win;
    win.done = true;
    this.cpuHit = null;
    const b = this.ball;
    const p0 = [...b.p];
    const s = zSign(pl.side);
    const fh = this.fhSign(pl);
    const need = win.need;
    const wrong = need !== 'any' && need !== stroke;
    const adt = Math.abs(dt);
    const q = adt <= WIN.perfect ? 1 : adt <= WIN.good ? 0.8 : adt <= WIN.ok ? 0.55 : 0.3;
    const timing = adt <= WIN.perfect ? 'Perfekt' : adt <= WIN.good ? 'Gut' : dt < 0 ? 'Zu früh' : 'Zu spät';
    const high = p0[1] - T.H;
    const incoming = this.lastHit?.type || 'drive';
    const q0 = q;

    // Ein Schmetterball des Gegners lässt sich kaum sauber zurückspielen
    const qq = incoming === 'smash' ? q0 * 0.8 : q0;
    let type;
    if (wrong || qq <= 0.3) type = 'mishit';
    else if ((high >= SMASH_HIGH || win.high >= SMASH_HIGH) && power >= 0.6 && qq >= 0.55) type = 'smash';
    else if (power >= 0.72 && qq >= 0.8) type = 'attack';
    else if (power < 0.33) type = 'push';
    else type = 'drive';

    let err = { mishit: wrong ? 0.3 : 0.4, smash: qq >= 1 ? 0.05 : 0.14, attack: qq >= 1 ? 0.08 : 0.14, drive: qq >= 0.8 ? 0.03 : 0.1, push: 0.04 }[type];
    err += Math.max(0, power - 0.9) * 0.6;
    if (pl.cpu) err = this.cpu.err * (type === 'smash' ? 1.5 : type === 'attack' ? 1.3 : 1);
    err = Math.min(0.85, err * (PRESSURE[incoming] || 1));

    // Richtung: früh = diagonal (quer vor den Körper), spät = longline / nach außen
    const early = clamp(-dt / WIN.ok, -1, 1);
    let tx = (stroke === 'fh' ? -fh : fh) * early * 0.5 + rand(-0.18, 0.18) + rand(-0.2, 0.2) * (1 - q);
    let depth, t, spin;
    switch (type) {
      case 'smash': depth = rand(0.85, 1.22); t = 0.3; spin = 0.6; break;
      case 'attack': depth = rand(0.9, 1.22); t = 0.42; spin = 0.85; break;
      case 'push': depth = rand(0.3, 0.62); t = 0.78; spin = -0.4; break;
      case 'mishit': depth = rand(0.55, 1.2); t = rand(0.95, 1.2); spin = -0.1; tx = rand(-0.55, 0.55); break;
      default: depth = rand(0.7, 1.18); t = 0.6 - (power - 0.33) * 0.25; spin = 0.35;
    }
    tx = clamp(tx, -HW + 0.1, HW - 0.1);
    let errKind = null;
    if (Math.random() < err) {
      const r = Math.random();
      errKind = type === 'mishit' ? (r < 0.6 ? 'long' : 'wide') : type === 'smash' || type === 'attack' ? (r < 0.5 ? 'net' : 'long') : (r < 0.4 ? 'net' : r < 0.75 ? 'long' : 'wide');
      if (errKind === 'long') depth = HL + rand(0.15, 0.6);
      if (errKind === 'wide') tx = Math.sign(tx || 1) * (HW + rand(0.12, 0.4));
    }
    const target = [tx, T.H + T.r, -s * depth];
    const sol = solveShot(p0, target, t, spin, type === 'smash' ? 0.02 : 0.05);
    const v = sol.v;
    if (errKind === 'net') {
      const tn = -p0[2] / v[2];
      v[1] = (T.H + T.net - 0.05 - p0[1] + 0.5 * (9.81 + spin * 5.5) * tn * tn) / tn;
    }
    const lh = { id: pl.id, side: pl.side, type, stroke, timing, wrong, power: Math.round(power * 100), kmh: Math.round(Math.hypot(v[0], v[1], v[2]) * 3.6) };
    const shot = { side: pl.side, p: p0, v, spin, serve: false, lh };
    this.applyShot(shot, 0);
    this.send({ k: 'shot', ...shot });
    if (!pl.cpu) {
      this.onBuzz?.(pl.id, type === 'smash' ? 'strike' : 'hit');
      const msg = wrong ? `${STROKE[stroke]} auf der falschen Seite!` : `${STROKE[stroke]} · ${timing} · ${TYPE[type]}`;
      this.info(msg);
    }
    return { kind: 'hit', type, timing, wrong, stroke };
  }

  /**
   * Schlag oder Aufschlag ausführen – eigener oder von einem anderen Bildschirm.
   * ff: Sekunden, um die der Ball vorgespult wird (Übertragungszeit).
   */
  applyShot(shot, ff = 0) {
    clearTimeout(this.nextTimer);
    const pl = this.bySide(shot.side);
    const opp = this.other(shot.side);
    const b = this.ball;
    b.p = [...shot.p];
    b.v = [...shot.v];
    b.spin = shot.spin;
    b.floorHits = 0;
    b.rest = false;
    const hits = shot.serve ? 1 : (this.rally?.hits || 0) + 1;
    this.rally = { hitter: shot.side, need: shot.serve ? [shot.side, opp] : [opp], idx: 0, serve: !!shot.serve, net: false, hits };
    this.longest = Math.max(this.longest, hits);
    this.speed = speedFor(hits);
    if (!shot.serve) pl.hits++;
    if (shot.lh?.type === 'smash') pl.smashes++;
    if (this.win) this.win.done = true;
    this.win = null;
    this.cpuHit = null;
    this.cpuServeAt = null;
    this.lastHit = shot.lh;
    this.phase = 'rally';
    if (!pl.local) this.view.swing(shot.side, shot.lh?.stroke || 'fh', (shot.lh?.power ?? 60) / 100);
    if (!shot.serve) this.view.moveTo(shot.side, shot.p[0] * 0.3); // nach dem Schlag zurück zur Mitte
    this.anticipate(opp);
    const pw = (shot.lh?.power ?? 60) / 100;
    this.sound?.pong?.('paddle', shot.lh?.type === 'smash' ? 1 : 0.4 + pw * 0.5);
    if (shot.lh?.type === 'smash') this.showBig('SCHMETTERBALL!', 'strike', 900);
    for (let t = 0; t < ff && this.phase === 'rally'; t += STEP) {
      const e = step(b);
      if (e) this.onEvent(e);
    }
    this.showHint('');
    this.renderTurn();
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
      if (e.k === 'shot') this.applyShot(e, clamp(this.owd + (e.via === 'fb' ? 0.08 : 0), 0, 0.35) * speedFor(this.rally?.hits ?? 0));
      else if (e.k === 'point') this.applyPoint(e);
    }
  }

  /** Halbe Laufzeit zum anderen Bildschirm (s), gemessen per Ping */
  setLatency(owd) { this.owd = this.owd * 0.7 + clamp(owd, 0, 0.5) * 0.3; }

  /** Über Punkte entscheidet der Bildschirm des Spielers, der den Ball zurückspielen müsste. */
  isAuthority() {
    if (!this.net || !this.rally) return true;
    return !!this.bySide(this.other(this.rally.hitter))?.local;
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

  /** Gegner läuft schon während des Flugs dorthin, wo er den Ball schlagen wird. */
  anticipate(side) {
    const hp = hitAfterBounce(this.ball, side);
    if (!hp) return;
    const pl = this.bySide(side);
    const fh = this.fhSign(pl);
    const rel = hp.p[0] * fh;
    this.view.moveTo(side, hp.p[0] - fh * (rel < -0.12 ? -0.32 : 0.42));
  }

  openWindow(side) {
    const hp = hitPoint(this.ball, side);
    if (!hp) return;
    const pl = this.bySide(side);
    const fh = this.fhSign(pl);
    const rel = hp.p[0] * fh;
    const need = rel > 0.12 ? 'fh' : rel < -0.12 ? 'bh' : 'any';
    // Hoher Ball für einen Spieler an diesem Bildschirm: lila Ring und kurze Zeitlupe
    const smash = hp.high >= SMASH_HIGH && !pl.cpu && pl.local;
    this.win = { side, t: this.time + hp.t, p: hp.p, high: hp.high, need, done: false, smash };
    // Figur läuft so hin, dass der Ball auf der passenden Körperseite ankommt
    this.view.moveTo(side, hp.p[0] - fh * (need === 'bh' ? -0.32 : 0.42));
    if (pl.cpu) this.planCpu();
    else if (smash) this.info('Schmetterball-Chance! Fest schlagen!');
    else if (w0Smash(this.lastHit)) this.info('Schmetterball kommt!');
  }

  planCpu() {
    const w = this.win;
    const c = this.cpu;
    // Schmetterbälle erreicht der CPU nur manchmal
    if (this.lastHit?.type === 'smash' && Math.random() > c.reach) { this.cpuHit = null; return; }
    const stroke = w.need === 'any' ? (Math.random() < 0.5 ? 'fh' : 'bh') : Math.random() < c.side ? w.need : (w.need === 'fh' ? 'bh' : 'fh');
    const smash = w.high >= SMASH_HIGH && Math.random() < c.smash;
    const power = smash ? rand(0.75, 0.95) : rand(c.power[0], c.power[1]);
    const dt = clamp(gauss() * c.sd, -WIN.max + 0.01, WIN.max - 0.01);
    this.cpuHit = { at: w.t + dt, stroke, power, dt };
  }

  onEvent(e) {
    if (e.type === 'table') this.sound?.pong?.('table', Math.min(1, Math.abs(this.ball.v[1]) / 4));
    else if (e.type === 'net') this.sound?.pong?.('net', 0.5);
    else if (e.type === 'floor' && this.ball.floorHits <= 2) this.sound?.pong?.('floor', 0.4 / this.ball.floorHits);
    if (this.phase !== 'rally') return;
    const r = this.rally;
    const hitter = r.hitter;
    if (e.type === 'net') { r.net = true; return; }
    if (e.type === 'table') {
      if (r.idx < r.need.length) {
        if (e.side === r.need[r.idx]) {
          r.idx++;
          if (r.idx === r.need.length) this.openWindow(e.side);
        } else {
          this.point(this.other(hitter), r.serve ? 'Aufschlagfehler' : r.net ? 'Netz!' : 'Fehler', 'fault');
        }
      } else {
        this.point(hitter, r.serve ? 'Ass!' : 'Punkt!', 'winner');
      }
      return;
    }
    if (e.type === 'floor') {
      if (r.idx >= r.need.length) this.point(hitter, r.serve ? 'Ass!' : 'Punkt!', 'winner');
      else this.point(this.other(hitter), r.net ? 'Netz!' : 'Aus!', 'fault');
    }
  }

  point(side, text, kind) {
    if (!this.isAuthority()) return; // entscheidet der andere Bildschirm
    const pts = this.players.map((p) => p.points + (p.side === side ? 1 : 0));
    const ev = { k: 'point', side, text, kind, a: pts[0], b: pts[1] };
    this.send(ev);
    this.applyPoint(ev);
  }

  applyPoint({ side, text, kind, a, b }) {
    clearTimeout(this.nextTimer);
    this.phase = 'point';
    this.win = null;
    this.cpuHit = null;
    const w = this.bySide(side);
    const l = this.bySide(this.other(side));
    this.players[0].points = a;
    this.players[1].points = b;
    if (kind === 'winner') w.winners++;
    const smash = kind === 'winner' && this.lastHit?.type === 'smash' && this.lastHit.side === side;
    const big = smash ? 'SCHMETTERBALL!' : text;
    this.lastText = `${big} Punkt für ${w.name}`;
    this.showBig(big, smash ? 'strike' : kind === 'winner' ? 'spare' : 'gutter');
    if (smash || (kind === 'winner' && this.rally?.hits >= 6)) this.view.cheer?.(smash ? 'cheer' : 'clap');
    this.info(`Punkt für ${w.name} · ${this.players[0].points} : ${this.players[1].points}`);
    this.sound?.jingle(kind === 'winner' ? (smash ? 'strike' : 'spare') : 'turn');
    if (!w.cpu && w.local) this.onBuzz?.(w.id, 'spare');
    if (!l.cpu && l.local) this.onBuzz?.(l.id, 'gutter');
    this.renderScore();
    this.emit();
    clearTimeout(this.nextTimer);
    this.nextTimer = setTimeout(() => {
      const [a, b] = this.players;
      if ((a.points >= this.target || b.points >= this.target) && Math.abs(a.points - b.points) >= 2) this.gameOver();
      else this.beginServe();
    }, smash ? 2200 : 1700);
  }

  gameOver() {
    this.phase = 'over';
    const r = [...this.players].sort((a, b) => (a.gone - b.gone) || b.points - a.points);
    this.ranking = r.map((p) => ({ id: p.id, name: p.name, color: p.color, total: p.points, gone: p.gone, cpu: p.cpu }));
    this.showBig(`${r[0].name} gewinnt!`, 'strike', 2400);
    this.sound?.jingle('win');
    this.showHint('');
    this.renderScore();
    this.emit();
  }

  showBig(text, kind, ms = 1700) {
    const el = this.hud.big;
    el.textContent = text;
    el.className = 'big show ' + (kind || '');
    clearTimeout(this.bigTimer);
    this.bigTimer = setTimeout(() => { el.className = 'big'; }, ms);
  }

  publicState() {
    const srv = this.phase === 'idle' ? null : this.server;
    return {
      kind: 'pingpong',
      phase: this.phase,
      turn: null,
      target: this.target,
      server: srv ? { id: srv.id, name: srv.name } : null,
      waiting: this.win ? this.bySide(this.win.side)?.id : null,
      players: this.players.map((p) => ({ id: p.id, name: p.name, color: p.color, total: p.points, cpu: p.cpu, hand: p.hand })),
      lastHit: this.lastHit,
      lastText: this.lastText,
    };
  }

  // ---------- Anzeige ----------

  renderScore() {
    const srv = this.phase === 'over' ? null : this.server;
    this.hud.scoreboard.innerHTML = `<div class="pp-board">${this.players.map((p) => `
      <div class="pp-row ${p === srv ? 'srv' : ''}"><span class="dot" style="background:${p.color}"></span>
      <span class="nm">${esc(p.name)}</span><span class="pp-hand">${p.hand === 'L' ? 'Links' : 'Rechts'}</span><span class="srv-ball" title="Aufschlag"></span><b>${p.points}</b></div>`).join('')}
      <div class="pp-foot">Spiel bis ${this.target}</div></div>`;
  }

  renderTurn() {
    const p = this.server;
    this.hud.turn.innerHTML = `<span class="avatar" style="--c:${p.color}">${esc((p.name.trim()[0] || '?').toUpperCase())}</span>
      <div><div class="who">${esc(p.name)}</div><div class="sub">hat Aufschlag</div></div>`;
  }

  // ---------- Schleife ----------

  loop(ts) {
    requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, (ts - (this.last || ts)) / 1000);
    this.last = ts;
    if (!this.active) return;
    const w = this.win;
    const slowTarget = w && w.smash && !w.done && this.phase === 'rally' && Math.abs(this.time - w.t) < SLOWMO_SPAN ? SLOWMO : 1;
    this.slow += (slowTarget - this.slow) * (1 - Math.exp(-dt * (slowTarget < 1 ? 14 : 6)));
    this.acc += dt * this.rate;
    while (this.acc >= STEP) {
      this.acc -= STEP;
      this.time += STEP;
      if (this.phase === 'rally' || this.phase === 'point' || this.phase === 'over') {
        const e = step(this.ball);
        if (e) this.onEvent(e);
      }
      if (this.phase === 'rally') this.tick();
    }
    if (this.phase === 'serve') this.holdServeBall();
    if (this.phase === 'serve' && this.cpuServeAt !== null && this.time >= this.cpuServeAt) {
      const srv = this.server;
      this.cpuServeAt = null;
      const power = rand(0.3, 0.8);
      this.view.swing(srv.side, Math.random() < 0.5 ? 'fh' : 'bh', power);
      this.serve(srv, power);
    }
    let ready = 0;
    if (this.win && !this.win.done && !this.bySide(this.win.side)?.cpu && this.bySide(this.win.side)?.local) ready = clamp(1 - Math.abs(this.time - this.win.t) / 0.45, 0, 1);
    // Für die Ausholbewegung der Figuren: wann der nächste Schlag ansteht (echte Sekunden)
    let prep = null;
    if (this.win && !this.win.done && this.phase === 'rally') {
      const pl = this.bySide(this.win.side);
      const at = pl?.cpu && this.cpuHit ? this.cpuHit.at : this.win.t;
      prep = { side: this.win.side, in: (at - this.time) / Math.max(0.05, this.rate), stroke: pl?.cpu && this.cpuHit ? this.cpuHit.stroke : null };
    }
    const srvP = this.phase === 'serve' ? this.server : null;
    this.view.update(dt, {
      ball: this.ball,
      ballVisible: this.phase !== 'idle',
      inFlight: this.phase === 'rally',
      ready,
      smash: !!(w && w.smash && !w.done && this.phase === 'rally'),
      prep,
      serveHand: !!(srvP && srvP.local && !srvP.cpu),
    });
    document.body.classList.toggle('pp-slowmo', this.slow < 0.7);
  }

  tick() {
    const c = this.cpuHit;
    if (c && this.time >= c.at && this.win && !this.win.done) {
      const pl = this.bySide(this.win.side);
      this.view.swing(pl.side, c.stroke, c.power);
      this.hit(pl, c.stroke, c.power, c.dt);
      return;
    }
    if (this.win && !this.win.done && this.time > this.win.t + WIN.max) {
      this.win.done = true; // verpasst – der Ball fliegt weiter, Punkt gibt es beim Aufkommen
      const pl = this.bySide(this.win.side);
      if (!pl.cpu && pl.local) this.info('Verpasst!');
    }
  }

  holdServeBall() {
    const srv = this.server;
    const hp = this.view.handPos(srv.side);
    const bob = Math.abs(Math.sin((this.time - this.serveSince) * 3.0)) * 0.16;
    this.ball.p = [hp.x, Math.max(hp.y + 0.05, T.H + 0.05) + bob, hp.z];
    this.ball.v = [0, 0, 0];
  }
}
