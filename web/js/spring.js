// M3 Expressive motion physics.
//
// Material 3 Expressive replaces easing curves + durations with springs described by a damping
// ratio and a stiffness. The values below are the published expressive tokens (see
// css/tokens.css). Two uses:
//  1. `installSpringEasings()` samples each spring into a CSS `linear()` easing and a settle
//     duration, so plain CSS transitions move with true spring physics (overshoot included).
//  2. `Spring` animates a value from JS with velocity carried across retargets (map zoom, sheets,
//     shape morphs).

export const SPRINGS = {
  'fast-spatial': { damping: 0.6, stiffness: 800 },
  'default-spatial': { damping: 0.8, stiffness: 380 },
  'slow-spatial': { damping: 0.8, stiffness: 200 },
  'fast-effects': { damping: 1, stiffness: 3800 },
  'default-effects': { damping: 1, stiffness: 1600 },
  'slow-effects': { damping: 1, stiffness: 800 },
};

/** Position (0 -> 1) of a unit-mass spring released from rest at 0 toward 1, at time t (s). */
export function springPosition(damping, stiffness, t) {
  const w0 = Math.sqrt(stiffness);
  if (damping < 1) {
    const wd = w0 * Math.sqrt(1 - damping * damping);
    const e = Math.exp(-damping * w0 * t);
    return 1 - e * (Math.cos(wd * t) + ((damping * w0) / wd) * Math.sin(wd * t));
  }
  if (damping === 1) {
    return 1 - Math.exp(-w0 * t) * (1 + w0 * t);
  }
  const s = Math.sqrt(damping * damping - 1);
  const r1 = -w0 * (damping - s);
  const r2 = -w0 * (damping + s);
  const c2 = r1 / (r1 - r2);
  const c1 = 1 - c2;
  return 1 - (c1 * Math.exp(r1 * t) + c2 * Math.exp(r2 * t));
}

/** Time (s) until the spring stays within `eps` of rest. */
export function settleTime(damping, stiffness, eps = 0.001) {
  const dt = 1 / 600;
  let last = 0;
  for (let t = 0; t < 3; t += dt) {
    if (Math.abs(springPosition(damping, stiffness, t) - 1) > eps) last = t;
  }
  return last + dt;
}

/** CSS `linear()` easing and duration (ms) for a spring. */
export function springEasing(damping, stiffness, samples = 40) {
  const T = settleTime(damping, stiffness);
  const pts = [];
  for (let i = 0; i <= samples; i++) {
    const t = (i / samples) * T;
    const v = i === samples ? 1 : springPosition(damping, stiffness, t);
    pts.push(+v.toFixed(4));
  }
  return { easing: `linear(${pts.join(', ')})`, duration: Math.round(T * 1000) };
}

export function installSpringEasings(root = document.documentElement) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  for (const [name, { damping, stiffness }] of Object.entries(SPRINGS)) {
    const { easing, duration } = springEasing(damping, stiffness);
    root.style.setProperty(`--md-spring-${name}`, easing);
    root.style.setProperty(`--md-spring-${name}-duration`, reduce ? '1ms' : `${duration}ms`);
  }
}

/**
 * A JS-driven spring. Retargeting keeps the current velocity, which is what makes interrupted
 * expressive motion feel continuous.
 */
export class Spring {
  constructor(value = 0, { damping = 0.8, stiffness = 380, onUpdate = null, onRest = null, precision = 0.001 } = {}) {
    this.value = value;
    this.target = value;
    this.velocity = 0;
    this.damping = damping;
    this.stiffness = stiffness;
    this.onUpdate = onUpdate;
    this.onRest = onRest;
    this.precision = precision;
    this._raf = 0;
    this._last = 0;
  }

  static token(name, value, opts = {}) {
    return new Spring(value, { ...SPRINGS[name], ...opts });
  }

  set(value) {
    this.value = this.target = value;
    this.velocity = 0;
    this._stop();
    this.onUpdate?.(value);
  }

  to(target) {
    this.target = target;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return this.set(target);
    if (!this._raf) {
      this._last = performance.now();
      this._raf = requestAnimationFrame((t) => this._tick(t));
    }
  }

  _stop() {
    if (this._raf) cancelAnimationFrame(this._raf);
    this._raf = 0;
  }

  _tick(now) {
    let dt = Math.min((now - this._last) / 1000, 1 / 20);
    this._last = now;
    const c = 2 * this.damping * Math.sqrt(this.stiffness);
    // Semi-implicit Euler in small sub-steps keeps stiff springs stable at any frame rate.
    const steps = Math.max(1, Math.ceil(dt / (1 / 480)));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      const a = -this.stiffness * (this.value - this.target) - c * this.velocity;
      this.velocity += a * h;
      this.value += this.velocity * h;
    }
    const scale = Math.max(1, Math.abs(this.target));
    if (Math.abs(this.value - this.target) < this.precision * scale && Math.abs(this.velocity) < this.precision * 10 * scale) {
      this.value = this.target;
      this.velocity = 0;
      this._raf = 0;
      this.onUpdate?.(this.value);
      this.onRest?.(this.value);
      return;
    }
    this.onUpdate?.(this.value);
    this._raf = requestAnimationFrame((t) => this._tick(t));
  }
}
