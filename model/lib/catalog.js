/**
 * Built-in lake catalogs: curated benchmark lakes, perpetual-year lakes, map presets, forcing-mode descriptions.
 * Classic script (works under file://): attaches its exports to globalThis.FLake and, under
 * Node, to module.exports.
 */
(function (root) {
  'use strict';
  const FLake = root.FLake = root.FLake || {};

  const CURATED_BENCHMARKS = {
    heiligensee: {
      id: 'heiligensee',
      name: 'Heiligensee',
      location: 'Berlin, Germany',
      regime: 'Polymictic (Shallow)',
      regimeShort: 'Polymictic',
      regimeColor: '#0284c7',
      depth: 4.5,
      fetch: 2000,
      clarity: 1.5,
      lat: 52.6,
      description: 'Small polymictic urban lake in Berlin with frequent mixing and winter ice cover.',
      source: 'DWD Potsdam Station (1980)',
      file: 'heiligensee.json'
    },
    mueggelsee: {
      id: 'mueggelsee',
      name: 'Müggelsee',
      location: 'Berlin, Germany',
      regime: 'Polymictic (Shallow)',
      regimeShort: 'Polymictic',
      regimeColor: '#0284c7',
      depth: 4.9,
      fetch: 2500,
      clarity: 1.2,
      lat: 52.43,
      description: "Berlin's largest lake: shallow, wind-exposed polymictic basin with intermittent stratification.",
      source: 'DWD Potsdam Station (1980)',
      file: 'mueggelsee.json'
    },
    stechlin: {
      id: 'stechlin',
      name: 'Stechlinsee',
      location: 'Brandenburg, Germany',
      regime: 'Dimictic (Deep, Stratified)',
      regimeShort: 'Dimictic',
      regimeColor: '#7c3aed',
      depth: 22.8,
      fetch: 4000,
      clarity: 0.3,
      lat: 53.15,
      description: 'Deep oligotrophic clear-water lake with strong summer thermal stratification and hypolimnion near 4°C.',
      source: 'IGB Stechlin Station (1994)',
      file: 'stechlin.json'
    },
    geneva: {
      id: 'geneva',
      name: 'Lake Geneva / Lac Léman',
      location: 'Switzerland / France',
      regime: 'Warm Monomictic (Deep Sub-Alpine)',
      regimeShort: 'Monomictic',
      regimeColor: '#d97706',
      depth: 40.0,
      fetch: 15000,
      clarity: 0.4,
      lat: 46.45,
      description: 'Deep sub-alpine lake that stratifies intensely in summer and mixes only in winter without freezing.',
      source: 'ERA5 Reanalysis (2024)',
      file: 'geneva.json'
    },
    baikal: {
      id: 'baikal',
      name: 'Lake Baikal',
      location: 'Siberia, Russia',
      regime: 'Cold Dimictic / Ice-Covered (Rift Lake)',
      regimeShort: 'Cold / Ice',
      regimeColor: '#0891b2',
      depth: 744.0,
      fetch: 25000,
      clarity: 0.2,
      lat: 53.5,
      description: "World's deepest freshwater rift lake (mean depth 744m, max depth 1642m). Depth is fully customizable.",
      source: 'ERA5 Reanalysis (2024)',
      file: 'baikal.json'
    },
    constance: {
      id: 'constance',
      name: 'Lake Constance / Bodensee',
      location: 'Germany / Switzerland / Austria',
      regime: 'Warm Monomictic (Deep Pre-Alpine)',
      regimeShort: 'Monomictic',
      regimeColor: '#2563eb',
      depth: 45.0,
      fetch: 15000,
      clarity: 0.5,
      lat: 47.63,
      description: 'Large sub-alpine lake that stratifies intensely in summer and mixes throughout winter with rare freezing events.',
      source: 'ERA5 Reanalysis (2024)',
      file: 'constance.json'
    },
    superior: {
      id: 'superior',
      name: 'Lake Superior',
      location: 'USA / Canada',
      regime: 'Cold Dimictic (Laurentian Great Lake)',
      regimeShort: 'Cold Dimictic',
      regimeColor: '#0284c7',
      depth: 50.0,
      fetch: 35000,
      clarity: 0.25,
      lat: 47.70,
      description: 'Largest freshwater lake by surface area, displaying strong spring thermal bars and winter ice dynamics.',
      source: 'ERA5 Reanalysis (2024)',
      file: 'superior.json'
    },
    tahoe: {
      id: 'tahoe',
      name: 'Lake Tahoe',
      location: 'California / Nevada, USA',
      regime: 'Ultra-Oligotrophic Monomictic (Subalpine)',
      regimeShort: 'Deep Alpine',
      regimeColor: '#4f46e5',
      depth: 50.0,
      fetch: 18000,
      clarity: 0.15,
      lat: 39.09,
      description: 'Renowned for exceptional optical clarity and immense thermal volume; does not freeze in winter.',
      source: 'ERA5 Reanalysis (2024)',
      file: 'tahoe.json'
    },
    victoria: {
      id: 'victoria',
      name: 'Lake Victoria',
      location: 'Uganda / Kenya / Tanzania',
      regime: 'Tropical Monomictic / Polymictic (Equatorial)',
      regimeShort: 'Tropical',
      regimeColor: '#d97706',
      depth: 40.0,
      fetch: 30000,
      clarity: 1.0,
      lat: -1.00,
      description: 'Largest tropical freshwater lake; experiences minimal seasonal solar variance with stratification governed by monsoonal wind patterns.',
      source: 'ERA5 Reanalysis (2024)',
      file: 'victoria.json'
    },
    ladoga: {
      id: 'ladoga',
      name: 'Lake Ladoga',
      location: 'Northwestern Russia',
      regime: 'Subarctic Dimictic (Boreal)',
      regimeShort: 'Cold / Ice',
      regimeColor: '#0891b2',
      depth: 51.0,
      fetch: 30000,
      clarity: 0.6,
      lat: 61.00,
      description: 'Largest lake in Europe by surface area, characterized by persistent seasonal ice cover and pronounced spring inverse stratification.',
      source: 'ERA5 Reanalysis (2024)',
      file: 'ladoga.json'
    },
    balaton: {
      id: 'balaton',
      name: 'Lake Balaton',
      location: 'Hungary',
      regime: 'Shallow Polymictic (Steppe Lake)',
      regimeShort: 'Polymictic',
      regimeColor: '#059669',
      depth: 3.2,
      fetch: 12000,
      clarity: 1.8,
      lat: 46.85,
      description: 'Largest lake in Central Europe; highly turbulent shallow basin that responds almost instantaneously to atmospheric forcing.',
      source: 'ERA5 Reanalysis (2024)',
      file: 'balaton.json'
    }
  };

  const PERPETUAL_BENCHMARKS = {
    mueggelsee: {
      id: 'mueggelsee',
      name: 'Lake Müggelsee / Stechlin',
      location: 'Brandenburg, Germany',
      regime: 'Dimictic',
      depth: 7.5,
      fetch: 2000.0,
      clarity: 1.0,
      lat: 52.0,
      lon: 13.0,
      file: 'mueggelsee.json',
      meanTair: 11.6,
      description: 'Temperate polymictic/dimictic lake in Brandenburg, Germany. Historical FLake calibration and validation benchmark.'
    },
    sakhalin_reference: {
      id: 'sakhalin_reference',
      name: 'Sakhalin Reference Lake',
      location: 'Far East, Russia',
      regime: 'Dimictic',
      depth: 7.5,
      fetch: 2000.0,
      clarity: 1.0,
      lat: 49.0,
      lon: 145.0,
      file: 'sakhalin_reference.json',
      meanTair: 3.2,
      description: 'Historical ground truth benchmark lake from IGB Berlin CGI FLAKEweb.exe validation suite.'
    },
    ladoga: {
      id: 'ladoga',
      name: 'Lake Ladoga',
      location: 'Northwestern Russia',
      regime: 'Dimictic',
      depth: 51.0,
      fetch: 80000.0,
      clarity: 0.5,
      lat: 60.0,
      lon: 30.0,
      file: 'ladoga.json',
      meanTair: 5.4,
      description: 'Largest freshwater lake in Europe with extensive seasonal ice cover and deep hypolimnion.'
    },
    superior: {
      id: 'superior',
      name: 'Lake Superior',
      location: 'USA / Canada',
      regime: 'Oligomictic / Dimictic',
      depth: 147.0,
      fetch: 100000.0,
      clarity: 0.25,
      lat: 48.0,
      lon: -87.0,
      file: 'superior.json',
      meanTair: 5.8,
      description: 'Deepest and coldest of the North American Great Lakes with vast thermal inertia.'
    },
    geneva: {
      id: 'geneva',
      name: 'Lake Geneva / Constance',
      location: 'Switzerland / France',
      regime: 'Warm Monomictic',
      depth: 154.0,
      fetch: 15000.0,
      clarity: 0.4,
      lat: 46.0,
      lon: 6.0,
      file: 'geneva.json',
      meanTair: 11.4,
      description: 'Deep sub-alpine lake that remains ice-free year-round and circulates in winter.'
    },
    baikal: {
      id: 'baikal',
      name: 'Lake Baikal',
      location: 'Siberia, Russia',
      regime: 'Dimictic',
      depth: 200.0,
      fetch: 50000.0,
      clarity: 0.2,
      lat: 53.0,
      lon: 107.0,
      file: 'baikal.json',
      meanTair: 0.8,
      description: 'Deepest ancient lake in the world; freezes December to May with crystal-clear ice cover.'
    },
    victoria: {
      id: 'victoria',
      name: 'Lake Victoria',
      location: 'Uganda / Kenya / Tanzania',
      regime: 'Warm Monomictic / Oligomictic',
      depth: 40.0,
      fetch: 60000.0,
      clarity: 1.2,
      lat: -1.0,
      lon: 33.0,
      file: 'victoria.json',
      meanTair: 23.4,
      description: 'Tropical African Great Lake; warm year-round with seasonal wind-driven mixing.'
    },
    tahoe: {
      id: 'tahoe',
      name: 'Lake Tahoe',
      location: 'Sierra Nevada, USA',
      regime: 'Warm Monomictic',
      depth: 300.0,
      fetch: 18000.0,
      clarity: 0.15,
      lat: 39.0,
      lon: -120.0,
      file: 'tahoe.json',
      meanTair: 9.8,
      description: 'Deep, ultra-oligotrophic alpine lake; never completely freezes.'
    },
    titicaca: {
      id: 'titicaca',
      name: 'Lake Titicaca',
      location: 'Bolivia / Peru',
      regime: 'Warm Monomictic',
      depth: 107.0,
      fetch: 30000.0,
      clarity: 0.3,
      lat: -16.0,
      lon: -69.0,
      file: 'titicaca.json',
      meanTair: 9.2,
      description: 'High-altitude tropical lake at 3,812 m elevation with intense year-round solar forcing.'
    },
    chad: {
      id: 'chad',
      name: 'Lake Chad',
      location: 'Chad / Nigeria',
      regime: 'Polymictic',
      depth: 4.0,
      fetch: 5000.0,
      clarity: 2.5,
      lat: 12.0,
      lon: 22.0,
      file: 'chad.json',
      meanTair: 27.8,
      description: 'Shallow, endorheic lake in the Sahel with frequent diurnal mixing and wind stirring.'
    },
    arctic_tundra: {
      id: 'arctic_tundra',
      name: 'Pechora Tundra Lake',
      location: 'Russian Arctic',
      regime: 'Cold Monomictic / Dimictic',
      depth: 5.0,
      fetch: 3000.0,
      clarity: 1.0,
      lat: 68.0,
      lon: 52.0,
      file: 'arctic_tundra.json',
      meanTair: -2.8,
      description: 'High-latitude tundra lake with 8+ months of thick winter ice cover.'
    },
    mediterranean: {
      id: 'mediterranean',
      name: 'North African Lake',
      location: 'Morocco / Mediterranean',
      regime: 'Warm Monomictic',
      depth: 12.0,
      fetch: 4000.0,
      clarity: 1.2,
      lat: 34.0,
      lon: -6.0,
      file: 'mediterranean.json',
      meanTair: 18.2,
      description: 'Warm Mediterranean climate lake with hot dry summers and mild winters.'
    }
  };

  const LAKE_PRESETS = {
    mueggelsee: { name: 'Müggelsee, Berlin', lat: 52.43, lon: 13.63, depth: 4.9, clarity: 1.2 },
    heiligensee: { name: 'Heiligensee, Berlin', lat: 52.60, lon: 13.22, depth: 4.5, clarity: 1.5 },
    stechlin: { name: 'Stechlinsee, Brandenburg', lat: 53.15, lon: 13.03, depth: 22.8, clarity: 0.3 },
    geneva: { name: 'Lake Geneva / Léman', lat: 46.45, lon: 6.60, depth: 40.0, clarity: 0.4 },
    constance: { name: 'Lake Constance / Bodensee', lat: 47.63, lon: 9.38, depth: 45.0, clarity: 0.5 },
    superior: { name: 'Lake Superior', lat: 47.70, lon: -87.50, depth: 50.0, clarity: 0.25 },
    baikal: { name: 'Lake Baikal', lat: 53.50, lon: 108.20, depth: 744.0, clarity: 0.2 },
    tahoe: { name: 'Lake Tahoe', lat: 39.09, lon: -120.03, depth: 50.0, clarity: 0.15 },
    victoria: { name: 'Lake Victoria', lat: -1.00, lon: 33.00, depth: 40.0, clarity: 1.0 },
    ladoga: { name: 'Lake Ladoga', lat: 61.00, lon: 31.50, depth: 51.0, clarity: 0.6 },
    balaton: { name: 'Lake Balaton', lat: 46.85, lon: 17.75, depth: 3.2, clarity: 1.8 }
  };

  const FORCING_MODE_INFO = {
    api: {
      name: 'Weather API',
      badgeClass: 'pill-api',
      desc: 'Hourly reanalysis (ERA5) and weather forecasts for any coordinate globally via Open-Meteo & NASA POWER.'
    },
    perpetual: {
      name: 'Perpetual Year',
      badgeClass: 'pill-perpetual',
      desc: 'Repeats annual climatology across multiple cycles to solve for cyclic thermal equilibrium and limnological regime.'
    },
    curated: {
      name: 'Curated Lakes',
      badgeClass: 'pill-curated',
      desc: 'Peer-reviewed observational meteorology and morphology datasets from iconic global lake calibration studies.'
    },
    custom: {
      name: 'Custom File',
      badgeClass: 'pill-custom',
      desc: 'Upload or drag-and-drop local .dat or .csv meteorological time series for custom lake simulation.'
    },
    manual: {
      name: 'Synthetic Data',
      badgeClass: 'pill-manual',
      desc: 'Idealized diurnal sinusoidal oscillations with interactive sliders for parameter sensitivity exploration.'
    }
  };

  const api = { CURATED_BENCHMARKS, PERPETUAL_BENCHMARKS, LAKE_PRESETS, FORCING_MODE_INFO };
  Object.assign(FLake, api);
  if (typeof module !== 'undefined') module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
