## Summary

<!-- Briefly describe what this PR changes and why. -->

## Related Issues

<!-- Link related central issues in flake-lake-project using GitHub cross-repo keywords:
     - Fixes taranarmo/flake-lake-project#123  (auto-closes on merge to master)
     - Refs taranarmo/flake-lake-project#45    (use Refs when follow-up PRs are needed in another repo) -->

## Type of Change

- [ ] Bug fix (non-breaking change fixing an issue)
- [ ] New feature or UI enhancement
- [ ] Documentation or site content update (`content/`, `site_data/`, `README.md`)
- [ ] Build, Nix, CI, or dependency update
- [ ] Refactoring or test improvement

## Affected Areas

- [ ] Web simulator UI & visualization (`model/index.html`, `model/app.js`, `model/style.css`, `model/ui/`)
- [ ] Simulator libraries, forcing providers & permalinks (`model/lib/`, `model/data/`)
- [ ] WebAssembly engine or compilation (`model/flake-engine.js`, `build.sh`, `flake.nix`)
- [ ] JupyterLite Lab & notebooks (`jupyter/`, `scripts/build_jupyterlite.sh`)
- [ ] Static site generator, templates & dev server (`build_site.py`, `templates/`, `scripts/serve.py`)
- [ ] Site Markdown content, news, or large data releases (`content/`, `site_data/`, `assets/`, `data-v1`)
- [ ] Nix flake / GitHub Actions workflow (`flake.nix`, `.github/`)

## Verification & Testing

<!-- List the checks you ran after your final edit and any browser/device environments tested. -->

- [ ] `make test` passes (or `nix build`, which runs the same tests)
- [ ] `uv run build_site.py` (or `make site`) builds cleanly without errors
- [ ] `make jupyterlite` passes — if `jupyter/` or `scripts/build_jupyterlite.sh` was modified
- [ ] `nix build` succeeds (if WASM, Nix, or build scripts were modified)
- [ ] Verified in browser (desktop/mobile layout, no unexpected DevTools console errors)

## Screenshots (if applicable)

<!-- Add before/after screenshots for UI or visualization changes. -->

## Checklist

- [ ] Generated output directories (`_site/`, `_jupyterlite/`, `result`, `result-*`) are not committed
- [ ] Changes follow the project's existing conventions and clean academic typography (no emojis in site/docs)
- [ ] Documentation or inline comments are updated where behavior changed
