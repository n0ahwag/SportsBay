// Texte für Wurf-Rückmeldungen (Bildschirm und Handy)

export function dirText(d) {
  const a = Math.abs(d);
  if (a < 1) return 'kerzengerade';
  return `${a.toFixed(a < 10 ? 1 : 0).replace('.', ',')}° ${d < 0 ? 'nach links' : 'nach rechts'}`;
}

export function spinText(s) {
  return Math.abs(s) < 0.1 ? 'ohne Drall' : `Drall ${s < 0 ? '↶ links' : 'rechts ↷'} ${Math.round(Math.abs(s) * 100)} %`;
}
