# Seedmap

A Minecraft: Java Edition seed map and seed finder with a Material 3 Expressive interface. It
covers every world-generation version from Beta 1.7 to 26.4 (33 generator versions), in the
Overworld, the Nether and the End.

The engine is written in [Blood](https://github.com/anomalyco/blood) on top of
[cubiomes](https://github.com/Cubitect/cubiomes) (with
[26.x support by Fezumlix](https://github.com/Fezumlix/cubiomes/tree/mc-26.4)). It compiles to a
single WebAssembly module that runs in a pool of Web Workers. The site is fully static: there is
no server-side code, and seeds never leave the browser.

## Features

- **Biome map.** Pan, zoom with spring physics, fling, pinch, wheel and keyboard. Terrain relief
  for 1.18+ (slope shading, ocean depth, snow caps), optional biome borders, and a height slider
  for cave biomes (Ice Caves and Sulfur Caves in 26.4, Deep Dark, Lush and Dripstone Caves).
- **Structures.** Villages, outposts, temples, monuments, mansions, ancient cities, trail ruins,
  trial chambers, ruined portals, shipwrecks, Nether fortresses, bastions, End cities and more.
  Each one is checked for biome and terrain viability, not just grid position.
- **World spawn and strongholds**, slime chunks, a large-biomes toggle and text seeds (Java
  `String.hashCode`).
- **Seed finder.** Combine conditions: a structure near 0, 0, a biome present or absent within a
  radius, the spawn biome, or a slime chunk at a position. Searches random or sequential seeds,
  in parallel across all CPU cores.
- **Material 3 Expressive UI.** Dynamic colour from material-color-utilities (2025 spec, nine
  scheme variants, three contrast levels, optional "match the world" theming). Spring motion
  tokens, the MaterialShapes library with a morphing loading indicator, connected button groups, a
  floating toolbar and a navigation rail.
- **Phone layout.** A 64dp navigation bar and a draggable bottom sheet (closed, half, full; fling
  to snap). Menus open as swipe-to-dismiss sheets, structure details dock above the bar, the
  toolbar rides on top of the sheet, and safe areas are respected on notched phones.
- Shareable links (`#seed=…&v=…&dim=…&x=…&z=…&zoom=…`), PNG export, and `/tp` commands copied
  from markers.

## Running it

`web/` is the whole site, with a prebuilt `web/engine.wasm`. Serve it over HTTP, because Workers
and WebAssembly don't load from `file://`:

```sh
./serve.sh          # http://localhost:8080
./serve.sh 9000     # any other port
```

Any static host works the same way (GitHub Pages, Netlify, nginx and so on). No special headers
are needed.

### GitHub Pages

[`.github/workflows/pages.yml`](.github/workflows/pages.yml) does the whole job on every push to
`main`: it builds `web/engine.wasm`, runs the engine tests, checks the build against the reference
worlds, and publishes `web/` to the `gh-pages` branch. It pushes with the built-in `GITHUB_TOKEN`,
so no secrets or deploy keys are needed. Pull requests are built and checked but not published.

Setup, once: push the workflow, wait for the first run to finish (Actions tab), then go to
**Settings -> Pages -> Build and deployment**, set **Source** to *Deploy from a branch* and pick
**gh-pages**, folder **/ (root)**. The site is then at `https://<user>.github.io/<repo>/`.

## Building the engine

You need Blood 0.0.27 or later (`~/.blood/bin`), clang 16 or newer with the wasm32 target,
`wasm-ld` (lld) and a WASI libc sysroot. Binaryen's `wasm-opt` is optional.

```sh
# Void Linux
sudo xbps-install -S lld wasi-libc binaryen
# Debian / Ubuntu
sudo apt install lld wasi-libc binaryen
# Arch
sudo pacman -S lld wasi-libc binaryen

./build.sh                          # writes web/engine.wasm
```

Alternatively, point the build at an unpacked [wasi-sdk](https://github.com/WebAssembly/wasi-sdk)
release. Its `wasm-ld` and sysroot are used, while your system clang still does the compiling,
because the clang 23.1.6 in wasi-sdk 35 has a vectorizer bug:

```sh
WASI_SDK_PATH=/path/to/wasi-sdk-35.0-x86_64-linux ./build.sh
```

cubiomes is compiled with `-fwrapv -ffp-contract=off`, so the wasm build is bit-exact with native
builds. Biome tiles and all 128 stronghold positions were checked against a native build.

`node tools/check-engine.mjs` fingerprints what a build generates (488 checks: tiles in all three
dimensions, structures, strongholds, spawns and seed search, for versions from Beta 1.7 to 26.4)
and compares it with `tools/engine-reference.json`, recorded from that verified build. CI runs it
before publishing. After an intended change to generation, re-record with `--record`.

### Engine tests and native CLI

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood test      # Java RNG / hashCode / slime chunk tests (checked against the JDK) and engine tests
blood check && blood lint
blood run       # small native smoke test
```

## Layout

```
engine/            Blood sources
  cubiomes.blood     FFI service over native/shim.c
  world.blood        tile generation, structure scans
  render.blood       biome colouring, relief shading, borders, highlighting
  finder.blood       seed-search conditions and the search loop
  java.blood         java.util.Random, String.hashCode, slime chunks
  exports.blood      the WebAssembly exports (sm_*)
native/
  cubiomes/          vendored cubiomes (26.4 fork)
  shim.c             C ABI over cubiomes: generator cache, relief, viability checks
  wasm_libc.c        the few libm and stdio pieces wasi-libc lacks in this build
tools/gen_tables.c   generates web/js/data.js and engine/palette_table.blood
tools/check-engine.mjs  checks a wasm build against tools/engine-reference.json
web/               the static site
  js/engine*.js      worker pool and worker
  js/map.js          canvas map
  js/finder.js       seed finder
  js/theme.js        dynamic colour
  js/shapes.js       MaterialShapes
  js/spring.js       spring motion as CSS linear() easings
  css/               tokens, components, layout
```

## Credits

See [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md). In short: cubiomes © Cubitect (MIT), its
26.x fork © Fezumlix (MIT), musl math © Rich Felker et al. (MIT), material-color-utilities,
MaterialShapes and the M3 tokens © Google / AOSP (Apache-2.0), Google Sans Flex (OFL 1.1) and
Material Symbols (Apache-2.0).

Not an official Minecraft product. Not approved by or associated with Mojang or Microsoft.
