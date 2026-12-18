// Synthetische Sounds per WebAudio, keine Dateien nötig.

export class Sound {
  constructor() {
    this.ctx = null;
    this.muted = localStorage.getItem('sb-muted') === '1';
    this.lastHit = 0;
  }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.8;
      this.master.connect(this.ctx.destination);
      this.noise = this.makeNoise();
      this.setupRoll();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  get ready() { return this.ctx && this.ctx.state === 'running'; }

  setMuted(m) {
    this.muted = m;
    localStorage.setItem('sb-muted', m ? '1' : '0');
    if (this.master) this.master.gain.value = m ? 0 : 0.8;
  }

  makeNoise() {
    const len = this.ctx.sampleRate * 1.5;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  setupRoll() {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 180;
    this.rollGain = this.ctx.createGain();
    this.rollGain.gain.value = 0;
    src.connect(lp).connect(this.rollGain).connect(this.master);
    src.start();
    this.rollFilter = lp;
  }

  /** Rollgeräusch, speed in m/s (0 = aus). */
  roll(speed, onLane = true) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const v = onLane ? Math.min(1, speed / 9) : 0;
    this.rollGain.gain.setTargetAtTime(v * 0.9, t, 0.05);
    this.rollFilter.frequency.setTargetAtTime(120 + v * 160, t, 0.05);
  }

  /** Aufprall: strength 0..1, kind 'pin' | 'ball' | 'thud' */
  hit(strength, kind = 'pin') {
    if (!this.ready) return;
    const now = this.ctx.currentTime;
    if (now - this.lastHit < 0.012) return;
    this.lastHit = now;
    const s = Math.min(1, strength);
    // Rauschanteil (Klappern)
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = kind === 'thud' ? 300 : 1800 + Math.random() * 1400;
    bp.Q.value = kind === 'thud' ? 1 : 2.5;
    const g = this.ctx.createGain();
    const dur = kind === 'thud' ? 0.25 : 0.09 + s * 0.08;
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.25 + s * 0.6, now + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    src.connect(bp).connect(g).connect(this.master);
    src.start(now, Math.random());
    src.stop(now + dur + 0.02);
    // Holz-Ton
    if (kind !== 'thud') {
      const o = this.ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = (kind === 'ball' ? 420 : 760) + Math.random() * 260;
      const og = this.ctx.createGain();
      og.gain.setValueAtTime(0.0001, now);
      og.gain.exponentialRampToValueAtTime(0.12 + s * 0.25, now + 0.003);
      og.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);
      o.connect(og).connect(this.master);
      o.start(now);
      o.stop(now + 0.09);
    }
  }

  jingle(kind) {
    if (!this.ready) return;
    const seqs = {
      strike: [523, 659, 784, 1047, 784, 1047],
      spare: [523, 659, 784, 988],
      gutter: [330, 262],
      win: [523, 659, 784, 1047, 1319],
      join: [660, 990],
      turn: [740, 988],
    };
    const notes = seqs[kind] || seqs.join;
    const step = kind === 'gutter' ? 0.18 : 0.09;
    notes.forEach((f, i) => {
      const t = this.ctx.currentTime + i * step;
      const o = this.ctx.createOscillator();
      o.type = kind === 'gutter' ? 'sawtooth' : 'square';
      o.frequency.value = f;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.09, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + step * 1.8);
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 2400;
      o.connect(lp).connect(g).connect(this.master);
      o.start(t);
      o.stop(t + step * 2);
    });
  }

  /** Basketball: kind 'bounce' | 'rim' | 'board' | 'swish' | 'net' | 'throw' */
  hoops(kind, strength = 0.6) {
    if (!this.ready) return;
    const ctx = this.ctx, now = ctx.currentTime;
    const s = Math.max(0.05, Math.min(1, strength));
    const tone = (type, f0, f1, vol, dur, at = 0) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(f0, now + at);
      o.frequency.exponentialRampToValueAtTime(f1, now + at + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now + at);
      g.gain.exponentialRampToValueAtTime(vol, now + at + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, now + at + dur);
      o.connect(g).connect(this.master);
      o.start(now + at);
      o.stop(now + at + dur + 0.02);
    };
    const noise = (type, f, q, vol, dur, attack = 0.003) => {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      const bp = ctx.createBiquadFilter();
      bp.type = type; bp.frequency.value = f; bp.Q.value = q;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(vol, now + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      src.connect(bp).connect(g).connect(this.master);
      src.start(now, Math.random());
      src.stop(now + dur + 0.02);
    };
    if (kind === 'bounce') {
      // dumpfes „Plopp“ auf dem Hartplatz
      tone('sine', 150, 70, 0.45 * s, 0.16);
      noise('bandpass', 900, 1.2, 0.18 * s, 0.07);
    } else if (kind === 'rim') {
      // metallisches Klingen mit unharmonischen Obertönen
      tone('triangle', 520, 505, 0.16 * s, 0.55);
      tone('sine', 1290, 1270, 0.09 * s, 0.45);
      tone('sine', 2210, 2190, 0.05 * s, 0.3);
      noise('highpass', 3000, 0.7, 0.1 * s, 0.05);
    } else if (kind === 'board') {
      tone('sine', 210, 120, 0.3 * s, 0.18);
      noise('bandpass', 700, 0.9, 0.2 * s, 0.12);
    } else if (kind === 'swish' || kind === 'net') {
      // Rascheln des Netzes
      noise('bandpass', kind === 'swish' ? 4200 : 3000, 0.8, 0.22, 0.32, 0.04);
      noise('highpass', 6500, 0.5, 0.08, 0.22, 0.03);
    } else if (kind === 'throw') {
      noise('bandpass', 1400, 0.6, 0.05, 0.25, 0.08);
    }
  }

  /** Tennis: Schlag (hit), Aufsprung (bounce), Netz (net), Bande (band), Hochwerfen (toss) */
  tennis(kind, strength = 0.6) {
    if (!this.ready) return;
    const now = this.ctx.currentTime;
    const s = Math.max(0.05, Math.min(1, strength));
    const tone = (f0, f1, dur, vol, type = 'sine') => {
      const o = this.ctx.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(f0, now);
      o.frequency.exponentialRampToValueAtTime(f1, now + dur);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(vol, now + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      o.connect(g).connect(this.master);
      o.start(now);
      o.stop(now + dur + 0.02);
    };
    const noise = (type, f, q, dur, vol, f1 = f) => {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noise;
      const bp = this.ctx.createBiquadFilter();
      bp.type = type;
      bp.frequency.setValueAtTime(f, now);
      bp.frequency.exponentialRampToValueAtTime(f1, now + dur);
      bp.Q.value = q;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(vol, now + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      src.connect(bp).connect(g).connect(this.master);
      src.start(now, Math.random());
      src.stop(now + dur + 0.02);
    };
    if (kind === 'hit') {
      // sattes „Plopp“ der Saiten
      tone(420 + s * 160, 180, 0.09, 0.3 * (0.5 + s * 0.5));
      noise('bandpass', 1900 + s * 900, 1.2, 0.05, 0.35 * (0.4 + s * 0.6));
    } else if (kind === 'bounce') {
      tone(190, 85, 0.08, 0.2 * (0.4 + s * 0.6));
      noise('lowpass', 1100, 0.7, 0.05, 0.12 * (0.4 + s * 0.6));
    } else if (kind === 'net') {
      noise('bandpass', 650, 2, 0.22, 0.22, 380);
      tone(140, 90, 0.12, 0.12, 'triangle');
    } else if (kind === 'band') {
      tone(120, 60, 0.12, 0.22);
      noise('lowpass', 500, 0.7, 0.1, 0.12);
    } else if (kind === 'toss') {
      noise('bandpass', 1400, 1.5, 0.22, 0.06, 700);
    }
  }

  /** Beachvolleyball: Schlag (hit), Bagger (bump), Pritschen (set), Sand, Netz (net), Block, Hochwerfen (toss), Pfiff (whistle) */
  volley(kind, strength = 0.6) {
    if (!this.ready) return;
    const now = this.ctx.currentTime;
    const s = Math.max(0.05, Math.min(1, strength));
    const tone = (f0, f1, dur, vol, type = 'sine', at = 0) => {
      const o = this.ctx.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(f0, now + at);
      o.frequency.exponentialRampToValueAtTime(f1, now + at + dur);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, now + at);
      g.gain.exponentialRampToValueAtTime(vol, now + at + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, now + at + dur);
      o.connect(g).connect(this.master);
      o.start(now + at);
      o.stop(now + at + dur + 0.02);
    };
    const noise = (type, f, q, dur, vol, f1 = f, at = 0) => {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noise;
      const bp = this.ctx.createBiquadFilter();
      bp.type = type;
      bp.frequency.setValueAtTime(f, now + at);
      bp.frequency.exponentialRampToValueAtTime(f1, now + at + dur);
      bp.Q.value = q;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, now + at);
      g.gain.exponentialRampToValueAtTime(vol, now + at + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, now + at + dur);
      src.connect(bp).connect(g).connect(this.master);
      src.start(now + at, Math.random());
      src.stop(now + at + dur + 0.02);
    };
    if (kind === 'hit') {
      // flache Hand auf den Ball: kurzer Klatsch mit dumpfem Kern
      noise('bandpass', 1500 + s * 900, 0.9, 0.06, 0.42 * (0.45 + s * 0.55));
      tone(230 + s * 90, 95, 0.1, 0.32 * (0.4 + s * 0.6));
    } else if (kind === 'bump') {
      // Unterarme: weicher, tiefer
      tone(170, 80, 0.11, 0.3 * (0.5 + s * 0.5));
      noise('lowpass', 900, 0.8, 0.06, 0.2 * (0.5 + s * 0.5));
    } else if (kind === 'set') {
      // Fingerspitzen: leises, kurzes Klopfen
      noise('bandpass', 1100, 1.4, 0.05, 0.18);
      tone(300, 170, 0.06, 0.14);
    } else if (kind === 'block') {
      noise('bandpass', 1300, 0.9, 0.06, 0.4);
      tone(210, 90, 0.12, 0.3);
      noise('bandpass', 900, 1.2, 0.05, 0.18, 900, 0.035);
    } else if (kind === 'sand') {
      // dumpfer Aufprall und rieselnder Sand
      tone(120, 55, 0.14, 0.3 * (0.4 + s * 0.6));
      noise('lowpass', 700, 0.7, 0.1, 0.2 * (0.4 + s * 0.6));
      noise('highpass', 3200, 0.6, 0.35, 0.06 * (0.4 + s * 0.6), 2400, 0.03);
    } else if (kind === 'net') {
      noise('bandpass', 650, 2, 0.26, 0.24, 360);
      tone(140, 90, 0.14, 0.12, 'triangle');
    } else if (kind === 'toss') {
      noise('bandpass', 1300, 1.5, 0.24, 0.06, 650);
    } else if (kind === 'whistle') {
      // Schiedsrichterpfiff mit leichtem Trillern
      const dur = 0.42;
      const o = this.ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(2900, now);
      const lfo = this.ctx.createOscillator();
      lfo.frequency.value = 28;
      const depth = this.ctx.createGain();
      depth.gain.value = 120;
      lfo.connect(depth).connect(o.frequency);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(0.09 * s * 2, now + 0.02);
      g.gain.setValueAtTime(0.09 * s * 2, now + dur - 0.08);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      o.connect(g).connect(this.master);
      o.start(now); lfo.start(now);
      o.stop(now + dur + 0.02); lfo.stop(now + dur + 0.02);
      noise('bandpass', 2900, 3, dur, 0.03 * s * 2);
    }
  }

  /** Tischtennis: kind 'paddle' | 'table' | 'net' | 'floor' */
  pong(kind, strength = 0.6) {
    if (!this.ready) return;
    const now = this.ctx.currentTime;
    const s = Math.max(0.05, Math.min(1, strength));
    const f = { paddle: 1150 + s * 500, table: 1650, net: 380, floor: 900 }[kind] || 1200;
    const o = this.ctx.createOscillator();
    o.type = kind === 'net' ? 'triangle' : 'sine';
    o.frequency.setValueAtTime(f, now);
    o.frequency.exponentialRampToValueAtTime(f * 0.55, now + 0.05);
    const g = this.ctx.createGain();
    const vol = (kind === 'paddle' ? 0.3 : kind === 'floor' ? 0.12 : 0.22) * (0.4 + s * 0.6);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(vol, now + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, now + (kind === 'net' ? 0.12 : 0.06));
    o.connect(g).connect(this.master);
    o.start(now);
    o.stop(now + 0.15);
    // kurzer Klick (Rauschen) für den „Pock“
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = kind === 'paddle' ? 2500 : 3500;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.0001, now);
    ng.gain.exponentialRampToValueAtTime(vol * 0.8, now + 0.001);
    ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.025);
    src.connect(hp).connect(ng).connect(this.master);
    src.start(now, Math.random());
    src.stop(now + 0.04);
  }
}
