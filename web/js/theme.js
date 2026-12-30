// Dynamic colour: builds an M3 colour scheme from a source colour with Google's
// material-color-utilities (2025 spec, the colour system that ships with M3 Expressive) and writes
// every role to a --md-sys-color-* custom property.

import {
  Hct, argbFromHex, hexFromArgb, MaterialDynamicColors,
  SchemeTonalSpot, SchemeExpressive, SchemeVibrant, SchemeContent, SchemeFidelity,
  SchemeNeutral, SchemeMonochrome, SchemeRainbow, SchemeFruitSalad,
} from '../vendor/material-color-utilities.js';

export const VARIANTS = {
  tonalSpot: { name: 'Tonal spot', cls: SchemeTonalSpot },
  expressive: { name: 'Expressive', cls: SchemeExpressive },
  vibrant: { name: 'Vibrant', cls: SchemeVibrant },
  content: { name: 'Content', cls: SchemeContent },
  fidelity: { name: 'Fidelity', cls: SchemeFidelity },
  rainbow: { name: 'Rainbow', cls: SchemeRainbow },
  fruitSalad: { name: 'Fruit salad', cls: SchemeFruitSalad },
  neutral: { name: 'Neutral', cls: SchemeNeutral },
  monochrome: { name: 'Monochrome', cls: SchemeMonochrome },
};

const ROLES = [
  'primary', 'onPrimary', 'primaryContainer', 'onPrimaryContainer', 'inversePrimary',
  'primaryFixed', 'primaryFixedDim', 'onPrimaryFixed', 'onPrimaryFixedVariant',
  'secondary', 'onSecondary', 'secondaryContainer', 'onSecondaryContainer',
  'secondaryFixed', 'secondaryFixedDim', 'onSecondaryFixed', 'onSecondaryFixedVariant',
  'tertiary', 'onTertiary', 'tertiaryContainer', 'onTertiaryContainer',
  'tertiaryFixed', 'tertiaryFixedDim', 'onTertiaryFixed', 'onTertiaryFixedVariant',
  'error', 'onError', 'errorContainer', 'onErrorContainer',
  'background', 'onBackground', 'surface', 'onSurface', 'surfaceVariant', 'onSurfaceVariant',
  'surfaceDim', 'surfaceBright', 'surfaceContainerLowest', 'surfaceContainerLow', 'surfaceContainer',
  'surfaceContainerHigh', 'surfaceContainerHighest', 'inverseSurface', 'inverseOnSurface',
  'outline', 'outlineVariant', 'shadow', 'scrim', 'surfaceTint',
];

const kebab = (s) => s.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());

export const SOURCE_SWATCHES = [
  { name: 'Grass', hex: '#5d9b3a' },
  { name: 'Ocean', hex: '#2f6fb5' },
  { name: 'Cherry', hex: '#e58fb8' },
  { name: 'Amethyst', hex: '#8a5cc9' },
  { name: 'Badlands', hex: '#c9672c' },
  { name: 'Warped', hex: '#139b8a' },
  { name: 'Crimson', hex: '#b53a3a' },
  { name: 'Sand', hex: '#c8a54a' },
];

export function buildScheme({ source = '#5d9b3a', dark = false, variant = 'tonalSpot', contrast = 0 } = {}) {
  const Cls = (VARIANTS[variant] ?? VARIANTS.tonalSpot).cls;
  const hct = Hct.fromInt(argbFromHex(source));
  return new Cls(hct, dark, contrast, '2025');
}

export function schemeToVars(scheme) {
  const vars = {};
  for (const role of ROLES) {
    const dc = MaterialDynamicColors[role];
    if (!dc) continue;
    vars[`--md-sys-color-${kebab(role)}`] = hexFromArgb(dc.getArgb(scheme));
  }
  return vars;
}

let current = null;

/** Applies a theme to the document. `dark` may be 'system', true or false. */
export function applyTheme(opts) {
  const sysDark = matchMedia('(prefers-color-scheme: dark)').matches;
  const dark = opts.mode === 'system' || opts.mode == null ? sysDark : opts.mode === 'dark';
  const scheme = buildScheme({ ...opts, dark });
  const vars = schemeToVars(scheme);
  const root = document.documentElement;
  // Cross-fade the change instead of snapping (View Transitions where available).
  const write = () => {
    for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
    root.dataset.theme = dark ? 'dark' : 'light';
    root.style.colorScheme = dark ? 'dark' : 'light';
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = vars['--md-sys-color-surface-container'];
  };
  if (current && document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    document.startViewTransition(write);
  } else {
    write();
  }
  current = { ...opts, dark };
  return vars;
}

export function onSystemThemeChange(cb) {
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', cb);
}
