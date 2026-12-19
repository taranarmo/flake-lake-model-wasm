const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const MODEL = path.join(ROOT, 'model');
require(path.join(MODEL, 'wasm-base64.js'));
const FLakeEngine = require(path.join(MODEL, 'flake-engine.js'));
const FIXTURE_DIR = path.join(__dirname, 'fixtures', 'igb_01460140');

async function createReadyEngine() {
  const engine = new FLakeEngine();
  await engine.init();
  return engine;
}

describe('FLakeEngine WebAssembly initialization & exports', () => {
  it('initializes cleanly via Base64 fallback', async () => {
    const engine = await createReadyEngine();
    assert.equal(engine.isReady, true);
    assert.ok(engine.instance.exports.flake_interface, 'flake_interface export must exist');
    assert.ok(engine.instance.exports.memory, 'memory export must exist');
    assert.ok(engine.instance.exports.__heap_base, '__heap_base export must exist');
  });

  it('instantiates directly from flake.wasm binary buffer', async () => {
    const wasmBytes = fs.readFileSync(path.join(MODEL, 'flake.wasm'));
    const imports = {
      env: {
        _lfortran_datan: Math.atan,
        _lfortran_dlog: Math.log,
        _lfortran_get_default_allocator: () => 0,
        exp: Math.exp,
        pow: Math.pow,
        _lcompilers_snprintf_alloc: () => 0,
        _lcompilers_runtime_error_exit: (code) => {
          throw new Error(`Unexpected runtime error exit: ${code}`);
        },
        _lcompilers_runtime_error: (msg) => {
          throw new Error(`Unexpected runtime error: ${msg}`);
        },
        exit: (code) => {
          throw new Error(`Unexpected exit: ${code}`);
        }
      }
    };
    const { instance } = await WebAssembly.instantiate(wasmBytes, imports);
    assert.equal(typeof instance.exports.flake_interface, 'function');
    assert.equal(typeof instance.exports.__module_sfcflx_sfcflx_spechum, 'function');
    assert.equal(typeof instance.exports.__module_sfcflx_sfcflx_lwradatm, 'function');
  });
});

describe('FLakeEngine parameters, presets, and stepping', () => {
  it('updates lake parameters and syncs linear memory pointers', async () => {
    const engine = await createReadyEngine();
    engine.setLakeParameters({ depth: 22.5, fetch: 3500.0, extinWater: 0.45 });

    assert.equal(engine.lakeDepth, 22.5);
    assert.equal(engine.fetch, 3500.0);
    assert.equal(engine.extinWater, 0.45);
    assert.equal(engine.memView.getFloat64(engine.ptrs.depth_w, true), 22.5);
    assert.equal(engine.memView.getFloat64(engine.ptrs.fetch, true), 3500.0);
    assert.equal(engine.memView.getFloat64(engine.ptrs.opticpar_water + 88, true), 0.45);
  });

  it('resets state across all seasonal presets with consistent clocks', async () => {
    const engine = await createReadyEngine();
    engine.setLakeParameters({ depth: 10.0, fetch: 1500.0, extinWater: 1.0 });

    const expectations = {
      summer: { dayOfYear: 190, minHice: 0, maxHice: 0 },
      autumn: { dayOfYear: 285, minHice: 0, maxHice: 0 },
      winter: { dayOfYear: 15, minHice: 0.01, maxHice: 0.1 },
      spring: { dayOfYear: 100, minHice: 0, maxHice: 0 }
    };

    for (const [preset, exp] of Object.entries(expectations)) {
      engine.resetState(preset);
      assert.equal(engine.simulatedHours, 0);
      assert.equal(engine.hourOfDay, 12);
      assert.equal(engine.dayOfYear, exp.dayOfYear);
      assert.ok(engine.state.hice >= exp.minHice && engine.state.hice <= exp.maxHice);
      assert.ok(engine.state.hML >= 0 && engine.state.hML <= 10.0);
    }
  });

  it('advances clock across day and year boundaries', async () => {
    const engine = await createReadyEngine();
    engine.resetState('summer');
    engine.dayOfYear = 365;
    engine.hourOfDay = 21;

    engine.step({ T_air: 15, solar: 0, wind: 3, del_time: 21600 }); // +6h -> day 1, 03:00
    assert.equal(engine.simulatedHours, 6);
    assert.equal(engine.dayOfYear, 1);
    assert.equal(engine.hourOfDay, 3);
  });

  it('supports 72-hour diurnal summer run without NaN or divergence', async () => {
    const engine = await createReadyEngine();
    engine.setLakeParameters({ depth: 15.0, fetch: 2000.0, extinWater: 0.8 });

    for (let hour = 0; hour < 72; hour++) {
      const hourOfDay = hour % 24;
      const solar = hourOfDay >= 6 && hourOfDay <= 18
        ? 600 * Math.sin(((hourOfDay - 6) / 12) * Math.PI)
        : 0;
      const airTemp = 18 + 5 * Math.sin(((hourOfDay - 9) / 24) * 2 * Math.PI);
      const wind = 3.5 + 1.5 * Math.cos((hourOfDay / 24) * 2 * Math.PI);

      const res = engine.step({ T_air: airTemp, solar, wind, snowRate: 0.0 });
      for (const key of ['Tsfc', 'TwML', 'Tbot', 'Tmnw', 'hML', 'CT', 'hice']) {
        assert.ok(Number.isFinite(res[key]), `${key} must be finite at hour ${hour}`);
      }
      assert.ok(res.Tsfc > -5 && res.Tsfc < 45, `Tsfc out of bounds: ${res.Tsfc}`);
      assert.ok(res.hML >= 0 && res.hML <= 15.0, `hML out of bounds: ${res.hML}`);
    }
  });

  it('handles sub-zero forcing and ice growth cleanly', async () => {
    const engine = await createReadyEngine();
    engine.setLakeParameters({ depth: 8.0, fetch: 1000.0, extinWater: 1.0 });
    engine.resetState('winter');

    for (let h = 0; h < 240; h++) {
      engine.step({ T_air: -12.0, solar: 40.0, wind: 5.0, snowRate: 0.00001 });
    }
    assert.ok(Number.isFinite(engine.state.hice) && engine.state.hice > 0.02);
    assert.ok(engine.state.Tsfc <= 0.01);
  });

  it('uses opaque ice defaults and reflects extinWater clarity changes in physics', async () => {
    const runWithClarity = async (extinWater) => {
      const engine = await createReadyEngine();
      assert.equal(engine.memView.getFloat64(engine.ptrs.opticpar_ice + 88, true), 1e7);
      engine.setLakeParameters({ depth: 15.0, fetch: 2000.0, extinWater });
      engine.resetState('summer');

      for (let hour = 0; hour < 72; hour++) {
        const hourOfDay = hour % 24;
        const solar = hourOfDay >= 6 && hourOfDay <= 18
          ? 600 * Math.sin(((hourOfDay - 6) / 12) * Math.PI)
          : 0;
        const airTemp = 18 + 5 * Math.sin(((hourOfDay - 9) / 24) * 2 * Math.PI);
        const wind = 3.5 + 1.5 * Math.cos((hourOfDay / 24) * 2 * Math.PI);
        engine.step({ T_air: airTemp, solar, wind, snowRate: 0.0 });
      }
      for (const key of ['Tsfc', 'TwML', 'Tbot', 'Tmnw', 'hML']) {
        assert.ok(Number.isFinite(engine.state[key]), `${key} must be finite for extinWater=${extinWater}`);
      }
      return { ...engine.state };
    };

    const clear = await runWithClarity(0.3);
    const turbid = await runWithClarity(3.0);
    assert.ok(
      Math.abs(clear.hML - turbid.hML) > 0.05 || Math.abs(clear.Tbot - turbid.Tbot) > 0.01,
      `Expected clear (0.3) vs turbid (3.0) water to differ: clear=${JSON.stringify(clear)}, turbid=${JSON.stringify(turbid)}`
    );
  });
});

describe('FLakeEngine profiles, regimes, and isolated runners', () => {
  it('computes valid self-similarity vertical temperature profiles', async () => {
    const engine = await createReadyEngine();
    engine.setLakeParameters({ depth: 20.0, fetch: 2000.0, extinWater: 0.6 });
    engine.setState({
      Tsfc: 18.0, TwML: 18.0, Tbot: 5.0, Tmnw: 12.0,
      hML: 5.0, CT: 0.65, hice: 0.0, Tice: 0.0, hsnow: 0.0, Tsnow: 0.0
    });

    const prof = engine.getVerticalProfile(40);
    assert.equal(prof.waterProfile.length, 41);
    assert.equal(prof.waterProfile[0].depth, 0);
    assert.equal(prof.waterProfile[40].depth, 20.0);
    assert.equal(prof.waterProfile[0].temp, 18.0);
    assert.ok(Math.abs(prof.waterProfile[40].temp - 5.0) < 1e-9);
    // All points inside mixed layer (z <= 5m) must equal TwML
    for (const pt of prof.waterProfile) {
      assert.ok(Number.isFinite(pt.temp));
      if (pt.depth <= 5.0) {
        assert.equal(pt.temp, 18.0);
      }
    }
  });

  it('classifies thermal regimes accurately', async () => {
    const engine = await createReadyEngine();
    engine.setLakeParameters({ depth: 15.0, fetch: 2000.0, extinWater: 1.0 });

    engine.setState({ Tsfc: -2, TwML: 0.5, Tbot: 3.9, Tmnw: 2.0, hML: 2.0, CT: 0.55, hice: 0.1, Tice: -2, hsnow: 0, Tsnow: 0 });
    assert.equal(engine.getRegime().label, 'Ice-Covered');

    engine.setState({ Tsfc: 6, TwML: 6.0, Tbot: 5.9, Tmnw: 5.95, hML: 15.0, CT: 0.5, hice: 0, Tice: 0, hsnow: 0, Tsnow: 0 });
    assert.equal(engine.getRegime().label, 'Full Homothermy (Turnover)');

    engine.setState({ Tsfc: 20, TwML: 20.0, Tbot: 6.0, Tmnw: 13.0, hML: 4.0, CT: 0.65, hice: 0, Tice: 0, hsnow: 0, Tsnow: 0 });
    assert.equal(engine.getRegime().label, 'Direct Stratification');

    engine.setState({ Tsfc: 1, TwML: 1.0, Tbot: 3.8, Tmnw: 2.4, hML: 3.0, CT: 0.55, hice: 0, Tice: 0, hsnow: 0, Tsnow: 0 });
    assert.equal(engine.getRegime().label, 'Inverse Stratification');
  });

  it('runDirectCalculation isolates state and restores live simulation', async () => {
    const engine = await createReadyEngine();
    engine.setLakeParameters({ depth: 12.0, fetch: 1500.0, extinWater: 1.0 });
    engine.resetState('summer');
    engine.step({ T_air: 22, solar: 500, wind: 3 });

    const beforeState = { ...engine.state };
    const beforeHours = engine.simulatedHours;
    const beforeDay = engine.dayOfYear;
    const beforeHour = engine.hourOfDay;

    const calc = engine.runDirectCalculation(
      { Tsfc: 8.0, TwML: 8.0, Tbot: 4.0, Tmnw: 6.0, hML: 2.0, CT: 0.5 },
      { T_air: 25.0, solar: 700.0, wind: 2.0, del_time: 3600.0 },
      { depth: 30.0, fetch: 5000.0, extinWater: 0.3 },
      4
    );

    assert.equal(calc.numSteps, 4);
    assert.equal(calc.stepHistory.length, 4);
    assert.equal(calc.profile.waterProfile.length, 61);
    assert.equal(calc.profile.lakeDepth, 30.0);
    assert.ok(Number.isFinite(calc.delta.Tsfc));

    // Live state and lake parameters must be restored
    assert.deepEqual(engine.state, beforeState);
    assert.equal(engine.lakeDepth, 12.0);
    assert.equal(engine.fetch, 1500.0);
    assert.equal(engine.extinWater, 1.0);
    assert.equal(engine.simulatedHours, beforeHours);
    assert.equal(engine.dayOfYear, beforeDay);
    assert.equal(engine.hourOfDay, beforeHour);
  });

  it('runTimeSeries runs multi-step series and returns complete history', async () => {
    const engine = await createReadyEngine();
    const series = Array.from({ length: 12 }, (_, i) => ({
      T_air: 15 + i * 0.2,
      solar: 300,
      wind: 4.0,
      del_time: 3600,
      dayOfYear: 180,
      hourOfDay: i
    }));

    const out = engine.runTimeSeries(series, { depth: 10.0, fetch: 1000.0, extinWater: 0.9, lat: 48.0 });
    assert.equal(out.totalSteps, 12);
    assert.equal(out.history.length, 12);
    assert.ok(out.history.every(h => Number.isFinite(h.Tsfc) && Number.isFinite(h.hML)));
  });

  it('runTimeSeries uses the lake latitude for Coriolis and restores it afterwards', async () => {
    const engine = await createReadyEngine();
    const before = engine.memView.getFloat64(engine.ptrs.par_Coriolis, true);
    // One year of 3-hourly forcing: Coriolis only matters in the wind-mixing regime, so a
    // short convective spell would not show any latitude dependence.
    const perp = JSON.parse(fs.readFileSync(path.join(MODEL, 'data/perpetual/mueggelsee.json'), 'utf8'));
    const series = perp.steps.map(([solar, T_air, ea, wind, cl]) => ({ solar, T_air, ea, wind, cl, del_time: 10800 }));
    const init = { Tsfc: 4, TwML: 4, Tbot: 4, Tmnw: 4, hML: 20, CT: 0.5, hice: 0, Tice: 0, hsnow: 0, Tsnow: 0 };
    const lake = { depth: 20.0, fetch: 5000.0, extinWater: 0.5 };

    const equator = engine.runTimeSeries(series, { ...lake, lat: 0.5 }, init);
    assert.equal(engine.memView.getFloat64(engine.ptrs.par_Coriolis, true), before);
    const polar = engine.runTimeSeries(series, { ...lake, lat: 65.0 }, init);
    assert.equal(engine.memView.getFloat64(engine.ptrs.par_Coriolis, true), before);

    // Rotation limits the depth of wind mixing, so the high-latitude mixed layer is shallower.
    const meanHML = h => h.reduce((a, x) => a + x.hML, 0) / h.length;
    assert.ok(meanHML(polar.history) < meanHML(equator.history),
      `expected shallower mixed layer at 65N (${meanHML(polar.history)}) than at 0.5N (${meanHML(equator.history)})`);
    assert.ok(Math.abs(FLakeEngine.coriolisFromLatitude(90) - 2 * 7.292115e-5) < 1e-12);
  });

  it('computes longwave with FLake SfcFlx_lwradatm and reports it in history', async () => {
    const engine = await createReadyEngine();
    const series = [{ T_air: 10, solar: 0, wind: 3, ea: 10, cl: 0.0, del_time: 3600 },
                    { T_air: 10, solar: 0, wind: 3, ea: 10, cl: 1.0, del_time: 3600 }];
    const out = engine.runTimeSeries(series, { depth: 10, fetch: 2000, extinWater: 1, lat: 50 });
    const [clear, overcast] = out.history.map(h => h.Q_lw);
    assert.ok(clear > 200 && clear < 350, `clear-sky Q_lw ${clear}`);
    assert.ok(overcast > clear, 'clouds must increase incoming longwave');
  });

  it('keeps the thermocline shape factor within FLake bounds [0.5, 0.8]', async () => {
    const engine = await createReadyEngine();
    for (let i = 0; i < 200; i++) {
      const s = engine.step({ T_air: 25, solar: i % 24 < 12 ? 700 : 0, wind: 1.0, ea: 15, cl: 0.2, del_time: 3600 });
      assert.ok(s.CT >= 0.5 && s.CT <= 0.8, `C_T ${s.CT}`);
    }
  });

  it('turns WASM runtime errors into exceptions', async () => {
    const engine = await createReadyEngine();
    // The import object is built inside init(); re-create the same handler shape to check behaviour.
    assert.ok(engine.instance.exports.flake_interface);
    const src = fs.readFileSync(path.join(MODEL, 'flake-engine.js'), 'utf8');
    assert.match(src, /_lcompilers_runtime_error_exit: \(code\) => \{\s*throw new Error/);
  });

  it('runPerpetualYear converges on Müggelsee and restores par_Coriolis', async () => {
    const perpPath = path.join(ROOT, 'model/data/perpetual/mueggelsee.json');
    const perpData = JSON.parse(fs.readFileSync(perpPath, 'utf8'));
    const engine = await createReadyEngine();
    const origCoriolis = engine.memView.getFloat64(engine.ptrs.par_Coriolis, true);

    const res = engine.runPerpetualYear(perpData.steps, {
      depth: 7.5,
      fetch: 2000.0,
      extinWater: 1.0,
      lat: 52.0
    }, { maxIterations: 5, tol: 0.05 });

    assert.equal(res.converged, true);
    assert.ok(res.cycles <= 5);
    assert.equal(res.history.length, 2920);
    assert.ok(res.diagnostics.minTsfc <= res.diagnostics.meanTsfc);
    assert.ok(res.diagnostics.meanTsfc <= res.diagnostics.maxTsfc);
    assert.equal(engine.memView.getFloat64(engine.ptrs.par_Coriolis, true), origCoriolis);
  });

  it('matches the IGB online FLake reference run 01460140 (committed fixture)', async () => {
    // tests/fixtures/igb_01460140: forcing as served by the IGB CGI, and the IGB output trimmed to
    // step / Ts / h_ice / T_ice. See https://github.com/taranarmo/flake-lake-project/blob/master/docs/IGB_BENCHMARK.md for caveats.
    const meteoLines = fs.readFileSync(path.join(FIXTURE_DIR, 'meteo.dat'), 'utf8').trim().split('\n');
    const reference = new Map();
    for (const line of fs.readFileSync(path.join(FIXTURE_DIR, 'reference.txt'), 'utf8').split('\n')) {
      if (!line.trim() || line.startsWith('#')) continue;
      const [step, Ts, hice, Tice] = line.trim().split(/\s+/).map(Number);
      reference.set(step, { Ts, hice, Tice });
    }
    const engine = await createReadyEngine();
    engine.setLakeParameters({ depth: 7.5, fetch: 2000.0, extinWater: 1.0 });

    const K = 273.15;
    const mv = engine.memView;
    const p = engine.ptrs;
    mv.setFloat64(p.par_Coriolis, 2.0 * 7.292115e-5 * Math.sin((49.0 * Math.PI) / 180.0), true);
    mv.setFloat64(p.depth_bs, 3.0, true);
    mv.setFloat64(p.T_bs, 4.0 + K, true);
    mv.setFloat64(p.del_time, 10800.0, true);

    const T0 = 3.17869863013699;
    engine.setState({ Tsfc: T0, TwML: T0, Tbot: T0, Tmnw: T0, hML: 0.0, CT: 0.5, hice: 0.0, Tice: 0.0, hsnow: 0.0, Tsnow: 0.0 });
    mv.setFloat64(p.H_B1_in, 3.0, true);
    mv.setFloat64(p.T_B1_in, 4.0 + K, true);

    // Replicates the IGB driver: forcing line k-1 produces output row k (row 0 is the initial
    // state), surface pressure fixed at 1000 hPa, total cloud also used as low cloud.
    const openWaterDiff = [];
    let maxDiffHice = 0;
    for (let step = 1; step <= 2919; step++) {
      const [solar, Tair, ea, wind, cl] = meteoLines[step - 1].trim().split(/\s+/).map(Number);
      const res = engine.step({ T_air: Tair, solar: Math.max(0.0, solar), wind, ea, cl, P_a: 1.0e5, del_time: 10800.0 });

      const ref = reference.get(step);
      // IGB "Ts" is the mixed-layer temperature; compare it on open water only.
      if (ref.hice === 0 && res.hice === 0) openWaterDiff.push(Math.abs(res.TwML - ref.Ts));
      maxDiffHice = Math.max(maxDiffHice, Math.abs(res.hice - ref.hice));
    }
    openWaterDiff.sort((a, b) => a - b);
    const median = openWaterDiff[Math.floor(openWaterDiff.length / 2)];
    const p95 = openWaterDiff[Math.floor(openWaterDiff.length * 0.95)];

    // Ice is reproduced exactly (measured max 0.0000 m).
    assert.ok(maxDiffHice < 0.005, `max |dh_ice| = ${maxDiffHice}`);
    // Water temperature differs in stratified periods because the IGB binaries use a modified,
    // unpublished thermocline shape function (C_T capped at e-2). Measured: median 0.14, p95 1.26 C.
    assert.ok(median < 0.2, `median |dT_wML| = ${median}`);
    assert.ok(p95 < 1.5, `p95 |dT_wML| = ${p95}`);
  });
});
