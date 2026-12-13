// Menüs mit Steuerkreuz bedienen (Handy als Fernbedienung oder Pfeiltasten).
// Wählt das nächste sichtbare Bedienelement in der gedrückten Richtung und markiert es mit .nav-focus.

const SELECTOR = 'button:not([disabled]), input:not([disabled]), [data-nav]';

export class MenuNav {
  /** root(): Element, in dem gerade navigiert wird (offener Dialog oder aktive Seite). back(): Zurück-Aktion */
  constructor({ root, back }) {
    this.root = root;
    this.onBack = back;
    this.cur = null;
    // Maus oder Finger am Bildschirm: Markierung ausblenden
    window.addEventListener('pointerdown', () => this.clear(), { capture: true });
  }

  items() {
    const r = this.root();
    if (!r) return [];
    return [...r.querySelectorAll(SELECTOR)].filter((el) => {
      if (el.closest('.hidden') || el.closest('.seg.readonly')) return false;
      const b = el.getBoundingClientRect();
      return b.width > 0 && b.height > 0;
    });
  }

  clear() {
    this.cur?.classList.remove('nav-focus');
    this.cur = null;
  }

  set(el) {
    if (this.cur === el) return;
    this.clear();
    if (!el) return;
    this.cur = el;
    if (!el.closest('dialog')) this.lastOutside = el;
    el.classList.add('nav-focus');
    el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  }

  /** Erstes sinnvolles Element: markierter Standard, aktiver Segment-Knopf oder das erste */
  first(list) {
    return list.find((el) => el.classList.contains('nav-default')) || list.find((el) => el.matches('.btn-primary')) || list[0];
  }

  move(dir) {
    const list = this.items();
    if (!list.length) return;
    if (!this.cur || !list.includes(this.cur)) { this.set(this.first(list)); return; }
    const a = this.cur.getBoundingClientRect();
    const ax = a.left + a.width / 2, ay = a.top + a.height / 2;
    let best = null, bestScore = Infinity;
    for (const el of list) {
      if (el === this.cur) continue;
      const b = el.getBoundingClientRect();
      const bx = b.left + b.width / 2, by = b.top + b.height / 2;
      const dx = bx - ax, dy = by - ay;
      let main, side;
      if (dir === 'up') { main = -dy; side = Math.abs(dx); if (b.bottom > a.top + 4) continue; }
      else if (dir === 'down') { main = dy; side = Math.abs(dx); if (b.top < a.bottom - 4) continue; }
      else if (dir === 'left') { main = -dx; side = Math.abs(dy); if (b.right > a.left + 4) continue; }
      else { main = dx; side = Math.abs(dy); if (b.left < a.right - 4) continue; }
      if (main <= 0) continue;
      const score = main + side * 2.2;
      if (score < bestScore) { bestScore = score; best = el; }
    }
    if (best) this.set(best);
  }

  ok() {
    const list = this.items();
    if (!this.cur || !list.includes(this.cur)) { this.set(this.first(list)); return; }
    const el = this.cur;
    if (el.matches('input[type="checkbox"]')) el.click();
    else if (el.matches('input')) el.focus();
    else el.click();
    // Nach dem Klick hat sich die Seite eventuell geändert: Markierung neu setzen
    setTimeout(() => { if (this.cur && !this.items().includes(this.cur)) { this.clear(); this.set(this.first(this.items())); } }, 60);
  }

  back() {
    const wasDialog = !!this.cur?.closest('dialog') || !!document.querySelector('dialog[open]');
    this.clear();
    this.onBack?.();
    setTimeout(() => {
      const list = this.items();
      this.set(wasDialog && list.includes(this.lastOutside) ? this.lastOutside : this.first(list));
    }, 60);
  }

  handle(k) {
    if (k === 'ok') this.ok();
    else if (k === 'back') this.back();
    else this.move(k);
  }
}
