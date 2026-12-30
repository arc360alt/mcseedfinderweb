// One instance of the Blood engine (engine.wasm) per worker. The main thread sends jobs; this
// worker calls the Blood `sm_*` exports and posts back results, with map tiles already turned into
// ImageBitmaps so the main thread only has to draw them.

let ex = null;
let failure = null;

const MAX_CELLS = 258 * 258;
const B = {}; // pointers to persistent scratch buffers in wasm memory
const SIZES = {
  ids: MAX_CELLS * 4,
  hts: MAX_CELLS * 4,
  rgba: 256 * 256 * 4,
  mask: 256,
  out32: 16384 * 4,
  out64: 1024 * 8,
  crit: 64 * 8 * 4,
  text: 4096,
  biome: 129 * 129 * 4,
};

function u8() { return new Uint8Array(ex.memory.buffer); }
function i32(ptr, n) { return new Int32Array(ex.memory.buffer, ptr, n); }
function i64(ptr, n) { return new BigInt64Array(ex.memory.buffer, ptr, n); }

function makeImports(module) {
  // cubiomes is linked against libc; anything left as an import (math or WASI calls when no
  // sysroot was linked) gets a safe stand-in here.
  const env = {};
  const math = {
    floor: Math.floor, ceil: Math.ceil, sqrt: Math.sqrt, sin: Math.sin, cos: Math.cos, tan: Math.tan,
    atan: Math.atan, atan2: Math.atan2, exp: Math.exp, log: Math.log, pow: Math.pow, fabs: Math.abs,
    floorf: Math.floor, ceilf: Math.ceil, sqrtf: (x) => Math.fround(Math.sqrt(x)), fabsf: Math.abs,
    sinf: (x) => Math.fround(Math.sin(x)), cosf: (x) => Math.fround(Math.cos(x)), round: Math.round,
    log2: Math.log2, fmod: (a, b) => a % b, hypot: Math.hypot,
  };
  const imports = {};
  for (const imp of WebAssembly.Module.imports(module)) {
    if (imp.kind !== 'function') continue;
    imports[imp.module] ??= {};
    imports[imp.module][imp.name] =
      math[imp.name] ??
      (imp.name === 'proc_exit' ? (c) => { throw new Error('engine exited ' + c); } : () => 0);
  }
  imports.env = { ...env, ...(imports.env || {}) };
  return imports;
}

async function init(module) {
  const inst = await WebAssembly.instantiate(module, makeImports(module));
  ex = inst.exports;
  ex.__wasm_call_ctors?.();
  for (const [k, n] of Object.entries(SIZES)) {
    const p = ex.sf_alloc(n) >>> 0;
    if (!p) throw new Error('out of memory allocating ' + k);
    B[k] = p;
  }
  return { newest: ex.sm_newest_mc() };
}

const seedOf = (s) => BigInt.asIntN(64, BigInt(s));

function writeMask(mask) {
  if (!mask) return 0;
  u8().set(mask.subarray(0, 256), B.mask);
  return 256;
}

const ops = {
  async tile({ mc, flags, seed, dim, scale, x, z, w, h, y, opts, mask }) {
    const maskLen = writeMask(mask);
    const cells = (w + 2) * (h + 2);
    const rc = ex.sm_tile(mc, flags, seedOf(seed), dim, scale, x, z, w, h, y, opts,
      maskLen ? B.mask : 0, maskLen, B.ids, cells, B.hts, cells, B.rgba, w * h * 4);
    if (rc < 0) throw new Error('tile failed: ' + rc);
    const pixels = new Uint8ClampedArray(ex.memory.buffer, B.rgba, w * h * 4).slice();
    // Biome ids of the inner cells (without the 1-cell border), as bytes for hover lookups.
    const grid = i32(B.ids, cells);
    const ids = new Uint8Array(w * h);
    for (let j = 0; j < h; j++) {
      const row = (j + 1) * (w + 2) + 1;
      for (let i = 0; i < w; i++) {
        const v = grid[row + i];
        ids[j * w + i] = v < 0 || v > 254 ? 255 : v;
      }
    }
    const bitmap = await createImageBitmap(new ImageData(pixels, w, h));
    return { result: { bitmap, ids, relief: rc === 0 }, transfer: [bitmap, ids.buffer] };
  },

  structures({ stype, mc, flags, seed, x0, z0, x1, z1, check, max = 8192 }) {
    const cap = Math.min(max, SIZES.out32 / 8) * 2;
    const n = ex.sm_structures(stype, mc, flags, seedOf(seed), x0, z0, x1, z1, check ? 1 : 0, B.out32, cap);
    const pts = i32(B.out32, n * 2).slice();
    return { result: pts, transfer: [pts.buffer] };
  },

  spawn({ mc, flags, seed, exact }) {
    const ok = ex.sm_spawn(mc, flags, seedOf(seed), exact ? 1 : 0, B.out32, 2);
    const p = i32(B.out32, 2);
    return { result: ok ? { x: p[0], z: p[1] } : null };
  },

  strongholds({ mc, flags, seed, max = 128 }) {
    const n = ex.sm_strongholds(mc, flags, seedOf(seed), max, B.out32, max * 2);
    const pts = i32(B.out32, Math.max(0, n) * 2).slice();
    return { result: pts, transfer: [pts.buffer] };
  },

  slime({ seed, cx, cz, w, h }) {
    const n = w * h;
    const rc = ex.sm_slime(seedOf(seed), cx, cz, w, h, B.out32, n);
    if (rc < 0) throw new Error('slime failed');
    const out = new Uint8Array(ex.memory.buffer, B.out32, n).slice();
    return { result: out, transfer: [out.buffer] };
  },

  biomeAt({ mc, flags, seed, dim, x, y, z }) {
    return { result: ex.sm_biome_at(mc, flags, seedOf(seed), dim, x, y, z) };
  },

  seedText({ text }) {
    const bytes = new TextEncoder().encode(text).subarray(0, SIZES.text);
    u8().set(bytes, B.text);
    const rc = ex.sm_seed_from_text(B.text, bytes.length, B.out64, 1);
    if (rc < 0) throw new Error('bad seed text');
    return { result: rc === 0 ? null : i64(B.out64, 1)[0].toString() };
  },

  find({ mc, flags, start, count, mode, crit }) {
    const c = Int32Array.from(crit);
    new Int32Array(ex.memory.buffer, B.crit, c.length).set(c);
    const cap = SIZES.out64 / 8;
    const t0 = performance.now();
    const n = ex.sm_find(mc, flags, seedOf(start), count, mode, B.crit, c.length, B.out64, cap, B.biome, SIZES.biome / 4) >>> 0;
    const seeds = Array.from(i64(B.out64, n), (v) => v.toString());
    return { result: { seeds, checked: count, ms: performance.now() - t0 } };
  },
};

self.onmessage = async ({ data }) => {
  const { id, op, args } = data;
  try {
    if (op === 'init') {
      const info = await init(args.module);
      self.postMessage({ id, ok: true, result: info });
      return;
    }
    if (failure) throw failure;
    if (!ex) throw new Error('engine not ready');
    const { result, transfer = [] } = await ops[op](args);
    self.postMessage({ id, ok: true, result }, transfer);
  } catch (e) {
    // A trap leaves the instance unusable (Blood latches it); report and let the pool replace us.
    const msg = String(e?.message ?? e);
    if (e instanceof WebAssembly.RuntimeError) failure = e;
    self.postMessage({ id, ok: false, error: msg, fatal: e instanceof WebAssembly.RuntimeError });
  }
};
