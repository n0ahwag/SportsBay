// Verbindung Handy <-> Bildschirm per WebRTC (PeerJS).
// Der PeerJS-Server vermittelt nur den Kontakt, die Daten laufen danach direkt.
// Für lokale Tests kann ein eigener Server per URL gesetzt werden: ?ph=localhost&pp=9000&ps=0

const PREFIX = 'sportsbay-';
const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function peerOptions() {
  const p = new URLSearchParams(location.search);
  const opts = { debug: 1 };
  if (p.get('ph')) {
    opts.host = p.get('ph');
    opts.port = Number(p.get('pp') || 443);
    opts.secure = p.get('ps') !== '0';
    opts.path = p.get('pa') || '/';
  }
  return opts;
}

/** Hängt die Server-Parameter (falls gesetzt) an eine URL an, damit das Handy denselben Server nutzt. */
export function peerParamsSuffix() {
  const p = new URLSearchParams(location.search);
  const keep = new URLSearchParams();
  for (const k of ['ph', 'pp', 'ps', 'pa']) if (p.get(k)) keep.set(k, p.get(k));
  const s = keep.toString();
  return s ? '&' + s : '';
}

export function randomRoom() {
  let s = '';
  for (let i = 0; i < 4; i++) s += ROOM_CHARS[Math.floor(Math.random() * ROOM_CHARS.length)];
  return s;
}

/** Bildschirm-Seite: nimmt Verbindungen von Handys an. */
export class HostNet {
  constructor({ onOpen, onJoin, onLeave, onMessage, onError, onSignal }) {
    Object.assign(this, { onOpen, onJoin, onLeave, onMessage, onError, onSignal });
    this.conns = new Map(); // clientId -> DataConnection
    const stored = sessionStorage.getItem('sb-room');
    this.room = stored || randomRoom();
    this.takenTries = stored ? 0 : 99; // gespeicherten Code nach Neuladen ein paar Mal erneut versuchen
    this.failures = 0;
    this.start();
  }

  start() {
    clearTimeout(this.restartTimer);
    const peer = new window.Peer(PREFIX + this.room.toLowerCase(), peerOptions());
    this.peer = peer;
    this.onSignal?.('connecting');
    peer.on('open', () => {
      if (peer !== this.peer) return;
      peer.everOpen = true;
      this.failures = 0;
      sessionStorage.setItem('sb-room', this.room);
      this.onSignal?.('online');
      this.onOpen?.(this.room);
    });
    peer.on('connection', (conn) => this.accept(conn));
    peer.on('disconnected', () => {
      if (peer !== this.peer || peer.destroyed || !peer.everOpen) return;
      // Verbindung zum Vermittlungsserver verloren: bestehende Handy-Verbindungen bleiben, neu anmelden
      this.onSignal?.('reconnecting');
      setTimeout(() => { if (peer === this.peer && !peer.destroyed && peer.disconnected) peer.reconnect(); }, 1500);
    });
    peer.on('error', (err) => {
      if (peer !== this.peer) return;
      console.warn('PeerJS host', err.type, err);
      if (err.type === 'unavailable-id') {
        // Code noch vom letzten Laden belegt? Kurz warten und nochmal, sonst neuen würfeln
        peer.destroy();
        if (this.takenTries++ >= 4) {
          this.room = randomRoom();
          sessionStorage.removeItem('sb-room');
          this.takenTries = 99;
        }
        this.restartTimer = setTimeout(() => this.start(), this.takenTries < 99 ? 2500 : 0);
        return;
      }
      // Fehler einer einzelnen Handy-Verbindung: Bildschirm läuft normal weiter
      if (['peer-unavailable', 'webrtc', 'negotiation-failed', 'connection-closed'].includes(err.type)) return;
      // Vermittlungsdienst nicht erreichbar: mit gleichem Raumcode neu versuchen
      if (!peer.open || ['network', 'server-error', 'socket-error', 'socket-closed'].includes(err.type)) {
        this.failures++;
        this.onSignal?.('offline', err);
        this.onError?.(err);
        if (!peer.open) {
          peer.destroy();
          this.restartTimer = setTimeout(() => this.start(), Math.min(15000, 2000 * this.failures));
        }
      }
    });
  }

  accept(conn) {
    let clientId = null;
    conn.on('data', (msg) => {
      if (!msg || typeof msg !== 'object') return;
      if (msg.t === 'hello') {
        clientId = String(msg.id || conn.peer).slice(0, 40);
        const old = this.conns.get(clientId);
        if (old && old !== conn) old.close();
        this.conns.set(clientId, conn);
        conn.send({ t: 'welcome' });
        this.onJoin?.(clientId, msg);
        return;
      }
      if (clientId && msg.t === 'ping') { conn.send({ t: 'pong', ts: msg.ts }); return; }
      if (clientId) this.onMessage?.(clientId, msg);
    });
    const gone = () => {
      if (clientId && this.conns.get(clientId) === conn) {
        this.conns.delete(clientId);
        this.onLeave?.(clientId);
      }
    };
    conn.on('close', gone);
    conn.on('error', gone);
  }

  send(clientId, msg) {
    const c = this.conns.get(clientId);
    if (c && c.open) c.send(msg);
  }

  broadcast(fn) {
    for (const [id, c] of this.conns) if (c.open) c.send(typeof fn === 'function' ? fn(id) : fn);
  }
}

/** Handy-Seite: verbindet sich mit dem Bildschirm und hält die Verbindung.
 * Status: signal (Vermittlungsdienst), connecting, open, closed, notfound, timeout, error */
export class ClientNet {
  constructor({ room, clientId, hello, onStatus, onMessage }) {
    Object.assign(this, { room: room.toUpperCase(), clientId, hello, onStatus, onMessage });
    this.conn = null;
    this.alive = true;
    this.lastPong = 0;
    this.newPeer();
    // Nach Standby: Verbindung prüfen und ggf. neu aufbauen
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && !this.isOpen()) this.retry(0);
    });
    this.watchdog = setInterval(() => {
      if (!this.isOpen()) return;
      this.conn.send({ t: 'ping', ts: Date.now() });
      // Verbindung offen, aber seit 12 s keine Antwort: tot, neu aufbauen
      if (this.lastPong && Date.now() - this.lastPong > 12000) { this.lastPong = 0; this.conn.close(); }
    }, 3000);
  }

  newPeer() {
    if (this.peer && !this.peer.destroyed) this.peer.destroy();
    const peer = new window.Peer(peerOptions());
    this.peer = peer;
    this.onStatus?.('signal');
    clearTimeout(this.signalTimer);
    // Vermittlungsdienst antwortet nicht: neu versuchen
    this.signalTimer = setTimeout(() => {
      if (peer === this.peer && !peer.open) { this.onStatus?.('error', { type: 'signal-timeout' }); this.newPeer(); }
    }, 10000);
    peer.on('open', () => { if (peer === this.peer) { clearTimeout(this.signalTimer); this.connect(); } });
    peer.on('disconnected', () => setTimeout(() => {
      if (this.alive && peer === this.peer && !peer.destroyed && peer.disconnected) peer.reconnect();
    }, 1500));
    peer.on('error', (err) => {
      if (peer !== this.peer) return;
      console.warn('PeerJS client', err.type, err);
      if (err.type === 'peer-unavailable') this.onStatus?.('notfound');
      else this.onStatus?.('error', err);
      if (['network', 'server-error', 'socket-error', 'socket-closed', 'unavailable-id', 'browser-incompatible'].includes(err.type) && !peer.open) {
        clearTimeout(this.signalTimer);
        this.retryTimer = setTimeout(() => this.alive && this.newPeer(), 3000);
        return;
      }
      this.retry();
    });
  }

  isOpen() { return !!(this.conn && this.conn.open); }

  connect() {
    if (!this.alive) return;
    this.onStatus?.('connecting');
    const old = this.conn;
    this.conn = null;
    if (old) { try { old.close(); } catch { /* egal */ } }
    const conn = this.peer.connect(PREFIX + this.room.toLowerCase(), { reliable: true, serialization: 'json' });
    this.conn = conn;
    clearTimeout(this.connTimer);
    // Direktverbindung kommt nicht zustande (z. B. Netzwerk blockiert): neu versuchen
    this.connTimer = setTimeout(() => {
      if (this.conn === conn && !conn.open) {
        this.onStatus?.('timeout');
        try { conn.close(); } catch { /* egal */ }
        this.retry(500);
      }
    }, 12000);
    conn.on('open', () => {
      clearTimeout(this.connTimer);
      this.lastPong = Date.now();
      conn.send({ t: 'hello', id: this.clientId, ...this.hello() });
      this.onStatus?.('open');
    });
    conn.on('data', (msg) => {
      this.lastPong = Date.now();
      if (msg && (msg.t === 'pong' || msg.t === 'welcome')) return;
      this.onMessage?.(msg);
    });
    conn.on('close', () => { if (this.conn === conn) { this.onStatus?.('closed'); this.retry(); } });
    conn.on('error', () => { if (this.conn === conn) this.retry(); });
  }

  retry(delay = 2000) {
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => {
      if (!this.alive || this.isOpen()) return;
      if (this.peer.destroyed) { this.newPeer(); return; }
      if (this.peer.disconnected) { this.peer.reconnect(); return; } // 'open' ruft connect() erneut
      if (this.peer.open) this.connect();
    }, delay);
  }

  send(msg) {
    if (this.isOpen()) this.conn.send(msg);
  }
}
