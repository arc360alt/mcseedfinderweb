// The few libc functions cubiomes needs that the Blood WebAssembly runtime does not provide
// (it already supplies malloc, free, memcpy, memset and friends). Only compiled into wasm
// builds; native builds use the system libc.
//
// sin/cos and their kernels are from musl libc (MIT, Copyright 2005-2020 Rich Felker et al.),
// which in turn derive from FreeBSD's msun / Sun's fdlibm, the same lineage as Java's
// StrictMath. Stronghold placement relies on them.

#ifdef __wasm__

#include <stdint.h>
#include <stdio.h>
#include <stdarg.h>

#define EPS 2.22044604925031308085e-16

typedef union { double f; uint64_t i; } dbits;
#define GET_HIGH_WORD(hi, d) do { dbits __u; __u.f = (d); (hi) = (uint32_t) (__u.i >> 32); } while (0)
#define GET_LOW_WORD(lo, d) do { dbits __u; __u.f = (d); (lo) = (uint32_t) __u.i; } while (0)

// ---- __sin / __cos kernels (musl src/math/__sin.c, __cos.c) ----
static const double
S1 = -1.66666666666666324348e-01, S2 = 8.33333333332248946124e-03,
S3 = -1.98412698298579493134e-04, S4 = 2.75573137070700676789e-06,
S5 = -2.50507602534068634195e-08, S6 = 1.58969099521155010221e-10;

static double k_sin(double x, double y, int iy)
{
    double z = x * x, w = z * z;
    double r = S2 + z * (S3 + z * S4) + z * w * (S5 + z * S6);
    double v = z * x;
    if (iy == 0) return x + v * (S1 + z * r);
    return x - ((z * (0.5 * y - v * r) - y) - v * S1);
}

static const double
C1 = 4.16666666666666019037e-02, C2 = -1.38888888888741095749e-03,
C3 = 2.48015872894767294178e-05, C4 = -2.75573143513906633035e-07,
C5 = 2.08757232129817482790e-09, C6 = -1.13596475577881948265e-11;

static double k_cos(double x, double y)
{
    double z = x * x, w = z * z;
    double r = z * (C1 + z * (C2 + z * C3)) + w * w * (C4 + z * (C5 + z * C6));
    double hz = 0.5 * z;
    double ww = 1.0 - hz;
    return ww + (((1.0 - ww) - hz) + (z * r - x * y));
}

// ---- __rem_pio2 (musl src/math/__rem_pio2.c, medium-size path) ----
static const double
toint = 1.5 / EPS,
pio4 = 0x1.921fb54442d18p-1,
invpio2 = 6.36619772367581382433e-01,
pio2_1 = 1.57079632673412561417e+00, pio2_1t = 6.07710050650619224932e-11,
pio2_2 = 6.07710050630396597660e-11, pio2_2t = 2.02226624879595063154e-21,
pio2_3 = 2.02226624871116645580e-21, pio2_3t = 8.47842766036889956997e-32;

static int rem_pio2(double x, double *y)
{
    dbits u = { x };
    double w, t, r, fn;
    uint32_t ix = (uint32_t) (u.i >> 32) & 0x7fffffff;
    int n;
    // The Cody-Waite medium path, exact for |x| < 2^20 * (pi/2). cubiomes only takes sin/cos of
    // stronghold ring angles (< 2 pi plus a few steps), so musl's huge-argument path is left out.
    {
        fn = (x * invpio2 + toint) - toint;
        n = (int32_t) fn;
        r = x - fn * pio2_1;
        w = fn * pio2_1t;
        if (r - w < -pio4) { n--; fn--; r = x - fn * pio2_1; w = fn * pio2_1t; }
        else if (r - w > pio4) { n++; fn++; r = x - fn * pio2_1; w = fn * pio2_1t; }
        y[0] = r - w;
        u.f = y[0];
        uint32_t ey = (uint32_t) (u.i >> 52) & 0x7ff;
        int ex = (int) (ix >> 20);
        if (ex - (int) ey > 16) {
            t = r;
            w = fn * pio2_2;
            r = t - w;
            w = fn * pio2_2t - ((t - r) - w);
            y[0] = r - w;
            u.f = y[0];
            ey = (uint32_t) (u.i >> 52) & 0x7ff;
            if (ex - (int) ey > 49) {
                t = r;
                w = fn * pio2_3;
                r = t - w;
                w = fn * pio2_3t - ((t - r) - w);
                y[0] = r - w;
            }
        }
        y[1] = (r - y[0]) - w;
        return n;
    }
}

double sin(double x)
{
    double y[2];
    uint32_t ix;
    GET_HIGH_WORD(ix, x);
    ix &= 0x7fffffff;
    if (ix <= 0x3fe921fb) {
        if (ix < 0x3e500000) return x;
        return k_sin(x, 0.0, 0);
    }
    if (ix >= 0x7ff00000) return x - x;
    int n = rem_pio2(x, y);
    switch (n & 3) {
    case 0: return k_sin(y[0], y[1], 1);
    case 1: return k_cos(y[0], y[1]);
    case 2: return -k_sin(y[0], y[1], 1);
    default: return -k_cos(y[0], y[1]);
    }
}

double cos(double x)
{
    double y[2];
    uint32_t ix;
    GET_HIGH_WORD(ix, x);
    ix &= 0x7fffffff;
    if (ix <= 0x3fe921fb) {
        if (ix < 0x3e46a09e) return 1.0;
        return k_cos(x, 0);
    }
    if (ix >= 0x7ff00000) return x - x;
    int n = rem_pio2(x, y);
    switch (n & 3) {
    case 0: return k_cos(y[0], y[1]);
    case 1: return -k_sin(y[0], y[1], 1);
    case 2: return -k_cos(y[0], y[1]);
    default: return k_sin(y[0], y[1], 1);
    }
}

double round(double x)
{
    // musl src/math/round.c
    static const double toint_r = 1 / EPS;
    dbits u = { x };
    int e = (int) (u.i >> 52 & 0x7ff);
    double y;
    if (e >= 0x3ff + 52) return x;
    if (u.i >> 63) x = -x;
    if (e < 0x3ff - 1) return 0 * u.f;
    y = x + toint_r - toint_r - x;
    if (y > 0.5) y = y + x - 1;
    else if (y <= -0.5) y = y + x + 1;
    else y = y + x;
    if (u.i >> 63) y = -y;
    return y;
}

double ldexp(double x, int n)
{
    // musl src/math/scalbn.c
    dbits u;
    double y = x;
    if (n > 1023) {
        y *= 0x1p1023; n -= 1023;
        if (n > 1023) { y *= 0x1p1023; n -= 1023; if (n > 1023) n = 1023; }
    } else if (n < -1022) {
        y *= 0x1p-1022 * 0x1p53; n += 1022 - 53;
        if (n < -1022) { y *= 0x1p-1022 * 0x1p53; n += 1022 - 53; if (n < -1022) n = -1022; }
    }
    u.i = (uint64_t) (0x3ff + n) << 52;
    return y * u.f;
}

// cubiomes only prints on programmer errors; there is no console to print to.
FILE *const stderr = 0;
int puts(const char *s) { (void) s; return 0; }
int fprintf(FILE *f, const char *fmt, ...) { (void) f; (void) fmt; return 0; }
_Noreturn void exit(int code) { (void) code; __builtin_trap(); }

#endif
