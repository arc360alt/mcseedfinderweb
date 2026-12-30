// The seed finder panel: an editable list of conditions, a pool of engine workers searching in
// parallel, and live results.

import { EnginePool } from './engine.js';
import { $, el, icon, openMenu, Slider, snackbar, WavyProgress } from './components.js';
import { shapeSvg } from './shapes.js';
import { STRUCTURE_TYPES } from './structures.js';

const KIND = { structure: 1, biome: 2, nobiome: 3, slime: 4, spawnbiome: 5 };
const KINDS = [
  { value: 'structure', label: 'Structure nearby', icon: 'castle', sub: 'At least N within a radius of 0, 0' },
  { value: 'biome', label: 'Biome nearby', icon: 'forest', sub: 'Somewhere within a radius of 0, 0' },
  { value: 'nobiome', label: 'Biome absent', icon: 'block', sub: 'Nowhere within a radius of 0, 0' },
  { value: 'spawnbiome', label: 'Spawn biome', icon: 'home_pin', sub: 'The world spawn lands in it' },
  { value: 'slime', label: 'Slime chunk', icon: 'bubble_chart', sub: 'The chunk at a position' },
];
const CAVE_Y = { deep_dark: -40 };
const CAVES = new Set(['dripstone_caves', 'lush_caves', 'deep_dark', 'ice_caves', 'sulfur_caves']);

export class Finder {
  constructor(app) {
    this.app = app;
    this.conds = [
      { kind: 'structure', stype: 5, count: 1, radius: 256 },
      { kind: 'biome', biome: 185, radius: 512 },
    ];
    this.results = [];
    this.running = false;
    this.mode = 'random';
    this.pool = null;
    this.progress = new WavyProgress($('#finder-progress'));
    $('#add-condition').addEventListener('click', (e) => this._addMenu(e.currentTarget));
    $('#find-start').addEventListener('click', () => (this.running ? this.stop() : this.start()));
    $('#find-mode').addEventListener('click', (e) => this._modeMenu(e.currentTarget));
    $('#results-copy').addEventListener('click', () => {
      navigator.clipboard.writeText(this.results.join('\n'));
      snackbar(`Copied ${this.results.length} seeds`);
    });
    this.render();
  }

  // ---------- conditions UI ----------

  async _addMenu(anchor) {
    const v = await openMenu(anchor, KINDS.map((k) => ({ ...k, sub: undefined })), { width: 240 });
    if (!v) return;
    const c = { kind: v, radius: 512 };
    if (v === 'structure') Object.assign(c, { stype: 5, count: 1, radius: 512 });
    if (v === 'biome' || v === 'nobiome') c.biome = v === 'biome' ? 14 : 0;
    if (v === 'spawnbiome') c.biome = 1;
    if (v === 'slime') Object.assign(c, { x: 0, z: 0 });
    this.conds.push(c);
    this.render();
  }

  async _modeMenu(anchor) {
    const v = await openMenu(anchor, [
      { group: 'Seeds to try' },
      { label: 'Random seeds', icon: 'shuffle', value: 'random', checked: this.mode === 'random' },
      { label: 'Count up from the current seed', icon: 'trending_up', value: 'sequential', checked: this.mode === 'sequential' },
    ], { width: 280 });
    if (v) { this.mode = v; snackbar(v === 'random' ? 'Searching random seeds' : 'Counting up from the current seed'); }
  }

  render() {
    const host = $('#conditions');
    host.innerHTML = '';
    this.conds.forEach((c, i) => host.append(this._condCard(c, i)));
  }

  _describe(c) {
    const name = c.kind === 'structure'
      ? (STRUCTURE_TYPES.find((s) => s.id === c.stype) ?? STRUCTURE_TYPES[0]).name
      : this.app.biomes.get(c.biome)?.name ?? 'biome';
    switch (c.kind) {
      case 'structure': return `${c.count} × ${name} within ${c.radius} blocks of 0, 0`;
      case 'biome': return `${name} within ${c.radius} blocks of 0, 0`;
      case 'nobiome': return `No ${name} within ${c.radius} blocks`;
      case 'spawnbiome': return `World spawn is in ${name}`;
      case 'slime': return `Chunk at ${c.x}, ${c.z} spawns slimes`;
    }
    return '';
  }

  _condCard(c, i) {
    const kind = KINDS.find((k) => k.value === c.kind);
    const kindBtn = el('button', { class: 'select cond-kind', 'aria-haspopup': 'menu' },
      icon(kind.icon), el('span', { class: 'select-value' }, kind.label), el('span', { class: 'select-sub' }, this._describe(c)), el('span', { class: 'icon select-arrow' }, 'expand_more'));
    kindBtn.addEventListener('click', async () => {
      const v = await openMenu(kindBtn, KINDS.map((k) => ({ ...k, checked: k.value === c.kind, sub: undefined })));
      if (!v || v === c.kind) return;
      this.conds[i] = { kind: v, radius: c.radius ?? 512, stype: 5, count: 1, biome: v === 'spawnbiome' ? 1 : 14, x: 0, z: 0 };
      this.render();
    });
    const remove = el('button', { class: 'icon-btn', 'data-tip': 'Remove', 'aria-label': 'Remove condition' }, icon('close'));
    remove.addEventListener('click', () => {
      card.classList.add('leaving');
      card.addEventListener('animationend', () => { this.conds.splice(i, 1); this.render(); }, { once: true });
    });
    const card = el('div', { class: 'cond' }, el('div', { class: 'cond-head' }, kindBtn, remove));
    const sync = () => { kindBtn.querySelector('.select-sub').textContent = this._describe(c); };

    if (c.kind === 'structure') {
      const st = STRUCTURE_TYPES.find((s) => s.id === c.stype) ?? STRUCTURE_TYPES[0];
      const pick = el('button', { class: 'chip', 'aria-pressed': 'true' }, el('span', { class: 'chip-shape', html: shapeSvg(st.shape, { size: 18, fill: st.color }) }), st.name, icon('arrow_drop_down'));
      pick.addEventListener('click', async () => {
        const dims = { 0: 'Overworld', '-1': 'Nether', 1: 'The End' };
        const items = [];
        for (const d of [0, -1, 1]) {
          items.push({ group: dims[d] });
          for (const s of STRUCTURE_TYPES.filter((s) => s.dim === d)) items.push({ label: s.name, icon: s.icon, value: s.id, checked: s.id === c.stype });
        }
        const v = await openMenu(pick, items, { width: 260 });
        if (v != null) { c.stype = v; this.render(); }
      });
      const count = el('input', { class: 'cond-num', type: 'number', min: 1, max: 16, value: c.count, 'aria-label': 'How many' });
      count.addEventListener('change', () => { c.count = Math.max(1, Math.min(16, +count.value || 1)); count.value = c.count; sync(); });
      card.append(el('div', { class: 'cond-row' }, el('span', { class: 'label' }, 'At least'), count, pick));
    }
    if (c.kind === 'biome' || c.kind === 'nobiome' || c.kind === 'spawnbiome') {
      const b = this.app.biomes.get(c.biome);
      const pick = el('button', { class: 'chip', 'aria-pressed': 'true' }, el('span', { class: 'chip-shape', html: shapeSvg('cookie9', { size: 18, fill: b?.color ?? '#888' }) }), b?.name ?? 'Biome', icon('arrow_drop_down'));
      pick.addEventListener('click', async () => {
        const v = await this.app.pickBiome(pick, c.biome, c.kind === 'spawnbiome' ? 0 : null);
        if (v != null) { c.biome = v; this.render(); }
      });
      card.append(el('div', { class: 'cond-row' }, el('span', { class: 'label' }, c.kind === 'nobiome' ? 'No' : 'Biome'), pick));
    }
    if (c.kind === 'slime') {
      const x = el('input', { class: 'cond-num', type: 'number', value: c.x, 'aria-label': 'X' });
      const z = el('input', { class: 'cond-num', type: 'number', value: c.z, 'aria-label': 'Z' });
      x.addEventListener('change', () => { c.x = Math.trunc(+x.value || 0); sync(); });
      z.addEventListener('change', () => { c.z = Math.trunc(+z.value || 0); sync(); });
      card.append(el('div', { class: 'cond-row' }, el('span', { class: 'label' }, 'At X'), x, el('span', { class: 'label' }, 'Z'), z));
    }
    if (c.kind === 'structure' || c.kind === 'biome' || c.kind === 'nobiome') {
      const host = el('div', { class: 'slider' });
      card.append(el('div', { class: 'cond-row' }, el('span', { class: 'label' }, 'Within'), host));
      const s = new Slider(host, { min: 64, max: 4096, step: 64, value: c.radius, format: (v) => `${v} blocks` });
      s.addEventListener('input', (e) => { c.radius = e.detail; sync(); });
    }
    return card;
  }

  // ---------- search ----------

  _encode() {
    const recs = [];
    for (const c of this.conds) {
      const b = this.app.biomes.get(c.biome);
      const dim = b?.dim ?? 0;
      const y = b && CAVES.has(b.id) ? (CAVE_Y[b.id] ?? -16) : 64;
      switch (c.kind) {
        case 'structure': recs.push(KIND.structure, c.stype, 0, 0, c.radius, c.count, 0, 0); break;
        case 'biome': recs.push(KIND.biome, c.biome, 0, 0, c.radius, 0, y, dim); break;
        case 'nobiome': recs.push(KIND.nobiome, c.biome, 0, 0, c.radius, 0, y, dim); break;
        case 'spawnbiome': recs.push(KIND.spawnbiome, c.biome, 0, 0, 0, 0, 64, 0); break;
        case 'slime': recs.push(KIND.slime, 0, c.x, c.z, 0, 0, 0, 0); break;
      }
    }
    return recs;
  }

  async start() {
    if (!this.conds.length) { snackbar('Add at least one condition first'); return; }
    const { mc, flags } = this.app.worldParams();
    const crit = this._encode();
    this.running = true;
    this.results = [];
    $('#results').innerHTML = '';
    this._setRunning(true);
    this.checked = 0;
    this.t0 = performance.now();
    this.rateSamples = [];
    if (!this.pool) {
      this.pool = new EnginePool({ size: Math.max(1, (navigator.hardwareConcurrency || 4) - 1) });
      try { await this.pool.init(); } catch (e) { snackbar('Could not start the finder: ' + e.message); this.stop(); return; }
    }
    let next = this.mode === 'random'
      ? BigInt.asUintN(64, BigInt(Math.floor(Math.random() * 2 ** 32)) << 32n | BigInt(Math.floor(Math.random() * 2 ** 32)))
      : BigInt.asUintN(64, BigInt(this.app.state.seed) + 1n);
    const mode = this.mode === 'random' ? 1 : 0;
    let batch = 256;
    const run = async () => {
      while (this.running) {
        const start = next;
        const count = batch;
        next = BigInt.asUintN(64, next + BigInt(count));
        let r;
        try {
          r = await this.pool.run('find', { mc, flags, start: BigInt.asIntN(64, start).toString(), count, mode, crit });
        } catch (e) {
          if (!e.cancelled && this.running) { snackbar('Search error: ' + e.message); this.stop(); }
          return;
        }
        if (!this.running) return;
        this.checked += r.checked;
        // Aim for ~300 ms jobs so stopping is snappy and progress stays smooth.
        batch = Math.max(16, Math.min(200000, Math.round(count * (300 / Math.max(1, r.ms)))));
        for (const s of r.seeds) this._addResult(s);
        this._stats();
        if (this.results.length >= 1000) { snackbar('Stopped at 1,000 seeds'); this.stop(); }
      }
    };
    await Promise.all(Array.from({ length: this.pool.size }, run));
  }

  stop() {
    this.running = false;
    this.pool?.terminate();
    this.pool = null;
    this._setRunning(false);
    this._stats();
  }

  _setRunning(on) {
    $('#find-start-label').textContent = on ? 'Stop' : 'Start search';
    $('#find-start .icon').textContent = on ? 'stop' : 'play_arrow';
    $('.finder-run').classList.toggle('running', on);
    $('#find-start').setAttribute('aria-pressed', on ? 'true' : 'false');
    on ? this.progress.start() : this.progress.stop();
    if (on) this.app.loaderHold(true); else this.app.loaderHold(false);
  }

  _stats() {
    const secs = (performance.now() - this.t0) / 1000;
    $('#stat-checked').textContent = fmt(this.checked);
    $('#stat-rate').textContent = fmt(Math.round(this.checked / Math.max(0.001, secs)));
    $('#stat-found').textContent = fmt(this.results.length);
    $('#results-copy').disabled = !this.results.length;
    const badge = $('#finder-badge');
    badge.hidden = !this.results.length;
    badge.textContent = this.results.length > 99 ? '99+' : this.results.length || '';
  }

  _addResult(seed) {
    if (this.results.includes(seed)) return;
    this.results.push(seed);
    $('#results-empty')?.remove();
    const copy = el('button', { class: 'icon-btn', 'data-tip': 'Copy seed', 'aria-label': 'Copy seed' }, icon('content_copy'));
    const row = el('div', { class: 'result', role: 'button', tabindex: 0 },
      el('span', { class: 'rseed' }, seed), copy, el('span', { class: 'icon' }, 'arrow_forward'));
    copy.addEventListener('click', (e) => { e.stopPropagation(); navigator.clipboard.writeText(seed); snackbar('Seed copied'); });
    const open = () => {
      for (const r of document.querySelectorAll('.result.current')) r.classList.remove('current');
      row.classList.add('current');
      this.app.openSeed(seed);
    };
    row.addEventListener('click', open);
    row.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(); });
    $('#results').append(row);
  }
}

const fmt = (n) => (n >= 1e9 ? (n / 1e9).toFixed(1) + 'B' : n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e4 ? (n / 1e3).toFixed(1) + 'k' : String(n));
