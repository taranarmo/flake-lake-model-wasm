/**
 * Weather data providers: Open-Meteo ERA5/forecast and NASA POWER hourly series.
 * Classic script (works under file://): attaches its exports to globalThis.FLake and, under
 * Node, to module.exports.
 */
(function (root) {
  'use strict';
  const FLake = root.FLake = root.FLake || {};
  if (typeof module !== 'undefined' && typeof require === 'function') {
    require('./time.js');
    require('./forcing-io.js');
  }
  const { getHydrologicalYearDates, getYearRangeDates, fillForcingGaps } = FLake;

  async function fetchOpenMeteoSeries(lat, lon, period, options = {}) {
    let url = '';
    const now = new Date();

    const fmt = d => {
      const y = d.getUTCFullYear();
      const m = String(d.getUTCMonth() + 1).padStart(2, '0');
      const day = String(d.getUTCDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    };

    const ERA5_URL = 'https://archive-api.open-meteo.com/v1/era5';
    const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
    const params = new URLSearchParams({
      latitude: String(lat),
      longitude: String(lon),
      hourly: 'temperature_2m,relative_humidity_2m,surface_pressure,wind_speed_10m,shortwave_radiation,cloud_cover,snowfall',
      wind_speed_unit: 'ms'
    });
    let base = ERA5_URL;
    if (period === 'pastYear' || period === 'latestYear') {
      const { startD, endD } = getHydrologicalYearDates(now);
      params.set('start_date', fmt(startD));
      params.set('end_date', fmt(endD));
    } else if (period === '2024' || period === '2023') {
      params.set('start_date', `${period}-01-01`);
      params.set('end_date', `${period}-12-31`);
    } else if (period === 'years') {
      const { startD, endD } = getYearRangeDates(options.fromYear, options.toYear);
      params.set('start_date', fmt(startD));
      params.set('end_date', fmt(endD));
    } else if (period === 'recent30') {
      // Hours not yet published by ERA5 come back as null and are trimmed below.
      const endD = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 2));
      const startD = new Date(Date.UTC(endD.getUTCFullYear(), endD.getUTCMonth(), endD.getUTCDate() - 30));
      params.set('start_date', fmt(startD));
      params.set('end_date', fmt(endD));
    } else if (period === 'forecast') {
      base = FORECAST_URL;
      params.set('past_days', '7');
      params.set('forecast_days', '7');
    } else {
      throw new Error(`Unsupported weather period: ${period}`);
    }
    url = `${base}?${params.toString()}`;

    const resp = await fetch(url);
    if (!resp.ok) {
      let reason = `HTTP ${resp.status}`;
      try {
        const j = await resp.json();
        if (j.reason) reason = j.reason;
      } catch (_) {}
      throw new Error(`Open-Meteo API query failed: ${reason}`);
    }

    const data = await resp.json();
    if (!data.hourly || !data.hourly.time || data.hourly.time.length === 0) {
      throw new Error("No hourly meteorological data returned for these coordinates.");
    }

    const hourly = data.hourly;

    // ERA5 lags real time by several days: trailing hours come back as null. Drop them,
    // then fill isolated gaps from neighbouring hours instead of inventing constants.
    let n = hourly.time.length;
    while (n > 0 && hourly.temperature_2m[n - 1] == null) n--;
    if (n === 0) {
      throw new Error("Open-Meteo returned no valid temperatures for this period (data may not be published yet).");
    }
    const cols = fillForcingGaps({
      T_air: hourly.temperature_2m.slice(0, n),
      solar: hourly.shortwave_radiation.slice(0, n),
      wind: hourly.wind_speed_10m.slice(0, n),
      rh: hourly.relative_humidity_2m.slice(0, n),
      ps: hourly.surface_pressure.slice(0, n),
      cloud: hourly.cloud_cover.slice(0, n),
      snow: hourly.snowfall.slice(0, n)
    }, { solar: 0, snow: 0, cloud: 50, rh: 70, ps: 1013.25, wind: 2.0 });

    const steps = [];
    for (let i = 0; i < n; i++) {
      const timeIso = hourly.time[i];
      const parts = timeIso.split('T');
      const datePart = parts[0];
      const timePart = parts[1] || '00:00';
      const [yearStr, monthStr, dayStr] = datePart.split('-');
      const year = parseInt(yearStr, 10);
      const month = parseInt(monthStr, 10) - 1;
      const day = parseInt(dayStr, 10);
      const hourOfDay = parseInt(timePart.split(':')[0], 10) || 0;

      const dUtc = Date.UTC(year, month, day);
      const startOfYearUtc = Date.UTC(year, 0, 1);
      const dayOfYear = Math.floor((dUtc - startOfYearUtc) / (24 * 3600 * 1000)) + 1;

      const T_air = cols.T_air[i];
      const rh = Math.max(0.05, Math.min(1.0, cols.rh[i] / 100.0));
      const e_sat = 611.2 * Math.exp((17.67 * T_air) / (T_air + 243.5));

      steps.push({
        timeStr: timeIso.replace('T', ' '),
        dateStr: datePart,
        dayOfYear,
        hourOfDay,
        T_air,
        solar: Math.max(0, cols.solar[i]),
        wind: Math.max(0.2, cols.wind[i]),
        ea: (rh * e_sat) / 100.0,                       // hPa
        cl: Math.max(0, Math.min(1.0, cols.cloud[i] / 100.0)),
        P_a: cols.ps[i] * 100.0,                        // Pa
        // Open-Meteo snowfall is snow depth in cm per hour; water equivalent is cm * 10 / 7 mm
        // (https://open-meteo.com/en/docs). 1 mm w.e. = 1 kg m-2.
        snowRate: Math.max(0, cols.snow[i]) * (10.0 / 7.0) / 3600.0,
        del_time: 3600.0
      });
    }

    return { steps, data, provider: 'Open-Meteo ERA5', filledValues: cols.filledCount };
  }

  async function fetchNasaPowerSeries(lat, lon, period, options = {}) {
    const now = new Date();
    const fmt = d => {
      const y = d.getUTCFullYear();
      const m = String(d.getUTCMonth() + 1).padStart(2, '0');
      const day = String(d.getUTCDate()).padStart(2, '0');
      return `${y}${m}${day}`;
    };

    let startStr = '', endStr = '';
    if (period === 'pastYear' || period === 'latestYear') {
      const { startD, endD } = getHydrologicalYearDates(now);
      startStr = fmt(startD);
      endStr = fmt(endD);
    } else if (period === '2024') {
      startStr = '20240101';
      endStr = '20241231';
    } else if (period === '2023') {
      startStr = '20230101';
      endStr = '20231231';
    } else if (period === 'years') {
      const { startD, endD } = getYearRangeDates(options.fromYear, options.toYear);
      startStr = fmt(startD);
      endStr = fmt(endD);
    } else if (period === 'recent30') {
      const endD = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 3));
      const startD = new Date(Date.UTC(endD.getUTCFullYear(), endD.getUTCMonth(), endD.getUTCDate() - 30));
      startStr = fmt(startD);
      endStr = fmt(endD);
    } else {
      const endD = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 3);
      const startD = new Date(endD.getFullYear(), endD.getMonth(), endD.getDate() - 7);
      startStr = fmt(startD);
      endStr = fmt(endD);
    }

    const params = 'T2M,RH2M,PS,WS10M,ALLSKY_SFC_SW_DWN,ALLSKY_SFC_LW_DWN,PRECTOTCORR,CLOUD_AMT';
    const query = new URLSearchParams({
      parameters: params,
      community: 'RE',
      longitude: lon.toFixed(2),
      latitude: lat.toFixed(2),
      start: startStr,
      end: endStr,
      format: 'JSON'
    });
    const url = `https://power.larc.nasa.gov/api/temporal/hourly/point?${query.toString()}`;

    const resp = await fetch(url);
    if (!resp.ok) {
      throw new Error(`NASA POWER HTTP ${resp.status}`);
    }
    const data = await resp.json();
    if (!data.properties || !data.properties.parameter || !data.properties.parameter.T2M) {
      throw new Error("No data returned by NASA POWER API for these coordinates.");
    }

    const p = data.properties.parameter;
    const timestamps = Object.keys(p.T2M).sort();
    if (timestamps.length === 0) {
      throw new Error("Empty hourly series from NASA POWER API.");
    }

    // NASA POWER marks missing values with -999: fill them from neighbouring hours.
    const col = (key) => timestamps.map(ts => (p[key] && p[key][ts] != null && p[key][ts] !== -999) ? p[key][ts] : null);
    const lwRaw = col('ALLSKY_SFC_LW_DWN');
    const cols = fillForcingGaps({
      T_air: col('T2M'),
      solar: col('ALLSKY_SFC_SW_DWN'),
      wind: col('WS10M'),
      rh: col('RH2M'),
      ps: col('PS'),
      cloud: col('CLOUD_AMT'),
      precip: col('PRECTOTCORR')
    }, { solar: 0, precip: 0, cloud: 50, rh: 70, ps: 101.325, wind: 2.0 });

    const steps = [];
    timestamps.forEach((ts, i) => {
      const year = parseInt(ts.slice(0, 4), 10);
      const month = parseInt(ts.slice(4, 6), 10) - 1;
      const day = parseInt(ts.slice(6, 8), 10);
      const hour = parseInt(ts.slice(8, 10), 10);

      const dUtc = Date.UTC(year, month, day);
      const startOfYearUtc = Date.UTC(year, 0, 1);
      const dayOfYear = Math.floor((dUtc - startOfYearUtc) / (24 * 3600 * 1000)) + 1;

      const T_air = cols.T_air[i];
      const rh = Math.max(0.05, Math.min(1.0, cols.rh[i] / 100.0));
      const e_sat = 611.2 * Math.exp((17.67 * T_air) / (T_air + 243.5));
      const precipMmH = Math.max(0, cols.precip[i]);

      const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const timeStr = `${dateStr} ${String(hour).padStart(2, '0')}:00`;

      steps.push({
        timeStr,
        dateStr,
        dayOfYear,
        hourOfDay: hour,
        T_air,
        solar: Math.max(0, cols.solar[i]),
        wind: Math.max(0.2, cols.wind[i]),
        // Measured downwelling longwave when available; otherwise the engine computes it from ea/cl.
        Q_lw: lwRaw[i] != null && lwRaw[i] > 0 ? lwRaw[i] : null,
        ea: (rh * e_sat) / 100.0,                         // hPa
        cl: Math.max(0, Math.min(1.0, cols.cloud[i] / 100.0)),
        P_a: cols.ps[i] * 1000.0,                         // kPa -> Pa
        snowRate: (T_air <= 0.5 && precipMmH > 0) ? (precipMmH / 3600.0) : 0.0,
        del_time: 3600.0
      });
    });

    return { steps, data, provider: 'NASA POWER', filledValues: cols.filledCount };
  }

  const api = { fetchOpenMeteoSeries, fetchNasaPowerSeries };
  Object.assign(FLake, api);
  if (typeof module !== 'undefined') module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
