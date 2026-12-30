// Thin C ABI over cubiomes for the Blood engine (`engine/cubiomes.blood`).
//
// Every function is stateless from the caller's point of view; internally the
// shim caches one fully seeded Generator per dimension (and one SurfaceNoise),
// because seeding a 1.18+ generator costs far more than sampling a tile.
// WebAssembly runs one instance per Web Worker, so plain statics are safe.

#include "cubiomes/generator.h"
#include "cubiomes/finders.h"
#include <stdint.h>
#include <stddef.h>
#include <stdlib.h>
#include <string.h>

typedef struct {
    int valid;
    int mc;
    uint32_t flags;
    uint64_t seed;
    Generator g;
} GenSlot;

static GenSlot g_slots[3]; // nether, overworld, end
static SurfaceNoise g_sn;
static int g_sn_valid;
static int g_sn_mc;
static int g_sn_dim;
static uint64_t g_sn_seed;

static Generator *gen_for(int mc, uint32_t flags, int64_t seed, int dim)
{
    int idx = dim + 1;
    if (idx < 0 || idx > 2) return NULL;
    GenSlot *s = &g_slots[idx];
    uint64_t useed = (uint64_t) seed;
    if (s->valid && s->mc == mc && s->flags == flags && s->seed == useed)
        return &s->g;
    setupGenerator(&s->g, mc, flags);
    applySeed(&s->g, dim, useed);
    s->valid = 1;
    s->mc = mc;
    s->flags = flags;
    s->seed = useed;
    return &s->g;
}

static SurfaceNoise *surface_for(int mc, int dim, int64_t seed)
{
    uint64_t useed = (uint64_t) seed;
    if (g_sn_valid && g_sn_mc == mc && g_sn_dim == dim && g_sn_seed == useed)
        return &g_sn;
    initSurfaceNoise(&g_sn, dim, useed);
    g_sn_valid = 1;
    g_sn_mc = mc;
    g_sn_dim = dim;
    g_sn_seed = useed;
    return &g_sn;
}

int32_t sf_newest_mc(void) { return MC_NEWEST; }

// Biome ids for a w*h block of cells at `scale` (1, 4, 16, 64 or 256).
// x and z are in cells of that scale; y is a block height.
int32_t sf_gen(int32_t mc, uint32_t flags, int64_t seed, int32_t dim,
    int32_t scale, int32_t x, int32_t z, int32_t w, int32_t h, int32_t y,
    int32_t *out, size_t n)
{
    if (w <= 0 || h <= 0 || (size_t) w * (size_t) h > n) return -1;
    Generator *g = gen_for(mc, flags, seed, dim);
    if (!g) return -2;
    int ys = scale == 1 ? y : (y >> 2);
    Range r = { scale, x, z, w, h, ys, 1 };
    size_t need = getMinCacheSize(g, scale, w, 1, h);
    int *cache = (int *) malloc(need * sizeof(int));
    if (!cache) return -3;
    int err = genBiomes(g, cache, r);
    if (!err) memcpy(out, cache, (size_t) w * (size_t) h * sizeof(int));
    free(cache);
    return err ? -4 : 0;
}

// Block-scale relief: exact 1:1 biomes, with heights sampled on the 1:4 noise grid and
// interpolated bilinearly so slopes stay smooth when zoomed right in.
static int32_t relief_blocks(int32_t mc, uint32_t flags, int64_t seed,
    int32_t x, int32_t z, int32_t w, int32_t h, int32_t y,
    int32_t *out, size_t n, float *hts, size_t hn)
{
    if (sf_gen(mc, flags, seed, DIM_OVERWORLD, 1, x, z, w, h, y, out, n) != 0) return -1;
    if ((size_t) w * (size_t) h > hn) return -1;
    Generator *g = gen_for(mc, flags, seed, DIM_OVERWORLD);
    int gx = (x >> 2) - 1, gz = (z >> 2) - 1;
    int gw = ((x + w) >> 2) - gx + 2, gh = ((z + h) >> 2) - gz + 2;
    float *grid = (float *) malloc(sizeof(float) * (size_t) gw * (size_t) gh);
    if (!grid) return -3;
    int y4 = y >> 2;
    double yterm = (y4 * 4) / 128.0;
    for (int j = 0; j < gh; j++)
        for (int i = 0; i < gw; i++)
        {
            int64_t np[6];
            sampleBiomeNoise(&g->bn, np, gx + i, y4, gz + j, NULL, 0);
            grid[(size_t) j * gw + i] = (float) ((np[NP_DEPTH] / 10000.0 + yterm) * 10000.0 / 76.0);
        }
    for (int j = 0; j < h; j++)
    {
        double fz = (z + j + 0.5) / 4.0 - 0.5 - gz;
        int jz = (int) fz; double tz = fz - jz;
        for (int i = 0; i < w; i++)
        {
            double fx = (x + i + 0.5) / 4.0 - 0.5 - gx;
            int ix = (int) fx; double tx = fx - ix;
            const float *r0 = grid + (size_t) jz * gw + ix, *r1 = r0 + gw;
            double a = r0[0] + (r0[1] - r0[0]) * tx;
            double b = r1[0] + (r1[1] - r1[0]) * tx;
            hts[(size_t) j * w + i] = (float) (a + (b - a) * tz);
        }
    }
    free(grid);
    return 0;
}

// Biome ids plus an approximate surface height (blocks) per cell, in one
// noise pass. Only meaningful for the 1.18+ Overworld; returns 1 (no heights)
// for anything else after filling ids the normal way.
int32_t sf_gen_relief(int32_t mc, uint32_t flags, int64_t seed, int32_t dim,
    int32_t scale, int32_t x, int32_t z, int32_t w, int32_t h, int32_t y,
    int32_t *out, size_t n, float *hts, size_t hn)
{
    if (dim != DIM_OVERWORLD || mc < MC_1_18)
        return sf_gen(mc, flags, seed, dim, scale, x, z, w, h, y, out, n) == 0 ? 1 : -1;
    if (scale == 1)
        return relief_blocks(mc, flags, seed, x, z, w, h, y, out, n, hts, hn);
    if (w <= 0 || h <= 0 || (size_t) w * (size_t) h > n || (size_t) w * (size_t) h > hn)
        return -1;
    Generator *g = gen_for(mc, flags, seed, dim);
    if (!g) return -2;
    int step = scale / 4;
    int mid = step / 2;
    int opt = scale > 4;
    uint32_t sflags = opt ? SAMPLE_NO_SHIFT : 0;
    uint64_t dat = 0;
    int y4 = y >> 2;
    double yterm = (y4 * 4) / 128.0;
    for (int j = 0; j < h; j++)
    {
        int zj = (z + j) * step + mid;
        for (int i = 0; i < w; i++)
        {
            int xi = (x + i) * step + mid;
            int64_t np[6];
            int id = sampleBiomeNoise(&g->bn, np, xi, y4, zj, opt ? &dat : NULL, sflags);
            out[(size_t) j * w + i] = id;
            hts[(size_t) j * w + i] = (float) ((np[NP_DEPTH] / 10000.0 + yterm) * 10000.0 / 76.0);
        }
    }
    return 0;
}

// Biome at one block position.
int32_t sf_biome_at(int32_t mc, uint32_t flags, int64_t seed, int32_t dim,
    int32_t x, int32_t y, int32_t z)
{
    Generator *g = gen_for(mc, flags, seed, dim);
    if (!g) return -1;
    return getBiomeAt(g, 1, x, y, z);
}

// Structure placement config: out = [regionSize (chunks), chunkRange, dim].
// Returns 1 when the structure exists in `mc`.
int32_t sf_struct_config(int32_t stype, int32_t mc, int32_t *out, size_t n)
{
    StructureConfig sc;
    if (n < 3) return 0;
    if (!getStructureConfig(stype, mc, &sc)) return 0;
    out[0] = sc.regionSize;
    out[1] = sc.chunkRange;
    out[2] = sc.dim;
    return 1;
}

// Attempted structure position in region (rx, rz): out = [blockX, blockZ].
int32_t sf_struct_pos(int32_t stype, int32_t mc, int64_t seed,
    int32_t rx, int32_t rz, int32_t *out, size_t n)
{
    Pos p;
    if (n < 2) return 0;
    if (!getStructurePos(stype, mc, (uint64_t) seed, rx, rz, &p)) return 0;
    out[0] = p.x;
    out[1] = p.z;
    return 1;
}

// Whether a structure attempt at (x, z) actually generates (biome + terrain checks).
int32_t sf_viable(int32_t stype, int32_t mc, uint32_t flags, int64_t seed,
    int32_t x, int32_t z)
{
    StructureConfig sc;
    if (!getStructureConfig(stype, mc, &sc)) return 0;
    Generator *g = gen_for(mc, flags, seed, sc.dim);
    if (!g) return 0;
    if (!isViableStructurePos(stype, g, x, z, 0)) return 0;
    if (stype == End_City)
    {
        SurfaceNoise *sn = surface_for(mc, DIM_END, seed);
        if (!isViableEndCityTerrain(g, sn, x, z)) return 0;
    }
    else if (mc >= MC_1_18 && sc.dim == DIM_OVERWORLD)
    {
        if (!isViableStructureTerrain(stype, g, x, z)) return 0;
    }
    return 1;
}

// World spawn: out = [x, z]. `exact` != 0 runs the full search (slow), else estimates.
int32_t sf_spawn(int32_t mc, uint32_t flags, int64_t seed, int32_t exact,
    int32_t *out, size_t n)
{
    if (n < 2) return 0;
    Generator *g = gen_for(mc, flags, seed, DIM_OVERWORLD);
    if (!g) return 0;
    Pos p;
    if (exact) p = getSpawn(g);
    else { uint64_t rng; p = estimateSpawn(g, &rng); }
    out[0] = p.x;
    out[1] = p.z;
    return 1;
}

// Strongholds in generation order: out = [x0, z0, x1, z1, ...]. Returns the count.
int32_t sf_strongholds(int32_t mc, uint32_t flags, int64_t seed, int32_t max,
    int32_t *out, size_t n)
{
    if (mc < MC_1_0) return 0;
    Generator *g = gen_for(mc, flags, seed, DIM_OVERWORLD);
    if (!g) return 0;
    StrongholdIter sh;
    initFirstStronghold(&sh, mc, (uint64_t) seed);
    int count = 0;
    while (count < max && (size_t) (count * 2 + 1) < n)
    {
        int more = nextStronghold(&sh, g);
        out[count * 2] = sh.pos.x;
        out[count * 2 + 1] = sh.pos.z;
        count++;
        if (more <= 0) break;
    }
    return count;
}

// Whether `id` can generate at all in `mc` for the given dimension.
int32_t sf_biome_exists(int32_t mc, int32_t id)
{
    return isOverworld(mc, id) || getDimension(id) == DIM_NETHER || getDimension(id) == DIM_END;
}

#ifdef __wasm__
// Scratch buffers for the JS host (the wasip1 cdylib does not export blood_alloc).
__attribute__((export_name("sf_alloc"))) void *sf_alloc(size_t n) { return malloc(n); }
__attribute__((export_name("sf_free"))) void sf_free(void *p) { free(p); }
#endif
