#!/bin/sh
# Builds web/engine.wasm from the Blood engine (engine/) and cubiomes (native/).
#
# Needs: blood (https://github.com/anomalyco/blood), clang 16+ with the wasm32 target,
# wasm-ld, and WASI libc headers. Any of these setups works:
#   * Void:    sudo xbps-install -S lld wasi-libc          (sysroot /usr/share/wasi-sysroot)
#   * Debian:  sudo apt install lld wasi-libc
#   * Arch:    sudo pacman -S lld wasi-libc
#   * macOS:   brew install llvm lld wasi-libc
#   * or set WASI_SDK_PATH to an unpacked wasi-sdk release (its wasm-ld and sysroot are used,
#     with your system clang compiling; wasi-sdk 35's clang 23.1.6 has a vectorizer bug).
# Optional: wasm-opt (binaryen) shrinks and speeds up the module further.
set -eu
cd "$(dirname "$0")"
PATH="$HOME/.blood/bin:$PATH"
OUT=web/engine.wasm
TOOLS=$(mktemp -d)
trap 'rm -rf "$TOOLS"' EXIT

find_sysroot() {
  for d in "${WASI_SYSROOT:-}" "${WASI_SDK_PATH:+$WASI_SDK_PATH/share/wasi-sysroot}" \
           /usr/share/wasi-sysroot /opt/wasi-sdk/share/wasi-sysroot /usr/local/share/wasi-sysroot \
           /opt/homebrew/share/wasi-sysroot; do
    [ -n "$d" ] && [ -d "$d/include" ] && { echo "$d"; return; }
  done
}
SYSROOT=$(find_sysroot || true)
[ -n "$SYSROOT" ] || { echo "error: no WASI sysroot found (install wasi-libc or set WASI_SDK_PATH)" >&2; exit 1; }

CLANG=${CLANG:-$(command -v clang || true)}
[ -n "$CLANG" ] || { echo "error: clang not found" >&2; exit 1; }

WASM_LD=${WASM_LD:-$(command -v wasm-ld || true)}
LDLIB=""
if [ -z "$WASM_LD" ] && [ -n "${WASI_SDK_PATH:-}" ]; then
  WASM_LD="$WASI_SDK_PATH/bin/wasm-ld"
  # wasi-sdk binaries link libtinfo.so.6; distros that fold it into libncurses need a shim.
  if ! "$WASM_LD" --version >/dev/null 2>&1; then
    for nc in /usr/lib/libncursesw.so.6 /usr/lib/libncurses.so.6 /usr/lib64/libncurses.so.6; do
      [ -e "$nc" ] && { ln -sf "$nc" "$TOOLS/libtinfo.so.6"; LDLIB="$TOOLS"; break; }
    done
  fi
fi
[ -n "$WASM_LD" ] || { echo "error: wasm-ld not found (install lld or set WASI_SDK_PATH)" >&2; exit 1; }

# Blood recognises a driver named `clang`; this one points it at the WASI headers.
printf '#!/bin/sh\nexec "%s" --sysroot="%s" "$@"\n' "$CLANG" "$SYSROOT" > "$TOOLS/clang"
printf '#!/bin/sh\n%sexec "%s" "$@"\n' "${LDLIB:+LD_LIBRARY_PATH=$LDLIB }" "$WASM_LD" > "$TOOLS/wasm-ld"
chmod +x "$TOOLS/clang" "$TOOLS/wasm-ld"

echo "blood:    $(blood --version)"
echo "clang:    $("$CLANG" --version | head -1)"
echo "sysroot:  $SYSROOT"

BLOOD_CC="$TOOLS/clang" BLOOD_WASM_LD="$TOOLS/wasm-ld" \
  blood build seedmap.exports.sm_root --emit cdylib --target wasm32-wasip1 -o "$OUT"

if command -v wasm-opt >/dev/null 2>&1; then
  wasm-opt -O3 --enable-simd --enable-bulk-memory --enable-nontrapping-float-to-int --enable-sign-ext --enable-mutable-globals "$OUT" -o "$OUT.opt" && mv "$OUT.opt" "$OUT"
  echo "wasm-opt: done"
fi
echo "built $OUT ($(wc -c < "$OUT") bytes)"
