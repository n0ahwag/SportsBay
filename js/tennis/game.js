// Spielablauf Tennis: Aufschlag (hochwerfen + schlagen), Ballwechsel, Zählweise 15/30/40, Einstand, Spiele, CPU-Gegner.
//
// Die Spielfigur läuft von selbst zum Ball. Der Spieler entscheidet:
//  - wann er schlägt (früh = cross, spät = longline),
//  - Vorhand oder Rückhand (muss zur Seite passen, auf der der Ball kommt),
//  - wie fest (leicht = Slice, mittel = Grundschlag, fest = Power-Schlag, auf hohe Bälle = Schmetterball).
// Aufschlag: einmal schwingen = Ball hochwerfen, nochmal schwingen, wenn er oben ist = schlagen.
import { C, HL, HW, STEP, makeBall, cloneBall, step, solveShot, hitPoint, hitAfterBounce, zSign, sideOfZ, inCourt, inBox, gEff, DRAG } from './sim.js';
import { TennisScene } from './scene.js';

export const WIN = { perfect: 0.07, good: 0.15, ok: 0.24, max: 0.34 };
const SERVE_WIN = { perfect: 0.065, good: 0.13, ok: 0.22, max: 0.3 };
export const CPU_LEVELS = {
  easy: { name: 'Leicht', sd: 0.12, side: 0.86, smash: 0.35, power: [0.3, 0.7], err: 0.15, reach: 0.3, serve: [0.35, 0.7], serveSd: 0.1, serveErr: 0.22 },
  mid: { name: 'Mittel', sd: 0.075, side: 0.95, smash: 0.6, power: [0.4, 0.85], err: 0.085, reach: 0.5, serve: [0.5, 0.85], serveSd: 0.07, serveErr: 0.14 },
  hard: { name: 'Schwer', sd: 0.045, side: 0.99, smash: 0.85, power: [0.5, 0.95], err: 0.05, reach: 0.7, serve: [0.65, 0.95], serveSd: 0.045, serveErr: 0.1 },
};
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function gauss() { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

// Wie schwer ist der ankommende Ball zurückzuspielen? (vervielfacht die Fehlerquote)
const PRESSURE = { serve: 1.15, slice: 0.8, drive: 1, power: 1.7, smash: 2.6, mishit: 0.6 };
// Spieltempo: Ein Ballwechsel startet langsam und wird mit jedem Schlag schneller (1 = volle Geschwindigkeit)
export const SPEED = { start: 0.62, step: 0.035, max: 1 };
const speedFor = (hits) => Math.min(SPEED.max, SPEED.start + Math.max(0, hits - 1) * SPEED.step);
const SLOWMO = 0.3;      // Zeitlupe bei Schmetterball-Chance
const SLOWMO_SPAN = 0.4; // s Spielzeit vor und nach dem idealen Treffmoment
const RUN = 7.5;         // m/s Laufgeschwindigkeit (Spielzeit)
const REACH = 0.62;      // seitlicher Abstand Körper – Treffpunkt
const CALL = ['0', '15', '30', '40'];
const STROKE = { fh: 'Vorhand', bh: 'Rückhand' };
const TYPE = { smash: 'Schmetterball', power: 'Power-Schlag', drive: 'Grundschlag', slice: 'Slice', mishit: 'Verschlagen', serve: 'Aufschlag' };

export class TennisGame {
  /** hud: { root, scoreboard, turn, hint, big, info } */
  constructor({ container, hud, sound, onState, onBuzz }) {
    this.kind = 'tennis';
    this.hud = hud;
    this.sound = sound;
    this.onState = onState;
    this.onBuzz = onBuzz;
    this.view = new TennisScene(container);
    this.ball = makeBall();
    this.players = [];
    this.phase = 'idle';
    this.time = 0;
    this.acc = 0;
    this.speed = 1;
    this.slow = 1;
    this.active = true;
    this.lastText = '';
    this.pos = { A: { x: 0, z: HL + 1 }, B: { x: 0, z: -HL - 1 } };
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
   * players: [{ id, name, color, guest?, hand: 'R'|'L', local? }] – die ersten zwei spielen; mit einem Spieler gegen den CPU.
   * opts: { cpu: 'easy'|'mid'|'hard', games: 1|3|5 (Best of), net }
   */
  start(list, opts = {}) {
    clearTimeout(this.nextTimer);
    const lvl = CPU_LEVELS[opts.cpu] ? opts.cpu : 'mid';
    this.cpu = CPU_LEVELS[lvl];
    this.bestOf = [1, 3, 5].includes(Number(opts.games)) ? Number(opts.games) : 3;
    this.target = this.bestOf;
    this.needGames = Math.ceil(this.bestOf / 2);
    this.net = opts.net || null; // online: { send(ev) }
    this.evN = 0;
    this.evBuf = new Map();
    this.owd = 0.05;
    const ps = list.slice(0, 2).map((p) => ({ id: p.id, name: p.name, color: p.color, guest: !!p.guest, hand: p.hand === 'L' ? 'L' : 'R', cpu: false, local: p.local !== false }));
    if (ps.length === 1) ps.push({ id: 'cpu', name: `CPU (${this.cpu.name})`, color: '#5c677d', guest: false, hand: Math.random() < 0.2 ? 'L' : 'R', cpu: true, local: true });
    ps.forEach((p, i) => Object.assign(p, { side: i === 0 ? 'A' : 'B', pts: 0, games: 0, won: 0, aces: 0, winners: 0, smashes: 0, faults: 0, hits: 0, gone: false }));
    this.players = ps;
    this.srvIdx = 0;
    this.serveNo = 1;
    this.longest = 0;
    this.view.setPlayers(ps.map((p) => ({ side: p.side, color: p.color, hand: p.hand, name: p.name, id: p.id })));
    // Ich-Perspektive des eigenen Spielers; spielen beide an diesem Bildschirm, Fernsehkamera
    const mine = ps.filter((p) => p.local && !p.cpu);
    this.view.setView(mine.length === 1 ? 'single' : 'duo', mine.length === 1 ? mine[0].side : 'A');
    this.hud.root.classList.remove('hidden');
    this.hud.root.classList.add('pp', 'tn');
    this.hud.info.classList.add('hidden');
    this.ranking = null;
    this.beginServe();
  }

  stop() {
    clearTimeout(this.nextTimer);
    this.phase = 'idle';
    this.win = null;
    this.cpuHit = null;
    this.toss = null;
    this.hud.root.classList.remove('pp', 'tn');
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
  get server() { return this.players[this.srvIdx]; }
  get receiver() { return this.players[1 - this.srvIdx]; }
  /** Einstand-Seite (rechts vom Aufschläger) bei gerader Punktzahl im Spiel */
  get deuce() { return (this.players[0].pts + this.players[1].pts) % 2 === 0; }

  /** Weltrichtung (x) der Vorhand-Seite dieses Spielers */
  fhSign(p) { return zSign(p.side) * (p.hand === 'L' ? -1 : 1); }

  // ---------- Ablauf ----------

  beginServe() {
    this.phase = 'serve';
    this.speed = 1;
    this.win = null;
    this.cpuHit = null;
    this.rally = null;
    this.lastHit = null;
    this.toss = null;
    const srv = this.server, rec = this.receiver;
    const s = zSign(srv.side);
    const dx = s * (this.deuce ? 1 : -1); // rechts vom Aufschläger
    this.place(srv.side, dx * 0.85 - this.fhSign(srv) * 0.18, s * (HL + 0.45));
    this.place(rec.side, -dx * 2.6 + this.fhSign(rec) * 0.3, -s * (HL + 0.9));
    this.serveSince = this.time;
    this.cpuServeAt = srv.cpu ? this.time + rand(1.0, 1.6) : null;
    this.renderScore();
    this.renderTurn();
    this.showHint();
    if (!srv.cpu && srv.local) this.onBuzz?.(srv.id, 'turn');
    this.emit();
  }

  place(side, x, z) {
    this.pos[side] = { x, z };
    this.view.place(side, x, z);
  }

  moveTo(side, x, z) {
    const cx = clamp(x, -C.bandX + 0.6, C.bandX - 0.6);
    const cz = clamp(Math.abs(z), 1.2, C.bandZ - 0.6) * zSign(side);
    this.pos[side] = { x: cx, z: cz };
    this.view.moveTo(side, cx, cz);
  }

  showHint(text) {
    const srv = this.server;
    const humans = this.players.filter((p) => !p.cpu);
    let t = text;
    if (t === undefined) {
      if ((this.phase === 'serve' || this.phase === 'toss') && srv && !srv.cpu && !srv.local) {
        t = `${srv.name} schlägt am anderen Bildschirm auf.`;
      } else if (this.phase === 'serve' && srv && !srv.cpu) {
        t = srv.guest
          ? `${srv.name}: Wischen (oder Taste ${this.keyHint(srv)}) wirft den Ball hoch. Nochmal, wenn er ganz oben ist: Aufschlag!`
          : `${srv.name}: Handy schwingen = Ball hochwerfen. Nochmal schwingen, wenn er ganz oben ist = Aufschlag!`;
      } else if (this.phase === 'serve') {
        t = humans.some((p) => p.guest)
          ? 'Wischen: nach links/rechts = Vorhand oder Rückhand, schneller = fester. Tasten: ' + humans.filter((p) => p.guest).map((p) => `${p.name} ${this.keyHint(p)}`).join(' · ')
          : 'Ball kommt auf die Vorhand-Seite: Vorhand. Auf die Rückhand-Seite: Rückhand. Früh schlagen = cross, spät = longline.';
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

  /** Schlag eines Spielers. data: { stroke: 'fh'|'bh', power: 0..1, lat: Sekunden Verzögerung (Handy) } */
  stroke(pid, data) {
    const pl = this.players.find((p) => p.id === pid);
    if (!pl || pl.cpu || !pl.local) return null;
    const stroke = data.stroke === 'bh' ? 'bh' : 'fh';
    const power = clamp(Number(data.power) || 0, 0, 1);
    if (this.phase === 'serve' && this.server === pl) {
      if (this.time - this.serveSince < 0.5) return { kind: 'wait' };
      this.startToss(pl);
      return { kind: 'toss' };
    }
    if (this.phase === 'toss' && this.server === pl && this.toss) {
      const now = this.time - clamp(Number(data.lat) || 0, 0, 0.4);
      const dt = now - this.toss.ideal;
      if (dt < -SERVE_WIN.max) return { kind: 'early', serve: true };
      this.view.swing(pl.side, 'serve', power);
      const r = this.serveHit(pl, power, dt);
      return { kind: 'serve', ...r };
    }
    const smashWin = this.win && this.win.side === pl.side && this.win.smash && !this.win.done;
    this.view.swing(pl.side, smashWin ? 'smash' : stroke, power);
    if (this.phase !== 'rally' || !this.win || this.win.side !== pl.side || this.win.done) return { kind: 'idle' };
    const now = this.time - clamp(Number(data.lat) || 0, 0, 0.4) * this.rate;
    const dt = now - this.win.t;
    if (dt < -WIN.max) return { kind: 'early' };
    if (dt > WIN.max) return { kind: 'late' };
    return this.hit(pl, stroke, power, dt);
  }

  /** Welcher Spieler ohne Handy ist gerade gefragt (für Maus/Tastatur)? */
  localTarget(n = 0) {
    const guests = this.players.filter((p) => p.guest && p.local);
    if (n > 0) return guests[n] || null;
    if ((this.phase === 'serve' || this.phase === 'toss') && this.server.guest && this.server.local) return this.server;
    if (this.win && this.bySide(this.win.side)?.guest) return this.bySide(this.win.side);
    return guests[0] || null;
  }

  // ---------- Aufschlag ----------

  startToss(pl, data) {
    const b = this.ball;
    const s = zSign(pl.side);
    if (data) {
      b.p = [...data.p]; b.v = [...data.v];
    } else {
      const hp = this.view.handPos(pl.side);
      b.p = [hp.x, Math.max(1.0, hp.y), hp.z];
      // leicht vor den Körper und zur Schlaghand hin
      const tx = this.pos[pl.side].x + this.fhSign(pl) * 0.2;
      b.v = [(tx - b.p[0]) * 1.6, 5.4, -s * 0.5];
    }
    b.spin = 0; b.bounces = 0; b.rest = false;
    // idealer Treffmoment: kurz nach dem höchsten Punkt, etwa 12 cm darunter
    const sim = cloneBall(b);
    let t = 0, apex = -1, ideal = 0.7;
    while (t < 2) {
      step(sim);
      t += STEP;
      if (sim.v[1] < 0) {
        if (apex < 0) apex = sim.p[1];
        if (sim.p[1] <= apex - 0.12) { ideal = t; break; }
      }
    }
    this.toss = { side: pl.side, t0: this.time, ideal: this.time + ideal, apex };
    if (pl.cpu) {
      this.toss.cpuAt = this.toss.ideal + clamp(gauss() * this.cpu.serveSd, -0.2, 0.2);
      this.toss.cpuPower = this.serveNo === 2 ? rand(0.35, 0.6) : rand(this.cpu.serve[0], this.cpu.serve[1]);
    }
    this.phase = 'toss';
    this.speed = 1;
    this.cpuServeAt = null;
    this.view.toss(pl.side);
    this.sound?.tennis?.('toss');
    if (!data) this.send({ k: 'toss', side: pl.side, p: [...b.p], v: [...b.v] });
    this.showHint('');
    this.emit();
  }

  /** Ball nicht geschlagen: fangen und neu hochwerfen */
  catchToss(remote = false) {
    if (this.phase !== 'toss') return;
    const srv = this.server;
    this.phase = 'serve';
    this.toss = null;
    this.serveSince = this.time;
    if (!remote) this.send({ k: 'catch' });
    if (srv.cpu) this.cpuServeAt = this.time + rand(0.6, 1.0);
    else if (srv.local) this.info('Ball gefangen – nochmal hochwerfen und oben schlagen!');
    this.showHint();
    this.emit();
  }

  serveHit(pl, power, dt) {
    const b = this.ball;
    const adt = Math.abs(dt);
    const q = adt <= SERVE_WIN.perfect ? 1 : adt <= SERVE_WIN.good ? 0.82 : adt <= SERVE_WIN.ok ? 0.6 : 0.35;
    const timing = adt <= SERVE_WIN.perfect ? 'Perfekt' : adt <= SERVE_WIN.good ? 'Gut' : dt < 0 ? 'Zu früh' : 'Zu spät';
    const s = zSign(pl.side);
    const second = this.serveNo === 2;
    const dx = s * (this.deuce ? 1 : -1);
    const sx = -dx; // Aufschlagfeld diagonal gegenüber
    const pw = second ? Math.min(power, 0.65) : power;
    const t = second ? 0.95 - pw * 0.2 : 0.98 - pw * q * 0.5;
    const spin = second ? 0.5 : 0.25;
    // Ziel: außen oder durch die Mitte, mit gutem Timing näher an die Linien
    const wide = Math.random() < 0.5;
    const edge = q >= 0.8 ? rand(0.25, 0.7) : rand(0.6, 1.5);
    let tx = sx * (wide ? HW - edge : 0.2 + edge * 0.6);
    let tz = -s * rand(C.SL - 1.7, C.SL - 0.3);
    let err = (second ? 0.03 : 0.07) + (1 - q) * (second ? 0.25 : 0.55) + Math.max(0, pw - 0.85) * (second ? 0 : 0.9);
    if (pl.cpu) err = this.cpu.serveErr * (second ? 0.4 : 1);
    let errKind = null;
    if (Math.random() < err) {
      const r = Math.random();
      errKind = r < 0.4 ? 'net' : r < 0.75 ? 'long' : 'wide';
      if (errKind === 'long') tz = -s * (C.SL + rand(0.3, 1.4));
      if (errKind === 'wide') tx = sx * (HW + rand(0.25, 1.0));
    }
    const p0 = [...b.p];
    const sol = solveShot(p0, [tx, C.r, tz], t, spin, 0.1);
    const v = sol.v;
    if (errKind === 'net') this.intoNet(p0, v, spin);
    const kmh = Math.round(Math.hypot(v[0], v[1], v[2]) * 3.6);
    const lh = { id: pl.id, side: pl.side, type: 'serve', stroke: null, timing, power: Math.round(pw * 100), kmh, second };
    const shot = { side: pl.side, p: p0, v, spin, serve: true, sx, lh };
    this.applyShot(shot, 0);
    this.send({ k: 'shot', ...shot });
    if (!pl.cpu) {
      this.onBuzz?.(pl.id, 'hit');
      this.info(`${second ? '2. Aufschlag' : 'Aufschlag'} · ${timing} · ${kmh} km/h`);
    }
    return { timing, kmh };
  }

  /** Flugbahn so ändern, dass der Ball knapp unter der Netzkante ins Netz geht */
  intoNet(p0, v, spin) {
    const a = 1 + (DRAG * p0[2]) / v[2];
    if (a <= 0) return;
    const tn = -Math.log(a) / DRAG;
    const E = (1 - Math.exp(-DRAG * tn)) / DRAG;
    const gk = gEff(spin) / DRAG;
    const y = C.netH - 0.14;
    v[1] = (y - p0[1] + gk * tn) / E - gk;
  }

  // ---------- Ballwechsel ----------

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
    const incoming = this.lastHit?.type || 'drive';
    // Ein Schmetterball des Gegners lässt sich kaum sauber zurückspielen
    const qq = incoming === 'smash' ? q * 0.8 : q;
    let type;
    if (wrong || qq <= 0.3) type = 'mishit';
    else if (win.smash && power >= 0.55 && qq >= 0.55) type = 'smash';
    else if (power >= 0.72 && qq >= 0.8) type = 'power';
    else if (power < 0.33) type = 'slice';
    else type = 'drive';

    let err = { mishit: wrong ? 0.3 : 0.4, smash: qq >= 1 ? 0.05 : 0.13, power: qq >= 1 ? 0.08 : 0.15, drive: qq >= 0.8 ? 0.03 : 0.1, slice: 0.04 }[type];
    err += Math.max(0, power - 0.9) * 0.6;
    if (pl.cpu) err = this.cpu.err * (type === 'smash' ? 1.4 : type === 'power' ? 1.3 : 1);
    err = Math.min(0.85, err * (PRESSURE[incoming] || 1));

    // Richtung: früh = cross (quer vor den Körper), spät = longline
    const early = clamp(-dt / WIN.ok, -1, 1);
    let tx = (stroke === 'fh' ? -fh : fh) * early * 2.6 + p0[0] * 0.3 + rand(-0.7, 0.7) + rand(-0.8, 0.8) * (1 - q);
    let depth, t, spin, clear = 0.3;
    switch (type) {
      case 'smash': depth = rand(5.5, 10.5); t = 0.55; spin = 0.3; clear = 0.1; tx = rand(-HW + 0.6, HW - 0.6); break;
      case 'power': depth = rand(8.3, 11.2); t = 0.72; spin = 0.65; clear = 0.2; break;
      case 'slice': depth = rand(5.5, 9.5); t = 1.3; spin = -0.35; clear = 0.35; break;
      case 'mishit': depth = rand(4.5, 11.5); t = rand(2.2, 2.6); spin = -0.1; clear = 0.5; tx = rand(-HW + 0.3, HW - 0.3); break;
      default: depth = rand(7.5, 11); t = 1.05 - (power - 0.33) * 0.3; spin = 0.5;
    }
    tx = clamp(tx, -HW + 0.35, HW - 0.35);
    let errKind = null;
    if (Math.random() < err) {
      const r = Math.random();
      errKind = type === 'mishit' ? (r < 0.6 ? 'long' : 'wide') : type === 'smash' || type === 'power' ? (r < 0.5 ? 'net' : 'long') : (r < 0.4 ? 'net' : r < 0.75 ? 'long' : 'wide');
      if (errKind === 'long') depth = HL + rand(0.3, 1.8);
      if (errKind === 'wide') tx = Math.sign(tx || 1) * (HW + rand(0.25, 1.2));
    }
    const target = [tx, C.r, -s * depth];
    const sol = solveShot(p0, target, t, spin, clear);
    const v = sol.v;
    if (errKind === 'net') this.intoNet(p0, v, spin);
    const lh = { id: pl.id, side: pl.side, type, stroke, timing, wrong, power: Math.round(power * 100), kmh: Math.round(Math.hypot(v[0], v[1], v[2]) * 3.6) };
    const shot = { side: pl.side, p: p0, v, spin, serve: false, lh };
    this.applyShot(shot, 0);
    this.send({ k: 'shot', ...shot });
    if (!pl.cpu) {
      this.onBuzz?.(pl.id, type === 'smash' ? 'strike' : 'hit');
      const msg = wrong ? `${STROKE[stroke]} auf der falschen Seite!` : `${STROKE[stroke]} · ${timing} · ${TYPE[type]} · ${lh.kmh} km/h`;
      this.info(msg);
    }
    return { kind: 'hit', type, timing, wrong, stroke, kmh: lh.kmh };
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
    b.bounces = 0;
    b.rest = false;
    const hits = shot.serve ? 1 : (this.rally?.hits || 0) + 1;
    this.rally = { hitter: shot.side, serve: !!shot.serve, sx: shot.sx || 0, bounced: 0, net: false, hits, unreach: null };
    this.longest = Math.max(this.longest, hits);
    this.speed = speedFor(hits);
    if (!shot.serve) pl.hits++;
    if (shot.lh?.type === 'smash') pl.smashes++;
    if (this.win) this.win.done = true;
    this.win = null;
    this.cpuHit = null;
    this.cpuServeAt = null;
    this.toss = null;
    this.lastHit = shot.lh;
    this.phase = 'rally';
    if (!pl.local) this.view.swing(shot.side, shot.serve ? 'serve' : shot.lh?.type === 'smash' ? 'smash' : shot.lh?.stroke || 'fh', (shot.lh?.power ?? 60) / 100);
    // nach dem Schlag zurück zur Mitte hinter die Grundlinie
    const s = zSign(shot.side);
    this.moveTo(shot.side, shot.p[0] * 0.3, s * (HL + 1.3));
    this.anticipate(opp);
    const pw = (shot.lh?.power ?? 60) / 100;
    this.sound?.tennis?.('hit', shot.lh?.type === 'smash' ? 1 : 0.4 + pw * 0.5);
    if (shot.lh?.type === 'smash') this.showBig('SCHMETTERBALL!', 'strike', 900);
    for (let t = 0; t < ff && this.phase === 'rally'; t += STEP) {
      const e = step(b);
      if (e) this.onEvent(e);
    }
    this.showHint('');
    this.renderTurn();
    this.emit();
  }

  /** Gegner läuft schon während des Flugs dorthin, wo er den Ball schlagen wird – wenn er es schafft. */
  anticipate(side) {
    const hp = hitAfterBounce(this.ball, side);
    if (!hp) return;
    const pl = this.bySide(side);
    const need = hp.smash ? 'fh' : this.needFor(pl, hp.p);
    const tgt = this.standFor(pl, hp.p, need);
    const cur = this.pos[side];
    const d = Math.hypot(tgt.x - cur.x, tgt.z - cur.z);
    if (d > RUN * Math.max(0, hp.t - 0.15) + 0.4) {
      // zu weit weg: so weit wie möglich hinterher hechten
      this.rally.unreach = side;
      const k = Math.min(1, (RUN * hp.t) / Math.max(0.01, d));
      this.moveTo(side, cur.x + (tgt.x - cur.x) * k, cur.z + (tgt.z - cur.z) * k);
      return;
    }
    this.moveTo(side, tgt.x, tgt.z);
  }

  /** Vorhand oder Rückhand – je nachdem, auf welcher Seite des Platzes der Ball ankommt */
  needFor(pl, p) {
    const rel = p[0] * this.fhSign(pl);
    return rel > 0.5 ? 'fh' : rel < -0.5 ? 'bh' : 'any';
  }

  /** Standpunkt, damit der Ball neben dem Körper auf der Schlagseite ankommt */
  standFor(pl, p, need) {
    const fh = this.fhSign(pl);
    const s = zSign(pl.side);
    return { x: p[0] - fh * (need === 'bh' ? -REACH : REACH), z: p[2] + s * 0.35 };
  }

  openWindow(side) {
    const hp = hitPoint(this.ball, side);
    if (!hp) return;
    const pl = this.bySide(side);
    if (this.rally?.unreach === side) {
      if (!pl.cpu && pl.local) this.info('Nicht erreicht!');
      return;
    }
    const smash = !!hp.smash;
    const need = smash ? 'any' : this.needFor(pl, hp.p);
    // Hoher Ball für einen Spieler an diesem Bildschirm: lila Ring und kurze Zeitlupe
    const ring = smash && !pl.cpu && pl.local;
    this.win = { side, t: this.time + hp.t, p: hp.p, high: hp.high, need, done: false, smash, ring };
    const st = this.standFor(pl, hp.p, need === 'any' ? 'fh' : need);
    this.moveTo(side, st.x, st.z);
    if (pl.cpu) this.planCpu();
    else if (ring) this.info('Schmetterball-Chance! Fest schlagen!');
    else if (this.lastHit?.type === 'smash') this.info('Schmetterball kommt!');
  }

  planCpu() {
    const w = this.win;
    const c = this.cpu;
    // Schmetterbälle erreicht der CPU nur manchmal
    if (this.lastHit?.type === 'smash' && Math.random() > c.reach) { this.cpuHit = null; return; }
    const stroke = w.need === 'any' ? (Math.random() < 0.6 ? 'fh' : 'bh') : Math.random() < c.side ? w.need : (w.need === 'fh' ? 'bh' : 'fh');
    const smash = w.smash && Math.random() < c.smash;
    const power = smash ? rand(0.75, 0.95) : rand(c.power[0], c.power[1]);
    const dt = clamp(gauss() * c.sd, -WIN.max + 0.01, WIN.max - 0.01);
    this.cpuHit = { at: w.t + dt, stroke, power, dt };
  }

  onEvent(e) {
    const b = this.ball;
    const vy = Math.abs(b.v[1]);
    if (e.type === 'bounce') { this.sound?.tennis?.('bounce', Math.min(1, vy / 6)); this.view.mark(b.p); }
    else if (e.type === 'net') this.sound?.tennis?.('net', 0.6);
    else if (e.type === 'band') this.sound?.tennis?.('band', 0.5);
    if (this.phase !== 'rally') return;
    const r = this.rally;
    const hitter = r.hitter;
    const opp = this.other(hitter);
    if (e.type === 'net') { r.net = true; return; }
    if (e.type === 'bounce') {
      r.bounced++;
      if (r.bounced === 1) {
        const side = sideOfZ(b.p[2]);
        if (side !== opp) { if (r.serve) this.fault('Netz!'); else this.point(opp, 'Netz!', 'fault'); return; }
        if (r.serve && !inBox(b.p, opp, r.sx)) { this.fault('Aus!'); return; }
        if (!r.serve && !inCourt(b.p)) { this.point(opp, 'Aus!', 'fault'); return; }
        this.openWindow(opp);
        return;
      }
      // zweiter Aufsprung: nicht zurückgespielt
      this.point(hitter, r.serve ? 'Ass!' : 'Winner!', 'winner');
      return;
    }
    if (e.type === 'band') {
      if (r.bounced === 0) { if (r.serve) this.fault('Aus!'); else this.point(opp, 'Aus!', 'fault'); }
      else this.point(hitter, r.serve ? 'Ass!' : 'Winner!', 'winner');
    }
  }

  // ---------- Punkte ----------

  /** Spielstand nach einem Punkt für `side` */
  scoreAfter(side) {
    const i = this.players.findIndex((p) => p.side === side), j = 1 - i;
    const pts = this.players.map((p) => p.pts);
    const games = this.players.map((p) => p.games);
    pts[i]++;
    let game = -1, srv = this.srvIdx;
    if (pts[i] >= 4 && pts[i] - pts[j] >= 2) {
      games[i]++;
      pts[0] = pts[1] = 0;
      game = i;
      srv = 1 - srv;
    }
    return { pts, games, srv, game, over: games[i] >= this.needGames };
  }

  point(side, text, kind) {
    if (!this.isAuthority()) return; // entscheidet der andere Bildschirm
    const ev = { k: 'call', what: 'point', side, text, kind, ...this.scoreAfter(side) };
    this.send(ev);
    this.applyCall(ev);
  }

  fault(text) {
    if (!this.isAuthority()) return;
    let ev;
    if (this.serveNo === 1) ev = { k: 'call', what: 'fault', text };
    else {
      const side = this.receiver.side;
      ev = { k: 'call', what: 'point', side, text: 'Doppelfehler!', kind: 'fault', ...this.scoreAfter(side) };
    }
    this.send(ev);
    this.applyCall(ev);
  }

  applyCall(ev) {
    clearTimeout(this.nextTimer);
    this.phase = 'point';
    this.win = null;
    this.cpuHit = null;
    this.toss = null;
    const srv = this.server;
    if (ev.what === 'fault') {
      this.serveNo = 2;
      srv.faults++;
      this.showBig(ev.text === 'Netz!' ? 'Netz!' : 'Fehler!', 'gutter', 1200);
      this.lastText = 'Fehler – zweiter Aufschlag';
      this.info('Fehler – zweiter Aufschlag');
      this.sound?.jingle('turn');
      if (!srv.cpu && srv.local) this.onBuzz?.(srv.id, 'gutter');
      this.renderScore();
      this.emit();
      this.nextTimer = setTimeout(() => this.beginServe(), 1400);
      return;
    }
    const w = this.bySide(ev.side);
    const l = this.bySide(this.other(ev.side));
    if (ev.text === 'Doppelfehler!') srv.faults++;
    this.players.forEach((p, i) => { p.pts = ev.pts[i]; p.games = ev.games[i]; });
    this.srvIdx = ev.srv;
    this.serveNo = 1;
    w.won++;
    if (ev.kind === 'winner') { w.winners++; if (ev.text === 'Ass!') w.aces++; }
    const smash = ev.kind === 'winner' && this.lastHit?.type === 'smash' && this.lastHit.side === ev.side;
    const call = this.callText();
    const big = ev.game >= 0 ? `Spiel ${w.name}!` : smash ? 'SCHMETTERBALL!' : ev.text === 'Ass!' ? 'ASS!' : ev.text;
    this.lastText = ev.game >= 0 ? `Spiel ${w.name}` : `${ev.text} ${call}`;
    this.showBig(big, smash || ev.game >= 0 || ev.text === 'Ass!' ? 'strike' : ev.kind === 'winner' ? 'spare' : 'gutter', ev.game >= 0 ? 2200 : 1700);
    if (smash || ev.game >= 0 || ev.text === 'Ass!' || (ev.kind === 'winner' && this.rally?.hits >= 6)) this.view.cheer(smash || ev.game >= 0 ? 'cheer' : 'clap');
    this.info(ev.game >= 0 ? `Spiel ${w.name} · Spiele ${this.players[0].games} : ${this.players[1].games}` : `${ev.text} Punkt für ${w.name} · ${call}`);
    this.sound?.jingle(ev.kind === 'winner' ? (smash || ev.game >= 0 ? 'strike' : 'spare') : 'turn');
    if (!w.cpu && w.local) this.onBuzz?.(w.id, 'spare');
    if (!l.cpu && l.local) this.onBuzz?.(l.id, 'gutter');
    this.renderScore();
    this.emit();
    this.nextTimer = setTimeout(() => (ev.over ? this.gameOver() : this.beginServe()), ev.game >= 0 ? 2500 : smash ? 2100 : 1700);
  }

  /** Ansage des Spielstands, Aufschläger zuerst */
  callText() {
    const s = this.server, r = this.receiver;
    const a = s.pts, b = r.pts;
    if (a === 0 && b === 0) return `Spiele ${this.players[0].games} : ${this.players[1].games}`;
    if (a >= 3 && b >= 3) return a === b ? 'Einstand' : `Vorteil ${a > b ? s.name : r.name}`;
    return `${CALL[Math.min(3, a)]} : ${CALL[Math.min(3, b)]}`;
  }

  /** Punkteanzeige eines Spielers im laufenden Spiel */
  ptsLabel(p) {
    const o = this.players.find((q) => q !== p);
    if (p.pts >= 3 && o.pts >= 3) return p.pts > o.pts ? 'AD' : '40';
    return CALL[Math.min(3, p.pts)];
  }

  gameOver() {
    this.phase = 'over';
    const r = [...this.players].sort((a, b) => (a.gone - b.gone) || b.games - a.games || b.won - a.won);
    this.ranking = r.map((p) => ({ id: p.id, name: p.name, color: p.color, total: p.games, won: p.won, aces: p.aces, winners: p.winners, smashes: p.smashes, gone: p.gone, cpu: p.cpu }));
    this.showBig(`${r[0].name} gewinnt!`, 'strike', 2400);
    this.view.cheer('cheer');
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
      if (e.k === 'shot') this.applyShot(e, clamp(this.owd + (e.via === 'fb' ? 0.08 : 0), 0, 0.35) * speedFor(this.rally?.hits ?? 0));
      else if (e.k === 'toss') { const pl = this.bySide(e.side); if (pl) this.startToss(pl, e); }
      else if (e.k === 'catch') this.catchToss(true);
      else if (e.k === 'call') this.applyCall(e);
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
      kind: 'tennis',
      phase: this.phase,
      turn: null,
      target: this.bestOf,
      server: srv ? { id: srv.id, name: srv.name } : null,
      serveNo: this.serveNo,
      toss: this.phase === 'toss',
      waiting: this.win && !this.win.done ? this.bySide(this.win.side)?.id : null,
      players: this.players.map((p) => ({ id: p.id, name: p.name, color: p.color, total: p.games, pts: this.ptsLabel(p), cpu: p.cpu, hand: p.hand })),
      call: this.players.length ? this.callText() : '',
      lastHit: this.lastHit,
      lastText: this.lastText,
    };
  }

  // ---------- Anzeige ----------

  renderScore() {
    const srv = this.phase === 'over' ? null : this.server;
    this.hud.scoreboard.innerHTML = `<div class="pp-board tn-board">${this.players.map((p) => `
      <div class="pp-row ${p === srv ? 'srv' : ''}"><span class="dot" style="background:${p.color}"></span>
      <span class="nm">${esc(p.name)}</span><span class="srv-ball" title="Aufschlag"></span><b class="tn-games">${p.games}</b><b class="tn-pts">${this.ptsLabel(p)}</b></div>`).join('')}
      <div class="pp-foot">${this.bestOf === 1 ? 'Ein Spiel' : `Best of ${this.bestOf} Spiele`} · ${esc(this.callText())}</div></div>`;
    this.view.setBoard({
      players: this.players.map((p) => ({ name: p.name, color: p.color, games: p.games, pts: this.ptsLabel(p), srv: p === srv })),
      call: this.callText(),
      serveNo: this.serveNo,
    });
  }

  renderTurn() {
    const p = this.server;
    if (!p) return;
    this.hud.turn.innerHTML = `<span class="avatar" style="--c:${p.color}">${esc((p.name.trim()[0] || '?').toUpperCase())}</span>
      <div><div class="who">${esc(p.name)}</div><div class="sub">${this.serveNo === 2 ? '2. Aufschlag' : 'hat Aufschlag'}</div></div>`;
  }

  // ---------- Schleife ----------

  loop(ts) {
    requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, (ts - (this.last || ts)) / 1000);
    this.last = ts;
    if (!this.active) return;
    const w = this.win;
    const slowTarget = w && w.ring && !w.done && this.phase === 'rally' && Math.abs(this.time - w.t) < SLOWMO_SPAN ? SLOWMO : 1;
    this.slow += (slowTarget - this.slow) * (1 - Math.exp(-dt * (slowTarget < 1 ? 14 : 6)));
    this.acc += dt * this.rate;
    while (this.acc >= STEP) {
      this.acc -= STEP;
      this.time += STEP;
      if (this.phase === 'rally' || this.phase === 'point' || this.phase === 'over') {
        const e = step(this.ball);
        if (e) this.onEvent(e);
      } else if (this.phase === 'toss') this.tickToss();
      if (this.phase === 'rally') this.tick();
    }
    if (this.phase === 'serve') this.holdServeBall();
    if (this.phase === 'serve' && this.cpuServeAt !== null && this.time >= this.cpuServeAt) this.startToss(this.server);
    let ready = 0;
    const srv = this.players.length ? this.server : null;
    if (this.win && !this.win.done && !this.bySide(this.win.side)?.cpu && this.bySide(this.win.side)?.local) ready = clamp(1 - Math.abs(this.time - this.win.t) / 0.45, 0, 1);
    if (this.phase === 'toss' && this.toss && srv && !srv.cpu && srv.local) ready = clamp(1 - Math.abs(this.time - this.toss.ideal) / 0.3, 0, 1);
    // Für die Ausholbewegung der Figuren: wann der nächste Schlag ansteht (echte Sekunden)
    let prep = null;
    if (this.win && !this.win.done && this.phase === 'rally') {
      const pl = this.bySide(this.win.side);
      const at = pl?.cpu && this.cpuHit ? this.cpuHit.at : this.win.t;
      prep = { side: this.win.side, in: (at - this.time) / Math.max(0.05, this.rate), p: this.win.p, stroke: this.win.smash ? 'smash' : pl?.cpu && this.cpuHit ? this.cpuHit.stroke : this.win.need === 'any' ? null : this.win.need };
    }
    this.view.update(dt, {
      ball: this.ball,
      ballVisible: this.phase !== 'idle',
      inFlight: this.phase === 'rally',
      ready,
      smash: !!(w && w.ring && !w.done && this.phase === 'rally'),
      prep,
      serveSide: this.phase === 'serve' ? srv?.side : null,
      tossSide: this.phase === 'toss' ? srv?.side : null,
    });
    document.body.classList.toggle('pp-slowmo', this.slow < 0.7);
  }

  tickToss() {
    step(this.ball);
    const tz = this.toss;
    const srv = this.server;
    if (!tz) return;
    if (srv.cpu && this.time >= tz.cpuAt) {
      this.view.swing(srv.side, 'serve', tz.cpuPower);
      this.serveHit(srv, tz.cpuPower, this.time - tz.ideal);
      return;
    }
    if (this.ball.v[1] < 0 && this.ball.p[1] < 1.35 && (srv.local || srv.cpu)) this.catchToss();
  }

  tick() {
    const c = this.cpuHit;
    if (c && this.time >= c.at && this.win && !this.win.done) {
      const pl = this.bySide(this.win.side);
      this.view.swing(pl.side, this.win.smash ? 'smash' : c.stroke, c.power);
      this.hit(pl, c.stroke, c.power, c.dt);
      return;
    }
    if (this.win && !this.win.done && this.time > this.win.t + WIN.max) {
      this.win.done = true; // verpasst – der Ball fliegt weiter, Punkt gibt es beim zweiten Aufsprung
      const pl = this.bySide(this.win.side);
      if (!pl.cpu && pl.local) this.info('Verpasst!');
    }
  }

  holdServeBall() {
    const srv = this.server;
    const hp = this.view.handPos(srv.side);
    // Ball vor dem Aufschlag ein paar Mal auftippen lassen
    const t = this.time - this.serveSince;
    const k = Math.abs(Math.cos(t * 3.2));
    const y = t < (2 * Math.PI) / 3.2 ? 0.04 + (hp.y - 0.04) * (1 - (1 - k) * (1 - k)) : hp.y;
    this.ball.p = [hp.x, y, hp.z];
    this.ball.v = [0, 0, 0];
  }
}
