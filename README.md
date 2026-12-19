# FLake Freshwater Lake Model (Modern Web & WebAssembly)

A modernized, responsive, and easy-to-maintain web presence for the **FLake (Freshwater Lake)** thermodynamic model, recreating the original IGB Berlin portal (`http://www.flake.igb-berlin.de/old/`) as a static site hosted on **GitHub Pages**, featuring the complete Fortran 90 model running 100% client-side via **WebAssembly (WASM)**.

Live Website: **[https://taranarmo.github.io/flake-lake-model-wasm/](https://taranarmo.github.io/flake-lake-model-wasm/)**  
Interactive WebAssembly Model: **[https://taranarmo.github.io/flake-lake-model-wasm/model/](https://taranarmo.github.io/flake-lake-model-wasm/model/)**  
JupyterLite Lab (Fortran & Python): **[https://taranarmo.github.io/flake-lake-model-wasm/jupyter/lab/index.html](https://taranarmo.github.io/flake-lake-model-wasm/jupyter/lab/index.html)**  
Core Fortran Model: **[https://github.com/taranarmo/flake-lake-model](https://github.com/taranarmo/flake-lake-model)**

---

## Overview

[FLake](https://github.com/taranarmo/flake-lake-model) is a bulk two-layer lake model based on the concept of **self-similarity** of the temperature-depth curve. It was developed by Dr. Dmitrii Mironov and collaborators at the German Weather Service (Deutscher Wetterdienst, DWD) and the Leibniz Institute of Freshwater Ecology and Inland Fisheries (IGB Berlin), and is used operationally in numerical weather prediction (ICON, COSMO, ECMWF IFS) and climate modeling worldwide.

### Key Highlights of the Modernized Site:
- **Zero-Backend Architecture**: The original CGI-based model runner (`_model?LAT=...`) has been replaced with a 100% client-side WebAssembly simulation compiled via **LFortran** (0.69.0 as pinned by `flake.lock`). No server backend, database, or CGI scripts required.
- **In-Browser JupyterLite Lab (`jupyter/`)**: Bundles both **Fortran** (`xeus-lfortran`) and **Python** (`xeus-python` with `numpy` and `matplotlib`) WebAssembly kernels from `emscripten-forge-4x`, along with curated FLake notebooks for interactive Fortran physics, synthetic forcing generation, and visualization.
- **Dedicated Online Model Subsection**: Located under [`model/`](model/) with interactive lake column visualizer, seasonal presets, atmospheric forcing sliders, time-series plotting, and a single-step ODE numerical calculator.
- **Complete Information Architecture**: Recreates all original sections including Applications, Users directory (with instant search), Documentation & Routines, Useful Hints, Publications bibliography (with instant filter), Model Downloads, Verification Test Runs (tabbed interface for Heiligensee, Müggelsee, Stechlinsee), External-parameter datasets (GLDBv2), Observational datasets, Community links, and Forum.
- **Markdown Content Source of Truth**: All page contents are authored in Markdown under [`content/*.md`](content/) with YAML frontmatter, making it effortless for scientists and researchers to edit text, add tables, or create new sections without touching raw HTML.
- **Clean Build Separation**: Output is compiled into `_site/` (ignored by git), keeping version control free of generated HTML artifacts.
- **Empty Contacts Page**: Contacts page is intentionally kept empty for now.
- **Strictly No Emojis**: Clean, professional academic typography throughout all pages and documentation.
- **Reproducible Toolchain**: Simple Python/Jinja2/Mistune static site generator (`build_site.py`) managed via `uv`.

---

## Website Structure

| Page | Content File (Markdown) | URL Path | Description |
| :--- | :--- | :--- | :--- |
| **Home** | [`content/index.md`](content/index.md) | `index.html` | Overview, model physical principles, news, and quick launch. |
| **Online Model (WASM)** | `model/index.html` | `model/` | Interactive WebAssembly simulation and ODE calculator. |
| **Applications** | [`content/apps.md`](content/apps.md) | `apps.html` | Operational NWP (ICON, IFS, COSMO, HIRLAM), climate, limnology. |
| **Users Directory** | [`content/users.md`](content/users.md) | `users.html` | 40+ international institutes using FLake with instant search. |
| **Documentation** | [`content/docs.md`](content/docs.md) | `docs.html` | Technical description, COSMO Report No. 11, Fortran routine synopsis. |
| **Useful Hints** | [`content/hints.md`](content/hints.md) | `hints.html` | Guidance on lake depth, optical extinction, sediments, tuning-free design. |
| **Publications** | [`content/papers.md`](content/papers.md) | `papers.html` | 115+ categorized peer-reviewed papers, books, theses with search filter. |
| **Downloads** | [`content/downloads.md`](content/downloads.md) | `downloads.html` | Fortran 90 source code archives, Windows binary, GitHub repository. |
| **Test Runs** | [`content/test-runs.md`](content/test-runs.md) | `test-runs.html` | Heiligensee, Müggelsee, Stechlinsee runs with verification plots & data. |
| **GLDB Data** | [`content/external-data.md`](content/external-data.md) | `external-data.html` | Global Lake Database (GLDBv2) depth and coverage datasets. |
| **Observational Data**| [`content/observational-data.md`](content/observational-data.md) | `observational-data.html` | Lake Mendota, Lake Krasnoe, Lake Vendyurskoe empirical datasets. |
| **Related Links** | [`content/links.md`](content/links.md) | `links.html` | EU INTAS projects, LAKE model, LakeMIP, GOTM, host institutes. |
| **Forum** | [`content/forum.md`](content/forum.md) | `forum.html` | FLake Google Groups forum and community channels. |
| **Contact** | [`content/contacts.md`](content/contacts.md) | `contacts.html` | Contact information (intentionally kept empty for now). |

---

## Maintenance & Site Generator

The site uses a clean Markdown + template architecture:
- `content/*.md`: Authoring directory for all site pages in Markdown with YAML frontmatter.
- `templates/base.html`: Master layout (HTML shell, head, header, hero, footer).
- `templates/page.html`: Generic content template that renders parsed Markdown.
- `templates/nav.html`: Global navigation bar with responsive mobile menu.
- `templates/footer.html`: Global footer.
- `templates/sidebar_news.html`: News & updates sidebar.
- `site_data/*.json`: Structured data for sidebar news.

### Rebuilding the Static HTML Pages:
```bash
# Sync dependencies via uv
uv sync       # or: make deps

# Rebuild the site using uv
uv run build_site.py   # or: make site
```
This updates all `.html` pages and `.shtml` compatibility redirects in `<0.2 seconds` with exact locked dependencies from `uv.lock`.

---

## Related repositories

- [`flake-lake-model`](https://github.com/taranarmo/flake-lake-model): the Fortran model, CLI, C API and Python bindings.
- [`flake-lake-project`](https://github.com/taranarmo/flake-lake-project): meta-project tying both together, with the IGB benchmark analysis, validation against lake observations ([`docs/VALIDATION.md`](https://github.com/taranarmo/flake-lake-project/blob/master/docs/VALIDATION.md)), the native-vs-WASM parity test, and the [central GitHub issue tracker](https://github.com/taranarmo/flake-lake-project/issues/new/choose) for all three repositories.

## Large data files

Files too large for the git tree are attached to the
[`data-v1` release](https://github.com/taranarmo/flake-lake-model-wasm/releases/tag/data-v1)
and linked from the site pages directly (currently `gldbv2.tar.gz`, the Global Lake Database v2,
9.7 MB). To add one: upload it to a release (`gh release upload data-v1 <file>`), link the
release URL from `content/*.md` with its SHA-256, and keep it out of `assets/`. Older commits still
contain `assets/data/gldbv2.tar.gz`; the history was not rewritten.

## WebAssembly Model (`model/`)

The interactive model lives in `model/` and runs 100% in the client's browser. `model/` is the
single source of truth for the simulator (`app.js`, `flake-engine.js`, `style.css`, `world-geo.js`,
`flake.wasm`, `wasm-base64.js` and `data/`); there are no copies at the repository root, and
`tests/data_integrity.test.js` fails if one reappears.

- **Zero backend required**: Integrates the Fortran 90 lake equations directly in WebAssembly.
- **Ultra-compact**: The compiled `flake.wasm` core is under **30 KB** (27.8 KB with LFortran 0.69).
- **Offline / Portable**: Includes a Base64 fallback in `wasm-base64.js` so it can run even without an HTTP server under `file://`. It is only loaded when fetching `flake.wasm` is not possible.
- **Multi-year ERA5 runs**: the *Year Range* period fetches up to 10 calendar years of hourly ERA5 (1940 onwards) in one run, e.g. to see inter-annual variability or spin-up. Shareable links carry the range (`period=years&from=2015&to=2020`).
- **Shareable links**: the **Share** button copies a link that reopens the current forcing mode and inputs and runs them, e.g. `model/index.html?mode=curated&lake=stechlin&run=1` or `?mode=api&lat=52.43&lon=13.63&period=pastYear&depth=4.9&kappa=1.2&run=1` (modes `api`, `curated`, `perpetual`, `custom`, `manual`; uploaded files are not part of a link). Values are validated in `model/lib/permalink.js`; a link with an unknown lake is shown but not run.
- **Forcing physics**: Specific humidity and incoming longwave radiation are computed by the engine with FLake's own `SfcFlx_spechum` / `SfcFlx_lwradatm` (total cloud also used as low cloud, as in the CLI driver and the IGB online FLake), so every data source goes through one formula. The Coriolis parameter is set from the lake latitude in every run mode.
- **Modes**:
  1. *Interactive Simulation*: Dynamic lake column visualizer, ice/snow growth, seasonal presets (Summer, Autumn Turnover, Winter Freezing, Spring Thaw, 365-Day Annual Cycle), and live time-series telemetry.
  2. *Direct ODE Calculator*: Exact single-step parameter inputs, numerical delta diff table ($\Delta T$, $\Delta h$), and JSON result export.

---

## Local Development & Preview

Start a local static web server from the repository root (includes COOP/COEP headers required by JupyterLite's `SharedArrayBuffer` workers):
```bash
# Optionally build the JupyterLite bundle first (requires micromamba + uv)
make jupyterlite

# Rebuild site and serve via scripts/serve.py (http://localhost:8000)
make serve
```
Open **[http://localhost:8000](http://localhost:8000)** in your browser.

---

## Building with Nix (Recommended)

This repository includes a hermetic Nix Flake using the `lfortran` package from Nixpkgs (0.69.0 as pinned by `flake.lock`).

### Build full website:
```bash
nix build
# Output is placed in ./result (complete static site with WASM binaries)
```

### Build only WebAssembly:
```bash
nix build .#wasm
# Output in ./result: flake.wasm and wasm-base64.js
```

### Run and serve locally:
```bash
# Build the local JupyterLite bundle (fetches emscripten-forge-4x kernels once into ./_jupyterlite)
nix run .#jupyterlite

# Builds the static site and serves on http://localhost:8000 (automatically mounts ./_jupyterlite at /jupyter/)
nix run
```

### Interactive development shell:
```bash
nix develop

# Inside shell: compile WASM, rebuild website, and run test suite
make all
```

---

## Building Manually or via Conda

The Fortran 90 sources come from [`taranarmo/flake-lake-model`](https://github.com/taranarmo/flake-lake-model), pinned in one place: the `flake-lake-model` input in `flake.lock`. `nix build` uses that input; `build.sh` downloads the same commit from GitHub (or uses `FLAKE_SRC_DIR=/path/to/src`, which the [meta-project](https://github.com/taranarmo/flake-lake-project) passes for its own checkout). The weekly *Nix input update* workflow moves the pin and pushes only if all tests pass.

### Prerequisites:
- **LFortran 0.69.0** (via Nixpkgs or conda-forge)
- **LLVM Tools** (`llc` with `wasm32` target)
- **LLD Linker** (`wasm-ld`)

### Build Commands:
```bash
# Build WASM, rebuild website, and run tests
make all

# Or individually
bash ./build.sh          # writes model/flake.wasm and model/wasm-base64.js
uv run build_site.py
make test                # node --test tests/*.test.js + Python site tests
```

The engine's accuracy test compares against the IGB online FLake run `01460140`
(`tests/fixtures/igb_01460140/`). Ice thickness is reproduced exactly; open-water temperature
differs by ~0.14 °C median because the IGB binaries used a modified thermocline shape function
(see [`docs/IGB_BENCHMARK.md`](https://github.com/taranarmo/flake-lake-project/blob/master/docs/IGB_BENCHMARK.md) in the [meta-project](https://github.com/taranarmo/flake-lake-project)).

---

## CI/CD & GitHub Pages Deployment

The automated GitHub Actions workflow in [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml):
1. Sets up Nix with Flakes enabled via `cachix/install-nix-action`.
2. Runs `nix build` to hermetically compile `flake.wasm`, execute the test suite, and render the static website. This also runs on every pull request; only pushes to `master`/`main` deploy.
   It also warns when the committed `model/flake.wasm` is stale.
3. Verifies artifact sizes.
4. Deploys the static site directly to **GitHub Pages**.
