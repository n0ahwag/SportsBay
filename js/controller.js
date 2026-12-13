// Handy-Controller: Sensoren auslesen, Wurf erkennen, an den Bildschirm senden.
import { ClientNet } from './net.js';
import { GyroSwing, PointerSwing } from './motion.js';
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
let hasGyro = false;
let forceSwipe = localStorage.getItem('sb-swipe') === '1';
let sens = SENS[localStorage.getItem('sb-sens')] ? localStorage.getItem('sb-sens') : 'mid';
let net = null;
let lastJoinStatus = '';
let state = null;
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

window.addEventListener('devicemotion', (e) => gyro.feed(e.rotationRate, performance.now()));
window.addEventListener('deviceorientation', (e) => gyro.setOrientation(e.beta, e.gamma));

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
    hello: () => ({ name: localStorage.getItem('sb-name') || '' }),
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
  if (msg.t === 'thrown') {
    $('#feedback').innerHTML = `<b>${msg.kmh} km/h</b> · ${dirHtml(msg.dir)}<br>${spinText(msg.spin)}`;
  }
}

function show(id) {
  for (const s of document.querySelectorAll('.screen')) s.classList.toggle('hidden', s.id !== id);
}

function render() {
  const s = state;
  if (!s) return;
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
    setThrowZone(true, 'practice');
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
    : 'ausholen · schwingen · loslassen';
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
  const out = zoneMode === 'practice' ? $('#practiceOut') : $('#feedback');
  if (!r.ok) {
    out.textContent = 'Zu schwach – kräftiger nach vorne schwingen und dabei loslassen!';
    if (zoneMode === 'game') net?.send({ t: 'swing', s: 'cancel', reason: r.reason });
    return;
  }
  navigator.vibrate?.(30);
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
  const stop = () => { clearTimeout(delay); clearInterval(timer); b.classList.remove('down'); };
  b.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    b.classList.add('down');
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
window.__sbc = { gyro, get state() { return state; }, setGyro: (v) => { hasGyro = v; } };
