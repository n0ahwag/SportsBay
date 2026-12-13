// Bowling-Zählung für einen Spieler.
// rolls: flache Liste der umgeworfenen Pins pro Wurf, z. B. [10, 7, 3, 9, 0, ...]
// n: Anzahl Frames (Standard 10, kurze Variante 5). Der letzte Frame zählt wie der 10. Frame.

function tenthDone(r) {
  return r.length === 3 || (r.length === 2 && r[0] + r[1] < 10);
}

function digit(n) {
  return n === 0 ? '-' : String(n);
}

/** Zerlegt die Würfe in n Frames mit Markierungen (X, /, -) und laufender Summe. */
export function buildFrames(rolls, n = 10) {
  const frames = [];
  let i = 0;
  for (let f = 0; f < n; f++) {
    if (i >= rolls.length) {
      frames.push({ rolls: [], start: i, kind: 'empty' });
      continue;
    }
    if (f < n - 1) {
      if (rolls[i] === 10) {
        frames.push({ rolls: [10], start: i, kind: 'strike' });
        i += 1;
      } else {
        const r = rolls.slice(i, i + 2);
        const kind = r.length === 2 && r[0] + r[1] === 10 ? 'spare' : 'open';
        frames.push({ rolls: r, start: i, kind });
        i += 2;
      }
    } else {
      frames.push({ rolls: rolls.slice(i, i + 3), start: i, kind: 'tenth' });
      i += 3;
    }
  }

  let total = 0;
  let scoring = true;
  for (const fr of frames) {
    fr.score = null;
    fr.marks = marksFor(fr);
    if (!scoring || fr.kind === 'empty') { scoring = false; continue; }
    const s = fr.start;
    const at = (k) => rolls[s + k];
    let val = null;
    if (fr.kind === 'strike') {
      if (at(1) !== undefined && at(2) !== undefined) val = 10 + at(1) + at(2);
    } else if (fr.kind === 'spare') {
      if (at(2) !== undefined) val = 10 + at(2);
    } else if (fr.kind === 'open') {
      if (fr.rolls.length === 2) val = fr.rolls[0] + fr.rolls[1];
    } else if (tenthDone(fr.rolls)) {
      val = fr.rolls.reduce((a, b) => a + b, 0);
    }
    if (val === null) { scoring = false; continue; }
    total += val;
    fr.score = total;
  }
  return frames;
}

function marksFor(fr) {
  const r = fr.rolls;
  if (fr.kind === 'empty') return [];
  if (fr.kind === 'strike') return ['X'];
  if (fr.kind === 'spare') return [digit(r[0]), '/'];
  if (fr.kind === 'open') return r.map(digit);
  // 10. Frame
  const m = [];
  if (r.length > 0) m.push(r[0] === 10 ? 'X' : digit(r[0]));
  if (r.length > 1) {
    if (r[0] === 10) m.push(r[1] === 10 ? 'X' : digit(r[1]));
    else m.push(r[0] + r[1] === 10 ? '/' : digit(r[1]));
  }
  if (r.length > 2) {
    const freshRack = r[0] === 10 ? r[1] === 10 : r[0] + r[1] === 10;
    if (freshRack) m.push(r[2] === 10 ? 'X' : digit(r[2]));
    else m.push(r[1] + r[2] === 10 ? '/' : digit(r[2]));
  }
  return m;
}

/** Wo steht der Spieler? frame (0–9), ball (0–2), standing = Pins vor dem nächsten Wurf. */
export function status(rolls, n = 10) {
  const frames = buildFrames(rolls, n);
  for (let f = 0; f < n; f++) {
    const r = frames[f].rolls;
    if (f < n - 1) {
      if (r.length === 0) return { frame: f, ball: 0, standing: 10, done: false };
      if (r.length === 1 && r[0] !== 10) return { frame: f, ball: 1, standing: 10 - r[0], done: false };
    } else {
      if (r.length === 0) return { frame: f, ball: 0, standing: 10, done: false };
      if (r.length === 1) return { frame: f, ball: 1, standing: r[0] === 10 ? 10 : 10 - r[0], done: false };
      if (r.length === 2 && r[0] + r[1] >= 10) {
        const standing = r[0] === 10 && r[1] !== 10 ? 10 - r[1] : 10;
        return { frame: f, ball: 2, standing, done: false };
      }
    }
  }
  return { frame: n - 1, ball: 0, standing: 0, done: true };
}

export function totalScore(rolls, n = 10) {
  const frames = buildFrames(rolls, n);
  let last = 0;
  for (const fr of frames) if (fr.score !== null) last = fr.score;
  return last;
}
