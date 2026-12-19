// Bildschirm (Laptop/iPad): Start, lokale Lobby, Online-Lobby, Verbindung zu den Handys, Bowling-Spiel.
import qrcode from '../lib/qrcode.mjs';
import { HostNet, peerParamsSuffix } from './net.js';
import { Sound } from './sound.js';
import { PointerSwing } from './motion.js';
import { BowlingGame } from './bowling/game.js';
import { PongGame, CPU_LEVELS } from './pingpong/game.js';
import { HoopsGame } from './basketball/game.js';
import { TennisGame, CPU_LEVELS as TN_CPU } from './tennis/game.js';
import { VolleyGame, CPU_LEVELS as VB_CPU } from './volleyball/game.js';
import { icon, artSvg, hydrateIcons, hydrateArt, PIN_MARK, GOOGLE_MARK } from './icons.js';
import { MenuNav } from './nav.js';
import { getGfx } from './gfx/core.js';
import { loadFirebase, profile, onProfile, setGuestName, signInWithGoogle, signOutGoogle, authErrorText } from './online/fb.js';
import { OnlineSession, listPublicLobbies, normalizeCode, MAX_PER_SCREEN } from './online/session.js';
import { userData, onUserData, ensureUser, saveProfile, recordGame, leaderboard } from './online/profile.js';
import { UNLOCKS, isUnlocked, tierOf, START_RATING, countMarks, levelInfo, questState, msToNextDay, countDoubles, DAILY_BONUS, QUEST_ICONS } from './progress.js';

hydrateArt();
hydrateIcons();
for (const el of document.querySelectorAll('[data-pin]')) el.innerHTML = PIN_MARK;
for (const el of document.querySelectorAll('[data-google]')) el.outerHTML = GOOGLE_MARK;

const COLORS = ['#ff5a5f', '#2ec4b6', '#ffb400', '#8a6cff', '#4da3ff', '#ff7ac8', '#7bd389', '#ff9f43'];
const MAX_LOCAL = 4;
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const initial = (name) => (String(name || '').trim()[0] || '?').toUpperCase();

const sound = new Sound();
let view = 'home'; // home | local | online | room
let players = []; // Spieler an DIESEM Bildschirm: { id, name, color, clientId|null, connected }
let mode = 'lobby'; // lobby | game | over
let online = null; // OnlineSession
let nextId = 1;
let meId = null; // Spieler an diesem Bildschirm, dem das Profil gehört (bekommt XP, Kugel, Wertung)
let gameSeq = 0;

const gameOpts = () => ({
  container: $('#view'),
  hud: { root: $('#hud'), scoreboard: $('#scoreboard'), turn: $('#turn'), hint: $('#hint'), big: $('#big'), info: $('#info') },
  sound,
  onState: () => {
    if (game.phase === 'over' && mode === 'game') showResults();
    broadcast();
  },
  onBuzz: (playerId, kind) => {
    const p = players.find((q) => gid(q) === playerId);
    if (p?.clientId) net.send(p.clientId, { t: 'buzz', kind });
  },
});
const bowling = new BowlingGame(gameOpts());
let pong = null; // Tischtennis wird erst beim ersten Spiel erzeugt
let hoops = null; // Basketball ebenso
let tennis = null; // Tennis ebenso
let volley = null; // Beachvolleyball ebenso
let game = bowling;
const SPORTS = { bowling: 'Bowling', pingpong: 'Tischtennis', basketball: 'Basketball', tennis: 'Tennis', volleyball: 'Volleyball' };
/** Duell-Sportarten (Schlägersport und Volleyball): höchstens zwei Spieler, Schwung mit dem Handy */
const isRacketSport = (s) => s === 'pingpong' || s === 'tennis' || s === 'volleyball';
let sport = SPORTS[localStorage.getItem('sb-sport')] ? localStorage.getItem('sb-sport') : 'bowling';
let ppCpu = CPU_LEVELS[localStorage.getItem('sb-pp-cpu')] ? localStorage.getItem('sb-pp-cpu') : 'mid';
let ppPoints = [5, 11, 21].includes(Number(localStorage.getItem('sb-pp-points'))) ? Number(localStorage.getItem('sb-pp-points')) : 11;
let tnCpu = TN_CPU[localStorage.getItem('sb-tn-cpu')] ? localStorage.getItem('sb-tn-cpu') : 'mid';
let tnGames = [1, 3, 5].includes(Number(localStorage.getItem('sb-tn-games'))) ? Number(localStorage.getItem('sb-tn-games')) : 3;
let vbCpu = VB_CPU[localStorage.getItem('sb-vb-cpu')] ? localStorage.getItem('sb-vb-cpu') : 'mid';
let vbPoints = [7, 15, 21].includes(Number(localStorage.getItem('sb-vb-points'))) ? Number(localStorage.getItem('sb-vb-points')) : 15;

/** Aktives Spiel umschalten (jedes Spiel hat seine eigene 3D-Szene) */
function useGame(kind) {
  const next = kind === 'pingpong' ? (pong ??= new PongGame(gameOpts()))
    : kind === 'basketball' ? (hoops ??= new HoopsGame(gameOpts()))
      : kind === 'tennis' ? (tennis ??= new TennisGame(gameOpts()))
        : kind === 'volleyball' ? (volley ??= new VolleyGame(gameOpts())) : bowling;
  if (next === game) return game;
  game.stop?.();
  game = next;
  bowling.setActive(game === bowling);
  pong?.setActive(game === pong);
  hoops?.setActive(game === hoops);
  tennis?.setActive(game === tennis);
  volley?.setActive(game === volley);
  return game;
}

/** Das laufende Duell-Spiel (Tischtennis, Tennis oder Volleyball), sonst null */
function racketGame() { return game && (game === pong || game === tennis || game === volley) ? game : null; }

/** Spieler-ID im Spiel: online mit Bildschirm-Kennung davor, damit sie überall eindeutig ist. */
function gid(p) { return online ? `${online.sid}~${p.id}` : p.id; }

// ---------- Ansichten ----------

const OVERLAYS = { home: '#home', local: '#lobby', online: '#online', room: '#room' };
function show(v) {
  view = v;
  for (const [k, sel] of Object.entries(OVERLAYS)) $(sel).classList.toggle('hidden', !(k === v && mode !== 'game'));
  if (v === 'online') refreshLobbies();
  if (nav.cur) { nav.clear(); setTimeout(() => nav.set(nav.first(nav.items())), 50); }
  broadcast();
}

// ---------- Menüs per Handy (Steuerkreuz) oder Pfeiltasten ----------

const nav = new MenuNav({
  root: () => {
    const dlg = document.querySelector('dialog[open]');
    if (dlg) return dlg;
    if (mode === 'over') return $('#results');
    if (mode === 'game') return null;
    return $(OVERLAYS[view]);
  },
  back: () => {
    const dlg = document.querySelector('dialog[open]');
    if (dlg) { dlg.close(); return; }
    if (mode !== 'lobby') return;
    if (view === 'local' || view === 'online') show('home');
  },
});

window.addEventListener('keydown', (e) => {
  if (mode === 'game') return;
  const typing = e.target.matches?.('input');
  const dirs = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
  if (dirs[e.key] && !(typing && (e.key === 'ArrowLeft' || e.key === 'ArrowRight'))) {
    e.preventDefault();
    if (typing) e.target.blur();
    nav.move(dirs[e.key]);
  } else if (e.key === 'Enter' && nav.cur && !typing) {
    e.preventDefault();
    nav.ok();
  } else if (e.key === 'Escape' && !document.querySelector('dialog[open]') && !typing) {
    nav.back();
  }
});

let toastTimer;
function toast(text, kind = '') {
  const el = $('#toast');
  el.textContent = text;
  el.className = `toast show ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = 'toast hidden'; }, 3800);
}

// ---------- Handys (Verbindung über PeerJS) ----------

const net = new HostNet({
  onOpen: (room) => showJoinInfo(room),
  onJoin: (clientId, hello) => {
    let p = players.find((q) => q.clientId === clientId);
    const name = cleanName(hello.name);
    const hand = hello.hand === 'L' || hello.hand === 'R' ? hello.hand : null;
    if (p) {
      if (hand) p.hand = hand;
      p.connected = true;
      if (name) p.name = name;
      game.updatePlayer(gid(p), { name: p.name });
    } else if (mode !== 'game' && players.length < seatLimit()) {
      p = addPlayer(name, clientId);
      if (hand) p.hand = hand;
      sound.jingle('join');
    }
    playersChanged();
  },
  onLeave: (clientId) => {
    const p = players.find((q) => q.clientId === clientId);
    if (p) p.connected = false;
    playersChanged();
  },
  onMessage: (clientId, msg) => handleMessage(clientId, msg),
  onSignal: (st, err) => setSignal(st, err),
});

function setSignal(st, err) {
  if (st === 'online') return; // onOpen zeigt QR-Code und Hinweis
  for (const el of $$('.join-status')) {
    el.classList.add('warn');
    el.textContent = st === 'offline'
      ? `Vermittlungsdienst für Handys nicht erreichbar${err?.type ? ` (${err.type})` : ''}. Neuer Versuch läuft …`
      : st === 'reconnecting' ? 'Verbindung zum Vermittlungsdienst unterbrochen, verbinde neu …'
        : 'Verbinde mit dem Vermittlungsdienst …';
  }
}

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
  for (const el of $$('.qr-target')) el.innerHTML = svg;
  for (const el of $$('.phone-code')) el.textContent = room;
  for (const el of $$('.join-url')) { el.textContent = url.replace(/^https?:\/\//, '').replace(/\?.*$/, ''); el.title = url; }
  const insecure = location.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(location.hostname);
  for (const el of $$('.join-status')) {
    el.textContent = insecure ? 'Diese Seite läuft ohne HTTPS. iPhones geben dann keine Bewegungssensoren frei.' : el.closest('#room') ? '' : 'Kein App-Download nötig. Bis zu 4 Spieler.';
    el.classList.toggle('warn', insecure);
  }
}

function cleanName(n) {
  return String(n || '').replace(/\s+/g, ' ').trim().slice(0, 14);
}

/** Wie viele Spieler dürfen an diesem Bildschirm sitzen? */
function seatLimit() {
  if (!online?.meta) return MAX_LOCAL;
  if (online.meta.ranked) return 1; // Ranked: ein Spieler pro Bildschirm, der Profilbesitzer
  const others = online.allPlayers().filter((p) => p.sid !== online.sid).length;
  return Math.max(0, Math.min(MAX_PER_SCREEN, online.meta.max - others));
}

function addPlayer(name, clientId) {
  const used = new Set(players.map((p) => p.color));
  const color = COLORS.find((c) => !used.has(c)) || COLORS[players.length % COLORS.length];
  const p = { id: 'p' + nextId++, name: name || `Spieler ${players.length + 1}`, color, clientId, connected: !!clientId, order: Date.now() + nextId };
  players.push(p);
  return p;
}

function playersChanged() {
  if (!players.some((p) => p.id === meId)) meId = players[0]?.id || null;
  renderLobby();
  if (online) {
    pushLocalPlayers();
    renderRoom();
  }
  broadcast();
}

function pushLocalPlayers() {
  const ranked = !!online?.meta?.ranked;
  online?.setLocalPlayers(players.map((p) => {
    const me = p.id === meId;
    return { id: p.id, name: p.name, phone: !!p.clientId, connected: p.connected, order: p.order, me, ball: me ? myBall() : 'classic', rating: me && ranked ? myRating() : undefined, hand: p.hand || 'R' };
  }));
}

/** Gewählte Kugel des Profils (nur wenn freigeschaltet) */
function myBall() {
  const u = userData();
  return u && isUnlocked(u.ball, u.level) ? u.ball : 'classic';
}
function myRating(mode = 'bowling') {
  return userData()?.ranked?.[mode]?.rating ?? START_RATING;
}
function isRanked() { return !!online?.meta?.ranked; }
// Tischtennis online: Laufzeit zum anderen Bildschirm messen (für den Ausgleich beim Ballflug)
setInterval(() => { if (online && mode === 'game' && racketGame()) online.publish({ ppPing: performance.now() }); }, 1500);

function controllingPlayer(clientId) {
  // Wer darf gerade werfen? Der Spieler am Zug mit eigenem Handy – oder jeder, wenn der Spieler kein (verbundenes) Handy hat.
  if (mode !== 'game' || !game.cur || game.isRemote) return null;
  const cur = players.find((p) => gid(p) === game.cur.id);
  if (!cur) return null;
  if (clientId === 'local') return !cur.clientId || !cur.connected ? cur : null;
  if (cur.clientId === clientId) return cur;
  if (!cur.clientId || !cur.connected) return cur;
  return null;
}

function canManage() { return !online || online.isHost; }

function handleMessage(clientId, msg) {
  const me = players.find((p) => p.clientId === clientId);
  switch (msg.t) {
    case 'rename':
      if (me) { me.name = cleanName(msg.name) || me.name; game.updatePlayer(gid(me), { name: me.name }); playersChanged(); }
      return;
    case 'hand':
      if (me && (msg.hand === 'R' || msg.hand === 'L')) { me.hand = msg.hand; playersChanged(); }
      return;
    case 'pp':
      if (me && mode === 'game' && racketGame()) {
        const r = racketGame().stroke(gid(me), { stroke: msg.stroke, power: Number(msg.power) || 0, lat: Math.min(0.37, Math.max(0, Number(msg.lat) || 0)) + 0.03 });
        if (r) net.send(clientId, { t: 'pphit', ...r });
      }
      return;
    case 'nav':
      if (mode !== 'game' && ['up', 'down', 'left', 'right', 'ok', 'back'].includes(msg.k)) nav.handle(msg.k);
      return;
    case 'start':
      if (mode === 'lobby' && canManage()) startGame();
      return;
    case 'again':
      if (mode === 'over' && canManage()) startGame();
      return;
    case 'lobby':
      if (mode === 'over' && canManage()) backToLobby();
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
      you: me ? { id: gid(me), name: me.name, color: me.color, hand: me.hand || null } : null,
      sport: online ? (online.meta?.game || 'bowling') : sport,
      canControl: !!controllingPlayer(clientId) && game.phase === 'aim',
      canStart: canManage() && (view === 'local' || view === 'room' || mode !== 'lobby'),
      online: online ? { name: online.meta?.name || '', host: online.isHost } : null,
      players: players.map((p) => ({ id: gid(p), name: p.name, color: p.color, connected: p.connected, phone: !!p.clientId })),
      game: gs,
      ranking: mode === 'over' ? game.ranking : null,
    };
  });
  updateLocalControls();
  document.body.classList.toggle('in-game', mode !== 'lobby');
  document.body.classList.toggle('has-remote', players.some((p) => p.clientId && p.connected));
}

// ---------- Spieler-Liste (lokal und online) ----------

function slotsHtml(limit) {
  const out = [];
  for (let i = 0; i < Math.max(limit, players.length); i++) {
    const p = players[i];
    if (!p) { out.push('<li class="slot empty"><span class="avatar empty"></span>Freier Platz</li>'); continue; }
    const st = !p.clientId
      ? `<span class="chip">${icon('mouse')}Maus oder Finger</span>`
      : p.connected ? '<span class="chip ok"><span class="dot"></span>Handy verbunden</span>'
        : '<span class="chip bad"><span class="dot"></span>Handy getrennt</span>';
    const me = p.id === meId
      ? `<span class="tag me" title="Bekommt die XP deines Profils">${icon('star')}Dein Profil</span>`
      : players.length > 1 && mode !== 'game' ? `<button class="tag me-pick" data-me="${p.id}" title="Diesem Spieler dein Profil zuordnen">${icon('star')}Das bin ich</button>` : '';
    const showHand = isRacketSport(online ? online.meta?.game : sport);
    const hand = !showHand ? '' : p.clientId
      ? `<span class="chip hand ${p.hand ? '' : 'warn'}">${p.hand ? (p.hand === 'L' ? 'Linkshänder' : 'Rechtshänder') : 'Hand am Handy wählen'}</span>`
      : `<button class="chip hand pick" data-hand="${p.id}" title="Schlaghand wechseln">${(p.hand || 'R') === 'L' ? 'Linkshänder' : 'Rechtshänder'}</button>`;
    out.push(`<li class="slot"><span class="avatar" style="--c:${p.color}">${esc(initial(p.name))}</span>
      <div class="slot-main"><span class="nm">${esc(p.name)}${me}</span><span class="slot-chips">${st}${hand}</span></div>
      ${mode !== 'game' ? `<button class="icon-btn rm" data-rm="${p.id}" title="Entfernen">${icon('close')}</button>` : ''}</li>`);
  }
  return out.join('');
}

function renderHomePlayers() {
  $('#homePlayers').innerHTML = players.map((p, i) => `<li class="pchip ${p.clientId && !p.connected ? 'off' : ''}" style="--c:${p.color}">
    <span class="avatar" style="--c:${p.color}">${esc(initial(p.name))}</span><div><b>P${i + 1}</b><span class="nm">${esc(p.name)}</span></div></li>`).join('');
}

function renderLobby() {
  renderHomePlayers();
  const lim = isRacketSport(sport) ? 2 : MAX_LOCAL;
  $('#slots').innerHTML = slotsHtml(lim);
  $('#playerCount').textContent = `${players.length} / ${lim}`;
  const tooMany = isRacketSport(sport) && players.length > 2;
  $('#startBtn').disabled = players.length === 0 || tooMany;
  $('#ppNote').textContent = sport === 'basketball' ? 'Ihr werft abwechselnd: jeder 5 Bälle pro Position, dann geht es zur nächsten Position.'
    : !isRacketSport(sport) ? ''
    : tooMany ? `${SPORTS[sport]} ist für 1 oder 2 Spieler – bitte Spieler entfernen.`
      : players.length === 2 ? (sport === 'tennis' ? 'Zwei Spieler: Spieler 1 spielt vorne, Spieler 2 auf der anderen Seite des Netzes.'
        : sport === 'volleyball' ? 'Zwei Spieler: Jeder bekommt einen Computer-Partner, ihr spielt auf verschiedenen Seiten des Netzes.'
          : 'Zwei Spieler: Spieler 1 steht vorne, Spieler 2 hinten am Tisch.')
        : sport === 'volleyball' ? 'Allein? Dann spielst du mit einem Computer-Partner gegen ein Computer-Team.' : 'Allein? Dann spielst du gegen den Computer.';
  $('#ppNote').classList.toggle('warn', tooMany);
  for (const b of $$('.guest-btn')) b.disabled = players.length >= seatLimit();
}

for (const list of ['#slots', '#mySlots']) {
  $(list).addEventListener('click', (e) => {
    const meBtn = e.target.closest('[data-me]')?.dataset.me;
    if (meBtn) { meId = meBtn; playersChanged(); return; }
    const handBtn = e.target.closest('[data-hand]')?.dataset.hand;
    if (handBtn) {
      const p = players.find((q) => q.id === handBtn);
      if (p) { p.hand = (p.hand || 'R') === 'R' ? 'L' : 'R'; playersChanged(); }
      return;
    }
    const id = e.target.closest('[data-rm]')?.dataset.rm;
    if (!id) return;
    const p = players.find((q) => q.id === id);
    if (p?.clientId) net.send(p.clientId, { t: 'kicked' });
    players = players.filter((q) => q.id !== id);
    playersChanged();
  });
}

for (const b of $$('.guest-btn')) {
  b.addEventListener('click', () => {
    sound.unlock();
    if (players.length < seatLimit()) {
      // Der erste Spieler trägt das Profil und heißt darum wie das Profil
      const own = !players.length && userData()?.loaded ? cleanName(userData().name) : '';
      addPlayer(own || `Gast ${players.filter((p) => !p.clientId).length + 1}`, null);
    }
    playersChanged();
  });
}

$('#startBtn').addEventListener('click', () => { sound.unlock(); startGame(); });

// ---------- Spielablauf ----------

function startGame() {
  if (online) {
    if (!online.isHost) return;
    if (!online.allPlayers().length) { toast('Es ist noch kein Spieler in der Lobby.'); return; }
    if (isRanked() && online.allPlayers().length < 2) { toast('Ranked braucht mindestens 2 Spieler.'); return; }
    if (isRacketSport(online.meta?.game) && online.allPlayers().length !== 2) { toast(`${SPORTS[online.meta.game]} online braucht genau 2 Spieler.`); return; }
    online.startGame(COLORS).catch((e) => toast('Start fehlgeschlagen: ' + e.message, 'bad'));
    return; // Start kommt für alle über Firebase (startOnlineGame)
  }
  if (players.length === 0) return;
  if (isRacketSport(sport) && players.length > 2) { toast(`${SPORTS[sport]} ist für 1 oder 2 Spieler. Bitte Spieler entfernen.`); return; }
  mode = 'game';
  hideOverlays();
  gameSeq++;
  useGame(sport);
  if (sport === 'pingpong') {
    pong.start(players.map((p) => ({ id: p.id, name: p.name, color: p.color, guest: !p.clientId || !p.connected, hand: p.hand || 'R' })), { cpu: ppCpu, points: ppPoints });
  } else if (sport === 'tennis') {
    tennis.start(players.map((p) => ({ id: p.id, name: p.name, color: p.color, guest: !p.clientId || !p.connected, hand: p.hand || 'R' })), { cpu: tnCpu, games: tnGames });
  } else if (sport === 'volleyball') {
    volley.start(players.map((p) => ({ id: p.id, name: p.name, color: p.color, guest: !p.clientId || !p.connected, hand: p.hand || 'R' })), { cpu: vbCpu, points: vbPoints });
  } else if (sport === 'basketball') {
    hoops.start(players.map((p) => ({ id: p.id, name: p.name, color: p.color, guest: !p.clientId || !p.connected })));
  } else {
    game.start(players.map((p) => ({ id: p.id, name: p.name, color: p.color, guest: !p.clientId, ball: p.id === meId ? myBall() : 'classic' })), { frames: 10 });
  }
  renderLobby();
  broadcast();
}

function hideOverlays() {
  for (const sel of Object.values(OVERLAYS)) $(sel).classList.add('hidden');
  $('#results').classList.add('hidden');
  $('#topbar').classList.remove('hidden');
}

function startOnlineGame(g) {
  const list = (g.order || []).map((pid) => {
    const p = g.players?.[pid] || {};
    const local = p.sid === online.sid;
    return { id: pid, name: p.name || 'Spieler', color: p.color || COLORS[0], guest: local && !p.phone, ball: p.ball || 'classic', local, hand: p.hand || 'R' };
  });
  // Farben der eigenen Spieler übernehmen (für die Handys)
  for (const p of players) {
    const gp = g.players?.[gid(p)];
    if (gp) p.color = gp.color;
  }
  mode = 'game';
  hideOverlays();
  if (g.game === 'pingpong') {
    useGame('pingpong');
    pong.start(list, { points: g.points, net: { send: (ev) => online?.ppEvent(ev) } });
    renderLobby();
    broadcast();
    return;
  }
  if (g.game === 'tennis') {
    useGame('tennis');
    tennis.start(list, { games: [1, 3, 5].includes(g.games) ? g.games : 3, net: { send: (ev) => online?.ppEvent(ev) } });
    renderLobby();
    broadcast();
    return;
  }
  if (g.game === 'volleyball') {
    useGame('volleyball');
    volley.start(list, { points: [7, 15, 21].includes(g.points) ? g.points : 15, net: { send: (ev) => online?.ppEvent(ev) } });
    renderLobby();
    broadcast();
    return;
  }
  if (g.game === 'basketball') {
    useGame('basketball');
    hoops.start(list, {
      sync: {
        publish: (m, important) => online?.publish(m, { important: !!important }),
        roll: (pid, i, k, data) => online?.roll(pid, i, k, data),
      },
    });
    renderLobby();
    broadcast();
    return;
  }
  useGame('bowling');
  game.start(list, {
    frames: g.frames,
    sync: {
      publish: (m) => online?.publish(m),
      roll: (pid, i, k, snap, gutter) => online?.roll(pid, i, k, snap, gutter),
    },
  });
  renderLobby();
  broadcast();
}

/** Siegerzeile Basketball: bei gleich vielen Treffern entscheiden die Swishes */
function hoopsWinner(r) {
  if (r.length < 2) return `${r[0].total} von 25 Treffern`;
  if (r[0].total > r[1].total) return `${r[0].name} gewinnt mit ${r[0].total} Treffern!`;
  if (r[0].swishes > r[1].swishes) return `${r[0].name} gewinnt – mehr Swishes!`;
  return `Unentschieden mit ${r[0].total} Treffern!`;
}

function showResults() {
  mode = 'over';
  const r = game.ranking;
  $('#winnerLine').textContent = game.kind === 'pingpong' || game.kind === 'volleyball' ? `${r[0].name} gewinnt ${r[0].total} : ${r[1].total}!`
    : game.kind === 'tennis' ? (r.length > 1 ? `${r[0].name} gewinnt ${r[0].total} : ${r[1].total} Spiele!` : `${r[0].total} Spiele`)
    : game.kind === 'basketball' ? hoopsWinner(r)
      : r.length > 1 ? `${r[0].name} gewinnt!` : `${r[0].total} Punkte`;
  $('#ranking').innerHTML = r.map((p, i) =>
    `<li class="${p.gone ? 'gone' : ''}"><span class="pos">${i + 1}</span><span class="avatar sm" style="--c:${p.color}">${esc(initial(p.name))}</span><span class="nm">${esc(p.name)}${p.gone ? ' <small>(ausgestiegen)</small>' : ''}</span><span class="pts">${p.total}</span></li>`).join('');
  updateResultActions();
  setTimeout(() => { if (mode === 'over') $('#results').classList.remove('hidden'); }, 1200);
  if (online?.isHost) online.finishGame().catch(() => {});
  renderLobby();
  recordResult();
}

// ---------- XP und Wertung nach dem Spiel ----------

let recordedKey = null;
async function recordResult() {
  const card = $('#xpCard');
  card.classList.add('hidden');
  const me = players.find((p) => p.id === meId);
  if (!me) return;
  const id = gid(me);
  const gp = game.players.find((p) => p.id === id);
  if (!gp || gp.gone) return;
  const key = online ? `${online.code}:${online.game?.round}:${online.game?.started || ''}` : `local:${gameSeq}`;
  if (recordedKey === key) return;
  recordedKey = key;

  const ranking = game.ranking;
  const mine = ranking.find((p) => p.id === id);
  const active = ranking.filter((p) => !p.gone || p.id === id);
  const place = 1 + active.filter((p) => p.total > mine.total).length;
  if (game.kind === 'pingpong') {
    card.innerHTML = '<div class="xp-saving"><span class="spinner sm"></span>XP werden gutgeschrieben …</div>';
    card.classList.remove('hidden');
    try {
      const before = userData();
      const res = await recordGame({
        game: 'pingpong', score: mine.total, place, players: active.length, smashes: gp.smashes, winners: gp.winners,
        against: ranking.find((p) => p.id !== id)?.total ?? 0, cpu: ranking.some((p) => p.cpu) ? ppCpu : null,
        strikes: 0, spares: 0, doubles: 0, online: !!online, ranked: false,
      });
      renderXpCard(res, before);
    } catch (e) {
      console.warn('recordGame', e);
      card.innerHTML = `<div class="xp-saving warn">XP konnten nicht gespeichert werden${navigator.onLine ? '' : ' (offline)'}.</div>`;
    }
    return;
  }
  if (game.kind === 'tennis') {
    card.innerHTML = '<div class="xp-saving"><span class="spinner sm"></span>XP werden gutgeschrieben …</div>';
    card.classList.remove('hidden');
    try {
      const before = userData();
      const res = await recordGame({
        game: 'tennis', score: mine.total, place, players: active.length, aces: gp.aces, winners: gp.winners, smashes: gp.smashes, won: gp.won,
        against: ranking.find((p) => p.id !== id)?.total ?? 0, cpu: ranking.some((p) => p.cpu) ? tnCpu : null,
        strikes: 0, spares: 0, doubles: 0, online: !!online, ranked: false,
      });
      renderXpCard(res, before);
    } catch (e) {
      console.warn('recordGame', e);
      card.innerHTML = `<div class="xp-saving warn">XP konnten nicht gespeichert werden${navigator.onLine ? '' : ' (offline)'}.</div>`;
    }
    return;
  }
  if (game.kind === 'volleyball') {
    card.innerHTML = '<div class="xp-saving"><span class="spinner sm"></span>XP werden gutgeschrieben …</div>';
    card.classList.remove('hidden');
    try {
      const before = userData();
      const res = await recordGame({
        // Asse, Angriffspunkte usw. zählt das Spiel pro Figur, sie stehen deshalb in der Rangliste
        game: 'volleyball', score: mine.total, place, players: active.length, aces: mine.aces, kills: mine.kills, digs: mine.digs, blocks: mine.blocks, smashes: mine.smashes,
        against: ranking.find((p) => p.id !== id)?.total ?? 0, cpu: ranking.some((p) => p.cpu) ? vbCpu : null,
        strikes: 0, spares: 0, doubles: 0, online: !!online, ranked: false,
      });
      renderXpCard(res, before);
    } catch (e) {
      console.warn('recordGame', e);
      card.innerHTML = `<div class="xp-saving warn">XP konnten nicht gespeichert werden${navigator.onLine ? '' : ' (offline)'}.</div>`;
    }
    return;
  }
  if (game.kind === 'basketball') {
    card.innerHTML = '<div class="xp-saving"><span class="spinner sm"></span>XP werden gutgeschrieben …</div>';
    card.classList.remove('hidden');
    try {
      const before = userData();
      let perfect = 0;
      for (let i = 0; i + 5 <= gp.shots.length; i += 5) if (gp.shots.slice(i, i + 5).every((v) => v === 1)) perfect++;
      const res = await recordGame({
        game: 'basketball', score: mine.total, place, players: active.length, swishes: gp.swishes, streak: gp.best, perfect,
        shots: gp.shots.length, strikes: 0, spares: 0, doubles: 0, online: !!online, ranked: false,
      });
      renderXpCard(res, before);
    } catch (e) {
      console.warn('recordGame', e);
      card.innerHTML = `<div class="xp-saving warn">XP konnten nicht gespeichert werden${navigator.onLine ? '' : ' (offline)'}.</div>`;
    }
    return;
  }
  const { strikes, spares } = countMarks(gp.rolls, game.frames);
  const ranked = isRanked();
  const info = online?.game?.players || {};
  const opponents = ranked
    ? ranking.filter((p) => p.id !== id && typeof info[p.id]?.rating === 'number').map((p) => ({ rating: info[p.id].rating, score: p.total }))
    : [];
  card.innerHTML = '<div class="xp-saving"><span class="spinner sm"></span>XP werden gutgeschrieben …</div>';
  card.classList.remove('hidden');
  try {
    const before = userData();
    const res = await recordGame({
      game: 'bowling', frames: game.frames, score: mine.total, strikes, spares, place, players: active.length,
      doubles: countDoubles(gp.rolls, game.frames), online: !!online,
      ranked, rankedMode: 'bowling', opponents, ratingAtStart: info[id]?.rating,
    });
    renderXpCard(res, before);
  } catch (e) {
    console.warn('recordGame', e);
    card.innerHTML = `<div class="xp-saving warn">XP konnten nicht gespeichert werden${navigator.onLine ? '' : ' (offline)'}.</div>`;
  }
}

function renderXpCard(res, before) {
  const u = userData();
  const lv = levelInfo(u?.xp ?? 0);
  const up = res.levelAfter > res.levelBefore;
  const parts = res.parts.map(([t, v]) => `<li><span>${esc(t)}</span><b>+${v}</b></li>`).join('');
  const questsDone = res.quests?.length || res.questBonus
    ? `<div class="quest-done"><span class="eyebrow">Tagesaufgabe geschafft</span>${(res.quests || []).map((q) => `<span class="qd">${icon('check')}${esc(q.text)}<b>+${q.xp} XP</b></span>`).join('')}${res.questBonus ? `<span class="qd bonus">${icon('star')}Alle Aufgaben erledigt<b>+${DAILY_BONUS} XP</b></span>` : ''}</div>` : '';
  const unlocks = res.unlocks.length
    ? `<div class="unlocks"><span class="eyebrow">Neu freigeschaltet</span>${res.unlocks.map((x) => `<span class="unlock">${x.kind === 'ball' ? `<span class="ball-sw ${x.id}"></span>` : icon(x.kind === 'feature' ? 'trophy' : 'plus')}${esc(x.name)}</span>`).join('')}</div>` : '';
  let rank = '';
  if (typeof res.rating === 'number') {
    const t = tierOf(res.rating);
    const tb = tierOf(res.ratingBefore);
    rank = `<div class="rank-delta"><span class="tier" style="--t:${t.color}">${icon('trophy')}${t.name}</span>
      <span class="rating">${res.rating}</span><span class="delta ${res.delta >= 0 ? 'pos' : 'neg'}">${res.delta >= 0 ? '+' : ''}${res.delta}</span>
      ${t.name !== tb.name ? `<span class="tier-change">${res.delta >= 0 ? 'Aufgestiegen!' : 'Abgestiegen'}</span>` : ''}</div>`;
  }
  $('#xpCard').innerHTML = `
    <div class="xp-head"><span class="xp-gain">+${res.xp} XP</span>${up ? `<span class="lvl-up">${icon('star')}Level ${res.levelAfter}!</span>` : `<span class="lvl">Level ${lv.level}</span>`}</div>
    <div class="xpbar"><span style="width:${Math.round(lv.pct * 100)}%"></span></div>
    <div class="xp-text">${lv.level >= 50 ? 'Höchstes Level erreicht' : `${lv.into} / ${lv.need} XP bis Level ${lv.level + 1}`}</div>
    <ul class="xp-parts">${parts}</ul>${questsDone}${unlocks}${rank}`;
  if (up) sound.jingle?.('join');
}

function updateResultActions() {
  const host = canManage();
  $('#resultActions').classList.toggle('hidden', !host);
  $('#resultWait').classList.toggle('hidden', host);
  $('#lobbyBtn').innerHTML = `${icon('users')}${online ? 'Zur Lobby' : 'Spieler ändern'}`;
}

function backToLobby() {
  if (online) {
    if (online.isHost) online.backToLobby().catch(() => {});
    return; // Rückkehr kommt für alle über Firebase
  }
  leaveGameView();
  show('local');
}

function leaveGameView() {
  game.stop();
  mode = 'lobby';
  $('#results').classList.add('hidden');
  $('#hud').classList.add('hidden');
  $('#topbar').classList.add('hidden');
  renderLobby();
}

$('#againBtn').addEventListener('click', () => { sound.unlock(); startGame(); });
$('#lobbyBtn').addEventListener('click', backToLobby);

$('#exitBtn').addEventListener('click', async (e) => {
  e.stopPropagation();
  if (online) {
    if (!confirm('Online-Spiel verlassen? Deine Spieler werden im laufenden Spiel übersprungen.')) return;
    await leaveOnline();
    return;
  }
  if (mode === 'game' && !confirm('Spiel beenden und zurück zur Lobby?')) return;
  leaveGameView();
  show('local');
});

// ---------- Start-Bildschirm ----------

$('#playLocal').addEventListener('click', () => {
  sound.unlock();
  show('local');
  // Profil im Hintergrund laden, damit XP, Kugel und Level auch lokal zählen
  ensureUser().then(() => { localStorage.setItem('sb-has-profile', '1'); renderAccount(); }).catch(() => {});
});
$('#playOnline').addEventListener('click', () => { sound.unlock(); goOnline(); });
for (const b of $$('[data-home]')) b.addEventListener('click', () => show('home'));

async function goOnline() {
  const btn = $('#playOnline');
  btn.classList.add('busy');
  try {
    await loadFirebase();
    ensureUser().then(() => { localStorage.setItem('sb-has-profile', '1'); renderAccount(); }).catch(() => {});
    if (!$('#lobbyName').value) $('#lobbyName').value = defaultLobbyName();
    show('online');
  } catch (e) {
    console.warn(e);
    toast('Online-Dienst nicht erreichbar. Bitte Internetverbindung prüfen.', 'bad');
  } finally {
    btn.classList.remove('busy');
  }
}

function defaultLobbyName() {
  const n = userData()?.name || profile()?.name;
  return n ? `Lobby von ${n}`.slice(0, 32) : 'Bowling-Abend';
}

// ---------- Online: Lobby finden ----------

const createOpts = { visibility: 'public', frames: 10, max: 8, ranked: false, game: 'bowling', points: 11, vbPoints: 15 };
function segBind(sel, getter, setter) {
  const seg = $(sel);
  const render = () => { for (const b of seg.querySelectorAll('button')) b.classList.toggle('on', b.dataset.v === String(getter())); };
  seg.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-v]');
    if (!b || seg.classList.contains('readonly')) return;
    setter(b.dataset.v);
    render();
  });
  render();
  return render;
}
const renderVisHint = () => {
  $('#visHint').textContent = createOpts.visibility === 'public'
    ? 'Erscheint in der Liste offener Lobbys. Jeder kann beitreten.'
    : 'Nur mit Code oder Einladungslink. Taucht in keiner Liste auf.';
};
segBind('#visSeg', () => createOpts.visibility, (v) => { createOpts.visibility = v; renderVisHint(); });
const renderFramesSeg = segBind('#framesSeg', () => createOpts.frames, (v) => { createOpts.frames = Number(v); });
const renderRankedSeg = segBind('#rankedSeg', () => (createOpts.ranked ? 'ranked' : 'casual'), (v) => {
  setOnlineErr('');
  if (v === 'ranked') {
    const why = rankedBlocker();
    if (why) { setOnlineErr(why); return; }
  }
  createOpts.ranked = v === 'ranked';
  if (createOpts.ranked) createOpts.frames = 10;
  renderRankedHint();
});
function rankedBlocker() {
  const u = userData();
  if (!u || u.guest) return 'Für Ranked musst du mit Google angemeldet sein (oben rechts auf dein Profil tippen).';
  if (u.level < 3) return `Ranked wird mit Level 3 freigeschaltet. Du bist Level ${u.level}.`;
  return '';
}
// Hinweis unter „Spielart“ für Spiele ohne Ranked
const GAME_HINT = {
  pingpong: 'Tischtennis online: genau 2 Spieler, ohne Wertung.',
  basketball: 'Basketball online: bis zu 8 Spieler, ohne Wertung.',
  tennis: 'Tennis online: genau 2 Spieler, Best of 3 Spiele, ohne Wertung.',
  volleyball: 'Volleyball online: genau 2 Spieler, jeder mit Computer-Partner, ohne Wertung.',
};
function renderRankedHint() {
  const u = userData();
  $('#rankedHint').textContent = GAME_HINT[createOpts.game] || (createOpts.ranked
    ? `Gewertet: 10 Frames, ein Spieler pro Bildschirm. Deine Wertung: ${myRating()} (${tierOf(myRating()).name}).`
    : u && !u.guest && u.level >= 3 ? 'Ohne Wertung, bis zu 4 Spieler pro Bildschirm.' : 'Ranked ab Level 3 und mit Google-Konto.');
  $('#framesSeg').classList.toggle('readonly', createOpts.ranked);
  renderFramesSeg();
}
const renderMaxSeg = segBind('#maxSeg', () => (isRacketSport(createOpts.game) ? 2 : createOpts.max), (v) => { createOpts.max = Number(v); });
const RANKABLE = { bowling: true };
segBind('#pointsSeg', () => createOpts.points, (v) => { createOpts.points = Number(v); });
segBind('#onVbPointsSeg', () => createOpts.vbPoints, (v) => { createOpts.vbPoints = Number(v); });
function renderCreateGame() {
  const g = createOpts.game;
  const pp = g === 'pingpong';
  for (const b of $$('#online [data-game]')) b.classList.toggle('on', b.dataset.game === g);
  $('#framesField').classList.toggle('hidden', g !== 'bowling');
  $('#pointsField').classList.toggle('hidden', !pp);
  $('#vbPointsField').classList.toggle('hidden', g !== 'volleyball');
  $('#maxSeg').classList.toggle('readonly', isRacketSport(g));
  $('#rankedSeg').classList.toggle('readonly', !RANKABLE[g]);
  if (!RANKABLE[g]) createOpts.ranked = false;
  renderMaxSeg();
  renderRankedSeg();
  renderRankedHint();
}
for (const b of $$('#online [data-game]')) b.addEventListener('click', () => { createOpts.game = b.dataset.game; renderCreateGame(); });
renderVisHint();
renderRankedHint();
renderCreateGame();

function setOnlineErr(text) { $('#onlineErr').textContent = text || ''; }

async function busy(btn, fn) {
  if (btn.disabled) return;
  const html = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner sm"></span>';
  try { await fn(); } finally { btn.disabled = false; btn.innerHTML = html; }
}

$('#createBtn').addEventListener('click', () => busy($('#createBtn'), async () => {
  setOnlineErr('');
  const name = $('#lobbyName').value.replace(/\s+/g, ' ').trim() || defaultLobbyName();
  try {
    const s = await OnlineSession.create({ name: name.slice(0, 32), ...createOpts, points: createOpts.game === 'volleyball' ? createOpts.vbPoints : createOpts.points });
    enterRoom(s);
  } catch (e) {
    console.warn(e);
    setOnlineErr('Lobby konnte nicht erstellt werden. ' + (e.code === 'PERMISSION_DENIED' || /permission/i.test(e.message) ? 'Zugriff verweigert (Sicherheitsregeln prüfen).' : 'Bitte nochmal versuchen.'));
  }
}));

$('#codeInput').addEventListener('input', (e) => { e.target.value = normalizeCode(e.target.value); });
$('#codeInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#codeBtn').click(); });
$('#codeBtn').addEventListener('click', () => joinLobby($('#codeInput').value, $('#codeBtn')));

const JOIN_ERRORS = {
  notfound: 'Keine offene Lobby mit diesem Code gefunden.',
  playing: 'In dieser Lobby läuft gerade ein Spiel. Versuch es nach der Runde nochmal.',
  'ranked-guest': 'Das ist eine Ranked-Lobby. Melde dich dafür mit Google an.',
  'ranked-level': 'Das ist eine Ranked-Lobby. Ranked wird mit Level 3 freigeschaltet.',
  full: 'Diese Lobby ist voll.',
};

async function joinLobby(code, btn) {
  code = normalizeCode(code);
  if (code.length !== 5) { setOnlineErr('Der Lobby-Code hat 5 Zeichen.'); return; }
  setOnlineErr('');
  await busy(btn, async () => {
    try {
      const s = await OnlineSession.join(code);
      enterRoom(s);
    } catch (e) {
      console.warn(e);
      setOnlineErr(JOIN_ERRORS[e.code] || 'Beitreten fehlgeschlagen. Bitte nochmal versuchen.');
      if (view !== 'online') toast(JOIN_ERRORS[e.code] || 'Beitreten fehlgeschlagen.', 'bad');
    }
  });
}

let listLoading = false;
async function refreshLobbies() {
  if (listLoading) return;
  listLoading = true;
  const ul = $('#lobbyList');
  if (!ul.children.length) ul.innerHTML = '<li class="list-empty"><span class="spinner sm"></span>Lade Lobbys …</li>';
  try {
    const list = await listPublicLobbies();
    ul.innerHTML = list.length ? list.map((l) => {
      const open = l.status === 'open' && l.count < l.max;
      const state = l.status !== 'open' ? 'Spiel läuft' : l.count >= l.max ? 'Voll' : 'Offen';
      const pp = l.game === 'pingpong';
      const hb = l.game === 'basketball';
      const tn = l.game === 'tennis';
      const vb = l.game === 'volleyball';
      return `<li class="lobby-item ${open ? '' : 'closed'}">
        <span class="lobby-ico">${pp || hb || tn || vb ? artSvg(l.game) : PIN_MARK}</span>
        <div class="lobby-main"><span class="nm">${esc(l.name)}</span><span class="meta">${l.ranked ? `<span class="tag ranked">${icon('trophy')}Ranked</span>` : ''}${SPORTS[l.game] || 'Bowling'} · ${esc(l.host || 'Unbekannt')} · ${pp ? `bis ${l.points || 11}` : vb ? `Satz bis ${l.points || 15}` : hb ? '25 Würfe' : tn ? `Best of ${l.games || 3}` : l.frames === 5 ? '5 Frames' : '10 Frames'}</span></div>
        <span class="lobby-count"><b>${l.count}</b>/${l.max}</span>
        <span class="chip ${open ? 'ok' : ''}"><span class="dot"></span>${state}</span>
        <button class="btn btn-secondary btn-sm" data-join="${esc(l.code)}" ${open ? '' : 'disabled'}>Beitreten</button>
      </li>`;
    }).join('') : `<li class="list-empty">${icon('globe')}<b>Gerade keine offenen Lobbys</b><span>Erstelle eine eigene Lobby und lade Freunde mit dem Code ein.</span></li>`;
  } catch (e) {
    console.warn(e);
    ul.innerHTML = '<li class="list-empty"><b>Liste konnte nicht geladen werden</b><span>Bitte später nochmal aktualisieren.</span></li>';
  } finally {
    listLoading = false;
  }
}
$('#refreshLobbies').addEventListener('click', refreshLobbies);
$('#lobbyList').addEventListener('click', (e) => {
  const b = e.target.closest('[data-join]');
  if (b) joinLobby(b.dataset.join, b);
});
setInterval(() => { if (view === 'online' && mode === 'lobby' && !document.hidden) refreshLobbies(); }, 15000);

// ---------- Online: Warteraum ----------

function enterRoom(s) {
  online = s;
  sessionStorage.setItem('sb-lobby', s.code);
  // Mehr Spieler als erlaubt? Überzählige an diesem Bildschirm entfernen
  s.on('meta', () => { trimForRanked(); renderRoom(); broadcast(); })
    .on('screens', () => { renderRoom(); renderLobby(); })
    .on('mesh', () => renderRoom())
    .on('game', (g) => {
      if (g) startOnlineGame(g);
      else if (mode !== 'lobby') { leaveGameView(); show('room'); }
    })
    .on('roll', (pid, i, data) => { if (mode !== 'lobby') game.remoteRoll(pid, i, data); })
    .on('gone', (map) => { if (mode !== 'lobby') game.setGone(map); })
    .on('stream', (from, m) => {
      if (m?.ppPing) { online?.publish({ ppPong: m.ppPing, to: from }); return; }
      if (m?.ppPong) { if (m.to === online?.sid && racketGame()) racketGame().setLatency((performance.now() - m.ppPong) / 2000); return; }
      if (m?.ppEv) { if (mode !== 'lobby' && racketGame()) racketGame().remoteEvent(m.ppEv, 'mesh'); return; }
      if (mode === 'game' && !racketGame()) game.remoteMessage(m);
    })
    .on('ppev', (ev, via) => { if (mode !== 'lobby' && racketGame() && ev?.sid !== online?.sid) racketGame().remoteEvent(ev, via); })
    .on('closed', (reason) => {
      online = null;
      sessionStorage.removeItem('sb-lobby');
      leaveGameView();
      toast(reason === 'kicked' ? 'Du wurdest aus der Lobby entfernt.' : 'Die Lobby wurde geschlossen.');
      show('online');
    });
  if (players.length > MAX_PER_SCREEN) players = players.slice(0, MAX_PER_SCREEN);
  trimForRanked();
  playersChanged();
  show('room');
  if (s.game && s.meta?.status === 'playing') startOnlineGame(s.game);
}

/** In Ranked-Lobbys spielt pro Bildschirm nur der Profilbesitzer. */
function trimForRanked() {
  if (!isRanked() || players.length <= 1) return;
  const keep = players.find((p) => p.id === meId) || players[0];
  for (const p of players) if (p !== keep && p.clientId) net.send(p.clientId, { t: 'kicked' });
  players = [keep];
  toast('Ranked: Pro Bildschirm spielt nur ein Spieler (dein Profil).');
  playersChanged();
}

async function leaveOnline() {
  const s = online;
  online = null;
  sessionStorage.removeItem('sb-lobby');
  leaveGameView();
  show('online');
  await s?.leave();
  playersChanged();
}

$('#leaveRoomBtn').addEventListener('click', () => leaveOnline());

$('#copyInvite').addEventListener('click', async () => {
  if (!online) return;
  const url = `${location.origin}${location.pathname}?join=${online.code}`;
  try {
    await navigator.clipboard.writeText(url);
    toast('Einladungslink kopiert');
  } catch {
    prompt('Einladungslink kopieren:', url);
  }
});

const renderRoomFrames = segBind('#roomFramesSeg', () => online?.meta?.frames ?? 10, (v) => online?.updateMeta({ frames: Number(v) }));
const renderRoomPoints = segBind('#roomPointsSeg', () => online?.meta?.points ?? 11, (v) => online?.updateMeta({ points: Number(v) }));
const renderRoomVbPoints = segBind('#roomVbPointsSeg', () => online?.meta?.points ?? 15, (v) => online?.updateMeta({ points: Number(v) }));
const renderRoomVis = segBind('#roomVisSeg', () => online?.meta?.visibility ?? 'public', (v) => online?.updateMeta({ visibility: v }));

function connBadge(state) {
  if (state === 'self') return '';
  if (state === 'direct') return `<span class="conn ok" title="Direktverbindung">${icon('bolt')}Direkt</span>`;
  if (state === 'relay') return `<span class="conn relay" title="Läuft über den Server, etwas weniger flüssig">${icon('cloud')}Über Server</span>`;
  return '<span class="conn"><span class="spinner xs"></span>Verbinde</span>';
}

function renderRoom() {
  if (!online || !online.meta) return;
  const m = online.meta;
  const host = online.isHost;
  $('#roomTitle').textContent = m.name;
  const pp = m.game === 'pingpong';
  $('#roomEyebrow').textContent = `${m.ranked ? 'Ranked' : 'Online'} · ${SPORTS[m.game] || 'Bowling'}${m.visibility === 'private' ? ' · Privat' : ''}`;
  $('#roomFramesRow').classList.toggle('hidden', (m.game || 'bowling') !== 'bowling');
  $('#roomPointsRow').classList.toggle('hidden', !pp);
  $('#roomVbPointsRow').classList.toggle('hidden', m.game !== 'volleyball');
  renderRoomPoints();
  renderRoomVbPoints();
  $('#lobbyCode').textContent = online.code;

  // Farben nach Reihenfolge aller Spieler
  const all = online.allPlayers();
  const colorOf = new Map(all.map((p, i) => [p.pid, COLORS[i % COLORS.length]]));
  let recolored = false;
  for (const p of players) {
    const c = colorOf.get(gid(p));
    if (c && c !== p.color) { p.color = c; recolored = true; }
  }
  if (recolored) { renderLobby(); broadcast(); }

  const limit = seatLimit();
  $('#mySlots').innerHTML = slotsHtml(Math.min(MAX_PER_SCREEN, Math.max(1, limit)));
  $('#myCount').textContent = `${players.length} / ${Math.max(players.length, limit)}`;
  $('#onlineCount').textContent = `${all.length} / ${m.max}`;

  const screens = Object.entries(online.screens).sort((a, b) => (a[1].joined || 0) - (b[1].joined || 0) || a[0].localeCompare(b[0]));
  $('#screenList').innerHTML = screens.map(([sid, s]) => {
    const mine = sid === online.sid;
    const ps = all.filter((p) => p.sid === sid);
    const face = s.photo ? `<img class="avatar photo" src="${esc(s.photo)}" alt="" referrerpolicy="no-referrer">` : `<span class="avatar neutral">${icon('monitor')}</span>`;
    const tags = `${sid === m.host ? `<span class="tag host">${icon('crown')}Gastgeber</span>` : ''}${mine ? '<span class="tag">Du</span>' : ''}`;
    const kick = host && !mine ? `<button class="icon-btn sm" data-kick="${esc(sid)}" title="Bildschirm entfernen">${icon('close')}</button>` : '';
    const lvl = s.level ? `<span class="lvl sm" title="Level des Profils">Lv ${s.level}</span>` : '';
    const rows = ps.length ? ps.map((p) => `<li><span class="avatar sm" style="--c:${colorOf.get(p.pid)}">${esc(initial(p.name))}</span><span class="nm">${esc(p.name)}</span>${m.ranked && typeof p.rating === 'number' ? `<span class="tier sm" style="--t:${tierOf(p.rating).color}">${p.rating}</span>` : ''}${p.phone ? (p.connected ? icon('phone') : `<span class="chip bad">${icon('phone')}getrennt</span>`) : icon('mouse')}</li>`).join('')
      : '<li class="none">Noch keine Spieler an diesem Bildschirm</li>';
    return `<li class="screen ${mine ? 'mine' : ''}">
      <div class="screen-head">${face}<div class="screen-name"><b>${esc(s.name || 'Bildschirm')}</b>${lvl}${tags}</div>${connBadge(online.connectionOf(sid))}${kick}</div>
      <ul class="screen-players">${rows}</ul></li>`;
  }).join('');

  for (const seg of $$('.host-only')) seg.classList.toggle('readonly', !host);
  $('#roomFramesSeg').classList.toggle('readonly', !host || !!m.ranked);
  renderRoomFrames();
  renderRoomVis();
  $('#framesDesc').textContent = m.frames === 5 ? 'Kurze Runde, ca. halb so lang' : 'Ein komplettes Spiel';
  $('#visDesc').textContent = m.visibility === 'public' ? 'In der Liste offener Lobbys' : 'Nur mit Code oder Link';
  $('#roomStartBtn').classList.toggle('hidden', !host);
  const duel = isRacketSport(m.game);
  $('#roomStartBtn').disabled = duel ? all.length !== 2 : all.length === 0;
  $('#roomStartBtn').title = duel && all.length !== 2 ? `${SPORTS[m.game]} braucht genau 2 Spieler` : '';
  $('#roomWait').classList.toggle('hidden', host);
  updateResultActions();
}

$('#screenList').addEventListener('click', (e) => {
  const sid = e.target.closest('[data-kick]')?.dataset.kick;
  if (sid && online?.isHost && confirm('Diesen Bildschirm mit seinen Spielern aus der Lobby entfernen?')) online.kick(sid);
});
$('#roomStartBtn').addEventListener('click', () => { sound.unlock(); startGame(); });

// ---------- Profil, Level, Belohnungen, Bestenliste ----------

const PROFILE_COLORS = ['#ff7a45', '#ff5a5f', '#ff7ac8', '#8a6cff', '#4da3ff', '#2ec4b6', '#7bd389', '#ffb400'];

function faceHtml(u, cls = 'sm') {
  const name = u?.name || localStorage.getItem('sb-screen-name') || '';
  if (u?.usePhoto && u.photo) return `<img class="avatar ${cls} photo" src="${esc(u.photo)}" alt="" referrerpolicy="no-referrer">`;
  return `<span class="avatar ${cls}" style="--c:${u?.color || '#3a3550'}">${name ? esc(initial(name)) : icon('user')}</span>`;
}

function renderAccount() {
  const u = userData();
  const google = u && !u.guest;
  const name = u?.name || localStorage.getItem('sb-screen-name') || '';
  for (const el of $$('[data-account]')) {
    el.innerHTML = `${faceHtml(u)}<span class="acc-text"><b>${esc(name || 'Gast')}</b><small>${u?.loaded ? `Level ${u.level}${google ? '' : ' · Gast'}` : google ? 'Google-Konto' : 'Profil'}</small></span>`;
  }
  const av = $('#accAvatar');
  av.style.setProperty('--c', u?.color || '#3a3550');
  av.innerHTML = u?.usePhoto && u.photo ? `<img src="${esc(u.photo)}" alt="" referrerpolicy="no-referrer">` : (name ? esc(initial(name)) : icon('user'));
  $('#accName').textContent = name || 'Gast';
  $('#accSub').textContent = google ? 'Mit Google angemeldet' : 'Gast-Profil auf diesem Gerät';
  $('#accLevel').textContent = u?.loaded ? `Level ${u.level}` : '';
  $('#accXpFill').style.width = `${Math.round((u?.pct || 0) * 100)}%`;
  $('#accXpText').textContent = !u?.loaded ? '' : u.level >= 50 ? `${u.xp} XP · Höchstes Level` : `${u.into} / ${u.need} XP bis Level ${u.level + 1}`;
  $('#googleBox').classList.toggle('hidden', !!google);
  $('#signOutBtn').classList.toggle('hidden', !google);
  $('#photoRow').classList.toggle('hidden', !(google && u.photo));
  $('#usePhoto').checked = !!u?.usePhoto;
  if (document.activeElement !== $('#profName')) $('#profName').value = name;
  $('#colorPick').innerHTML = PROFILE_COLORS.map((c) => `<button class="color-dot ${u?.color === c ? 'on' : ''}" data-color="${c}" style="--c:${c}" title="Farbe wählen"></button>`).join('');
  renderStats(u);
  renderRewards(u);
  renderProgress();
  renderRankCard(u);
  if (view === 'online') renderRankedHint();
}

/** Startseite: Level, XP bis zum nächsten Level, nächste Belohnungen, kurze Statistik */
function renderProgress() {
  const u = userData();
  const xp = u?.xp ?? 0;
  const lv = levelInfo(xp);
  const name = u?.name || localStorage.getItem('sb-screen-name') || 'Gast';
  const next = UNLOCKS.filter((x) => x.level > lv.level).slice(0, 3);
  const st = u?.stats?.bowling || {};
  const rk = u?.ranked?.bowling;
  const rankTxt = !u || u.guest ? 'mit Google' : lv.level < 3 ? 'ab Level 3' : rk ? `${tierOf(rk.rating).name} · ${rk.rating}` : 'noch offen';
  const rewards = next.map((x) => {
    const ico = x.kind === 'ball' ? `<span class="ball-sw ${x.id}"></span>` : `<span class="rw-ico">${icon(x.kind === 'feature' ? 'trophy' : 'plus')}</span>`;
    return `<li>${ico}<div><b>${esc(x.name)}</b><span>${x.kind === 'ball' ? 'Kugel' : x.kind === 'feature' ? 'Funktion' : 'Spiel'}</span></div><span class="rw-lvl">Lv ${x.level}</span></li>`;
  }).join('');
  $('#progressCard').innerHTML = `
    <div class="pg-head">
      <span class="pg-level"><small>Level</small><b>${lv.level}</b></span>
      <div class="pg-main">
        <div class="pg-name">${esc(name)}<span>${u && !u.guest ? 'Google-Konto' : 'Gast-Profil'}</span></div>
        <div class="xpbar lg"><span style="width:${Math.round(lv.pct * 100)}%"></span></div>
        <div class="pg-xp">${lv.level >= 50 ? 'Höchstes Level erreicht' : `<b>${lv.into}</b> / ${lv.need} XP · noch <b>${lv.need - lv.into} XP</b> bis Level ${lv.level + 1}`}</div>
      </div>
    </div>
    ${rewards ? `<div class="pg-sub"><span class="eyebrow">Nächste Belohnungen</span><ul class="pg-rewards">${rewards}</ul></div>` : ''}
    <div class="pg-stats">
      <div><b>${st.games || 0}</b><span>Spiele</span></div>
      <div><b>${st.best || '–'}</b><span>Bestes Spiel</span></div>
      <div><b>${st.strikes || 0}</b><span>Strikes</span></div>
      <div><b class="sm">${rankTxt}</b><span>Ranked</span></div>
    </div>
    ${questsHtml(u)}`;
}

function questsHtml(u) {
  const qs = questState(u?.daily);
  const left = msToNextDay();
  const h = Math.floor(left / 3600000), m = Math.floor((left % 3600000) / 60000);
  const allDone = qs.every((q) => q.done);
  return `<div class="pg-quests">
    <div class="pg-qhead"><span class="eyebrow">Tagesaufgaben</span><span class="q-timer">${icon('refresh')}neu in ${h ? `${h} Std. ` : ''}${m} Min.</span></div>
    <ul>${qs.map((q) => {
      const pct = Math.round((q.progress / q.target) * 100);
      const prog = q.kind === 'score' ? `${q.progress} / ${q.target} Punkte` : `${q.progress} / ${q.target}`;
      return `<li class="${q.done ? 'done' : ''}"><span class="q-ico">${icon(q.done ? 'check' : QUEST_ICONS[q.kind] || 'star')}</span>
        <div class="q-main"><b>${esc(q.text)}</b><div class="q-bar"><span style="width:${pct}%"></span></div></div>
        <span class="q-prog">${q.done ? 'Erledigt' : prog}</span><span class="q-xp">+${q.xp} XP</span></li>`;
    }).join('')}</ul>
    <div class="q-bonus ${allDone ? 'done' : ''}">${icon('star')}${allDone ? `Tagesbonus +${DAILY_BONUS} XP erhalten` : `Alle drei schaffen: +${DAILY_BONUS} XP Tagesbonus`}</div>
  </div>`;
}

function renderStats(u) {
  const st = u?.stats?.bowling || {};
  const avg = st.full ? Math.round(st.total / st.full) : '–';
  const cells = [['Spiele', st.games || 0], ['Siege', st.wins || 0], ['Bestes Spiel', st.best || '–'], ['Schnitt', avg], ['Strikes', st.strikes || 0], ['Spares', st.spares || 0]];
  const pp = u?.stats?.pingpong || {};
  const ppCells = [['Spiele', pp.games || 0], ['Siege', pp.wins || 0], ['Punkte', pp.points || 0], ['Schmetterbälle', pp.smashes || 0], ['Gewinnschläge', pp.winners || 0], ['Siege gegen CPU (Schwer)', pp.hardWins || 0]];
  const hb = u?.stats?.basketball || {};
  const hbCells = [['Spiele', hb.games || 0], ['Siege', hb.wins || 0], ['Bestes Spiel', hb.best ? `${hb.best}/25` : '–'],
    ['Trefferquote', hb.shots ? `${Math.round((hb.made / hb.shots) * 100)} %` : '–'], ['Swishes', hb.swishes || 0], ['Perfekte Positionen', hb.perfect || 0]];
  const tn = u?.stats?.tennis || {};
  const tnCells = [['Spiele', tn.games || 0], ['Siege', tn.wins || 0], ['Gewonnene Games', tn.gamesWon || 0], ['Asse', tn.aces || 0], ['Winner', tn.winners || 0], ['Siege gegen CPU (Schwer)', tn.hardWins || 0]];
  const vb = u?.stats?.volleyball || {};
  const vbCells = [['Spiele', vb.games || 0], ['Siege', vb.wins || 0], ['Punkte', vb.points || 0], ['Asse', vb.aces || 0], ['Angriffspunkte', vb.kills || 0], ['Abwehraktionen', vb.digs || 0]];
  const cell = ([k, v]) => `<div class="stat"><b>${v}</b><span>${k}</span></div>`;
  $('#statsGrid').innerHTML = `<div class="stat-title">Bowling</div>${cells.map(cell).join('')}<div class="stat-title">Tischtennis</div>${ppCells.map(cell).join('')}<div class="stat-title">Basketball</div>${hbCells.map(cell).join('')}<div class="stat-title">Tennis</div>${tnCells.map(cell).join('')}<div class="stat-title">Volleyball</div>${vbCells.map(cell).join('')}`;
}

function renderRewards(u) {
  const level = u?.level || 1;
  const ball = u ? myBall() : 'classic';
  $('#rewardList').innerHTML = UNLOCKS.map((x) => {
    const open = level >= x.level;
    const ico = x.kind === 'ball' ? `<span class="ball-sw ${x.id}"></span>` : `<span class="rw-ico">${icon(x.kind === 'feature' ? 'trophy' : 'plus')}</span>`;
    const right = !open ? `<span class="rw-lock">${icon('lock')}Level ${x.level}</span>`
      : x.kind === 'ball' ? (ball === x.id ? `<span class="chip ok">${icon('check')}Aktiv</span>` : `<button class="btn btn-secondary btn-sm" data-ball="${x.id}">Benutzen</button>`)
        : `<span class="chip ok">${icon('check')}Frei</span>`;
    return `<li class="reward ${open ? '' : 'locked'}">${ico}<div class="rw-main"><b>${esc(x.name)}</b><span>${esc(x.desc)}</span></div>${right}</li>`;
  }).join('');
}

function renderRankCard(u) {
  const el = $('#rankCard');
  if (!u || u.guest) { el.innerHTML = `<div class="rank-empty">${icon('lock')}<div><b>Ranked braucht ein Google-Konto</b><span>Damit deine Wertung sicher deinem Profil gehört. Melde dich unter „Profil“ an.</span></div></div>`; return; }
  if (u.level < 3) { el.innerHTML = `<div class="rank-empty">${icon('lock')}<div><b>Ranked ab Level 3</b><span>Du bist Level ${u.level}. Spiel ein paar Runden, um Ranked freizuschalten.</span></div></div>`; return; }
  const r = u.ranked.bowling;
  const rating = r?.rating ?? START_RATING;
  const t = tierOf(rating);
  const prog = t.next ? Math.max(0, Math.min(1, (rating - t.min) / (t.next.min - t.min))) : 1;
  el.innerHTML = `<div class="rank-main"><span class="tier lg" style="--t:${t.color}">${icon('trophy')}</span>
    <div><span class="eyebrow">Bowling · ${r?.games ? `${r.games} gewertete Spiele` : 'noch ungewertet'}</span><b class="tier-name" style="color:${t.color}">${t.name}</b>
    <span class="rating-line">${rating} Punkte${r?.peak ? ` · Bestwert ${r.peak}` : ''}${r?.games ? ` · ${r.wins || 0} Siege` : ''}</span></div></div>
    <div class="xpbar tier-bar"><span style="width:${Math.round(prog * 100)}%;background:${t.color}"></span></div>
    <div class="xp-text">${t.next ? `${t.next.min - rating} Punkte bis ${t.next.name}` : 'Höchster Rang'}</div>`;
}

let lbLoading = false;
async function loadLeaderboard() {
  if (lbLoading) return;
  lbLoading = true;
  const ol = $('#lbList');
  ol.innerHTML = '<li class="list-empty"><span class="spinner sm"></span>Lade Bestenliste …</li>';
  try {
    const list = (await leaderboard('bowling', 50)).filter((e) => typeof e.rating === 'number' && typeof e.games === 'number');
    const uid = userData()?.uid;
    ol.innerHTML = list.length ? list.map((e, i) => {
      const t = tierOf(e.rating);
      const face = e.photo ? `<img class="avatar sm photo" src="${esc(e.photo)}" alt="" referrerpolicy="no-referrer">` : `<span class="avatar sm" style="--c:${esc(e.color || '#3a3550')}">${esc(initial(e.name))}</span>`;
      return `<li class="${e.uid === uid ? 'me' : ''}"><span class="pos">${i + 1}</span>${face}<span class="nm">${esc(e.name)}<small>${e.games} Spiele</small></span><span class="tier sm" style="--t:${t.color}">${t.name}</span><b class="pts">${e.rating}</b></li>`;
    }).join('') : `<li class="list-empty">${icon('trophy')}<b>Noch keine gewerteten Spiele</b><span>Erstelle eine Ranked-Lobby und sei der Erste auf der Liste.</span></li>`;
  } catch (e) {
    console.warn(e);
    ol.innerHTML = '<li class="list-empty"><b>Bestenliste konnte nicht geladen werden</b></li>';
  } finally {
    lbLoading = false;
  }
}

function showTab(tab) {
  for (const b of $$('#profTabs button')) b.classList.toggle('on', b.dataset.tab === tab);
  for (const p of $$('#accountDlg .tab-pane')) p.classList.toggle('hidden', p.dataset.pane !== tab);
  if (tab === 'ranked') loadLeaderboard();
}
$('#profTabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) showTab(b.dataset.tab); });
$('#lbRefresh').addEventListener('click', loadLeaderboard);

function openProfile(tab = 'profile') {
  $('#accErr').textContent = '';
  showTab(tab);
  $('#accountDlg').showModal();
  ensureUser().then(() => { localStorage.setItem('sb-has-profile', '1'); renderAccount(); }).catch(() => { $('#accErr').textContent = 'Online-Dienst nicht erreichbar.'; });
}
for (const el of $$('[data-account]')) el.addEventListener('click', () => openProfile());
$('#lbBtn').addEventListener('click', () => openProfile('ranked'));

onProfile(() => { renderAccount(); online?.refreshScreen(); });
let lastLevel = 0;
onUserData((u) => {
  renderAccount();
  if (online && u) {
    if (u.level !== lastLevel) online.refreshScreen();
    if (mode === 'lobby') pushLocalPlayers();
  }
  lastLevel = u?.level || 0;
});

async function profileAction(fn) {
  $('#accErr').textContent = '';
  try { await fn(); } catch (e) { console.warn(e); $('#accErr').textContent = e.message?.startsWith('Der Name') ? e.message : 'Speichern fehlgeschlagen. Bitte nochmal versuchen.'; }
}
$('#profSave').addEventListener('click', () => busy($('#profSave'), () => profileAction(async () => {
  const n = $('#profName').value.replace(/\s+/g, ' ').trim();
  await saveProfile({ name: n });
  if (userData()?.guest) setGuestName(n);
  online?.refreshScreen();
  toast('Name gespeichert');
})));
$('#profName').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#profSave').click(); });
$('#colorPick').addEventListener('click', (e) => {
  const c = e.target.closest('[data-color]')?.dataset.color;
  if (c) profileAction(() => saveProfile({ color: c }));
});
$('#usePhoto').addEventListener('change', (e) => profileAction(async () => { await saveProfile({ usePhoto: e.target.checked }); online?.refreshScreen(); }));
$('#rewardList').addEventListener('click', (e) => {
  const b = e.target.closest('[data-ball]')?.dataset.ball;
  if (b) profileAction(() => saveProfile({ ball: b }));
});

$('#googleBtn').addEventListener('click', () => busy($('#googleBtn'), async () => {
  $('#accErr').textContent = '';
  try {
    await signInWithGoogle();
    localStorage.setItem('sb-google', '1');
    renderAccount();
    toast('Mit Google angemeldet');
  } catch (e) {
    console.warn(e);
    $('#accErr').textContent = authErrorText(e);
  }
}));
$('#signOutBtn').addEventListener('click', () => busy($('#signOutBtn'), async () => {
  await signOutGoogle();
  localStorage.removeItem('sb-google');
  renderAccount();
}));

for (const dlg of $$('dialog')) {
  dlg.addEventListener('click', (e) => { if (e.target === dlg || e.target.closest('[data-close]')) dlg.close(); });
}
for (const b of $$('[data-privacy]')) b.addEventListener('click', () => $('#privacyDlg').showModal());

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
const viewEl = $('#view');

function updateLocalControls() {
  viewEl.classList.toggle('local', (!!controllingPlayer('local') && game.phase === 'aim') || (!!racketGame() && mode === 'game' && !!racketGame().localTarget()));
}

// Tischtennis ohne Handy: seitlich wischen (Richtung = Vorhand/Rückhand, Tempo = Kraft) oder Tasten
const ppSwipe = { pts: [] };
function ppStroke(p, dirWorld, power) {
  const rg = racketGame();
  if (!rg) return;
  // Vorhand zieht von der Vorhand-Seite quer vor den Körper, also in Richtung -fhSign
  const stroke = Math.sign(dirWorld) * (rg.view.camSign || 1) === -rg.fhSign(p) ? 'fh' : 'bh';
  rg.stroke(p.id, { stroke, power });
}
viewEl.addEventListener('pointerdown', (e) => {
  if (game === hoops && mode === 'game') {
    if (!controllingPlayer('local') || !hoops.canShoot()) return;
    viewEl.setPointerCapture(e.pointerId);
    hoops.chargeStart();
    return;
  }
  if (racketGame() && mode === 'game') {
    if (!racketGame().localTarget()) return;
    viewEl.setPointerCapture(e.pointerId);
    ppSwipe.pts = [{ x: e.clientX, t: performance.now() }];
    ppSwipe.active = true;
    return;
  }
  if (!controllingPlayer('local') || game.phase !== 'aim') return;
  viewEl.setPointerCapture(e.pointerId);
  pointer.begin(e.clientX, e.clientY);
  game.swingStart();
});
viewEl.addEventListener('pointermove', (e) => {
  if (ppSwipe.active) {
    const now = performance.now();
    ppSwipe.pts.push({ x: e.clientX, t: now });
    ppSwipe.pts = ppSwipe.pts.filter((q) => now - q.t < 140);
    const a = ppSwipe.pts[0], b = ppSwipe.pts[ppSwipe.pts.length - 1];
    const v = (b.x - a.x) / viewEl.clientWidth / Math.max(0.016, (b.t - a.t) / 1000); // Bildbreiten pro Sekunde
    const p = racketGame()?.localTarget();
    if (p && Math.abs(v) > 0.9 && b.t - a.t > 20) {
      ppSwipe.active = false;
      ppStroke(p, Math.sign(v), Math.min(1, Math.max(0.1, (Math.abs(v) - 0.9) / 3.2 + 0.1)));
    }
    return;
  }
  if (!pointer.active) return;
  pointer.move(e.clientX, e.clientY, performance.now(), viewEl.clientHeight * 0.25);
  game.arm(pointer.armAngle);
});
const endPointer = () => {
  ppSwipe.active = false;
  if (game === hoops && hoops.charge) { hoops.chargeRelease(); return; }
  if (!pointer.active) return;
  const r = pointer.end(performance.now(), viewEl.clientHeight * 0.25);
  if (r.ok) game.throwBall({ ...r, sens: localSens }); else game.swingCancel(r.reason);
};
viewEl.addEventListener('pointerup', endPointer);
viewEl.addEventListener('pointercancel', endPointer);

const held = new Set();
window.addEventListener('keydown', (e) => {
  if (e.target.closest?.('input, dialog')) return;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (racketGame() && mode === 'game' && !e.repeat && ['f', 'd', 'j', 'k'].includes(k)) {
    // F/D: erster Spieler ohne Handy, J/K: zweiter
    const rg = racketGame();
    const target = rg.players.filter((q) => q.guest)[k === 'f' || k === 'd' ? 0 : 1];
    // Volleyball: D/K = leichter Ball (Lob), F/J = Angriff, mit Umschalt = Schmetterball mit voller Kraft
    const soft = rg === volley && (k === 'd' || k === 'k');
    if (target) rg.stroke(target.id, { stroke: k === 'f' || k === 'j' ? 'fh' : 'bh', power: soft ? 0.2 : e.shiftKey ? 0.95 : 0.6 });
    e.preventDefault();
    return;
  }
  if (game === hoops && mode === 'game' && k === ' ') {
    e.preventDefault();
    if (!e.repeat && controllingPlayer('local')) hoops.chargeStart();
    return;
  }
  if (['ArrowLeft', 'ArrowRight', 'a', 'd'].includes(k)) { held.add(k); e.preventDefault(); }
});
window.addEventListener('keyup', (e) => {
  if (e.key === ' ' && game === hoops && hoops.charge) { e.preventDefault(); hoops.chargeRelease(); }
  held.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key);
});
setInterval(() => {
  if (!held.size || !controllingPlayer('local')) return;
  if (held.has('ArrowLeft')) game.nudge('x', -1);
  if (held.has('ArrowRight')) game.nudge('x', 1);
  if (held.has('a')) game.nudge('angle', -1);
  if (held.has('d')) game.nudge('angle', 1);
}, 50);

let localSens = localStorage.getItem('sb-sens-local') || 'mid';
const renderSens = [];
const setSens = (v) => { localSens = v; localStorage.setItem('sb-sens-local', v); for (const r of renderSens) r(); };
renderSens.push(segBind('#localSensSeg', () => localSens, setSens), segBind('#optSens', () => localSens, setSens));

// ---------- Startseite: Optionen, Handy verbinden, Spielkacheln ----------

$('#profileBtn').addEventListener('click', () => openProfile());
$('#phoneJoinBtn').addEventListener('click', () => $('#phoneDlg').showModal());
const renderOptSound = segBind('#optSound', () => (sound.muted ? 'off' : 'on'), (v) => { sound.unlock(); sound.setMuted(v === 'off'); setTimeout(updateSoundBtn, 50); });
const GFX_NAMES = { high: 'Hoch', medium: 'Mittel', low: 'Niedrig' };
function renderOptGfx() {
  const g = getGfx();
  for (const b of document.querySelectorAll('#optGfx button')) b.classList.toggle('on', b.dataset.v === g.pref);
  $('#optGfxDesc').textContent = g.pref === 'auto' ? `Passt sich dem Gerät an (gerade: ${GFX_NAMES[g.tier] || g.tier})` : 'Fest eingestellt. Niedrig hilft auf langsamen Laptops.';
}
$('#optGfx').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-v]');
  if (!b) return;
  getGfx().setPreference(b.dataset.v);
  renderOptGfx();
});
$('#optionsBtn').addEventListener('click', () => { renderOptSound(); renderOptGfx(); $('#optionsDlg').showModal(); });
$('#optFs').addEventListener('click', () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen?.();
});
// Spielauswahl in lokaler Lobby und beim Erstellen einer Online-Lobby (bisher gibt es nur Bowling)
for (const t of document.querySelectorAll('[data-soon]')) {
  t.addEventListener('click', () => toast(t.dataset.soon === 'online'
    ? 'Tischtennis online kommt bald. Lokal kannst du es schon spielen: „Lokal spielen“ wählen.'
    : 'Dieses Spiel kommt bald. Es wird mit Level 12 freigeschaltet.'));
}
function renderSport() {
  for (const b of $$('#lobby [data-game]')) b.classList.toggle('on', b.dataset.game === sport);
  $('#ppOptions').classList.toggle('hidden', sport !== 'pingpong');
  $('#tnOptions')?.classList.toggle('hidden', sport !== 'tennis');
  $('#vbOptions')?.classList.toggle('hidden', sport !== 'volleyball');
  $('#bowlOptions').classList.toggle('hidden', sport !== 'bowling');
  $('#hbOptions')?.classList.toggle('hidden', sport !== 'basketball');
  $('#lobbyTitle').textContent = SPORTS[sport];
  renderLobby();
  broadcast();
}
for (const b of $$('#lobby [data-game]')) {
  b.addEventListener('click', () => {
    sport = b.dataset.game;
    localStorage.setItem('sb-sport', sport);
    renderSport();
  });
}
segBind('#ppCpuSeg', () => ppCpu, (v) => { ppCpu = v; localStorage.setItem('sb-pp-cpu', v); });
segBind('#ppPointsSeg', () => ppPoints, (v) => { ppPoints = Number(v); localStorage.setItem('sb-pp-points', v); });
segBind('#tnCpuSeg', () => tnCpu, (v) => { tnCpu = v; localStorage.setItem('sb-tn-cpu', v); });
segBind('#tnGamesSeg', () => tnGames, (v) => { tnGames = Number(v); localStorage.setItem('sb-tn-games', v); });
segBind('#vbCpuSeg', () => vbCpu, (v) => { vbCpu = v; localStorage.setItem('sb-vb-cpu', v); });
segBind('#vbPointsSeg', () => vbPoints, (v) => { vbPoints = Number(v); localStorage.setItem('sb-vb-points', v); });
renderSport();
$('#progressCard').addEventListener('click', () => openProfile());
renderProgress();
setInterval(() => { if (view === 'home' && mode === 'lobby' && !document.hidden) renderProgress(); }, 60000);

// ---------- Start ----------

renderLobby();
renderAccount();
// Wer mit Google angemeldet war, sieht sein Profil gleich wieder
if (localStorage.getItem('sb-google') === '1' || localStorage.getItem('sb-has-profile') === '1') ensureUser().then(renderAccount).catch(() => {});

// Einladungslink (?join=CODE) oder Neuladen in einer Lobby
(async () => {
  const params = new URLSearchParams(location.search);
  const code = normalizeCode(params.get('join') || sessionStorage.getItem('sb-lobby') || '');
  if (code.length !== 5) return;
  if (params.has('join')) {
    params.delete('join');
    history.replaceState(null, '', location.pathname + (params.toString() ? `?${params}` : ''));
  }
  try {
    await goOnline();
    $('#codeInput').value = code;
    await joinLobby(code, $('#codeBtn'));
  } catch (e) { console.warn(e); }
})();

// Testzugang für automatisierte Prüfungen
window.__sb = { get game() { return game; }, get pong() { return pong; }, get tennis() { return tennis; }, get volley() { return volley; }, setSport: (v) => { sport = v; renderSport(); }, players: () => players, uid: () => userData()?.uid, user: () => userData(), startGame, online: () => online, addGuest: () => $$('.guest-btn')[0].click(), show };
