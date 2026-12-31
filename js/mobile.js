// Compact (phone) layout: the side pane becomes an M3 standard bottom sheet that can be dragged
// between closed, half and full height, flung with velocity, and settles on the expressive
// default spatial spring. The rest of the app keeps talking to the pane through #app's
// data-panel attribute ('open' / 'closed'); this module turns that into sheet motion.

import { Spring } from './spring.js';

export const compactQuery = matchMedia('(max-width: 760px)');
export const isCompact = () => compactQuery.matches;

const root = document.documentElement;
const DRAG_SLOP = 8;        // px before a touch counts as a drag
const FLING_LOOKAHEAD = 180; // ms of velocity projected when choosing where to settle

export class BottomSheet {
  constructor({ app, panel, stage, onDismiss }) {
    this.app = app;
    this.panel = panel;
    this.stage = stage;
    this.onDismiss = onDismiss;
    this.visible = 0;
    this.spring = Spring.token('default-spatial', 0, {
      onUpdate: (v) => this._apply(v),
      onRest: (v) => { if (v <= 1 && this.app.dataset.panel !== 'closed') this.onDismiss?.(); },
    });
    this._measure();
    this._bindGestures();
    new ResizeObserver(() => { if (!isCompact()) return; const was = this._snapOf(this.visible); this._measure(); this.spring.set(this.heights[was] ?? 0); }).observe(stage);
    // Follow the app's open/closed state, whoever changes it.
    new MutationObserver(() => this._sync()).observe(app, { attributes: true, attributeFilter: ['data-panel', 'data-view'] });
    compactQuery.addEventListener('change', () => this._modeChanged());
    this._modeChanged();
  }

  // Snap heights in px of visible sheet: full stops just under the seed bar.
  _measure() {
    const h = this.stage.clientHeight;
    const topBar = this.stage.querySelector('.top-bar');
    const reserved = topBar ? topBar.offsetTop + topBar.offsetHeight + 8 : 80;
    const full = Math.max(200, h - reserved);
    this.heights = { closed: 0, half: Math.min(full, Math.round(h * 0.52)), full };
    this.panel.style.height = full + 'px';
    root.style.setProperty('--sheet-full', full + 'px');
  }

  _snapOf(v) {
    let best = 'closed', d = Infinity;
    for (const [k, hv] of Object.entries(this.heights)) if (Math.abs(hv - v) < d) { d = Math.abs(hv - v); best = k; }
    return best;
  }

  _apply(v) {
    this.visible = v;
    const { full, half } = this.heights;
    this.panel.style.transform = `translateY(${Math.max(0, full - v)}px)`;
    root.style.setProperty('--sheet-visible', Math.max(0, v) + 'px');
    // The floating toolbar rides on top of a half-open sheet and steps aside as it nears full.
    const fade = Math.min(1, Math.max(0, (v - half) / Math.max(1, full - half - 40)));
    root.style.setProperty('--sheet-cover', fade.toFixed(3));
    this.app.classList.toggle('sheet-covers-tools', fade > 0.5);
    this.panel.classList.toggle('sheet-full', v >= full - 2);
  }

  to(snap) {
    if (!isCompact()) return;
    this._measure();
    this.spring.to(this.heights[snap]);
  }

  _sync() {
    if (!isCompact()) return;
    const open = this.app.dataset.panel !== 'closed';
    if (!open && this.spring.target !== 0) this.to('closed');
    else if (open && this.spring.target === 0) this.to('half');
  }

  _modeChanged() {
    if (isCompact()) {
      this._measure();
      this.spring.set(this.app.dataset.panel === 'closed' ? 0 : this.heights.half);
    } else {
      this.spring.set(0);
      this.panel.style.transform = '';
      this.panel.style.height = '';
      for (const p of ['--sheet-visible', '--sheet-cover', '--sheet-full']) root.style.removeProperty(p);
      this.app.classList.remove('sheet-covers-tools');
      this.panel.classList.remove('sheet-full');
    }
  }

  // Touch: a vertical swipe moves the sheet unless the sheet is full and its content is
  // scrolling. Mouse and pen can drag the handle and header. Horizontal drags (sliders) pass.
  _bindGestures() {
    const panel = this.panel;
    let g = null;
    const begin = (x, y, target, kind) => {
      if (!isCompact() || target.closest('.slider, input, textarea, .menu')) return null;
      const grip = !!target.closest('.sheet-handle, .view-head');
      if (kind !== 'touch' && !grip) return null;
      return { x0: x, y0: y, start: this.visible, grip, active: false, samples: [{ t: performance.now(), y }] };
    };
    const move = (x, y) => {
      if (!g) return false;
      const dx = x - g.x0, dy = y - g.y0;
      if (!g.active) {
        if (Math.hypot(dx, dy) < DRAG_SLOP) return false;
        if (Math.abs(dx) > Math.abs(dy)) { g = null; return false; }
        const atFull = this.visible >= this.heights.full - 2;
        const scrolledTop = panel.scrollTop <= 0;
        // At full height the content scrolls; the sheet only follows a downward pull from the top.
        if (!g.grip && atFull && !(dy > 0 && scrolledTop)) { g = null; return false; }
        g.active = true;
        g.y0 = y; // start from here so the sheet doesn't jump by the slop
        this.spring.set(this.visible);
        panel.classList.add('sheet-dragging');
      }
      const { full } = this.heights;
      let v = g.start - (y - g.y0);
      if (v > full) v = full + (v - full) * 0.25; // rubber-band past full
      if (v < 0) v = 0;
      this.spring.set(v);
      g.samples.push({ t: performance.now(), y });
      if (g.samples.length > 6) g.samples.shift();
      return true;
    };
    const end = () => {
      if (!g) return;
      const was = g;
      g = null;
      panel.classList.remove('sheet-dragging');
      if (!was.active) return;
      this._dragEnded = performance.now();
      const a = was.samples[0], b = was.samples[was.samples.length - 1];
      const vel = b.t > a.t ? -(b.y - a.y) / (b.t - a.t) : 0; // px/ms, positive = upward
      const projected = this.visible + vel * FLING_LOOKAHEAD;
      const { half, full } = this.heights;
      let snap = this._snapOf(Math.min(full, Math.max(0, projected)));
      // A clear flick always moves at least one step in its direction.
      if (vel > 0.6 && snap === this._snapOf(was.start) && snap !== 'full') snap = was.start < half - 4 ? 'half' : 'full';
      if (vel < -0.6 && snap === this._snapOf(was.start) && snap !== 'closed') snap = was.start > half + 4 ? 'half' : 'closed';
      this.spring.velocity = vel * 1000;
      this.spring.to(this.heights[snap]);
      if (snap === 'closed') this.onDismiss?.();
    };

    panel.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 1) { g = null; return; }
      const t = e.touches[0];
      g = begin(t.clientX, t.clientY, e.target, 'touch');
    }, { passive: true });
    panel.addEventListener('touchmove', (e) => {
      const t = e.touches[0];
      if (t && move(t.clientX, t.clientY) && e.cancelable) e.preventDefault();
    }, { passive: false });
    panel.addEventListener('touchend', end);
    panel.addEventListener('touchcancel', end);

    panel.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch' || e.button !== 0) return;
      g = begin(e.clientX, e.clientY, e.target, e.pointerType);
      if (g) panel.setPointerCapture(e.pointerId);
    });
    panel.addEventListener('pointermove', (e) => { if (e.pointerType !== 'touch' && g) move(e.clientX, e.clientY); });
    panel.addEventListener('pointerup', (e) => { if (e.pointerType !== 'touch') end(); });
    panel.addEventListener('pointercancel', (e) => { if (e.pointerType !== 'touch') end(); });

    // Tapping the handle steps between half and full, like the M3 drag handle's click action.
    panel.querySelector('.sheet-handle')?.addEventListener('click', () => {
      if (performance.now() - (this._dragEnded ?? 0) < 350) return;
      this.to(this.visible >= this.heights.full - 2 ? 'half' : 'full');
    });
  }
}
