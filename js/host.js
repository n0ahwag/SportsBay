// Bildschirm (Laptop/iPad): Lobby, Spieler, Verbindung zu den Handys, Bowling-Spiel.
import qrcode from '../lib/qrcode.mjs';
import { HostNet, peerParamsSuffix } from './net.js';
import { Sound } from './sound.js';
import { PointerSwing } from './motion.js';
import { BowlingGame } from './bowling/game.js';
import { icon, hydrateIcons, PIN_MARK } from './icons.js';

hydrateIcons();
for (const el of document.querySelectorAll('[data-pin]')) el.innerHTML = PIN_MARK;

const COLORS = ['#ff5a5f', '#2ec4b6', '#ffb400', '#8a6cff'];
const MAX_PLAYERS = 4;
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const sound = new Sound();
let players = []; // { id, name, color, clientId|null, connected }
let mode = 'lobby'; // 'lobby' | 'game' | 'over'
let nextId = 1;

const game = new BowlingGame({
  container: $('#view'),
  hud: { root: $('#hud'), scoreboard: $('#scoreboard'), turn: $('#turn'), hint: $('#hint'), big: $('#big'), info: $('#info') },
  sound,
  onState: () => {
    if (game.phase === 'over' && mode === 'game') showResults();
    broadcast();
  },
  onBuzz: (playerId, kind) => {
    const p = players.find((q) => q.id === playerId);
    if (p?.clientId) net.send(p.clientId, { t: 'buzz', kind });
  },
});

// ---------- Netzwerk ----------

const net = new HostNet({
  onOpen: (room) => showJoinInfo(room),
  onJoin: (clientId, hello) => {
    let p = players.find((q) => q.clientId === clientId);
    const name = cleanName(hello.name);
    if (p) {
      p.connected = true;
      if (name) p.name = name;
      game.updatePlayer(p.id, { name: p.name });
    } else if (mode !== 'game' && players.length < MAX_PLAYERS) {
      p = addPlayer(name, clientId);
      sound.jingle('join');
    }
    renderLobby();
    broadcast();
  },
  onLeave: (clientId) => {
    const p = players.find((q) => q.clientId === clientId);
    if (p) p.connected = false;
    renderLobby();
    broadcast();
  },
  onMessage: (clientId, msg) => handleMessage(clientId, msg),
  onSignal: (st, err) => setSignal(st, err),
});

function initial(name) {
  return (String(name).trim()[0] || '?').toUpperCase();
}

function cleanName(n) {
  return String(n || '').replace(/\s+/g, ' ').trim().slice(0, 14);
}

function addPlayer(name, clientId) {
  const used = new Set(players.map((p) => p.color));
  const color = COLORS.find((c) => !used.has(c)) || COLORS[players.length % COLORS.length];
  const p = { id: 'p' + nextId++, name: name || `Spieler ${players.length + 1}`, color, clientId, connected: !!clientId };
  players.push(p);
  return p;
}

function controllingPlayer(clientId) {
  // Wer darf gerade werfen? Der Spieler am Zug mit eigenem Handy – oder jeder, wenn der Spieler kein (verbundenes) Handy hat.
  if (mode !== 'game') return null;
  const cur = players.find((p) => p.id === game.cur?.id);
  if (!cur) return null;
  if (clientId === 'local') return !cur.clientId || !cur.connected ? cur : null;
  if (cur.clientId === clientId) return cur;
  if (!cur.clientId || !cur.connected) return cur;
  return null;
}

function handleMessage(clientId, msg) {
  const me = players.find((p) => p.clientId === clientId);
  switch (msg.t) {
    case 'rename':
      if (me) { me.name = cleanName(msg.name) || me.name; game.updatePlayer(me.id, { name: me.name }); renderLobby(); broadcast(); }
      return;
    case 'start':
      if (mode === 'lobby') startGame();
      return;
    case 'again':
      if (mode === 'over') startGame();
      return;
    case 'lobby':
      if (mode === 'over') backToLobby();
      return;
  }
  if (!controllingPlayer(clientId)) return;
  switch (msg.t) {
    case 'nudge': game.nudge(msg.kind, Math.sign(msg.dir) || 0); break;
    case 'swing':
      if (msg.s === 'start') game.swingStart();
      else game.swingCancel(msg.reason);
      break;
    case 'arm': game.arm(Number(msg.a) || 0); break;
    case 'throw': {
      const r = game.throwBall({ power: Number(msg.power) || 0, spin: Number(msg.spin) || 0, dir: Number(msg.dir) || 0, sens: String(msg.sens || 'mid') });
      if (r) net.send(clientId, { t: 'thrown', ...r });
      break;
    }
  }
}

function broadcast() {
  const gs = mode === 'lobby' ? null : game.publicState();
  net.broadcast((clientId) => {
    const me = players.find((p) => p.clientId === clientId);
    return {
      t: 'state',
      mode,
      you: me ? { id: me.id, name: me.name, color: me.color } : null,
      canControl: !!controllingPlayer(clientId) && game.phase === 'aim',
      players: players.map((p) => ({ id: p.id, name: p.name, color: p.color, connected: p.connected, phone: !!p.clientId })),
      game: gs,
      ranking: mode === 'over' ? game.ranking : null,
    };
  });
  updateLocalControls();
}

// ---------- Lobby ----------

function controllerUrl(room) {
  const u = new URL('controller.html', location.href);
  return `${u.origin}${u.pathname}?r=${room}${peerParamsSuffix()}`;
}

function showJoinInfo(room) {
  const url = controllerUrl(room);
  const qr = qrcode(0, 'M');
  qr.addData(url);
  qr.make();
  const svg = qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
  $('#qr').innerHTML = svg;
  $('#qrMini .qr-pop-code').innerHTML = svg;
  $('#roomCode').textContent = room;
  $('#roomMini').textContent = room;
  $('#joinUrl').textContent = url.replace(/^https?:\/\//, '').replace(/\?.*$/, '');
  $('#joinUrl').title = url;
  const insecure = location.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(location.hostname);
  $('#joinStatus').textContent = insecure
    ? 'Diese Seite läuft ohne HTTPS. iPhones geben dann keine Bewegungssensoren frei.'
    : 'Kein App-Download nötig. Bis zu 4 Spieler.';
  $('#joinStatus').classList.toggle('warn', insecure);
}

function setSignal(st, err) {
  const el = $('#joinStatus');
  if (st === 'online') return; // onOpen zeigt QR-Code und Hinweis
  el.classList.add('warn');
  el.textContent = st === 'offline'
    ? `Vermittlungsdienst nicht erreichbar${err?.type ? ` (${err.type})` : ''}. Internetverbindung prüfen, neuer Versuch läuft …`
    : st === 'reconnecting' ? 'Verbindung zum Vermittlungsdienst unterbrochen, verbinde neu …'
      : 'Verbinde mit dem Vermittlungsdienst …';
}

function renderLobby() {
  const slots = [];
  for (let i = 0; i < MAX_PLAYERS; i++) {
    const p = players[i];
    if (!p) { slots.push('<li class="slot empty"><span class="avatar empty"></span>Freier Platz</li>'); continue; }
    const st = !p.clientId
      ? `<span class="chip">${icon('mouse')}Maus oder Finger</span>`
      : p.connected ? `<span class="chip ok"><span class="dot"></span>Handy verbunden</span>`
        : `<span class="chip bad"><span class="dot"></span>Handy getrennt</span>`;
    slots.push(`<li class="slot"><span class="avatar" style="--c:${p.color}">${esc(initial(p.name))}</span>
      <div class="slot-main"><span class="nm">${esc(p.name)}</span>${st}</div>
      ${mode !== 'game' ? `<button class="icon-btn rm" data-rm="${p.id}" title="Entfernen">${icon('close')}</button>` : ''}</li>`);
  }
  $('#slots').innerHTML = slots.join('');
  $('#playerCount').textContent = `${players.length} / ${MAX_PLAYERS}`;
  $('#startBtn').disabled = players.length === 0;
  $('#guestBtn').disabled = players.length >= MAX_PLAYERS;
}

$('#slots').addEventListener('click', (e) => {
  const id = e.target.closest('[data-rm]')?.dataset.rm;
  if (!id) return;
  players = players.filter((p) => p.id !== id);
  renderLobby();
  broadcast();
});

$('#guestBtn').addEventListener('click', () => {
  sound.unlock();
  if (players.length < MAX_PLAYERS) addPlayer(`Gast ${players.filter((p) => !p.clientId).length + 1}`, null);
  renderLobby();
  broadcast();
});

$('#startBtn').addEventListener('click', () => { sound.unlock(); startGame(); });

function startGame() {
  if (players.length === 0) return;
  mode = 'game';
  $('#lobby').classList.add('hidden');
  $('#results').classList.add('hidden');
  $('#topbar').classList.remove('hidden');
  game.start(players);
  renderLobby();
  broadcast();
}

function showResults() {
  mode = 'over';
  const r = game.ranking;
  $('#winnerLine').textContent = r.length > 1 ? `${r[0].name} gewinnt!` : `${r[0].total} Punkte`;
  $('#ranking').innerHTML = r.map((p, i) =>
    `<li><span class="pos">${i + 1}</span><span class="avatar sm" style="--c:${p.color}">${esc(initial(p.name))}</span><span class="nm">${esc(p.name)}</span><span class="pts">${p.total}</span></li>`).join('');
  setTimeout(() => $('#results').classList.remove('hidden'), 1200);
  renderLobby();
}

function backToLobby() {
  mode = 'lobby';
  $('#results').classList.add('hidden');
  $('#hud').classList.add('hidden');
  $('#topbar').classList.add('hidden');
  $('#lobby').classList.remove('hidden');
  renderLobby();
  broadcast();
}

$('#againBtn').addEventListener('click', () => { sound.unlock(); startGame(); });
$('#lobbyBtn').addEventListener('click', backToLobby);

// ---------- Ton, Vollbild ----------

function updateSoundBtn() {
  const on = !(sound.muted || !sound.ready);
  if ($('#soundBtn').dataset.on !== String(on)) { $('#soundBtn').innerHTML = icon(on ? 'volume' : 'mute'); $('#soundBtn').dataset.on = String(on); }
  $('#soundBtn').title = !sound.ready ? 'Klicken für Ton' : sound.muted ? 'Ton an' : 'Ton aus';
}
$('#soundBtn').addEventListener('click', (e) => {
  e.stopPropagation();
  if (!sound.ready) sound.unlock(); else sound.setMuted(!sound.muted);
  setTimeout(updateSoundBtn, 50);
});
$('#fsBtn').addEventListener('click', (e) => {
  e.stopPropagation();
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen?.();
});
$('#qrMiniBtn').addEventListener('click', (e) => { e.stopPropagation(); $('#qrMini').classList.toggle('hidden'); });
window.addEventListener('pointerdown', () => { sound.unlock(); setTimeout(updateSoundBtn, 50); }, { capture: true });
window.addEventListener('keydown', () => sound.unlock(), { capture: true });
setInterval(updateSoundBtn, 1500);

// ---------- Steuerung ohne Handy (Maus/Touch/Tastatur) ----------

const pointer = new PointerSwing();
const view = $('#view');

function updateLocalControls() {
  view.classList.toggle('local', !!controllingPlayer('local') && game.phase === 'aim');
}

view.addEventListener('pointerdown', (e) => {
  if (!controllingPlayer('local') || game.phase !== 'aim') return;
  view.setPointerCapture(e.pointerId);
  pointer.begin(e.clientX, e.clientY);
  game.swingStart();
});
view.addEventListener('pointermove', (e) => {
  if (!pointer.active) return;
  pointer.move(e.clientX, e.clientY, performance.now(), view.clientHeight * 0.25);
  game.arm(pointer.armAngle);
});
const endPointer = () => {
  if (!pointer.active) return;
  const r = pointer.end(performance.now(), view.clientHeight * 0.25);
  if (r.ok) game.throwBall({ ...r, sens: localSens }); else game.swingCancel(r.reason);
};
view.addEventListener('pointerup', endPointer);
view.addEventListener('pointercancel', endPointer);

const held = new Set();
window.addEventListener('keydown', (e) => {
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (['ArrowLeft', 'ArrowRight', 'a', 'd'].includes(k)) { held.add(k); e.preventDefault(); }
});
window.addEventListener('keyup', (e) => held.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key));
setInterval(() => {
  if (!held.size || !controllingPlayer('local')) return;
  if (held.has('ArrowLeft')) game.nudge('x', -1);
  if (held.has('ArrowRight')) game.nudge('x', 1);
  if (held.has('a')) game.nudge('angle', -1);
  if (held.has('d')) game.nudge('angle', 1);
}, 50);

let localSens = localStorage.getItem('sb-sens-local') || 'mid';
function renderLocalSens() {
  for (const b of document.querySelectorAll('#localSensSeg button')) b.classList.toggle('on', b.dataset.v === localSens);
}
for (const b of document.querySelectorAll('#localSensSeg button')) {
  b.addEventListener('click', () => { localSens = b.dataset.v; localStorage.setItem('sb-sens-local', localSens); renderLocalSens(); });
}
renderLocalSens();

renderLobby();

// Testzugang für automatisierte Prüfungen
window.__sb = { game, players: () => players, startGame, addGuest: () => $('#guestBtn').click() };
