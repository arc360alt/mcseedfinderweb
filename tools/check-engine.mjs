// Fingerprints what web/engine.wasm generates (map tiles, structures, strongholds, spawns, seed
// search) across old and new versions and all three dimensions, and compares it with
// tools/engine-reference.json. The reference was recorded from a build checked against native
// cubiomes, so a match means this build generates the same worlds.
//
//   node tools/check-engine.mjs            compare (exit 1 on any difference)
//   node tools/check-engine.mjs --record   rewrite the reference from the current build

import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const REF = root + 'tools/engine-reference.json';
const bytes = readFileSync(root + 'web/engine.wasm');
const module = await WebAssembly.compile(bytes);

// Same import stand-ins as web/js/engine-worker.js.
const imports = {};
for (const imp of WebAssembly.Module.imports(module)) {
  if (imp.kind !== 'function') continue;
  imports[imp.module] ??= {};
  imports[imp.module][imp.name] = imp.name === 'proc_exit' ? (c) => { throw new Error('engine exited ' + c); } : () => 0;
}
const ex = (await WebAssembly.instantiate(module, imports)).exports;
ex.__wasm_call_ctors?.();

const alloc = (n) => { const p = ex.sf_alloc(n) >>> 0; if (!p) throw new Error('out of memory'); return p; };
const CELLS = 66 * 66;
const B = { ids: alloc(CELLS * 4), hts: alloc(CELLS * 4), rgba: alloc(64 * 64 * 4), out32: alloc(16384 * 4), out64: alloc(1024 * 8), crit: alloc(256), biome: alloc(129 * 129 * 4) };
const view = (T, p, n) => new T(ex.memory.buffer, p, n);
const sha = (u8) => createHash('sha256').update(u8).digest('hex').slice(0, 16);

const NEWEST = ex.sm_newest_mc();
// Beta 1.7, 1.7, 1.12, 1.16, 1.18, 1.20, 26.1, 26.4 (cubiomes MC_* numbers).
const VERSIONS = [1, 10, 15, 19, 22, 25, 30, NEWEST];
const SEEDS = [12345n, -4172144997902289642n, 0n];

const results = {};
for (const mc of VERSIONS) {
  for (const seed of SEEDS) {
    const k = `mc${mc}/seed${seed}`;
    for (const dim of [0, -1, 1]) {
      for (const [scale, opts] of [[4, 1], [16, 3], [1, 1]]) {
        const rc = ex.sm_tile(mc, 0, seed, dim, scale, -32, -32, 64, 64, 64, opts, 0, 0, B.ids, CELLS, B.hts, CELLS, B.rgba, 64 * 64 * 4);
        results[`${k}/tile/dim${dim}/s${scale}/o${opts}`] = rc < 0 ? `error ${rc}` : `${rc}:${sha(view(Uint8Array, B.rgba, 64 * 64 * 4))}`;
      }
    }
    const n = ex.sm_strongholds(mc, 0, seed, 128, B.out32, 256);
    results[`${k}/strongholds`] = `${n}:${sha(view(Uint8Array, B.out32, Math.max(0, n) * 8))}`;
    const ok = ex.sm_spawn(mc, 0, seed, 1, B.out32, 2);
    results[`${k}/spawn`] = ok ? view(Int32Array, B.out32, 2).join(',') : 'none';
    for (const stype of [1, 5, 8, 9, 11, 13, 18, 19, 20]) {
      const m = ex.sm_structures(stype, mc, 0, seed, -8, -8, 8, 8, 1, B.out32, 16384);
      results[`${k}/structures${stype}`] = `${m}:${sha(view(Uint8Array, B.out32, Math.max(0, m) * 8))}`;
    }
  }
  // Seed search: a village within 512 blocks of 0, 0, over 400 sequential seeds.
  view(Int32Array, B.crit, 8).set([1, 5, 0, 0, 512, 1, 0, 0]);
  const f = ex.sm_find(mc, 0, 1000n, 400, 0, B.crit, 8, B.out64, 1024, B.biome, 129 * 129) >>> 0;
  results[`mc${mc}/find`] = `${f}:${sha(view(Uint8Array, B.out64, f * 8))}`;
}

const digest = sha(Buffer.from(JSON.stringify(results)));
if (process.argv.includes('--record')) {
  writeFileSync(REF, JSON.stringify({ digest, results }, null, 2) + '\n');
  console.log(`recorded ${Object.keys(results).length} checks, digest ${digest}`);
} else {
  const ref = JSON.parse(readFileSync(REF, 'utf8'));
  const bad = Object.keys({ ...ref.results, ...results }).filter((k) => ref.results[k] !== results[k]);
  for (const k of bad) console.error(`MISMATCH ${k}: expected ${ref.results[k]}, got ${results[k]}`);
  if (bad.length) { console.error(`${bad.length} of ${Object.keys(ref.results).length} checks differ`); process.exit(1); }
  console.log(`engine OK: ${Object.keys(results).length} checks match the reference (digest ${digest})`);
}
