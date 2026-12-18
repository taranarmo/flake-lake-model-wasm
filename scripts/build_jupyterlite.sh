#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
RAW_OUT_DIR="${1:-${ROOT_DIR}/_jupyterlite}"
OUT_DIR="$(python3 -c 'import os, sys; print(os.path.abspath(sys.argv[1]))' "${RAW_OUT_DIR}")"

echo "=== Building FLake JupyterLite Lab into ${OUT_DIR} ==="

if ! command -v micromamba >/dev/null 2>&1; then
  echo "Error: 'micromamba' is required to resolve emscripten-forge-4x WebAssembly kernels." >&2
  echo "Enter 'nix develop' or run 'nix shell nixpkgs#micromamba -c bash ./scripts/build_jupyterlite.sh'." >&2
  exit 1
fi

STAGE_DIR="$(mktemp -d)"
trap 'rm -rf "${STAGE_DIR}"' EXIT

mkdir -p "${STAGE_DIR}/content/data"
cp -r "${ROOT_DIR}/jupyter/content/." "${STAGE_DIR}/content/"

for asset in Potsdam80-96.dat Heiligensee80-96.nml Stechlin94-98.dat Stechlin94-98.nml; do
  src="${ROOT_DIR}/assets/test_run/${asset}"
  if [ -f "${src}" ]; then
    cp "${src}" "${STAGE_DIR}/content/data/${asset}"
  fi
done

rm -rf "${OUT_DIR}"

BUILD_ARGS=(
  --no-sourcemaps
  --no-unused-shared-packages
  --lite-dir "${ROOT_DIR}/jupyter"
  --XeusAddon.environment_file="${ROOT_DIR}/jupyter/environment.yml"
  --contents "${STAGE_DIR}/content"
  --output-dir "${OUT_DIR}"
)

# Pinned to the last known-good versions; keep in sync with jupyter/environment.yml.
JUPYTERLITE_CORE_VERSION="${JUPYTERLITE_CORE_VERSION:-0.8.8}"
JUPYTERLITE_XEUS_VERSION="${JUPYTERLITE_XEUS_VERSION:-7.1.0}"

if command -v uvx >/dev/null 2>&1; then
  (cd "${STAGE_DIR}" && uvx --with "jupyterlite-xeus==${JUPYTERLITE_XEUS_VERSION}" --with jupyter-server \
    --from "jupyterlite-core==${JUPYTERLITE_CORE_VERSION}" jupyter lite build "${BUILD_ARGS[@]}")
elif command -v jupyter >/dev/null 2>&1; then
  (cd "${STAGE_DIR}" && jupyter lite build "${BUILD_ARGS[@]}")
else
  echo "Error: neither 'uvx' nor 'jupyter' was found in PATH." >&2
  exit 1
fi

for required in \
  "${OUT_DIR}/lab/index.html" \
  "${OUT_DIR}/xeus/kernels.json" \
  "${OUT_DIR}/xeus/flake-jupyterlite/bin/xlfortran.wasm"; do
  if [ ! -s "${required}" ]; then
    echo "Error: expected JupyterLite artifact missing or empty: ${required}" >&2
    exit 1
  fi
done

echo "=== JupyterLite build completed successfully ==="
cat "${OUT_DIR}/xeus/kernels.json"
echo ""
du -sh "${OUT_DIR}"
