# Third-party notices

Seedmap includes or is derived from the following work. Each is used under the license named
here; the full license texts ship next to the code they cover.

| Component | Where | License | Copyright |
|---|---|---|---|
| [cubiomes](https://github.com/Cubitect/cubiomes) | `native/cubiomes/` | MIT ([`native/cubiomes/LICENSE`](native/cubiomes/LICENSE)) | © 2020 Cubitect |
| [cubiomes 26.x fork](https://github.com/Fezumlix/cubiomes/tree/mc-26.4) (26.1–26.4 generation, new biomes; commit in `native/cubiomes/UPSTREAM_COMMIT`) | `native/cubiomes/` | MIT (same file) | © Fezumlix and contributors |
| [musl libc](https://musl.libc.org/) math: `__sin`, `__cos`, `__rem_pio2` (medium path), `round`, `scalbn` | `native/wasm_libc.c` | MIT | © 2005–2020 Rich Felker et al. |
| [material-color-utilities](https://github.com/material-foundation/material-color-utilities) 0.4.0 (bundled) | `web/vendor/material-color-utilities.js` | Apache-2.0 ([`web/vendor/material-color-utilities.LICENSE`](web/vendor/material-color-utilities.LICENSE)) | © 2021–2025 Google LLC |
| MaterialShapes from [AndroidX Compose Material 3](https://android.googlesource.com/platform/frameworks/support/+/refs/heads/androidx-main/compose/material3/) (shape vertex and rounding data, ported to JS) | `web/js/shapes.js` | Apache-2.0 | © 2024 The Android Open Source Project |
| M3 Expressive design tokens (motion springs, shape scale, component sizes) from [material-components-android](https://github.com/material-components/material-components-android) and the AndroidX Compose token files | `web/css/tokens.css`, `web/css/components.css`, `web/js/spring.js` | Apache-2.0 | © Google LLC / The Android Open Source Project |
| [Google Sans Flex](https://github.com/googlefonts/googlesans-flex) (latin and latin-ext subsets) | `web/fonts/google-sans-flex-*.woff2` | SIL OFL 1.1 ([`web/fonts/OFL.txt`](web/fonts/OFL.txt)) | © 2015 The Google Sans Flex Authors |
| [Material Symbols Rounded](https://github.com/google/material-design-icons) (subset) | `web/fonts/material-symbols-rounded*.woff2` | Apache-2.0 ([`web/fonts/material-symbols.LICENSE`](web/fonts/material-symbols.LICENSE)) | © Google LLC |

The biome colour table (`engine/palette_table.blood`, `web/js/data.js`) is generated from
cubiomes' `initBiomeColors` by `tools/gen_tables.c`.

Local change to the vendored cubiomes: in `native/cubiomes/util.c`, Dappled Forest's map colour is
autumn orange (`0xd8731c`) instead of green, to match the biome's orange foliage.

Minecraft is a trademark of Mojang Synergies AB. Seedmap is not an official Minecraft product
and is not approved by or associated with Mojang or Microsoft.
