// Seedmap: wires the UI to the Blood engine and the map.

import { installSpringEasings } from './spring.js';
import { applyTheme, onSystemThemeChange, VARIANTS, SOURCE_SWATCHES } from './theme.js';
import { EnginePool } from './engine.js';
import { SeedMap } from './map.js';
import { Finder } from './finder.js';
import { BottomSheet, isCompact } from './mobile.js';
import { BIOMES, VERSIONS, LEGACY_NAMES, AVAILABLE } from './data.js';
import { STRUCTURE_TYPES, SPECIAL } from './structures.js';
import { shapeSvg, morphPoints, toPath } from './shapes.js';
import {
  $, $$, el, icon, installRipples, installTooltips, openMenu, Slider, snackbar, LoadingIndicator, paintShapes,
} from './components.js';

// ---------- versions ----------
const VERSION_INFO = {
  '26.4': { label: '26.4', sub: 'Deep Freeze · Ice Caves' },
  '26.3': { label: '26.3', sub: 'Dappled Forest' },
  '26.2': { label: '26.2', sub: 'Sulfur Caves' },
  '26.1.2': { label: '26.1', sub: '1.21.9 – 26.1.2' },
  '1.21.8': { label: '1.21.8', sub: '1.21.5 – 1.21.8' },
  '1.21.4': { label: '1.21.4', sub: 'Winter Drop · Pale Garden' },
  '1.21.3': { label: '1.21.3', sub: '1.21.2 – 1.21.3' },
  '1.21.1': { label: '1.21.1', sub: 'Tricky Trials · 1.21 – 1.21.1' },
  '1.20': { label: '1.20', sub: 'Trails & Tales · 1.20 – 1.20.6' },
  '1.19': { label: '1.19.4', sub: '1.19.3 – 1.19.4' },
  '1.19.2': { label: '1.19.2', sub: 'The Wild · 1.19 – 1.19.2' },
  '1.18': { label: '1.18', sub: 'Caves & Cliffs II · 1.18 – 1.18.2' },
  '1.17': { label: '1.17', sub: 'Caves & Cliffs I' },
  '1.16': { label: '1.16.5', sub: 'Nether Update · 1.16.2 – 1.16.5' },
  '1.16.1': { label: '1.16.1', sub: '1.16 – 1.16.1' },
  '1.13': { label: '1.13', sub: 'Update Aquatic' },
};
const versionLabel = (v) => VERSION_INFO[v.name]?.label ?? v.name;
const versionSub = (v) => VERSION_INFO[v.name]?.sub ?? '';
const byMc = new Map(VERSIONS.map((v) => [v.mc, v]));
const NEWEST = VERSIONS[VERSIONS.length - 1].mc;
const MC_1_18 = VERSIONS.find((v) => v.name === '1.18').mc;

// ---------- biomes ----------
const SPECIAL_NAMES = { the_end: 'The End', end_midlands: 'End Midlands', end_highlands: 'End Highlands', end_barrens: 'End Barrens', small_end_islands: 'Small End Islands' };
const titleCase = (id) => SPECIAL_NAMES[id] ?? id.split('_').map((w) => (w === 'of' ? w : w[0].toUpperCase() + w.slice(1))).join(' ');
const biomes = new Map(Object.entries(BIOMES).map(([k, v]) => [+k, { ...v, num: +k, name: titleCase(v.id) }]));
function biomeName(id, mc) {
  if (mc < MC_1_18 && LEGACY_NAMES[id]) return titleCase(LEGACY_NAMES[id]);
  return biomes.get(id)?.name ?? 'Unknown';
}
function available(mc, id) {
  const hex = AVAILABLE[mc];
  if (!hex) return true;
  const byte = parseInt(hex.substr((id >> 3) * 2, 2), 16);
  return (byte >> (id & 7)) & 1;
}
const BIOME_SHAPES = ['cookie9', 'clover4', 'sunny', 'cookie6', 'flower', 'puffy', 'gem', 'cookie12', 'softBurst', 'pentagon'];
const biomeShape = (id) => BIOME_SHAPES[id % BIOME_SHAPES.length];

// ---------- state ----------
const DEFAULTS = {
  seedText: '', seed: '0', mc: NEWEST, large: false, dim: 0, y: 64,
  relief: true, outline: false, grid: true,
  layers: STRUCTURE_TYPES.filter((s) => s.on).map((s) => s.id),
  show: { spawn: true, strongholds: true, slime: false },
  highlight: [],
  theme: { source: '#5d9b3a', mode: 'system', variant: 'tonalSpot', contrast: 0, match: false },
};
function loadState() {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem('seedmap') || '{}') }; } catch { return { ...DEFAULTS }; }
}
const state = loadState();
state.theme = { ...DEFAULTS.theme, ...state.theme };
state.show = { ...DEFAULTS.show, ...state.show };
const save = () => localStorage.setItem('seedmap', JSON.stringify(state));

// URL hash wins over saved state, so shared links open exactly.
function readHash() {
  const h = new URLSearchParams(location.hash.slice(1));
  const out = {};
  if (h.has('seed')) out.seedText = h.get('seed');
  if (h.has('v')) { const v = VERSIONS.find((v) => v.name === h.get('v')); if (v) out.mc = v.mc; }
  if (h.has('dim')) out.dim = +h.get('dim') || 0;
  if (h.has('large')) out.large = h.get('large') === '1';
  if (h.has('y')) out.y = +h.get('y');
  const view = h.has('x') ? { x: +h.get('x') || 0, z: +h.get('z') || 0, zoom: +(h.get('zoom') ?? -1) } : null;
  return { out, view };
}

// ---------- app ----------
let pool, map, finder, loader;
let loaderHolds = 0;

const app = {
  state,
  biomes,
  worldParams: () => ({ mc: state.mc, flags: state.large ? 1 : 0 }),
  openSeed(seed) {
    $('#seed-input').value = seed;
    setSeedText(seed);
    if (isCompact()) closePanel();
  },
  loaderHold(on) { loaderHolds += on ? 1 : -1; updateLoader(); },
  pickBiome: (anchor, current, onlyDim) => pickBiome(anchor, current, onlyDim),
};

async function boot() {
  installSpringEasings();
  const { out, view } = readHash();
  Object.assign(state, out);
  applyTheme(state.theme);
  onSystemThemeChange(() => state.theme.mode === 'system' && applyTheme(state.theme) && map && (map.dirty = true));
  installRipples();
  installTooltips();
  bootShape();

  pool = new EnginePool();
  try {
    await Promise.all([
      pool.init(),
      document.fonts.load('24px "Material Symbols Rounded"'),
      document.fonts.load('24px "Material Symbols Rounded Fill"'),
    ]);
  } catch (e) {
    console.error(e);
    $('#boot').classList.add('error');
    $('#boot-sub').textContent = `The engine failed to start: ${e.message}. Serve this folder over HTTP (for example \`./serve.sh\`) rather than opening the file directly.`;
    return;
  }

  map = new SeedMap($('#map'), pool);
  loader = new LoadingIndicator($('#loader-path'), { size: 38, offset: 5 });
  pool.onActivity(() => updateLoader());

  buildWorldPanel();
  buildLayersPanel();
  buildStylePanel();
  buildToolbar();
  buildRail();
  new BottomSheet({ app: $('#app'), panel: $('#panel'), stage: $('#stage'), onDismiss: closePanel });
  finder = new Finder(app);
  paintShapes(document);

  map.addEventListener('hover', (e) => showHover(e.detail));
  map.addEventListener('view', (e) => onView(e.detail));
  map.addEventListener('select', (e) => onSelect(e.detail));
  map.addEventListener('spawn', (e) => onSpawn(e.detail));

  $('#seed-input').value = state.seedText;
  await setSeedText(state.seedText, { keepView: !!view });
  if (view) map.jumpTo(view.x, view.z, view.zoom);
  else map.jumpTo(0, 0, -1);

  window.addEventListener('hashchange', () => {
    const { out: o, view: v } = readHash();
    if (o.seedText != null && o.seedText !== state.seedText) { $('#seed-input').value = o.seedText; setSeedText(o.seedText); }
    if (v) map.flyTo(v.x, v.z, v.zoom);
  });
  installShortcuts();
  $('#boot').classList.add('done');
  $('#map').focus({ preventScroll: true });
}

function bootShape() {
  const p = $('#boot-path');
  const seq = ['cookie12', 'flower', 'sunny', 'clover4', 'cookie9'];
  let i = 0, t0 = performance.now();
  const tick = (now) => {
    if ($('#boot').classList.contains('done')) return;
    const t = (now - t0) / 700;
    if (t >= 1) { i++; t0 = now; }
    const k = Math.min(1, t);
    const e = 1 - Math.pow(1 - k, 3);
    p.setAttribute('d', toPath(morphPoints(seq[i % seq.length], seq[(i + 1) % seq.length], e), 96, (i * 72 + e * 72) % 360));
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

function updateLoader() {
  if (!loader) return;
  const busy = (map?.busy ?? 0) > 0 || loaderHolds > 0;
  $('#loader').classList.toggle('idle', !busy);
  busy ? loader.start() : loader.stop();
}

// ---------- seed ----------
let seedTimer = 0;
async function setSeedText(text, { keepView = false } = {}) {
  state.seedText = text;
  let seed = null;
  if (text.trim()) seed = await pool.run('seedText', { text }, { priority: -100 });
  if (seed == null) {
    // Empty box: Minecraft picks a random seed; so do we, and show it.
    seed = randomSeed();
    state.seedText = seed;
    $('#seed-input').value = seed;
  }
  state.seed = seed;
  $('#seed-resolved').textContent = seed !== text.trim() && text.trim() ? `= ${seed}` : '';
  applyWorld();
  if (!keepView) map.flyTo(0, 0, map.z);
}

function randomSeed() {
  const a = new Uint32Array(2);
  crypto.getRandomValues(a);
  return BigInt.asIntN(64, (BigInt(a[0]) << 32n) | BigInt(a[1])).toString();
}

function applyWorld() {
  const mask = new Uint8Array(256);
  for (const id of state.highlight) mask[id] = 1;
  const opts = (state.relief ? 1 : 0) | (state.outline ? 2 : 0) | (state.highlight.length ? 4 : 0);
  map.setWorld({
    mc: state.mc, flags: state.large ? 1 : 0, seed: state.seed, dim: state.dim, y: state.y, opts,
    mask: state.highlight.length ? mask : null, maskKey: state.highlight.join(','),
  });
  map.setLayers(state.layers);
  map.setShow({ grid: state.grid, ...state.show });
  $('#spawn-value').textContent = state.dim === 0 ? '…' : 'Overworld only';
  $('#stronghold-value').textContent = state.dim === 0 ? '…' : 'Overworld only';
  waitStrongholds();
  save();
  writeHash();
  updateLoader();
}

function waitStrongholds() {
  const gen = map.gen;
  const poll = () => {
    if (gen !== map.gen) return;
    if (map.strongholds) {
      const p = map.strongholds;
      let best = null, bd = Infinity;
      for (let i = 0; i < p.length; i += 2) { const d = Math.hypot(p[i], p[i + 1]); if (d < bd) { bd = d; best = [p[i], p[i + 1]]; } }
      $('#stronghold-value').textContent = best ? `${best[0]}, ${best[1]}` : 'None';
      $('#fact-stronghold').onclick = () => best && map.flyTo(best[0], best[1], Math.max(map.z, -1));
      return;
    }
    if (state.dim === 0) setTimeout(poll, 150);
  };
  poll();
}

function onSpawn(p) {
  $('#spawn-value').textContent = p ? `${p.x}, ${p.z}` : '—';
  if (p && state.theme.match) {
    pool.run('biomeAt', { mc: state.mc, flags: state.large ? 1 : 0, seed: state.seed, dim: 0, x: p.x, y: 63, z: p.z }).then((id) => {
      const b = biomes.get(id);
      if (b) { applyTheme({ ...state.theme, source: b.color }); map.dirty = true; }
    });
  }
}

let hashTimer = 0;
function writeHash() {
  clearTimeout(hashTimer);
  hashTimer = setTimeout(() => {
    const v = map.view();
    const h = new URLSearchParams({ seed: state.seedText, v: byMc.get(state.mc).name, dim: state.dim, x: v.x, z: v.z, zoom: v.zoom });
    if (state.large) h.set('large', '1');
    if (state.y !== 64) h.set('y', state.y);
    history.replaceState(null, '', '#' + h.toString());
  }, 300);
}

// ---------- map events ----------
function onView(v) {
  const ppb = 2 ** v.zoom;
  $('#zoom-readout').textContent = ppb >= 1 ? `${+ppb.toFixed(ppb < 4 ? 1 : 0)}×` : `1:${Math.round(1 / ppb)}`;
  writeHash();
  updateLoader();
  hidePopover();
}

let lastSwatch = -2;
if (matchMedia('(hover: none)').matches) $('#info-biome').textContent = 'Tap the map';
$('#info-chip').classList.add('is-blank');
function showHover(h) {
  if (!h) return;
  $('#info-chip').classList.remove('is-blank');
  const dims = { 0: '', '-1': ' · Nether', 1: ' · End' };
  const id = h.biome;
  const b = biomes.get(id);
  if (id !== lastSwatch) {
    $('#info-swatch').innerHTML = b ? shapeSvg(biomeShape(id), { size: 28, fill: b.color }) : '';
    lastSwatch = id;
  }
  const name = h.marker ? h.marker.type.name : b ? biomeName(id, state.mc) : 'Loading…';
  $('#info-biome').textContent = name;
  $('#info-coords').textContent = `X ${h.x}  Z ${h.z}  ·  chunk ${h.x >> 4}, ${h.z >> 4}${dims[state.dim] ?? ''}`;
  updateLoader();
}

function onSelect({ x, z, marker, sx, sy }) {
  hidePopover();
  if (!marker) return;
  const pop = $('#popover');
  const t = marker.type;
  const mx = marker.x + 8, mz = marker.z + 8;
  const tp = `/tp @s ${mx} ~ ${mz}`;
  const extra = t.key === 'stronghold' ? ` · #${marker.type.idx + 1}` : '';
  pop.innerHTML = '';
  pop.append(
    el('div', { class: 'pop-head' },
      el('span', { class: 'pop-shape', html: shapeSvg(t.shape, { size: 44, fill: t.color }) }, el('span', { class: 'icon' }, t.icon)),
      el('div', {}, el('div', { class: 'pop-title' }, t.name + extra), el('div', { class: 'pop-sub' }, `X ${mx}  Z ${mz}  ·  ${Math.round(Math.hypot(mx, mz))} blocks from 0, 0`))),
    el('div', { class: 'pop-actions' },
      el('button', { class: 'btn btn--tonal', onclick: () => { navigator.clipboard.writeText(tp); snackbar('Teleport command copied'); hidePopover(); } }, icon('terminal'), 'Copy /tp'),
      el('button', { class: 'btn btn--outlined', onclick: () => { navigator.clipboard.writeText(`${mx} ${mz}`); snackbar('Coordinates copied'); hidePopover(); } }, icon('content_copy'), 'X Z'),
      el('button', { class: 'icon-btn', 'aria-label': 'Close', onclick: hidePopover }, icon('close'))),
  );
  pop.hidden = false;
  pop.style.animation = 'none';
  void pop.offsetWidth;
  pop.style.animation = '';
  if (isCompact()) {
    // Phones: a card docked above the navigation bar (and any open sheet), full width.
    pop.classList.add('docked');
    pop.style.left = pop.style.top = pop.style.transformOrigin = '';
    return;
  }
  pop.classList.remove('docked');
  // offsetWidth/Height ignore the pop-in scale transform, so this is the popover's real size.
  const w = pop.offsetWidth, h = pop.offsetHeight;
  const stage = $('#stage');
  const gap = 14;
  // Centred above the cursor; flipped below when it would run under the top bar.
  const below = sy - h - gap < 76;
  const left = Math.max(8, Math.min(stage.clientWidth - w - 8, sx - w / 2));
  const top = below ? Math.min(stage.clientHeight - h - 8, sy + gap) : sy - h - gap;
  pop.style.left = left + 'px';
  pop.style.top = top + 'px';
  // Grow out of the cursor, even when the popover had to shift to stay on screen.
  pop.style.transformOrigin = `${sx - left}px ${below ? -gap : h + gap}px`;
  pop.classList.toggle('below', below);
}
function hidePopover() { $('#popover').hidden = true; }

// ---------- world panel ----------
function buildWorldPanel() {
  const vbtn = $('#version-btn');
  const setVersionLabel = () => {
    const v = byMc.get(state.mc);
    $('#version-label').textContent = versionLabel(v);
    $('#version-sub').textContent = versionSub(v) || 'Java Edition';
  };
  setVersionLabel();
  vbtn.addEventListener('click', async () => {
    const groups = [
      ['Calendar releases', (v) => v.name.startsWith('26')],
      ['1.18 – 1.21', (v) => /^1\.(18|19|20|21)/.test(v.name)],
      ['1.13 – 1.17', (v) => /^1\.(13|14|15|16|17)/.test(v.name)],
      ['Classic generation', (v) => /^(1\.\d$|1\.1[0-2]$|Beta)/.test(v.name)],
    ];
    const items = [];
    for (const [g, f] of groups) {
      items.push({ group: g });
      for (const v of [...VERSIONS].reverse().filter(f)) items.push({ label: versionLabel(v), sub: versionSub(v), value: v.mc, checked: v.mc === state.mc, icon: v.mc === state.mc ? 'check_circle' : 'deployed_code' });
    }
    const mc = await openMenu(vbtn, items);
    if (mc == null || mc === state.mc) return;
    state.mc = mc;
    setVersionLabel();
    refreshAvailability();
    applyWorld();
    snackbar(`Now showing ${versionLabel(byMc.get(mc))}`);
  });

  radioGroup('#dim-group', 'dim', (v) => {
    state.dim = +v;
    $('#large-row').classList.toggle('is-disabled', state.dim !== 0);
    applyWorld();
    renderBiomeList();
  }, String(state.dim));

  bindSwitch('#opt-large', state.large, (v) => { state.large = v; applyWorld(); });
  bindSwitch('#opt-relief', state.relief, (v) => { state.relief = v; applyWorld(); });
  bindSwitch('#opt-outline', state.outline, (v) => { state.outline = v; applyWorld(); });

  const ys = new Slider($('#y-slider'), { min: -64, max: 320, step: 8, value: state.y, format: (v) => `Y ${v}` });
  $('#y-value').textContent = `Y ${state.y}`;
  ys.addEventListener('input', (e) => ($('#y-value').textContent = `Y ${e.detail}`));
  ys.addEventListener('change', (e) => { state.y = e.detail; applyWorld(); });

  $('#fact-spawn').addEventListener('click', () => map.spawn && map.flyTo(map.spawn.x, map.spawn.z, Math.max(map.z, 0)));
}

function radioGroup(sel, attr, onChange, initial) {
  const g = $(sel);
  const btns = $$('[role="radio"]', g);
  const set = (v) => btns.forEach((b) => b.setAttribute('aria-checked', b.dataset[attr] === v ? 'true' : 'false'));
  if (initial != null) set(initial);
  btns.forEach((b) => b.addEventListener('click', () => { if (b.getAttribute('aria-checked') === 'true') return; set(b.dataset[attr]); onChange(b.dataset[attr]); }));
  return set;
}

function bindSwitch(sel, value, onChange) {
  const i = $(sel);
  i.checked = value;
  i.addEventListener('change', () => onChange(i.checked));
}

// ---------- layers panel ----------
function buildLayersPanel() {
  const sp = $('#special-chips');
  const specials = [
    ['spawn', SPECIAL.spawn.name, SPECIAL.spawn],
    ['strongholds', 'Strongholds', SPECIAL.stronghold],
    ['slime', 'Slime chunks', { shape: 'puffy', color: '#5cbf4a' }],
  ];
  for (const [k, name, s] of specials) {
    const c = chip(name, s.shape, s.color, state.show[k]);
    c.addEventListener('click', () => {
      state.show[k] = !state.show[k];
      c.setAttribute('aria-pressed', state.show[k]);
      map.setShow(state.show);
      if (k === 'slime' && state.show.slime && map.z < -1) snackbar('Zoom in to see slime chunks');
      save();
    });
    sp.append(c);
  }
  const host = $('#struct-chips');
  const dimName = { 0: 'Overworld', '-1': 'Nether', 1: 'End' };
  for (const st of STRUCTURE_TYPES) {
    const c = chip(st.name, st.shape, st.color, state.layers.includes(st.id));
    c.dataset.tip = `${dimName[st.dim]} · visible from 1:${st.maxBpp}`;
    c.addEventListener('click', () => {
      const on = !state.layers.includes(st.id);
      state.layers = on ? [...state.layers, st.id] : state.layers.filter((x) => x !== st.id);
      c.setAttribute('aria-pressed', on);
      map.setLayers(state.layers);
      save();
    });
    host.append(c);
  }
  $('#biome-search').addEventListener('input', renderBiomeList);
  $('#hl-clear').addEventListener('click', () => { state.highlight = []; renderBiomeList(); applyWorld(); });
  renderBiomeList();
}

function chip(label, shape, color, on) {
  return el('button', { class: 'chip', 'aria-pressed': on ? 'true' : 'false' },
    el('span', { class: 'chip-shape', html: shapeSvg(shape, { size: 18, fill: color }) }), label);
}

function renderBiomeList() {
  const q = $('#biome-search').value.trim().toLowerCase();
  const list = $('#biome-list');
  list.innerHTML = '';
  const rows = [...biomes.values()]
    .filter((b) => b.dim === state.dim)
    .filter((b) => !q || biomeName(b.num, state.mc).toLowerCase().includes(q))
    .sort((a, b) => biomeName(a.num, state.mc).localeCompare(biomeName(b.num, state.mc)));
  for (const b of rows) {
    const sel = state.highlight.includes(b.num);
    const r = el('button', { class: 'biome-row' + (available(state.mc, b.num) ? '' : ' unavailable'), role: 'option', 'aria-selected': sel ? 'true' : 'false' },
      el('span', { class: 'bshape', html: shapeSvg(biomeShape(b.num), { size: 22, fill: b.color }) }),
      el('span', { class: 'bname' }, biomeName(b.num, state.mc)),
      el('span', { class: 'icon bcheck' }, 'check'));
    if (!available(state.mc, b.num)) r.dataset.tip = 'Does not generate in this version';
    r.addEventListener('click', () => {
      const on = !state.highlight.includes(b.num);
      state.highlight = on ? [...state.highlight, b.num] : state.highlight.filter((x) => x !== b.num);
      r.setAttribute('aria-selected', on);
      applyWorld();
    });
    list.append(r);
  }
}

function refreshAvailability() { renderBiomeList(); }

async function pickBiome(anchor, current, onlyDim) {
  const items = [];
  for (const d of onlyDim == null ? [0, -1, 1] : [onlyDim]) {
    items.push({ group: { 0: 'Overworld', '-1': 'Nether', 1: 'The End' }[d] });
    const list = [...biomes.values()].filter((b) => b.dim === d && available(state.mc, b.num))
      .sort((a, b) => biomeName(a.num, state.mc).localeCompare(biomeName(b.num, state.mc)));
    for (const b of list) items.push({ label: biomeName(b.num, state.mc), value: b.num, checked: b.num === current, icon: 'circle' });
  }
  return openMenu(anchor, items, { width: 260 });
}

// ---------- style panel ----------
function buildStylePanel() {
  const t = state.theme;
  const reapply = () => { applyTheme(t); save(); map.dirty = true; renderSwatches(); };
  radioGroup('#mode-group', 'mode', (v) => { t.mode = v; reapply(); }, t.mode);
  radioGroup('#contrast-group', 'contrast', (v) => { t.contrast = +v; reapply(); }, String(t.contrast));
  bindSwitch('#opt-match', t.match, (v) => { t.match = v; if (!v) reapply(); else if (map.spawn) onSpawn(map.spawn); save(); });
  const vc = $('#variant-chips');
  for (const [k, v] of Object.entries(VARIANTS)) {
    const c = el('button', { class: 'chip', 'aria-pressed': t.variant === k ? 'true' : 'false' }, v.name);
    c.addEventListener('click', () => { t.variant = k; $$('.chip', vc).forEach((x) => x.setAttribute('aria-pressed', x === c)); reapply(); });
    vc.append(c);
  }
  const shapes = ['cookie9', 'clover4', 'sunny', 'flower', 'gem', 'cookie6', 'puffyDiamond', 'softBurst'];
  function renderSwatches() {
    const host = $('#swatches');
    host.innerHTML = '';
    SOURCE_SWATCHES.forEach((s, i) => {
      const b = el('button', { class: 'swatch', role: 'radio', 'aria-checked': s.hex === t.source ? 'true' : 'false', 'data-tip': s.name, 'aria-label': s.name, html: shapeSvg(shapes[i % shapes.length], { size: 44, fill: s.hex }) });
      b.addEventListener('click', () => { t.source = s.hex; t.match = false; $('#opt-match').checked = false; reapply(); });
      host.append(b);
    });
  }
  renderSwatches();
}

// ---------- toolbar ----------
function buildToolbar() {
  $('#tb-zoom-in').addEventListener('click', () => map.zoomBy(1));
  $('#tb-zoom-out').addEventListener('click', () => map.zoomBy(-1));
  $('#tb-spawn').addEventListener('click', () => {
    if (state.dim !== 0) { map.flyTo(0, 0, map.z); return; }
    map.spawn ? map.flyTo(map.spawn.x, map.spawn.z, Math.max(map.z, 0)) : snackbar('Still finding spawn…');
  });
  $('#tb-goto').addEventListener('click', openGoto);
  const grid = $('#tb-grid');
  grid.setAttribute('aria-pressed', state.grid);
  grid.addEventListener('click', () => { state.grid = !state.grid; grid.setAttribute('aria-pressed', state.grid); map.setShow({ grid: state.grid }); save(); });
  $('#tb-shot').addEventListener('click', async () => {
    const blob = await map.snapshot();
    const a = el('a', { href: URL.createObjectURL(blob), download: `seedmap-${state.seed}-${byMc.get(state.mc).name}.png` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    snackbar('Image saved');
  });
  $('#tb-share').addEventListener('click', () => { writeHash(); setTimeout(() => { navigator.clipboard.writeText(location.href); snackbar('Link copied'); }, 320); });
  const random = () => { const s = randomSeed(); $('#seed-input').value = s; setSeedText(s); };
  $('#tb-random').addEventListener('click', random);
  $('#fab-random').addEventListener('click', random);
  $('#seed-copy').addEventListener('click', () => { navigator.clipboard.writeText(state.seed); snackbar('Seed copied'); });
  const input = $('#seed-input');
  input.addEventListener('input', () => { clearTimeout(seedTimer); seedTimer = setTimeout(() => setSeedText(input.value), 350); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { clearTimeout(seedTimer); setSeedText(input.value); $('#map').focus(); } });
}

function openGoto() {
  const d = $('#goto-dialog');
  const v = map.view();
  $('#goto-x').value = v.x;
  $('#goto-z').value = v.z;
  d.showModal();
  $('#goto-x').select();
  const paste = (e) => {
    const nums = (e.clipboardData?.getData('text') ?? '').match(/-?\d+(\.\d+)?/g);
    if (nums && nums.length >= 2) {
      e.preventDefault();
      const [x, , z] = nums.length >= 3 ? nums : [nums[0], 0, nums[1]];
      $('#goto-x').value = Math.trunc(+x);
      $('#goto-z').value = Math.trunc(+z);
    }
  };
  d.addEventListener('paste', paste);
  d.addEventListener('close', () => {
    d.removeEventListener('paste', paste);
    if (d.returnValue === 'go') {
      const x = Math.trunc(+$('#goto-x').value || 0), z = Math.trunc(+$('#goto-z').value || 0);
      map.flyTo(x, z, Math.max(map.z, 0));
      map.setPins([{ x, z }]);
    }
  }, { once: true });
}

// ---------- rail ----------
function buildRail() {
  const appEl = $('#app');
  $$('.rail-item').forEach((item) => item.addEventListener('click', () => {
    const v = item.dataset.view;
    if (appEl.dataset.view === v && appEl.dataset.panel !== 'closed') { closePanel(); return; }
    appEl.dataset.panel = 'open';
    appEl.dataset.view = v;
    $$('.rail-item').forEach((i) => i.setAttribute('aria-selected', i === item ? 'true' : 'false'));
    for (const s of $$('.panel .view')) {
      const on = s.dataset.view === v;
      s.hidden = !on;
      if (on) { s.dataset.entering = ''; s.addEventListener('animationend', () => delete s.dataset.entering, { once: true }); }
    }
    paintShapes($('#panel'));
    $('#panel').scrollTop = 0;
  }));
  const toggle = $('#rail-toggle');
  toggle.addEventListener('click', () => {
    const exp = appEl.dataset.rail !== 'expanded';
    appEl.dataset.rail = exp ? 'expanded' : 'collapsed';
    toggle.setAttribute('aria-expanded', exp);
    toggle.querySelector('.icon').textContent = exp ? 'menu_open' : 'menu';
    toggle.dataset.tip = exp ? 'Collapse menu' : 'Expand menu';
  });
  if (isCompact()) closePanel();
}

function closePanel() {
  $('#app').dataset.panel = 'closed';
  if (isCompact()) $$('.rail-item').forEach((i) => i.setAttribute('aria-selected', 'false'));
}

// ---------- shortcuts ----------
function installShortcuts() {
  document.addEventListener('keydown', (e) => {
    if (e.target.closest('input, textarea, dialog') || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === '/') { e.preventDefault(); $('#seed-input').select(); }
    else if (e.key === 'g' || e.key === 'G') { e.preventDefault(); openGoto(); }
    else if (e.key === 'r' || e.key === 'R') { $('#tb-random').click(); }
    else if (e.key === 'Escape') hidePopover();
  });
}

boot();
