const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const FLakeEngine = require(path.join(ROOT, 'model', 'flake-engine.js'));

let appApi = null;

// Scripts model/index.html loads before app.js, in order.
const APP_SCRIPTS = [
  'lib/format.js', 'lib/time.js', 'lib/catalog.js', 'lib/chart-scales.js',
  'lib/forcing-io.js', 'lib/climate.js', 'lib/providers.js', 'lib/permalink.js', 'ui/geo-picker.js',
  'ui/charts.js'
];

before(() => {
  const code = fs.readFileSync(path.join(ROOT, 'model', 'app.js'), 'utf8');
  let captured = null;

  const sandbox = {
    console,
    Math,
    Date,
    Number,
    String,
    Array,
    Object,
    Float64Array,
    JSON,
    Map,
    Set,
    RegExp,
    Error,
    isNaN,
    parseFloat,
    parseInt,
    performance,
    FLakeEngine,
    window: { addEventListener: () => {} },
    document: {
      readyState: 'complete',
      getElementById: () => ({
        getContext: () => ({}),
        addEventListener: () => {},
        querySelectorAll: () => []
      }),
      createElement: () => ({}),
      addEventListener: () => {}
    },
    globalThis: {},
    __FLAKE_TEST_HOOK__: (api) => {
      captured = api;
    }
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  // Same load order as model/index.html
  for (const lib of APP_SCRIPTS) {
    const libPath = path.join(ROOT, 'model', lib);
    vm.runInContext(fs.readFileSync(libPath, 'utf8'), sandbox, { filename: lib });
  }
  vm.runInContext(code, sandbox, { filename: 'app.js' });
  assert.ok(captured, 'app.js test hook should capture exported helpers');
  appApi = captured;
});

describe('app.js UI & limnological formatting helpers', () => {
  it('escapeHtml escapes HTML meta-characters and handles nullish inputs', () => {
    assert.equal(appApi.escapeHtml(null), '');
    assert.equal(appApi.escapeHtml(undefined), '');
    assert.equal(
      appApi.escapeHtml(`<script>alert("x" & 'y')</script>`),
      '&lt;script&gt;alert(&quot;x&quot; &amp; &#39;y&#39;)&lt;/script&gt;'
    );
  });

  it('getClarityInfo classifies all five trophic regimes', () => {
    assert.equal(appApi.getClarityInfo(0.15).badge, 'Ultra-Oligotrophic');
    assert.equal(appApi.getClarityInfo(0.40).badge, 'Oligotrophic (Clear)');
    assert.equal(appApi.getClarityInfo(0.70).badge, 'Mesotrophic (Moderate)');
    assert.equal(appApi.getClarityInfo(1.20).badge, 'Eutrophic (Productive)');
    assert.equal(appApi.getClarityInfo(2.50).badge, 'Dystrophic / Turbid');
    // Clamps non-positive extinction without division by zero
    assert.ok(Number.isFinite(Number(appApi.getClarityInfo(0).secchi)));
  });

  it('getSimulatedDateString formats day-of-year and hour boundaries', () => {
    assert.equal(appApi.getSimulatedDateString(1, 0), 'Day 1 (Jan 01) 00:00');
    assert.equal(appApi.getSimulatedDateString(365, 23), 'Day 365 (Dec 31) 23:00');
    assert.equal(appApi.getSimulatedDateString(null, null), 'Day 1 (Jan 01) 00:00');
  });

  it('getHydrologicalYearDates respects Oct 5 cutoff', () => {
    const beforeCutoff = appApi.getHydrologicalYearDates(new Date(Date.UTC(2026, 9, 4)));
    assert.equal(beforeCutoff.startYear, 2024);
    assert.equal(beforeCutoff.endYear, 2025);

    const afterCutoff = appApi.getHydrologicalYearDates(new Date(Date.UTC(2026, 9, 6)));
    assert.equal(afterCutoff.startYear, 2025);
    assert.equal(afterCutoff.endYear, 2026);
  });

  it('getDepthTickInterval scales monotonically with lake depth', () => {
    const ticks = [5, 12, 30, 60, 150, 400, 900, 1600].map(d => appApi.getDepthTickInterval(d));
    for (let i = 1; i < ticks.length; i++) {
      assert.ok(ticks[i] >= ticks[i - 1]);
    }
  });

  it('getIceAxisScale dynamically computes round secondary axis ticks for ice thickness', () => {
    // Default when ice-free
    const zeroIce = appApi.getIceAxisScale(0);
    assert.equal(zeroIce.maxM, 0.5);
    assert.deepEqual([...zeroIce.ticksCm], [0, 25, 50]);

    const nullIce = appApi.getIceAxisScale(null);
    assert.equal(nullIce.maxM, 0.5);
    assert.deepEqual([...nullIce.ticksCm], [0, 25, 50]);

    // Thin ice (< 20 cm)
    const thin = appApi.getIceAxisScale(0.12);
    assert.equal(thin.maxM, 0.2);
    assert.deepEqual([...thin.ticksCm], [0, 10, 20]);

    // Moderate ice (20 - 40 cm)
    const mod = appApi.getIceAxisScale(0.35);
    assert.equal(mod.maxM, 0.4);
    assert.deepEqual([...mod.ticksCm], [0, 20, 40]);

    // Deep winter / polar ice (> 1 m)
    const polar = appApi.getIceAxisScale(1.4);
    assert.equal(polar.maxM, 1.5);
    assert.deepEqual([...polar.ticksCm], [0, 75, 150]);
  });

  it('getHistoryIndexFromCoords maps canvas coordinates to exact simulation history timestamps', () => {
    const rect = { left: 100, width: 800 }; // chart area: 45 to 800 - 85 = 715px width => 670px chartW
    const historyLen = 100; // indices 0 to 99

    // Exactly at chart left bound (padLeft = 45 -> clientX = 145)
    assert.equal(appApi.getHistoryIndexFromCoords(145, rect, historyLen), 0);

    // Left of chart (margin clamping)
    assert.equal(appApi.getHistoryIndexFromCoords(100, rect, historyLen), 0);
    assert.equal(appApi.getHistoryIndexFromCoords(50, rect, historyLen), 0);

    // Exactly at chart right bound (padLeft + chartW = 45 + 670 = 715 -> clientX = 815)
    assert.equal(appApi.getHistoryIndexFromCoords(815, rect, historyLen), 99);

    // Right of chart (margin clamping)
    assert.equal(appApi.getHistoryIndexFromCoords(900, rect, historyLen), 99);

    // Exactly mid-point (ratio = 0.5 -> idx 50)
    const midX = 100 + 45 + 670 / 2; // 480
    assert.equal(appApi.getHistoryIndexFromCoords(midX, rect, historyLen), 50);

    // Null checks for edge cases
    assert.equal(appApi.getHistoryIndexFromCoords(200, null, historyLen), null);
    assert.equal(appApi.getHistoryIndexFromCoords(200, rect, 1), null);
    assert.equal(appApi.getHistoryIndexFromCoords(200, { left: 0, width: 50 }, historyLen), null); // chartW <= 0
  });
});

describe('app.js planetary harmonic climatology helpers', () => {
  it('interpolateHarmonics handles exact match, IDW interpolation, antimeridian, and lapse rate', () => {
    const harmonics = JSON.parse(
      fs.readFileSync(path.join(ROOT, 'model/data/climatology_harmonics.json'), 'utf8')
    );

    // Exact grid point (-55, -80)
    const exact = appApi.interpolateHarmonics(-55, -80, harmonics, 0);
    assert.equal(exact.length, 12);
    assert.equal(exact[0], 6.75);

    // Environmental lapse rate: -6.5 C per 1000 m
    const elevated = appApi.interpolateHarmonics(-55, -80, harmonics, 1000);
    assert.ok(Math.abs(elevated[0] - (6.75 - 6.5)) < 1e-9);

    // Interpolated mid-latitude point
    const berlin = appApi.interpolateHarmonics(52.43, 13.63, harmonics, 0);
    assert.equal(berlin.length, 12);
    assert.ok(berlin.every(Number.isFinite));

    // Near antimeridian
    const fiji = appApi.interpolateHarmonics(65.0, 179.9, harmonics, 0);
    assert.equal(fiji.length, 12);
    assert.ok(fiji.every(Number.isFinite));

    assert.equal(appApi.interpolateHarmonics(0, 0, null), null);
  });

  it('generateHarmonicPerpetualSeries emits deterministic 2920-step hydrological-year forcing', () => {
    const harmonics = JSON.parse(
      fs.readFileSync(path.join(ROOT, 'model/data/climatology_harmonics.json'), 'utf8')
    );
    const params = appApi.interpolateHarmonics(52.43, 13.63, harmonics, 40);
    const s1 = appApi.generateHarmonicPerpetualSeries(52.43, 13.63, params);
    const s2 = appApi.generateHarmonicPerpetualSeries(52.43, 13.63, params);

    assert.equal(s1.timeStepSec, 10800);
    assert.equal(s1.steps.length, 2920);
    assert.deepEqual(s1, s2);
    assert.equal(s1.steps[0].dayOfYear, 274); // Oct 1
    assert.equal(s1.steps[0].hourOfDay, 0);

    let solarSum = 0;
    for (const step of s1.steps) {
      assert.ok(step.solar >= 0 && Number.isFinite(step.solar));
      assert.ok(Number.isFinite(step.T_air));
      assert.ok(step.wind >= 0.2 && Number.isFinite(step.wind));
      assert.ok(step.cl >= 0 && step.cl <= 1);
      solarSum += step.solar;
    }
    const meanSolar = solarSum / s1.steps.length;
    assert.ok(Math.abs(meanSolar - params[7]) < 0.2, `Expected annual solar mean ~${params[7]}, got ${meanSolar}`);
  });

  it('generateSynopticClimateSeries builds valid series for recent30 and year modes', () => {
    const recent = appApi.generateSynopticClimateSeries(52.0, 13.0, 'recent30');
    assert.equal(recent.provider, 'Offline Climatology');
    assert.equal(recent.steps.length, 30 * 24);
    assert.ok(recent.steps.every(s => Number.isFinite(s.T_air) && s.solar >= 0 && s.wind >= 0.2));

    const y2024 = appApi.generateSynopticClimateSeries(-33.9, 18.4, '2024');
    assert.equal(y2024.steps.length, 366 * 24); // leap year
    assert.equal(y2024.steps[y2024.steps.length - 1].dateStr, '2024-12-31');
  });
});

describe('app.js custom meteorological text parser (parseMeteorologicalText)', () => {
  it('parses 6-column FLake .DAT files skipping comments', () => {
    const dat = [
      '! FLake forcing test',
      '# step solar Tair ea wind cloud',
      '1 120.5 14.2 11.0 3.4 0.4',
      '2 0.0   9.8  9.5  0.1 0.8'
    ].join('\n');

    const res = appApi.parseMeteorologicalText(dat, 'test.dat');
    assert.equal(res.detectedFormat, 'FLake 6-col .DAT');
    assert.equal(res.rowCount, 2);
    assert.equal(res.steps[0].solar, 120.5);
    assert.equal(res.steps[0].T_air, 14.2);
    assert.equal(res.steps[0].wind, 3.4);
    assert.equal(res.steps[1].wind, 0.2); // wind floor 0.2 m/s
  });

  it('parses 5-column and 4-column headerless formats', () => {
    const fiveCol = '250 18 12 4.0 0.25\n0 11 9 2.0 0.9';
    const r5 = appApi.parseMeteorologicalText(fiveCol, 'five.dat');
    assert.equal(r5.detectedFormat, 'FLake 5-col .DAT');
    assert.equal(r5.rowCount, 2);
    assert.equal(r5.steps[0].solar, 250);

    const fourCol = '300 20 3.0 0.5\n10 15 1.5 0.2';
    const r4 = appApi.parseMeteorologicalText(fourCol, 'four.txt');
    assert.equal(r4.rowCount, 2);
    assert.equal(r4.steps[0].T_air, 20);
  });

  it('parses CSV with headers, RH percentage, and cloud percentage', () => {
    const csv = [
      'step,solar,temp,rh,wind,cloud',
      '1,400,20,65,3.0,50',
      '2,200,15,0.8,2.5,40'
    ].join('\n');

    const res = appApi.parseMeteorologicalText(csv, 'custom.csv');
    assert.equal(res.detectedFormat, 'CSV (with header)');
    assert.equal(res.rowCount, 2);
    // Vapour pressure (hPa) from RH 65 % at 20 C: 0.65 * 23.4 hPa
    assert.ok(Math.abs(res.steps[0].ea - 15.2) < 0.2, `ea=${res.steps[0].ea}`);
    assert.equal(res.steps[0].cl, 0.5);
    assert.equal(res.steps[1].cl, 0.4);
    // Longwave and specific humidity are left to the engine (FLake SfcFlx routines)
    assert.equal(res.steps[0].Q_lw, undefined);
  });

  it('chooses the cloud-cover unit once per file', () => {
    assert.equal(appApi.detectCloudScale([0, 0.4, 1.0]), 1);
    assert.equal(appApi.detectCloudScale([0, 3, 8]), 8);
    assert.equal(appApi.detectCloudScale([0, 3, 9, 10]), 10);
    assert.equal(appApi.detectCloudScale([0, 30, 100]), 100);
    // Oktas file: 4 must mean half cover, not 4 %
    const r = appApi.parseMeteorologicalText('100 10 8 2 4\n0 9 8 2 8', 'oktas.dat');
    assert.equal(r.steps[0].cl, 0.5);
    assert.equal(r.steps[1].cl, 1.0);
  });

  it('parses semicolon CSV and TSV files', () => {
    const semi = 'step;solar;tair;ea;wind;cloud\n1;100;12;10;2.0;0.3';
    const rSemi = appApi.parseMeteorologicalText(semi, 'euro.csv');
    assert.equal(rSemi.rowCount, 1);
    assert.equal(rSemi.steps[0].T_air, 12);

    const tsv = '1\t150\t16\t12\t3.2\t0.5';
    const rTsv = appApi.parseMeteorologicalText(tsv, 'tab.tsv');
    assert.equal(rTsv.detectedFormat, 'TSV');
    assert.equal(rTsv.rowCount, 1);
  });

  it('throws descriptive errors on empty or invalid files', () => {
    assert.throws(() => appApi.parseMeteorologicalText('! only comments\n# nothing'), /empty or contains only comments/i);
    assert.throws(() => appApi.parseMeteorologicalText('1,2'), /No numerical forcing records/i);
  });
});

describe('custom upload timestep handling', () => {
  const diurnal = (stepsPerDay, days) => Array.from({ length: stepsPerDay * days }, (_, i) => {
    const hour = (i % stepsPerDay) * (24 / stepsPerDay);
    return { solar: hour >= 6 && hour <= 18 ? 500 : 0 };
  });

  it('detects hourly, 3-hourly and daily series from the diurnal solar cycle', () => {
    assert.equal(appApi.detectCustomTimestep(diurnal(24, 5)), 3600);
    assert.equal(appApi.detectCustomTimestep(diurnal(8, 10)), 10800);
    assert.equal(appApi.detectCustomTimestep(Array.from({ length: 60 }, () => ({ solar: 200 }))), 86400);
  });

  it('uses file-name hints, with 3-hour names not mistaken for hourly', () => {
    assert.equal(appApi.detectCustomTimestep([], 'station_3-hour.dat'), 10800);
    assert.equal(appApi.detectCustomTimestep([], 'station_3h.csv'), 10800);
    assert.equal(appApi.detectCustomTimestep([], 'station_hourly.csv'), 3600);
    assert.equal(appApi.detectCustomTimestep([], 'station_1h.csv'), 3600);
    assert.equal(appApi.detectCustomTimestep([], 'daily_means.dat'), 86400);
  });

  it('assigns clock fields consistently for each timestep', () => {
    const steps = Array.from({ length: 10 }, () => ({}));
    appApi.assignCustomStepTiming(steps, 10800);
    assert.equal(steps[0].hourOfDay, 0);
    assert.equal(steps[7].hourOfDay, 21);
    assert.equal(steps[8].hourOfDay, 0);
    assert.equal(steps[8].dayOfYear, 2);
    assert.ok(steps.every(s => s.del_time === 10800));

    appApi.assignCustomStepTiming(steps, 86400);
    assert.equal(steps[9].dayOfYear, 10);
    assert.equal(steps[9].hourOfDay, 12);
  });
});

describe('weather API gap handling and calendar', () => {
  it('fills missing values from neighbours and counts them', () => {
    const out = appApi.fillForcingGaps({ T: [null, 2, null, null, 5], snow: [null, null] }, { snow: 0 });
    assert.deepEqual(Array.from(out.T), [2, 2, 2, 2, 5]);
    assert.deepEqual(Array.from(out.snow), [0, 0]);
    assert.equal(out.filledCount, 3);
  });

  it('refuses a column with no data and no default', () => {
    assert.throws(() => appApi.fillForcingGaps({ T_air: [null, null] }), /no valid values for T_air/);
  });

  it('handles leap years in date labels', () => {
    assert.equal(appApi.isLeapYear(2024), true);
    assert.equal(appApi.isLeapYear(1900), false);
    assert.equal(appApi.isLeapYear(2000), true);
    assert.equal(appApi.getSimulatedDateString(60, 0, 2024), 'Day 60 (Feb 29) 00:00');
    assert.equal(appApi.getSimulatedDateString(60, 0, 2023), 'Day 60 (Mar 01) 00:00');
    assert.equal(appApi.getSimulatedDateString(366, 0, 2024), 'Day 366 (Dec 31) 00:00');
  });
});

describe('model/lib modules load standalone under Node', () => {
  it('exposes pure helpers via require() without app.js', () => {
    const lib = (f) => require(path.join(ROOT, 'model', 'lib', f));
    const time = lib('time.js');
    assert.equal(time.isLeapYear(2028), true);
    const io = lib('forcing-io.js');
    assert.equal(io.detectCloudScale([0, 5]), 8);
    const providers = lib('providers.js');
    assert.equal(typeof providers.fetchOpenMeteoSeries, 'function');
    const climate = lib('climate.js');
    const series = climate.generateSynopticClimateSeries(52.4, 13.6, 'climatology');
    assert.ok(series.steps.length > 1000);
    assert.ok(series.steps.every(st => st.ea > 0 && st.cl >= 0 && st.cl <= 1));
  });

  it('index.html loads every lib script before app.js, in the order the tests use', () => {
    const html = fs.readFileSync(path.join(ROOT, 'model', 'index.html'), 'utf8');
    const srcs = [...html.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]);
    const libs = srcs.filter(src => src.startsWith('lib/') || src.startsWith('ui/'));
    assert.deepEqual(libs, APP_SCRIPTS);
    assert.ok(srcs.indexOf('app.js') > srcs.indexOf(APP_SCRIPTS[APP_SCRIPTS.length - 1]));
  });
});

describe('shareable links (lib/permalink.js)', () => {
  const { buildPermalinkQuery, parsePermalink } = require(path.join(ROOT, 'model', 'lib', 'permalink.js'));

  it('round-trips an API-mode link with rounding', () => {
    const q = buildPermalinkQuery({ mode: 'api', lat: '52.43219', lon: 13.6345678, period: 'pastYear', depth: 4.9, kappa: 1.2, run: true });
    assert.equal(q, 'mode=api&lat=52.4322&lon=13.6346&period=pastYear&depth=4.9&kappa=1.2&run=1');
    const link = parsePermalink('?' + q, { periods: ['pastYear', '2024'] });
    assert.deepEqual(link, { mode: 'api', run: true, lat: 52.4322, lon: 13.6346, depth: 4.9, kappa: 1.2, period: 'pastYear' });
  });

  it('rejects unknown modes and drops invalid or non-whitelisted values', () => {
    assert.equal(parsePermalink('?mode=evil'), null);
    assert.equal(parsePermalink(''), null);
    const link = parsePermalink('?mode=curated&lake=atlantis&lat=95&lon=10&depth=-3&kappa=abc&period=x',
      { lakes: ['stechlin'], periods: ['pastYear'] });
    assert.deepEqual(link, { mode: 'curated', run: false });
    assert.equal(parsePermalink('?mode=curated&lake=<script>', {}).lake, undefined);
    // A rejected lake must not fall back to running the default lake
    assert.equal(parsePermalink('?mode=curated&lake=atlantis&run=1', { lakes: ['stechlin'] }).run, false);
    assert.equal(parsePermalink('?mode=curated&lake=stechlin&run=1', { lakes: ['stechlin'] }).run, true);
  });

  it('checks perpetual lakes against their own list', () => {
    const allowed = { lakes: ['stechlin'], perpetualLakes: ['custom_coords', 'baikal'] };
    assert.equal(parsePermalink('?mode=perpetual&lake=baikal', allowed).lake, 'baikal');
    assert.equal(parsePermalink('?mode=perpetual&lake=stechlin', allowed).lake, undefined);
  });

  it('describes the default app state as an API-mode link', () => {
    const p = appApi.currentPermalinkParams();
    assert.equal(p.mode, 'api');
    assert.ok('depth' in p && 'kappa' in p);
  });
});

describe('multi-year ERA5 runs', () => {
  const time = require(path.join(ROOT, 'model', 'lib', 'time.js'));
  const now = new Date(Date.UTC(2026, 11, 18));

  it('validates year ranges', () => {
    assert.equal(time.validateYearRange(2015, 2020, now), null);
    assert.equal(time.validateYearRange(2020, 2020, now), null);
    assert.match(time.validateYearRange(1939, 1945, now), /1940/);
    assert.match(time.validateYearRange(2020, 2027, now), /after 2026/);
    assert.match(time.validateYearRange(2020, 2015, now), /before/);
    assert.match(time.validateYearRange(2000, 2015, now), /At most 10/);
    assert.match(time.validateYearRange(2015.5, 2016, now), /whole years/);
  });

  it('counts days including leap years', () => {
    assert.equal(time.getYearRangeDates(2015, 2020).days, 6 * 365 + 2);
    assert.equal(time.getYearRangeDates(2023, 2023).days, 365);
    assert.equal(time.getYearRangeDates(2015, 2016).endD.toISOString().slice(0, 10), '2016-12-31');
  });

  it('builds the matching offline fallback series and requests the range from Open-Meteo', async () => {
    const climate = require(path.join(ROOT, 'model', 'lib', 'climate.js'));
    const series = climate.generateSynopticClimateSeries(60, 30, 'years', null, { fromYear: 2015, toYear: 2016 });
    assert.equal(series.steps.length, (365 + 366) * 24);
    assert.equal(series.steps[0].dateStr, '2015-01-01');
    assert.equal(series.steps[series.steps.length - 1].dateStr, '2016-12-31');

    const providers = require(path.join(ROOT, 'model', 'lib', 'providers.js'));
    const realFetch = globalThis.fetch;
    let requested = null;
    globalThis.fetch = async (url) => {
      requested = new URL(url);
      return { ok: true, json: async () => ({ hourly: {
        time: ['2015-01-01T00:00', '2015-01-01T01:00'], temperature_2m: [1, 2], shortwave_radiation: [0, 0],
        wind_speed_10m: [3, 3], relative_humidity_2m: [80, 80], surface_pressure: [1000, 1000],
        cloud_cover: [50, 50], snowfall: [0, 0]
      } }) };
    };
    try {
      await providers.fetchOpenMeteoSeries(60, 30, 'years', { fromYear: 2015, toYear: 2020 });
    } finally {
      globalThis.fetch = realFetch;
    }
    assert.equal(requested.searchParams.get('start_date'), '2015-01-01');
    assert.equal(requested.searchParams.get('end_date'), '2020-12-31');
  });

  it('carries the range in shareable links', () => {
    const { buildPermalinkQuery, parsePermalink } = require(path.join(ROOT, 'model', 'lib', 'permalink.js'));
    const q = buildPermalinkQuery({ mode: 'api', lat: 60, lon: 30, period: 'years', from: '2015', to: '2020', run: true });
    const link = parsePermalink(q, { periods: ['years'] });
    assert.equal(link.from, 2015);
    assert.equal(link.to, 2020);
  });
});
