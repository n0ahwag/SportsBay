// Handy-Controller: Sensoren auslesen, Wurf erkennen, an den Bildschirm senden.
import { ClientNet } from './net.js';
import { GyroSwing, PointerSwing, PaddleSwing } from './motion.js';
import { dirText, spinText, SENS, ballDeflection } from './format.js';
import { icon, hydrateIcons, PIN_MARK } from './icons.js';

hydrateIcons();
for (const el of document.querySelectorAll('[data-pin]')) el.innerHTML = PIN_MARK;
const initial = (n) => (String(n || '').trim()[0] || '?').toUpperCase();

function dirHtml(d) {
  const a = Math.abs(d || 0);
  // Farbe danach, wie stark die Kugel bei der gewählten Empfindlichkeit abgelenkt wird
  const defl = Math.abs(ballDeflection(d || 0, sens));
  const cls = defl < 0.6 ? 'good' : defl < 1.8 ? 'ok' : 'bad';
  return `<span class="dir ${cls}">${dirText(d || 0)}</span>`;
}

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const params = new URLSearchParams(location.search);

let clientId = localStorage.getItem('sb-client');
if (!clientId) { clientId = 'c' + Math.random().toString(36).slice(2, 10); localStorage.setItem('sb-client', clientId); }

const gyro = new GyroSwing();
const swipe = new PointerSwing();
gyro.invertSpin = localStorage.getItem('sb-invert') === '1';
const paddle = new PaddleSwing();
paddle.hand = localStorage.getItem('sb-hand') === 'L' ? 'L' : 'R';
paddle.swap = localStorage.getItem('sb-pp-swap') === '1';
let hand = localStorage.getItem('sb-hand') || null; // null = noch nicht gewählt
let hasGyro = false;
let forceSwipe = localStorage.getItem('sb-swipe') === '1';
let sens = SENS[localStorage.getItem('sb-sens')] ? localStorage.getItem('sb-sens') : 'mid';
let net = null;
let lastJoinStatus = '';
let state = null;
let sportNow = 'bowling';
let wakeLock = null;

$('#room').value = (params.get('r') || '').toUpperCase();
$('#name').value = localStorage.getItem('sb-name') || '';
if (!$('#room').value) $('#room').focus();

// ---------- Sensoren ----------

async function enableSensors() {
  try {
    if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
      // iPhone: muss direkt aus einem Tipp heraus passieren, deshalb beide Anfragen gleichzeitig
      const asks = [DeviceMotionEvent.requestPermission()];
      if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
        asks.push(DeviceOrientationEvent.requestPermission().catch(() => 'denied'));
      }
      const [res] = await Promise.all(asks);
      if (res !== 'granted') return false;
    }
  } catch { return false; }
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(false), 1500);
    const probe = (e) => {
      const r = e.rotationRate;
      if (r && (r.alpha !== null || r.beta !== null)) {
        clearTimeout(t);
        window.removeEventListener('devicemotion', probe);
        resolve(true);
      }
    };
    window.addEventListener('devicemotion', probe);
  });
}

window.addEventListener('devicemotion', (e) => { const t = performance.now(); gyro.feed(e.rotationRate, t); paddle.feed(e.rotationRate, t); });
window.addEventListener('deviceorientation', (e) => { gyro.setOrientation(e.beta, e.gamma); paddle.setOrientation(e.beta, e.gamma); });

async function keepAwake() {
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* egal */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') keepAwake(); });

function useSwipe() { return forceSwipe || !hasGyro; }

// ---------- Beitreten ----------

$('#room').addEventListener('input', (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });

$('#joinBtn').addEventListener('click', async () => {
  const room = $('#room').value.trim();
  if (room.length !== 4) { $('#joinErr').textContent = 'Bitte den 4-stelligen Raumcode vom Bildschirm eingeben.'; return; }
  const name = $('#name').value.trim();
  localStorage.setItem('sb-name', name);
  $('#joinBtn').disabled = true;
  $('#joinBtn').textContent = 'Verbinde …';
  if (net) { net.room = room; lastJoinStatus = ''; $('#joinErr').textContent = ''; net.retry(0); return; }
  hasGyro = await enableSensors();
  keepAwake();
  updateSensorInfo();
  net = new ClientNet({
    room, clientId,
    hello: () => ({ name: localStorage.getItem('sb-name') || '', hand: hand || '' }),
    onStatus: (s, err) => {
      const labels = { signal: 'Verbinde …', connecting: 'Verbinde …', open: 'Verbunden', closed: 'Getrennt', notfound: 'Nicht gefunden', timeout: 'Verbinde …', error: 'Fehler' };
      $('#conn').innerHTML = `<span class="dot"></span>${labels[s] || s}`;
      $('#conn').className = 'chip ' + (s === 'open' ? 'ok' : ['signal', 'connecting', 'timeout'].includes(s) ? '' : 'bad');
      if (state) return;
      const msgs = {
        signal: 'Verbinde mit dem Vermittlungsdienst …',
        connecting: 'Suche den Bildschirm …',
        open: 'Verbunden, warte auf den Bildschirm …',
        notfound: `Kein Bildschirm mit dem Code ${net?.room || room} gefunden. Ist die Seite auf dem Laptop/iPad offen und zeigt denselben Code? Neuer Versuch läuft …`,
        timeout: 'Die Direktverbindung zum Bildschirm klappt nicht. Sind Handy und Bildschirm online? Neuer Versuch läuft …',
        error: `Verbindungsfehler${err?.type ? ` (${err.type})` : ''}. Neuer Versuch läuft …`,
        closed: 'Verbindung getrennt. Neuer Versuch läuft …',
      };
      if (s === 'connecting' && lastJoinStatus === 'notfound') return; // Fehlermeldung stehen lassen
      lastJoinStatus = s;
      $('#joinErr').textContent = msgs[s] || '';
      $('#joinErr').classList.toggle('info', ['signal', 'connecting', 'open'].includes(s));
      if (s === 'notfound') {
        $('#joinBtn').disabled = false;
        $('#joinBtn').textContent = 'Erneut versuchen';
      }
    },
    onMessage: onMessage,
  });
});

// ---------- Nachrichten vom Bildschirm ----------

const BUZZ = { turn: [70, 60, 70], release: [25], hit: [90], strike: [120, 60, 120, 60, 350], spare: [120, 60, 250], gutter: [400], result: [40] };

function onMessage(msg) {
  if (msg.t === 'state') { state = msg; $('#joinErr').textContent = ''; render(); return; }
  if (msg.t === 'buzz') { navigator.vibrate?.(BUZZ[msg.kind] || 30); return; }
  if (msg.t === 'pphit') { ppFeedback(msg); return; }
  if (msg.t === 'thrown') {
    if (msg.ideal !== undefined) {
      $('#feedback').innerHTML = `Kraft <b>${msg.power} %</b> · ${hoopsVerdict(msg.power / 100, msg.ideal)}<br>Ziel: etwa ${msg.ideal} % · ${dirHtml(msg.dir)}`;
      return;
    }
    $('#feedback').innerHTML = `<b>${msg.kmh} km/h</b> · ${dirHtml(msg.dir)}<br>${spinText(msg.spin)}`;
  }
}

function show(id) {
  for (const s of document.querySelectorAll('.screen')) s.classList.toggle('hidden', s.id !== id);
}

function render() {
  const s = state;
  if (!s) return;
  const kind = s.mode === 'lobby' ? s.sport : s.game?.kind || s.sport;
  const tn = kind === 'tennis';
  const vb = kind === 'volleyball';
  const pp = kind === 'pingpong' || tn || vb; // Schwung-Sportarten: Handy wie Schläger bzw. Arm
  const hb = kind === 'basketball';
  sportNow = tn ? 'tennis' : vb ? 'volleyball' : pp ? 'pingpong' : hb ? 'basketball' : 'bowling';
  for (const el of document.querySelectorAll('.only-pp')) el.classList.toggle('hidden', !pp);
  if (pp) renderRacketHelp(sportNow);
  for (const el of document.querySelectorAll('.only-bowling')) el.classList.toggle('hidden', pp || hb);
  for (const el of document.querySelectorAll('.only-hoops')) el.classList.toggle('hidden', !hb);
  paddle.enabled = pp && hasGyro && !forceSwipe && !!s.you && s.mode !== 'over';
  renderHand();
  $('#remote').classList.toggle('hidden', !(s.you && s.mode !== 'game'));
  if (!s.you) {
    show('sPlay');
    $('#turnBanner').innerHTML = s.mode === 'lobby'
      ? '<span class="eyebrow">Lobby</span><div class="title">Die Runde ist voll</div>'
      : '<span class="eyebrow">Spiel läuft</span><div class="title">Beim nächsten Spiel bist du dabei</div>';
    $('#turnBanner').className = 'banner';
    $('#aim').classList.add('hidden');
    setThrowZone(false);
    return;
  }
  document.documentElement.style.setProperty('--me', s.you.color);
  $('#meBall').style.setProperty('--c', s.you.color);
  $('#meBall').textContent = initial(s.you.name);
  if (document.activeElement !== $('#meName')) $('#meName').value = s.you.name;

  if (s.mode === 'lobby') {
    show('sLobby');
    $('#lobbyList').innerHTML = s.players.map((p) =>
      `<li><span class="avatar sm" style="--c:${p.color}">${esc(initial(p.name))}</span><span class="nm">${esc(p.name)}</span>${p.id === s.you.id ? '<span class="tag">Du</span>' : ''}${p.phone ? '' : `<span class="chip">${icon('mouse')}</span>`}</li>`).join('');
    $('#startBtn').classList.toggle('hidden', !s.canStart);
    $('#startNote').classList.toggle('hidden', !!s.canStart);
    $('#startNote').textContent = s.online
      ? `Online-Lobby „${s.online.name}“: Der Gastgeber startet das Spiel.`
      : 'Am Bildschirm „Lokal spielen“ wählen, dann kannst du hier starten.';
    setThrowZone(!pp, 'practice');
    return;
  }
  if (s.mode === 'over') {
    show('sOver');
    const r = s.ranking || [];
    $('#overTitle').textContent = r.length > 1 ? `${r[0].name} gewinnt!` : r.length ? `${r[0].total} Punkte` : 'Spiel vorbei';
    $('#rank').innerHTML = r.map((p, i) =>
      `<li><span class="pos">${i + 1}</span><span class="avatar sm" style="--c:${p.color}">${esc(initial(p.name))}</span><span class="nm">${esc(p.name)}</span><span class="pts">${p.total}</span></li>`).join('');
    $('#againBtn').classList.toggle('hidden', !s.canStart);
    $('#lobbyBtn').classList.toggle('hidden', !s.canStart);
    $('#lobbyBtn').innerHTML = `${icon('users')}${s.online ? 'Zur Lobby' : 'Spieler ändern'}`;
    $('#overNote').classList.toggle('hidden', !!s.canStart);
    setThrowZone(false);
    return;
  }
  // Spiel
  show('sPlay');
  const g = s.game;
  const racket = g.kind === 'pingpong' || g.kind === 'tennis' || g.kind === 'volleyball';
  $('#ppPlay').classList.toggle('hidden', !racket);
  if (racket) { renderPong(s, g); return; }
  if (g.kind === 'basketball') { renderHoops(s, g); return; }
  $('#feedback').classList.remove('hidden');
  const mine = g.turn && g.turn.playerId === s.you.id;
  const banner = $('#turnBanner');
  if (s.canControl) {
    const fr = `<span class="eyebrow">Frame ${g.turn.frame} · ${g.turn.ball}. Wurf</span>`;
    banner.innerHTML = mine ? `${fr}<div class="title">Du bist dran</div>`
      : `${fr}<div class="title">Für ${esc(g.turn.name)} werfen</div>`;
    banner.className = 'banner go';
  } else if (g.turn) {
    banner.innerHTML = g.phase === 'over' ? '<span class="eyebrow">Spiel</span><div class="title">Fertig</div>'
      : mine ? `<span class="eyebrow">${esc(g.lastText || 'Dein Wurf')}</span><div class="title">Kugel rollt …</div>`
        : `<span class="eyebrow">Frame ${g.turn.frame}${g.turn.local === false ? " · anderer Bildschirm" : ""}</span><div class="title">${esc(g.turn.name)} ist dran</div>`;
    banner.className = 'banner';
  }
  $('#aim').classList.toggle('hidden', !s.canControl);
  setThrowZone(s.canControl, 'game');
  $('#scoresMini').innerHTML = g.players.map((p) =>
    `<li class="${g.turn && p.id === g.turn.playerId ? 'cur' : ''}"><span class="avatar sm" style="--c:${p.color}">${esc(initial(p.name))}</span><span class="nm">${esc(p.name)}</span><b>${p.total}</b></li>`).join('');
}

// ---------- Basketball ----------

function renderHoops(s, g) {
  $('#feedback').classList.remove('hidden');
  const mine = g.turn && g.turn.playerId === s.you.id;
  const banner = $('#turnBanner');
  const where = g.turn ? `Position ${g.turn.spot}/5 · Ball ${g.turn.ball}/5` : '';
  if (g.phase === 'over') {
    banner.innerHTML = '<span class="eyebrow">Basketball</span><div class="title">Fertig</div>';
    banner.className = 'banner';
  } else if (s.canControl) {
    banner.innerHTML = `<span class="eyebrow">${where}</span><div class="title">${mine ? 'Du bist dran – werfen!' : `Für ${esc(g.turn.name)} werfen`}</div>`;
    banner.className = 'banner go';
  } else if (g.turn) {
    banner.innerHTML = mine
      ? `<span class="eyebrow">${where}</span><div class="title">${esc(g.lastText || 'Ball fliegt …')}</div>`
      : `<span class="eyebrow">${where}${g.turn.local === false ? ' · anderer Bildschirm' : ''}</span><div class="title">${esc(g.turn.name)} ist dran</div>`;
    banner.className = 'banner';
  }
  $('#aim').classList.add('hidden');
  setThrowZone(s.canControl, 'game');
  $('#scoresMini').innerHTML = g.players.map((p) =>
    `<li class="${g.turn && p.id === g.turn.playerId ? 'cur' : ''}"><span class="avatar sm" style="--c:${p.color}">${esc(initial(p.name))}</span><span class="nm">${esc(p.name)}</span><b>${p.total}</b></li>`).join('');
}

/** Wurfkraft beim Basketball: lockeres Schnippen aus dem Handgelenk (Gyroskop) oder Wischen */
function hoopsPower(r) {
  if (useSwipe()) return r.power;
  return Math.max(0, Math.min(1, ((r.forward || 0) - 140) / (880 - 140)));
}
function hoopsVerdict(power, ideal = 50) {
  const d = power * 100 - ideal;
  return Math.abs(d) <= 5 ? '<span class="dir good">perfekt</span>' : d < 0 ? '<span class="dir bad">zu schwach</span>' : '<span class="dir bad">zu stark</span>';
}

// ---------- Tischtennis ----------

const STROKE = { fh: 'Vorhand', bh: 'Rückhand' };
const TYPE = { smash: 'Schmetterball!', attack: 'Angriff', drive: 'Konter', push: 'Schupf', mishit: 'Verschlagen' };
const TN_TYPE = { smash: 'Schmetterball!', power: 'Power-Schlag', drive: 'Grundschlag', slice: 'Slice', mishit: 'Verschlagen' };
const VB_TYPE = { pass: 'Annahme', dig: 'Abwehr', set: 'Zuspiel', bump: 'Bagger-Zuspiel', smash: 'Schmetterball!', attack: 'Angriff', shot: 'Lob', free: 'Freeball', shank: 'Verschlagen', mishit: 'Verschlagen' };
const VB_WANT = { recv: 'Annahme – baggern!', dig: 'Abwehr – baggern!', set: 'Zuspiel – pritschen!', attack: 'Angriff – schlagen!' };
const SPORT_NAME = { pingpong: 'Tischtennis', tennis: 'Tennis', volleyball: 'Volleyball' };

let helpFor = null;
function renderRacketHelp(want) {
  if (helpFor === want) return;
  helpFor = want;
  const tn = want === 'tennis';
  $('#ppHead').textContent = `${SPORT_NAME[want] || 'Tischtennis'} · Schlaghand`;
  $('#ppPractice').textContent = want === 'volleyball' ? 'Schwing einmal fest und einmal locker' : 'Schwing einmal Vorhand und einmal Rückhand';
  $('#ppOut').textContent = want === 'volleyball' ? 'Schwing das Handy, wenn der Ball bei dir ist' : 'Schwing das Handy wie einen Schläger';
  $('#ppOut').className = 'pp-out';
  $('#ppHelp').innerHTML = want === 'volleyball'
    ? 'Handy in die Schlaghand nehmen. Du läufst automatisch zum Ball, du bestimmst nur den <b>Moment</b>: Annahme und Abwehr mit beiden Armen nach oben (<b>Bagger</b>), Zuspiel über dem Kopf (<b>Pritschen</b>), Angriff mit einem Schwung von oben. Fest = <b>Schmetterball</b> (lila Ring), locker = <b>Lob</b> über den Block. <b>Aufschlag:</b> einmal schwingen wirft den Ball hoch, nochmal schwingen, wenn er oben ist.'
    : tn
    ? 'Handy wie einen Tennisschläger halten. <b>Aufschlag:</b> einmal schwingen wirft den Ball hoch, nochmal schwingen, wenn er ganz oben ist. Im Ballwechsel läufst du automatisch zum Ball: Vorhand quer vor den Körper, Rückhand mit dem Handrücken voran. Fester = schneller, lila Ring = fest schlagen für den <b>Schmetterball</b>.'
    : 'Handy wie einen Schläger halten. Kommt der Ball auf deine Vorhand-Seite, schwingst du quer vor den Körper (<b>Vorhand</b>). Auf der anderen Seite schlägst du mit dem Handrücken voran (<b>Rückhand</b>). Fester schwingen = schnellerer Ball, fest auf einen hohen Ball = <b>Schmetterball</b>. Kein Knopf nötig.';
}

function renderPong(s, g) {
  const banner = $('#turnBanner');
  const tn = g.kind === 'tennis';
  const vb = g.kind === 'volleyball';
  const title = SPORT_NAME[g.kind] || 'Tischtennis';
  const inMatch = g.players.some((p) => p.id === s.you.id);
  const score = tn ? g.players.map((p) => `${p.total} (${p.pts})`).join(' : ') : g.players.map((p) => p.total).join(' : ');
  const myServe = g.server?.id === s.you.id;
  if (!inMatch) {
    banner.innerHTML = `<span class="eyebrow">${title} · ${score}</span><div class="title">Du schaust zu</div>`;
    banner.className = 'banner';
  } else if ((tn || vb) && g.phase === 'toss' && myServe) {
    banner.innerHTML = `<span class="eyebrow">${title} · ${esc(g.call || score)}</span><div class="title">Ball oben – jetzt schlagen!</div>`;
    banner.className = 'banner go';
  } else if (g.phase === 'serve' && myServe) {
    banner.innerHTML = `<span class="eyebrow">${title} · ${esc(tn || vb ? g.call || score : score)}</span><div class="title">${tn || vb ? `${g.serveNo === 2 ? '2. Aufschlag' : 'Dein Aufschlag'} – schwingen = hochwerfen` : 'Dein Aufschlag – schwingen!'}</div>`;
    banner.className = 'banner go';
  } else if (g.waiting === s.you.id) {
    const what = vb ? (g.ring ? 'Schmetterball – fest schlagen!' : VB_WANT[g.want] || 'Ball kommt – spielen!') : 'Ball kommt – schlagen!';
    banner.innerHTML = `<span class="eyebrow">${title} · ${esc(tn || vb ? g.call || score : score)}</span><div class="title">${what}</div>`;
    banner.className = `banner go${vb && g.ring ? ' smash' : ''}`;
  } else {
    const sub = tn ? (g.target === 1 ? 'Ein Spiel' : `Best of ${g.target}`) : vb ? `Satz bis ${g.target}` : `bis ${g.target}`;
    banner.innerHTML = `<span class="eyebrow">${title} · ${sub}</span><div class="title">${esc(g.lastText && g.phase === 'point' ? g.lastText : tn ? g.call || score : score)}</div>`;
    banner.className = 'banner';
  }
  $('#aim').classList.add('hidden');
  setThrowZone(false);
  $('#ppButtons').classList.toggle('hidden', !(inMatch && (!hasGyro || forceSwipe)));
  const order = paddle.hand === 'L' ? ['fh', 'bh'] : ['bh', 'fh'];
  const btns = $('#ppButtons').querySelectorAll('[data-pp]');
  if (vb) {
    // Volleyball: Seite egal, nur die Kraft zählt (locker = Lob, fest = Angriff/Schmetterball)
    btns.forEach((b, i) => { b.dataset.pp = 'fh'; b.dataset.power = i ? '0.85' : '0.2'; b.textContent = i ? 'Spielen' : 'Locker (Lob)'; b.className = `btn btn-lg ${i ? 'btn-primary' : 'btn-secondary'}`; });
  } else {
    btns.forEach((b, i) => { b.dataset.pp = order[i]; delete b.dataset.power; b.textContent = STROKE[order[i]]; b.className = `btn btn-lg ${order[i] === 'fh' ? 'btn-primary' : 'btn-secondary'}`; });
  }
  $('#feedback').classList.add('hidden');
  $('#scoresMini').innerHTML = g.players.map((p) =>
    `<li class="${g.server && p.id === g.server.id ? 'cur' : ''}"><span class="avatar sm" style="--c:${p.color}">${esc(initial(p.name))}</span><span class="nm">${esc(p.name)}</span><b>${p.total}${tn ? ` <small>${esc(p.pts)}</small>` : ''}</b></li>`).join('');
}

function ppFeedback(r) {
  const out = $('#ppOut');
  const tn = sportNow === 'tennis';
  const vb = sportNow === 'volleyball';
  if (r.kind === 'hit' && vb) {
    out.innerHTML = `<b>${esc(VB_TYPE[r.type] || 'Treffer')}</b> · ${esc(r.timing)}${r.kmh && (r.type === 'smash' || r.type === 'attack') ? ` · ${r.kmh} km/h` : ''}`;
    out.className = `pp-out ${r.type === 'mishit' || r.type === 'shank' ? 'bad' : r.type === 'smash' || r.timing === 'Perfekt' ? 'top' : 'good'}`;
  } else if (r.kind === 'idle' && vb) {
    out.textContent = 'Der Ball ist gerade nicht bei dir.';
    out.className = 'pp-out';
  } else if (r.kind === 'hit') {
    out.innerHTML = r.wrong
      ? `<b>${STROKE[r.stroke]}</b> auf der falschen Seite – komisch getroffen!`
      : `<b>${STROKE[r.stroke]}</b> · ${esc(r.timing)} · ${(tn ? TN_TYPE : TYPE)[r.type] || ''}${r.kmh ? ` · ${r.kmh} km/h` : ''}`;
    out.className = `pp-out ${r.wrong || r.type === 'mishit' ? 'bad' : r.type === 'smash' ? 'top' : 'good'}`;
  } else if (r.kind === 'toss') {
    out.innerHTML = 'Ball ist oben … <b>jetzt nochmal schwingen!</b>';
    out.className = 'pp-out';
  } else if (r.kind === 'serve') {
    out.innerHTML = r.timing ? `<b>Aufschlag</b> · ${esc(r.timing)} · ${r.kmh} km/h` : 'Aufschlag!';
    out.className = `pp-out ${r.timing === 'Perfekt' ? 'top' : r.timing === 'Gut' ? 'good' : r.timing ? 'bad' : 'good'}`;
  } else if (r.kind === 'wait') {
    out.textContent = 'Moment … gleich nochmal schwingen.';
    out.className = 'pp-out';
  } else if (r.kind === 'early') {
    out.textContent = r.serve ? 'Zu früh – warte, bis der Ball ganz oben ist.' : tn || vb ? 'Zu früh – warte, bis der Ball bei dir ist.' : 'Zu früh – warte, bis der Ball aufspringt.';
    out.className = 'pp-out';
  } else if (r.kind === 'late') {
    out.textContent = 'Zu spät!';
    out.className = 'pp-out bad';
  }
}

paddle.onStroke = (r) => {
  const s = state;
  if (!s) return;
  navigator.vibrate?.(r.power > 0.7 ? 35 : 18);
  const vb = sportNow === 'volleyball';
  const txt = vb ? `Schwung · Kraft <b>${Math.round(r.power * 100)} %</b>` : `<b>${STROKE[r.stroke]}</b> · Kraft ${Math.round(r.power * 100)} %`;
  if (s.mode === 'lobby') {
    const tip = vb
      ? (r.power >= 0.5 ? 'Fest – Angriff, mit lila Ring ein Schmetterball' : r.power < 0.33 ? 'Locker – Lob über den Block' : 'Mittel – sicherer Angriff')
      : sportNow === 'tennis'
      ? (r.power > 0.72 ? 'Fest – Power-Schlag und Schmetterball' : r.power < 0.33 ? 'Leicht – langsamer Slice' : 'Mittel – sicherer Grundschlag')
      : (r.power > 0.72 ? 'Fest – gut für Angriff und Schmetterball' : r.power < 0.33 ? 'Leicht – kurzer Schupf' : 'Mittel – sicherer Konter');
    $('#ppPractice').innerHTML = `${txt}<br><span class="note">${tip}</span>`;
    return;
  }
  if (s.mode === 'game' && ['pingpong', 'tennis', 'volleyball'].includes(s.game?.kind)) {
    net?.send({ t: 'pp', stroke: r.stroke, power: Math.round(r.power * 100) / 100, lat: Math.max(0, (performance.now() - r.t) / 1000) });
    $('#ppOut').innerHTML = txt;
    $('#ppOut').className = 'pp-out';
  }
};

for (const b of document.querySelectorAll('[data-pp]')) {
  b.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    navigator.vibrate?.(20);
    net?.send({ t: 'pp', stroke: b.dataset.pp, power: Number(b.dataset.power) || 0.6, lat: 0 });
  });
}

function renderHand() {
  for (const b of document.querySelectorAll('[data-hand]')) b.classList.toggle('on', b.dataset.hand === hand);
  $('#handAsk').classList.toggle('warn', !hand);
  $('#handAsk').textContent = hand ? `Du spielst als ${hand === 'L' ? 'Linkshänder' : 'Rechtshänder'}.` : 'Mit welcher Hand spielst du? Bitte wählen.';
}
for (const b of document.querySelectorAll('[data-hand]')) {
  b.addEventListener('click', () => {
    hand = b.dataset.hand;
    localStorage.setItem('sb-hand', hand);
    paddle.hand = hand;
    net?.send({ t: 'hand', hand });
    renderHand();
  });
}
renderHand();

// ---------- Wurf-Knopf ----------

let zoneMode = null; // 'game' | 'practice'
let armTimer = null;

function setThrowZone(on, kind) {
  zoneMode = on ? kind : null;
  $('#throwZone').classList.toggle('hidden', !on);
  $('#throwZone').classList.toggle('mini', kind === 'practice');
  $('#holdBtn').querySelector('.lbl').textContent = useSwipe() ? 'Wischen' : 'Halten';
  $('#holdBtn').querySelector('.sub').textContent = useSwipe()
    ? 'drücken · nach unten ziehen · nach oben schnippen'
    : sportNow === 'basketball' ? 'anwinkeln · nach vorne-oben schnippen · loslassen' : 'ausholen · schwingen · loslassen';
  if (!on) abortSwing();
}

function abortSwing() {
  clearInterval(armTimer);
  armTimer = null;
  gyro.reset();
  swipe.reset();
  $('#holdBtn').classList.remove('down');
}

const hold = $('#holdBtn');
hold.addEventListener('contextmenu', (e) => e.preventDefault());
hold.addEventListener('pointerdown', (e) => {
  if (!zoneMode) return;
  e.preventDefault();
  hold.setPointerCapture(e.pointerId);
  hold.classList.add('down');
  navigator.vibrate?.(15);
  if (useSwipe()) swipe.begin(e.clientX, e.clientY);
  else gyro.begin();
  if (zoneMode === 'game') {
    net?.send({ t: 'swing', s: 'start' });
    armTimer = setInterval(() => {
      const a = useSwipe() ? swipe.armAngle : gyro.armAngle;
      net?.send({ t: 'arm', a: Math.round(a) });
    }, 33);
  }
});
hold.addEventListener('pointermove', (e) => {
  if (useSwipe() && swipe.active) swipe.move(e.clientX, e.clientY, performance.now(), window.innerHeight * 0.22);
});
const release = () => {
  if (!hold.classList.contains('down')) return;
  hold.classList.remove('down');
  clearInterval(armTimer);
  armTimer = null;
  const r = useSwipe() ? swipe.end(performance.now(), window.innerHeight * 0.22) : gyro.end(performance.now());
  const out = zoneMode === 'practice' ? (sportNow === 'basketball' ? $('#hbPractice') : $('#practiceOut')) : $('#feedback');
  if (!r.ok) {
    out.textContent = sportNow === 'basketball' ? 'Nicht erkannt – Hand erst nach hinten anwinkeln, dann nach vorne schnippen und dabei loslassen.' : 'Zu schwach – kräftiger nach vorne schwingen und dabei loslassen!';
    if (zoneMode === 'game') net?.send({ t: 'swing', s: 'cancel', reason: r.reason });
    return;
  }
  navigator.vibrate?.(30);
  if (sportNow === 'basketball') {
    const power = hoopsPower(r);
    if (zoneMode === 'practice') {
      $('#hbPractice').innerHTML = `Kraft <b>${Math.round(power * 100)} %</b> · ${hoopsVerdict(power)}<br>${dirHtml(r.dir)}`;
    } else {
      out.textContent = 'Geworfen!';
      net?.send({ t: 'throw', power: Math.round(power * 1000) / 1000, spin: 0, dir: r.dir, sens });
    }
    return;
  }
  if (zoneMode === 'practice') {
    out.innerHTML = `Kraft <b>${Math.round(r.power * 100)} %</b> · ${dirHtml(r.dir)}<br>${spinText(r.spin)}`;
  } else {
    out.textContent = 'Geworfen!';
    net?.send({ t: 'throw', power: r.power, spin: r.spin, dir: r.dir, sens });
  }
};
hold.addEventListener('pointerup', release);
hold.addEventListener('pointercancel', release);

// Zielen: gedrückt halten = wiederholen
for (const b of document.querySelectorAll('.rep')) {
  let timer = null;
  const send = () => net?.send({ t: 'nudge', kind: b.dataset.kind, dir: Number(b.dataset.dir) });
  b.addEventListener('pointerdown', (e) => { e.preventDefault(); send(); clearInterval(timer); timer = setInterval(send, 60); });
  const stop = () => { clearInterval(timer); timer = null; };
  b.addEventListener('pointerup', stop);
  b.addEventListener('pointercancel', stop);
  b.addEventListener('pointerleave', stop);
  b.addEventListener('contextmenu', (e) => e.preventDefault());
}

// ---------- Lobby / Ergebnis ----------

$('#startBtn').addEventListener('click', () => net?.send({ t: 'start' }));

// Fernbedienung: Richtungen wiederholen sich beim Halten
for (const b of document.querySelectorAll('[data-nav]')) {
  let timer = null, delay = null;
  const k = b.dataset.nav;
  const send = () => { net?.send({ t: 'nav', k }); navigator.vibrate?.(8); };
  const stop = () => { clearTimeout(delay); clearInterval(timer); b.classList.remove('is-pressed'); };
  b.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    try { b.setPointerCapture(e.pointerId); } catch { /* egal */ }
    b.classList.add('is-pressed');
    send();
    if (k !== 'ok' && k !== 'back') delay = setTimeout(() => { timer = setInterval(send, 160); }, 380);
  });
  b.addEventListener('pointerup', stop);
  b.addEventListener('pointercancel', stop);
  b.addEventListener('pointerleave', stop);
  b.addEventListener('contextmenu', (e) => e.preventDefault());
}
$('#againBtn').addEventListener('click', () => net?.send({ t: 'again' }));
$('#lobbyBtn').addEventListener('click', () => net?.send({ t: 'lobby' }));
$('#meName').addEventListener('change', (e) => {
  const n = e.target.value.trim();
  if (!n) return;
  localStorage.setItem('sb-name', n);
  net?.send({ t: 'rename', name: n });
});

// ---------- Empfindlichkeit ----------

const SENS_NOTE = {
  low: 'Kleine Abweichungen zählen nicht. Gut zum Einsteigen.',
  mid: 'Schiefe Schwünge lenken die Kugel spürbar ab.',
  high: 'Schon wenige Grad schief führen in die Rinne.',
};
function renderSens() {
  for (const b of document.querySelectorAll('[data-sens]')) b.classList.toggle('on', b.dataset.sens === sens);
  for (const n of document.querySelectorAll('[data-sens-note]')) n.textContent = SENS_NOTE[sens];
}
for (const b of document.querySelectorAll('[data-sens]')) {
  b.addEventListener('click', () => {
    sens = b.dataset.sens;
    localStorage.setItem('sb-sens', sens);
    renderSens();
  });
}
renderSens();

// ---------- Einstellungen ----------

function updateSensorInfo() {
  const names = { spec: 'Standard', webkit: 'iPhone', specNeg: 'Standard (gespiegelt)', webkitNeg: 'iPhone (gespiegelt)' };
  const det = gyro.lastDetect ? ' (erkannt)' : ' (vermutet, wird beim ersten Schwung geprüft)';
  $('#sensorInfo').textContent = !hasGyro
    ? 'Keine Bewegungssensoren verfügbar (oder nicht erlaubt), deshalb ist die Wisch-Steuerung aktiv. Auf dem iPhone: Seite neu laden und „Erlauben“ tippen.'
    : !gyro.up
      ? 'Bewegungssensoren aktiv, aber kein Lage-Sensor: Die Wurfrichtung kann nicht gemessen werden. Seite neu laden und Zugriff erlauben.'
      : `Bewegungs- und Lage-Sensoren aktiv. Achsen-Belegung: ${names[gyro.axisMap] || gyro.axisMap}${det}.`;
  $('#optSwipe').checked = useSwipe();
  $('#optSwipe').disabled = !hasGyro;
}
$('#optInvert').checked = gyro.invertSpin;
$('#optPpSwap').checked = paddle.swap;
$('#optPpSwap').addEventListener('change', (e) => {
  paddle.swap = e.target.checked;
  localStorage.setItem('sb-pp-swap', paddle.swap ? '1' : '0');
});
$('#gear').addEventListener('click', () => { updateSensorInfo(); $('#settings').showModal(); });
$('#settingsClose').addEventListener('click', () => $('#settings').close());
$('#optInvert').addEventListener('change', (e) => {
  gyro.invertSpin = e.target.checked;
  localStorage.setItem('sb-invert', e.target.checked ? '1' : '0');
});
$('#optSwipe').addEventListener('change', (e) => {
  forceSwipe = e.target.checked;
  localStorage.setItem('sb-swipe', forceSwipe ? '1' : '0');
  render();
});

// Testzugang für automatisierte Prüfungen
window.__sbc = { gyro, paddle, get state() { return state; }, setGyro: (v) => { hasGyro = v; } };
