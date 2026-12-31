// The seed map: a pannable, zoomable canvas of biome tiles produced by the engine workers, with
// structure markers drawn as M3 Expressive shapes.

import { Spring } from './spring.js';
import { shapePoints } from './shapes.js';
import { STRUCTURE_TYPES, SPECIAL, byId } from './structures.js';

const TILE = 128;                 // cells per tile side
const SCALES = [1, 4, 16, 64, 256];
const MIN_Z = -8, MAX_Z = 4;      // log2(pixels per block)
const WORLD = 30_000_000;
const MAX_CACHE = 900;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function cssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/** Path2D for a MaterialShapes outline, centred on (0,0), cached by name and size. */
const pathCache = new Map();
function shapePath2D(name, size) {
  const key = name + '@' + size;
  let p = pathCache.get(key);
  if (!p) {
    const pts = shapePoints(name);
    p = new Path2D();
    pts.forEach(([x, y], i) => (i ? p.lineTo : p.moveTo).call(p, (x - 0.5) * size, (y - 0.5) * size));
    p.closePath();
    pathCache.set(key, p);
  }
  return p;
}

export class SeedMap extends EventTarget {
  constructor(canvas, pool) {
    super();
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.pool = pool;
    this.world = null;       // { mc, flags, seed, dim, y, opts, mask, key }
    this.cx = 0;
    this.cz = 0;
    this.z = -1;
    this.tiles = new Map();  // key -> { bitmap, ids, scale, used }
    this.inflight = new Set();
    this.structs = new Map(); // key -> Int32Array | 'pending'
    this.slime = new Map();
    this.layers = new Set(STRUCTURE_TYPES.filter((s) => s.on).map((s) => s.id));
    this.show = { grid: true, slime: false, spawn: true, strongholds: true, coords: true };
    this.spawn = null;
    this.strongholds = null;
    this.pins = [];          // [{x, z, label}] e.g. finder hits
    this.markers = [];       // drawn this frame, for hit testing
    this.hover = null;
    this.dirty = true;
    this.gen = 0;
    this.dpr = 1;
    this.zSpring = new Spring(this.z, { damping: 1, stiffness: 1600, precision: 0.0005, onUpdate: (v) => this._applyZoom(v) });
    this.anchor = null;
    this.pan = { vx: 0, vz: 0, raf: 0 };
    this.fly = null;
    this._bindInput();
    this._resize();
    new ResizeObserver(() => this._resize()).observe(canvas);
    this._loop = this._loop.bind(this);
    requestAnimationFrame(this._loop);
  }

  // ---------- public API ----------

  setWorld(w) {
    const key = [w.mc, w.flags, w.seed, w.dim, w.y, w.opts, w.maskKey ?? ''].join('|');
    if (this.world && key === this.world.key) return;
    const sameTerrain = this.world && [w.mc, w.flags, w.seed, w.dim].join('|') === [this.world.mc, this.world.flags, this.world.seed, this.world.dim].join('|');
    const oldGen = this.gen;
    this.gen++;
    this.pool.cancel((tag) => tag && tag.gen === oldGen);
    // Keep old bitmaps around as placeholders while the new world fills in (cross-fade effect).
    this.prevTiles = this.tiles;
    this.tiles = new Map();
    this.inflight.clear();
    if (!sameTerrain) {
      this.structs.clear();
      this.slime.clear();
      this.spawn = null;
      this.strongholds = null;
      this._loadSpecial(this.gen, w);
    }
    this.world = { ...w, key };
    this.dirty = true;
  }

  setLayers(ids) { this.layers = new Set(ids); this.dirty = true; }
  setShow(opts) { Object.assign(this.show, opts); this.dirty = true; }
  setPins(pins) { this.pins = pins; this.dirty = true; }

  get ppb() { return 2 ** this.z; }
  get bpp() { return 2 ** -this.z; }

  view() { return { x: Math.round(this.cx), z: Math.round(this.cz), zoom: +this.z.toFixed(2) }; }

  /** Zoom by `dz` (log2 steps) around a screen point (defaults to the centre). */
  zoomBy(dz, sx = this.w / 2, sy = this.h / 2) {
    this._stopPan();
    this.fly = null;
    const [ax, az] = this.toWorld(sx, sy);
    this.anchor = { ax, az, sx, sy };
    this.zSpring.to(clamp(this.zSpring.target + dz, MIN_Z, MAX_Z));
  }

  /** Spring-animated flight to a block position (and optionally zoom). */
  flyTo(x, z, zoom = this.z) {
    this._stopPan();
    this.anchor = null;
    const fromX = this.cx, fromZ = this.cz, fromZoom = this.z;
    const dist = Math.hypot(x - fromX, z - fromZ) * this.ppb;
    // Far jumps zoom out on the way, like a map app.
    const peak = Math.min(fromZoom, zoom) - clamp(Math.log2(Math.max(1, dist / this.w)), 0, 6);
    const s = new Spring(0, { damping: 0.9, stiffness: dist > this.w * 2 ? 60 : 140, precision: 0.0005 });
    this.fly = { s };
    s.onUpdate = (t) => {
      if (this.fly?.s !== s) return;
      const k = clamp(t, 0, 1.05);
      this.cx = fromX + (x - fromX) * k;
      this.cz = fromZ + (z - fromZ) * k;
      const mid = 4 * k * (1 - k);
      this.z = clamp(fromZoom + (zoom - fromZoom) * k + (peak - Math.min(fromZoom, zoom)) * mid, MIN_Z, MAX_Z);
      this.zSpring.set(this.z);
      this.dirty = true;
      this._emitView();
    };
    s.onUpdate(0);
    s.to(1);
  }

  jumpTo(x, z, zoom = this.z) {
    this.fly = null;
    this.cx = clamp(x, -WORLD, WORLD);
    this.cz = clamp(z, -WORLD, WORLD);
    this.z = clamp(zoom, MIN_Z, MAX_Z);
    this.zSpring.set(this.z);
    this.dirty = true;
    this._emitView();
  }

  toWorld(sx, sy) { return [this.cx + (sx - this.w / 2) * this.bpp, this.cz + (sy - this.h / 2) * this.bpp]; }
  toScreen(bx, bz) { return [(bx - this.cx) * this.ppb + this.w / 2, (bz - this.cz) * this.ppb + this.h / 2]; }

  /** Biome id under a block position from loaded tiles (finest available), or -1. */
  biomeAt(bx, bz) {
    for (const s of SCALES) {
      const tb = TILE * s;
      const tx = Math.floor(bx / tb), tz = Math.floor(bz / tb);
      const t = this.tiles.get(this._tileKey(s, tx, tz));
      if (!t || !t.ids) continue;
      const i = Math.floor((bx - tx * tb) / s), j = Math.floor((bz - tz * tb) / s);
      const v = t.ids[j * TILE + i];
      return v === 255 ? -1 : v;
    }
    return -1;
  }

  /** PNG of the current view. */
  async snapshot() {
    return new Promise((res) => this.canvas.toBlob(res, 'image/png'));
  }

  get busy() { return this.inflight.size; }

  // ---------- internals ----------

  _emitView() { this.dispatchEvent(new CustomEvent('view', { detail: this.view() })); }

  _resize() {
    const r = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = r.width;
    this.h = r.height;
    this.canvas.width = Math.max(1, Math.round(r.width * this.dpr));
    this.canvas.height = Math.max(1, Math.round(r.height * this.dpr));
    this.dirty = true;
  }

  _applyZoom(v) {
    this.z = v;
    if (this.anchor) {
      const { ax, az, sx, sy } = this.anchor;
      this.cx = ax - (sx - this.w / 2) * this.bpp;
      this.cz = az - (sy - this.h / 2) * this.bpp;
    }
    this.dirty = true;
    this._emitView();
  }

  _scale() {
    const want = Math.max(1, this.bpp * 4);
    let s = 1;
    for (const c of SCALES) if (c <= want) s = c;
    return s;
  }

  _tileKey(s, tx, tz) { return s + ':' + tx + ':' + tz; }

  _requestTile(s, tx, tz, prio) {
    const key = this._tileKey(s, tx, tz);
    if (this.tiles.has(key) || this.inflight.has(key)) return;
    const w = this.world;
    const gen = this.gen;
    this.inflight.add(key);
    this.pool.run('tile', {
      mc: w.mc, flags: w.flags, seed: w.seed, dim: w.dim, scale: s,
      x: tx * TILE, z: tz * TILE, w: TILE, h: TILE, y: w.y, opts: w.opts, mask: w.mask,
    }, { priority: prio, tag: { gen, kind: 'tile', s, tx, tz } }).then((r) => {
      if (gen !== this.gen) { r.bitmap.close?.(); return; }
      this.inflight.delete(key);
      this.tiles.set(key, { bitmap: r.bitmap, ids: r.ids, scale: s, used: performance.now(), born: performance.now() });
      this._evict();
      this.dirty = true;
    }, (e) => {
      if (gen === this.gen) this.inflight.delete(key);
      if (!e.cancelled) console.warn(e);
    });
  }

  _evict() {
    if (this.tiles.size <= MAX_CACHE) return;
    const arr = [...this.tiles.entries()].sort((a, b) => a[1].used - b[1].used);
    for (let i = 0; i < arr.length - MAX_CACHE; i++) {
      arr[i][1].bitmap.close?.();
      this.tiles.delete(arr[i][0]);
    }
  }

  async _loadSpecial(gen, w) {
    if (w.dim === 0) {
      this.pool.run('spawn', { mc: w.mc, flags: w.flags, seed: w.seed, exact: true }, { priority: -10, tag: { gen } })
        .then((p) => { if (gen === this.gen) { this.spawn = p; this.dirty = true; this.dispatchEvent(new CustomEvent('spawn', { detail: p })); } }, () => {});
      this.pool.run('strongholds', { mc: w.mc, flags: w.flags, seed: w.seed, max: 128 }, { priority: 5, tag: { gen } })
        .then((p) => { if (gen === this.gen) { this.strongholds = p; this.dirty = true; } }, () => {});
    }
  }

  _visibleRange(tb) {
    const [x0, z0] = this.toWorld(0, 0);
    const [x1, z1] = this.toWorld(this.w, this.h);
    return [Math.floor(x0 / tb), Math.floor(z0 / tb), Math.floor(x1 / tb), Math.floor(z1 / tb)];
  }

  _loop() {
    requestAnimationFrame(this._loop);
    if (!this.dirty || !this.world) return;
    this.dirty = false;
    this._draw();
  }

  _draw() {
    const ctx = this.ctx, dpr = this.dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = cssVar('--md-sys-color-surface-container-lowest') || '#111';
    ctx.fillRect(0, 0, this.w, this.h);

    const s = this._scale();
    const tb = TILE * s;
    const [tx0, tz0, tx1, tz1] = this._visibleRange(tb);
    const ccx = this.cx / tb, ccz = this.cz / tb;
    const now = performance.now();
    let fading = false;

    // Pre-load one ring around the view so short pans are instant.
    for (let tz = tz0 - 1; tz <= tz1 + 1; tz++) {
      for (let tx = tx0 - 1; tx <= tx1 + 1; tx++) {
        const inView = tx >= tx0 && tx <= tx1 && tz >= tz0 && tz <= tz1;
        const d = Math.hypot(tx + 0.5 - ccx, tz + 0.5 - ccz);
        this._requestTile(s, tx, tz, (inView ? 0 : 1000) + d);
      }
    }
    // Re-rank queued tiles for the current centre.
    this.pool.reprioritize((j) => {
      const t = j.tag;
      if (!t || t.kind !== 'tile') return j.priority;
      const tbj = TILE * t.s;
      const d = Math.hypot(t.tx + 0.5 - this.cx / tbj, t.tz + 0.5 - this.cz / tbj);
      return (t.s === s ? 0 : 5000) + d;
    });

    for (let tz = tz0; tz <= tz1; tz++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const [sx, sy] = this.toScreen(tx * tb, tz * tb);
        const size = tb * this.ppb;
        const t = this.tiles.get(this._tileKey(s, tx, tz));
        if (t) {
          t.used = now;
          const age = (now - t.born) / 220;
          if (age < 1) {
            this._drawFallback(tx * tb, tz * tb, tb, s);
            ctx.globalAlpha = Math.min(1, age);
            fading = true;
          }
          ctx.drawImage(t.bitmap, sx, sy, size + 0.5, size + 0.5);
          ctx.globalAlpha = 1;
        } else {
          this._drawFallback(tx * tb, tz * tb, tb, s);
        }
      }
    }

    this._drawGrid();
    this._drawSlime();
    this._drawStructures();
    this._drawPins();
    if (fading) this.dirty = true;
  }

  /** Draws the best already-loaded coarser (or finer) tile data over a missing region. */
  _drawFallback(bx, bz, tb, s) {
    const ctx = this.ctx;
    const sources = [this.tiles];
    if (this.prevTiles) sources.push(this.prevTiles);
    for (const src of sources) {
      for (const cs of SCALES) {
        if (cs <= s && src === this.tiles) continue;
        const ctb = TILE * cs;
        if (cs > s) {
          const tx = Math.floor(bx / ctb), tz = Math.floor(bz / ctb);
          const t = src.get(this._tileKey(cs, tx, tz));
          if (!t) continue;
          const sub = TILE * (tb / ctb);
          const ox = ((bx - tx * ctb) / ctb) * TILE, oz = ((bz - tz * ctb) / ctb) * TILE;
          const [sx, sy] = this.toScreen(bx, bz);
          const size = tb * this.ppb;
          ctx.drawImage(t.bitmap, ox, oz, sub, sub, sx, sy, size + 0.5, size + 0.5);
          return;
        }
        if (src !== this.tiles && cs === s) {
          const t = src.get(this._tileKey(cs, Math.floor(bx / ctb), Math.floor(bz / ctb)));
          if (!t) continue;
          const [sx, sy] = this.toScreen(bx, bz);
          ctx.drawImage(t.bitmap, sx, sy, tb * this.ppb + 0.5, tb * this.ppb + 0.5);
          return;
        }
      }
    }
  }

  _drawGrid() {
    if (!this.show.grid) return;
    const ctx = this.ctx, ppb = this.ppb;
    const lines = (step, alpha, width) => {
      if (step * ppb < 24) return;
      const [x0, z0] = this.toWorld(0, 0);
      const [x1, z1] = this.toWorld(this.w, this.h);
      ctx.strokeStyle = `rgba(255,255,255,${alpha})`;
      ctx.lineWidth = width;
      ctx.beginPath();
      for (let x = Math.ceil(x0 / step) * step; x <= x1; x += step) {
        const sx = Math.round((x - this.cx) * ppb + this.w / 2) + 0.5;
        ctx.moveTo(sx, 0); ctx.lineTo(sx, this.h);
      }
      for (let z = Math.ceil(z0 / step) * step; z <= z1; z += step) {
        const sy = Math.round((z - this.cz) * ppb + this.h / 2) + 0.5;
        ctx.moveTo(0, sy); ctx.lineTo(this.w, sy);
      }
      ctx.stroke();
    };
    lines(16, 0.10, 1);    // chunks
    lines(512, 0.22, 1);   // regions
    // Origin axes.
    const [ox, oz] = this.toScreen(0, 0);
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(Math.round(ox) + 0.5, 0); ctx.lineTo(Math.round(ox) + 0.5, this.h);
    ctx.moveTo(0, Math.round(oz) + 0.5); ctx.lineTo(this.w, Math.round(oz) + 0.5);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  _drawSlime() {
    if (!this.show.slime || this.world.dim !== 0 || this.ppb < 0.5) return;
    const W = 64; // chunks per request window
    const span = W * 16;
    const [x0, z0, x1, z1] = this._visibleRange(span);
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(102, 220, 90, 0.42)';
    for (let wz = z0; wz <= z1; wz++) {
      for (let wx = x0; wx <= x1; wx++) {
        const key = wx + ':' + wz;
        const data = this.slime.get(key);
        if (!data) {
          if (data === undefined) {
            this.slime.set(key, null);
            const gen = this.gen;
            this.pool.run('slime', { seed: this.world.seed, cx: wx * W, cz: wz * W, w: W, h: W }, { priority: 50, tag: { gen } })
              .then((r) => { if (gen === this.gen) { this.slime.set(key, r); this.dirty = true; } }, () => this.slime.delete(key));
          }
          continue;
        }
        for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) {
          if (!data[j * W + i]) continue;
          const [sx, sy] = this.toScreen((wx * W + i) * 16, (wz * W + j) * 16);
          ctx.fillRect(sx, sy, 16 * this.ppb, 16 * this.ppb);
        }
      }
    }
  }

  _drawStructures() {
    const w = this.world;
    this.markers = [];
    const size = clamp(30 + this.z * 3, 26, 40);
    for (const st of STRUCTURE_TYPES) {
      if (!this.layers.has(st.id) || st.dim !== w.dim) continue;
      if (this.bpp > st.maxBpp) continue;
      const [x0, z0, x1, z1] = this._visibleRange(st.tile);
      for (let tz = z0; tz <= z1; tz++) {
        for (let tx = x0; tx <= x1; tx++) {
          const key = st.id + ':' + tx + ':' + tz;
          const pts = this.structs.get(key);
          if (pts === undefined) {
            this.structs.set(key, null);
            const gen = this.gen;
            const d = Math.hypot((tx + 0.5) * st.tile - this.cx, (tz + 0.5) * st.tile - this.cz) / st.tile;
            this.pool.run('structures', {
              stype: st.id, mc: w.mc, flags: w.flags, seed: w.seed,
              x0: tx * st.tile, z0: tz * st.tile, x1: (tx + 1) * st.tile, z1: (tz + 1) * st.tile, check: true,
            }, { priority: 200 + d, tag: { gen, kind: 'struct' } }).then((r) => {
              if (gen === this.gen) { this.structs.set(key, r); this.dirty = true; }
            }, (e) => { if (gen === this.gen) this.structs.delete(key); });
            continue;
          }
          if (!pts) continue;
          for (let i = 0; i < pts.length; i += 2) this._marker(pts[i], pts[i + 1], st, size);
        }
      }
    }
    if (w.dim === 0 && this.show.strongholds && this.strongholds) {
      const p = this.strongholds;
      for (let i = 0; i < p.length; i += 2) this._marker(p[i], p[i + 1], { ...SPECIAL.stronghold, key: 'stronghold', id: -1, idx: i / 2 }, size + 2);
    }
    if (w.dim === 0 && this.show.spawn && this.spawn) {
      this._marker(this.spawn.x, this.spawn.z, { ...SPECIAL.spawn, key: 'spawn', id: -2 }, size + 6);
    }
  }

  _marker(bx, bz, st, size) {
    const [sx, sy] = this.toScreen(bx + 8, bz + 8);
    if (sx < -size || sy < -size || sx > this.w + size || sy > this.h + size) return;
    const ctx = this.ctx;
    const hov = this.hover && this.hover.marker && this.hover.marker.x === bx && this.hover.marker.z === bz;
    const sz = hov ? size * 1.25 : size;
    const p = shapePath2D(st.shape, Math.round(sz));
    ctx.save();
    ctx.translate(sx, sy);
    ctx.translate(0, 1.5);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fill(p);
    ctx.translate(0, -1.5);
    ctx.fillStyle = st.color;
    ctx.fill(p);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.stroke(p);
    ctx.fillStyle = '#fff';
    ctx.font = `${Math.round(sz * 0.6)}px "Material Symbols Rounded Fill"`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(st.icon, 0, 1);
    ctx.restore();
    this.markers.push({ x: bx, z: bz, sx, sy, r: size / 2 + 4, type: st });
  }

  _drawPins() {
    if (!this.pins.length) return;
    const ctx = this.ctx;
    for (const pin of this.pins) {
      const [sx, sy] = this.toScreen(pin.x, pin.z);
      if (sx < -40 || sy < -40 || sx > this.w + 40 || sy > this.h + 40) continue;
      const p = shapePath2D('cookie9', 26);
      ctx.save();
      ctx.translate(sx, sy);
      ctx.fillStyle = cssVar('--md-sys-color-tertiary');
      ctx.fill(p);
      ctx.fillStyle = cssVar('--md-sys-color-on-tertiary');
      ctx.font = '16px "Material Symbols Rounded Fill"';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('push_pin', 0, 1);
      ctx.restore();
    }
  }

  _hitMarker(sx, sy) {
    let best = null, bd = Infinity;
    for (const m of this.markers) {
      const d = Math.hypot(m.sx - sx, m.sy - sy);
      if (d < m.r && d < bd) { bd = d; best = m; }
    }
    return best;
  }

  _stopPan() {
    if (this.pan.raf) cancelAnimationFrame(this.pan.raf);
    this.pan.raf = 0;
  }

  _fling(vx, vz) {
    // Inertial glide after a drag, decaying like a critically damped spring.
    let last = performance.now();
    const step = (t) => {
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      const k = Math.exp(-dt * 5.5);
      vx *= k; vz *= k;
      this.cx = clamp(this.cx + vx * dt, -WORLD, WORLD);
      this.cz = clamp(this.cz + vz * dt, -WORLD, WORLD);
      this.dirty = true;
      this._emitView();
      if (Math.hypot(vx, vz) * this.ppb > 8) this.pan.raf = requestAnimationFrame(step);
      else this.pan.raf = 0;
    };
    this.pan.raf = requestAnimationFrame(step);
  }

  _bindInput() {
    const c = this.canvas;
    const pointers = new Map();
    let drag = null, pinch = null, samples = [];

    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
      this._stopPan();
      this.fly = null;
      if (pointers.size === 1) {
        drag = { x: e.offsetX, y: e.offsetY, cx: this.cx, cz: this.cz, moved: false };
        samples = [{ t: performance.now(), x: e.offsetX, y: e.offsetY }];
      } else if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: this.z };
        drag = null;
      }
      c.classList.add('grabbing');
    });

    c.addEventListener('pointermove', (e) => {
      const pt = { x: e.offsetX, y: e.offsetY };
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, pt);
      if (pinch && pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        const [ax, az] = this.toWorld(mx, my);
        this.anchor = { ax, az, sx: mx, sy: my };
        const nz = clamp(pinch.z + Math.log2(d / pinch.d), MIN_Z, MAX_Z);
        this.zSpring.set(nz);
        this._applyZoom(nz);
        return;
      }
      if (drag) {
        const dx = pt.x - drag.x, dy = pt.y - drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
        this.cx = clamp(drag.cx - dx * this.bpp, -WORLD, WORLD);
        this.cz = clamp(drag.cz - dy * this.bpp, -WORLD, WORLD);
        samples.push({ t: performance.now(), x: pt.x, y: pt.y });
        if (samples.length > 6) samples.shift();
        this.dirty = true;
        this._emitView();
      }
      this._updateHover(pt.x, pt.y);
    });

    const end = (e) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = null;
      if (drag && pointers.size === 0) {
        if (!drag.moved) {
          this._updateHover(e.offsetX, e.offsetY);
          const m = this._hitMarker(e.offsetX, e.offsetY);
          const [bx, bz] = this.toWorld(e.offsetX, e.offsetY);
          this.dispatchEvent(new CustomEvent('select', { detail: { x: Math.floor(bx), z: Math.floor(bz), marker: m, sx: e.offsetX, sy: e.offsetY } }));
        } else if (samples.length > 1) {
          const a = samples[0], b = samples[samples.length - 1];
          const dt = (b.t - a.t) / 1000;
          if (dt > 0 && performance.now() - b.t < 60) this._fling(-(b.x - a.x) / dt * this.bpp, -(b.y - a.y) / dt * this.bpp);
        }
        drag = null;
      }
      if (pointers.size === 0) c.classList.remove('grabbing');
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
    c.addEventListener('pointerleave', () => { this.hover = null; this.dispatchEvent(new CustomEvent('hover', { detail: null })); });

    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? 400 : 1;
      const dz = -(e.deltaY * unit) / (e.ctrlKey ? 120 : 360);
      this.zoomBy(dz, e.offsetX, e.offsetY);
    }, { passive: false });

    c.addEventListener('dblclick', (e) => this.zoomBy(e.shiftKey ? -1 : 1, e.offsetX, e.offsetY));

    c.addEventListener('keydown', (e) => {
      const step = 120 * this.bpp;
      const k = e.key;
      if (k === '+' || k === '=') this.zoomBy(0.5);
      else if (k === '-' || k === '_') this.zoomBy(-0.5);
      else if (k === 'ArrowLeft') this.flyTo(this.cx - step, this.cz);
      else if (k === 'ArrowRight') this.flyTo(this.cx + step, this.cz);
      else if (k === 'ArrowUp') this.flyTo(this.cx, this.cz - step);
      else if (k === 'ArrowDown') this.flyTo(this.cx, this.cz + step);
      else return;
      e.preventDefault();
    });
  }

  _updateHover(sx, sy) {
    const [bx, bz] = this.toWorld(sx, sy);
    const marker = this._hitMarker(sx, sy);
    const prev = this.hover?.marker;
    this.hover = { x: Math.floor(bx), z: Math.floor(bz), sx, sy, marker, biome: this.biomeAt(bx, bz) };
    if ((prev?.x !== marker?.x) || (prev?.z !== marker?.z)) this.dirty = true;
    this.canvas.style.cursor = marker ? 'pointer' : '';
    this.dispatchEvent(new CustomEvent('hover', { detail: this.hover }));
  }
}

export { byId };
