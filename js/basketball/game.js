// Spielablauf Basketball: 5 Positionen, je 5 Bälle. Jeder Treffer zählt einen Punkt (höchstens 25).
// Mehrere Spieler wechseln sich pro Position ab: alle werfen ihre 5 Bälle von Position 1, dann Position 2 usw.
//
// Online rechnet der Bildschirm des Werfers den Wurf und schickt Abwurfpunkt und Geschwindigkeit (sync.publish),
// die anderen rechnen dieselbe Flugbahn nach. Das Ergebnis (Treffer ja/nein) kommt zuverlässig über sync.roll.
import { HoopScene } from './scene.js';
import { BallSim, solveShot, idealPower, SPOTS, BALLS_PER_SPOT, HOOP, ASSIST } from './sim.js';
import { dirText } from '../format.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const r3 = (v) => Math.round(v * 1000) / 1000;
const TOTAL = SPOTS.length * BALLS_PER_SPOT;
const METER_PERIOD = 1.5; // s für einmal hoch und runter (Maus/Taste)

export class HoopsGame {
  constructor({ container, hud, sound, onState, onBuzz }) {
    this.hud = hud;
    this.sound = sound;
    this.onState = onState;
    this.onBuzz = onBuzz;
    this.view = new HoopScene(container);
    this.sim = new BallSim();
    this.players = [];
    this.phase = 'idle';
    this.sync = null;
    this.pending = new Map();
    this.hold = 'ready';
    this.charge = null; // Maus/Taste: { t0 }
    this.armK = 0;
    this.rel = 0;
    this.reload = 1;
    this.buildMeter();
    this.last = 0;
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  get kind() { return 'basketball'; }
  get cur() { return this.players[this.turn]; }
  get isRemote() { return !!this.cur && this.cur.local === false; }

  setActive(on) {
    this.active = on;
    this.view.setActive(on);
    this.meter.classList.toggle('hidden', !on || this.phase === 'idle');
  }

  /** Kraftanzeige am rechten Rand: Zielzone und letzter Wurf */
  buildMeter() {
    const m = document.createElement('div');
    m.className = 'shot-meter hidden';
    m.innerHTML = '<div class="sm-track"><span class="sm-zone"></span><span class="sm-good"></span><span class="sm-mark"></span><span class="sm-live"></span></div><div class="sm-lbl">Kraft</div>';
    this.hud.root.appendChild(m);
    this.meter = m;
  }

  renderMeter() {
    const m = this.meter;
    const ideal = this.cur ? idealPower(this.spot) : 0.5;
    // Perfekte Zone (Swish) und Zone, in der der Ball meist noch reinfällt
    m.querySelector('.sm-zone').style.cssText = `bottom:${(ideal + ASSIST.ok[0]) * 100}%;height:${(ASSIST.ok[1] - ASSIST.ok[0]) * 100}%`;
    m.querySelector('.sm-good').style.cssText = `bottom:${(ideal - ASSIST.good) * 100}%;height:${ASSIST.good * 200}%`;
    const mark = m.querySelector('.sm-mark');
    mark.style.bottom = `${clamp(this.lastPower ?? -1, 0, 1) * 100}%`;
    mark.classList.toggle('hidden', this.lastPower === undefined || this.lastPower === null);
  }

  /**
   * players: [{ id, name, color, guest?, local? }]
   * opts: { sync: { publish(msg, important), roll(pid, i, k, data) } | null }
   */
  start(players, opts = {}) {
    this.sync = opts.sync || null;
    this.pending.clear();
    this.players = players.map((p) => ({ id: p.id, name: p.name, color: p.color, guest: !!p.guest, local: p.local !== false, gone: false, shots: [], swishes: 0, streak: 0, best: 0 }));
    this.turn = 0;
    this.spot = 0;
    this.lastPower = null;
    clearTimeout(this.nextTimer);
    this.hud.root.classList.remove('hidden');
    this.hud.root.classList.add('hb');
    this.hud.info.classList.add('hidden');
    this.meter.classList.remove('hidden');
    this.view.resetRacks();
    this.view.setPlayers(this.players, this.cur.id);
    this.view.goSpot(0, false);
    this.view.camLook = null;
    this.beginTurn();
  }

  stop() {
    clearTimeout(this.nextTimer);
    this.phase = 'idle';
    this.sync = null;
    this.charge = null;
    this.hud.root.classList.remove('hb');
    this.meter.classList.add('hidden');
  }

  updatePlayer(id, data) {
    const p = this.players.find((q) => q.id === id);
    if (p) { Object.assign(p, data); this.renderScoreboard(); }
  }

  made(p) { return p.shots.reduce((a, b) => a + b, 0); }
  /** Wurf-Nummer (0..24) des Spielers; daraus Position und Ball */
  ballIdx(p) { return p.shots.length - this.spot * BALLS_PER_SPOT; }

  beginTurn() {
    const p = this.cur;
    this.phase = 'aim';
    this.hold = 'reload';
    this.reload = 0;
    this.rel = 0;
    this.armK = 0;
    this.charge = null;
    this.swinging = false;
    this.shot = null;
    this.remoteShot = null;
    this.sim.reset();
    this.view.setPlayers(this.players, p.id);
    this.view.setRack(this.spot, BALLS_PER_SPOT - this.ballIdx(p) - 1);
    const where = p.local ? '' : ' · anderer Bildschirm';
    this.hud.turn.innerHTML = `<span class="avatar" style="--c:${p.color}">${esc((p.name.trim()[0] || '?').toUpperCase())}</span>
      <div><div class="who">${esc(p.name)}</div><div class="sub">Position ${this.spot + 1}/5 · ${SPOTS[this.spot].name} · Ball ${this.ballIdx(p) + 1}/5${where}</div></div>`;
    this.view.setBoard({ made: this.made(p), ball: this.ballIdx(p), spot: this.spot + 1 });
    this.showHint();
    this.renderScoreboard();
    this.renderMeter();
    if (p.local && this.ballIdx(p) === 0) this.onBuzz?.(p.id, 'turn');
    if (this.ballIdx(p) === 0) this.sound?.jingle('turn');
    this.emit();
    const key = `${p.id}:${p.shots.length}`;
    if (!p.local && this.pending.has(key)) {
      const d = this.pending.get(key);
      this.pending.delete(key);
      this.remoteRoll(p.id, p.shots.length, d);
    }
  }

  showHint(text) {
    const p = this.cur;
    this.hud.hint.textContent = text ?? (!p ? '' : !p.local
      ? `${p.name} wirft an einem anderen Bildschirm.`
      : p.guest
        ? 'Ohne Handy: Maustaste oder Leertaste gedrückt halten und loslassen, wenn die Kraft im grünen Bereich ist.'
        : 'Handy flach in die Hand, oben zum Bildschirm. Knopf halten, Hand nach hinten anwinkeln, dann nach vorne-oben schnippen und loslassen.');
    this.hud.hint.classList.toggle('hidden', !this.hud.hint.textContent);
  }

  emit() { this.onState?.(); }

  publicState() {
    const p = this.cur;
    return {
      kind: 'basketball',
      phase: this.phase,
      turn: p ? { playerId: p.id, name: p.name, color: p.color, spot: this.spot + 1, ball: Math.min(BALLS_PER_SPOT, this.ballIdx(p) + 1), local: p.local } : null,
      players: this.players.map((q) => ({ id: q.id, name: q.name, color: q.color, total: this.made(q) })),
      ideal: Math.round(idealPower(this.spot) * 100),
      lastText: this.lastText || '',
    };
  }

  // ---------- Eingaben (Handy: wie Bowling; Maus/Taste: Kraftanzeige) ----------

  nudge() {}

  canShoot() { return this.phase === 'aim' && !this.isRemote && this.hold !== 'reload' && !this.view.walking; }

  swingStart() {
    if (!this.canShoot()) return;
    this.swinging = true;
    this.hud.hint.classList.add('hidden');
  }

  /** Ausholen am Handy (Grad, + = nach hinten): hebt den Ball */
  arm(deg) {
    if (this.phase !== 'aim' || this.isRemote) return;
    this.armK = clamp(deg / 55, 0, 1);
  }

  swingCancel(reason) {
    if (this.isRemote) return;
    this.swinging = false;
    this.armK = 0;
    if (this.phase === 'aim') this.showHint(reason === 'weak' ? 'Zu schwach – kräftiger nach vorne-oben schnippen und dabei loslassen!' : undefined);
  }

  /** Maus/Taste: Kraft lädt sich auf und schwingt hin und her */
  chargeStart() {
    if (!this.canShoot() || this.charge) return false;
    this.charge = { t0: performance.now() };
    this.hud.hint.classList.add('hidden');
    return true;
  }
  chargePower() {
    if (!this.charge) return 0;
    const t = (performance.now() - this.charge.t0) / 1000 / METER_PERIOD;
    const u = t % 1;
    return u < 0.5 ? u * 2 : 2 - u * 2;
  }
  chargeRelease() {
    if (!this.charge) return null;
    const power = this.chargePower();
    this.charge = null;
    return this.throwBall({ power, dir: 0, sens: 'mid', local: true });
  }

  throwBall({ power, dir = 0, sens = 'mid' }) {
    if (!this.canShoot()) return false;
    const p = this.cur;
    this.swinging = false;
    power = clamp(Number(power) || 0, 0, 1);
    dir = clamp(Number(dir) || 0, -20, 20);
    // Ball steigt zum Abwurfpunkt (kurz), dann fliegt er
    this.hold = 'charge';
    this.armK = 1;
    const from = this.view.releasePoint();
    const sol = solveShot(from, { power, dir, sens, spot: this.spot });
    const msg = { t: 'hshot', pid: p.id, n: p.shots.length, p: [r3(from.x), r3(from.y), r3(from.z)], v: sol.v.map(r3), pw: r3(power), d: r3(dir) };
    this.launch(msg);
    this.sync?.publish(msg, true);
    this.onBuzz?.(p.id, 'release');
    const ideal = idealPower(this.spot);
    const pct = Math.round(power * 100);
    const off = power - ideal;
    const verdict = Math.abs(off) <= ASSIST.good ? 'perfekt' : off < 0 ? 'zu schwach' : 'zu stark';
    this.infoText = `Kraft ${pct} % (${verdict}) · ${dirText(dir)}`;
    this.hud.info.textContent = this.infoText;
    this.hud.info.classList.remove('hidden');
    this.emit();
    return { kmh: Math.round(Math.hypot(...sol.v) * 3.6), power: pct, ideal: Math.round(ideal * 100), verdict, dir, spin: 0 };
  }

  /** Wurf starten (eigener oder von einem anderen Bildschirm) */
  launch(m) {
    this.shot = { pid: m.pid, n: m.n, power: m.pw, dir: m.d };
    this.lastPower = m.pw;
    this.renderMeter();
    this.sim.launch(m.p, m.v);
    this.phase = 'flight';
    this.hold = 'release';
    this.rel = 0;
    this.sound?.hoops?.('throw', 0.5);
  }

  // ---------- Online ----------

  publishLive(t) {
    const p = this.cur;
    if (!this.sync || !p?.local || this.phase !== 'aim') return;
    if (t - (this.lastArmSend || 0) < 90) return;
    const a = Math.round((this.charge ? this.chargePower() : this.armK) * 100);
    if (a === this.lastArm && t - (this.lastArmSend || 0) < 1000) return;
    this.lastArmSend = t;
    this.lastArm = a;
    this.sync.publish({ t: 'harm', pid: p.id, n: p.shots.length, a });
  }

  remoteMessage(m) {
    const p = this.cur;
    if (!p || p.local || !m || m.pid !== p.id || m.n !== p.shots.length) return;
    if (m.t === 'harm' && this.phase === 'aim') { this.remoteArm = clamp(Number(m.a) / 100, 0, 1); return; }
    if (m.t === 'hshot' && this.phase === 'aim' && Array.isArray(m.p) && Array.isArray(m.v)) {
      this.hud.hint.classList.add('hidden');
      this.launch({ pid: m.pid, n: m.n, p: m.p.map(Number), v: m.v.map(Number), pw: Number(m.pw) || 0, d: Number(m.d) || 0 });
    }
  }

  /** Ergebnis eines Wurfs von einem anderen Bildschirm */
  remoteRoll(pid, i, data) {
    const p = this.players.find((q) => q.id === pid);
    if (!p || p.local || p.shots.length > i) return;
    if (this.cur !== p || p.shots.length !== i || (this.phase !== 'aim' && this.phase !== 'flight')) {
      this.pending.set(`${pid}:${i}`, data);
      return;
    }
    const res = { made: Number(data?.k) > 0, swish: !!data?.s?.sw, bank: !!data?.s?.b };
    if (this.phase === 'flight' && this.sim.active && !this.sim.decided) { this.remoteResult = res; return; }
    this.finishShot(res);
  }

  setGone(map) {
    let changed = false;
    for (const p of this.players) if (map[p.id] && !p.gone) { p.gone = true; changed = true; }
    if (!changed) return;
    this.renderScoreboard();
    if (this.cur?.gone && (this.phase === 'aim' || (this.phase === 'flight' && !this.cur.local))) this.nextShooter(true);
  }

  // ---------- Ablauf ----------

  loop(t) {
    if (this.active === false) { this.last = t; requestAnimationFrame(this.loop); return; }
    const dt = Math.min(0.05, (t - (this.last || t)) / 1000);
    this.last = t;
    if (this.phase === 'aim' && this.hold === 'reload' && !this.view.walking) {
      this.reload = Math.min(1, this.reload + dt / 0.45);
      if (this.reload >= 1) { this.hold = 'ready'; this.emit(); }
    }
    if (this.phase === 'flight' || this.phase === 'result') {
      this.rel += dt;
      this.sim.update(dt);
      for (const e of this.sim.events.splice(0)) this.onSimEvent(e);
      if (this.phase === 'flight' && this.sim.decided) {
        if (this.cur.local) this.finishShot({ made: this.sim.made, swish: this.sim.made && !this.sim.touchedBeforeMake, bank: this.sim.boardBeforeMake });
        else if (this.remoteResult) { const r = this.remoteResult; this.remoteResult = null; this.finishShot(r); }
      }
    }
    // Ausholen: Handy-Winkel, Maus-Kraftanzeige oder Live-Daten vom Werfer-Bildschirm
    let k = this.armK;
    if (this.charge) {
      const pw = this.chargePower();
      k = Math.min(1, (performance.now() - this.charge.t0) / 250);
      this.meter.querySelector('.sm-live').style.bottom = `${pw * 100}%`;
    }
    if (this.isRemote && this.phase === 'aim') k = this.remoteArm || 0;
    this.meter.classList.toggle('charging', !!this.charge);
    let hold = this.hold;
    if (hold === 'ready' && k > 0.01) hold = 'charge';
    if (this.phase === 'result' && this.rel > 1.2) hold = 'empty';
    this.publishLive(t);
    this.view.update(dt, { hold, k, rel: this.rel, reload: this.reload, sim: this.sim.active ? this.sim : null });
    requestAnimationFrame(this.loop);
  }

  onSimEvent(e) {
    this.view.onEvent(e);
    const s = this.sound;
    if (e.k === 'made') s?.hoops?.(e.swish ? 'swish' : 'net', 0.8);
    else if (e.k === 'rim') s?.hoops?.('rim', Math.min(1, e.s / 4));
    else if (e.k === 'board') s?.hoops?.('board', Math.min(1, e.s / 5));
    else if (e.k === 'bounce') s?.hoops?.('bounce', Math.min(1, e.s / 6));
    else if (e.k === 'pole') s?.hoops?.('board', Math.min(1, e.s / 6));
  }

  /** res: { made, swish, bank } */
  finishShot(res) {
    if (this.phase !== 'flight' && this.phase !== 'aim') return;
    const p = this.cur;
    const i = p.shots.length;
    if (p.local && this.sync) this.sync.roll(p.id, i, res.made ? 1 : 0, { sw: res.swish ? 1 : 0, b: res.bank ? 1 : 0 });
    p.shots.push(res.made ? 1 : 0);
    if (res.made) { p.streak++; p.best = Math.max(p.best, p.streak); if (res.swish) p.swishes++; } else p.streak = 0;
    this.phase = 'result';
    if (!this.sim.active) this.rel = 0.6;
    const rack = this.ballIdx(p) === BALLS_PER_SPOT;
    const rackMade = rack ? p.shots.slice(-BALLS_PER_SPOT).reduce((a, b) => a + b, 0) : 0;
    let text, kind;
    if (res.made) {
      text = res.swish ? 'SWISH!' : res.bank ? 'Brett – drin!' : 'Treffer!';
      kind = res.swish ? 'strike' : 'spare';
      if (rack && rackMade === BALLS_PER_SPOT) text = 'PERFEKT! 5 von 5';
      else if (p.streak >= 3) text = `${text.replace('!', '')} · ${p.streak} in Folge!`;
      this.view.cheer(res.swish || p.streak >= 3 ? 'cheer' : 'clap');
      this.sound?.jingle(rack && rackMade === BALLS_PER_SPOT ? 'strike' : res.swish ? 'spare' : 'join');
    } else {
      const sh = this.shot;
      const off = sh ? sh.power - idealPower(this.spot) : 0;
      const touched = this.sim.rimHits + this.sim.boardHits > 0;
      text = !sh ? 'Daneben' : !touched ? (off < 0 ? 'Zu kurz – Airball!' : 'Zu weit!') : Math.abs(sh.dir) > 4 && Math.abs(off) < 0.06 ? (sh.dir < 0 ? 'Links vorbei' : 'Rechts vorbei') : off < 0 ? 'Ring – zu kurz' : 'Ring – zu lang';
      kind = 'gutter';
      this.view.sad();
    }
    this.lastText = text;
    this.showBig(text, kind);
    if (p.local) this.onBuzz?.(p.id, res.made ? (res.swish ? 'strike' : 'spare') : 'result');
    this.view.setBoard({ made: this.made(p), ball: this.ballIdx(p), spot: this.spot + 1 });
    this.renderScoreboard();
    this.emit();
    clearTimeout(this.nextTimer);
    this.nextTimer = setTimeout(() => this.afterShot(), res.made ? 1700 : 1500);
  }

  afterShot() {
    const p = this.cur;
    this.hud.info.classList.add('hidden');
    // geworfenen Ball liegen lassen
    if (this.sim.active) {
      this.view.addLoose(this.view.ball.position, this.sim.v);
      this.sim.reset();
    }
    if (this.ballIdx(p) < BALLS_PER_SPOT && !p.gone) { this.beginTurn(); return; }
    this.nextShooter();
  }

  /** Nächster Werfer an dieser Position, sonst nächste Position */
  nextShooter(skipCur = false) {
    clearTimeout(this.nextTimer);
    if (skipCur) this.sim.reset();
    for (let idx = this.turn + 1; idx < this.players.length; idx++) {
      const q = this.players[idx];
      if (!q.gone && this.ballIdx(q) < BALLS_PER_SPOT) { this.turn = idx; this.beginTurn(); return; }
    }
    // nächste Position: wieder beim ersten Spieler, der noch dabei ist
    const first = this.players.findIndex((q) => !q.gone);
    if (this.spot < SPOTS.length - 1 && first >= 0) {
      this.spot++;
      this.turn = first;
      this.view.clearLoose();
      this.view.goSpot(this.spot, true);
      this.showBig(`Position ${this.spot + 1}: ${SPOTS[this.spot].name}`, '', 1500);
      this.beginTurn();
      return;
    }
    this.gameOver();
  }

  showBig(text, kind, ms = 1700) {
    const el = this.hud.big;
    el.textContent = text;
    el.className = 'big show ' + (kind || '');
    clearTimeout(this.bigTimer);
    this.bigTimer = setTimeout(() => { el.className = 'big'; }, ms);
  }

  gameOver() {
    this.phase = 'over';
    this.hold = 'empty';
    const ranking = [...this.players].sort((a, b) => this.made(b) - this.made(a) || b.swishes - a.swishes);
    this.ranking = ranking.map((p) => ({ id: p.id, name: p.name, color: p.color, total: this.made(p), gone: p.gone, swishes: p.swishes }));
    this.sound?.jingle('win');
    this.view.cheer('cheer');
    this.renderScoreboard();
    this.emit();
  }

  // ---------- Anzeige ----------

  renderScoreboard() {
    const rows = this.players.map((p, pi) => {
      const active = pi === this.turn && this.phase !== 'over';
      const spots = SPOTS.map((_, si) => {
        const dots = Array.from({ length: BALLS_PER_SPOT }, (__, bi) => {
          const v = p.shots[si * BALLS_PER_SPOT + bi];
          return `<i class="${v === 1 ? 'in' : v === 0 ? 'out' : ''}"></i>`;
        }).join('');
        return `<span class="hb-spot ${active && si === this.spot ? 'cur' : ''}">${dots}</span>`;
      }).join('');
      return `<div class="hb-row ${active ? 'active' : ''} ${p.gone ? 'gone' : ''}"><span class="dot" style="background:${p.color}"></span><span class="nm">${esc(p.name)}</span>${spots}<b>${this.made(p)}</b></div>`;
    }).join('');
    this.hud.scoreboard.innerHTML = `<div class="hb-board">${rows}<div class="hb-foot">5 Positionen · je 5 Bälle · höchstens ${TOTAL} Treffer</div></div>`;
  }
}

export { HOOP };
