#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT_DIR="${SCRIPT_DIR}/model"

echo "=== Building FLake WebAssembly binary ==="

# Check for required tools
command -v lfortran >/dev/null 2>&1 || { echo "Error: lfortran is not installed or not in PATH"; exit 1; }
command -v llc >/dev/null 2>&1 || { echo "Error: llc (LLVM compiler) is not installed or not in PATH"; exit 1; }
command -v wasm-ld >/dev/null 2>&1 || { echo "Error: wasm-ld (LLVM WebAssembly linker) is not installed or not in PATH"; exit 1; }

# Compile in a scratch directory so no .mod/.o/.ll files land in any source tree.
BUILD_DIR="$(mktemp -d)"
trap 'rm -rf "${BUILD_DIR}"' EXIT

# Fortran sources: FLAKE_SRC_DIR if given (the meta-project passes its flake-lake-model/src),
# otherwise the exact commit flake.lock pins, downloaded from GitHub. flake.lock is the only pin
# of the model in this repository, so this builds the same sources as `nix build`.
if [ -n "${FLAKE_SRC_DIR:-}" ]; then
  SRC_DIR="${FLAKE_SRC_DIR}"
else
  read -r OWNER REPO REV < <(python3 - "${SCRIPT_DIR}/flake.lock" <<'PY'
import json, sys
locked = json.load(open(sys.argv[1]))["nodes"]["flake-lake-model"]["locked"]
print(locked["owner"], locked["repo"], locked["rev"])
PY
  )
  echo "Fetching ${OWNER}/${REPO}@${REV:0:7} (pinned in flake.lock)..."
  mkdir -p "${BUILD_DIR}/model-src"
  curl -fsSL "https://github.com/${OWNER}/${REPO}/archive/${REV}.tar.gz" \
    | tar -xz -C "${BUILD_DIR}/model-src" --strip-components=1
  SRC_DIR="${BUILD_DIR}/model-src/src"
fi
if [ ! -f "${SRC_DIR}/flake.f90" ]; then
  echo "Error: no FLake sources in ${SRC_DIR}" >&2
  exit 1
fi

cp "${SRC_DIR}"/*.f90 "${SRC_DIR}"/*.incf "${BUILD_DIR}/"
cd "${BUILD_DIR}"

# Keep this module list and the steps below in sync with the flake-wasm derivation in flake.nix.
echo "Step 1: Compiling Fortran 90 modules..."
for mod in data_parameters.f90 flake_derivedtypes.f90 flake_parameters.f90 flake_configure.f90 flake_albedo_ref.f90 flake_paramoptic_ref.f90 flake.f90 SfcFlx.f90; do
  echo "  -> Compiling ${mod}"
  lfortran -c "${mod}"
done

echo "Step 2: Generating LLVM IR for flake_interface..."
lfortran --show-llvm -c src_flake_interface_1D.f90 > flake.ll

echo "Step 3: Compiling LLVM IR to WebAssembly object file..."
llc -march=wasm32 -filetype=obj flake.ll -o flake.o

echo "Step 4: Linking WebAssembly binary..."
wasm-ld --no-entry --export-all --import-undefined flake.o -o "${OUT_DIR}/flake.wasm"
chmod 644 "${OUT_DIR}/flake.wasm"  # wasm-ld marks its output executable

echo "Step 5: Generating wasm-base64.js fallback..."
WASM_B64=$(base64 -w 0 "${OUT_DIR}/flake.wasm" 2>/dev/null || base64 "${OUT_DIR}/flake.wasm" | tr -d '\n')
cat << JS_EOF > "${OUT_DIR}/wasm-base64.js"
(typeof window !== "undefined" ? window : globalThis).FLAKE_WASM_BASE64 = "${WASM_B64}";
JS_EOF

echo "=== Build completed successfully! ==="
ls -lh "${OUT_DIR}/flake.wasm" "${OUT_DIR}/wasm-base64.js"
