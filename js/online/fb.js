// Firebase: wird erst geladen, wenn jemand den Online-Modus oder das Konto öffnet.
// Anmeldung: standardmäßig als Gast (anonym), freiwillig mit Google. Ein Gastkonto wird beim
// Google-Login verknüpft, damit nichts verloren geht.
import { FIREBASE_CONFIG, EMULATOR } from './config.js';

let ready = null;
export let fb = null; // die Firebase-Funktionen
export let auth = null;
export let db = null;

const listeners = new Set();
let current = null;

export function loadFirebase() {
  ready ??= (async () => {
    fb = await import('../../lib/firebase.js');
    const cfg = EMULATOR
      ? { ...FIREBASE_CONFIG, projectId: EMULATOR.projectId, databaseURL: `http://${EMULATOR.dbHost}:${EMULATOR.dbPort}?ns=${EMULATOR.projectId}-default-rtdb` }
      : FIREBASE_CONFIG;
    const app = fb.initializeApp(cfg);
    auth = fb.getAuth(app);
    db = fb.getDatabase(app);
    if (EMULATOR) {
      fb.connectAuthEmulator(auth, EMULATOR.auth, { disableWarnings: true });
      fb.connectDatabaseEmulator(db, EMULATOR.dbHost, EMULATOR.dbPort);
    }
    await new Promise((resolve) => {
      fb.onAuthStateChanged(auth, (u) => {
        current = u;
        for (const fn of listeners) fn(profile());
        resolve();
      });
    });
    if (!auth.currentUser) await fb.signInAnonymously(auth);
    return fb;
  })();
  ready.catch(() => { ready = null; });
  return ready;
}

/** Aktuelles Profil: { uid, guest, name, photo } oder null */
export function profile() {
  const u = current;
  if (!u) return null;
  const guest = u.isAnonymous;
  const name = (!guest && u.displayName) || localStorage.getItem('sb-screen-name') || '';
  return { uid: u.uid, guest, name, photo: guest ? null : u.photoURL || null };
}

export function onProfile(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function setGuestName(name) {
  localStorage.setItem('sb-screen-name', name);
  for (const fn of listeners) fn(profile());
}

export async function signInWithGoogle() {
  await loadFirebase();
  const provider = new fb.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    if (auth.currentUser?.isAnonymous) {
      await fb.linkWithPopup(auth.currentUser, provider);
      await auth.currentUser.reload();
      current = auth.currentUser;
    } else {
      await fb.signInWithPopup(auth, provider);
    }
  } catch (e) {
    // Google-Konto war schon mit SportsBay verbunden: einfach damit anmelden
    if (e.code === 'auth/credential-already-in-use') {
      const cred = fb.GoogleAuthProvider.credentialFromError(e);
      if (cred) await fb.signInWithCredential(auth, cred);
    } else throw e;
  }
  for (const fn of listeners) fn(profile());
  await saveUserProfile();
}

export async function signOutGoogle() {
  await loadFirebase();
  await fb.signOut(auth);
  await fb.signInAnonymously(auth);
}

/** Nur das Nötigste speichern: Anzeigename und Profilbild, keine E-Mail-Adresse.
 *  Ein selbst gewählter Benutzername bleibt erhalten. */
async function saveUserProfile() {
  const p = profile();
  if (!p || p.guest) return;
  const r = fb.ref(db, `users/${p.uid}`);
  const cur = (await fb.get(r)).val() || {};
  const upd = { seen: fb.serverTimestamp() };
  if (!cur.name) upd.name = (p.name || 'Spieler').slice(0, 20);
  await fb.update(r, upd);
}

export function authErrorText(e) {
  const c = e?.code || '';
  if (c === 'auth/popup-closed-by-user' || c === 'auth/cancelled-popup-request') return '';
  if (c === 'auth/popup-blocked') return 'Das Anmeldefenster wurde blockiert. Bitte Pop-ups für diese Seite erlauben.';
  if (c === 'auth/unauthorized-domain') return 'Diese Adresse ist in Firebase noch nicht als autorisierte Domain eingetragen.';
  if (c === 'auth/operation-not-allowed') return 'Die Google-Anmeldung ist in Firebase noch nicht eingeschaltet.';
  if (c === 'auth/network-request-failed') return 'Keine Internetverbindung.';
  return 'Anmeldung fehlgeschlagen' + (c ? ` (${c})` : '') + '.';
}
