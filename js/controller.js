// Handy-Controller: Sensoren auslesen, Wurf erkennen, an den Bildschirm senden.
import { ClientNet } from './net.js';
import { GyroSwing, PointerSwing } from './motion.js';
import { dirText, spinText, SENS, ballDeflection } from './format.js';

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
  hasGyro = await enableSensors();
  keepAwake();
  updateSensorInfo();
  net = new ClientNet({
    room, clientId,
    hello: () => ({ name: localStorage.getItem('sb-name') || '' }),
    onStatus: (s) => {
      const labels = { connecting: 'verbinde …', open: 'verbunden', closed: 'getrennt', notfound: 'Raum nicht gefunden', error: 'Fehler' };
      $('#conn').textContent = labels[s] || s;
      $('#conn').className = 'pill ' + (s === 'open' ? 'ok' : s === 'connecting' ? '' : 'bad');
      if (s === 'notfound' && !state) {
        $('#joinErr').textContent = 'Kein Bildschirm mit diesem Code gefunden. Ist die Seite auf dem Laptop/iPad offen?';
        $('#joinBtn').disabled = false;
        $('#joinBtn').textContent = "Los geht's";
      }
    },
    onMessage: onMessage,
  });
});

// ---------- Nachrichten vom Bildschirm ----------

const BUZZ = { turn: [70, 60, 70], release: [25], hit: [90], strike: [120, 60, 120, 60, 350], spare: [120, 60, 250], gutter: [400], result: [40] };

function onMessage(msg) {
  if (msg.t === 'state') { state = msg; render(); return; }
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
  if (!s.you) {
    show('sPlay');
    $('#turnBanner').textContent = s.mode === 'lobby' ? 'Die Runde ist voll (4 Spieler).' : 'Spiel läuft – beim nächsten Spiel bist du dabei.';
    $('#turnBanner').className = 'banner';
    $('#aim').classList.add('hidden');
    setThrowZone(false);
    return;
  }
  document.documentElement.style.setProperty('--me', s.you.color);
  $('#meBall').style.background = s.you.color;
  if (document.activeElement !== $('#meName')) $('#meName').value = s.you.name;

  if (s.mode === 'lobby') {
    show('sLobby');
    $('#lobbyList').innerHTML = s.players.map((p) =>
      `<li style="--c:${p.color}"><span class="ballicon"></span>${esc(p.name)}${p.id === s.you.id ? ' <i>(du)</i>' : ''}${p.phone ? '' : ' <i>🖱️</i>'}</li>`).join('');
    setThrowZone(true, 'practice');
    return;
  }
  if (s.mode === 'over') {
    show('sOver');
    const medals = ['🥇', '🥈', '🥉', '🎳'];
    $('#rank').innerHTML = (s.ranking || []).map((p, i) =>
      `<li style="--c:${p.color}"><span>${medals[i] || ''}</span>${esc(p.name)}<b>${p.total}</b></li>`).join('');
    setThrowZone(false);
    return;
  }
  // Spiel
  show('sPlay');
  const g = s.game;
  const mine = g.turn && g.turn.playerId === s.you.id;
  const banner = $('#turnBanner');
  if (s.canControl) {
    banner.innerHTML = mine ? `Du bist dran! <small>Frame ${g.turn.frame} · ${g.turn.ball}. Wurf</small>`
      : `Für <b>${esc(g.turn.name)}</b> werfen <small>Frame ${g.turn.frame} · ${g.turn.ball}. Wurf</small>`;
    banner.className = 'banner go';
  } else if (g.turn) {
    banner.innerHTML = g.phase === 'over' ? 'Fertig!' : mine ? `Kugel rollt … <small>${esc(g.lastText || '')}</small>`
      : `<b>${esc(g.turn.name)}</b> ist dran`;
    banner.className = 'banner';
  }
  $('#aim').classList.toggle('hidden', !s.canControl);
  setThrowZone(s.canControl, 'game');
  $('#scoresMini').innerHTML = g.players.map((p) =>
    `<li style="--c:${p.color}" class="${g.turn && p.id === g.turn.playerId ? 'cur' : ''}"><span class="ballicon"></span>${esc(p.name)}<b>${p.total}</b></li>`).join('');
}

// ---------- Wurf-Knopf ----------

let zoneMode = null; // 'game' | 'practice'
let armTimer = null;

function setThrowZone(on, kind) {
  zoneMode = on ? kind : null;
  $('#throwZone').classList.toggle('hidden', !on);
  $('#throwZone').classList.toggle('mini', kind === 'practice');
  $('#holdBtn').querySelector('.lbl').textContent = useSwipe() ? 'WISCHEN' : 'HALTEN';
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
  $('#sensorInfo').textContent = hasGyro
    ? 'Bewegungssensoren aktiv.'
    : 'Keine Bewegungssensoren verfügbar (oder nicht erlaubt) – Wisch-Steuerung aktiv. Auf dem iPhone: Seite neu laden und „Erlauben“ tippen.';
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
