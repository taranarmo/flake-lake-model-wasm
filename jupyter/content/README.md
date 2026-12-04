# FLake Interactive JupyterLite Lab

Welcome to the browser-based **FLake (Freshwater Lake Model)** JupyterLite environment. Everything runs 100% client-side in WebAssembly with zero server backend.

## Included Notebooks

1. **`01_FLake_Fortran_Playground.ipynb`** (*Fortran* kernel via `xeus-lfortran`)
   - Interactive Fortran 90 playground exploring FLake physical constants, freshwater thermal expansion, Mironov (2008) thermocline self-similarity profiles, and a 365-day 1D lake thermal simulation.
   - Generates `flake_fortran_sim.csv` and renders inline HTML tables and dual-panel SVG visualizations directly from Fortran via `lfortran_display`.

2. **`02_FLake_Data_Generation_and_Visualization.ipynb`** (*Python* kernel via `xeus-python` with `numpy` and `matplotlib`)
   - Inspects and plots real FLake verification forcing datasets (`data/Potsdam80-96.dat` and `data/Stechlin94-98.dat`).
   - Generates customizable synthetic 365-day meteorological forcing (`synthetic_lake_meteo.dat`) and FLake namelist (`synthetic_lake.nml`) files.
   - Visualizes FLake self-similarity vertical temperature profiles $T(z, t)$ as depth-time contours and cross-plots Fortran simulation output (`flake_fortran_sim.csv`) when available.

## Bundled Reference Datasets (`data/`)

- `data/Potsdam80-96.dat` — Multi-year daily meteorological forcing (1980–1996, Potsdam)
- `data/Heiligensee80-96.nml` — FLake namelist configuration for Heiligensee (4.5 m shallow polymictic lake)
- `data/Stechlin94-98.dat` — Meteorological forcing (1994–1998, Lake Stechlin)
- `data/Stechlin94-98.nml` — FLake namelist configuration for Lake Stechlin (22.8 m deep dimictic lake)
