// Spielablauf Bowling: Spieler, Frames, Würfe, Anzeige.
//
// Lokal rechnet dieser Bildschirm alles. Online rechnet nur der Bildschirm des Spielers am Zug
// die Physik und schickt das Live-Bild (sync.publish) und das Ergebnis (sync.roll) an die anderen.
// Alle Bildschirme zählen danach mit derselben Logik weiter, deshalb bleibt der Stand gleich.
import { LanePhysics } from './physics.js';
import { LaneScene } from './scene.js';
import { buildFrames, status, totalScore } from './score.js';
import { dirText, spinText, ballDeflection, SENS } from '../format.js';

const AIM = { maxX: 0.42, stepX: 0.012, maxAngle: 3.2, stepAngle: 0.08 };
const MAX_BALL_ANGLE = 8;
const AIM_SEND_MS = 80;
const FRAME_SEND_MS = 33;
const REMOTE_DELAY = 0.12; // s Puffer für gleichmäßiges Abspielen fremder Würfe
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function powerToSpeed(power) {
  return 4.8 + power * 5.2; // m/s
}

export class BowlingGame {
  /**
   * hud: { root, scoreboard, turn, hint, big, info }
   * callbacks: onState(), onBuzz(playerId, kind), sound
   */
  constructor({ container, hud, sound, onState, onBuzz }) {
    this.hud = hud;
    this.sound = sound;
    this.onState = onState;
    this.onBuzz = onBuzz;
    this.phys = new LanePhysics();
    this.view = new LaneScene(container);
    this.impacts = [];
    this.phys.onImpact = (s, kind) => {
      this.sound?.hit(s, kind);
      if (this.sync && !this.isRemote) this.impacts.push([Math.round(s * 100) / 100, kind]);
      if (kind === 'ball' && this.cur && !this.buzzedHit) { this.buzzedHit = true; this.onBuzz?.(this.cur.id, 'hit'); }
    };
    this.players = [];
    this.frames = 10;
    this.sync = null;
    this.pending = new Map();
    this.phase = 'idle';
    this.aim = { x: 0, angle: 0 };
    this.last = 0;
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  get cur() { return this.players[this.turn]; }
  get kind() { return 'bowling'; }

  /** Nur das aktive Spiel zeichnet (das andere Spiel hat eine eigene Zeichenfläche). */
  setActive(on) {
    this.active = on;
    this.view.setActive(on);
  }
  /** Wirft gerade jemand an einem anderen Bildschirm? */
  get isRemote() { return !!this.cur && this.cur.local === false; }

  /**
   * players: [{ id, name, color, guest?, local? }]  (local === false: spielt an einem anderen Bildschirm)
   * opts: { frames: 10 | 5, sync: { publish(msg), roll(pid, i, k, data) } | null }
   */
  start(players, opts = {}) {
    this.frames = opts.frames === 5 ? 5 : 10;
    this.sync = opts.sync || null;
    this.pending.clear();
    this.players = players.map((p) => ({ id: p.id, name: p.name, color: p.color, guest: !!p.guest, ball: p.ball || 'classic', local: p.local !== false, gone: false, rolls: [], aim: { x: 0, angle: 0 } }));
    this.turn = 0;
    clearTimeout(this.nextTimer);
    this.phys.rackFull();
    this.hud.root.classList.remove('hidden');
    this.beginTurn(true);
  }

  stop() {
    clearTimeout(this.nextTimer);
    this.phase = 'idle';
    this.sync = null;
  }

  st(p) { return status(p.rolls, this.frames); }

  /** Spieler nachträglich umbenennen/umfärben (z. B. wenn ein Handy neu verbindet). */
  updatePlayer(id, data) {
    const p = this.players.find((q) => q.id === id);
    if (p) { Object.assign(p, data); this.renderScoreboard(); }
  }

  beginTurn(fullRack) {
    const p = this.cur;
    if (fullRack) this.phys.rackFull();
    this.phys.holdBall(p.aim.x);
    this.aim = { ...p.aim };
    this.view.setPlayer(p.color, p.ball, p);
    this.view.armTarget = 0;
    this.phase = 'aim';
    this.swinging = false;
    this.buzzedHit = false;
    this.remoteBuf = [];
    this.remoteClock = null;
    this.impacts = [];
    const st = this.st(p);
    const where = p.local ? '' : ' · anderer Bildschirm';
    this.hud.turn.innerHTML = `<span class="avatar" style="--c:${p.color}">${esc((p.name.trim()[0] || '?').toUpperCase())}</span>
      <div><div class="who">${esc(p.name)}</div><div class="sub">Frame ${st.frame + 1} · ${st.ball + 1}. Wurf${where}</div></div>`;
    this.showHint();
    this.renderScoreboard();
    if (p.local) this.onBuzz?.(p.id, 'turn');
    this.sound?.jingle('turn');
    this.emit();
    // Ergebnis kam schon an, bevor wir so weit waren
    const key = `${p.id}:${p.rolls.length}`;
    if (!p.local && this.pending.has(key)) {
      const d = this.pending.get(key);
      this.pending.delete(key);
      this.remoteRoll(p.id, p.rolls.length, d);
    }
  }

  showHint(text) {
    const p = this.cur;
    this.hud.hint.textContent = text ?? (!p ? '' : !p.local
      ? `${p.name} ist dran und wirft an einem anderen Bildschirm.`
      : p.guest
        ? 'Ohne Handy: Maus/Finger drücken, nach unten ziehen, gerade nach oben schnippen, loslassen. Pfeiltasten: Position, A/D: Richtung.'
        : 'Handy Richtung Bildschirm halten, Knopf drücken, ausholen, gerade nach vorne schwingen, loslassen. Schräg schwingen = schräger Wurf, Unterarm drehen = Drall.');
    this.hud.hint.classList.toggle('hidden', !this.hud.hint.textContent);
  }

  emit() { this.onState?.(); }

  /** Zustand für die Handys */
  publicState() {
    const p = this.cur;
    const st = p ? this.st(p) : null;
    return {
      phase: this.phase,
      turn: p ? { playerId: p.id, name: p.name, color: p.color, frame: st.frame + 1, ball: st.ball + 1, local: p.local } : null,
      players: this.players.map((q) => ({ id: q.id, name: q.name, color: q.color, total: totalScore(q.rolls, this.frames) })),
      aim: this.aim,
      lastText: this.lastText || '',
    };
  }

  // ---------- Eingaben (nur für Spieler an diesem Bildschirm) ----------

  nudge(kind, dir) {
    if (this.phase !== 'aim' || this.isRemote) return;
    if (kind === 'x') this.aim.x = Math.max(-AIM.maxX, Math.min(AIM.maxX, this.aim.x + dir * AIM.stepX));
    if (kind === 'angle') this.aim.angle = Math.max(-AIM.maxAngle, Math.min(AIM.maxAngle, this.aim.angle + dir * AIM.stepAngle));
    this.cur.aim = { ...this.aim };
    this.phys.holdBall(this.aim.x);
  }

  swingStart() {
    if (this.phase !== 'aim' || this.isRemote) return;
    this.swinging = true;
    this.hud.hint.classList.add('hidden');
  }

  arm(deg) {
    if (this.phase === 'aim' && !this.isRemote) this.view.armTarget = Math.max(-100, Math.min(130, deg));
  }

  swingCancel(reason) {
    if (this.isRemote) return;
    this.swinging = false;
    this.view.armTarget = 0;
    if (this.phase === 'aim') this.showHint(reason === 'weak' ? 'Zu schwach – kräftiger nach vorne schwingen und dabei loslassen!' : undefined);
  }

  throwBall({ power, spin, dir, sens }) {
    if (this.phase !== 'aim' || this.isRemote) return false;
    this.swinging = false;
    const speed = powerToSpeed(Math.max(0, Math.min(1, power)));
    const s = Math.max(-1, Math.min(1, spin || 0));
    const d = Math.max(-20, Math.min(20, Number(dir) || 0));
    const angle = Math.max(-MAX_BALL_ANGLE, Math.min(MAX_BALL_ANGLE, this.aim.angle + ballDeflection(d, sens)));
    this.phys.launch({ x: this.aim.x, angle, speed, spin: s });
    this.phase = 'rolling';
    this.hud.hint.classList.add('hidden');
    const kmh = Math.round(speed * 3.6);
    this.infoText = `${kmh} km/h · ${dirText(d)} · ${spinText(s)} · ${(SENS[sens] || SENS.mid).label}`;
    this.hud.info.textContent = this.infoText;
    this.hud.info.classList.remove('hidden');
    this.onBuzz?.(this.cur.id, 'release');
    this.emit();
    return { kmh, spin: s, dir: d };
  }

  // ---------- Online: Live-Bild senden und empfangen ----------

  publishLive(t) {
    const p = this.cur;
    if (!this.sync || !p || !p.local || this.phase === 'idle' || this.phase === 'over') return;
    const n = p.rolls.length - (this.phase === 'result' ? 1 : 0);
    if (this.phase === 'aim') {
      if (t - (this.lastAimSend || 0) < AIM_SEND_MS) return;
      this.lastAimSend = t;
      const msg = { t: 'aim', pid: p.id, n, x: round3(this.aim.x), a: round3(this.aim.angle), arm: Math.round(this.view.armTarget), sw: !!this.swinging };
      const key = JSON.stringify(msg);
      if (key === this.lastAimKey && t - this.lastAimForce < 1000) return;
      this.lastAimKey = key;
      this.lastAimForce = t;
      this.sync.publish(msg);
      return;
    }
    if (t - (this.lastFrameSend || 0) < FRAME_SEND_MS) return;
    this.lastFrameSend = t;
    const snap = this.phys.snapshot();
    this.sync.publish({
      t: 'f', pid: p.id, n, tm: round3(this.phys.time), st: this.phys.state, d: this.phys.doneAt !== null ? 1 : 0,
      b: snap.b, p: snap.p, imp: this.impacts.splice(0), info: this.infoText || '',
    });
  }

  /** Nachricht vom Bildschirm des Werfers */
  remoteMessage(m) {
    const p = this.cur;
    if (!p || p.local || !m || m.pid !== p.id || m.n !== p.rolls.length) return;
    if (m.t === 'aim' && this.phase === 'aim') {
      this.aim = { x: Number(m.x) || 0, angle: Number(m.a) || 0 };
      this.phys.holdBall(this.aim.x);
      this.view.armTarget = Number(m.arm) || 0;
      if (m.sw && !this.swinging) this.hud.hint.classList.add('hidden');
      this.swinging = !!m.sw;
      return;
    }
    if (m.t === 'f') {
      if (this.phase === 'result') return; // gehört schon zum nächsten Wurf, wir zeigen noch das Ergebnis
      if (this.phase === 'aim') {
        this.phase = 'rolling';
        this.swinging = false;
        this.hud.hint.classList.add('hidden');
        this.infoText = m.info || '';
        this.hud.info.textContent = this.infoText;
        this.hud.info.classList.toggle('hidden', !this.infoText);
        this.emit();
      }
      if (this.phase !== 'rolling' && this.phase !== 'result') return;
      for (const [s, kind] of m.imp || []) this.sound?.hit(s, kind);
      const now = performance.now() / 1000;
      if (this.remoteClock === null || now - m.tm < this.remoteClock) this.remoteClock = now - m.tm; // kleinste Verzögerung merken
      this.remoteBuf.push(m);
      if (this.remoteBuf.length > 90) this.remoteBuf.splice(0, this.remoteBuf.length - 90);
    }
  }

  /** Fremden Wurf aus dem Puffer abspielen (zwischen zwei Bildern weich überblenden). */
  playRemote() {
    const buf = this.remoteBuf;
    if (!buf?.length || this.remoteClock === null) return;
    const t = performance.now() / 1000 - this.remoteClock - REMOTE_DELAY;
    let i = buf.findIndex((m) => m.tm > t);
    let a, b, k;
    if (i === -1) { a = b = buf[buf.length - 1]; k = 0; }
    else if (i === 0) { a = b = buf[0]; k = 0; }
    else { a = buf[i - 1]; b = buf[i]; k = Math.max(0, Math.min(1, (t - a.tm) / Math.max(1e-3, b.tm - a.tm))); }
    const lerpBody = (x, y) => (!x || !y ? x || y : lerpPose(x, y, k));
    const prev = this.phys.ball.position.clone();
    this.phys.applySnapshot({ b: lerpBody(a.b, b.b), p: a.p.map((pa, j) => (pa && b.p[j] ? lerpBody(pa, b.p[j]) : pa)) });
    this.phys.state = a.st;
    this.phys.doneAt = a.d ? 0 : null;
    // Geschwindigkeit schätzen (für das Rollgeräusch)
    const dt = Math.max(1e-3, this.lastDt || 0.016);
    this.phys.ball.velocity.set((this.phys.ball.position.x - prev.x) / dt, 0, (this.phys.ball.position.z - prev.z) / dt);
  }

  /** Ergebnis eines Wurfs von einem anderen Bildschirm (zuverlässig über Firebase). */
  remoteRoll(pid, i, data) {
    const p = this.players.find((q) => q.id === pid);
    if (!p || p.local || p.rolls.length > i) return;
    if (this.cur !== p || p.rolls.length !== i || (this.phase !== 'aim' && this.phase !== 'rolling')) {
      this.pending.set(`${pid}:${i}`, data);
      return;
    }
    if (data?.s) this.phys.applySnapshot(data.s);
    this.remoteBuf = [];
    this.finishRoll({ k: Number(data?.k) || 0, mask: data?.s?.u, gutter: !!data?.g, info: data?.info });
  }

  /** Spieler, deren Bildschirm das Spiel verlassen hat, werden übersprungen. */
  setGone(map) {
    let changed = false;
    for (const p of this.players) {
      const g = !!map[p.id];
      if (g && !p.gone) { p.gone = true; changed = true; }
    }
    if (!changed) return;
    this.renderScoreboard();
    const p = this.cur;
    if (p?.gone && (this.phase === 'aim' || (this.phase === 'rolling' && !p.local))) {
      this.hud.info.classList.add('hidden');
      this.nextPlayer();
    }
  }

  // ---------- Ablauf ----------

  loop(t) {
    if (this.active === false) { this.last = t; requestAnimationFrame(this.loop); return; }
    const dt = Math.min(0.05, (t - (this.last || t)) / 1000);
    this.last = t;
    this.lastDt = dt;
    if (this.phase === 'rolling' || this.phase === 'result') {
      if (this.isRemote) {
        this.playRemote();
      } else {
        const settled = this.phys.step(dt);
        if (settled && this.phase === 'rolling') this.finishRoll();
      }
      const b = this.phys.ball;
      const onLane = (this.phys.state === 'rolling' || this.phys.state === 'gutter') && b.position.y < 0.2;
      this.sound?.roll(Math.hypot(b.velocity.x, b.velocity.z), onLane);
    } else {
      this.sound?.roll(0);
    }
    this.publishLive(t);
    let mode = 'aim';
    if (this.phase === 'rolling') mode = this.phys.ballInPins || this.phys.doneAt !== null ? 'pins' : 'roll';
    if (this.phase === 'result' || this.phase === 'over') mode = 'pins';
    if (this.phase === 'idle') mode = 'aim';
    this.view.update(dt, { mode, aim: this.aim, phys: this.phys, swinging: this.swinging });
    requestAnimationFrame(this.loop);
  }

  /** remote: { k, mask, gutter, info } für Würfe von anderen Bildschirmen */
  finishRoll(remote) {
    this.phase = 'result';
    const p = this.cur;
    const before = this.st(p);
    let knocked, gutter, mask;
    if (remote) {
      knocked = Math.max(0, Math.min(before.standing, remote.k));
      gutter = remote.gutter;
      mask = remote.mask;
    } else {
      mask = this.phys.standingMask();
      knocked = Math.max(0, this.phys.startStanding - mask.reduce((a, b) => a + b, 0));
      gutter = this.phys.gutterBall;
      if (this.sync) this.sync.roll(p.id, p.rolls.length, knocked, { ...this.phys.snapshot(), u: mask }, gutter);
    }
    this.lastMask = mask;
    p.rolls.push(knocked);
    const after = this.st(p);

    let text, kind = null;
    if (knocked === 10 && before.standing === 10) { text = 'STRIKE!'; kind = 'strike'; }
    else if (before.standing < 10 && knocked === before.standing) { text = 'SPARE!'; kind = 'spare'; }
    else if (knocked === 0) { text = gutter ? 'Rinne!' : 'Daneben!'; kind = 'gutter'; }
    else if (knocked === 9 && before.ball === 0) text = '9 Pins – fast!';
    else text = knocked === 1 ? '1 Pin' : `${knocked} Pins`;
    this.lastText = text;
    this.showBig(text, kind);
    if (kind) this.sound?.jingle(kind);
    if (kind === 'strike' || kind === 'spare') this.view.celebrate?.(kind);
    if (p.local) this.onBuzz?.(p.id, kind || 'result');
    this.renderScoreboard();
    this.emit();

    clearTimeout(this.nextTimer);
    this.nextTimer = setTimeout(() => {
      this.hud.info.classList.add('hidden');
      const sameFrame = !after.done && after.frame === before.frame && !p.gone;
      if (sameFrame) {
        if (after.standing === 10) this.phys.rackFull(); else this.phys.sweep(this.lastMask);
        this.beginTurn(false);
        return;
      }
      this.nextPlayer();
    }, kind === 'strike' ? 2600 : 2000);
  }

  /** Nächster Spieler, der noch nicht fertig ist (ausgeschiedene werden übersprungen). */
  nextPlayer() {
    clearTimeout(this.nextTimer);
    for (let i = 1; i <= this.players.length; i++) {
      const idx = (this.turn + i) % this.players.length;
      const q = this.players[idx];
      if (!q.gone && !this.st(q).done) {
        this.turn = idx;
        this.beginTurn(true);
        return;
      }
    }
    this.gameOver();
  }

  showBig(text, kind) {
    const el = this.hud.big;
    el.textContent = text;
    el.className = 'big show ' + (kind || '');
    clearTimeout(this.bigTimer);
    this.bigTimer = setTimeout(() => { el.className = 'big'; }, 1800);
  }

  gameOver() {
    this.phase = 'over';
    const ranking = [...this.players].sort((a, b) => totalScore(b.rolls, this.frames) - totalScore(a.rolls, this.frames));
    this.ranking = ranking.map((p) => ({ id: p.id, name: p.name, color: p.color, total: totalScore(p.rolls, this.frames), gone: p.gone }));
    this.sound?.jingle('win');
    this.renderScoreboard();
    this.emit();
  }

  // ---------- Anzeigetafel ----------

  renderScoreboard() {
    const n = this.frames;
    this.view.setBoard?.(this.players, this.turn, n);
    const rows = this.players.map((p, pi) => {
      const frames = buildFrames(p.rolls, n);
      const st = this.st(p);
      const active = pi === this.turn && this.phase !== 'over';
      const cells = frames.map((fr, fi) => {
        const last = fi === n - 1;
        const boxesN = last ? 3 : 2;
        const marks = !last && fr.marks[0] === 'X' ? ['', 'X'] : fr.marks;
        const boxes = Array.from({ length: boxesN }, (_, k) => `<span class="m ${marks[k] === 'X' ? 'x' : marks[k] === '/' ? 's' : ''}">${marks[k] ?? ''}</span>`).join('');
        const cur = active && fi === st.frame ? ' cur' : '';
        return `<td class="f${last ? ' tenth' : ''}${cur}"><div class="marks">${boxes}</div><div class="sc">${fr.score ?? ''}</div></td>`;
      }).join('');
      return `<tr class="${active ? 'active' : ''}${p.gone ? ' gone' : ''}"><th><span class="dot" style="background:${p.color}"></span>${esc(p.name)}</th>${cells}<td class="tot">${totalScore(p.rolls, n)}</td></tr>`;
    }).join('');
    const head = `<tr class="head"><th></th>${Array.from({ length: n }, (_, i) => `<td class="fh">${i + 1}</td>`).join('')}<td class="fh">Σ</td></tr>`;
    this.hud.scoreboard.innerHTML = `<table class="${this.players.length > 4 ? 'compact' : ''}">${head}${rows}</table>`;
  }
}

function round3(v) { return Math.round(v * 1000) / 1000; }

function lerpPose(a, b, k) {
  const out = a.slice();
  for (let i = 0; i < 3; i++) out[i] = a[i] + (b[i] - a[i]) * k;
  // Quaternion: kürzesten Weg nehmen, linear mischen, normalisieren
  const dot = a[3] * b[3] + a[4] * b[4] + a[5] * b[5] + a[6] * b[6];
  const s = dot < 0 ? -1 : 1;
  let len = 0;
  for (let i = 3; i < 7; i++) { out[i] = a[i] + (s * b[i] - a[i]) * k; len += out[i] * out[i]; }
  len = Math.sqrt(len) || 1;
  for (let i = 3; i < 7; i++) out[i] /= len;
  return out;
}
