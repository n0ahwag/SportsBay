// Kleine Symbol-Sammlung (SVG, Linienstil)

const paths = {
  phone: '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
  mouse: '<rect x="6" y="3" width="12" height="18" rx="6"/><path d="M12 7v3"/>',
  volume: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  mute: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>',
  expand: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  qr: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><path d="M14 14h2.5v2.5H14zM18 18h2.5v2.5H18zM14 19.5h1.5M19.5 14H21"/>',
  sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  up: '<path d="M5.5 14.5L12 8l6.5 6.5"/>',
  down: '<path d="M5.5 9.5L12 16l6.5-6.5"/>',
  left: '<path d="M14.5 5.5L8 12l6.5 6.5"/>',
  right: '<path d="M9.5 5.5L16 12l-6.5 6.5"/>',
  ccw: '<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4.5 4.5v4h4"/>',
  cw: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4.5v4h-4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  play: '<path d="M8 5.5v13l10.5-6.5z"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.6-4.5M4 13a8 8 0 0 0 14.6 4.5"/><path d="M5 3v4h4M19 21v-4h-4"/>',
  monitor: '<rect x="2.5" y="4" width="19" height="13" rx="2"/><path d="M8.5 20.5h7M12 17v3.5"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z"/>',
  trophy: '<path d="M8 4.5h8v5a4 4 0 0 1-8 0z"/><path d="M8 6.5H5a2.5 2.5 0 0 0 3 3.4M16 6.5h3a2.5 2.5 0 0 1-3 3.4M12 13.5v3.5M8.5 20h7M10 17h4"/>',
  star: '<path d="M12 3.8l2.5 5.2 5.6.7-4.1 3.9 1 5.6-5-2.7-5 2.7 1-5.6-4.1-3.9 5.6-.7z"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  crown: '<path d="M3.5 8l4.2 3.6L12 5l4.3 6.6L20.5 8l-1.8 10H5.3z"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  logout: '<path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4"/><path d="M10 16l-4-4 4-4M6 12h10"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0"/>',
  bolt: '<path d="M13 2.5L5 13.5h6l-1 8 8-11h-6z"/>',
  cloud: '<path d="M7 18.5a4.5 4.5 0 0 1-.6-9 6 6 0 0 1 11.4 1.6A4 4 0 0 1 17.5 18.5z"/>',
  exit: '<path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4"/><path d="M14 16l4-4-4-4M18 12H8"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14a6.5 6.5 0 0 1 3.5 6"/>',
};

export function icon(name, cls = '') {
  return `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${paths[name] || ''}</svg>`;
}

/** Füllt alle <i data-icon="name"></i> im Dokument mit dem passenden SVG. */
export function hydrateIcons(root = document) {
  for (const el of root.querySelectorAll('i[data-icon]')) {
    el.outerHTML = icon(el.dataset.icon, el.className);
  }
}

// Bowling-Pin als Logo-Zeichen (gefüllt)
export const PIN_MARK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1.8c1.6 0 2.5 1.3 2.5 3 0 1.3-.6 2.2-.9 3.1-.2.6.2 1.2.7 2 .9 1.4 2 3.2 2 5.8 0 3.3-1.6 5.8-2.3 6.6-.3.3-.6.5-1 .5H11c-.4 0-.7-.2-1-.5-.7-.8-2.3-3.3-2.3-6.6 0-2.6 1.1-4.4 2-5.8.5-.8.9-1.4.7-2-.3-.9-.9-1.8-.9-3.1 0-1.7.9-3 2.5-3z"/></svg>';

// Google-Logo (farbig, für den Anmeldeknopf)
export const GOOGLE_MARK = '<svg class="g" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>';

// Bunte Illustrationen für Startmenü und Spielkacheln
const art = {
  local: `<rect x="6" y="10" width="52" height="34" rx="6" fill="#2d6fb8"/><rect x="10" y="14" width="44" height="26" rx="3" fill="#7fd3ff"/>
    <path d="M10 34 l14-10 10 7 8-5 12 8 v6 H10z" fill="#3fb562"/><circle cx="44" cy="21" r="4" fill="#ffd34d"/>
    <rect x="26" y="44" width="12" height="6" fill="#2d6fb8"/><rect x="18" y="49" width="28" height="5" rx="2.5" fill="#1d4f8a"/>
    <rect x="46" y="30" width="14" height="24" rx="3.5" fill="#ff7a45" stroke="#fff" stroke-width="2"/><rect x="49" y="34" width="8" height="13" rx="1.5" fill="#ffe1d3"/>`,
  online: `<circle cx="32" cy="32" r="24" fill="#2fb4f0"/><path d="M18 20c6 2 8 8 4 12s2 8 6 12c-6 2-14-6-14-14 0-4 2-8 4-10z M38 12c4 6 12 6 14 14-4-2-8 0-10 4s-6 2-6-4 0-10 2-14z M40 40c4-2 10 0 10 4-2 6-8 10-12 10 0-6-2-10 2-14z" fill="#3fb562"/>
    <circle cx="32" cy="32" r="24" fill="none" stroke="#1683c9" stroke-width="3"/><path d="M8 32h48M32 8c-8 8-8 40 0 48M32 8c8 8 8 40 0 48" fill="none" stroke="#fff" stroke-width="1.6" opacity="0.5"/>`,
  trophy: `<path d="M20 10h24v14c0 9-5 16-12 16s-12-7-12-16z" fill="#ffc21a"/><path d="M20 10h24v6H20z" fill="#ffd95e"/>
    <path d="M20 14h-8c0 9 4 14 10 14M44 14h8c0 9-4 14-10 14" fill="none" stroke="#f0a500" stroke-width="4" stroke-linecap="round"/>
    <path d="M28 40h8v7h-8z" fill="#f0a500"/><rect x="20" y="46" width="24" height="8" rx="2" fill="#8a5a2a"/><rect x="18" y="52" width="28" height="5" rx="2" fill="#6b4320"/>
    <path d="M32 15l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z" fill="#ff7a1a"/>`,
  profile: `<circle cx="32" cy="32" r="26" fill="#ffd34d"/><circle cx="32" cy="26" r="10" fill="#fff"/><path d="M14 50c3-10 10-14 18-14s15 4 18 14c-5 5-11 8-18 8s-13-3-18-8z" fill="#fff"/>
    <circle cx="32" cy="32" r="26" fill="none" stroke="#f0a500" stroke-width="3"/>`,
  options: `<path d="M32 6l5 6 8-2 1 8 7 4-4 7 4 7-7 4-1 8-8-2-5 6-5-6-8 2-1-8-7-4 4-7-4-7 7-4 1-8 8 2z" fill="#8aa0b8"/>
    <circle cx="32" cy="32" r="11" fill="#eef3f8"/><circle cx="32" cy="32" r="11" fill="none" stroke="#5f7894" stroke-width="3"/>`,
  bowling: `<g transform="translate(14 6)"><path d="M8 0c3 0 4 3 4 6 0 2-1 3-1 5 1 3 4 6 4 12 0 8-3 13-4 15H5c-1-2-4-7-4-15 0-6 3-9 4-12 0-2-1-3-1-5 0-3 1-6 4-6z" fill="#fff" stroke="#cfd8e3" stroke-width="1.5"/><path d="M4 9h8M3.6 12h8.8" stroke="#ef4b5f" stroke-width="2"/></g>
    <g transform="translate(34 4)"><path d="M8 0c3 0 4 3 4 6 0 2-1 3-1 5 1 3 4 6 4 12 0 8-3 13-4 15H5c-1-2-4-7-4-15 0-6 3-9 4-12 0-2-1-3-1-5 0-3 1-6 4-6z" fill="#fff" stroke="#cfd8e3" stroke-width="1.5"/><path d="M4 9h8M3.6 12h8.8" stroke="#ef4b5f" stroke-width="2"/></g>
    <g transform="translate(4 14) rotate(-12)"><path d="M8 0c3 0 4 3 4 6 0 2-1 3-1 5 1 3 4 6 4 12 0 8-3 13-4 15H5c-1-2-4-7-4-15 0-6 3-9 4-12 0-2-1-3-1-5 0-3 1-6 4-6z" fill="#fff" stroke="#cfd8e3" stroke-width="1.5"/><path d="M4 9h8M3.6 12h8.8" stroke="#ef4b5f" stroke-width="2"/></g>
    <g transform="translate(46 12) rotate(14)"><path d="M8 0c3 0 4 3 4 6 0 2-1 3-1 5 1 3 4 6 4 12 0 8-3 13-4 15H5c-1-2-4-7-4-15 0-6 3-9 4-12 0-2-1-3-1-5 0-3 1-6 4-6z" fill="#fff" stroke="#cfd8e3" stroke-width="1.5"/><path d="M4 9h8M3.6 12h8.8" stroke="#ef4b5f" stroke-width="2"/></g>
    <circle cx="32" cy="46" r="14" fill="#7b4fe0"/><circle cx="27" cy="41" r="5" fill="#fff" opacity="0.35"/><circle cx="30" cy="40" r="1.8" fill="#2a1460"/><circle cx="35" cy="40" r="1.8" fill="#2a1460"/><circle cx="32.5" cy="44" r="1.8" fill="#2a1460"/>`,
  pingpong: `<g transform="rotate(-25 24 26)"><circle cx="24" cy="22" r="14" fill="#ef4b5f"/><rect x="21" y="34" width="6" height="18" rx="3" fill="#c98a4b"/></g>
    <g transform="rotate(25 40 30)"><circle cx="40" cy="26" r="14" fill="#2f86e0"/><rect x="37" y="38" width="6" height="18" rx="3" fill="#c98a4b"/></g>
    <circle cx="32" cy="12" r="5" fill="#fff" stroke="#e8e0d0" stroke-width="1"/>`,
  basketball: `<circle cx="31" cy="34" r="23" fill="#f07a2e"/><circle cx="31" cy="34" r="23" fill="none" stroke="#c4561a" stroke-width="1.5"/>
    <path d="M31 11v46M8 34h46M15.5 17.5c7.5 7 9 25 1 33.5M46.5 17.5c-7.5 7-9 25-1 33.5" stroke="#3a1d0c" stroke-width="2.4" fill="none" stroke-linecap="round"/>
    <ellipse cx="23" cy="24" rx="7" ry="5" fill="#fff" opacity="0.28"/>`,
  tennis: `<g transform="rotate(-32 28 30)"><ellipse cx="28" cy="22" rx="13" ry="16" fill="#f6fbff"/>
    <path d="M20 10.8V33.2M24 7.9V36.1M28 7V37M32 7.9V36.1M36 10.8V33.2M19.1 12H36.9M16.7 17H39.3M16 22H40M16.7 27H39.3M19.1 32H36.9" stroke="#9fb4cf" stroke-width="1.1"/>
    <ellipse cx="28" cy="22" rx="13" ry="16" fill="none" stroke="#ef4b5f" stroke-width="3.6"/>
    <path d="M23 37.2L28 44l5-6.8" fill="none" stroke="#ef4b5f" stroke-width="3.2" stroke-linejoin="round"/>
    <rect x="25.3" y="43" width="5.4" height="17" rx="2.6" fill="#2a3f63"/><path d="M25.6 47.5l5-2M25.6 52l5-2M25.6 56.5l5-2" stroke="#4c6690" stroke-width="1.4"/></g>
    <circle cx="47.5" cy="44.5" r="10.5" fill="#d9f03a" stroke="#a7bf1c" stroke-width="1.4"/>
    <path d="M38.6 39.6c4.2 1.2 6.3 4.8 5.6 9.4M56.4 49.4c-4.2-1.2-6.3-4.8-5.6-9.4" fill="none" stroke="#fff" stroke-width="2.1" stroke-linecap="round"/>
    <ellipse cx="44" cy="40.5" rx="3.2" ry="2.1" fill="#fff" opacity="0.45"/>`,
  volleyball: `<path d="M32.0 32.0Q20.8 24.2 32.0 10.0A22 22 0 0 1 51.1 43.0Q44.4 26.2 32.0 32.0z" fill="#ffc61a"/><path d="M32.0 32.0Q44.4 26.2 51.1 43.0A22 22 0 0 1 12.9 43.0Q30.8 45.6 32.0 32.0z" fill="#ffffff"/><path d="M32.0 32.0Q30.8 45.6 12.9 43.0A22 22 0 0 1 32.0 10.0Q20.8 24.2 32.0 32.0z" fill="#1d5fd6"/><path d="M32.8 22.6Q35.9 17.3 46.1 15.1" fill="none" stroke="#e8ad00" stroke-width="1.8" stroke-linecap="round"/><path d="M43.0 24.7Q47.6 24.9 53.7 28.2" fill="none" stroke="#e8ad00" stroke-width="1.8" stroke-linecap="round"/><path d="M39.7 37.4Q42.8 42.7 39.5 52.7" fill="none" stroke="#d3dbe6" stroke-width="1.8" stroke-linecap="round"/><path d="M32.8 45.2Q30.3 49.1 24.5 52.7" fill="none" stroke="#d3dbe6" stroke-width="1.8" stroke-linecap="round"/><path d="M23.5 36.0Q17.3 36.0 10.3 28.2" fill="none" stroke="#174cb0" stroke-width="1.8" stroke-linecap="round"/><path d="M20.2 26.1Q18.1 22.0 17.9 15.1" fill="none" stroke="#174cb0" stroke-width="1.8" stroke-linecap="round"/><path d="M32.0 32.0Q20.8 24.2 32.0 10.0" fill="none" stroke="#24364f" stroke-width="2" stroke-linecap="round"/><path d="M32.0 32.0Q44.4 26.2 51.1 43.0" fill="none" stroke="#24364f" stroke-width="2" stroke-linecap="round"/><path d="M32.0 32.0Q30.8 45.6 12.9 43.0" fill="none" stroke="#24364f" stroke-width="2" stroke-linecap="round"/><circle cx="32" cy="32" r="22" fill="none" stroke="#24364f" stroke-width="2"/><ellipse cx="23" cy="21" rx="6" ry="3.6" transform="rotate(-32 23 21)" fill="#fff" opacity="0.42"/>`,
  frisbee: `<ellipse cx="34" cy="34" rx="22" ry="12" transform="rotate(-18 34 34)" fill="#ff8a1f"/><ellipse cx="34" cy="31" rx="15" ry="7" transform="rotate(-18 34 31)" fill="#ffb45e"/>
    <path d="M6 44c4-2 8-2 12 0M4 38c4-2 8-2 12 0" stroke="#fff" stroke-width="2.5" stroke-linecap="round" opacity="0.8"/>`,
  ball: `<circle cx="32" cy="32" r="26" fill="#fff"/><path d="M32 6a26 26 0 0 1 22 12L32 32z" fill="#ef4b5f"/><path d="M58 32a26 26 0 0 1-10 20L32 32z" fill="#2f86e0"/><path d="M28 58a26 26 0 0 1-20-14l24-12z" fill="#ffc21a"/><path d="M6 30A26 26 0 0 1 18 10l14 22z" fill="#3fb562"/><circle cx="32" cy="32" r="26" fill="none" stroke="#dfe6ee" stroke-width="2"/><circle cx="24" cy="20" r="6" fill="#fff" opacity="0.5"/>`,
};

export function artSvg(name, cls = '') {
  return `<svg class="art ${cls}" viewBox="0 0 64 64" aria-hidden="true">${art[name] || ''}</svg>`;
}

/** <i data-art="name"></i> durch die bunte Illustration ersetzen. */
export function hydrateArt(root = document) {
  for (const el of root.querySelectorAll('i[data-art]')) el.outerHTML = artSvg(el.dataset.art, el.className);
}
