// The M3 Expressive shape library, ported from androidx.compose.material3.MaterialShapes
// (Apache-2.0, Copyright 2024 The Android Open Source Project). Each shape is the same list of
// vertices and per-corner roundings Compose uses; corners are rounded with circular arcs (the
// Compose "smoothing" term is approximated) and the outline is resampled by arc length so any two
// shapes can be morphed point to point, as the loading indicator and shape-morphing controls do.

const R = (radius, smoothing = 0) => ({ radius, smoothing });
const U = R(0);
const P = (x, y, r = U) => ({ x, y, r });

const round15 = R(0.15), round20 = R(0.2), round30 = R(0.3), round50 = R(0.5), round100 = R(1);

function rotate(points, deg, cx = 0, cy = 0) {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return points.map((p) => ({ ...p, x: (p.x - cx) * c - (p.y - cy) * s + cx, y: (p.x - cx) * s + (p.y - cy) * c + cy }));
}
const scaleY = (points, k) => points.map((p) => ({ ...p, y: p.y * k }));

function doRepeat(points, reps, center, mirroring) {
  const out = [];
  if (mirroring) {
    const ang = points.map((p) => (Math.atan2(p.y - center.y, p.x - center.x) * 180) / Math.PI);
    const dist = points.map((p) => Math.hypot(p.x - center.x, p.y - center.y));
    const actual = reps * 2;
    const section = 360 / actual;
    for (let it = 0; it < actual; it++) {
      for (let index = 0; index < points.length; index++) {
        const i = it % 2 === 0 ? index : points.length - 1 - index;
        if (i > 0 || it % 2 === 0) {
          const a = ((section * it + (it % 2 === 0 ? ang[i] : section - ang[i] + 2 * ang[0])) * Math.PI) / 180;
          out.push(P(Math.cos(a) * dist[i] + center.x, Math.sin(a) * dist[i] + center.y, points[i].r));
        }
      }
    }
  } else {
    const np = points.length;
    for (let it = 0; it < np * reps; it++) {
      const [p] = rotate([points[it % np]], (Math.floor(it / np) * 360) / reps, center.x, center.y);
      out.push(P(p.x, p.y, points[it % np].r));
    }
  }
  return out;
}

const custom = (pnr, reps, mirroring = false, center = { x: 0.5, y: 0.5 }) => doRepeat(pnr, reps, center, mirroring);

function regular(n, rounding, radius = 1) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n;
    out.push(P(Math.cos(a) * radius, Math.sin(a) * radius, Array.isArray(rounding) ? rounding[i] : rounding));
  }
  return out;
}

function star(n, inner, rounding) {
  const out = [];
  for (let i = 0; i < n * 2; i++) {
    const a = (Math.PI * i) / n;
    const rr = i % 2 === 0 ? 1 : inner;
    out.push(P(Math.cos(a) * rr, Math.sin(a) * rr, rounding));
  }
  return out;
}

function rect(w, h, rounding) {
  const r = Array.isArray(rounding) ? rounding : [rounding, rounding, rounding, rounding];
  // Compose order: bottom-right, bottom-left, top-left, top-right.
  return [P(w / 2, h / 2, r[0]), P(-w / 2, h / 2, r[1]), P(-w / 2, -h / 2, r[2]), P(w / 2, -h / 2, r[3])];
}

const CIRCLE = Symbol('circle');

export const SHAPE_DEFS = {
  circle: () => CIRCLE,
  square: () => rect(1, 1, round30),
  slanted: () => custom([P(0.926, 0.970, R(0.189, 0.811)), P(-0.021, 0.967, R(0.187, 0.057))], 2),
  arch: () => rotate(regular(4, [round100, round100, round20, round20]), -135),
  fan: () => custom([P(1.004, 1.0, R(0.148, 0.417)), P(0, 1, R(0.151)), P(0, -0.003, R(0.148)), P(0.978, 0.02, R(0.803))], 1),
  arrow: () => custom([P(0.5, 0.892, R(0.313)), P(-0.216, 1.05, R(0.207)), P(0.499, -0.16, R(0.215, 1)), P(1.225, 1.06, R(0.211))], 1),
  semiCircle: () => rect(1.6, 1, [round20, round20, round100, round100]),
  oval: () => ({ circle: true, sy: 0.64, rot: -45 }),
  pill: () => custom([P(0.961, 0.039, R(0.426)), P(1.001, 0.428), P(1.0, 0.609, R(1))], 2, true),
  triangle: () => rotate(regular(3, round20), -90),
  diamond: () => custom([P(0.5, 1.096, R(0.151, 0.524)), P(0.04, 0.5, R(0.159))], 2),
  clamShell: () => custom([P(0.171, 0.841, R(0.159)), P(-0.02, 0.5, R(0.14)), P(0.17, 0.159, R(0.159))], 2),
  pentagon: () => custom([P(0.5, -0.009, R(0.172)), P(1.03, 0.365, R(0.164)), P(0.828, 0.97, R(0.169))], 1, true),
  gem: () => custom([P(0.499, 1.023, R(0.241, 0.778)), P(-0.005, 0.792, R(0.208)), P(0.073, 0.258, R(0.228)), P(0.433, 0, R(0.491))], 1, true),
  sunny: () => star(8, 0.8, round15),
  verySunny: () => custom([P(0.5, 1.08, R(0.085)), P(0.358, 0.843, R(0.085))], 8),
  cookie4: () => custom([P(1.237, 1.236, R(0.258)), P(0.5, 0.918, R(0.233))], 4),
  cookie6: () => custom([P(0.723, 0.884, R(0.394)), P(0.5, 1.099, R(0.398))], 6),
  cookie7: () => rotate(star(7, 0.75, round50), -90),
  cookie9: () => rotate(star(9, 0.8, round50), -90),
  cookie12: () => rotate(star(12, 0.8, round50), -90),
  ghostish: () => custom([P(0.5, 0, R(1)), P(1, 0, R(1)), P(1, 1.14, R(0.254, 0.106)), P(0.575, 0.906, R(0.253))], 1, true),
  clover4: () => custom([P(0.5, 0.074), P(0.725, -0.099, R(0.476))], 4, true),
  clover8: () => custom([P(0.5, 0.036), P(0.758, -0.101, R(0.209))], 8),
  burst: () => custom([P(0.5, -0.006, R(0.006)), P(0.592, 0.158, R(0.006))], 12),
  softBurst: () => custom([P(0.193, 0.277, R(0.053)), P(0.176, 0.055, R(0.053))], 10),
  boom: () => custom([P(0.457, 0.296, R(0.007)), P(0.5, -0.051, R(0.007))], 15),
  softBoom: () => custom([P(0.733, 0.454), P(0.839, 0.437, R(0.532)), P(0.949, 0.449, R(0.439, 1)), P(0.998, 0.478, R(0.174))], 16, true),
  flower: () => custom([P(0.37, 0.187), P(0.416, 0.049, R(0.381)), P(0.479, 0.001, R(0.095))], 8, true),
  puffy: () => scaleY(custom([P(0.5, 0.053), P(0.545, -0.04, R(0.405)), P(0.67, -0.035, R(0.426)), P(0.717, 0.066, R(0.574)), P(0.722, 0.128), P(0.777, 0.002, R(0.36)), P(0.914, 0.149, R(0.66)), P(0.926, 0.289, R(0.66)), P(0.881, 0.346), P(0.94, 0.344, R(0.126)), P(1.003, 0.437, R(0.255))], 2, true), 0.742),
  puffyDiamond: () => custom([P(0.87, 0.13, R(0.146)), P(0.818, 0.357), P(1, 0.332, R(0.853))], 4, true),
  pixelCircle: () => custom([P(0.5, 0), P(0.704, 0), P(0.704, 0.065), P(0.843, 0.065), P(0.843, 0.148), P(0.926, 0.148), P(0.926, 0.296), P(1, 0.296)], 2, true),
  bun: () => custom([P(0.796, 0.5), P(0.853, 0.518, R(1)), P(0.992, 0.631, R(1)), P(0.968, 1, R(1))], 2, true),
  heart: () => custom([P(0.5, 0.268, R(0.016)), P(0.792, -0.066, R(0.958)), P(1.064, 0.276, R(1)), P(0.501, 0.946, R(0.129))], 1, true),
};

// Points along a rounded polygon outline (dense polyline).
function outline(verts) {
  const n = verts.length;
  const out = [];
  const cuts = [];
  for (let i = 0; i < n; i++) {
    const p = verts[i], a = verts[(i - 1 + n) % n], b = verts[(i + 1) % n];
    const v1x = a.x - p.x, v1y = a.y - p.y, v2x = b.x - p.x, v2y = b.y - p.y;
    const l1 = Math.hypot(v1x, v1y), l2 = Math.hypot(v2x, v2y);
    const cos = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (l1 * l2)));
    const theta = Math.acos(cos);
    const r = p.r.radius;
    // Distance from the vertex where the arc meets each edge. Smoothing extends it.
    const d = r > 0 && theta > 1e-3 ? (r / Math.tan(theta / 2)) * (1 + 0.5 * (p.r.smoothing || 0)) : 0;
    cuts.push({ d, theta, l1, l2, v1x: v1x / l1, v1y: v1y / l1, v2x: v2x / l2, v2y: v2y / l2 });
  }
  // Scale cuts down when the two corners sharing an edge overlap.
  const scale = new Array(n).fill(1);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const edge = cuts[i].l2;
    const need = cuts[i].d + cuts[j].d;
    if (need > edge && need > 0) {
      const k = edge / need;
      scale[i] = Math.min(scale[i], k);
      scale[j] = Math.min(scale[j], k);
    }
  }
  for (let i = 0; i < n; i++) {
    const p = verts[i], c = cuts[i];
    const d = c.d * scale[i];
    if (d <= 1e-6) { out.push([p.x, p.y]); continue; }
    const sx = p.x + c.v1x * d, sy = p.y + c.v1y * d;
    const ex = p.x + c.v2x * d, ey = p.y + c.v2y * d;
    // Quadratic-ish arc through the corner: sample a cubic with tangent handles.
    const k = 0.5523 * (d / Math.max(d, 1e-9)) * (Math.PI - c.theta) / (Math.PI / 2);
    const h = Math.min(0.9, k) * d;
    const c1x = sx - c.v1x * h, c1y = sy - c.v1y * h;
    const c2x = ex - c.v2x * h, c2y = ey - c.v2y * h;
    const steps = 10;
    for (let s = 0; s <= steps; s++) {
      const t = s / steps, u = 1 - t;
      out.push([
        u * u * u * sx + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * ex,
        u * u * u * sy + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * ey,
      ]);
    }
  }
  return out;
}

function resample(poly, count) {
  const segs = [];
  let total = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    segs.push(l);
    total += l;
  }
  const out = [];
  let seg = 0, acc = 0;
  for (let k = 0; k < count; k++) {
    const target = (k / count) * total;
    while (acc + segs[seg] < target && seg < segs.length - 1) { acc += segs[seg]; seg++; }
    const a = poly[seg], b = poly[(seg + 1) % poly.length];
    const t = segs[seg] > 0 ? (target - acc) / segs[seg] : 0;
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return out;
}

// Fit into the unit square, centred, keeping the aspect ratio (Compose `normalized()`).
function normalize(pts) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of pts) { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); }
  const s = Math.max(maxX - minX, maxY - minY);
  const ox = (s - (maxX - minX)) / 2 - minX, oy = (s - (maxY - minY)) / 2 - minY;
  return pts.map(([x, y]) => [(x + ox) / s, (y + oy) / s]);
}

// Start each outline at its point closest to 12 o'clock and run clockwise, so morphs between
// shapes pair up sensibly.
function orient(pts) {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    area += a[0] * b[1] - b[0] * a[1];
  }
  if (area < 0) pts = pts.slice().reverse();
  let best = 0, bestD = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const ang = Math.atan2(pts[i][1] - 0.5, pts[i][0] - 0.5) + Math.PI / 2;
    const d = Math.abs(Math.atan2(Math.sin(ang), Math.cos(ang)));
    if (d < bestD) { bestD = d; best = i; }
  }
  return pts.slice(best).concat(pts.slice(0, best));
}

const N = 144;
const cache = new Map();

/** Unit-square outline of a named shape as N points. */
export function shapePoints(name) {
  if (cache.has(name)) return cache.get(name);
  const def = SHAPE_DEFS[name]();
  let pts;
  if (def === CIRCLE || def.circle) {
    pts = [];
    const sy = def.sy ?? 1;
    const rot = ((def.rot ?? 0) * Math.PI) / 180;
    for (let i = 0; i < N; i++) {
      const a = (2 * Math.PI * i) / N;
      const x = Math.cos(a), y = Math.sin(a) * sy;
      pts.push([x * Math.cos(rot) - y * Math.sin(rot), x * Math.sin(rot) + y * Math.cos(rot)]);
    }
  } else {
    pts = resample(outline(def), N);
  }
  pts = orient(normalize(pts));
  cache.set(name, pts);
  return pts;
}

/** Best rotation of b's starting index to match a (minimal squared distance). */
const alignCache = new Map();
function alignment(a, nameA, b, nameB) {
  const key = nameA + '>' + nameB;
  if (alignCache.has(key)) return alignCache.get(key);
  let best = 0, bestD = Infinity;
  for (let off = 0; off < N; off += 2) {
    let d = 0;
    for (let i = 0; i < N; i += 3) {
      const p = a[i], q = b[(i + off) % N];
      d += (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2;
    }
    if (d < bestD) { bestD = d; best = off; }
  }
  alignCache.set(key, best);
  return best;
}

/** Interpolated outline between two shapes, t in [0, 1] (may overshoot with springs). */
export function morphPoints(from, to, t) {
  const a = shapePoints(from), b = shapePoints(to);
  const off = alignment(a, from, b, to);
  const out = new Array(N);
  for (let i = 0; i < N; i++) {
    const p = a[i], q = b[(i + off) % N];
    out[i] = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
  }
  return out;
}

/** SVG path data for points scaled to `size`, with optional rotation (degrees) about the centre. */
export function toPath(pts, size = 1, rotateDeg = 0, ox = 0, oy = 0) {
  const a = (rotateDeg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  let d = '';
  for (let i = 0; i < pts.length; i++) {
    const x = pts[i][0] - 0.5, y = pts[i][1] - 0.5;
    const X = (x * c - y * s + 0.5) * size + ox, Y = (x * s + y * c + 0.5) * size + oy;
    d += (i ? 'L' : 'M') + X.toFixed(2) + ' ' + Y.toFixed(2);
  }
  return d + 'Z';
}

export function shapePath(name, size = 1, rotateDeg = 0, ox = 0, oy = 0) {
  return toPath(shapePoints(name), size, rotateDeg, ox, oy);
}

/** Inline SVG element string for a static shape (for swatches, markers, avatars). */
export function shapeSvg(name, { size = 24, fill = 'currentColor', rotate = 0, cls = '' } = {}) {
  return `<svg class="${cls}" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true"><path d="${shapePath(name, size, rotate)}" fill="${fill}"/></svg>`;
}

/** The indeterminate loading-indicator sequence (LoadingIndicatorDefaults.IndeterminateIndicatorPolygons). */
export const LOADING_SEQUENCE = ['softBurst', 'cookie9', 'pentagon', 'pill', 'sunny', 'cookie4', 'oval'];
