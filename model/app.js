/**
 * FLake WebAssembly Dashboard Application
 * Supports both continuous interactive simulation and direct ODE calculator modes.
 */

(function () {
  'use strict';

  // Helpers and catalogs from model/lib/*.js and model/ui/*.js (loaded before this file).
  const {
    escapeHtml,
    getClarityInfo,
    MONTHS,
    DAYS_IN_MONTHS,
    isLeapYear,
    getSimulatedDateString,
    getHydrologicalYearDates,
    CURATED_BENCHMARKS,
    PERPETUAL_BENCHMARKS,
    LAKE_PRESETS,
    FORCING_MODE_INFO,
    getDepthTickInterval,
    getIceAxisScale,
    parseMeteorologicalText,
    detectCloudScale,
    CUSTOM_STEP_LABELS,
    detectCustomTimestep,
    assignCustomStepTiming,
    fillForcingGaps,
    interpolateHarmonics,
    mulberry32,
    generateHarmonicPerpetualSeries,
    generateSynopticClimateSeries,
    fetchOpenMeteoSeries,
    fetchNasaPowerSeries,
    GeoLocationPicker,
    createCharts,
    validateYearRange,
    buildPermalinkQuery,
    parsePermalink
  } = globalThis.FLake;

  // Instantiate FLakeEngine
  const engine = new FLakeEngine();

  // Wind fetch used when the lake's own fetch is unknown (API and uploaded-file runs).
  // Matches the IGB online FLake default.
  const DEFAULT_FETCH_M = 2000.0;

  // Application State
  const state = {
    activeTab: 'simulation', // 'simulation' | 'calculator'
    isRunning: false,
    speed: 10,               // steps per second
    lastStepTime: 0,
    preset: 'summer',
    diurnalCycle: true,      // day/night variation
    annualCycle: false,      // 365-day seasonal cycle

    // Manual forcing inputs (base values)
    baseAirTemp: 24.0,       // deg C
    baseSolar: 650.0,        // W/m2
    baseWind: 2.5,           // m/s
    snowRate: 0.0,           // kg/m2/s
    qLw: null,               // auto

    // Forcing Mode & Dataset
    forcingMode: 'api',      // 'api' | 'curated' | 'custom' | 'manual'
    isDatasetMode: false,
    datasetSeries: [],
    datasetResults: [],
    datasetIndex: 0,
    customParsedData: null,

    // Lake geometry
    lakeDepth: 12.0,
    waterClarity: 1.0,

    // Time series history buffer (up to one leap year of hourly steps)
    history: [],
    maxHistoryLength: 8784,

    // Latest direct calculation result
    lastCalcResult: null,
    hoverHistoryIndex: null
  };


  function updateClarityUI(clarity, updateInput = true, updateSlider = true) {
    if (clarity == null || isNaN(clarity)) return;
    const c = Math.max(0.05, Math.min(10.0, clarity));
    state.waterClarity = c;

    if (updateInput && UI.inputClarity) {
      UI.inputClarity.value = c.toFixed(2);
    }
    if (UI.valClarity) {
      UI.valClarity.textContent = `${c.toFixed(2)} m⁻¹`;
    }
    if (updateSlider && UI.sliderClarity) {
      if (c > 4.0) {
        UI.sliderClarity.max = Math.ceil(c * 1.25);
      } else {
        UI.sliderClarity.max = 4.0;
      }
      UI.sliderClarity.value = c;
    }

    const info = getClarityInfo(c);
    if (UI.valSecchi) {
      UI.valSecchi.textContent = `~${info.secchi} m`;
    }
    if (UI.clarityRegimeBadge) {
      UI.clarityRegimeBadge.textContent = info.badge;
      UI.clarityRegimeBadge.className = `clarity-badge ${info.badgeClass}`;
    }
    if (UI.clarityDescText) {
      UI.clarityDescText.innerHTML = `${info.desc}<span style="display: block; margin-top: 2px; color: var(--text-main); font-weight: 500;">Examples: ${info.examples}</span>`;
    }

    if (UI.selectClarity) {
      const valStr = c.toString();
      let found = false;
      for (let i = 0; i < UI.selectClarity.options.length; i++) {
        if (Math.abs(parseFloat(UI.selectClarity.options[i].value) - c) < 0.01) {
          UI.selectClarity.selectedIndex = i;
          found = true;
          break;
        }
      }
      if (!found) {
        const opt = document.createElement('option');
        opt.value = valStr;
        opt.textContent = `Custom (κ = ${c.toFixed(2)} m⁻¹)`;
        UI.selectClarity.appendChild(opt);
        UI.selectClarity.value = valStr;
      }
    }
  }


  // DOM Elements
  const UI = {
    // Mode tabs
    tabSimulation: document.getElementById('tab-simulation'),
    tabCalculator: document.getElementById('tab-calculator'),
    viewSimulation: document.getElementById('view-simulation'),
    viewCalculator: document.getElementById('view-calculator'),
    headerSimControls: document.getElementById('header-sim-controls'),

    // Forcing Mode Tabs & Panels
    tabForcingManual: document.getElementById('tab-forcing-manual'),
    tabForcingCurated: document.getElementById('tab-forcing-curated'),
    tabForcingPerpetual: document.getElementById('tab-forcing-perpetual'),
    tabForcingApi: document.getElementById('tab-forcing-api'),
    tabForcingCustom: document.getElementById('tab-forcing-custom'),
    panelForcingManual: document.getElementById('panel-forcing-manual'),
    panelForcingCurated: document.getElementById('panel-forcing-curated'),
    panelForcingPerpetual: document.getElementById('panel-forcing-perpetual'),
    panelForcingApi: document.getElementById('panel-forcing-api'),
    panelForcingCustom: document.getElementById('panel-forcing-custom'),

    // Forcing Mode Context & Guide Modal
    modePillBadge: document.getElementById('mode-pill-badge'),
    modeContextDesc: document.getElementById('mode-context-desc'),
    btnOpenModeModal: document.getElementById('btn-open-mode-modal'),
    btnCloseModeModal: document.getElementById('btn-close-mode-modal'),
    btnModalDismiss: document.getElementById('btn-modal-dismiss'),
    forcingModeModal: document.getElementById('forcing-mode-modal'),

    // Perpetual Climatology Benchmark & Custom Coordinates Controls
    perpetualLakeSelect: document.getElementById('perpetual-lake-select'),
    perpetualCustomCoordsContainer: document.getElementById('perpetual-custom-coords-container'),
    perpetualLatInput: document.getElementById('perpetual-lat-input'),
    perpetualLonInput: document.getElementById('perpetual-lon-input'),
    perpetualElevationInput: document.getElementById('perpetual-elevation-input'),
    perpetualGeoCanvas: document.getElementById('perpetual-geo-canvas'),
    perpetualGeoCoords: document.getElementById('perpetual-geo-coords'),
    perpetualGeoTooltip: document.getElementById('perpetual-geo-tooltip'),
    perpetualLakeCard: document.getElementById('perpetual-lake-card'),
    perpetualName: document.getElementById('perpetual-name'),
    perpetualRegimePill: document.getElementById('perpetual-regime-pill'),
    perpetualDepth: document.getElementById('perpetual-depth'),
    perpetualFetch: document.getElementById('perpetual-fetch'),
    perpetualClarity: document.getElementById('perpetual-clarity'),
    perpetualLat: document.getElementById('perpetual-lat'),
    perpetualDesc: document.getElementById('perpetual-desc'),
    perpetualTairMean: document.getElementById('perpetual-tair-mean'),
    perpetualMaxCycles: document.getElementById('perpetual-max-cycles'),
    perpetualTol: document.getElementById('perpetual-tol'),
    perpetualConvergenceBox: document.getElementById('perpetual-convergence-box'),
    perpetualCyclesBadge: document.getElementById('perpetual-cycles-badge'),
    perpetualConvergenceText: document.getElementById('perpetual-convergence-text'),
    perpetualDiagRegime: document.getElementById('perpetual-diag-regime'),
    perpetualDiagIce: document.getElementById('perpetual-diag-ice'),
    perpetualDiagHice: document.getElementById('perpetual-diag-hice'),
    perpetualDiagStrat: document.getElementById('perpetual-diag-strat'),
    perpetualDiagTbot: document.getElementById('perpetual-diag-tbot'),
    btnRunPerpetual: document.getElementById('btn-run-perpetual'),
    perpetualStatusBox: document.getElementById('perpetual-status-box'),
    perpetualStatusText: document.getElementById('perpetual-status-text'),

    // Curated Benchmark Lakes Controls
    curatedLakeSelect: document.getElementById('curated-lake-select'),
    curatedLakeCard: document.getElementById('curated-lake-card'),
    curatedName: document.getElementById('curated-name'),
    curatedRegimePill: document.getElementById('curated-regime-pill'),
    curatedDepth: document.getElementById('curated-depth'),
    curatedFetch: document.getElementById('curated-fetch'),
    curatedClarity: document.getElementById('curated-clarity'),
    curatedLat: document.getElementById('curated-lat'),
    curatedDesc: document.getElementById('curated-desc'),
    curatedSource: document.getElementById('curated-source'),
    btnLoadCurated: document.getElementById('btn-load-curated'),
    curatedStatusBox: document.getElementById('curated-status-box'),
    curatedStatusText: document.getElementById('curated-status-text'),

    // Custom File Drag and Drop Controls
    customDropZone: document.getElementById('custom-drop-zone'),
    customFileInput: document.getElementById('custom-file-input'),
    btnLoadSampleDat: document.getElementById('btn-load-sample-dat'),
    customFileCard: document.getElementById('custom-file-card'),
    customFileName: document.getElementById('custom-file-name'),
    customFileBadge: document.getElementById('custom-file-badge'),
    customRowsCount: document.getElementById('custom-rows-count'),
    customFileSize: document.getElementById('custom-file-size'),
    customStepDetected: document.getElementById('custom-step-detected'),
    customTimestepSelect: document.getElementById('custom-timestep-select'),
    customLat: document.getElementById('custom-lat'),
    btnRunCustom: document.getElementById('btn-run-custom'),
    customStatusBox: document.getElementById('custom-status-box'),
    customStatusText: document.getElementById('custom-status-text'),

    // API Controls
    apiLakePreset: document.getElementById('api-lake-preset'),
    apiLat: document.getElementById('api-lat'),
    apiLon: document.getElementById('api-lon'),
    btnMapZoomIn: document.getElementById('btn-map-zoom-in'),
    btnMapZoomOut: document.getElementById('btn-map-zoom-out'),
    btnMapReset: document.getElementById('btn-map-reset'),
    btnToggleMap: document.getElementById('btn-toggle-map'),
    geoPickerWrapper: document.getElementById('geo-picker-wrapper'),
    geoPickerCanvas: document.getElementById('geo-picker-canvas'),
    geoMapCursorCoords: document.getElementById('geo-map-cursor-coords'),
    geoMapTooltip: document.getElementById('geo-map-tooltip'),
    apiPeriod: document.getElementById('api-period'),
    apiYearRange: document.getElementById('api-year-range'),
    apiYearFrom: document.getElementById('api-year-from'),
    apiYearTo: document.getElementById('api-year-to'),
    btnFetchApi: document.getElementById('btn-fetch-api'),
    apiStatusBox: document.getElementById('api-status-box'),
    apiStatusText: document.getElementById('api-status-text'),
    apiPlaybackBox: document.getElementById('api-playback-box'),
    apiSourcePill: document.getElementById('api-source-pill'),
    apiTimePill: document.getElementById('api-time-pill'),
    apiScrubber: document.getElementById('api-scrubber'),
    historyScrubberBar: document.getElementById('history-scrubber-bar'),
    historyScrubber: document.getElementById('history-scrubber'),
    historyScrubberTime: document.getElementById('history-scrubber-time'),
    historyHeaderTimePill: document.getElementById('history-header-time-pill'),
    statTsfcMin: document.getElementById('stat-tsfc-min'),
    statTsfcMax: document.getElementById('stat-tsfc-max'),
    statIceDays: document.getElementById('stat-ice-days'),
    statSimTime: document.getElementById('stat-sim-time'),

    // Simulation Controls
    btnPlay: document.getElementById('btn-play'),
    btnShare: document.getElementById('btn-share'),
    btnStep: document.getElementById('btn-step'),
    btnDay: document.getElementById('btn-day'),
    btnReset: document.getElementById('btn-reset'),
    speedSelect: document.getElementById('speed-select'),
    clockText: document.getElementById('clock-text'),
    clockDot: document.getElementById('clock-dot'),

    // Presets
    presetSummer: document.getElementById('preset-summer'),
    presetAutumn: document.getElementById('preset-autumn'),
    presetWinter: document.getElementById('preset-winter'),
    presetSpring: document.getElementById('preset-spring'),
    presetAnnual: document.getElementById('preset-annual'),

    // Forcing Sliders & Displays
    sliderAirTemp: document.getElementById('slider-airtemp'),
    valAirTemp: document.getElementById('val-airtemp'),
    sliderSolar: document.getElementById('slider-solar'),
    valSolar: document.getElementById('val-solar'),
    sliderWind: document.getElementById('slider-wind'),
    valWind: document.getElementById('val-wind'),
    sliderSnow: document.getElementById('slider-snow'),
    valSnow: document.getElementById('val-snow'),
    chkDiurnal: document.getElementById('chk-diurnal'),

    // Lake geometry
    sliderDepth: document.getElementById('slider-depth'),
    valDepth: document.getElementById('val-depth'),
    inputDepth: document.getElementById('input-depth'),
    sliderClarity: document.getElementById('slider-clarity'),
    valClarity: document.getElementById('val-clarity'),
    inputClarity: document.getElementById('input-clarity'),
    valSecchi: document.getElementById('val-secchi'),
    clarityRegimeBadge: document.getElementById('clarity-regime-badge'),
    clarityDescText: document.getElementById('clarity-desc-text'),
    selectClarity: document.getElementById('select-clarity'),

    // Telemetry
    teleTsfc: document.getElementById('tele-tsfc'),
    teleTwML: document.getElementById('tele-twml'),
    teleTbot: document.getElementById('tele-tbot'),
    teleTmnw: document.getElementById('tele-tmnw'),
    teleHml: document.getElementById('tele-hml'),
    teleHice: document.getElementById('tele-hice'),
    teleCt: document.getElementById('tele-ct'),
    regimeBadge: document.getElementById('regime-badge'),
    regimeDesc: document.getElementById('regime-desc'),

    // Canvases
    lakeCanvas: document.getElementById('lake-canvas'),
    profileCanvas: document.getElementById('profile-canvas'),
    historyCanvas: document.getElementById('history-canvas'),
    profileTooltip: document.getElementById('profile-tooltip'),
    historyTooltip: document.getElementById('history-tooltip'),

    // Direct Calculator View
    btnCalcStep: document.getElementById('btn-calc-step'),
    btnCalcNSteps: document.getElementById('btn-calc-n-steps'),
    calcStepsCount: document.getElementById('calc-steps-count'),
    btnCalcCopySim: document.getElementById('btn-calc-copy-sim'),
    btnCalcApplySim: document.getElementById('btn-calc-apply-sim'),
    btnCalcPresetSummer: document.getElementById('btn-calc-preset-summer'),
    btnCalcPresetWinter: document.getElementById('btn-calc-preset-winter'),

    calcInitTsfc: document.getElementById('calc-init-tsfc'),
    calcInitTwml: document.getElementById('calc-init-twml'),
    calcInitTbot: document.getElementById('calc-init-tbot'),
    calcInitTmnw: document.getElementById('calc-init-tmnw'),
    calcInitHml: document.getElementById('calc-init-hml'),
    calcInitCt: document.getElementById('calc-init-ct'),
    calcInitHice: document.getElementById('calc-init-hice'),
    calcInitHsnow: document.getElementById('calc-init-hsnow'),

    calcForceTair: document.getElementById('calc-force-tair'),
    calcForceSolar: document.getElementById('calc-force-solar'),
    calcForceWind: document.getElementById('calc-force-wind'),
    calcForceDeltime: document.getElementById('calc-force-deltime'),
    calcLakeDepth: document.getElementById('calc-lake-depth'),
    calcLakeExtin: document.getElementById('calc-lake-extin'),

    calcStatusBadge: document.getElementById('calc-status-badge'),
    calcTimingBanner: document.getElementById('calc-timing-banner'),
    calcResultsTbody: document.getElementById('calc-results-tbody'),
    calcProfileCanvas: document.getElementById('calc-profile-canvas'),
    calcJsonOutput: document.getElementById('calc-json-output'),
    btnCopyJson: document.getElementById('btn-copy-json')
  };


  function updateForcingModeContext(mode) {
    const info = FORCING_MODE_INFO[mode] || FORCING_MODE_INFO.api;
    if (UI.modePillBadge) {
      UI.modePillBadge.textContent = info.name;
      UI.modePillBadge.className = `mode-pill ${info.badgeClass}`;
    }
    if (UI.modeContextDesc) {
      UI.modeContextDesc.textContent = info.desc;
    }
  }

  // Interactive Geographic Map Picker Instances & Planetary Harmonics Cache
  let geoPicker = null;
  let perpetualGeoPicker = null;
  let globalHarmonicsCache = null;

  async function loadGlobalHarmonics() {
    if (globalHarmonicsCache) return globalHarmonicsCache;
    // Data files live next to index.html under model/data/ (the single source of truth).
    const paths = ['data/climatology_harmonics.json'];
    for (const p of paths) {
      try {
        const resp = await fetch(p);
        if (resp.ok) {
          globalHarmonicsCache = await resp.json();
          break;
        }
      } catch (e) {}
    }
    return globalHarmonicsCache;
  }


  // Canvas Contexts
  const ctxLake = UI.lakeCanvas.getContext('2d');
  const ctxProfile = UI.profileCanvas.getContext('2d');
  const ctxHistory = UI.historyCanvas.getContext('2d');
  const ctxCalcProfile = UI.calcProfileCanvas.getContext('2d');

  // Chart renderers (model/ui/charts.js), bound to this app's state
  const { renderLakeColumn, renderProfilePlot, renderHistoryChart, renderCalcProfilePlot } =
    createCharts({ state, UI, engine, ctxLake, ctxProfile, ctxHistory, ctxCalcProfile });


  function getInstantaneousForcing() {
    let airTemp = state.baseAirTemp;
    let solar = state.baseSolar;
    const wind = state.baseWind;
    const snowRate = state.snowRate;

    if (state.annualCycle) {
      const day = engine.dayOfYear;
      // Day 205 (late July) is peak summer warmth, day 23 (mid-January) is coldest
      const annualPhase = (2 * Math.PI * (day - 205)) / 365;
      airTemp = 10.0 + 15.0 * Math.cos(annualPhase);
      const maxSolarSeason = 300.0 + 350.0 * Math.cos(annualPhase);
      solar = Math.max(0, maxSolarSeason);
    }

    if (state.diurnalCycle) {
      const h = engine.hourOfDay;
      if (h >= 6 && h <= 18) {
        const sunElev = Math.sin((Math.PI * (h - 6)) / 12);
        solar = solar * sunElev * 1.57;
      } else {
        solar = 0.0;
      }
      const tempDiurnal = 4.0 * Math.sin((2 * Math.PI * (h - 9)) / 24);
      airTemp += tempDiurnal;
    }

    let effectiveSnowRate = snowRate;
    if (airTemp < 0 && state.preset === 'winter' && snowRate === 0) {
      effectiveSnowRate = 0.00002;
    }

    return {
      T_air: airTemp,
      solar: Math.max(0, solar),
      wind: Math.max(0.5, wind),
      snowRate: effectiveSnowRate,
      Q_lw: state.qLw
    };
  }

  function stepSimulation() {
    if (state.isDatasetMode) {
      if (state.datasetResults && state.datasetResults.length > 0) {
        let nextIdx = state.datasetIndex + 1;
        if (nextIdx >= state.datasetResults.length) {
          nextIdx = 0; // loop
        }
        applyDatasetStep(nextIdx);
      }
      return;
    }

    const forcing = getInstantaneousForcing();
    const res = engine.step(forcing);

    state.history.push({
      hour: engine.simulatedHours,
      dayOfYear: engine.dayOfYear,
      hourOfDay: engine.hourOfDay,
      Tsfc: res.Tsfc,
      TwML: res.TwML,
      Tbot: res.Tbot,
      Tmnw: res.Tmnw,
      hML: res.hML,
      hice: res.hice,
      hsnow: res.hsnow,
      Tair: forcing.T_air,
      solar: forcing.solar,
      wind: forcing.wind
    });

    if (state.history.length > state.maxHistoryLength) {
      state.history.shift();
    }

    updateTelemetry(res, forcing);
  }

  function showCuratedStatus(msg, type = '') {
    if (!UI.curatedStatusBox || !UI.curatedStatusText) return;
    if (!msg) {
      UI.curatedStatusBox.style.display = 'none';
      return;
    }
    UI.curatedStatusBox.style.display = 'flex';
    UI.curatedStatusBox.className = 'api-status-box' + (type ? ' ' + type : '');
    UI.curatedStatusText.textContent = msg;
  }

  function updateCuratedLakeCard(lakeKey) {
    const info = CURATED_BENCHMARKS[lakeKey];
    if (!info) return;
    if (UI.curatedName) UI.curatedName.textContent = info.name;
    if (UI.curatedRegimePill) {
      UI.curatedRegimePill.textContent = info.regimeShort;
      UI.curatedRegimePill.style.background = info.regimeColor || '#0284c7';
    }
    if (UI.curatedDepth) UI.curatedDepth.textContent = `${info.depth.toFixed(1)} m`;
    if (UI.curatedFetch) UI.curatedFetch.textContent = `${Math.round(info.fetch)} m`;
    if (UI.curatedClarity) UI.curatedClarity.textContent = `${info.clarity.toFixed(1)} m⁻¹`;
    if (UI.curatedLat) UI.curatedLat.textContent = `${info.lat.toFixed(2)}°N`;
    if (UI.curatedDesc) UI.curatedDesc.textContent = info.description;
    if (UI.curatedSource) UI.curatedSource.textContent = `Source: ${info.source}`;
  }

  // -------------------------------------------------------------
  // Offline IndexedDB Weather Cache
  // -------------------------------------------------------------
  const WeatherCache = {
    dbPromise: null,

    getDB() {
      if (!this.dbPromise) {
        this.dbPromise = new Promise((resolve) => {
          if (typeof indexedDB === 'undefined') {
            resolve(null);
            return;
          }
          try {
            const req = indexedDB.open('FLakeWeatherCache', 1);
            req.onupgradeneeded = (e) => {
              const db = e.target.result;
              if (!db.objectStoreNames.contains('datasets')) {
                db.createObjectStore('datasets', { keyPath: 'id' });
              }
            };
            req.onsuccess = (e) => resolve(e.target.result);
            req.onerror = () => resolve(null);
          } catch (_) {
            resolve(null);
          }
        });
      }
      return this.dbPromise;
    },

    async get(id) {
      try {
        const db = await this.getDB();
        if (!db) return null;
        return new Promise((resolve) => {
          const tx = db.transaction('datasets', 'readonly');
          const store = tx.objectStore('datasets');
          const req = store.get(id);
          req.onsuccess = () => resolve(req.result ? req.result : null);
          req.onerror = () => resolve(null);
        });
      } catch (_) {
        return null;
      }
    },

    async set(id, steps, meta = {}) {
      try {
        const db = await this.getDB();
        if (!db) return false;
        return new Promise((resolve) => {
          const tx = db.transaction('datasets', 'readwrite');
          const store = tx.objectStore('datasets');
          store.put({
            id,
            steps,
            meta,
            savedAt: new Date().toISOString()
          });
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
        });
      } catch (_) {
        return false;
      }
    }
  };

  async function fetchCuratedLake(lakeKey) {
    const info = CURATED_BENCHMARKS[lakeKey];
    if (!info) throw new Error("Unknown curated lake: " + lakeKey);
    const cacheId = `curated:${lakeKey}`;

    const candidatePaths = [`data/lakes/${info.file}`];
    let data = null;
    let lastErr = null;
    for (const p of candidatePaths) {
      try {
        const resp = await fetch(p);
        if (resp.ok) {
          data = await resp.json();
          if (data && data.steps) {
            WeatherCache.set(cacheId, data.steps, { name: info.name, timeStepSec: data.timeStepSec });
          }
          break;
        }
      } catch (e) {
        lastErr = e;
      }
    }
    if (!data) {
      // Fallback to offline cache
      const cached = await WeatherCache.get(cacheId);
      if (cached && cached.steps && cached.steps.length > 0) {
        return { steps: cached.steps, timeStepSec: (cached.meta && cached.meta.timeStepSec) || 86400, fromCache: true };
      }
      throw new Error(lastErr ? lastErr.message : `Failed to load benchmark dataset for ${info.name}`);
    }
    return data;
  }

  async function handleLoadCuratedLake() {
    const lakeKey = UI.curatedLakeSelect ? UI.curatedLakeSelect.value : 'heiligensee';
    const lake = CURATED_BENCHMARKS[lakeKey];
    if (!lake) return;

    if (UI.btnLoadCurated) UI.btnLoadCurated.disabled = true;
    showCuratedStatus(`Loading verified benchmark dataset for ${lake.name}...`, "");

    try {
      const dataset = await fetchCuratedLake(lakeKey);
      if (!dataset.steps || dataset.steps.length === 0) {
        throw new Error("Benchmark dataset contains no time steps.");
      }

      showCuratedStatus(`Running FLake WebAssembly simulation across ${dataset.steps.length} timesteps...`, "");

      // Sync lake parameters to sidebar
      updateLakeDepth(lake.depth);
      updateClarityUI(lake.clarity);

      // Initial conditions on Day 1 (January winter state)
      const firstAirT = dataset.steps[0].T_air;
      const isSubZero = firstAirT <= 0.0;
      const initTsfc = Math.max(0.0, Math.min(firstAirT, 4.0));
      const initState = {
        Tsfc: initTsfc,
        TwML: initTsfc,
        Tbot: 4.0,
        Tmnw: Math.min(initTsfc, 4.0),
        hML: lake.depth,
        CT: 0.5,
        hice: isSubZero ? 0.05 : 0.0,
        Tice: isSubZero ? -1.0 : 0.0,
        hsnow: 0.0,
        Tsnow: 0.0
      };

      const lakeMorph = { depth: lake.depth, fetch: lake.fetch, extinWater: lake.clarity, lat: lake.lat };
      const res = engine.runTimeSeries(dataset.steps, lakeMorph, initState);

      state.isDatasetMode = true;
      state.datasetSeries = dataset.steps;
      state.datasetResults = res.history;
      state.datasetResultsMode = 'curated';
      state.datasetIndex = 0;
      state.history = res.history;

      // Statistics
      let minTsfc = 100, maxTsfc = -100;
      let iceSteps = 0;
      for (const h of res.history) {
        if (h.Tsfc < minTsfc) minTsfc = h.Tsfc;
        if (h.Tsfc > maxTsfc) maxTsfc = h.Tsfc;
        if (h.hice > 0.001) iceSteps++;
      }
      const stepSec = dataset.timeStepSec || 86400;
      const iceDays = Math.round(iceSteps * (stepSec / 86400));

      if (UI.statTsfcMin) UI.statTsfcMin.textContent = `${minTsfc.toFixed(1)} °C`;
      if (UI.statTsfcMax) UI.statTsfcMax.textContent = `${maxTsfc.toFixed(1)} °C`;
      if (UI.statIceDays) UI.statIceDays.textContent = `${iceDays} d`;
      if (UI.statSimTime) UI.statSimTime.textContent = `${res.elapsedMs.toFixed(1)} ms`;

      if (UI.apiScrubber) {
        UI.apiScrubber.max = dataset.steps.length - 1;
        UI.apiScrubber.value = 0;
      }
      if (UI.historyScrubber) {
        UI.historyScrubber.max = dataset.steps.length - 1;
        UI.historyScrubber.value = 0;
      }
      if (UI.apiPlaybackBox) {
        UI.apiPlaybackBox.style.display = 'flex';
      }
      if (UI.historyScrubberBar) {
        UI.historyScrubberBar.style.display = 'flex';
      }
      if (UI.historyHeaderTimePill) {
        UI.historyHeaderTimePill.style.display = 'inline-block';
      }
      if (UI.apiSourcePill) {
        UI.apiSourcePill.style.display = 'inline-block';
        if (dataset.fromCache) {
          UI.apiSourcePill.textContent = 'Offline Cache';
          UI.apiSourcePill.style.color = '#86efac';
          UI.apiSourcePill.style.background = 'rgba(34, 197, 94, 0.15)';
          UI.apiSourcePill.style.borderColor = 'rgba(34, 197, 94, 0.35)';
        } else {
          UI.apiSourcePill.textContent = 'Curated Benchmark';
          UI.apiSourcePill.style.color = '#7dd3fc';
          UI.apiSourcePill.style.background = 'rgba(14, 165, 233, 0.15)';
          UI.apiSourcePill.style.borderColor = 'rgba(14, 165, 233, 0.35)';
        }
      }

      showCuratedStatus(`Completed ${dataset.steps.length} timesteps in ${res.elapsedMs.toFixed(1)} ms (${lake.name})`, "success");

      // Pause continuous generator loop and show initial step
      state.isRunning = false;
      if (UI.btnPlay) UI.btnPlay.textContent = 'Run';
      if (UI.clockDot) UI.clockDot.className = 'clock-dot paused';

      applyDatasetStep(0);
    } catch (err) {
      console.error("Failed to load curated lake benchmark:", err);
      showCuratedStatus(`Error: ${err.message}`, "error");
    } finally {
      if (UI.btnLoadCurated) UI.btnLoadCurated.disabled = false;
    }
  }

  function showPerpetualStatus(msg, type = '') {
    if (!UI.perpetualStatusBox || !UI.perpetualStatusText) return;
    if (!msg) {
      UI.perpetualStatusBox.style.display = 'none';
      return;
    }
    UI.perpetualStatusBox.style.display = 'flex';
    UI.perpetualStatusBox.className = 'api-status-box' + (type ? ' ' + type : '');
    UI.perpetualStatusText.textContent = msg;
  }

  function updatePerpetualLakeCard(lakeKey) {
    if (UI.perpetualCustomCoordsContainer) {
      UI.perpetualCustomCoordsContainer.style.display = 'block';
    }

    if (lakeKey === 'custom_coords') {
      const lat = parseFloat(UI.perpetualLatInput ? UI.perpetualLatInput.value : 52.43) || 52.43;
      const lon = parseFloat(UI.perpetualLonInput ? UI.perpetualLonInput.value : 13.63) || 13.63;
      if (perpetualGeoPicker) {
        perpetualGeoPicker.setCoordinates(lat, lon);
        perpetualGeoPicker.invalidate();
      }
      updatePerpetualCustomClimatology(lat, lon);
      return;
    }

    const info = PERPETUAL_BENCHMARKS[lakeKey];
    if (!info) return;

    if (UI.perpetualLatInput) UI.perpetualLatInput.value = info.lat.toFixed(2);
    if (UI.perpetualLonInput) UI.perpetualLonInput.value = info.lon.toFixed(2);
    if (UI.perpetualElevationInput) UI.perpetualElevationInput.value = 0;

    if (perpetualGeoPicker) {
      perpetualGeoPicker.setCoordinates(info.lat, info.lon);
      perpetualGeoPicker.invalidate();
    }

    if (UI.perpetualName) UI.perpetualName.textContent = info.name;
    if (UI.perpetualRegimePill) {
      UI.perpetualRegimePill.textContent = info.regime;
    }
    if (UI.perpetualDepth) UI.perpetualDepth.textContent = `${info.depth.toFixed(1)} m`;
    if (UI.perpetualFetch) UI.perpetualFetch.textContent = `${Math.round(info.fetch)} m`;
    if (UI.perpetualClarity) UI.perpetualClarity.textContent = `${info.clarity.toFixed(1)} m⁻¹`;
    if (UI.perpetualLat) UI.perpetualLat.textContent = `${info.lat.toFixed(1)}°N`;
    if (UI.perpetualDesc) UI.perpetualDesc.textContent = info.description;
    if (UI.perpetualTairMean) UI.perpetualTairMean.textContent = `T_air: ${info.meanTair.toFixed(1)} °C`;

    const sourceEl = UI.perpetualLakeCard ? UI.perpetualLakeCard.querySelector('.lake-source-tag span') : null;
    if (sourceEl) {
      sourceEl.textContent = 'Source: IGB Berlin Global Reanalysis (2,920 steps, 3h)';
    }
  }

  function updatePerpetualCustomClimatology(lat, lon) {
    if (UI.perpetualName) UI.perpetualName.textContent = `Custom Location (${lat.toFixed(2)}°N, ${lon.toFixed(2)}°E)`;
    if (UI.perpetualDepth) UI.perpetualDepth.textContent = `${state.lakeDepth.toFixed(1)} m`;
    if (UI.perpetualFetch) UI.perpetualFetch.textContent = '2000 m';
    if (UI.perpetualClarity) UI.perpetualClarity.textContent = `${state.waterClarity.toFixed(1)} m⁻¹`;
    if (UI.perpetualLat) UI.perpetualLat.textContent = `${lat.toFixed(1)}°N`;

    const sourceEl = UI.perpetualLakeCard ? UI.perpetualLakeCard.querySelector('.lake-source-tag span') : null;
    if (sourceEl) {
      sourceEl.textContent = 'Source: Global Harmonic Grid (1,156 stations, 5° resolution)';
    }

    const elevation = parseFloat(UI.perpetualElevationInput ? UI.perpetualElevationInput.value : 0) || 0;

    if (globalHarmonicsCache) {
      const harm = interpolateHarmonics(lat, lon, globalHarmonicsCache, elevation);
      if (harm) {
        const t0 = harm[0];
        const a1 = Math.hypot(harm[1], harm[2]);
        const wind = harm[8];
        const solar = harm[7];

        if (UI.perpetualTairMean) UI.perpetualTairMean.textContent = `T_air: ${t0.toFixed(1)} °C`;

        let expRegime = 'Dimictic';
        if (state.lakeDepth < 4.0) {
          expRegime = 'Polymictic';
        } else if (t0 - a1 >= 4.0) {
          expRegime = 'Warm Monomictic';
        } else if (t0 + a1 <= 4.0) {
          expRegime = 'Cold Monomictic';
        } else if (t0 - a1 <= 0.0 && t0 + a1 >= 4.0) {
          expRegime = 'Dimictic';
        } else {
          expRegime = 'Polymictic';
        }
        if (UI.perpetualRegimePill) UI.perpetualRegimePill.textContent = expRegime;
        if (UI.perpetualDesc) {
          UI.perpetualDesc.textContent = `Planetary harmonic climatology interpolated from NOAA GDAS1. Annual range: ${(a1 * 2).toFixed(1)}°C, Mean Solar: ${Math.round(solar)} W/m², Mean Wind: ${wind.toFixed(1)} m/s.`;
        }
      }
    } else {
      if (UI.perpetualDesc) {
        UI.perpetualDesc.textContent = `Custom global coordinates selected on interactive map. Ready to compute equilibrium climatology.`;
      }
    }
  }

  async function fetchPerpetualLake(lakeKey) {
    const info = PERPETUAL_BENCHMARKS[lakeKey];
    if (!info) throw new Error("Unknown perpetual lake: " + lakeKey);

    const candidatePaths = [`data/perpetual/${info.file}`];

    let data = null;
    let lastErr = null;
    for (const p of candidatePaths) {
      try {
        const resp = await fetch(p);
        if (resp.ok) {
          data = await resp.json();
          break;
        }
      } catch (e) {
        lastErr = e;
      }
    }
    if (!data) {
      throw new Error(lastErr ? lastErr.message : `Failed to load perpetual dataset for ${info.name}`);
    }
    return data;
  }

  async function handleRunPerpetual() {
    const lakeKey = UI.perpetualLakeSelect ? UI.perpetualLakeSelect.value : 'custom_coords';
    const isCustom = (lakeKey === 'custom_coords');

    if (UI.btnRunPerpetual) UI.btnRunPerpetual.disabled = true;

    try {
      let dataset = null;
      let lakeMorph = null;
      let lakeDisplayName = '';

      if (isCustom) {
        const lat = parseFloat(UI.perpetualLatInput ? UI.perpetualLatInput.value : 52.43) || 52.43;
        const lon = parseFloat(UI.perpetualLonInput ? UI.perpetualLonInput.value : 13.63) || 13.63;
        const elevation = parseFloat(UI.perpetualElevationInput ? UI.perpetualElevationInput.value : 0) || 0;
        lakeDisplayName = `Custom Location (${lat.toFixed(2)}°, ${lon.toFixed(2)}°)`;
        showPerpetualStatus(`Interpolating global planetary climatology and computing thermal equilibrium for (${lat.toFixed(2)}°, ${lon.toFixed(2)}°)...`, "");

        const harmonicsData = await loadGlobalHarmonics();
        if (!harmonicsData) {
          throw new Error("Planetary harmonic climatology database could not be loaded.");
        }
        const harmParams = interpolateHarmonics(lat, lon, harmonicsData, elevation);
        if (!harmParams) {
          throw new Error("Unable to interpolate harmonic parameters for coordinates.");
        }

        dataset = generateHarmonicPerpetualSeries(lat, lon, harmParams);
        lakeMorph = {
          depth: state.lakeDepth,
          fetch: 2000.0,
          extinWater: state.waterClarity,
          lat
        };
      } else {
        const lake = PERPETUAL_BENCHMARKS[lakeKey];
        if (!lake) return;
        lakeDisplayName = lake.name;
        showPerpetualStatus(`Loading perpetual climatology and computing thermal equilibrium for ${lake.name}...`, "");

        const rawDataset = await fetchPerpetualLake(lakeKey);
        if (!rawDataset.steps || rawDataset.steps.length === 0) {
          throw new Error("Perpetual dataset contains no meteorological records.");
        }

        const dtSec = rawDataset.timeStepSec || 10800.0;
        const totalSteps = rawDataset.steps.length;
        // Rotate 2920 steps so that Hydrological Year begins on Oct 1st (day 274, 273 days from Jan 1 00:00)
        const oct1Offset = Math.min(totalSteps, 273 * Math.round(86400.0 / dtSec));
        const rotatedSteps = oct1Offset < totalSteps
          ? [...rawDataset.steps.slice(oct1Offset), ...rawDataset.steps.slice(0, oct1Offset)]
          : rawDataset.steps;

        const normalizedSteps = rotatedSteps.map((s, idx) => {
          const tHours = idx * (dtSec / 3600.0);
          const tDays = tHours / 24.0;
          const dayOfYear = ((Math.floor(273.0 + tDays)) % 365) + 1;
          const hourOfDay = Math.floor(tHours % 24);
          const virtualYr = (273.0 + tDays) < 365.0 ? 2025 : 2026;
          const dObj = new Date(Date.UTC(virtualYr, 0, dayOfYear, hourOfDay));
          const mo = dObj.getUTCMonth();
          const da = dObj.getUTCDate();
          const moStr = String(mo + 1).padStart(2, '0');
          const daStr = String(da).padStart(2, '0');
          const hrStr = String(hourOfDay).padStart(2, '0');
          const dateStr = `${virtualYr}-${moStr}-${daStr}`;
          const timeStr = `${MONTHS[mo]} ${da} ${hrStr}:00 (Day ${dayOfYear})`;

          if (Array.isArray(s)) {
            return {
              index: idx,
              solar: s[0],
              T_air: s[1],
              ea: s[2],
              wind: s[3],
              cl: s[4],
              del_time: dtSec,
              dayOfYear,
              hourOfDay,
              dateStr,
              timeStr
            };
          } else {
            return {
              ...s,
              index: idx,
              solar: s.solar != null ? s.solar : 0,
              T_air: s.T_air != null ? s.T_air : (s.Tair != null ? s.Tair : 0),
              ea: s.ea != null ? s.ea : 0,
              wind: s.wind != null ? s.wind : 0,
              cl: s.cl != null ? s.cl : 0,
              del_time: s.del_time || dtSec,
              dayOfYear: s.dayOfYear != null ? s.dayOfYear : dayOfYear,
              hourOfDay: s.hourOfDay != null ? s.hourOfDay : hourOfDay,
              dateStr: s.dateStr || dateStr,
              timeStr: s.timeStr || timeStr
            };
          }
        });

        dataset = { steps: normalizedSteps, timeStepSec: dtSec };
        lakeMorph = {
          depth: lake.depth,
          fetch: lake.fetch,
          extinWater: lake.clarity,
          lat: lake.lat
        };

        // Sync lake parameters
        updateLakeDepth(lake.depth);
        if (lake.clarity != null) {
          updateClarityUI(lake.clarity);
        }
      }

      const maxCycles = UI.perpetualMaxCycles ? parseInt(UI.perpetualMaxCycles.value, 10) || 5 : 5;
      const tol = UI.perpetualTol ? parseFloat(UI.perpetualTol.value) || 0.05 : 0.05;

      const res = engine.runPerpetualYear(dataset.steps, lakeMorph, {
        maxIterations: maxCycles,
        tol: tol,
        del_time: dataset.timeStepSec || 10800.0
      });

      // Update convergence UI box
      if (UI.perpetualConvergenceBox) {
        UI.perpetualConvergenceBox.style.display = 'block';
        if (UI.perpetualCyclesBadge) {
          UI.perpetualCyclesBadge.textContent = `${res.cycles} ${res.cycles === 1 ? 'Cycle' : 'Cycles'}`;
        }
        if (UI.perpetualConvergenceText) {
          const lastLog = res.iterationLog[res.iterationLog.length - 1];
          const deltaStr = lastLog ? lastLog.deltaMax.toFixed(4) : tol.toFixed(4);
          UI.perpetualConvergenceText.textContent = res.converged
            ? `Cyclic equilibrium reached in ${res.cycles} cycles (final ΔT = ${deltaStr} °C ≤ tol ${tol} °C) in ${res.elapsedMs.toFixed(1)} ms.`
            : `Completed ${res.cycles} annual cycles (final ΔT = ${deltaStr} °C).`;
        }
        if (UI.perpetualDiagRegime) UI.perpetualDiagRegime.textContent = res.regime.type;
        if (UI.perpetualDiagIce) UI.perpetualDiagIce.textContent = `${res.diagnostics.iceDays} d`;
        if (UI.perpetualDiagHice) UI.perpetualDiagHice.textContent = `${(res.diagnostics.maxHiceM * 100).toFixed(1)} cm`;
        if (UI.perpetualDiagStrat) UI.perpetualDiagStrat.textContent = `${res.diagnostics.stratDays} d`;
        if (UI.perpetualDiagTbot) UI.perpetualDiagTbot.textContent = `${res.diagnostics.meanTbot.toFixed(1)} °C`;
      }

      // Convert history to match dataset results format for timeline scrubber
      state.isDatasetMode = true;
      state.datasetSeries = dataset.steps;
      state.datasetResults = res.history;
      state.datasetResultsMode = 'perpetual';
      state.datasetIndex = 0;
      state.history = res.history;

      if (UI.statTsfcMin) UI.statTsfcMin.textContent = `${res.diagnostics.minTsfc.toFixed(1)} °C`;
      if (UI.statTsfcMax) UI.statTsfcMax.textContent = `${res.diagnostics.maxTsfc.toFixed(1)} °C`;
      if (UI.statIceDays) UI.statIceDays.textContent = `${res.diagnostics.iceDays} d`;
      if (UI.statSimTime) UI.statSimTime.textContent = `${res.elapsedMs.toFixed(1)} ms`;

      if (UI.apiScrubber) {
        UI.apiScrubber.max = res.history.length - 1;
        UI.apiScrubber.value = 0;
      }
      if (UI.historyScrubber) {
        UI.historyScrubber.max = res.history.length - 1;
        UI.historyScrubber.value = 0;
      }
      if (UI.apiPlaybackBox) {
        UI.apiPlaybackBox.style.display = 'flex';
      }
      if (UI.historyScrubberBar) {
        UI.historyScrubberBar.style.display = 'flex';
      }
      if (UI.historyHeaderTimePill) {
        UI.historyHeaderTimePill.style.display = 'inline-block';
      }
      if (UI.apiSourcePill) {
        UI.apiSourcePill.style.display = 'inline-block';
        UI.apiSourcePill.textContent = `Perpetual Equilibrium (${res.regime.type})`;
        UI.apiSourcePill.style.color = '#10b981';
        UI.apiSourcePill.style.background = 'rgba(16, 185, 129, 0.15)';
        UI.apiSourcePill.style.borderColor = 'rgba(16, 185, 129, 0.35)';
      }

      showPerpetualStatus(`Equilibrium converged in ${res.cycles} cycles (${res.elapsedMs.toFixed(1)} ms, ${res.regime.type})`, "success");

      // Pause continuous generator loop and show initial step
      state.isRunning = false;
      if (UI.btnPlay) UI.btnPlay.textContent = 'Run';
      if (UI.clockDot) UI.clockDot.className = 'clock-dot paused';

      applyDatasetStep(0);
    } catch (err) {
      console.error("Failed to run perpetual lake equilibrium:", err);
      showPerpetualStatus(`Error: ${err.message}`, "error");
    } finally {
      if (UI.btnRunPerpetual) UI.btnRunPerpetual.disabled = false;
    }
  }

  function showCustomStatus(msg, type = '') {
    if (!UI.customStatusBox || !UI.customStatusText) return;
    if (!msg) {
      UI.customStatusBox.style.display = 'none';
      return;
    }
    UI.customStatusBox.style.display = 'flex';
    UI.customStatusBox.className = 'api-status-box' + (type ? ' ' + type : '');
    UI.customStatusText.textContent = msg;
  }


  /** Latitude for uploaded-file runs: the custom panel's field, else the location panel. */
  function getCustomLatitude() {
    const fromCustom = UI.customLat ? parseFloat(UI.customLat.value) : NaN;
    if (Number.isFinite(fromCustom) && fromCustom >= -90 && fromCustom <= 90) return fromCustom;
    const fromApi = UI.apiLat ? parseFloat(UI.apiLat.value) : NaN;
    return Number.isFinite(fromApi) ? fromApi : 52.43;
  }

  function handleCustomFileSelected(file) {
    if (!file) return;
    showCustomStatus(`Reading ${file.name} (${(file.size / 1024).toFixed(1)} KB)...`, "");

    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const text = e.target.result;
        const parsed = parseMeteorologicalText(text, file.name);
        state.customParsedData = parsed;

        // Auto detect resolution from the file name or the diurnal solar cycle
        const defaultDelTime = detectCustomTimestep(parsed.steps, file.name);
        assignCustomStepTiming(parsed.steps, defaultDelTime);

        // Update UI
        if (UI.customFileName) UI.customFileName.textContent = file.name;
        if (UI.customFileBadge) UI.customFileBadge.textContent = parsed.detectedFormat;
        if (UI.customRowsCount) UI.customRowsCount.textContent = parsed.rowCount.toLocaleString();
        if (UI.customFileSize) UI.customFileSize.textContent = `${(file.size / 1024).toFixed(1)} KB`;
        if (UI.customStepDetected) UI.customStepDetected.textContent = CUSTOM_STEP_LABELS[defaultDelTime];
        if (UI.customTimestepSelect) UI.customTimestepSelect.value = defaultDelTime.toString();
        if (UI.customFileCard) UI.customFileCard.style.display = 'block';
        if (UI.btnRunCustom) UI.btnRunCustom.disabled = false;

        showCustomStatus(`Successfully parsed ${parsed.rowCount.toLocaleString()} records from ${file.name}. Ready to simulate.`, "success");
      } catch (err) {
        console.error("Custom file parse error:", err);
        showCustomStatus(`Parse error: ${err.message}`, "error");
        if (UI.btnRunCustom) UI.btnRunCustom.disabled = true;
      }
    };
    reader.onerror = () => {
      showCustomStatus("Failed to read file from disk.", "error");
    };
    reader.readAsText(file);
  }

  async function handleLoadSamplePotsdam() {
    showCustomStatus("Fetching Potsdam80-96.dat sample dataset...", "");
    const candidatePaths = [
      '../assets/test_run/Potsdam80-96.dat',   // deployed site: model/ sits next to assets/
      'assets/test_run/Potsdam80-96.dat'
    ];
    let text = null;
    let lastErr = null;
    for (const p of candidatePaths) {
      try {
        const resp = await fetch(p);
        if (resp.ok) {
          text = await resp.text();
          break;
        }
      } catch (e) {
        lastErr = e;
      }
    }
    if (!text) {
      showCustomStatus("Could not load sample file: " + (lastErr ? lastErr.message : "Not found"), "error");
      return;
    }

    try {
      const parsed = parseMeteorologicalText(text, "Potsdam80-96.dat");
      state.customParsedData = parsed;
      assignCustomStepTiming(parsed.steps, 86400);

      if (UI.customFileName) UI.customFileName.textContent = "Potsdam80-96.dat (Sample)";
      if (UI.customFileBadge) UI.customFileBadge.textContent = parsed.detectedFormat;
      if (UI.customRowsCount) UI.customRowsCount.textContent = parsed.rowCount.toLocaleString();
      if (UI.customFileSize) UI.customFileSize.textContent = `${(text.length / 1024).toFixed(1)} KB`;
      if (UI.customStepDetected) UI.customStepDetected.textContent = "Daily (24h)";
      if (UI.customTimestepSelect) UI.customTimestepSelect.value = "86400";
      if (UI.customFileCard) UI.customFileCard.style.display = 'block';
      if (UI.btnRunCustom) UI.btnRunCustom.disabled = false;

      showCustomStatus(`Loaded ${parsed.rowCount.toLocaleString()} records from Potsdam sample. Click Simulate below.`, "success");
    } catch (err) {
      showCustomStatus(`Sample error: ${err.message}`, "error");
    }
  }

  function handleRunCustomSimulation() {
    if (!state.customParsedData || !state.customParsedData.steps || state.customParsedData.steps.length === 0) {
      showCustomStatus("No parsed file data available. Please select a file first.", "error");
      return;
    }

    const parsed = state.customParsedData;
    const selectedDelTime = parseFloat(UI.customTimestepSelect ? UI.customTimestepSelect.value : 86400) || 86400;
    assignCustomStepTiming(parsed.steps, selectedDelTime);

    if (UI.btnRunCustom) UI.btnRunCustom.disabled = true;
    showCustomStatus(`Simulating ${parsed.rowCount.toLocaleString()} steps in FLake WebAssembly...`, "");

    try {
      const firstAirT = parsed.steps[0].T_air;
      const isSubZero = firstAirT <= 0.0;
      const initTsfc = Math.max(0.0, Math.min(firstAirT, 4.0));
      const initState = {
        Tsfc: initTsfc,
        TwML: initTsfc,
        Tbot: 4.0,
        Tmnw: Math.min(initTsfc, 4.0),
        hML: state.lakeDepth,
        CT: 0.5,
        hice: isSubZero ? 0.05 : 0.0,
        Tice: isSubZero ? -1.0 : 0.0,
        hsnow: 0.0,
        Tsnow: 0.0
      };

      const lakeMorph = {
        depth: state.lakeDepth,
        fetch: DEFAULT_FETCH_M,
        extinWater: state.waterClarity,
        lat: getCustomLatitude()
      };
      const res = engine.runTimeSeries(parsed.steps, lakeMorph, initState);

      state.isDatasetMode = true;
      state.datasetSeries = parsed.steps;
      state.datasetResults = res.history;
      state.datasetResultsMode = 'custom';
      state.datasetIndex = 0;
      state.history = res.history;

      // Statistics
      let minTsfc = 100, maxTsfc = -100;
      let iceSteps = 0;
      for (const h of res.history) {
        if (h.Tsfc < minTsfc) minTsfc = h.Tsfc;
        if (h.Tsfc > maxTsfc) maxTsfc = h.Tsfc;
        if (h.hice > 0.001) iceSteps++;
      }
      const stepSec = selectedDelTime || 86400;
      const iceDays = Math.round(iceSteps * (stepSec / 86400));

      if (UI.statTsfcMin) UI.statTsfcMin.textContent = `${minTsfc.toFixed(1)} °C`;
      if (UI.statTsfcMax) UI.statTsfcMax.textContent = `${maxTsfc.toFixed(1)} °C`;
      if (UI.statIceDays) UI.statIceDays.textContent = `${iceDays} d`;
      if (UI.statSimTime) UI.statSimTime.textContent = `${res.elapsedMs.toFixed(1)} ms`;

      if (UI.apiScrubber) {
        UI.apiScrubber.max = parsed.steps.length - 1;
        UI.apiScrubber.value = 0;
      }
      if (UI.historyScrubber) {
        UI.historyScrubber.max = parsed.steps.length - 1;
        UI.historyScrubber.value = 0;
      }
      if (UI.apiPlaybackBox) {
        UI.apiPlaybackBox.style.display = 'flex';
      }
      if (UI.historyScrubberBar) {
        UI.historyScrubberBar.style.display = 'flex';
      }
      if (UI.historyHeaderTimePill) {
        UI.historyHeaderTimePill.style.display = 'inline-block';
      }
      if (UI.apiSourcePill) {
        UI.apiSourcePill.style.display = 'inline-block';
        UI.apiSourcePill.textContent = 'Custom File';
        UI.apiSourcePill.style.color = '#c084fc';
        UI.apiSourcePill.style.background = 'rgba(192, 132, 252, 0.15)';
        UI.apiSourcePill.style.borderColor = 'rgba(192, 132, 252, 0.35)';
      }

      showCustomStatus(`Simulation complete! Processed ${parsed.rowCount.toLocaleString()} timesteps in ${res.elapsedMs.toFixed(1)} ms.`, "success");

      // Pause continuous loop and show step 0
      state.isRunning = false;
      if (UI.btnPlay) UI.btnPlay.textContent = 'Run';
      if (UI.clockDot) UI.clockDot.className = 'clock-dot paused';

      applyDatasetStep(0);
    } catch (err) {
      console.error("Custom simulation error:", err);
      showCustomStatus(`Simulation error: ${err.message}`, "error");
    } finally {
      if (UI.btnRunCustom) UI.btnRunCustom.disabled = false;
    }
  }

  function showApiStatus(msg, type = '') {
    if (!UI.apiStatusBox || !UI.apiStatusText) return;
    if (!msg) {
      UI.apiStatusBox.style.display = 'none';
      return;
    }
    UI.apiStatusBox.style.display = 'flex';
    UI.apiStatusBox.className = 'api-status-box' + (type ? ' ' + type : '');
    UI.apiStatusText.textContent = msg;
  }


  async function handleFetchApiWeather() {
    const lat = parseFloat(UI.apiLat.value);
    const lon = parseFloat(UI.apiLon.value);
    const period = UI.apiPeriod.value;
    const periodOptions = {};
    if (period === 'years') {
      periodOptions.fromYear = parseInt(UI.apiYearFrom.value, 10);
      periodOptions.toYear = parseInt(UI.apiYearTo.value, 10);
      const rangeError = validateYearRange(periodOptions.fromYear, periodOptions.toYear);
      if (rangeError) {
        showApiStatus(rangeError, "error");
        return;
      }
    }

    if (isNaN(lat) || lat < -90 || lat > 90) {
      showApiStatus("Please enter a valid latitude (-90 to 90).", "error");
      return;
    }
    if (isNaN(lon) || lon < -180 || lon > 180) {
      showApiStatus("Please enter a valid longitude (-180 to 180).", "error");
      return;
    }

    const hydroRange = getHydrologicalYearDates();
    const periodKey = period === 'years' ? `years-${periodOptions.fromYear}-${periodOptions.toYear}` : period;
    const cacheId = (period === 'pastYear' || period === 'latestYear')
      ? `api-v2:${lat.toFixed(2)}:${lon.toFixed(2)}:${period}:${hydroRange.startYear}-${hydroRange.endYear}`
      : `api-v2:${lat.toFixed(2)}:${lon.toFixed(2)}:${periodKey}`;
    UI.btnFetchApi.disabled = true;

    try {
      let steps;
      let fromLocalCache = false;
      let providerName = 'Open-Meteo ERA5';
      let filledValues = 0;

      if (period === 'climatology') {
        showApiStatus(`Synthesizing annual meteorological series from offline Earth climatology for (${lat.toFixed(2)}°, ${lon.toFixed(2)}°)...`, "offline");
        const climResult = generateSynopticClimateSeries(lat, lon, 'climatology', globalHarmonicsCache);
        steps = climResult.steps;
        providerName = 'Offline Climatology';
        await WeatherCache.set(cacheId, steps, { lat, lon, period, source: providerName });
      } else {
        showApiStatus(`Requesting weather data for (${lat.toFixed(2)}°, ${lon.toFixed(2)}°)...`, "");
        try {
          const netResult = await fetchOpenMeteoSeries(lat, lon, period, periodOptions);
          steps = netResult.steps;
          providerName = 'Open-Meteo ERA5';
          filledValues = netResult.filledValues || 0;
          await WeatherCache.set(cacheId, steps, { lat, lon, period, source: providerName });
        } catch (openMeteoErr) {
          console.warn("Open-Meteo failed, attempting fallback to NASA POWER:", openMeteoErr);
          try {
            showApiStatus(`Open-Meteo unavailable (${openMeteoErr.message}). Querying NASA POWER global reanalysis...`, "info");
            const nasaResult = await fetchNasaPowerSeries(lat, lon, period, periodOptions);
            steps = nasaResult.steps;
            providerName = 'NASA POWER';
            filledValues = nasaResult.filledValues || 0;
            await WeatherCache.set(cacheId, steps, { lat, lon, period, source: providerName });
          } catch (nasaErr) {
            console.warn("NASA POWER failed, attempting offline cache fallback:", nasaErr);
            const cached = await WeatherCache.get(cacheId);
            if (cached && cached.steps && cached.steps.length > 0) {
              steps = cached.steps;
              fromLocalCache = true;
              providerName = 'Offline Cache';
              showApiStatus(`Weather APIs unavailable. Restored ${steps.length} hours from local offline cache.`, "offline");
            } else {
              // Self-contained Earth climatology generator fallback
              showApiStatus(`APIs unreachable and no cache found. Synthesizing series using offline Earth climatology for (${lat.toFixed(2)}°, ${lon.toFixed(2)}°)...`, "offline");
              const climResult = generateSynopticClimateSeries(lat, lon, period, globalHarmonicsCache, periodOptions);
              steps = climResult.steps;
              providerName = 'Offline Climatology';
              await WeatherCache.set(cacheId, steps, { lat, lon, period, source: providerName });
            }
          }
        }
      }

      if (!fromLocalCache && period !== 'climatology') {
        const gapNote = filledValues > 0
          ? ` ${filledValues.toLocaleString()} missing values were filled from neighbouring hours.`
          : '';
        showApiStatus(`Received ${steps.length} hours of weather data (${providerName}).${gapNote} Running FLake WebAssembly simulation...`, filledValues > 0 ? "info" : "");
      }

      // Initial conditions adaptive to starting season and air temperature
      const firstAirT = steps[0].T_air;
      const isSubZero = firstAirT <= 0.0;
      const initTsfc = isSubZero ? 0.0 : Math.min(firstAirT, 20.0);
      const isWarm = initTsfc > 4.0;
      const initState = {
        Tsfc: initTsfc,
        TwML: initTsfc,
        Tbot: 4.0,
        Tmnw: isSubZero ? 2.0 : isWarm ? (initTsfc + 4.0) / 2 : Math.min(initTsfc, 4.0),
        hML: isSubZero ? state.lakeDepth : isWarm ? Math.max(1.5, Math.min(state.lakeDepth * 0.4, 10.0)) : state.lakeDepth,
        CT: 0.5,
        hice: isSubZero ? 0.05 : 0.0,
        Tice: isSubZero ? -1.0 : 0.0,
        hsnow: 0.0,
        Tsnow: 0.0
      };

      const res = engine.runTimeSeries(steps, {
        depth: state.lakeDepth,
        fetch: DEFAULT_FETCH_M,
        extinWater: state.waterClarity,
        lat
      }, initState);

      state.isDatasetMode = true;
      state.datasetSeries = steps;
      state.datasetResults = res.history;
      state.datasetResultsMode = 'api';
      state.datasetIndex = 0;
      state.history = res.history;

      // Calculate statistics
      let minTsfc = 100, maxTsfc = -100;
      let iceHours = 0;
      for (let h of res.history) {
        if (h.Tsfc < minTsfc) minTsfc = h.Tsfc;
        if (h.Tsfc > maxTsfc) maxTsfc = h.Tsfc;
        if (h.hice > 0.001) iceHours++;
      }
      const iceDays = Math.round(iceHours / 24);

      UI.statTsfcMin.textContent = `${minTsfc.toFixed(1)} °C`;
      UI.statTsfcMax.textContent = `${maxTsfc.toFixed(1)} °C`;
      UI.statIceDays.textContent = `${iceDays} d`;
      UI.statSimTime.textContent = `${res.elapsedMs.toFixed(1)} ms`;

      UI.apiScrubber.max = steps.length - 1;
      UI.apiScrubber.value = 0;
      if (UI.historyScrubber) {
        UI.historyScrubber.max = steps.length - 1;
        UI.historyScrubber.value = 0;
      }
      UI.apiPlaybackBox.style.display = 'flex';
      if (UI.historyScrubberBar) {
        UI.historyScrubberBar.style.display = 'flex';
      }
      if (UI.historyHeaderTimePill) {
        UI.historyHeaderTimePill.style.display = 'inline-block';
      }

      if (UI.apiSourcePill) {
        UI.apiSourcePill.style.display = 'inline-block';
        if (fromLocalCache) {
          UI.apiSourcePill.textContent = 'Offline Cache';
          UI.apiSourcePill.style.color = '#fde68a';
          UI.apiSourcePill.style.background = 'rgba(245, 158, 11, 0.15)';
          UI.apiSourcePill.style.borderColor = 'rgba(245, 158, 11, 0.35)';
        } else if (providerName === 'NASA POWER') {
          UI.apiSourcePill.textContent = 'NASA POWER';
          UI.apiSourcePill.style.color = '#38bdf8';
          UI.apiSourcePill.style.background = 'rgba(56, 189, 248, 0.15)';
          UI.apiSourcePill.style.borderColor = 'rgba(56, 189, 248, 0.35)';
        } else if (providerName === 'Offline Climatology') {
          UI.apiSourcePill.textContent = 'Offline Climatology';
          UI.apiSourcePill.style.color = '#c084fc';
          UI.apiSourcePill.style.background = 'rgba(192, 132, 252, 0.15)';
          UI.apiSourcePill.style.borderColor = 'rgba(192, 132, 252, 0.35)';
        } else {
          UI.apiSourcePill.textContent = 'Open-Meteo ERA5';
          UI.apiSourcePill.style.color = '#86efac';
          UI.apiSourcePill.style.background = 'rgba(34, 197, 94, 0.15)';
          UI.apiSourcePill.style.borderColor = 'rgba(34, 197, 94, 0.35)';
        }
      }

      if (fromLocalCache) {
        showApiStatus(`Simulation complete! Processed ${steps.length} hours from offline cache in ${res.elapsedMs.toFixed(1)} ms.`, "success");
      } else {
        showApiStatus(`Simulation complete! ${steps.length} hours processed via ${providerName} in ${res.elapsedMs.toFixed(1)} ms (cached locally).`, "success");
      }

      // Pause continuous generator loop and display first step
      state.isRunning = false;
      UI.btnPlay.textContent = 'Run';
      UI.clockDot.className = 'clock-dot paused';

      applyDatasetStep(0);

    } catch (err) {
      console.error("Open-Meteo fetch/simulation error:", err);
      showApiStatus(`Error: ${err.message}`, "error");
    } finally {
      UI.btnFetchApi.disabled = false;
    }
  }

  function applyDatasetStep(idx) {
    if (!state.datasetResults || !state.datasetResults[idx]) return;
    const res = state.datasetResults[idx];
    const forcing = state.datasetSeries[idx];

    state.datasetIndex = idx;
    if (UI.apiScrubber) UI.apiScrubber.value = idx;
    if (UI.historyScrubber) UI.historyScrubber.value = idx;
    engine.setState(res);
    engine.simulatedHours = idx;
    engine.dayOfYear = res.dayOfYear != null ? res.dayOfYear : 1;
    engine.hourOfDay = res.hourOfDay != null ? res.hourOfDay : 0;
    const timeLabel = res.timeStr || getSimulatedDateString(engine.dayOfYear, engine.hourOfDay);
    if (UI.apiTimePill) UI.apiTimePill.textContent = timeLabel;
    if (UI.historyScrubberTime) UI.historyScrubberTime.textContent = timeLabel;
    if (UI.historyHeaderTimePill) UI.historyHeaderTimePill.textContent = timeLabel;

    updateTelemetry(res, forcing);
    renderLakeColumn();
    renderProfilePlot();
    renderHistoryChart();
  }

  function updateTelemetry(res, forcing) {
    UI.teleTsfc.textContent = res.Tsfc.toFixed(1);
    UI.teleTwML.textContent = res.TwML.toFixed(1);
    UI.teleTbot.textContent = res.Tbot.toFixed(1);
    UI.teleTmnw.textContent = res.Tmnw.toFixed(1);
    UI.teleHml.textContent = res.hML.toFixed(1);
    UI.teleHice.textContent = (res.hice * 100).toFixed(1);
    UI.teleCt.textContent = res.CT.toFixed(3);

    if (state.isDatasetMode && forcing && forcing.timeStr) {
      UI.clockText.textContent = forcing.timeStr;
    } else {
      UI.clockText.textContent = getSimulatedDateString(engine.dayOfYear, engine.hourOfDay);
    }

    const regime = engine.getRegime();
    UI.regimeBadge.textContent = regime.label;
    UI.regimeBadge.className = 'regime-badge ' + regime.badgeClass;
    UI.regimeDesc.textContent = regime.desc;

    const tAir = (forcing && forcing.T_air != null) ? forcing.T_air : (forcing && forcing.Tair != null ? forcing.Tair : state.baseAirTemp);
    const sol = (forcing && forcing.solar != null) ? forcing.solar : state.baseSolar;
    const wnd = (forcing && forcing.wind != null) ? forcing.wind : state.baseWind;
    state.currentForcingWind = wnd;
    if (UI.valAirTemp) UI.valAirTemp.textContent = `${tAir.toFixed(1)} °C`;
    if (UI.valSolar) UI.valSolar.textContent = `${Math.round(sol)} W/m²`;
    if (UI.valWind && state.isDatasetMode) UI.valWind.textContent = `${wnd.toFixed(1)} m/s`;
  }


  function updateLakeDepth(depth, updateInput = true, updateSlider = true) {
    const d = Math.max(0.5, Math.min(2500, depth));
    state.lakeDepth = d;
    if (updateInput && UI.inputDepth) {
      UI.inputDepth.value = d.toFixed(1);
    }
    if (UI.valDepth) {
      UI.valDepth.textContent = `${d.toFixed(1)} m`;
    }
    if (updateSlider && UI.sliderDepth) {
      if (d > 100) {
        UI.sliderDepth.max = Math.ceil(d * 1.25);
      } else {
        UI.sliderDepth.max = 100;
      }
      UI.sliderDepth.value = d;
    }
    engine.setLakeParameters({ depth: d });
    renderAll();
  }

  /**
   * Determine simulation history index from horizontal client coordinate and canvas bounding rect.
   * Clamps gracefully across left/right axis padding margins.
   */
  function getHistoryIndexFromCoords(clientX, rect, historyLength = null) {
    const len = historyLength != null ? historyLength : (state.history ? state.history.length : 0);
    if (!rect || len < 2) return null;
    const mouseX = clientX - rect.left;
    const padLeft = 45;
    const padRight = 85;
    const chartW = rect.width - padLeft - padRight;
    if (chartW <= 0) return null;

    const clampedX = Math.max(padLeft, Math.min(padLeft + chartW, mouseX));
    const ratio = (clampedX - padLeft) / chartW;
    const idx = Math.min(len - 1, Math.max(0, Math.round(ratio * (len - 1))));
    return idx;
  }


  function renderAll() {
    if (state.activeTab === 'simulation') {
      renderLakeColumn();
      renderProfilePlot();
      renderHistoryChart();
    } else if (state.activeTab === 'calculator' && state.lastCalcResult) {
      renderCalcProfilePlot(state.lastCalcResult.profile);
    }
  }

  // Redraw only when something may have changed: after any user interaction, a resize,
  // a simulation step, or a change of the data being shown. Idle tabs then cost nothing.
  let renderDirty = true;
  let renderUntil = 0; // keep drawing briefly after an event, so CSS transitions settle
  let lastRenderKey = '';
  let lastRenderHistory = null;
  let lastRenderCalc = null;

  function requestRender() {
    renderDirty = true;
    renderUntil = performance.now() + 600;
  }

  ['pointermove', 'pointerdown', 'pointerup', 'pointerleave', 'click', 'input', 'change', 'keydown', 'wheel']
    .forEach(type => document.addEventListener(type, requestRender, { capture: true, passive: true }));
  window.addEventListener('resize', requestRender);
  if (window.ResizeObserver) {
    const canvasResizeObserver = new ResizeObserver(requestRender);
    document.querySelectorAll('canvas').forEach(c => {
      if (c.parentElement) canvasResizeObserver.observe(c.parentElement);
    });
  }

  function renderKey() {
    return [
      state.activeTab, state.isRunning, state.history.length, state.datasetIndex,
      state.hoverHistoryIndex, engine.simulatedHours, engine.lakeDepth, state.isDatasetMode
    ].join('|');
  }

  function animationLoop(timestamp) {
    if (state.activeTab === 'simulation' && state.isRunning && engine.isReady) {
      const interval = 1000 / state.speed;
      if (!state.lastStepTime || timestamp - state.lastStepTime >= interval) {
        stepSimulation();
        state.lastStepTime = timestamp;
        renderDirty = true;
      }
    }

    const key = renderKey();
    if (renderDirty || timestamp < renderUntil || key !== lastRenderKey || state.history !== lastRenderHistory || state.lastCalcResult !== lastRenderCalc) {
      renderAll();
      renderDirty = false;
      lastRenderKey = key;
      lastRenderHistory = state.history;
      lastRenderCalc = state.lastCalcResult;
    }
    requestAnimationFrame(animationLoop);
  }

  function applyPreset(presetKey, switchTab = true) {
    state.preset = presetKey;
    state.annualCycle = (presetKey === 'annual');
    state.isDatasetMode = false;
    if (UI.apiPlaybackBox) UI.apiPlaybackBox.style.display = 'none';
    if (UI.apiSourcePill) UI.apiSourcePill.style.display = 'none';

    if (switchTab && UI.tabForcingManual) {
      state.forcingMode = 'manual';
      UI.tabForcingManual.classList.add('active');
      if (UI.tabForcingCurated) UI.tabForcingCurated.classList.remove('active');
      if (UI.tabForcingApi) UI.tabForcingApi.classList.remove('active');
      if (UI.tabForcingCustom) UI.tabForcingCustom.classList.remove('active');
      UI.panelForcingManual.style.display = 'block';
      if (UI.panelForcingCurated) UI.panelForcingCurated.style.display = 'none';
      if (UI.panelForcingApi) UI.panelForcingApi.style.display = 'none';
      if (UI.panelForcingCustom) UI.panelForcingCustom.style.display = 'none';
    }

    document.querySelectorAll('.preset-chip').forEach(el => el.classList.remove('active'));
    const btn = document.getElementById(`preset-${presetKey}`);
    if (btn) btn.classList.add('active');

    if (presetKey === 'summer') {
      state.baseAirTemp = 24.0;
      state.baseSolar = 650.0;
      state.baseWind = 2.5;
      state.snowRate = 0.0;
      engine.resetState('summer');
    } else if (presetKey === 'autumn') {
      state.baseAirTemp = 6.0;
      state.baseSolar = 120.0;
      state.baseWind = 8.5;
      state.snowRate = 0.0;
      engine.resetState('autumn');
    } else if (presetKey === 'winter') {
      state.baseAirTemp = -10.0;
      state.baseSolar = 30.0;
      state.baseWind = 3.5;
      state.snowRate = 0.1 / 3600.0;
      engine.resetState('winter');
    } else if (presetKey === 'spring') {
      state.baseAirTemp = 13.0;
      state.baseSolar = 450.0;
      state.baseWind = 3.0;
      state.snowRate = 0.0;
      engine.resetState('spring');
    } else if (presetKey === 'annual') {
      state.baseAirTemp = 14.5;
      state.baseSolar = 350.0;
      state.baseWind = 3.5;
      state.snowRate = 0.0;
      engine.resetState('autumn');
      engine.dayOfYear = 274; // Hydrological year starts Oct 1st
      engine.hourOfDay = 12;
    }

    UI.sliderAirTemp.value = state.baseAirTemp;
    UI.valAirTemp.textContent = `${state.baseAirTemp.toFixed(1)} °C`;
    UI.sliderSolar.value = state.baseSolar;
    UI.valSolar.textContent = `${Math.round(state.baseSolar)} W/m²`;
    UI.sliderWind.value = state.baseWind;
    UI.valWind.textContent = `${state.baseWind.toFixed(1)} m/s`;
    UI.sliderSnow.value = (state.snowRate * 3600.0).toFixed(1);
    UI.valSnow.textContent = `${(state.snowRate * 3600.0).toFixed(1)} mm/h`;

    state.history = [];
    const forcing = getInstantaneousForcing();
    const res = engine.step(forcing);
    state.history.push({
      hour: engine.simulatedHours,
      dayOfYear: engine.dayOfYear,
      hourOfDay: engine.hourOfDay,
      Tsfc: res.Tsfc,
      TwML: res.TwML,
      Tbot: res.Tbot,
      Tmnw: res.Tmnw,
      hML: res.hML,
      hice: res.hice,
      hsnow: res.hsnow,
      Tair: forcing.T_air
    });
    updateTelemetry(res, forcing);
    renderLakeColumn();
    renderProfilePlot();
    renderHistoryChart();

    // Ensure model stays paused until user triggers run
    state.isRunning = false;
    if (UI.btnPlay) UI.btnPlay.textContent = 'Run';
    if (UI.clockDot) UI.clockDot.className = 'clock-dot paused';
  }

  /**
   * Reads the Direct Model Calculator inputs and executes the calculation.
   */
  function executeDirectCalculation(numSteps = 1) {
    const initialState = {
      Tsfc: parseFloat(UI.calcInitTsfc.value),
      TwML: parseFloat(UI.calcInitTwml.value),
      Tbot: parseFloat(UI.calcInitTbot.value),
      Tmnw: parseFloat(UI.calcInitTmnw.value),
      hML: parseFloat(UI.calcInitHml.value),
      CT: parseFloat(UI.calcInitCt.value),
      hice: parseFloat(UI.calcInitHice.value) / 100.0, // convert cm to m
      hsnow: parseFloat(UI.calcInitHsnow.value) / 100.0
    };

    const forcing = {
      T_air: parseFloat(UI.calcForceTair.value),
      solar: parseFloat(UI.calcForceSolar.value),
      wind: parseFloat(UI.calcForceWind.value),
      del_time: parseFloat(UI.calcForceDeltime.value)
    };

    const lakeParams = {
      depth: parseFloat(UI.calcLakeDepth.value),
      extinWater: parseFloat(UI.calcLakeExtin.value),
      fetch: 1500.0
    };

    try {
      const result = engine.runDirectCalculation(initialState, forcing, lakeParams, numSteps);
      state.lastCalcResult = result;

      // Update timing & status banner
      UI.calcStatusBadge.textContent = "Computed";
      UI.calcStatusBadge.className = "regime-badge badge-turnover";
      UI.calcTimingBanner.textContent = `Evaluated ${numSteps} timestep(s) in ${result.elapsedMs.toFixed(3)} ms via WebAssembly`;

      // Format delta badge
      function deltaBadge(diff, unit = '', digits = 2) {
        if (Math.abs(diff) < 0.001) {
          return `<span class="delta-badge delta-zero">0.00 ${unit}</span>`;
        }
        const sign = diff > 0 ? '+' : '';
        const cls = diff > 0 ? 'delta-pos' : 'delta-neg';
        return `<span class="delta-badge ${cls}">${sign}${diff.toFixed(digits)} ${unit}</span>`;
      }

      // Populate results table
      const b = result.before;
      const a = result.after;
      const d = result.delta;

      UI.calcResultsTbody.innerHTML = `
        <tr>
          <td>Surface Temp (T_sfc)</td>
          <td>${b.Tsfc.toFixed(2)} °C</td>
          <td><b>${a.Tsfc.toFixed(2)} °C</b></td>
          <td>${deltaBadge(d.Tsfc, '°C')}</td>
        </tr>
        <tr>
          <td>Mixed Layer Temp (T_wML)</td>
          <td>${b.TwML.toFixed(2)} °C</td>
          <td><b>${a.TwML.toFixed(2)} °C</b></td>
          <td>${deltaBadge(d.TwML, '°C')}</td>
        </tr>
        <tr>
          <td>Bottom Temp (T_bot)</td>
          <td>${b.Tbot.toFixed(2)} °C</td>
          <td><b>${a.Tbot.toFixed(2)} °C</b></td>
          <td>${deltaBadge(d.Tbot, '°C')}</td>
        </tr>
        <tr>
          <td>Mean Lake Temp (T_mnw)</td>
          <td>${b.Tmnw.toFixed(2)} °C</td>
          <td><b>${a.Tmnw.toFixed(2)} °C</b></td>
          <td>${deltaBadge(d.Tmnw, '°C')}</td>
        </tr>
        <tr>
          <td>Mixed Layer Depth (h_ML)</td>
          <td>${b.hML.toFixed(2)} m</td>
          <td><b>${a.hML.toFixed(2)} m</b></td>
          <td>${deltaBadge(d.hML, 'm')}</td>
        </tr>
        <tr>
          <td>Ice Thickness (h_ice)</td>
          <td>${(b.hice * 100).toFixed(2)} cm</td>
          <td><b>${(a.hice * 100).toFixed(2)} cm</b></td>
          <td>${deltaBadge(d.hice * 100, 'cm')}</td>
        </tr>
        <tr>
          <td>Thermocline Shape (C_T)</td>
          <td>${b.CT.toFixed(3)}</td>
          <td><b>${a.CT.toFixed(3)}</b></td>
          <td>${deltaBadge(d.CT, '', 3)}</td>
        </tr>
      `;

      // Render profile plot
      renderCalcProfilePlot(result.profile);

      // Fill JSON output
      const jsonExport = {
        timesteps: numSteps,
        elapsedMs: parseFloat(result.elapsedMs.toFixed(4)),
        lakeMorphometry: result.lakeParams,
        atmosphericForcing: result.forcing,
        initialState: b,
        finalState: a,
        delta: d
      };
      UI.calcJsonOutput.value = JSON.stringify(jsonExport, null, 2);

    } catch (err) {
      console.error("Direct calculation error:", err);
      UI.calcTimingBanner.textContent = `Error: ${err.message}`;
    }
  }

  function setupEventListeners() {
    // Mode tabs switching
    UI.tabSimulation.addEventListener('click', () => {
      state.activeTab = 'simulation';
      UI.tabSimulation.classList.add('active');
      UI.tabCalculator.classList.remove('active');
      UI.viewSimulation.style.display = 'block';
      UI.viewCalculator.style.display = 'none';
      UI.headerSimControls.style.display = 'flex';
      renderAll();
    });

    UI.tabCalculator.addEventListener('click', () => {
      state.activeTab = 'calculator';
      UI.tabCalculator.classList.add('active');
      UI.tabSimulation.classList.remove('active');
      UI.viewSimulation.style.display = 'none';
      UI.viewCalculator.style.display = 'block';
      UI.headerSimControls.style.display = 'none';

      // Automatically run one calculation if none has been run yet
      if (!state.lastCalcResult) {
        executeDirectCalculation(1);
      } else {
        renderCalcProfilePlot(state.lastCalcResult.profile);
      }
    });

    // Direct Calculator button events
    UI.btnCalcStep.addEventListener('click', () => {
      executeDirectCalculation(1);
    });

    UI.btnCalcNSteps.addEventListener('click', () => {
      const n = Math.max(1, Math.min(720, parseInt(UI.calcStepsCount.value, 10) || 24));
      executeDirectCalculation(n);
    });

    UI.btnCalcCopySim.addEventListener('click', () => {
      const s = engine.state;
      UI.calcInitTsfc.value = s.Tsfc.toFixed(2);
      UI.calcInitTwml.value = s.TwML.toFixed(2);
      UI.calcInitTbot.value = s.Tbot.toFixed(2);
      UI.calcInitTmnw.value = s.Tmnw.toFixed(2);
      UI.calcInitHml.value = s.hML.toFixed(2);
      UI.calcInitCt.value = s.CT.toFixed(3);
      UI.calcInitHice.value = (s.hice * 100).toFixed(2);
      UI.calcInitHsnow.value = (s.hsnow * 100).toFixed(2);

      UI.calcForceTair.value = state.baseAirTemp.toFixed(1);
      UI.calcForceSolar.value = Math.round(state.baseSolar);
      UI.calcForceWind.value = state.baseWind.toFixed(1);
      UI.calcLakeDepth.value = engine.lakeDepth.toFixed(1);
      UI.calcLakeExtin.value = engine.extinWater.toFixed(1);

      executeDirectCalculation(1);
    });

    UI.btnCalcApplySim.addEventListener('click', () => {
      if (state.lastCalcResult && state.lastCalcResult.after) {
        const a = state.lastCalcResult.after;
        const K = 273.15;
        const mv = engine.memView;
        const p = engine.ptrs;

        engine.state = { ...a };
        mv.setFloat64(p.T_sfc_p, a.Tsfc + K, true);
        mv.setFloat64(p.T_wML_in, a.TwML + K, true);
        mv.setFloat64(p.T_mnw_in, a.Tmnw + K, true);
        mv.setFloat64(p.T_bot_in, a.Tbot + K, true);
        mv.setFloat64(p.h_ML_in, a.hML, true);
        mv.setFloat64(p.C_T_in, a.CT, true);
        mv.setFloat64(p.h_ice_in, a.hice, true);
        mv.setFloat64(p.T_ice_in, a.Tice + K, true);
        mv.setFloat64(p.h_snow_in, a.hsnow, true);
        mv.setFloat64(p.T_snow_in, a.Tsnow + K, true);

        // Switch to simulation view to observe
        UI.tabSimulation.click();
      }
    });

    UI.btnCalcPresetSummer.addEventListener('click', () => {
      UI.calcInitTsfc.value = "18.0";
      UI.calcInitTwml.value = "18.0";
      UI.calcInitTbot.value = "4.2";
      UI.calcInitTmnw.value = "11.0";
      UI.calcInitHml.value = "3.2";
      UI.calcInitCt.value = "0.65";
      UI.calcInitHice.value = "0.0";
      UI.calcInitHsnow.value = "0.0";
      UI.calcForceTair.value = "26.0";
      UI.calcForceSolar.value = "750";
      UI.calcForceWind.value = "2.0";
      executeDirectCalculation(1);
    });

    UI.btnCalcPresetWinter.addEventListener('click', () => {
      UI.calcInitTsfc.value = "-2.0";
      UI.calcInitTwml.value = "0.0";
      UI.calcInitTbot.value = "3.9";
      UI.calcInitTmnw.value = "1.8";
      UI.calcInitHml.value = "10.0";
      UI.calcInitCt.value = "0.55";
      UI.calcInitHice.value = "5.0";
      UI.calcInitHsnow.value = "1.0";
      UI.calcForceTair.value = "-12.0";
      UI.calcForceSolar.value = "30";
      UI.calcForceWind.value = "3.5";
      executeDirectCalculation(1);
    });

    UI.btnCopyJson.addEventListener('click', () => {
      navigator.clipboard.writeText(UI.calcJsonOutput.value).then(() => {
        UI.btnCopyJson.textContent = "Copied!";
        setTimeout(() => { UI.btnCopyJson.textContent = "Copy JSON"; }, 2000);
      });
    });

    // Simulation Controls
    UI.btnPlay.addEventListener('click', () => {
      if (state.forcingMode === 'api' && (!state.datasetResults || state.datasetResults.length === 0)) {
        handleFetchApiWeather();
        return;
      }
      if (state.forcingMode === 'curated' && (!state.datasetResults || state.datasetResults.length === 0)) {
        handleLoadCuratedLake();
        return;
      }
      if (state.forcingMode === 'perpetual' && (!state.datasetResults || state.datasetResults.length === 0)) {
        handleRunPerpetual();
        return;
      }
      state.isRunning = !state.isRunning;
      UI.btnPlay.textContent = state.isRunning ? 'Pause' : 'Run';
      UI.clockDot.className = 'clock-dot' + (state.isRunning ? '' : ' paused');
    });

    UI.btnStep.addEventListener('click', () => {
      state.isRunning = false;
      UI.btnPlay.textContent = 'Run';
      UI.clockDot.className = 'clock-dot paused';
      if (state.isDatasetMode && state.datasetResults.length > 0) {
        applyDatasetStep(Math.min(state.datasetResults.length - 1, state.datasetIndex + 1));
      } else {
        stepSimulation();
      }
    });

    UI.btnDay.addEventListener('click', () => {
      if (state.isDatasetMode && state.datasetResults.length > 0) {
        applyDatasetStep(Math.min(state.datasetResults.length - 1, state.datasetIndex + 24));
      } else {
        for (let i = 0; i < 24; i++) stepSimulation();
      }
    });

    UI.btnReset.addEventListener('click', () => {
      if (state.isDatasetMode) {
        applyDatasetStep(0);
      } else {
        applyPreset(state.preset, false);
      }
    });

    UI.speedSelect.addEventListener('change', (e) => {
      state.speed = parseInt(e.target.value, 10);
    });

    // Forcing Mode switching
    if (UI.tabForcingManual) {
      UI.tabForcingManual.addEventListener('click', () => {
        state.forcingMode = 'manual';
        state.isDatasetMode = false;
        UI.tabForcingManual.classList.add('active');
        if (UI.tabForcingCurated) UI.tabForcingCurated.classList.remove('active');
        if (UI.tabForcingPerpetual) UI.tabForcingPerpetual.classList.remove('active');
        if (UI.tabForcingApi) UI.tabForcingApi.classList.remove('active');
        if (UI.tabForcingCustom) UI.tabForcingCustom.classList.remove('active');
        UI.panelForcingManual.style.display = 'block';
        if (UI.panelForcingCurated) UI.panelForcingCurated.style.display = 'none';
        if (UI.panelForcingPerpetual) UI.panelForcingPerpetual.style.display = 'none';
        if (UI.panelForcingApi) UI.panelForcingApi.style.display = 'none';
        if (UI.panelForcingCustom) UI.panelForcingCustom.style.display = 'none';
        if (UI.apiPlaybackBox) UI.apiPlaybackBox.style.display = 'none';
        if (UI.historyScrubberBar) UI.historyScrubberBar.style.display = 'none';
        if (UI.historyHeaderTimePill) UI.historyHeaderTimePill.style.display = 'none';
        if (UI.apiSourcePill) UI.apiSourcePill.style.display = 'none';
        updateForcingModeContext('manual');
        UI.btnPlay.textContent = state.isRunning ? 'Pause' : 'Run';
        UI.clockDot.className = 'clock-dot' + (state.isRunning ? '' : ' paused');
      });
    }

    if (UI.tabForcingCurated) {
      UI.tabForcingCurated.addEventListener('click', () => {
        state.forcingMode = 'curated';
        UI.tabForcingCurated.classList.add('active');
        if (UI.tabForcingManual) UI.tabForcingManual.classList.remove('active');
        if (UI.tabForcingPerpetual) UI.tabForcingPerpetual.classList.remove('active');
        if (UI.tabForcingApi) UI.tabForcingApi.classList.remove('active');
        if (UI.tabForcingCustom) UI.tabForcingCustom.classList.remove('active');
        UI.panelForcingCurated.style.display = 'block';
        if (UI.panelForcingManual) UI.panelForcingManual.style.display = 'none';
        if (UI.panelForcingPerpetual) UI.panelForcingPerpetual.style.display = 'none';
        if (UI.panelForcingApi) UI.panelForcingApi.style.display = 'none';
        if (UI.panelForcingCustom) UI.panelForcingCustom.style.display = 'none';
        updateForcingModeContext('curated');
        if (state.datasetResults && state.datasetResults.length > 0 && state.datasetResultsMode === 'curated') {
          state.isDatasetMode = true;
          if (UI.apiPlaybackBox) UI.apiPlaybackBox.style.display = 'flex';
          if (UI.historyScrubberBar) UI.historyScrubberBar.style.display = 'flex';
          if (UI.historyHeaderTimePill) UI.historyHeaderTimePill.style.display = 'inline-block';
        } else {
          state.isDatasetMode = false;
          if (UI.apiPlaybackBox) UI.apiPlaybackBox.style.display = 'none';
          if (UI.historyScrubberBar) UI.historyScrubberBar.style.display = 'none';
          if (UI.historyHeaderTimePill) UI.historyHeaderTimePill.style.display = 'none';
          state.isRunning = false;
          UI.btnPlay.textContent = 'Run';
          UI.clockDot.className = 'clock-dot paused';
        }
      });
    }

    if (UI.tabForcingPerpetual) {
      UI.tabForcingPerpetual.addEventListener('click', () => {
        state.forcingMode = 'perpetual';
        UI.tabForcingPerpetual.classList.add('active');
        if (UI.tabForcingManual) UI.tabForcingManual.classList.remove('active');
        if (UI.tabForcingCurated) UI.tabForcingCurated.classList.remove('active');
        if (UI.tabForcingApi) UI.tabForcingApi.classList.remove('active');
        if (UI.tabForcingCustom) UI.tabForcingCustom.classList.remove('active');
        if (UI.panelForcingPerpetual) UI.panelForcingPerpetual.style.display = 'block';
        if (UI.panelForcingManual) UI.panelForcingManual.style.display = 'none';
        if (UI.panelForcingCurated) UI.panelForcingCurated.style.display = 'none';
        if (UI.panelForcingApi) UI.panelForcingApi.style.display = 'none';
        if (UI.panelForcingCustom) UI.panelForcingCustom.style.display = 'none';
        updateForcingModeContext('perpetual');
        if (perpetualGeoPicker) {
          perpetualGeoPicker.invalidate();
        }
        if (state.datasetResults && state.datasetResults.length > 0 && state.datasetResultsMode === 'perpetual') {
          state.isDatasetMode = true;
          if (UI.apiPlaybackBox) UI.apiPlaybackBox.style.display = 'flex';
          if (UI.historyScrubberBar) UI.historyScrubberBar.style.display = 'flex';
          if (UI.historyHeaderTimePill) UI.historyHeaderTimePill.style.display = 'inline-block';
        } else {
          state.isDatasetMode = false;
          if (UI.apiPlaybackBox) UI.apiPlaybackBox.style.display = 'none';
          if (UI.historyScrubberBar) UI.historyScrubberBar.style.display = 'none';
          if (UI.historyHeaderTimePill) UI.historyHeaderTimePill.style.display = 'none';
          state.isRunning = false;
          UI.btnPlay.textContent = 'Run';
          UI.clockDot.className = 'clock-dot paused';
        }
      });
    }

    if (UI.tabForcingApi) {
      UI.tabForcingApi.addEventListener('click', () => {
        state.forcingMode = 'api';
        UI.tabForcingApi.classList.add('active');
        if (UI.tabForcingManual) UI.tabForcingManual.classList.remove('active');
        if (UI.tabForcingCurated) UI.tabForcingCurated.classList.remove('active');
        if (UI.tabForcingPerpetual) UI.tabForcingPerpetual.classList.remove('active');
        if (UI.tabForcingCustom) UI.tabForcingCustom.classList.remove('active');
        UI.panelForcingApi.style.display = 'block';
        if (UI.panelForcingManual) UI.panelForcingManual.style.display = 'none';
        if (UI.panelForcingCurated) UI.panelForcingCurated.style.display = 'none';
        if (UI.panelForcingPerpetual) UI.panelForcingPerpetual.style.display = 'none';
        if (UI.panelForcingCustom) UI.panelForcingCustom.style.display = 'none';
        updateForcingModeContext('api');
        if (geoPicker) {
          geoPicker.invalidate();
        }
        if (state.datasetResults && state.datasetResults.length > 0 && state.datasetResultsMode === 'api') {
          state.isDatasetMode = true;
          if (UI.apiPlaybackBox) UI.apiPlaybackBox.style.display = 'flex';
          if (UI.historyScrubberBar) UI.historyScrubberBar.style.display = 'flex';
          if (UI.historyHeaderTimePill) UI.historyHeaderTimePill.style.display = 'inline-block';
        } else {
          state.isDatasetMode = false;
          if (UI.apiPlaybackBox) UI.apiPlaybackBox.style.display = 'none';
          if (UI.historyScrubberBar) UI.historyScrubberBar.style.display = 'none';
          if (UI.historyHeaderTimePill) UI.historyHeaderTimePill.style.display = 'none';
          state.isRunning = false;
          UI.btnPlay.textContent = 'Run';
          UI.clockDot.className = 'clock-dot paused';
        }
      });
    }

    if (UI.tabForcingCustom) {
      UI.tabForcingCustom.addEventListener('click', () => {
        state.forcingMode = 'custom';
        UI.tabForcingCustom.classList.add('active');
        if (UI.tabForcingManual) UI.tabForcingManual.classList.remove('active');
        if (UI.tabForcingCurated) UI.tabForcingCurated.classList.remove('active');
        if (UI.tabForcingPerpetual) UI.tabForcingPerpetual.classList.remove('active');
        if (UI.tabForcingApi) UI.tabForcingApi.classList.remove('active');
        UI.panelForcingCustom.style.display = 'block';
        if (UI.panelForcingManual) UI.panelForcingManual.style.display = 'none';
        if (UI.panelForcingCurated) UI.panelForcingCurated.style.display = 'none';
        if (UI.panelForcingPerpetual) UI.panelForcingPerpetual.style.display = 'none';
        if (UI.panelForcingApi) UI.panelForcingApi.style.display = 'none';
        updateForcingModeContext('custom');
        if (state.datasetResults && state.datasetResults.length > 0 && state.datasetResultsMode === 'custom') {
          state.isDatasetMode = true;
          if (UI.apiPlaybackBox) UI.apiPlaybackBox.style.display = 'flex';
          if (UI.historyScrubberBar) UI.historyScrubberBar.style.display = 'flex';
          if (UI.historyHeaderTimePill) UI.historyHeaderTimePill.style.display = 'inline-block';
        } else {
          state.isDatasetMode = false;
          if (UI.apiPlaybackBox) UI.apiPlaybackBox.style.display = 'none';
          if (UI.historyScrubberBar) UI.historyScrubberBar.style.display = 'none';
          if (UI.historyHeaderTimePill) UI.historyHeaderTimePill.style.display = 'none';
          state.isRunning = false;
          UI.btnPlay.textContent = 'Run';
          UI.clockDot.className = 'clock-dot paused';
        }
      });
    }

    // Modal Guide Events
    if (UI.btnOpenModeModal) {
      UI.btnOpenModeModal.addEventListener('click', () => {
        if (UI.forcingModeModal) UI.forcingModeModal.style.display = 'flex';
      });
    }

    const closeModeModal = () => {
      if (UI.forcingModeModal) UI.forcingModeModal.style.display = 'none';
    };

    if (UI.btnCloseModeModal) UI.btnCloseModeModal.addEventListener('click', closeModeModal);
    if (UI.btnModalDismiss) UI.btnModalDismiss.addEventListener('click', closeModeModal);
    if (UI.forcingModeModal) {
      UI.forcingModeModal.addEventListener('click', (e) => {
        if (e.target === UI.forcingModeModal) closeModeModal();
      });
    }
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && UI.forcingModeModal && UI.forcingModeModal.style.display === 'flex') {
        closeModeModal();
      }
    });

    // Perpetual Lake select change and run button
    if (UI.perpetualLakeSelect) {
      UI.perpetualLakeSelect.addEventListener('change', (e) => {
        updatePerpetualLakeCard(e.target.value);
      });
    }

    if (UI.btnRunPerpetual) {
      UI.btnRunPerpetual.addEventListener('click', handleRunPerpetual);
    }

    function handlePerpetualCoordsChange() {
      if (UI.perpetualLakeSelect) UI.perpetualLakeSelect.value = 'custom_coords';
      const lat = parseFloat(UI.perpetualLatInput ? UI.perpetualLatInput.value : 52.43) || 52.43;
      const lon = parseFloat(UI.perpetualLonInput ? UI.perpetualLonInput.value : 13.63) || 13.63;
      if (perpetualGeoPicker) {
        perpetualGeoPicker.setCoordinates(lat, lon);
      }
      updatePerpetualCustomClimatology(lat, lon);
    }

    if (UI.perpetualLatInput) {
      UI.perpetualLatInput.addEventListener('change', handlePerpetualCoordsChange);
    }
    if (UI.perpetualLonInput) {
      UI.perpetualLonInput.addEventListener('change', handlePerpetualCoordsChange);
    }
    if (UI.perpetualElevationInput) {
      UI.perpetualElevationInput.addEventListener('input', handlePerpetualCoordsChange);
    }

    // Curated Lake select change
    if (UI.curatedLakeSelect) {
      UI.curatedLakeSelect.addEventListener('change', (e) => {
        updateCuratedLakeCard(e.target.value);
      });
    }

    // Curated Lake load button
    if (UI.btnLoadCurated) {
      UI.btnLoadCurated.addEventListener('click', handleLoadCuratedLake);
    }

    // Custom File Drag and Drop events
    if (UI.customDropZone) {
      ['dragenter', 'dragover'].forEach(eventName => {
        UI.customDropZone.addEventListener(eventName, (e) => {
          e.preventDefault();
          e.stopPropagation();
          UI.customDropZone.classList.add('dragover');
        });
      });

      ['dragleave', 'drop'].forEach(eventName => {
        UI.customDropZone.addEventListener(eventName, (e) => {
          e.preventDefault();
          e.stopPropagation();
          UI.customDropZone.classList.remove('dragover');
        });
      });

      UI.customDropZone.addEventListener('drop', (e) => {
        const files = e.dataTransfer.files;
        if (files && files.length > 0) {
          handleCustomFileSelected(files[0]);
        }
      });

      UI.customDropZone.addEventListener('click', () => {
        if (UI.customFileInput) UI.customFileInput.click();
      });

      UI.customDropZone.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          if (UI.customFileInput) UI.customFileInput.click();
        }
      });
    }

    if (UI.customFileInput) {
      UI.customFileInput.addEventListener('change', (e) => {
        const files = e.target.files;
        if (files && files.length > 0) {
          handleCustomFileSelected(files[0]);
        }
      });
    }

    if (UI.btnLoadSampleDat) {
      UI.btnLoadSampleDat.addEventListener('click', handleLoadSamplePotsdam);
    }

    if (UI.btnRunCustom) {
      UI.btnRunCustom.addEventListener('click', handleRunCustomSimulation);
    }

    if (UI.customTimestepSelect) {
      UI.customTimestepSelect.addEventListener('change', (e) => {
        const delTime = parseFloat(e.target.value);
        if (state.customParsedData && state.customParsedData.steps) {
          assignCustomStepTiming(state.customParsedData.steps, delTime);
          if (UI.customStepDetected) {
            UI.customStepDetected.textContent = CUSTOM_STEP_LABELS[delTime] || `${delTime} s`;
          }
        }
      });
    }

    // Lake Preset Dropdown in API mode
    if (UI.apiLakePreset) {
      UI.apiLakePreset.addEventListener('change', (e) => {
        const pKey = e.target.value;
        if (pKey && LAKE_PRESETS[pKey]) {
          const info = LAKE_PRESETS[pKey];
          UI.apiLat.value = info.lat;
          UI.apiLon.value = info.lon;
          updateClarityUI(info.clarity);
          engine.setLakeParameters({ extinWater: info.clarity });
          updateLakeDepth(info.depth);
          if (geoPicker) {
            geoPicker.setCoordinates(info.lat, info.lon, true, 8);
          }
        }
      });
    }

    // Manual Coordinates Input Sync with Map
    const handleManualCoordinatesChange = () => {
      const lat = parseFloat(UI.apiLat.value);
      const lon = parseFloat(UI.apiLon.value);
      if (!isNaN(lat) && !isNaN(lon) && geoPicker) {
        geoPicker.setCoordinates(lat, lon, true);
        if (UI.apiLakePreset) UI.apiLakePreset.value = 'custom';
      }
    };
    // Year inputs are only relevant for the multi-year ERA5 period
    if (UI.apiPeriod && UI.apiYearRange) {
      const syncYearRange = () => {
        UI.apiYearRange.style.display = UI.apiPeriod.value === 'years' ? 'flex' : 'none';
      };
      UI.apiPeriod.addEventListener('change', syncYearRange);
      syncYearRange();
    }

    if (UI.apiLat) UI.apiLat.addEventListener('input', handleManualCoordinatesChange);
    if (UI.apiLon) UI.apiLon.addEventListener('input', handleManualCoordinatesChange);

    // Toggle Map Visibility
    if (UI.btnToggleMap && UI.geoPickerWrapper) {
      UI.btnToggleMap.addEventListener('click', () => {
        const isHidden = UI.geoPickerWrapper.style.display === 'none';
        if (isHidden) {
          UI.geoPickerWrapper.style.display = 'block';
          UI.btnToggleMap.textContent = 'Collapse';
          if (geoPicker) geoPicker.invalidate();
        } else {
          UI.geoPickerWrapper.style.display = 'none';
          UI.btnToggleMap.textContent = 'Expand';
        }
      });
    }

    // Map Zoom & Reset Controls
    if (UI.btnMapZoomIn) {
      UI.btnMapZoomIn.addEventListener('click', () => {
        if (geoPicker) geoPicker.zoomIn();
      });
    }
    if (UI.btnMapZoomOut) {
      UI.btnMapZoomOut.addEventListener('click', () => {
        if (geoPicker) geoPicker.zoomOut();
      });
    }
    if (UI.btnMapReset) {
      UI.btnMapReset.addEventListener('click', () => {
        if (geoPicker) geoPicker.resetView();
      });
    }

    // Fetch API button
    if (UI.btnFetchApi) {
      UI.btnFetchApi.addEventListener('click', handleFetchApiWeather);
    }

    // Scrubber inputs
    if (UI.apiScrubber) {
      UI.apiScrubber.addEventListener('input', (e) => {
        const idx = parseInt(e.target.value, 10);
        applyDatasetStep(idx);
      });
    }

    if (UI.historyScrubber) {
      UI.historyScrubber.addEventListener('input', (e) => {
        const idx = parseInt(e.target.value, 10);
        applyDatasetStep(idx);
      });
    }

    UI.presetSummer.addEventListener('click', () => applyPreset('summer'));
    UI.presetAutumn.addEventListener('click', () => applyPreset('autumn'));
    UI.presetWinter.addEventListener('click', () => applyPreset('winter'));
    UI.presetSpring.addEventListener('click', () => applyPreset('spring'));
    UI.presetAnnual.addEventListener('click', () => applyPreset('annual'));

    UI.sliderAirTemp.addEventListener('input', (e) => {
      state.baseAirTemp = parseFloat(e.target.value);
      UI.valAirTemp.textContent = `${state.baseAirTemp.toFixed(1)} °C`;
    });

    UI.sliderSolar.addEventListener('input', (e) => {
      state.baseSolar = parseFloat(e.target.value);
      UI.valSolar.textContent = `${Math.round(state.baseSolar)} W/m²`;
    });

    UI.sliderWind.addEventListener('input', (e) => {
      state.baseWind = parseFloat(e.target.value);
      UI.valWind.textContent = `${state.baseWind.toFixed(1)} m/s`;
    });

    UI.sliderSnow.addEventListener('input', (e) => {
      const mmPerHour = parseFloat(e.target.value);
      state.snowRate = mmPerHour / 3600.0;
      UI.valSnow.textContent = `${mmPerHour.toFixed(1)} mm/h`;
    });

    UI.chkDiurnal.addEventListener('change', (e) => {
      state.diurnalCycle = e.target.checked;
    });

    if (UI.sliderDepth) {
      UI.sliderDepth.addEventListener('input', (e) => {
        const val = parseFloat(e.target.value);
        if (!isNaN(val)) {
          updateLakeDepth(val, true, false);
        }
      });
    }

    if (UI.inputDepth) {
      UI.inputDepth.addEventListener('change', (e) => {
        const val = parseFloat(e.target.value);
        if (!isNaN(val)) {
          updateLakeDepth(val, true, true);
        } else {
          updateLakeDepth(state.lakeDepth, true, true);
        }
      });
      UI.inputDepth.addEventListener('input', (e) => {
        const val = parseFloat(e.target.value);
        if (!isNaN(val) && val >= 0.5 && val <= 2500) {
          updateLakeDepth(val, false, true);
        }
      });
    }

    if (UI.sliderClarity) {
      UI.sliderClarity.addEventListener('input', (e) => {
        const val = parseFloat(e.target.value);
        if (!isNaN(val)) {
          updateClarityUI(val, true, false);
          engine.setLakeParameters({ extinWater: val });
          renderAll();
        }
      });
    }

    if (UI.inputClarity) {
      UI.inputClarity.addEventListener('change', (e) => {
        const val = parseFloat(e.target.value);
        if (!isNaN(val) && val >= 0.05 && val <= 10.0) {
          updateClarityUI(val, true, true);
          engine.setLakeParameters({ extinWater: val });
          renderAll();
        } else {
          updateClarityUI(state.waterClarity, true, true);
        }
      });
      UI.inputClarity.addEventListener('input', (e) => {
        const val = parseFloat(e.target.value);
        if (!isNaN(val) && val >= 0.05 && val <= 10.0) {
          updateClarityUI(val, false, true);
          engine.setLakeParameters({ extinWater: val });
          renderAll();
        }
      });
    }

    if (UI.selectClarity) {
      UI.selectClarity.addEventListener('change', (e) => {
        const extin = parseFloat(e.target.value);
        updateClarityUI(extin, true, true);
        engine.setLakeParameters({ extinWater: extin });
        renderAll();
      });
    }

    // Tooltips
    UI.profileCanvas.addEventListener('mousemove', (e) => {
      const rect = UI.profileCanvas.getBoundingClientRect();
      const mouseX = e.clientX - rect.left;
      const mouseY = e.clientY - rect.top;

      const D = engine.lakeDepth;
      const padLeft = 45;
      const padRight = 20;
      const padTop = 30;
      const padBottom = 35;
      const plotW = rect.width - padLeft - padRight;
      const plotH = rect.height - padTop - padBottom;

      if (mouseX >= padLeft && mouseX <= padLeft + plotW && mouseY >= padTop && mouseY <= padTop + plotH) {
        const depth = ((mouseY - padTop) / plotH) * D;
        const { waterProfile } = engine.getVerticalProfile(60);
        let closest = waterProfile[0];
        let minDiff = Infinity;
        waterProfile.forEach(p => {
          const diff = Math.abs(p.depth - depth);
          if (diff < minDiff) {
            minDiff = diff;
            closest = p;
          }
        });

        UI.profileTooltip.style.display = 'block';
        UI.profileTooltip.style.left = `${mouseX + 12}px`;
        UI.profileTooltip.style.top = `${mouseY - 10}px`;
        UI.profileTooltip.innerHTML = `<div>Depth: <b>${closest.depth.toFixed(1)} m</b></div><div>Temp: <b>${closest.temp.toFixed(2)} °C</b></div>`;
      } else {
        UI.profileTooltip.style.display = 'none';
      }
    });

    UI.profileCanvas.addEventListener('mouseleave', () => {
      UI.profileTooltip.style.display = 'none';
    });

    let isScrubbingHistory = false;

    function handleHistoryPointerDown(e) {
      if (e.button != null && e.button !== 0) return;
      if (!state.isDatasetMode || !state.datasetResults || state.datasetResults.length === 0) return;
      const rect = UI.historyCanvas.getBoundingClientRect();
      const clientX = (e.touches && e.touches.length > 0) ? e.touches[0].clientX : e.clientX;
      const idx = getHistoryIndexFromCoords(clientX, rect);
      if (idx != null) {
        isScrubbingHistory = true;
        if (state.isRunning) {
          state.isRunning = false;
          if (UI.btnPlay) UI.btnPlay.textContent = 'Run';
          if (UI.clockDot) UI.clockDot.className = 'clock-dot paused';
        }
        applyDatasetStep(idx);
      }
    }

    function handleHistoryPointerMove(e) {
      if (!isScrubbingHistory) return;
      if (!state.isDatasetMode || !state.datasetResults || state.datasetResults.length === 0) return;
      const rect = UI.historyCanvas.getBoundingClientRect();
      const clientX = (e.touches && e.touches.length > 0) ? e.touches[0].clientX : e.clientX;
      const idx = getHistoryIndexFromCoords(clientX, rect);
      if (idx != null && idx !== state.datasetIndex) {
        applyDatasetStep(idx);
      }
      if (e.cancelable && e.type && e.type.startsWith('touch')) {
        e.preventDefault();
      }
    }

    function handleHistoryPointerUp() {
      if (isScrubbingHistory) {
        isScrubbingHistory = false;
        if (UI.historyCanvas) {
          UI.historyCanvas.style.cursor = state.isDatasetMode ? 'pointer' : 'default';
        }
      }
    }

    UI.historyCanvas.addEventListener('mousedown', handleHistoryPointerDown);
    window.addEventListener('mousemove', handleHistoryPointerMove);
    window.addEventListener('mouseup', handleHistoryPointerUp);

    UI.historyCanvas.addEventListener('touchstart', handleHistoryPointerDown, { passive: true });
    UI.historyCanvas.addEventListener('touchmove', handleHistoryPointerMove, { passive: false });
    UI.historyCanvas.addEventListener('touchend', handleHistoryPointerUp);
    UI.historyCanvas.addEventListener('touchcancel', handleHistoryPointerUp);

    UI.historyCanvas.addEventListener('mousemove', (e) => {
      const rect = UI.historyCanvas.getBoundingClientRect();
      const mouseX = e.clientX - rect.left;
      const mouseY = e.clientY - rect.top;

      const padLeft = 45;
      const padRight = 85;
      const chartW = rect.width - padLeft - padRight;

      if (state.history.length > 1 && mouseX >= padLeft && mouseX <= padLeft + chartW) {
        if (state.isDatasetMode) {
          UI.historyCanvas.style.cursor = isScrubbingHistory ? 'ew-resize' : 'pointer';
        } else {
          UI.historyCanvas.style.cursor = 'default';
        }

        const ratio = (mouseX - padLeft) / chartW;
        const idx = Math.min(state.history.length - 1, Math.max(0, Math.round(ratio * (state.history.length - 1))));
        state.hoverHistoryIndex = idx;
        const h = state.history[idx];

        let headerTime = h.timeStr || `Day ${h.dayOfYear}, ${h.hourOfDay}:00`;
        if (h.dateStr && /^\d{4}-\d{2}-\d{2}$/.test(h.dateStr)) {
          const parts = h.dateStr.split('-');
          const y = parseInt(parts[0], 10);
          const m = parseInt(parts[1], 10) - 1;
          const d = parseInt(parts[2], 10);
          const hr = h.hourOfDay != null ? String(h.hourOfDay).padStart(2, '0') : '00';
          headerTime = `${MONTHS[m]} ${d}, ${y} ${hr}:00 (Day ${h.dayOfYear})`;
        } else if (h.dateStr && /^\d{4}-\d{3}$/.test(h.dateStr)) {
          const parts = h.dateStr.split('-');
          const y = parseInt(parts[0], 10);
          const doy = parseInt(parts[1], 10);
          const dt = new Date(Date.UTC(y, 0, doy));
          const mo = MONTHS[dt.getUTCMonth()];
          headerTime = `${mo} ${dt.getUTCDate()}, ${y} (Day ${doy})`;
        } else if (!h.timeStr && h.dayOfYear != null) {
          headerTime = getSimulatedDateString(h.dayOfYear, h.hourOfDay != null ? h.hourOfDay : 0);
        }

        const tooltipW = 200;
        const tooltipH = state.isDatasetMode ? 180 : 160;
        const left = (mouseX + 15 + tooltipW > rect.width) ? (mouseX - tooltipW - 12) : (mouseX + 15);
        const top = Math.max(8, Math.min(rect.height - tooltipH - 8, mouseY - 25));

        UI.historyTooltip.style.display = 'block';
        UI.historyTooltip.style.left = `${left}px`;
        UI.historyTooltip.style.top = `${top}px`;

        const seekHintHtml = state.isDatasetMode ? `
          <div style="margin-top:5px; font-size:0.68rem; color:#38bdf8; border-top:1px dashed rgba(255,255,255,0.15); padding-top:3px; display:flex; align-items:center; gap:4px;">
            <span>&#9654; Click or drag to seek timestamp</span>
          </div>
        ` : '';

        UI.historyTooltip.innerHTML = `
          <div style="font-weight:600; color:#38bdf8; margin-bottom:3px; border-bottom:1px solid rgba(255,255,255,0.1); padding-bottom:2px;">${escapeHtml(headerTime)}</div>
          <div>T_sfc: <b style="color:#f43f5e;">${h.Tsfc.toFixed(2)} °C</b></div>
          <div>T_wML: <b style="color:#fbbf24;">${h.TwML.toFixed(2)} °C</b></div>
          <div>T_bot: <b style="color:#38bdf8;">${h.Tbot.toFixed(2)} °C</b></div>
          ${h.Tair != null ? `<div>T_air: <b style="color:#9ca3af;">${h.Tair.toFixed(1)} °C</b></div>` : ''}
          <div>h_ML: <b style="color:#c084fc;">${h.hML.toFixed(2)} m</b></div>
          ${h.hice > 0.0005 ? `<div>Ice: <b style="color:#67e8f9;">${(h.hice * 100).toFixed(1)} cm</b>${h.Tice != null ? ` (${h.Tice.toFixed(1)}°C)` : ''}</div>` : ''}
          ${h.hsnow > 0.0005 ? `<div>Snow: <b style="color:#e2e8f0;">${(h.hsnow * 100).toFixed(1)} cm</b></div>` : ''}
          ${seekHintHtml}
        `;
        renderHistoryChart();
      } else {
        if (!isScrubbingHistory) {
          UI.historyCanvas.style.cursor = 'default';
        }
        if (state.hoverHistoryIndex !== null) {
          state.hoverHistoryIndex = null;
          renderHistoryChart();
        }
        UI.historyTooltip.style.display = 'none';
      }
    });

    UI.historyCanvas.addEventListener('mouseleave', () => {
      UI.historyTooltip.style.display = 'none';
      if (!isScrubbingHistory) {
        UI.historyCanvas.style.cursor = 'default';
      }
      if (state.hoverHistoryIndex !== null) {
        state.hoverHistoryIndex = null;
        renderHistoryChart();
      }
    });

    window.addEventListener('resize', () => {
      renderAll();
    });
  }

  // ---------------------------------------------------------------------------------------
  // Shareable links (model/lib/permalink.js)
  // ---------------------------------------------------------------------------------------

  /** Link parameters describing the current forcing mode and its inputs. */
  function currentPermalinkParams() {
    const mode = state.forcingMode;
    const p = { mode };
    if (mode === 'api') {
      Object.assign(p, {
        lat: UI.apiLat && UI.apiLat.value,
        lon: UI.apiLon && UI.apiLon.value,
        period: UI.apiPeriod && UI.apiPeriod.value,
        from: UI.apiPeriod && UI.apiPeriod.value === 'years' ? UI.apiYearFrom.value : null,
        to: UI.apiPeriod && UI.apiPeriod.value === 'years' ? UI.apiYearTo.value : null,
        depth: state.lakeDepth,
        kappa: state.waterClarity
      });
    } else if (mode === 'curated') {
      p.lake = UI.curatedLakeSelect && UI.curatedLakeSelect.value;
    } else if (mode === 'perpetual') {
      p.lake = UI.perpetualLakeSelect && UI.perpetualLakeSelect.value;
      if (p.lake === 'custom_coords') {
        p.lat = UI.perpetualLatInput && UI.perpetualLatInput.value;
        p.lon = UI.perpetualLonInput && UI.perpetualLonInput.value;
      }
    }
    return p;
  }

  function currentPermalinkUrl(run = true) {
    const query = buildPermalinkQuery({ ...currentPermalinkParams(), run });
    return `${location.origin}${location.pathname}?${query}`;
  }

  async function handleShareLink() {
    const url = currentPermalinkUrl(true);
    history.replaceState(null, '', url);
    let copied = false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(url);
        copied = true;
      }
    } catch (_) { /* fall through to the address bar */ }
    if (UI.btnShare) {
      const original = UI.btnShare.textContent;
      UI.btnShare.textContent = copied ? 'Link copied' : 'Link in address bar';
      setTimeout(() => { UI.btnShare.textContent = original; }, 1800);
    }
  }

  function setInputValue(el, value, eventType = 'change') {
    if (!el || value == null) return;
    el.value = String(value);
    el.dispatchEvent(new Event(eventType, { bubbles: true }));
  }

  /** Restores a forcing mode and its inputs from the URL, and runs it when ?run=1. */
  function applyPermalink() {
    if (typeof location === 'undefined') return;
    const link = parsePermalink(location.search, {
      lakes: Object.keys(CURATED_BENCHMARKS),
      perpetualLakes: UI.perpetualLakeSelect ? Array.from(UI.perpetualLakeSelect.options, o => o.value) : null,
      periods: UI.apiPeriod ? Array.from(UI.apiPeriod.options, o => o.value) : null
    });
    if (!link) return;

    const tabs = {
      api: UI.tabForcingApi, curated: UI.tabForcingCurated, perpetual: UI.tabForcingPerpetual,
      custom: UI.tabForcingCustom, manual: UI.tabForcingManual
    };
    if (tabs[link.mode]) tabs[link.mode].click();

    let runButton = null;
    if (link.mode === 'api') {
      if (link.lat != null) {
        setInputValue(UI.apiLat, link.lat.toFixed(2), 'input');
        setInputValue(UI.apiLon, link.lon.toFixed(2), 'input');
      }
      if (link.from != null) {
        setInputValue(UI.apiYearFrom, link.from);
        setInputValue(UI.apiYearTo, link.to);
      }
      if (link.period) setInputValue(UI.apiPeriod, link.period);
      if (link.depth != null) updateLakeDepth(link.depth);
      if (link.kappa != null) {
        updateClarityUI(link.kappa);
        engine.setLakeParameters({ extinWater: link.kappa });
      }
      runButton = UI.btnFetchApi;
    } else if (link.mode === 'curated') {
      if (link.lake) setInputValue(UI.curatedLakeSelect, link.lake);
      runButton = UI.btnLoadCurated;
    } else if (link.mode === 'perpetual') {
      if (link.lake) setInputValue(UI.perpetualLakeSelect, link.lake);
      if (link.lake === 'custom_coords' && link.lat != null) {
        setInputValue(UI.perpetualLatInput, link.lat.toFixed(2));
        setInputValue(UI.perpetualLonInput, link.lon.toFixed(2));
      }
      runButton = UI.btnRunPerpetual;
    }
    if (link.run && runButton) runButton.click();
  }

  async function start() {
    try {
      UI.clockText.textContent = 'Initializing WASM Engine...';
      await engine.init();
      UI.clockText.textContent = 'FLake WASM Ready';

      setupEventListeners();
      updateCuratedLakeCard('heiligensee');
      updatePerpetualLakeCard('custom_coords');
      updateForcingModeContext('api');

      // Hydrological year period label setup
      const hydroRange = getHydrologicalYearDates();
      if (UI.apiPeriod) {
        const hydroOpt = UI.apiPeriod.querySelector('option[value="pastYear"]');
        if (hydroOpt) {
          const hydroHours = Math.round((hydroRange.endD - hydroRange.startD) / 3.6e6);
          hydroOpt.textContent = `Latest Hydrological Year (${hydroRange.startYear}-10-01 to ${hydroRange.endYear}-09-30 - ${hydroHours.toLocaleString('en-US')} hrs)`;
        }
      }

      // Initialize default API lake preset (Müggelsee)
      if (LAKE_PRESETS && LAKE_PRESETS['mueggelsee']) {
        const info = LAKE_PRESETS['mueggelsee'];
        updateClarityUI(info.clarity);
        engine.setLakeParameters({ extinWater: info.clarity });
        updateLakeDepth(info.depth);
      } else {
        updateLakeDepth(state.lakeDepth);
        updateClarityUI(state.waterClarity);
      }

      // Sync slider inputs to default state values
      if (UI.sliderAirTemp) UI.sliderAirTemp.value = state.baseAirTemp;
      if (UI.valAirTemp) UI.valAirTemp.textContent = `${state.baseAirTemp.toFixed(1)} °C`;
      if (UI.sliderSolar) UI.sliderSolar.value = state.baseSolar;
      if (UI.valSolar) UI.valSolar.textContent = `${Math.round(state.baseSolar)} W/m²`;
      if (UI.sliderWind) UI.sliderWind.value = state.baseWind;
      if (UI.valWind) UI.valWind.textContent = `${state.baseWind.toFixed(1)} m/s`;
      if (UI.sliderSnow) UI.sliderSnow.value = (state.snowRate * 3600.0).toFixed(1);
      if (UI.valSnow) UI.valSnow.textContent = `${(state.snowRate * 3600.0).toFixed(1)} mm/h`;

      // Set initial lake thermal profile without switching to manual/synthetic tab
      engine.resetState('autumn');
      const initForcing = {
        T_air: 12.0,
        solar: 180.0,
        wind: 3.0,
        snowRate: 0.0,
        Q_lw: null
      };
      updateTelemetry(engine.state, initForcing);
      renderLakeColumn();
      renderProfilePlot();
      renderHistoryChart();

      // Ensure model does NOT run automatically on startup (user triggers it)
      state.isRunning = false;
      if (UI.btnPlay) UI.btnPlay.textContent = 'Run';
      if (UI.clockDot) UI.clockDot.className = 'clock-dot paused';
      if (UI.clockText) UI.clockText.textContent = 'FLake WASM Ready';

      // Initialize offline interactive location map picker
      try {
        geoPicker = new GeoLocationPicker({
          canvas: UI.geoPickerCanvas,
          coordsDisplay: UI.geoMapCursorCoords,
          tooltip: UI.geoMapTooltip,
          initialLat: parseFloat(UI.apiLat?.value) || 52.43,
          initialLon: parseFloat(UI.apiLon?.value) || 13.63,
          onLocationChange: (lat, lon) => {
            if (UI.apiLat) UI.apiLat.value = lat.toFixed(2);
            if (UI.apiLon) UI.apiLon.value = lon.toFixed(2);
            if (UI.apiLakePreset) UI.apiLakePreset.value = 'custom';
          },
          onPresetSelect: (key, lake) => {
            if (UI.apiLakePreset) UI.apiLakePreset.value = key;
            if (UI.apiLat) UI.apiLat.value = lake.lat;
            if (UI.apiLon) UI.apiLon.value = lake.lon;
            updateClarityUI(lake.clarity);
            engine.setLakeParameters({ extinWater: lake.clarity });
            updateLakeDepth(lake.depth);
          }
        });
        geoPicker.init();
      } catch (mapErr) {
        console.warn('Map picker initialization skipped:', mapErr);
      }

      // Initialize perpetual coordinates map picker
      try {
        perpetualGeoPicker = new GeoLocationPicker({
          canvas: UI.perpetualGeoCanvas,
          coordsDisplay: UI.perpetualGeoCoords,
          tooltip: UI.perpetualGeoTooltip,
          initialLat: parseFloat(UI.perpetualLatInput?.value) || 52.43,
          initialLon: parseFloat(UI.perpetualLonInput?.value) || 13.63,
          onLocationChange: (lat, lon) => {
            if (UI.perpetualLakeSelect) UI.perpetualLakeSelect.value = 'custom_coords';
            if (UI.perpetualLatInput) UI.perpetualLatInput.value = lat.toFixed(2);
            if (UI.perpetualLonInput) UI.perpetualLonInput.value = lon.toFixed(2);
            updatePerpetualCustomClimatology(lat, lon);
          }
        });
        perpetualGeoPicker.init();
      } catch (mapErr) {
        console.warn('Perpetual map picker initialization skipped:', mapErr);
      }

      // Preload global planetary climatology harmonics in background
      loadGlobalHarmonics().catch(err => {
        console.warn('Background preload of climatology harmonics failed:', err);
      });

      if (UI.btnShare) UI.btnShare.addEventListener('click', handleShareLink);
      applyPermalink();

      requestAnimationFrame(animationLoop);
    } catch (err) {
      console.error("Failed to start FLake simulation:", err);
      UI.clockText.textContent = 'Initialization error';
      alert('Error initializing WebAssembly module: ' + err.message);
    }
  }

  if (typeof globalThis !== 'undefined' && typeof globalThis.__FLAKE_TEST_HOOK__ === 'function') {
    globalThis.__FLAKE_TEST_HOOK__({
      escapeHtml,
      getClarityInfo,
      currentPermalinkParams,
      getSimulatedDateString,
      getHydrologicalYearDates,
      interpolateHarmonics,
      generateHarmonicPerpetualSeries,
      parseMeteorologicalText,
      generateSynopticClimateSeries,
      getDepthTickInterval,
      getIceAxisScale,
      getHistoryIndexFromCoords,
      isLeapYear,
      detectCloudScale,
      detectCustomTimestep,
      assignCustomStepTiming,
      fillForcingGaps
    });
  }

  if (typeof document !== 'undefined' && !(typeof globalThis !== 'undefined' && typeof globalThis.__FLAKE_TEST_HOOK__ === 'function')) {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', start);
    } else {
      start();
    }
  }
})();
