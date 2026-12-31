// Behaviour for the M3 Expressive components in css/components.css.

import { Spring } from './spring.js';
import { isCompact } from './mobile.js';
import { morphPoints, toPath, shapeSvg, LOADING_SEQUENCE } from './shapes.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'html') e.innerHTML = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null) e.append(k.nodeType ? k : document.createTextNode(k));
  return e;
}

export const icon = (name) => el('span', { class: 'icon' }, name);

// ---------- Ripple ----------
export function installRipples(root = document) {
  root.addEventListener('pointerdown', (e) => {
    const rail = e.target.closest('.rail-item');
    const ind = rail?.querySelector('.rail-indicator');
    const host = rail ? (rail.closest('[data-rail=expanded]') ? ind : ind?.querySelector('.icon'))
      : e.target.closest('.btn, .icon-btn, .fab, .chip, .list-item, .select, button.card, .menu-item, .biome-row, .swatch, .result');
    if (!host || host.disabled) return;
    const r = host.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    // Just big enough to reach the farthest corner from the press point.
    const size = 2 * Math.hypot(Math.max(x, r.width - x), Math.max(y, r.height - y));
    const dot = el('span', { class: 'ripple' });
    dot.style.width = dot.style.height = size + 'px';
    dot.style.left = x - size / 2 + 'px';
    dot.style.top = y - size / 2 + 'px';
    // The clip layer follows the host's (possibly morphing) corner radius and contains the ripple.
    const clip = el('span', { class: 'ripple-clip' }, dot);
    host.append(clip);
    dot.addEventListener('animationend', () => clip.remove());
  });
}

// ---------- Tooltips ----------
export function installTooltips() {
  const tip = $('#tooltip');
  let timer = 0, current = null;
  const show = (t) => {
    current = t;
    tip.textContent = t.dataset.tip;
    tip.hidden = false;
    const r = t.getBoundingClientRect();
    const tr = tip.getBoundingClientRect();
    let top = r.top - tr.height - 8;
    if (top < 4) top = r.bottom + 8;
    tip.style.left = Math.max(4, Math.min(innerWidth - tr.width - 4, r.left + r.width / 2 - tr.width / 2)) + 'px';
    tip.style.top = top + 'px';
  };
  const hide = () => { clearTimeout(timer); tip.hidden = true; current = null; };
  document.addEventListener('pointerover', (e) => {
    const t = e.target.closest('[data-tip]');
    if (!t || t === current) return;
    clearTimeout(timer);
    if (e.pointerType === 'touch') return;
    timer = setTimeout(() => show(t), current ? 0 : 500);
  });
  document.addEventListener('pointerout', (e) => {
    const t = e.target.closest('[data-tip]');
    if (t && !t.contains(e.relatedTarget)) hide();
  });
  document.addEventListener('pointerdown', hide);
  document.addEventListener('focusin', (e) => { const t = e.target.closest?.('[data-tip]'); if (t && t.matches(':focus-visible')) show(t); });
  document.addEventListener('focusout', hide);
}

// ---------- Menu ----------
let menuClose = null;
/**
 * Opens a menu anchored to `anchor`. `items`: [{ group } | { label, sub, icon, value, checked }].
 * Resolves with the chosen value (or undefined).
 */
export function openMenu(anchor, items, { width } = {}) {
  menuClose?.();
  const menu = $('#menu');
  menu.innerHTML = '';
  menu.hidden = false;
  return new Promise((resolve) => {
    let focusIdx = 0;
    const buttons = [];
    for (const it of items) {
      if (it.group) { menu.append(el('div', { class: 'menu-group' }, it.group)); continue; }
      if (it.gap) { menu.append(el('div', { class: 'menu-gap' })); continue; }
      const b = el('button', { class: 'menu-item', role: 'menuitemradio', 'aria-checked': it.checked ? 'true' : 'false' },
        it.icon ? icon(it.icon) : null, el('span', {}, it.label), it.sub ? el('span', { class: 'menu-sub' }, it.sub) : null);
      b.addEventListener('click', () => { close(); resolve(it.value); });
      if (it.checked) focusIdx = buttons.length;
      buttons.push(b);
      menu.append(b);
    }
    // Phones: a modal bottom sheet (scrim, drag handle, swipe down to dismiss) instead of a dropdown.
    const asSheet = isCompact();
    menu.classList.toggle('menu--sheet', asSheet);
    let scrim = null, undrag = null;
    if (asSheet) {
      menu.prepend(el('div', { class: 'menu-handle', 'aria-hidden': 'true' }));
      menu.style.top = menu.style.left = menu.style.minWidth = menu.style.transform = '';
      scrim = el('div', { class: 'menu-scrim' });
      menu.before(scrim);
      undrag = sheetDismissGesture(menu, () => { close(); resolve(undefined); });
    } else {
      const r = anchor.getBoundingClientRect();
      menu.style.minWidth = (width ?? r.width) + 'px';
      const mh = menu.getBoundingClientRect().height;
      const below = innerHeight - r.bottom - 8;
      const top = below >= Math.min(mh, 280) ? r.bottom + 4 : Math.max(8, r.top - mh - 4);
      menu.style.top = top + 'px';
      menu.style.left = Math.max(8, Math.min(innerWidth - menu.offsetWidth - 8, r.left)) + 'px';
    }
    menu.dataset.open = '';
    anchor.setAttribute('aria-expanded', 'true');
    buttons[focusIdx]?.focus({ preventScroll: true });
    buttons[focusIdx]?.scrollIntoView({ block: 'center' });
    const onKey = (e) => {
      const i = buttons.indexOf(document.activeElement);
      if (e.key === 'Escape') { close(); resolve(undefined); anchor.focus(); }
      else if (e.key === 'ArrowDown') { buttons[(i + 1) % buttons.length].focus(); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { buttons[(i - 1 + buttons.length) % buttons.length].focus(); e.preventDefault(); }
    };
    const onDown = (e) => { if (!menu.contains(e.target) && !anchor.contains(e.target)) { close(); resolve(undefined); } };
    function close() {
      scrim?.remove();
      undrag?.();
      menu.style.transform = '';
      menu.hidden = true;
      delete menu.dataset.open;
      anchor.setAttribute('aria-expanded', 'false');
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onDown, true);
      menuClose = null;
    }
    menuClose = () => { close(); resolve(undefined); };
    document.addEventListener('keydown', onKey, true);
    setTimeout(() => document.addEventListener('pointerdown', onDown, true));
  });
}

// Swipe-down-to-dismiss for a modal bottom sheet: only from the top of its scroll range.
function sheetDismissGesture(sheet, dismiss) {
  let y0 = null, dy = 0, t0 = 0;
  const start = (e) => { if (e.touches.length === 1 && sheet.scrollTop <= 0) { y0 = e.touches[0].clientY; dy = 0; t0 = performance.now(); } else y0 = null; };
  const move = (e) => {
    if (y0 == null) return;
    dy = e.touches[0].clientY - y0;
    if (dy <= 0) { sheet.style.transform = ''; return; }
    if (e.cancelable) e.preventDefault();
    sheet.style.transition = 'none';
    sheet.style.transform = `translateY(${dy}px)`;
  };
  const end = () => {
    if (y0 == null) return;
    y0 = null;
    sheet.style.transition = '';
    const fast = dy / Math.max(1, performance.now() - t0) > 0.5;
    if (dy > 96 || (fast && dy > 24)) dismiss();
    else sheet.style.transform = '';
  };
  sheet.addEventListener('touchstart', start, { passive: true });
  sheet.addEventListener('touchmove', move, { passive: false });
  sheet.addEventListener('touchend', end);
  sheet.addEventListener('touchcancel', end);
  return () => {
    sheet.removeEventListener('touchstart', start);
    sheet.removeEventListener('touchmove', move);
    sheet.removeEventListener('touchend', end);
    sheet.removeEventListener('touchcancel', end);
  };
}

// ---------- Slider ----------
export class Slider extends EventTarget {
  constructor(host, { min, max, step = 1, value, format = (v) => String(v) } = {}) {
    super();
    this.host = host;
    this.min = min ?? +host.dataset.min;
    this.max = max ?? +host.dataset.max;
    this.step = step ?? +host.dataset.step;
    this.format = format;
    this._value = value ?? +host.dataset.value;
    host.tabIndex = 0;
    host.setAttribute('role', 'slider');
    host.setAttribute('aria-valuemin', this.min);
    host.setAttribute('aria-valuemax', this.max);
    host.innerHTML = '<div class="slider-track"><div class="slider-active"></div><div class="slider-inactive"></div><div class="slider-stop"></div></div><div class="slider-handle"></div><div class="slider-label"></div>';
    this.label = host.querySelector('.slider-label');
    // The handle glides to clicks on a spring; drags follow the pointer directly.
    this.spring = Spring.token('fast-spatial', this._pct(this._value), { onUpdate: (p) => host.style.setProperty('--pct', p * 100 + '%') });
    this._render(true);
    const fromEvent = (e) => {
      const r = host.getBoundingClientRect();
      const t = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
      return this.min + t * (this.max - this.min);
    };
    host.addEventListener('pointerdown', (e) => {
      host.setPointerCapture(e.pointerId);
      host.classList.add('dragging');
      this.set(fromEvent(e), { animate: true });
      const move = (ev) => this.set(fromEvent(ev), { animate: false });
      const up = () => {
        host.classList.remove('dragging');
        host.removeEventListener('pointermove', move);
        host.removeEventListener('pointerup', up);
        host.removeEventListener('pointercancel', up);
        this.dispatchEvent(new CustomEvent('change', { detail: this._value }));
      };
      host.addEventListener('pointermove', move);
      host.addEventListener('pointerup', up);
      host.addEventListener('pointercancel', up);
    });
    host.addEventListener('keydown', (e) => {
      const big = (this.max - this.min) / 10;
      const d = { ArrowRight: this.step, ArrowUp: this.step, ArrowLeft: -this.step, ArrowDown: -this.step, PageUp: big, PageDown: -big }[e.key];
      if (e.key === 'Home') this.set(this.min);
      else if (e.key === 'End') this.set(this.max);
      else if (d) this.set(this._value + d);
      else return;
      e.preventDefault();
      this.dispatchEvent(new CustomEvent('change', { detail: this._value }));
    });
  }

  _pct(v) { return (v - this.min) / (this.max - this.min); }

  get value() { return this._value; }

  set(v, { animate = true, silent = false } = {}) {
    v = Math.round((v - this.min) / this.step) * this.step + this.min;
    v = Math.max(this.min, Math.min(this.max, v));
    if (v === this._value && !animate) return;
    const changed = v !== this._value;
    this._value = v;
    this._render(!animate);
    if (changed && !silent) this.dispatchEvent(new CustomEvent('input', { detail: v }));
  }

  _render(instant) {
    const p = this._pct(this._value);
    if (instant) this.spring.set(p); else this.spring.to(p);
    this.label.textContent = this.format(this._value);
    this.host.setAttribute('aria-valuenow', this._value);
    this.host.setAttribute('aria-valuetext', this.format(this._value));
  }
}

// ---------- Snackbar ----------
export function snackbar(text, { action, onAction, timeout = 4000 } = {}) {
  const host = $('#snackbars');
  const bar = el('div', { class: 'snackbar', role: 'status' }, el('span', {}, text));
  if (action) bar.append(el('button', { class: 'btn btn--text', onclick: () => { onAction?.(); dismiss(); } }, action));
  host.append(bar);
  while (host.children.length > 2) host.firstChild.remove();
  let gone = false;
  function dismiss() {
    if (gone) return;
    gone = true;
    bar.classList.add('leaving');
    bar.addEventListener('animationend', () => bar.remove(), { once: true });
  }
  setTimeout(dismiss, timeout);
  return dismiss;
}

// ---------- Loading indicator: morphing through the M3 shape sequence ----------
export class LoadingIndicator {
  constructor(pathEl, { size = 38, offset = 0 } = {}) {
    this.path = pathEl;
    this.size = size;
    this.offset = offset;
    this.i = 0;
    this.t = 0;
    this.rot = 0;
    this.active = false;
    this.spring = Spring.token('fast-spatial', 0, { onUpdate: (t) => this._draw(t) });
    this._draw(0);
  }

  _draw(t) {
    const a = LOADING_SEQUENCE[this.i % LOADING_SEQUENCE.length];
    const b = LOADING_SEQUENCE[(this.i + 1) % LOADING_SEQUENCE.length];
    const pts = morphPoints(a, b, t);
    const s = this.size * (1 + 0.06 * Math.sin(Math.PI * Math.min(1, Math.max(0, t))));
    const o = this.offset + (this.size - s) / 2;
    this.path.setAttribute('d', toPath(pts, s, this.rot + t * 90, o, o));
  }

  start() {
    if (this.active) return;
    this.active = true;
    const step = () => {
      if (!this.active) return;
      this.spring.set(0);
      this.spring.to(1);
      this.timer = setTimeout(() => {
        this.i++;
        this.rot = (this.rot + 90 + 50) % 360;
        step();
      }, 650);
    };
    step();
  }

  stop() {
    this.active = false;
    clearTimeout(this.timer);
  }
}

// ---------- Wavy linear progress (indeterminate) ----------
export class WavyProgress {
  constructor(host) {
    this.host = host;
    host.innerHTML = '<svg preserveAspectRatio="none"><path class="track"/><path class="wave"/></svg>';
    this.svg = host.querySelector('svg');
    this.wave = host.querySelector('.wave');
    this.track = host.querySelector('.track');
    this.phase = 0;
    this.raf = 0;
  }

  start() {
    if (this.raf) return;
    this.host.hidden = false;
    const tick = () => {
      const w = this.host.clientWidth || 300;
      this.svg.setAttribute('viewBox', `0 0 ${w} 14`);
      this.phase += 0.12;
      const len = 40, amp = 3;
      // A travelling wave segment that sweeps across, as the M3 wavy indeterminate indicator does.
      const t = (performance.now() / 1600) % 1;
      const a = Math.max(0, (t * 1.6 - 0.35) * w), b = Math.min(w, t * 1.6 * w);
      let d = '';
      for (let x = a; x <= b; x += 2) {
        const y = 7 + amp * Math.sin((x / len) * Math.PI * 2 - this.phase * 2);
        d += (d ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(2);
      }
      this.wave.setAttribute('d', d || 'M0 7');
      this.track.setAttribute('d', `M${Math.min(w, b + 8)} 7 L${w} 7 M0 7 L${Math.max(0, a - 8)} 7`);
      this.raf = requestAnimationFrame(tick);
    };
    tick();
  }

  stop() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.host.hidden = true;
  }
}

/** Fills every [data-shape] placeholder with its MaterialShapes SVG. */
export function paintShapes(root = document, { color = 'var(--md-sys-color-primary)' } = {}) {
  for (const n of root.querySelectorAll('[data-shape]')) {
    const size = n.clientWidth || 40;
    n.innerHTML = shapeSvg(n.dataset.shape, { size, fill: n.dataset.color || color });
  }
}
