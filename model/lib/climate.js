/**
 * Offline climate generators: planetary harmonic climatology and synoptic weather.
 * Classic script (works under file://): attaches its exports to globalThis.FLake and, under
 * Node, to module.exports.
 */
(function (root) {
  'use strict';
  const FLake = root.FLake = root.FLake || {};
  if (typeof module !== 'undefined' && typeof require === 'function') {
    require('./time.js');
  }
  const { MONTHS, getHydrologicalYearDates, getYearRangeDates } = FLake;

  function interpolateHarmonics(lat, lon, harmonicsData, elevationM = 0) {
    if (!harmonicsData || !harmonicsData.grid || harmonicsData.grid.length === 0) {
      return null;
    }
    const grid = harmonicsData.grid;
    let nearest = [];
    for (let i = 0; i < grid.length; i++) {
      const g = grid[i];
      const dLat = lat - g[0];
      let dLon = Math.abs(lon - g[1]);
      if (dLon > 180) dLon = 360 - dLon;
      // Account for longitude convergence with latitude for true geographical metric distance
      const cosLat = Math.cos(((lat + g[0]) * 0.5 * Math.PI) / 180.0);
      const dist = Math.hypot(dLat, dLon * cosLat);
      if (nearest.length < 4) {
        nearest.push({ g, dist });
        nearest.sort((a, b) => a.dist - b.dist);
      } else if (dist < nearest[3].dist) {
        nearest[3] = { g, dist };
        nearest.sort((a, b) => a.dist - b.dist);
      }
    }

    let interp;
    if (nearest[0].dist < 0.05) {
      interp = nearest[0].g.slice(2);
    } else {
      let totalW = 0;
      const weights = nearest.map(n => {
        const w = 1.0 / Math.pow(Math.max(0.1, n.dist), 2);
        totalW += w;
        return w;
      });

      const numVars = 12; // a0..sigma_syn
      interp = new Array(numVars).fill(0);
      for (let k = 0; k < numVars; k++) {
        for (let j = 0; j < nearest.length; j++) {
          interp[k] += nearest[j].g[2 + k] * (weights[j] / totalW);
        }
      }
    }

    // Environmental lapse rate correction (-6.5 °C / 1000 m ASL)
    if (elevationM && !isNaN(elevationM)) {
      interp[0] = interp[0] - 0.0065 * elevationM;
    }

    return interp;
  }

  function mulberry32(a) {
    return function() {
      let t = a += 0x6D2B79F5;
      t = Math.imul(t ^ t >>> 15, t | 1);
      t ^= t + Math.imul(t ^ t >>> 7, t | 61);
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  function generateHarmonicPerpetualSeries(lat, lon, params, options = {}) {
    const [a0, a1, b1, a2, b2, ad, bd, solarMean, windMean, eaMean, clMean, sigmaSyn] = params;
    const phi = (lat * Math.PI) / 180.0;
    const w1 = (2.0 * Math.PI) / 365.0;
    const w2 = (4.0 * Math.PI) / 365.0;
    const wd = (2.0 * Math.PI) / 1.0;

    const dtSec = 10800.0; // 3 hours
    const totalSteps = 2920; // 365 days
    const steps = [];

    const rho = 0.95;
    const sigmaNoise = (sigmaSyn || 2.5) * Math.sqrt(1.0 - rho * rho);
    let synNoise = 0.0;

    // Seeded PRNG for reproducible runs across runs
    const seed = options.seed !== undefined
      ? (options.seed >>> 0)
      : ((Math.round((lat + 90) * 1000) * 360000 + Math.round((lon + 180) * 1000)) >>> 0);
    const rng = mulberry32(seed);

    // Two-pass solar radiation: compute diurnal-seasonal solar geometry and scale to exact annual solarMean
    // All yearly seasons start at hydrological year begin: Oct 1st (dayOfYear = 274, 273 days after Jan 1 00:00)
    const rawSolar = new Float64Array(totalSteps);
    let rawSolarSum = 0.0;
    for (let i = 0; i < totalSteps; i++) {
      const tHours = i * 3.0;
      const tDays = tHours / 24.0;
      const dayOfYear = ((Math.floor(273.0 + tDays)) % 365) + 1;
      const hourOfDay = Math.floor(tHours % 24);
      const decl = (23.45 * Math.PI / 180.0) * Math.sin(((2.0 * Math.PI * (dayOfYear - 81)) / 365.0));
      const localSolarHour = (hourOfDay + lon / 15.0 + 24.0) % 24.0;
      const hourAngle = ((localSolarHour - 12.0) * 15.0 * Math.PI) / 180.0;
      const sinElev = Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(hourAngle);
      const sVal = Math.max(0.0, sinElev);
      rawSolar[i] = sVal;
      rawSolarSum += sVal;
    }
    const rawSolarMean = rawSolarSum / totalSteps;
    const solarScale = rawSolarMean > 1e-4 ? (solarMean / rawSolarMean) : 0.0;

    for (let i = 0; i < totalSteps; i++) {
      const tHours = i * 3.0;
      const tDays = tHours / 24.0;
      const tCalDays = (273.0 + tDays) % 365.0;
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

      // AR(1) Gaussian perturbation using Box-Muller with seeded RNG
      const u1 = Math.max(1e-6, rng());
      const u2 = rng();
      const xi = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
      synNoise = rho * synNoise + sigmaNoise * xi;

      const cos1 = Math.cos(w1 * tCalDays);
      const sin1 = Math.sin(w1 * tCalDays);
      const cos2 = Math.cos(w2 * tCalDays);
      const sin2 = Math.sin(w2 * tCalDays);
      const cosd = Math.cos(wd * tDays);
      const sind = Math.sin(wd * tDays);

      const tAir = a0 + (a1 * cos1 + b1 * sin1)
                      + (a2 * cos2 + b2 * sin2)
                      + (ad * cosd + bd * sind)
                      + synNoise;

      const solar = Math.max(0.0, Math.round(rawSolar[i] * solarScale * 10) / 10);
      const windDiurn = 0.6 * Math.sin((hourOfDay * Math.PI) / 12);
      const wind = Math.max(0.4, Math.round((windMean + windDiurn + 0.2 * xi) * 10) / 10);

      const eSat = 6.112 * Math.exp((17.67 * tAir) / (tAir + 243.5));
      const eSatRef = 6.112 * Math.exp((17.67 * a0) / (a0 + 243.5));
      const ea = Math.max(0.5, Math.round(eaMean * (eSat / Math.max(0.1, eSatRef)) * 100) / 100);

      const cl = Math.max(0.0, Math.min(1.0, Math.round((clMean + 0.1 * (synNoise / (sigmaSyn || 2.5))) * 100) / 100));

      // Snowfall estimate: episodic snowfall during winter cyclonic disturbances (subzero temp + high cloud cover)
      // Produces physically realistic 20-40 cm seasonal snow insulation over ice cover
      let snowRate = 0.0;
      if (tAir <= 0.5 && cl > 0.65 && synNoise > 0.3) {
        const precipMmH = 0.05 * (cl - 0.55) * (1.0 + Math.min(3.0, synNoise));
        snowRate = Math.max(0.0, precipMmH / 3600.0);
      }

      steps.push({
        index: i,
        solar,
        T_air: Math.round(tAir * 10) / 10,
        ea,
        wind,
        cl,
        snowRate: Math.round(snowRate * 1000000) / 1000000,
        del_time: dtSec,
        dayOfYear,
        hourOfDay,
        dateStr,
        timeStr
      });
    }

    return { steps, timeStepSec: dtSec, params };
  }

  /**
   * Self-contained Physical-Stochastic Earth Climatology & Synoptic Weather Generator
   * Generates continuous hourly astronomical solar radiation and synoptic weather variations
   * for any latitude and longitude on Earth without requiring external network connectivity.
   */
  function generateSynopticClimateSeries(lat, lon, period = 'climatology', harmonics = null, options = {}) {
    const phi = (lat * Math.PI) / 180.0;
    const isNorth = lat >= 0;
    const phaseShift = isNorth ? 0 : Math.PI;

    // Calibrated zonal temperature profile, refined by global harmonics when available
    const absLat = Math.abs(lat);
    let tMean = 27.0 - 0.15 * absLat - 0.0035 * (absLat * absLat);
    let tAmp = Math.max(1.5, 1.5 + 0.16 * absLat + 0.0006 * (absLat * absLat));
    let baseWindMean = 2.6;
    let harmParams = null;
    if (harmonics) {
      const harm = interpolateHarmonics(lat, lon, harmonics);
      if (harm) {
        harmParams = harm;
        tMean = harm[0];
        tAmp = Math.hypot(harm[1], harm[2]);
        if (harm[8] > 0) baseWindMean = harm[8];
      }
    }

    // Number of days to simulate
    let totalDays = 365;
    const now = new Date();
    let startDate;

    if (period === 'pastYear' || period === 'latestYear') {
      const { startD, endD } = getHydrologicalYearDates(now);
      startDate = startD;
      totalDays = Math.round((endD.getTime() - startD.getTime()) / (86400 * 1000)) + 1;
    } else if (period === 'climatology') {
      const { startD, endD } = getHydrologicalYearDates(now);
      startDate = startD;
      totalDays = Math.round((endD.getTime() - startD.getTime()) / (86400 * 1000)) + 1;
    } else if (period === 'recent30') {
      totalDays = 30;
      startDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 30));
    } else if (period === 'forecast') {
      totalDays = 14;
      startDate = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() - 7));
    } else if (period === '2024') {
      startDate = new Date(Date.UTC(2024, 0, 1));
      totalDays = 366;
    } else if (period === '2023') {
      startDate = new Date(Date.UTC(2023, 0, 1));
    } else if (period === 'years') {
      const range = getYearRangeDates(options.fromYear, options.toYear);
      startDate = range.startD;
      totalDays = range.days;
    } else {
      startDate = new Date(Date.UTC(2024, 0, 1));
    }

    const steps = [];

    for (let dIdx = 0; dIdx < totalDays; dIdx++) {
      const dateObj = new Date(startDate.getTime() + dIdx * 86400 * 1000);
      const yearStart = new Date(Date.UTC(dateObj.getUTCFullYear(), 0, 1));
      const dayNum = Math.floor((dateObj - yearStart) / (86400 * 1000)) + 1;
      const dateStr = dateObj.toISOString().split('T')[0];

      let tSeason;
      if (harmParams) {
        const w1 = (2.0 * Math.PI) / 365.0;
        const w2 = (4.0 * Math.PI) / 365.0;
        const tDays = dayNum - 1;
        tSeason = harmParams[0] + (harmParams[1] * Math.cos(w1 * tDays) + harmParams[2] * Math.sin(w1 * tDays))
                               + (harmParams[3] * Math.cos(w2 * tDays) + harmParams[4] * Math.sin(w2 * tDays));
      } else {
        // Fallback zonal profile: summer peak in late July (day 205 in N hemisphere, day 23 in S hemisphere)
        const peakDay = isNorth ? 205 : 23;
        const annualAngle = ((2.0 * Math.PI * (dayNum - peakDay)) / 365.0);
        tSeason = tMean + tAmp * Math.cos(annualAngle);
      }

      // Multi-scale synoptic perturbations (Rossby waves with 5.5-day and 11-day cycles)
      const synopticWave = Math.sin((dIdx * 2.0 * Math.PI) / 5.5) * 3.2 + Math.sin((dIdx * 2.0 * Math.PI) / 11.0) * 1.8;
      const isCyclone = synopticWave < -0.8;

      const cloudCover = isCyclone ? 0.85 : Math.max(0.1, 0.35 + 0.25 * Math.sin(dIdx * 0.45));
      const baseWind = isCyclone ? Math.max(5.5, baseWindMean * 1.8) : Math.max(0.8, baseWindMean + 1.1 * Math.sin(dIdx * 0.65));

      // Solar declination for this day of year
      const decl = (23.45 * Math.PI / 180.0) * Math.sin(((2.0 * Math.PI * (dayNum - 81)) / 365.0));

      for (let h = 0; h < 24; h++) {
        const hourAngle = ((h - 12) * 15.0 * Math.PI) / 180.0;
        const sinElev = Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(hourAngle);

        // Top-of-atmosphere and surface solar radiation
        let solar = 0.0;
        if (sinElev > 0) {
          const toa = 1361.0 * sinElev;
          const transmittance = 0.72 * (1.0 - 0.75 * (cloudCover * cloudCover));
          solar = Math.max(0.0, toa * transmittance);
        }

        // Diurnal thermal wave peaking at 15:00
        const diurnal = 3.2 * Math.sin(((h - 9) * 15.0 * Math.PI) / 180.0) * (1.0 - 0.45 * cloudCover);
        const tAir = Math.round((tSeason + synopticWave + diurnal) * 10) / 10;
        const wind = Math.max(0.5, Math.round((baseWind + 0.8 * Math.sin((h * Math.PI) / 12)) * 10) / 10);

        // Relative humidity (higher during storm or at night, lower at noon)
        const rh = Math.max(0.2, Math.min(0.95, (isCyclone ? 0.85 : 0.65 - 0.15 * Math.sin(((h - 9) * 15.0 * Math.PI) / 180.0))));
        const pPa = 101325.0 - (isCyclone ? 1500.0 : -1000.0);

        const eSat = 611.2 * Math.exp((17.67 * tAir) / (tAir + 243.5));
        const eA = rh * eSat;

        const isPrecip = isCyclone && Math.sin(h * 0.8) > 0.2;
        const precipMmH = isPrecip ? (1.5 + Math.sin(h) * 1.0) : 0.0;
        const snowRate = (tAir <= 0.5 && precipMmH > 0) ? (precipMmH / 3600.0) : 0.0;

        // Formatted date and time strings
        const timeStr = `${dateStr} ${String(h).padStart(2, '0')}:00`;

        steps.push({
          timeStr,
          dateStr,
          dayOfYear: dayNum,
          hourOfDay: h,
          T_air: tAir,
          solar: Math.round(solar),
          wind,
          ea: Math.round(eA) / 100,          // hPa; engine derives q_air and Q_lw (SfcFlx)
          cl: Math.max(0, Math.min(1, cloudCover)),
          P_a: pPa,
          snowRate: Math.round(snowRate * 1000000) / 1000000,
          del_time: 3600.0
        });
      }
    }

    return { steps, provider: 'Offline Climatology' };
  }

  const api = { interpolateHarmonics, mulberry32, generateHarmonicPerpetualSeries, generateSynopticClimateSeries };
  Object.assign(FLake, api);
  if (typeof module !== 'undefined') module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
