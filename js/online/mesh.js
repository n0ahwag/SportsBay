// Direktverbindungen (WebRTC) zwischen den Bildschirmen einer Lobby.
// Den Kontakt vermittelt Firebase (signal/<an>/...). Danach laufen die Live-Daten direkt.
// Klappt eine Direktverbindung nicht, schickt stream.js die Daten ersatzweise über Firebase.
import { fb, db } from './fb.js';

const ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
const GATHER_MS = 2500;
const RETRY_MS = 12000;

export class Mesh {
  constructor(code, sid, { onMessage, onChange }) {
    Object.assign(this, { code, sid, onMessage, onChange });
    this.peers = new Map(); // sid -> { pc, dc, state, timer }
    this.base = 'signal';
    const inbox = fb.ref(db, `${this.base}/${sid}`);
    this.offInbox = fb.onChildAdded(inbox, (snap) => {
      const m = snap.val();
      fb.remove(snap.ref).catch(() => {});
      if (m && m.from && m.from !== sid) this.handleSignal(m).catch((e) => console.warn('Signal', e));
    });
  }

  /** Mit diesen Bildschirmen verbunden sein (alle anderen in der Lobby). */
  setPeers(sids) {
    const want = new Set(sids.filter((s) => s !== this.sid));
    for (const s of [...this.peers.keys()]) if (!want.has(s)) this.drop(s);
    for (const s of want) if (!this.peers.has(s)) this.add(s);
  }

  isOpen(sid) { return this.peers.get(sid)?.dc?.readyState === 'open'; }

  status(sid) {
    const p = this.peers.get(sid);
    return !p ? 'none' : p.dc?.readyState === 'open' ? 'direct' : p.state;
  }

  add(sid) {
    const p = { state: 'connecting', pc: null, dc: null, timer: null };
    this.peers.set(sid, p);
    if (!window.RTCPeerConnection) p.state = 'relay';
    else if (this.sid < sid) this.offer(sid).catch((e) => { console.warn('WebRTC', e); p.state = 'relay'; this.changed(); }); // der "kleinere" Bildschirm ruft an
    this.changed();
  }

  drop(sid) {
    const p = this.peers.get(sid);
    if (!p) return;
    clearTimeout(p.timer);
    clearTimeout(p.retry);
    try { p.pc?.close(); } catch { /* egal */ }
    this.peers.delete(sid);
    this.changed();
  }

  changed() { this.onChange?.(); }

  newPc(sid) {
    const p = this.peers.get(sid);
    try { p.pc?.close(); } catch { /* egal */ }
    const pc = new RTCPeerConnection({ iceServers: ICE });
    // Beide Seiten legen denselben Kanal fest an: kein Warten auf "datachannel"
    const dc = pc.createDataChannel('sb', { negotiated: true, id: 0, ordered: false, maxRetransmits: 0 });
    p.pc = pc;
    p.dc = dc;
    p.state = 'connecting';
    dc.onopen = () => { p.state = 'direct'; clearTimeout(p.timer); this.changed(); };
    dc.onclose = () => { if (p.dc === dc) { p.state = 'relay'; this.changed(); this.scheduleRetry(sid); } };
    dc.onmessage = (e) => {
      let m;
      try { m = JSON.parse(e.data); } catch { return; }
      this.onMessage?.(sid, m);
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') { p.state = 'relay'; this.changed(); this.scheduleRetry(sid); }
    };
    // Klappt es nicht in angemessener Zeit: über Firebase weiter, später neu versuchen
    clearTimeout(p.timer);
    p.timer = setTimeout(() => { if (dc.readyState !== 'open') { p.state = 'relay'; this.changed(); this.scheduleRetry(sid); } }, RETRY_MS);
    return pc;
  }

  scheduleRetry(sid) {
    const p = this.peers.get(sid);
    if (!p || this.sid > sid) return;
    clearTimeout(p.retry);
    p.retry = setTimeout(() => {
      if (this.peers.get(sid) === p && !this.isOpen(sid)) this.offer(sid).catch(() => {});
    }, RETRY_MS * 2);
  }

  async offer(sid) {
    const pc = this.newPc(sid);
    await pc.setLocalDescription(await pc.createOffer());
    await gathered(pc);
    await this.send(sid, { type: 'offer', sdp: pc.localDescription.sdp });
  }

  async handleSignal(m) {
    if (!window.RTCPeerConnection) return;
    if (!this.peers.has(m.from)) this.peers.set(m.from, { state: 'connecting' });
    const p = this.peers.get(m.from);
    if (m.type === 'offer') {
      const pc = this.newPc(m.from);
      await pc.setRemoteDescription({ type: 'offer', sdp: m.sdp });
      await pc.setLocalDescription(await pc.createAnswer());
      await gathered(pc);
      await this.send(m.from, { type: 'answer', sdp: pc.localDescription.sdp });
    } else if (m.type === 'answer' && p.pc && p.pc.signalingState === 'have-local-offer') {
      await p.pc.setRemoteDescription({ type: 'answer', sdp: m.sdp });
    }
  }

  send(to, msg) {
    return fb.set(fb.push(fb.ref(db, `${this.base}/${to}`)), { ...msg, from: this.sid, at: fb.serverTimestamp() });
  }

  /** An alle offenen Direktverbindungen senden. Liefert die Bildschirme, die nicht erreicht wurden. */
  broadcast(msg, all) {
    const data = JSON.stringify(msg);
    const missed = [];
    for (const sid of all) {
      if (sid === this.sid) continue;
      const p = this.peers.get(sid);
      if (p?.dc?.readyState === 'open') {
        try { p.dc.send(data); continue; } catch { /* fällt auf Firebase zurück */ }
      }
      missed.push(sid);
    }
    return missed;
  }

  close() {
    this.offInbox?.();
    for (const s of [...this.peers.keys()]) this.drop(s);
  }
}

/** Warten, bis alle Verbindungswege gesammelt sind (ohne einzelne Nachrichten pro Weg). */
function gathered(pc) {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const t = setTimeout(resolve, GATHER_MS);
    pc.addEventListener('icegatheringstatechange', () => {
      if (pc.iceGatheringState === 'complete') { clearTimeout(t); resolve(); }
    });
  });
}
