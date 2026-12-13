// Firebase-Projekt von SportsBay. Diese Werte sind öffentlich und dürfen im Code stehen:
// Geschützt wird über die Sicherheitsregeln (database.rules.json) und die autorisierten Domains.
export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyCygYpwwJXzSM-MlIAq7v-bxubbmapM2zk',
  authDomain: 'sportsbay-aaeab.firebaseapp.com',
  databaseURL: 'https://sportsbay-aaeab-default-rtdb.europe-west1.firebasedatabase.app',
  projectId: 'sportsbay-aaeab',
  storageBucket: 'sportsbay-aaeab.firebasestorage.app',
  messagingSenderId: '905988247371',
  appId: '1:905988247371:web:bd951f9169fe61f2f962ce',
};

// Für lokale Tests: ?emu=1 verbindet mit dem Firebase-Emulator statt mit dem echten Projekt.
export const EMULATOR = new URLSearchParams(location.search).has('emu')
  ? { auth: 'http://127.0.0.1:9099', dbHost: '127.0.0.1', dbPort: 9010, projectId: 'demo-sportsbay' }
  : null;
