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
  constructor({ onOpen, onJoin, onLeave, onMessage, onError }) {
    Object.assign(this, { onOpen, onJoin, onLeave, onMessage, onError });
    this.conns = new Map(); // clientId -> DataConnection
    this.room = sessionStorage.getItem('sb-room') || randomRoom();
    this.start();
  }

  start() {
    this.peer = new window.Peer(PREFIX + this.room.toLowerCase(), peerOptions());
    this.peer.on('open', () => {
      sessionStorage.setItem('sb-room', this.room);
      this.onOpen?.(this.room);
    });
    this.peer.on('connection', (conn) => this.accept(conn));
    this.peer.on('disconnected', () => {
      // Verbindung zum Vermittlungsserver verloren: bestehende Handy-Verbindungen bleiben, neu anmelden
      setTimeout(() => { if (!this.peer.destroyed) this.peer.reconnect(); }, 1500);
    });
    this.peer.on('error', (err) => {
      if (err.type === 'unavailable-id') {
        // Raumcode ist belegt: neuen würfeln
        this.peer.destroy();
        this.room = randomRoom();
        sessionStorage.removeItem('sb-room');
        this.start();
        return;
      }
      if (err.type === 'peer-unavailable') return;
      this.onError?.(err);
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

/** Handy-Seite: verbindet sich mit dem Bildschirm und hält die Verbindung. */
export class ClientNet {
  constructor({ room, clientId, hello, onStatus, onMessage }) {
    Object.assign(this, { room: room.toUpperCase(), clientId, hello, onStatus, onMessage });
    this.conn = null;
    this.alive = true;
    this.peer = new window.Peer(peerOptions());
    this.peer.on('open', () => this.connect());
    this.peer.on('disconnected', () => setTimeout(() => this.alive && !this.peer.destroyed && this.peer.reconnect(), 1500));
    this.peer.on('error', (err) => {
      if (err.type === 'peer-unavailable') this.onStatus?.('notfound');
      else this.onStatus?.('error', err);
      this.retry();
    });
    // Nach Standby: Verbindung prüfen und ggf. neu aufbauen
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && !this.isOpen()) this.retry(0);
    });
    this.watchdog = setInterval(() => {
      if (this.isOpen()) this.conn.send({ t: 'ping', ts: Date.now() });
    }, 3000);
  }

  isOpen() { return !!(this.conn && this.conn.open); }

  connect() {
    if (!this.alive) return;
    this.onStatus?.('connecting');
    const conn = this.peer.connect(PREFIX + this.room.toLowerCase(), { reliable: true, serialization: 'json' });
    this.conn = conn;
    conn.on('open', () => {
      conn.send({ t: 'hello', id: this.clientId, ...this.hello() });
      this.onStatus?.('open');
    });
    conn.on('data', (msg) => this.onMessage?.(msg));
    conn.on('close', () => { if (this.conn === conn) { this.onStatus?.('closed'); this.retry(); } });
  }

  retry(delay = 2000) {
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => {
      if (!this.alive || this.isOpen()) return;
      if (this.peer.disconnected && !this.peer.destroyed) this.peer.reconnect();
      if (this.peer.open) this.connect();
    }, delay);
  }

  send(msg) {
    if (this.isOpen()) this.conn.send(msg);
  }
}
