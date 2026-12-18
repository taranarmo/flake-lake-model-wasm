/**
 * FLake WebAssembly Simulation Engine
 * Wrapper around FLake (Freshwater Lake model) compiled with LFortran.
 */

/** Angular velocity of the Earth's rotation (rad/s). */
const EARTH_OMEGA = 7.292115e-5;

/** FLake bounds on the thermocline shape factor (flake_parameters.f90: C_T_min / C_T_max). */
const C_T_MIN = 0.5;
const C_T_MAX = 0.8;

class FLakeEngine {
  /** Coriolis parameter f = 2 Ω sin(φ) for a latitude in degrees. */
  static coriolisFromLatitude(lat) {
    return 2.0 * EARTH_OMEGA * Math.sin((lat * Math.PI) / 180.0);
  }

  constructor() {
    this.instance = null;
    this.memory = null;
    this._memView = null;
    this.ptrs = {};
    this.isReady = false;

    // Default lake parameters
    this.lakeDepth = 12.0;       // meters
    this.fetch = 1500.0;         // wind fetch in meters
    this.extinWater = 1.0;       // light extinction coeff (1/m)
    this.timeStepSec = 3600.0;   // 1 hour
    this.simulatedHours = 0;

    // Simulation time tracking
    this.dayOfYear = 150;        // starting ~ end of May
    this.hourOfDay = 12;
    this.yearLength = 365;       // days; set to 366 by callers that know the year is a leap year

    // Derived forcing of the most recent step (W/m2, kg/kg), for diagnostics and charts
    this.lastForcing = { Q_lw: null, q_air: null };

    // Current state outputs
    this.state = {
      Tsfc: 14.0,
      TwML: 14.0,
      Tmnw: 9.5,
      Tbot: 4.2,
      hML: 3.5,
      CT: 0.65,
      hice: 0.0,
      Tice: 0.0,
      hsnow: 0.0,
      Tsnow: 0.0
    };
  }

  /**
   * DataView over the current WASM linear memory. Re-created when the memory has grown,
   * because growth detaches the previous ArrayBuffer.
   */
  get memView() {
    if (this.memory && (!this._memView || this._memView.buffer !== this.memory.buffer)) {
      this._memView = new DataView(this.memory.buffer);
    }
    return this._memView;
  }

  /**
   * Returns the Base64-encoded flake.wasm. Uses FLAKE_WASM_BASE64 if a script already defined it
   * (Node tests require wasm-base64.js), otherwise injects wasm-base64.js into the page.
   */
  static async loadEmbeddedWasmBase64() {
    const g = typeof globalThis !== 'undefined' ? globalThis : window;
    if (g.FLAKE_WASM_BASE64) return g.FLAKE_WASM_BASE64;
    if (typeof document !== 'undefined') {
      await new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'wasm-base64.js';
        script.onload = resolve;
        script.onerror = () => reject(new Error("wasm-base64.js could not be loaded"));
        document.head.appendChild(script);
      });
      if (g.FLAKE_WASM_BASE64) return g.FLAKE_WASM_BASE64;
    }
    throw new Error("flake.wasm could not be fetched and FLAKE_WASM_BASE64 is missing.");
  }

  /**
   * Initializes WASM instance via fetch or base64 fallback.
   */
  async init() {
    const imports = {
      env: {
        _lfortran_datan: Math.atan,
        _lfortran_dlog: Math.log,
        _lfortran_get_default_allocator: () => 0,
        exp: Math.exp,
        pow: Math.pow,
        _lcompilers_snprintf_alloc: () => 0,
        // A Fortran runtime error or STOP must abort the run instead of letting it
        // continue with whatever happens to be in memory.
        _lcompilers_runtime_error_exit: (code) => {
          throw new Error(`FLake WASM runtime error (exit code ${code})`);
        },
        _lcompilers_runtime_error: (msg) => console.error("FLake WASM runtime error:", msg),
        exit: (code) => {
          if (code !== 0) throw new Error(`FLake WASM exited with code ${code}`);
        }
      }
    };

    let instance = null;

    // Preferred path under HTTP(S): stream-compile flake.wasm next to the page.
    try {
      if (typeof fetch === 'function' && typeof location !== 'undefined' && location.protocol !== 'file:') {
        const response = await fetch('flake.wasm');
        if (response.ok) {
          const isWasmMime = (response.headers.get('Content-Type') || '').includes('application/wasm');
          if (isWasmMime && WebAssembly.instantiateStreaming) {
            ({ instance } = await WebAssembly.instantiateStreaming(response, imports));
          } else {
            ({ instance } = await WebAssembly.instantiate(await response.arrayBuffer(), imports));
          }
        }
      }
    } catch (e) {
      console.warn("Fetching flake.wasm failed, falling back to embedded Base64 WASM:", e);
    }

    // Fallback (file:// pages, Node): the Base64 copy in wasm-base64.js, loaded only when needed.
    if (!instance) {
      const b64 = await FLakeEngine.loadEmbeddedWasmBase64();
      const binaryStr = atob(b64);
      const bytes = new Uint8Array(binaryStr.length);
      for (let i = 0; i < binaryStr.length; i++) {
        bytes[i] = binaryStr.charCodeAt(i);
      }
      ({ instance } = await WebAssembly.instantiate(bytes.buffer, imports));
    }

    this.instance = instance;
    this.memory = instance.exports.memory;

    // Call global constructors
    if (instance.exports.__wasm_call_ctors) {
      instance.exports.__wasm_call_ctors();
    }

    this.allocateMemory();
    this.resetState('summer');
    this.isReady = true;
    return true;
  }

  allocateMemory() {
    // Engine-owned variables live just above the linker's heap base. Guessing a fixed
    // address would risk overlapping the WASM stack, so require the export.
    if (!this.instance.exports.__heap_base) {
      throw new Error("flake.wasm does not export __heap_base; rebuild it with wasm-ld --export-all.");
    }
    const heapBase = this.instance.exports.__heap_base.value;
    let offset = Math.ceil(heapBase / 8) * 8 + 128;

    const allocDouble = (initialVal = 0.0) => {
      const ptr = offset;
      this.memView.setFloat64(ptr, initialVal, true);
      offset += 8;
      return ptr;
    };

    const allocOptic = (extin0) => {
      const ptr = offset;
      this.memView.setInt32(ptr, 1, true); // nband_optic = 1
      this.memView.setFloat64(ptr + 8, 1.0, true); // frac_optic(1) = 1.0
      for (let i = 1; i < 10; i++) {
        this.memView.setFloat64(ptr + 8 + i * 8, 0.0, true);
      }
      this.memView.setFloat64(ptr + 88, extin0, true); // extincoef_optic(1)
      for (let i = 1; i < 10; i++) {
        this.memView.setFloat64(ptr + 88 + i * 8, 1e7, true);
      }
      offset += 256;
      return ptr;
    };

    this.ptrs = {
      // Atmospheric & forcing
      dMsnowdt_in: allocDouble(0.0),
      I_atm_in: allocDouble(450.0),
      Q_atm_lw_in: allocDouble(310.0),
      height_u_in: allocDouble(10.0),
      height_tq_in: allocDouble(2.0),
      U_a_in: allocDouble(3.5),
      T_a_in: allocDouble(291.15),
      q_a_in: allocDouble(0.007),
      P_a_in: allocDouble(101325.0),

      // Lake basin & constants
      depth_w: allocDouble(this.lakeDepth),
      fetch: allocDouble(this.fetch),
      depth_bs: allocDouble(2.5),
      T_bs: allocDouble(277.15),      // 4 C sediment
      par_Coriolis: allocDouble(1e-4), // ~43 deg N; runs override it from the lake latitude
      del_time: allocDouble(this.timeStepSec),

      // Input prognostic states
      T_snow_in: allocDouble(273.15),
      T_ice_in: allocDouble(273.15),
      T_mnw_in: allocDouble(282.65),  // 9.5 C
      T_wML_in: allocDouble(287.15),  // 14.0 C
      T_bot_in: allocDouble(277.35),  // 4.2 C
      T_B1_in: allocDouble(277.15),
      C_T_in: allocDouble(0.65),
      h_snow_in: allocDouble(0.0),
      h_ice_in: allocDouble(0.0),
      h_ML_in: allocDouble(3.5),
      H_B1_in: allocDouble(1.0),
      T_sfc_p: allocDouble(287.15),

      // Albedos
      albedo_water: allocDouble(0.07),
      albedo_ice: allocDouble(0.60),
      albedo_snow: allocDouble(0.75),

      // Optical parameters
      opticpar_water: allocOptic(this.extinWater),
      opticpar_ice: allocOptic(1e7),
      opticpar_snow: allocOptic(1e7),

      // Output prognostic states
      T_snow_out: allocDouble(0.0),
      T_ice_out: allocDouble(0.0),
      T_mnw_out: allocDouble(0.0),
      T_wML_out: allocDouble(0.0),
      T_bot_out: allocDouble(0.0),
      T_B1_out: allocDouble(0.0),
      C_T_out: allocDouble(0.0),
      h_snow_out: allocDouble(0.0),
      h_ice_out: allocDouble(0.0),
      h_ML_out: allocDouble(0.0),
      H_B1_out: allocDouble(0.0),
      T_sfc_n: allocDouble(0.0),

      // Diagnostic / Atmospheric radiation helpers
      sp_ea: allocDouble(0.0),
      sp_Pa: allocDouble(101325.0),
      lw_Ta: allocDouble(280.0),
      lw_ea: allocDouble(1000.0),
      lw_cl: allocDouble(0.0),
      lw_cl_low: allocDouble(-1.0)
    };
  }

  /** Sets the Coriolis parameter from a latitude in degrees (no-op when lat is null). */
  setLatitude(lat) {
    if (lat == null || !Number.isFinite(lat)) return;
    this.memView.setFloat64(this.ptrs.par_Coriolis, FLakeEngine.coriolisFromLatitude(lat), true);
  }

  setLakeParameters({ depth, fetch, extinWater }) {
    if (depth != null) {
      this.lakeDepth = depth;
      this.memView.setFloat64(this.ptrs.depth_w, depth, true);
    }
    if (fetch != null) {
      this.fetch = fetch;
      this.memView.setFloat64(this.ptrs.fetch, fetch, true);
    }
    if (extinWater != null) {
      // FLake divides by the extinction coefficient (flake_driver.incf: conv_equil_h_scale),
      // so 0 would give Inf; see "Known Issues" in flake-lake-model/UPSTREAM_CHANGES.md.
      extinWater = Math.max(1e-3, extinWater);
      this.extinWater = extinWater;
      this.memView.setFloat64(this.ptrs.opticpar_water + 88, extinWater, true);
    }
  }

  resetState(preset = 'summer') {
    const mv = this.memView;
    const p = this.ptrs;
    if (!mv || !p.T_sfc_p) return;

    let init = {
      Tsfc: 16.0,
      TwML: 16.0,
      Tbot: 4.2,
      Tmnw: 10.5,
      hML: 3.5,
      CT: 0.65,
      hice: 0.0,
      Tice: 0.0,
      hsnow: 0.0,
      Tsnow: 0.0
    };

    if (preset === 'winter') {
      init = {
        Tsfc: -1.0,
        TwML: 0.2,
        Tbot: 3.9,
        Tmnw: 2.0,
        hML: this.lakeDepth * 0.9,
        CT: 0.55,
        hice: 0.02,
        Tice: -1.0,
        hsnow: 0.005,
        Tsnow: -1.5
      };
      this.dayOfYear = 15;
    } else if (preset === 'autumn') {
      init = {
        Tsfc: 9.0,
        TwML: 9.0,
        Tbot: 4.5,
        Tmnw: 7.2,
        hML: this.lakeDepth * 0.6,
        CT: 0.68,
        hice: 0.0,
        Tice: 0.0,
        hsnow: 0.0,
        Tsnow: 0.0
      };
      this.dayOfYear = 285;
    } else if (preset === 'spring') {
      init = {
        Tsfc: 4.0,
        TwML: 4.0,
        Tbot: 4.0,
        Tmnw: 4.0,
        hML: this.lakeDepth,
        CT: 0.50,
        hice: 0.0,
        Tice: 0.0,
        hsnow: 0.0,
        Tsnow: 0.0
      };
      this.dayOfYear = 100;
    } else {
      this.dayOfYear = 190;
    }

    this.simulatedHours = 0;
    this.hourOfDay = 12;

    const K = 273.15;
    mv.setFloat64(p.T_sfc_p, init.Tsfc + K, true);
    mv.setFloat64(p.T_wML_in, init.TwML + K, true);
    mv.setFloat64(p.T_mnw_in, init.Tmnw + K, true);
    mv.setFloat64(p.T_bot_in, init.Tbot + K, true);
    mv.setFloat64(p.h_ML_in, init.hML, true);
    mv.setFloat64(p.C_T_in, init.CT, true);
    mv.setFloat64(p.h_ice_in, init.hice, true);
    mv.setFloat64(p.T_ice_in, init.Tice + K, true);
    mv.setFloat64(p.h_snow_in, init.hsnow, true);
    mv.setFloat64(p.T_snow_in, init.Tsnow + K, true);
    mv.setFloat64(p.H_B1_in, 1.0, true);
    mv.setFloat64(p.T_B1_in, init.Tbot + K, true);

    this.state = { ...init };
  }

  /**
   * Advances the simulation by one timestep.
   * @param {Object} forcing - { T_air, solar, wind, Q_lw, snowRate, del_time }
   */
  step(forcing) {
    if (!this.isReady) return this.state;

    const p = this.ptrs;
    let mv = this.memView;
    const K = 273.15;

    const Tair = Math.max(-50, Math.min(50, forcing.T_air));
    const solar = Math.max(0, forcing.solar);
    const wind = Math.max(0.2, forcing.wind);
    const snowRate = forcing.snowRate || 0.0;
    const delTime = forcing.del_time || this.timeStepSec;

    let Q_lw = forcing.Q_lw;
    const P_a = forcing.P_a != null ? forcing.P_a : (forcing.pressure != null ? forcing.pressure : 101325.0);
    let q_air = forcing.q_air;
    const exp = this.instance.exports;

    // Water vapour pressure (hPa): given directly, or from relative humidity (default 70 %).
    let eaHpa = forcing.ea != null ? forcing.ea : forcing.e_a;
    if (eaHpa == null) {
      const e_sat = 611.2 * Math.exp((17.67 * Tair) / (Tair + 243.5));
      const rh = forcing.rh != null ? forcing.rh : 0.70;
      eaHpa = (rh * e_sat) / 100.0;
    }
    const eaPa = eaHpa * 100.0;

    if (q_air == null) {
      if (exp.__module_sfcflx_sfcflx_spechum) {
        mv.setFloat64(p.sp_ea, eaPa, true);
        mv.setFloat64(p.sp_Pa, P_a, true);
        q_air = exp.__module_sfcflx_sfcflx_spechum(p.sp_ea, p.sp_Pa);
      } else {
        q_air = (0.622 * eaPa) / (P_a - 0.378 * eaPa);
      }
    }

    // Incoming longwave radiation: use FLake's own parameterisation (SfcFlx_lwradatm),
    // so every forcing source goes through the same formula as the IGB/DWD driver.
    if (Q_lw == null) {
      const cl = forcing.cl != null ? Math.max(0.0, Math.min(1.0, forcing.cl)) : 0.5;
      if (exp.__module_sfcflx_sfcflx_lwradatm) {
        mv.setFloat64(p.lw_Ta, Tair + K, true);
        mv.setFloat64(p.lw_ea, eaPa, true);
        mv.setFloat64(p.lw_cl, cl, true);
        // Low-level cloud fraction. Like the CLI driver (app/flake_cli.f90) and the IGB online
        // FLake, treat all cloud as low cloud unless told otherwise; with this convention the
        // engine reproduces the IGB reference ice exactly. Pass cl_low < 0 for "unknown".
        mv.setFloat64(p.lw_cl_low, forcing.cl_low != null ? forcing.cl_low : cl, true);
        Q_lw = -exp.__module_sfcflx_sfcflx_lwradatm(p.lw_Ta, p.lw_ea, p.lw_cl, p.lw_cl_low);
      } else {
        const eps_clear = Math.min(0.85, 0.61 + 0.005 * Math.sqrt(Math.min(eaPa, 2000)));
        Q_lw = eps_clear * (1.0 + 0.22 * cl * cl) * 5.670374e-8 * Math.pow(Tair + K, 4);
      }
    }
    this.lastForcing = { Q_lw, q_air };

    mv.setFloat64(p.P_a_in, P_a, true);
    mv.setFloat64(p.T_a_in, Tair + K, true);
    mv.setFloat64(p.I_atm_in, solar, true);
    mv.setFloat64(p.Q_atm_lw_in, Q_lw, true);
    mv.setFloat64(p.U_a_in, wind, true);
    mv.setFloat64(p.q_a_in, q_air, true);
    mv.setFloat64(p.dMsnowdt_in, snowRate, true);
    mv.setFloat64(p.del_time, delTime, true);

    this.instance.exports.flake_interface(
      p.dMsnowdt_in, p.I_atm_in, p.Q_atm_lw_in, p.height_u_in, p.height_tq_in,
      p.U_a_in, p.T_a_in, p.q_a_in, p.P_a_in,
      p.depth_w, p.fetch, p.depth_bs, p.T_bs, p.par_Coriolis, p.del_time,
      p.T_snow_in, p.T_ice_in, p.T_mnw_in, p.T_wML_in, p.T_bot_in, p.T_B1_in,
      p.C_T_in, p.h_snow_in, p.h_ice_in, p.h_ML_in, p.H_B1_in, p.T_sfc_p,
      p.albedo_water, p.albedo_ice, p.albedo_snow,
      p.opticpar_water, p.opticpar_ice, p.opticpar_snow,
      p.T_snow_out, p.T_ice_out, p.T_mnw_out, p.T_wML_out, p.T_bot_out, p.T_B1_out,
      p.C_T_out, p.h_snow_out, p.h_ice_out, p.h_ML_out, p.H_B1_out, p.T_sfc_n
    );
    mv = this.memView; // memory may have grown during the call

    const Tsfc = mv.getFloat64(p.T_sfc_n, true) - K;
    const TwML = mv.getFloat64(p.T_wML_out, true) - K;
    const Tmnw = mv.getFloat64(p.T_mnw_out, true) - K;
    const Tbot = mv.getFloat64(p.T_bot_out, true) - K;
    const hML = mv.getFloat64(p.h_ML_out, true);
    const CT = mv.getFloat64(p.C_T_out, true);
    const hice = mv.getFloat64(p.h_ice_out, true);
    const Tice = mv.getFloat64(p.T_ice_out, true) - K;
    const hsnow = mv.getFloat64(p.h_snow_out, true);
    const Tsnow = mv.getFloat64(p.T_snow_out, true) - K;

    if (!Number.isNaN(Tsfc) && Number.isFinite(Tsfc)) {
      this.state = {
        Tsfc,
        TwML,
        Tmnw,
        Tbot,
        hML: Math.min(this.lakeDepth, Math.max(0, hML)),
        CT: Math.min(C_T_MAX, Math.max(C_T_MIN, CT)),
        hice: Math.max(0, hice),
        Tice: Math.min(0, Tice),
        hsnow: Math.max(0, hsnow),
        Tsnow: Math.min(0, Tsnow)
      };

      mv.setFloat64(p.T_sfc_p, mv.getFloat64(p.T_sfc_n, true), true);
      mv.setFloat64(p.T_wML_in, mv.getFloat64(p.T_wML_out, true), true);
      mv.setFloat64(p.T_mnw_in, mv.getFloat64(p.T_mnw_out, true), true);
      mv.setFloat64(p.T_bot_in, mv.getFloat64(p.T_bot_out, true), true);
      mv.setFloat64(p.h_ML_in, mv.getFloat64(p.h_ML_out, true), true);
      mv.setFloat64(p.C_T_in, mv.getFloat64(p.C_T_out, true), true);
      mv.setFloat64(p.h_ice_in, mv.getFloat64(p.h_ice_out, true), true);
      mv.setFloat64(p.T_ice_in, mv.getFloat64(p.T_ice_out, true), true);
      mv.setFloat64(p.h_snow_in, mv.getFloat64(p.h_snow_out, true), true);
      mv.setFloat64(p.T_snow_in, mv.getFloat64(p.T_snow_out, true), true);
      mv.setFloat64(p.H_B1_in, mv.getFloat64(p.H_B1_out, true), true);
      mv.setFloat64(p.T_B1_in, mv.getFloat64(p.T_B1_out, true), true);
    } else {
      console.error("FLake timestep returned NaN or Inf!");
    }

    const stepHours = (delTime || 3600.0) / 3600.0;
    this.simulatedHours += stepHours;
    const totalHours = this.hourOfDay + stepHours;
    const daysAdvanced = Math.floor(totalHours / 24);
    this.hourOfDay = totalHours % 24;
    if (daysAdvanced > 0) {
      this.dayOfYear = ((this.dayOfYear - 1 + daysAdvanced) % this.yearLength) + 1;
    }

    return this.state;
  }

  /**
   * Evaluates an isolated direct ODE calculation without disturbing ongoing live simulation.
   */
  runDirectCalculation(initialState, forcing, lakeParams, numSteps = 1) {
    if (!this.isReady) throw new Error("FLake WASM engine is not ready");

    const tStart = performance.now();
    const mv = this.memView;
    const p = this.ptrs;
    const K = 273.15;

    // Backup current engine state and lake parameters
    const backupState = { ...this.state };
    const backupDepth = this.lakeDepth;
    const backupFetch = this.fetch;
    const backupExtin = this.extinWater;
    const backupDelTime = this.timeStepSec;
    const backupHours = this.simulatedHours;
    const backupDay = this.dayOfYear;
    const backupHourOfDay = this.hourOfDay;
    const backupHB1 = mv.getFloat64(p.H_B1_in, true);
    const backupTB1 = mv.getFloat64(p.T_B1_in, true);

    // Apply direct calculation lake parameters
    const depth = lakeParams.depth != null ? lakeParams.depth : this.lakeDepth;
    const fetch = lakeParams.fetch != null ? lakeParams.fetch : this.fetch;
    const extin = lakeParams.extinWater != null ? lakeParams.extinWater : this.extinWater;
    this.setLakeParameters({ depth, fetch, extinWater: extin });

    const delTime = forcing.del_time || 3600.0;
    this.timeStepSec = delTime;
    mv.setFloat64(p.del_time, delTime, true);

    // Populate initial conditions
    const init = {
      Tsfc: initialState.Tsfc != null ? initialState.Tsfc : 16.0,
      TwML: initialState.TwML != null ? initialState.TwML : 16.0,
      Tbot: initialState.Tbot != null ? initialState.Tbot : 4.0,
      Tmnw: initialState.Tmnw != null ? initialState.Tmnw : 10.0,
      hML: initialState.hML != null ? initialState.hML : 3.5,
      CT: initialState.CT != null ? initialState.CT : 0.65,
      hice: initialState.hice != null ? initialState.hice : 0.0,
      Tice: initialState.Tice != null ? initialState.Tice : 0.0,
      hsnow: initialState.hsnow != null ? initialState.hsnow : 0.0,
      Tsnow: initialState.Tsnow != null ? initialState.Tsnow : 0.0
    };

    mv.setFloat64(p.T_sfc_p, init.Tsfc + K, true);
    mv.setFloat64(p.T_wML_in, init.TwML + K, true);
    mv.setFloat64(p.T_mnw_in, init.Tmnw + K, true);
    mv.setFloat64(p.T_bot_in, init.Tbot + K, true);
    mv.setFloat64(p.h_ML_in, init.hML, true);
    mv.setFloat64(p.C_T_in, init.CT, true);
    mv.setFloat64(p.h_ice_in, init.hice, true);
    mv.setFloat64(p.T_ice_in, init.Tice + K, true);
    mv.setFloat64(p.h_snow_in, init.hsnow, true);
    mv.setFloat64(p.T_snow_in, init.Tsnow + K, true);
    mv.setFloat64(p.H_B1_in, 1.0, true);
    mv.setFloat64(p.T_B1_in, init.Tbot + K, true);

    const stepHistory = [];
    let currentState = null;

    for (let s = 0; s < numSteps; s++) {
      currentState = this.step(forcing);
      stepHistory.push({ ...currentState, step: s + 1 });
    }

    if (!currentState) {
      currentState = { ...init };
    }

    const elapsedMs = performance.now() - tStart;
    const finalProfile = this.getVerticalProfile(60);

    const delta = {
      Tsfc: currentState.Tsfc - init.Tsfc,
      TwML: currentState.TwML - init.TwML,
      Tbot: currentState.Tbot - init.Tbot,
      Tmnw: currentState.Tmnw - init.Tmnw,
      hML: currentState.hML - init.hML,
      CT: currentState.CT - init.CT,
      hice: currentState.hice - init.hice
    };

    // Restore live simulation state
    this.setLakeParameters({ depth: backupDepth, fetch: backupFetch, extinWater: backupExtin });
    this.timeStepSec = backupDelTime;
    mv.setFloat64(p.del_time, backupDelTime, true);
    this.simulatedHours = backupHours;
    this.dayOfYear = backupDay;
    this.hourOfDay = backupHourOfDay;
    this.state = backupState;

    mv.setFloat64(p.T_sfc_p, backupState.Tsfc + K, true);
    mv.setFloat64(p.T_wML_in, backupState.TwML + K, true);
    mv.setFloat64(p.T_mnw_in, backupState.Tmnw + K, true);
    mv.setFloat64(p.T_bot_in, backupState.Tbot + K, true);
    mv.setFloat64(p.h_ML_in, backupState.hML, true);
    mv.setFloat64(p.C_T_in, backupState.CT, true);
    mv.setFloat64(p.h_ice_in, backupState.hice, true);
    mv.setFloat64(p.T_ice_in, backupState.Tice + K, true);
    mv.setFloat64(p.h_snow_in, backupState.hsnow, true);
    mv.setFloat64(p.T_snow_in, backupState.Tsnow + K, true);
    mv.setFloat64(p.H_B1_in, backupHB1, true);
    mv.setFloat64(p.T_B1_in, backupTB1, true);

    return {
      before: init,
      after: currentState,
      delta,
      lakeParams: { depth, fetch, extinWater: extin },
      forcing,
      numSteps,
      stepHistory,
      profile: finalProfile,
      elapsedMs
    };
  }

  /**
   * Computes the vertical temperature profile T(z) according to FLake self-similarity.
   */
  getVerticalProfile(numPoints = 60) {
    const { TwML, Tbot, hML, CT, hice, Tsfc } = this.state;
    const D = this.lakeDepth;
    const profile = [];

    for (let i = 0; i <= numPoints; i++) {
      const z = (i / numPoints) * D;
      let T = TwML;

      if (z <= hML) {
        T = TwML;
      } else if (D > hML) {
        const zeta = Math.min(1.0, Math.max(0.0, (z - hML) / (D - hML)));
        const c1 = (40.0 / 3.0) * CT - (20.0 / 3.0);
        const c2 = 18.0 - 30.0 * CT;
        const c3 = 20.0 * CT - 12.0;
        const c4 = (5.0 / 3.0) - (10.0 / 3.0) * CT;
        const phi = ((c4 * zeta + c3) * zeta + c2) * zeta + c1;
        const phiT = zeta * phi;

        T = TwML - (TwML - Tbot) * phiT;
      }

      profile.push({ depth: z, temp: T });
    }

    return {
      waterProfile: profile,
      surfaceTemp: Tsfc,
      mixedLayerTemp: TwML,
      bottomTemp: Tbot,
      mixedLayerDepth: hML,
      lakeDepth: D,
      iceThickness: hice,
      snowThickness: this.state.hsnow
    };
  }

  /**
   * Sets full engine state and syncs memory pointers.
   */
  setState(stateObj) {
    if (!this.isReady || !this.memView || !this.ptrs.T_sfc_p) return;
    const mv = this.memView;
    const p = this.ptrs;
    const K = 273.15;
    this.state = { ...stateObj };

    mv.setFloat64(p.T_sfc_p, this.state.Tsfc + K, true);
    mv.setFloat64(p.T_wML_in, this.state.TwML + K, true);
    mv.setFloat64(p.T_mnw_in, this.state.Tmnw + K, true);
    mv.setFloat64(p.T_bot_in, this.state.Tbot + K, true);
    mv.setFloat64(p.h_ML_in, this.state.hML, true);
    mv.setFloat64(p.C_T_in, this.state.CT, true);
    mv.setFloat64(p.h_ice_in, this.state.hice, true);
    mv.setFloat64(p.T_ice_in, (this.state.Tice || 0) + K, true);
    mv.setFloat64(p.h_snow_in, this.state.hsnow || 0, true);
    mv.setFloat64(p.T_snow_in, (this.state.Tsnow || 0) + K, true);
    mv.setFloat64(p.H_B1_in, 1.0, true);
    mv.setFloat64(p.T_B1_in, this.state.Tbot + K, true);
  }

  /**
   * Runs an entire array of time steps sequentially in WASM.
   * @param {Array<Object>} series - Array of forcing objects
   * @param {Object} lakeParams - { depth, fetch, extinWater, lat }. Pass all of them: a missing
   *        value keeps whatever the previous run left in the engine. lat (degrees) sets the Coriolis
   *        parameter for this run only; it is restored afterwards.
   * @param {Object} [initialState] - Optional initial condition
   */
  runTimeSeries(series, lakeParams = {}, initialState = null) {
    if (!this.isReady) throw new Error("FLake WASM engine is not ready");

    const tStart = performance.now();
    const backupCoriolis = this.memView.getFloat64(this.ptrs.par_Coriolis, true);
    if (lakeParams) {
      this.setLakeParameters(lakeParams);
      this.setLatitude(lakeParams.lat);
    }

    if (initialState) {
      this.setState(initialState);
    }

    this.simulatedHours = 0;
    const history = [];

    for (let i = 0; i < series.length; i++) {
      const f = series[i];
      if (f.dayOfYear != null) this.dayOfYear = f.dayOfYear;
      if (f.hourOfDay != null) this.hourOfDay = f.hourOfDay;

      const res = this.step(f);
      history.push({
        index: i,
        hour: i,
        timeStr: f.timeStr || `Hour ${i}`,
        dateStr: f.dateStr,
        dayOfYear: this.dayOfYear,
        hourOfDay: this.hourOfDay,
        Tsfc: res.Tsfc,
        TwML: res.TwML,
        Tbot: res.Tbot,
        Tmnw: res.Tmnw,
        hML: res.hML,
        CT: res.CT,
        hice: res.hice,
        Tice: res.Tice,
        hsnow: res.hsnow,
        Tsnow: res.Tsnow,
        Tair: f.T_air,
        solar: f.solar,
        wind: f.wind,
        Q_lw: f.Q_lw != null ? f.Q_lw : this.lastForcing.Q_lw
      });
    }

    this.memView.setFloat64(this.ptrs.par_Coriolis, backupCoriolis, true);

    const elapsedMs = performance.now() - tStart;
    return {
      history,
      elapsedMs,
      totalSteps: series.length
    };
  }

  getRegime() {
    const { hice, TwML, Tbot, hML } = this.state;
    const D = this.lakeDepth;

    if (hice > 0.001) {
      return {
        label: "Ice-Covered",
        desc: "Surface is frozen with inverse thermal stratification under ice.",
        badgeClass: "badge-ice"
      };
    }
    if (Math.abs(TwML - Tbot) < 0.25 || hML >= D * 0.95) {
      return {
        label: "Full Homothermy (Turnover)",
        desc: "Complete vertical mixing throughout the entire water column.",
        badgeClass: "badge-turnover"
      };
    }
    if (TwML > Tbot) {
      return {
        label: "Direct Stratification",
        desc: "Warm epilimnion floating on a colder, denser hypolimnion.",
        badgeClass: "badge-stratified"
      };
    }
    return {
      label: "Inverse Stratification",
      desc: "Cold water (< 4°C) resting on denser, relatively warmer bottom water.",
      badgeClass: "badge-inverse"
    };
  }

  /**
   * Runs the lake model in Perpetual Year Equilibrium mode.
   * Repeats the 1-year atmospheric forcing over multiple iterations until the thermal
   * regime converges to cyclic equilibrium (|TwML_end - TwML_start| < tol && |Tbot_end - Tbot_start| < tol).
   *
   * @param {Array<Array<number>|Object>} series - 1-year time series (typically 2,920 3-hourly steps)
   *        Supports array of [solar, Tair, ea, wind, cl] or object { solar, T_air, ea, wind, cl }
   * @param {Object} lakeParams - { depth, fetch, extinWater, lat }
   * @param {Object} [options] - { maxIterations: 5, tol: 0.05, del_time: 10800.0 }
   * @returns {Object} { history, cycles, converged, iterationLog, regime, diagnostics, elapsedMs }
   */
  runPerpetualYear(series, lakeParams = {}, options = {}) {
    if (!this.isReady) throw new Error("FLake WASM engine is not ready");

    const tStart = performance.now();
    const maxIterations = options.maxIterations || 5;
    const tol = options.tol || 0.05;
    const delTime = options.del_time || (series[0] && series[0].del_time) || 10800.0; // 3 hours default

    // Normalize forcing steps
    const normalizedSeries = series.map((step, idx) => {
      if (Array.isArray(step)) {
        return {
          solar: step[0],
          T_air: step[1],
          ea: step[2],
          wind: step[3],
          cl: step[4],
          del_time: delTime,
          stepIndex: idx
        };
      }
      return { ...step, del_time: step.del_time || delTime, stepIndex: idx };
    });

    const depth = lakeParams.depth != null ? lakeParams.depth : this.lakeDepth;
    const fetch = lakeParams.fetch != null ? lakeParams.fetch : this.fetch;
    const extin = lakeParams.extinWater != null ? lakeParams.extinWater : this.extinWater;
    const lat = lakeParams.lat != null ? lakeParams.lat : 49.0;

    this.setLakeParameters({ depth, fetch, extinWater: extin });
    const K = 273.15;
    const mv = this.memView;
    const p = this.ptrs;

    const backupCoriolis = mv.getFloat64(p.par_Coriolis, true);
    this.setLatitude(lat);
    mv.setFloat64(p.del_time, delTime, true);

    // Initial state: annual mean air temperature (per Dmitrii Mironov / IGB perpetual year formulation)
    let sumTair = 0.0;
    for (let i = 0; i < normalizedSeries.length; i++) {
      sumTair += normalizedSeries[i].T_air;
    }
    const T0 = normalizedSeries.length > 0 ? (sumTair / normalizedSeries.length) : 10.0;
    const initT = Math.max(0.1, Math.min(30.0, T0));

    this.setState({
      Tsfc: initT,
      TwML: initT,
      Tbot: initT,
      Tmnw: initT,
      hML: 0.0,
      CT: 0.5,
      hice: 0.0,
      Tice: 0.0,
      hsnow: 0.0,
      Tsnow: 0.0
    });
    mv.setFloat64(p.H_B1_in, 3.0, true);
    mv.setFloat64(p.T_B1_in, Math.max(4.0, initT) + K, true);

    let converged = false;
    let cyclesDone = 0;
    const iterationLog = [];
    let finalHistory = [];

    for (let cycle = 1; cycle <= maxIterations; cycle++) {
      const startTwML = this.state.TwML;
      const startTbot = this.state.Tbot;
      const cycleHistory = [];

      for (let i = 0; i < normalizedSeries.length; i++) {
        const f = normalizedSeries[i];
        const res = this.step(f);

        const totalHours = Math.round((i * delTime) / 3600.0);
        const defaultDay = Math.floor(totalHours / 24.0) + 1;
        const defaultHour = totalHours % 24;
        const dayOfYear = f.dayOfYear != null ? f.dayOfYear : defaultDay;
        const hourOfDay = f.hourOfDay != null ? f.hourOfDay : defaultHour;
        const timeStr = f.timeStr || `Day ${dayOfYear} ${hourOfDay.toString().padStart(2, '0')}:00`;
        const dateStr = f.dateStr || timeStr;

        cycleHistory.push({
          index: i,
          step: i,
          hour: totalHours,
          dayOfYear: dayOfYear,
          hourOfDay: hourOfDay,
          timeStr: timeStr,
          dateStr: dateStr,
          Tsfc: res.Tsfc,
          TwML: res.TwML,
          Tbot: res.Tbot,
          Tmnw: res.Tmnw,
          hML: res.hML,
          CT: res.CT,
          hice: res.hice,
          Tice: res.Tice,
          hsnow: res.hsnow || 0,
          Tsnow: res.Tsnow || 0,
          Tair: f.T_air,
          solar: f.solar,
          wind: f.wind,
          Q_lw: f.Q_lw != null ? f.Q_lw : this.lastForcing.Q_lw
        });
      }

      cyclesDone = cycle;
      const endTwML = this.state.TwML;
      const endTbot = this.state.Tbot;
      const deltaTwML = Math.abs(endTwML - startTwML);
      const deltaTbot = Math.abs(endTbot - startTbot);
      const deltaMax = Math.max(deltaTwML, deltaTbot);

      iterationLog.push({
        cycle,
        deltaMax,
        deltaTwML,
        deltaTbot,
        endTwML,
        endTbot
      });

      if (deltaMax <= tol) {
        converged = true;
        finalHistory = cycleHistory;
        break;
      }

      if (cycle === maxIterations) {
        finalHistory = cycleHistory;
      }
    }

    // Restore Coriolis parameter
    this.memView.setFloat64(p.par_Coriolis, backupCoriolis, true);

    // Limnological Analysis of the Converged Equilibrium Year
    let minTsfc = 100, maxTsfc = -100, sumTsfc = 0;
    let minTbot = 100, maxTbot = -100, sumTbot = 0;
    let maxHice = 0, iceSteps = 0, maxHsnow = 0;
    let stratSteps = 0, inverseStratSteps = 0, mixedSteps = 0;

    for (let i = 0; i < finalHistory.length; i++) {
      const h = finalHistory[i];
      if (h.Tsfc < minTsfc) minTsfc = h.Tsfc;
      if (h.Tsfc > maxTsfc) maxTsfc = h.Tsfc;
      if (h.Tbot < minTbot) minTbot = h.Tbot;
      if (h.Tbot > maxTbot) maxTbot = h.Tbot;
      sumTsfc += h.Tsfc;
      sumTbot += h.Tbot;

      if (h.hice > 0.001) {
        iceSteps++;
        if (h.hice > maxHice) maxHice = h.hice;
      }
      if (h.hsnow > maxHsnow) maxHsnow = h.hsnow;

      const deltaT = h.Tsfc - h.Tbot;
      if (deltaT >= 1.0) {
        stratSteps++;
      } else if (deltaT <= -0.5 || h.hice > 0.001) {
        inverseStratSteps++;
      } else {
        mixedSteps++;
      }
    }

    const n = finalHistory.length;
    const stepsPerDay = 86400.0 / delTime;
    const iceDays = Math.round(iceSteps / stepsPerDay);
    const stratDays = Math.round(stratSteps / stepsPerDay);
    const meanTsfc = n > 0 ? (sumTsfc / n) : 0;
    const meanTbot = n > 0 ? (sumTbot / n) : 0;

    // Classification per Hutchinson & Löffler thermal regimes
    let regimeType = "Dimictic";
    let regimeDesc = "";
    let badgeClass = "badge-dimictic";

    if (depth < 4.0 || mixedSteps > 250 * stepsPerDay) {
      regimeType = "Polymictic";
      regimeDesc = "Frequent or continuous vertical mixing throughout the year with only transient thermal stratification.";
      badgeClass = "badge-polymictic";
    } else if (iceDays === 0 && minTsfc >= 4.0) {
      regimeType = "Warm Monomictic";
      regimeDesc = "Direct summer stratification with a single winter complete mixing period; water column remains at or above 4°C year-round and never freezes.";
      badgeClass = "badge-monomictic";
    } else if (maxTsfc <= 4.0 && iceDays > 200) {
      regimeType = "Cold Monomictic";
      regimeDesc = "Water column remains at or below 4°C year-round; ice-covered for most of the year with brief complete turnover during the summer.";
      badgeClass = "badge-cold-monomictic";
    } else if (stratDays > 30 && (iceDays > 5 || inverseStratSteps > 10 * stepsPerDay)) {
      regimeType = "Dimictic";
      regimeDesc = "Classic temperate lake regime with two full turnover periods (spring and autumn) separating summer direct stratification and winter inverse stratification/ice cover.";
      badgeClass = "badge-dimictic";
    } else {
      regimeType = "Oligomictic";
      regimeDesc = "Rare or irregular circulation; water column exhibits prolonged deep stability.";
      badgeClass = "badge-stratified";
    }

    const elapsedMs = performance.now() - tStart;

    return {
      history: finalHistory,
      cycles: cyclesDone,
      converged,
      iterationLog,
      lakeParams: { depth, fetch, extinWater: extin, lat },
      regime: {
        type: regimeType,
        desc: regimeDesc,
        badgeClass
      },
      diagnostics: {
        minTsfc: parseFloat(minTsfc.toFixed(2)),
        maxTsfc: parseFloat(maxTsfc.toFixed(2)),
        meanTsfc: parseFloat(meanTsfc.toFixed(2)),
        minTbot: parseFloat(minTbot.toFixed(2)),
        maxTbot: parseFloat(maxTbot.toFixed(2)),
        meanTbot: parseFloat(meanTbot.toFixed(2)),
        maxHiceM: parseFloat(maxHice.toFixed(3)),
        maxHsnowM: parseFloat(maxHsnow.toFixed(3)),
        iceDays,
        stratDays
      },
      elapsedMs
    };
  }
}

if (typeof module !== 'undefined') {
  module.exports = FLakeEngine;
}
