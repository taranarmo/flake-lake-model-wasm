#!/usr/bin/env bash
# The Fortran sources reach this repo twice: as the `flake-lake-model` flake input (used by
# `nix build`) and as the `flake-lake-model` git submodule (used by build.sh and the `src`
# symlink). Fail when the two point at different commits, so local and CI builds agree.
#
# Fix a mismatch with either:
#   nix flake update flake-lake-model            # move the flake input to the latest commit, or
#   git -C flake-lake-model checkout <rev> && git add flake-lake-model
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

lock_rev="$(python3 -c 'import json; print(json.load(open("flake.lock"))["nodes"]["flake-lake-model"]["locked"].get("rev", ""))')"
# Staged pin (equals HEAD in CI), so the check also passes right after `git add flake-lake-model`.
submodule_rev="$(git ls-files -s flake-lake-model | awk '{print $2}')"

if [ -z "${lock_rev}" ] || [ -z "${submodule_rev}" ]; then
  echo "Could not read both pins (flake.lock: '${lock_rev}', submodule: '${submodule_rev}')." >&2
  exit 1
fi
if [ "${lock_rev}" != "${submodule_rev}" ]; then
  echo "flake-lake-model pins differ: flake.lock=${lock_rev} submodule=${submodule_rev}" >&2
  exit 1
fi
echo "flake-lake-model pinned consistently at ${lock_rev}"
