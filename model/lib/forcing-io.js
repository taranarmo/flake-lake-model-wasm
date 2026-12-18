/**
 * Parsing of uploaded meteorological files and gap filling of weather series.
 * Classic script (works under file://): attaches its exports to globalThis.FLake and, under
 * Node, to module.exports.
 */
(function (root) {
  'use strict';
  const FLake = root.FLake = root.FLake || {};

  function parseMeteorologicalText(text, filename = '') {
    const rawLines = text.split(/\r?\n/).map(l => l.trim()).filter(l => l.length > 0 && !l.startsWith('!') && !l.startsWith('#'));
    if (rawLines.length === 0) {
      throw new Error("File is empty or contains only comments.");
    }

    // Delimiter detection
    const firstLine = rawLines[0];
    let delimiter = /\s+/;
    if (firstLine.includes(',') && !firstLine.includes('\t')) {
      delimiter = ',';
    } else if (firstLine.includes(';') && !firstLine.includes('\t')) {
      delimiter = ';';
    } else if (firstLine.includes('\t')) {
      delimiter = '\t';
    }

    // Header detection
    const hasLetters = /[a-zA-Z]/.test(firstLine);
    let dataStartIdx = 0;
    const headerIndices = {
      step: -1,
      solar: -1,
      tair: -1,
      vapor: -1,
      rh: -1,
      wind: -1,
      cloud: -1,
      snow: -1
    };

    if (hasLetters) {
      dataStartIdx = 1;
      const rawHeaderTokens = firstLine.split(delimiter).map(s => s.trim().toLowerCase());
      rawHeaderTokens.forEach((tok, i) => {
        if (tok.includes('step') || tok.includes('day') || tok === 'd' || tok === 'time' || tok === 'date') headerIndices.step = i;
        else if (tok.includes('sol') || tok.includes('rad') || tok.includes('sw') || tok === 'i_atm') headerIndices.solar = i;
        else if (tok.includes('temp') || tok.includes('tair') || tok === 't' || tok === 't2m' || tok === 't_air') headerIndices.tair = i;
        else if (tok.includes('rh') || tok.includes('humid')) headerIndices.rh = i;
        else if (tok.includes('vap') || tok === 'ea' || tok === 'e_a' || tok.startsWith('ea_') || tok.endsWith('_ea') || tok === 'vp' || tok.includes('vapor')) headerIndices.vapor = i;
        else if (tok.includes('wind') || tok.includes('wspd') || tok === 'u' || tok === 'u10' || tok === 'spd') headerIndices.wind = i;
        else if (tok.includes('cloud') || tok.includes('cl') || tok === 'n') headerIndices.cloud = i;
        else if (tok.includes('snow') || tok.includes('precip')) headerIndices.snow = i;
      });
    }

    const steps = [];

    for (let lineIdx = dataStartIdx; lineIdx < rawLines.length; lineIdx++) {
      const rawTokens = rawLines[lineIdx].split(delimiter).map(s => s.trim()).filter(s => s.length > 0);
      if (rawTokens.length < 4) continue;

      let stepVal = lineIdx - dataStartIdx + 1;
      let solar = 0;
      let tair = 10;
      let ea_hpa = 10;
      let rh_pct = null;
      let wind = 3;
      let cloud = 0.5;
      let snowRate = 0;

      if (hasLetters && headerIndices.solar !== -1 && headerIndices.tair !== -1) {
        if (headerIndices.step !== -1) {
          const val = parseFloat(rawTokens[headerIndices.step]);
          stepVal = isNaN(val) ? stepVal : val;
        }
        if (headerIndices.solar !== -1) {
          const val = parseFloat(rawTokens[headerIndices.solar]);
          solar = isNaN(val) ? 0 : val;
        }
        if (headerIndices.tair !== -1) {
          const val = parseFloat(rawTokens[headerIndices.tair]);
          tair = isNaN(val) ? 10.0 : val;
        }
        if (headerIndices.rh !== -1) {
          const val = parseFloat(rawTokens[headerIndices.rh]);
          rh_pct = isNaN(val) ? null : val;
        }
        if (headerIndices.vapor !== -1) {
          const val = parseFloat(rawTokens[headerIndices.vapor]);
          ea_hpa = isNaN(val) ? 10.0 : val;
        }
        if (headerIndices.wind !== -1) {
          const val = parseFloat(rawTokens[headerIndices.wind]);
          wind = isNaN(val) ? 2.5 : val;
        }
        if (headerIndices.cloud !== -1) {
          const val = parseFloat(rawTokens[headerIndices.cloud]);
          cloud = isNaN(val) ? 0.5 : val;
        }
        if (headerIndices.snow !== -1) {
          const val = parseFloat(rawTokens[headerIndices.snow]);
          snowRate = isNaN(val) ? 0 : val;
        }
      } else {
        const nums = rawTokens.map(Number);
        if (nums.length >= 6) {
          stepVal = nums[0];
          solar = nums[1];
          tair = nums[2];
          ea_hpa = nums[3];
          wind = nums[4];
          cloud = nums[5];
        } else if (nums.length === 5) {
          solar = nums[0];
          tair = nums[1];
          ea_hpa = nums[2];
          wind = nums[3];
          cloud = nums[4];
        } else if (nums.length === 4) {
          solar = nums[0];
          tair = nums[1];
          wind = nums[2];
          cloud = nums[3];
        }
      }

      solar = Math.max(0, isNaN(solar) ? 0 : solar);
      tair = isNaN(tair) ? 10.0 : tair;
      wind = Math.max(0.2, isNaN(wind) ? 2.5 : wind);
      cloud = isNaN(cloud) ? null : Math.max(0.0, cloud);

      let e_a_pa = 1000.0;
      if (rh_pct != null && !isNaN(rh_pct)) {
        const rh_frac = Math.max(0.05, Math.min(1.0, rh_pct > 1.0 ? rh_pct / 100.0 : rh_pct));
        const e_sat = 611.2 * Math.exp((17.67 * tair) / (tair + 243.5));
        e_a_pa = rh_frac * e_sat;
      } else if (ea_hpa != null && !isNaN(ea_hpa)) {
        e_a_pa = Math.max(50.0, ea_hpa * 100.0);
      } else {
        const e_sat = 611.2 * Math.exp((17.67 * tair) / (tair + 243.5));
        e_a_pa = 0.70 * e_sat;
      }

      const stepIdx = steps.length;
      steps.push({
        timeStr: `Record ${stepIdx + 1}`,
        dateStr: `Record ${stepIdx + 1}`,
        dayOfYear: (stepIdx % 365) + 1,
        hourOfDay: 12,
        T_air: tair,
        solar: solar,
        wind: wind,
        // Vapour pressure (hPa) and cloud fraction; the engine derives specific humidity and
        // incoming longwave radiation from them with FLake's own SfcFlx routines.
        ea: e_a_pa / 100.0,
        cl: cloud,
        snowRate: snowRate || 0.0,
        del_time: 86400.0
      });
    }

    // Cloud cover may be a fraction (0-1), oktas (0-8), tenths (0-10) or percent (0-100).
    // Decide once per file from the largest value, so 1-8 is not misread line by line.
    const cloudScale = detectCloudScale(steps.map(s => s.cl));
    steps.forEach(s => {
      s.cl = s.cl == null ? 0.5 : Math.min(1.0, s.cl / cloudScale);
    });

    if (steps.length === 0) {
      throw new Error("No numerical forcing records parsed from file.");
    }

    let detectedFormat = "FLake 6-col .DAT";
    if (hasLetters) detectedFormat = "CSV (with header)";
    else if (firstLine.split(delimiter).length === 5) detectedFormat = "FLake 5-col .DAT";
    else if (delimiter === ',') detectedFormat = "CSV";
    else if (delimiter === '\t') detectedFormat = "TSV";

    return {
      steps,
      detectedFormat,
      rowCount: steps.length,
      filename: filename || "uploaded_data.dat"
    };
  }

  /**
   * Divisor that turns a file's cloud-cover column into a 0-1 fraction:
   * 1 (fraction), 8 (oktas), 10 (tenths) or 100 (percent), chosen from the largest value.
   */
  function detectCloudScale(values) {
    let max = 0;
    for (const v of values) {
      if (v != null && Number.isFinite(v) && v > max) max = v;
    }
    if (max <= 1.0) return 1.0;
    if (max <= 8.0) return 8.0;
    if (max <= 10.0) return 10.0;
    return 100.0;
  }

  const CUSTOM_STEP_LABELS = { 3600: 'Hourly (1h)', 10800: '3-Hourly (3h)', 86400: 'Daily (24h)' };

  /**
   * Guesses the timestep (s) of an uploaded series: first from the file name, then from the
   * spacing of sunrises (solar going from 0 to > 0), which gives the number of steps per day.
   */
  function detectCustomTimestep(steps, filename = '') {
    const fn = filename.toLowerCase();
    if (/(^|[^0-9])3-?h(our)?/.test(fn)) return 10800;
    if (/(^|[^0-9])1-?h(our)?|hourly/.test(fn)) return 3600;
    if (fn.includes('daily') || fn.includes('day')) return 86400;

    const sunrises = [];
    for (let i = 1; i < steps.length && sunrises.length < 30; i++) {
      if (steps[i - 1].solar <= 0 && steps[i].solar > 0) sunrises.push(i);
    }
    if (sunrises.length >= 3) {
      const gaps = [];
      for (let i = 1; i < sunrises.length; i++) gaps.push(sunrises[i] - sunrises[i - 1]);
      gaps.sort((a, b) => a - b);
      const stepsPerDay = gaps[Math.floor(gaps.length / 2)];
      if (stepsPerDay >= 18) return 3600;
      if (stepsPerDay >= 6) return 10800;
    }
    return 86400;
  }

  /** Sets del_time, day of year, hour and labels of every step for a given timestep. */
  function assignCustomStepTiming(steps, delTime) {
    const stepHours = delTime / 3600;
    steps.forEach((s, idx) => {
      s.del_time = delTime;
      if (delTime < 86400) {
        const totalHours = idx * stepHours;
        s.hourOfDay = totalHours % 24;
        s.dayOfYear = Math.floor(totalHours / 24) % 365 + 1;
        s.timeStr = `Day ${s.dayOfYear}, ${String(s.hourOfDay).padStart(2, '0')}:00`;
      } else {
        s.hourOfDay = 12;
        s.dayOfYear = (idx % 365) + 1;
        s.timeStr = `Day ${idx + 1}`;
      }
    });
  }

  /**
   * Fills missing (null) values in forcing columns: each gap takes the nearest earlier valid
   * value, or the next valid one at the start of the series. A column with no valid value at all
   * uses `defaults[key]` when given, otherwise it is an error. Returns the filled columns and the
   * number of values that were filled, so callers can tell the user.
   */
  function fillForcingGaps(columns, defaults = {}) {
    const out = {};
    let filledCount = 0;
    for (const [key, values] of Object.entries(columns)) {
      const arr = Array.from(values || [], v => (v == null || Number.isNaN(v) ? null : v));
      const firstValid = arr.find(v => v != null);
      if (firstValid === undefined) {
        if (!(key in defaults)) throw new Error(`Weather data has no valid values for ${key}.`);
        out[key] = arr.map(() => defaults[key]);
        continue;
      }
      let last = firstValid;
      out[key] = arr.map(v => {
        if (v == null) { filledCount++; return last; }
        last = v;
        return v;
      });
    }
    out.filledCount = filledCount;
    return out;
  }

  const api = { parseMeteorologicalText, detectCloudScale, CUSTOM_STEP_LABELS, detectCustomTimestep, assignCustomStepTiming, fillForcingGaps };
  Object.assign(FLake, api);
  if (typeof module !== 'undefined') module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
