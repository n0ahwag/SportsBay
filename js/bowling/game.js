// Spielablauf Bowling: Spieler, Frames, Würfe, Anzeige.
import { LanePhysics } from './physics.js';
import { LaneScene } from './scene.js';
import { buildFrames, status, totalScore } from './score.js';
import { dirText, spinText, ballDeflection, SENS } from '../format.js';

const AIM = { maxX: 0.42, stepX: 0.012, maxAngle: 3.2, stepAngle: 0.08 };
const MAX_BALL_ANGLE = 8;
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
    this.phys.onImpact = (s, kind) => {
      this.sound?.hit(s, kind);
      if (kind === 'ball' && this.cur && !this.buzzedHit) { this.buzzedHit = true; this.onBuzz?.(this.cur.id, 'hit'); }
    };
    this.players = [];
    this.phase = 'idle';
    this.aim = { x: 0, angle: 0 };
    this.last = 0;
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  get cur() { return this.players[this.turn]; }

  start(players) {
    this.players = players.map((p) => ({ id: p.id, name: p.name, color: p.color, rolls: [], aim: { x: 0, angle: 0 } }));
    this.turn = 0;
    this.phys.rackFull();
    this.hud.root.classList.remove('hidden');
    this.beginTurn(true);
  }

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
    this.view.setPlayer(p.color);
    this.phase = 'aim';
    this.buzzedHit = false;
    const st = status(p.rolls);
    this.hud.turn.innerHTML = `<span class="avatar" style="--c:${p.color}">${esc((p.name.trim()[0] || '?').toUpperCase())}</span>
      <div><div class="who">${esc(p.name)}</div><div class="sub">Frame ${st.frame + 1} · ${st.ball + 1}. Wurf</div></div>`;
    this.showHint();
    this.renderScoreboard();
    this.onBuzz?.(p.id, 'turn');
    this.sound?.jingle('turn');
    this.emit();
  }

  showHint(text) {
    this.hud.hint.textContent = text ?? (this.cur?.guest
      ? 'Ohne Handy: Maus/Finger drücken, nach unten ziehen, gerade nach oben schnippen, loslassen. Pfeiltasten: Position, A/D: Richtung.'
      : 'Handy Richtung Bildschirm halten, Knopf drücken, ausholen, gerade nach vorne schwingen, loslassen. Schräg schwingen = schräger Wurf, Unterarm drehen = Drall.');
    this.hud.hint.classList.toggle('hidden', !this.hud.hint.textContent);
  }

  emit() { this.onState?.(); }

  /** Zustand für die Handys */
  publicState() {
    const p = this.cur;
    const st = p ? status(p.rolls) : null;
    return {
      phase: this.phase,
      turn: p ? { playerId: p.id, name: p.name, color: p.color, frame: st.frame + 1, ball: st.ball + 1 } : null,
      players: this.players.map((q) => ({ id: q.id, name: q.name, color: q.color, total: totalScore(q.rolls) })),
      aim: this.aim,
      lastText: this.lastText || '',
    };
  }

  // ---------- Eingaben ----------

  nudge(kind, dir) {
    if (this.phase !== 'aim') return;
    if (kind === 'x') this.aim.x = Math.max(-AIM.maxX, Math.min(AIM.maxX, this.aim.x + dir * AIM.stepX));
    if (kind === 'angle') this.aim.angle = Math.max(-AIM.maxAngle, Math.min(AIM.maxAngle, this.aim.angle + dir * AIM.stepAngle));
    this.cur.aim = { ...this.aim };
    this.phys.holdBall(this.aim.x);
  }

  swingStart() {
    if (this.phase !== 'aim') return;
    this.swinging = true;
    this.hud.hint.classList.add('hidden');
  }

  arm(deg) {
    if (this.phase === 'aim') this.view.armTarget = Math.max(-100, Math.min(130, deg));
  }

  swingCancel(reason) {
    this.swinging = false;
    this.view.armTarget = 0;
    if (this.phase === 'aim') this.showHint(reason === 'weak' ? 'Zu schwach – kräftiger nach vorne schwingen und dabei loslassen!' : undefined);
  }

  throwBall({ power, spin, dir, sens }) {
    if (this.phase !== 'aim') return false;
    this.swinging = false;
    const speed = powerToSpeed(Math.max(0, Math.min(1, power)));
    const s = Math.max(-1, Math.min(1, spin || 0));
    const d = Math.max(-20, Math.min(20, Number(dir) || 0));
    const angle = Math.max(-MAX_BALL_ANGLE, Math.min(MAX_BALL_ANGLE, this.aim.angle + ballDeflection(d, sens)));
    this.phys.launch({ x: this.aim.x, angle, speed, spin: s });
    this.phase = 'rolling';
    this.hud.hint.classList.add('hidden');
    const kmh = Math.round(speed * 3.6);
    this.hud.info.textContent = `${kmh} km/h · ${dirText(d)} · ${spinText(s)} · ${(SENS[sens] || SENS.mid).label}`;
    this.hud.info.classList.remove('hidden');
    this.onBuzz?.(this.cur.id, 'release');
    this.emit();
    return { kmh, spin: s, dir: d };
  }

  // ---------- Ablauf ----------

  loop(t) {
    const dt = Math.min(0.05, (t - (this.last || t)) / 1000);
    this.last = t;
    if (this.phase === 'rolling' || this.phase === 'result') {
      const settled = this.phys.step(dt);
      const b = this.phys.ball;
      const onLane = (this.phys.state === 'rolling' || this.phys.state === 'gutter') && b.position.y < 0.2;
      this.sound?.roll(Math.hypot(b.velocity.x, b.velocity.z), onLane);
      if (settled && this.phase === 'rolling') this.finishRoll();
    } else {
      this.sound?.roll(0);
    }
    let mode = 'aim';
    if (this.phase === 'rolling') mode = this.phys.ballInPins || this.phys.doneAt !== null ? 'pins' : 'roll';
    if (this.phase === 'result' || this.phase === 'over') mode = 'pins';
    this.view.update(dt, { mode, aim: this.aim, phys: this.phys, swinging: this.swinging });
    requestAnimationFrame(this.loop);
  }

  finishRoll() {
    this.phase = 'result';
    const p = this.cur;
    const before = status(p.rolls);
    const standing = this.phys.standingCount();
    const knocked = Math.max(0, this.phys.startStanding - standing);
    const gutter = this.phys.gutterBall;
    p.rolls.push(knocked);
    const after = status(p.rolls);

    let text, kind = null;
    if (knocked === 10 && before.standing === 10) { text = 'STRIKE!'; kind = 'strike'; }
    else if (before.standing < 10 && knocked === before.standing) { text = 'SPARE!'; kind = 'spare'; }
    else if (knocked === 0) { text = gutter ? 'Rinne!' : 'Daneben!'; kind = 'gutter'; }
    else if (knocked === 9 && before.ball === 0) text = '9 Pins – fast!';
    else text = knocked === 1 ? '1 Pin' : `${knocked} Pins`;
    this.lastText = text;
    this.showBig(text, kind);
    if (kind) this.sound?.jingle(kind);
    this.onBuzz?.(p.id, kind || 'result');
    this.renderScoreboard();
    this.emit();

    setTimeout(() => {
      this.hud.info.classList.add('hidden');
      const sameFrame = !after.done && after.frame === before.frame;
      if (sameFrame) {
        if (after.standing === 10) this.phys.rackFull(); else this.phys.sweep();
        this.beginTurn(false);
        return;
      }
      // nächster Spieler, der noch nicht fertig ist
      for (let i = 1; i <= this.players.length; i++) {
        const idx = (this.turn + i) % this.players.length;
        if (!status(this.players[idx].rolls).done) {
          this.turn = idx;
          this.beginTurn(true);
          return;
        }
      }
      this.gameOver();
    }, kind === 'strike' ? 2600 : 2000);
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
    const ranking = [...this.players].sort((a, b) => totalScore(b.rolls) - totalScore(a.rolls));
    this.ranking = ranking.map((p) => ({ id: p.id, name: p.name, color: p.color, total: totalScore(p.rolls) }));
    this.sound?.jingle('win');
    this.renderScoreboard();
    this.emit();
  }

  // ---------- Anzeigetafel ----------

  renderScoreboard() {
    const rows = this.players.map((p, pi) => {
      const frames = buildFrames(p.rolls);
      const st = status(p.rolls);
      const active = pi === this.turn && this.phase !== 'over';
      const cells = frames.map((fr, fi) => {
        const n = fi === 9 ? 3 : 2;
        const marks = fi < 9 && fr.marks[0] === 'X' ? ['', 'X'] : fr.marks;
        const boxes = Array.from({ length: n }, (_, k) => `<span class="m ${marks[k] === 'X' ? 'x' : marks[k] === '/' ? 's' : ''}">${marks[k] ?? ''}</span>`).join('');
        const cur = active && fi === st.frame ? ' cur' : '';
        return `<td class="f${fi === 9 ? ' tenth' : ''}${cur}"><div class="marks">${boxes}</div><div class="sc">${fr.score ?? ''}</div></td>`;
      }).join('');
      return `<tr class="${active ? 'active' : ''}"><th><span class="dot" style="background:${p.color}"></span>${esc(p.name)}</th>${cells}<td class="tot">${totalScore(p.rolls)}</td></tr>`;
    }).join('');
    const head = `<tr class="head"><th></th>${Array.from({ length: 10 }, (_, i) => `<td class="fh">${i + 1}</td>`).join('')}<td class="fh">Σ</td></tr>`;
    this.hud.scoreboard.innerHTML = `<table>${head}${rows}</table>`;
  }
}
