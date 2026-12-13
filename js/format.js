// Texte für Wurf-Rückmeldungen (Bildschirm und Handy)

export function dirText(d) {
  const a = Math.abs(d);
  if (a < 1) return 'kerzengerade';
  return `${a.toFixed(a < 10 ? 1 : 0).replace('.', ',')}° ${d < 0 ? 'nach links' : 'nach rechts'}`;
}

export function spinText(s) {
  return Math.abs(s) < 0.1 ? 'ohne Drall' : `Drall ${s < 0 ? '↶ links' : 'rechts ↷'} ${Math.round(Math.abs(s) * 100)} %`;
}

// Empfindlichkeit der Schwungrichtung.
// dead: Abweichung in Grad, die ignoriert wird. gain: wie stark der Rest die Kugel ablenkt.
// Bei etwa 3° Kugelrichtung landet ein Wurf aus der Mitte in der Rinne.
export const SENS = {
  low: { label: 'Unempfindlich', short: 'leicht', dead: 2, gain: 0.15 },
  mid: { label: 'Empfindlich', short: 'mittel', dead: 0.5, gain: 0.35 },
  high: { label: 'Sehr empfindlich', short: 'profi', dead: 0, gain: 0.6 },
};

/** Gemessene Schwungabweichung (Grad) -> Ablenkung der Kugel (Grad) */
export function ballDeflection(dir, sens) {
  const s = SENS[sens] || SENS.mid;
  const a = Math.max(0, Math.abs(dir) - s.dead) * s.gain;
  return Math.sign(dir) * a;
}
