/**
 * Canvas chart renderers of the FLake web simulator: lake column, temperature profile,
 * time-series history and the direct-calculator profile.
 * Classic script (works under file://): attaches its exports to globalThis.FLake and, under
 * Node, to module.exports.
 */
(function (root) {
  'use strict';
  const FLake = root.FLake = root.FLake || {};
  if (typeof module !== 'undefined' && typeof require === 'function') {
    require('../lib/time.js');
    require('../lib/chart-scales.js');
  }
  const { MONTHS, getDepthTickInterval, getIceAxisScale } = FLake;

  function setupDpiCanvas(canvas, ctx) {
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.floor(rect.width * dpr);
    canvas.height = Math.floor(rect.height * dpr);
    ctx.resetTransform();
    ctx.scale(dpr, dpr);
    return { width: rect.width, height: rect.height };
  }

  /**
   * Creates the renderers, bound to the app's live state.
   * @param {Object} app - { state, UI, engine, ctxLake, ctxProfile, ctxHistory, ctxCalcProfile }:
   *        the app state object, DOM element map, FLakeEngine and the four 2D canvas contexts.
   * @returns {Object} { renderLakeColumn, renderProfilePlot, renderHistoryChart, renderCalcProfilePlot }
   */
  function createCharts({ state, UI, engine, ctxLake, ctxProfile, ctxHistory, ctxCalcProfile }) {
    /**
     * Render Canvas 1: Lake Cross-Section Column
     */
    function renderLakeColumn() {
      const { width, height } = setupDpiCanvas(UI.lakeCanvas, ctxLake);
      const { Tsfc, TwML, Tbot, hML, hice, hsnow } = engine.state;
      const D = engine.lakeDepth;

      const rulerWidth = 44;
      const skyHeight = 65;
      const sedimentHeight = 25;
      const waterTop = skyHeight;
      const waterBottom = height - sedimentHeight;
      const waterHeight = waterBottom - waterTop;
      const waterLeft = rulerWidth;
      const waterWidth = width - rulerWidth;

      const isDay = engine.hourOfDay >= 6 && engine.hourOfDay <= 18;
      const skyGrad = ctxLake.createLinearGradient(0, 0, 0, skyHeight);
      if (isDay) {
        const sunRatio = Math.sin((Math.PI * (engine.hourOfDay - 6)) / 12);
        skyGrad.addColorStop(0, `rgb(${20 + 30 * sunRatio}, ${40 + 70 * sunRatio}, ${90 + 130 * sunRatio})`);
        skyGrad.addColorStop(1, `rgb(${40 + 60 * sunRatio}, ${80 + 90 * sunRatio}, ${140 + 90 * sunRatio})`);
      } else {
        skyGrad.addColorStop(0, '#040711');
        skyGrad.addColorStop(1, '#0c1322');
      }
      ctxLake.fillStyle = skyGrad;
      ctxLake.fillRect(waterLeft, 0, waterWidth, skyHeight);

      // Celestial position (sun/moon travels in upper sky, never overlapping lake surface or ice)
      let celestialX, celestialY;
      if (isDay) {
        const dayFrac = (engine.hourOfDay - 6) / 12; // 0 to 1
        celestialX = waterLeft + 25 + dayFrac * (waterWidth - 50);
        celestialY = 16 + (1 - Math.sin(dayFrac * Math.PI)) * 8; // 16 at noon, 24 near horizon
      } else {
        const nightFrac = ((engine.hourOfDay + 6) % 24) / 12;
        celestialX = waterLeft + 25 + (nightFrac % 1) * (waterWidth - 50);
        celestialY = 18;
      }

      ctxLake.save();
      if (isDay) {
        const sunGlow = ctxLake.createRadialGradient(celestialX, celestialY, 2, celestialX, celestialY, 14);
        sunGlow.addColorStop(0, 'rgba(255, 235, 120, 1.0)');
        sunGlow.addColorStop(0.5, 'rgba(255, 180, 50, 0.4)');
        sunGlow.addColorStop(1, 'rgba(255, 160, 0, 0)');
        ctxLake.fillStyle = sunGlow;
        ctxLake.beginPath();
        ctxLake.arc(celestialX, celestialY, 14, 0, Math.PI * 2);
        ctxLake.fill();

        ctxLake.fillStyle = '#fffae0';
        ctxLake.beginPath();
        ctxLake.arc(celestialX, celestialY, 6, 0, Math.PI * 2);
        ctxLake.fill();
      } else {
        ctxLake.fillStyle = '#e2e8f0';
        ctxLake.beginPath();
        ctxLake.arc(celestialX, celestialY, 5, 0, Math.PI * 2);
        ctxLake.fill();
      }
      ctxLake.restore();

      const windSpeed = (state.isDatasetMode && state.currentForcingWind != null) ? state.currentForcingWind : state.baseWind;
      ctxLake.fillStyle = 'rgba(255, 255, 255, 0.65)';
      ctxLake.font = '11px ' + getComputedStyle(document.body).getPropertyValue('--font-mono');
      ctxLake.fillText(`Wind: ${windSpeed.toFixed(1)} m/s →`, waterLeft + 12, 18);

      const bedGrad = ctxLake.createLinearGradient(0, waterBottom, 0, height);
      bedGrad.addColorStop(0, '#2d1f14');
      bedGrad.addColorStop(1, '#150d07');
      ctxLake.fillStyle = bedGrad;
      ctxLake.fillRect(waterLeft, waterBottom, waterWidth, sedimentHeight);

      ctxLake.fillStyle = 'rgba(255, 255, 255, 0.4)';
      ctxLake.font = '10px sans-serif';
      ctxLake.fillText('Lake Bed & Sediments', waterLeft + 12, height - 8);

      const depthToY = (z) => waterTop + (z / D) * waterHeight;
      const mixedLayerY = depthToY(Math.min(D, hML));
      const pxPerMeter = waterHeight / D;

      function tempToColor(t) {
        if (t <= 0) return [40, 75, 120];
        if (t <= 4) {
          const r = t / 4;
          return [Math.round(40 - 27 * r), Math.round(75 - 32 * r), Math.round(120 - 38 * r)];
        }
        if (t <= 12) {
          const r = (t - 4) / 8;
          return [Math.round(13 - 5 * r), Math.round(43 + 55 * r), Math.round(82 + 41 * r)];
        }
        if (t <= 20) {
          const r = (t - 12) / 8;
          return [Math.round(8 + 5 * r), Math.round(98 + 44 * r), Math.round(123 + 7 * r)];
        }
        const r = Math.min(1.0, (t - 20) / 10);
        return [Math.round(13 + 181 * r), Math.round(142 - 38 * r), Math.round(130 - 105 * r)];
      }

      const cTwML = tempToColor(TwML);
      const cTbot = tempToColor(Tbot);

      const waterGrad = ctxLake.createLinearGradient(0, waterTop, 0, waterBottom);
      const mlStop = Math.max(0, Math.min(1.0, (mixedLayerY - waterTop) / waterHeight));

      waterGrad.addColorStop(0, `rgb(${cTwML[0]}, ${cTwML[1]}, ${cTwML[2]})`);
      waterGrad.addColorStop(mlStop, `rgb(${cTwML[0]}, ${cTwML[1]}, ${cTwML[2]})`);
      waterGrad.addColorStop(1.0, `rgb(${cTbot[0]}, ${cTbot[1]}, ${cTbot[2]})`);

      ctxLake.fillStyle = waterGrad;
      ctxLake.fillRect(waterLeft, waterTop, waterWidth, waterHeight);

      if (hML > 0.2 && hML < D * 0.95) {
        ctxLake.save();
        ctxLake.strokeStyle = 'rgba(255, 255, 255, 0.4)';
        ctxLake.setLineDash([4, 4]);
        ctxLake.lineWidth = 1.5;
        ctxLake.beginPath();
        ctxLake.moveTo(waterLeft, mixedLayerY);
        ctxLake.lineTo(waterLeft + waterWidth, mixedLayerY);
        ctxLake.stroke();

        ctxLake.fillStyle = 'rgba(15, 23, 42, 0.85)';
        ctxLake.fillRect(waterLeft + waterWidth - 110, mixedLayerY - 18, 100, 16);
        ctxLake.strokeStyle = 'rgba(255, 255, 255, 0.2)';
        ctxLake.strokeRect(waterLeft + waterWidth - 110, mixedLayerY - 18, 100, 16);
        ctxLake.fillStyle = '#38bdf8';
        ctxLake.font = '10px ' + getComputedStyle(document.body).getPropertyValue('--font-mono');
        ctxLake.fillText(`h_ML: ${hML.toFixed(1)} m`, waterLeft + waterWidth - 102, mixedLayerY - 6);
        ctxLake.restore();
      }

      // Ice cover rendering
      if (hice > 0.0005) {
        // True physical scale on depth ruler (px per meter)
        const rulerIcePx = hice * pxPerMeter;
        // Minimum visual thickness of 3px so thin ice is discernible, but capped to match depth ruler
        const iceThicknessPx = Math.max(3, Math.min(waterHeight * 0.35, rulerIcePx));
        // In physics, ice floats with ~90% submerged below z=0 and ~10% freeboard above
        const freeboardPx = Math.min(2, Math.max(1, Math.round(iceThicknessPx * 0.1)));
        const iceTop = waterTop - freeboardPx;

        const iceGrad = ctxLake.createLinearGradient(0, iceTop, 0, iceTop + iceThicknessPx);
        iceGrad.addColorStop(0, 'rgba(215, 245, 255, 0.95)');
        iceGrad.addColorStop(1, 'rgba(140, 215, 245, 0.85)');
        ctxLake.fillStyle = iceGrad;
        ctxLake.fillRect(waterLeft, iceTop, waterWidth, iceThicknessPx);

        ctxLake.strokeStyle = '#a5f3fc';
        ctxLake.lineWidth = 1.2;
        ctxLake.strokeRect(waterLeft, iceTop, waterWidth, iceThicknessPx);

        // Snow layer on top of ice
        let snowPx = 0;
        if (hsnow > 0.0005) {
          snowPx = Math.max(2, Math.min(8, hsnow * pxPerMeter * 2));
          ctxLake.fillStyle = '#ffffff';
          ctxLake.fillRect(waterLeft, iceTop - snowPx, waterWidth, snowPx);
          ctxLake.strokeStyle = 'rgba(226, 232, 240, 0.8)';
          ctxLake.strokeRect(waterLeft, iceTop - snowPx, waterWidth, snowPx);
        }

        // Elegant ice telemetry badge in the sky above the ice (right-aligned, below sun path)
        ctxLake.save();
        const iceText = `Ice: ${(hice * 100).toFixed(1)} cm${hsnow > 0.001 ? ` | Snow: ${(hsnow * 100).toFixed(1)} cm` : ''}`;
        ctxLake.font = 'bold 10px ' + getComputedStyle(document.body).getPropertyValue('--font-mono');
        const badgeW = ctxLake.measureText(iceText).width + 12;
        const badgeH = 17;
        const badgeX = waterLeft + waterWidth - badgeW - 10;
        const badgeY = Math.max(28, waterTop - badgeH - (snowPx > 0 ? snowPx + 4 : 4));

        ctxLake.fillStyle = 'rgba(8, 51, 68, 0.85)';
        ctxLake.strokeStyle = '#67e8f9';
        ctxLake.lineWidth = 1;
        ctxLake.beginPath();
        if (ctxLake.roundRect) {
          ctxLake.roundRect(badgeX, badgeY, badgeW, badgeH, 3);
        } else {
          ctxLake.rect(badgeX, badgeY, badgeW, badgeH);
        }
        ctxLake.fill();
        ctxLake.stroke();

        ctxLake.fillStyle = '#a5f3fc';
        ctxLake.fillText(iceText, badgeX + 6, badgeY + 12);
        ctxLake.restore();
      } else {
        ctxLake.strokeStyle = 'rgba(255, 255, 255, 0.5)';
        ctxLake.lineWidth = 1.5;
        ctxLake.beginPath();
        const waveT = Date.now() / 400;
        for (let x = waterLeft; x <= waterLeft + waterWidth; x += 5) {
          const y = waterTop + Math.sin((x / 18) + waveT) * 1.5;
          if (x === waterLeft) ctxLake.moveTo(x, y);
          else ctxLake.lineTo(x, y);
        }
        ctxLake.stroke();
      }

      // Ruler on the left with dynamically spaced ticks
      ctxLake.fillStyle = '#090d16';
      ctxLake.fillRect(0, 0, rulerWidth, height);
      ctxLake.strokeStyle = 'rgba(255, 255, 255, 0.15)';
      ctxLake.beginPath();
      ctxLake.moveTo(rulerWidth, 0);
      ctxLake.lineTo(rulerWidth, height);
      ctxLake.stroke();

      ctxLake.fillStyle = '#9ca3af';
      ctxLake.font = '10px ' + getComputedStyle(document.body).getPropertyValue('--font-mono');
      ctxLake.textAlign = 'right';

      const tickInterval = getDepthTickInterval(D);
      for (let z = 0; z <= D; z += tickInterval) {
        const y = depthToY(z);
        ctxLake.beginPath();
        ctxLake.moveTo(rulerWidth - 6, y);
        ctxLake.lineTo(rulerWidth, y);
        ctxLake.stroke();
        ctxLake.fillText(`${z}m`, rulerWidth - 8, y + 3);
      }
      if (D % tickInterval !== 0 && (D % tickInterval) > (tickInterval * 0.35)) {
        const y = depthToY(D);
        ctxLake.beginPath();
        ctxLake.moveTo(rulerWidth - 6, y);
        ctxLake.lineTo(rulerWidth, y);
        ctxLake.stroke();
        ctxLake.fillText(`${D.toFixed(0)}m`, rulerWidth - 8, y + 3);
      }
      ctxLake.textAlign = 'left';
    }

    /**
     * Render Canvas 2: Temperature Profile T(z) Plot
     */
    function renderProfilePlot() {
      const { width, height } = setupDpiCanvas(UI.profileCanvas, ctxProfile);
      const { waterProfile, surfaceTemp, mixedLayerTemp, bottomTemp, mixedLayerDepth, lakeDepth, iceThickness } =
        engine.getVerticalProfile(60);

      const D = lakeDepth;
      const padLeft = 45;
      const padRight = 20;
      const padTop = 30;
      const padBottom = 35;
      const plotW = width - padLeft - padRight;
      const plotH = height - padTop - padBottom;

      let tMin = -2.0;
      let tMax = 28.0;
      if (surfaceTemp < tMin) tMin = Math.floor(surfaceTemp - 2);
      if (surfaceTemp > tMax) tMax = Math.ceil(surfaceTemp + 2);

      const tempToX = (t) => padLeft + ((t - tMin) / (tMax - tMin)) * plotW;
      const depthToY = (z) => padTop + (z / D) * plotH;

      ctxProfile.fillStyle = '#060912';
      ctxProfile.fillRect(0, 0, width, height);

      ctxProfile.lineWidth = 1;
      ctxProfile.font = '10px ' + getComputedStyle(document.body).getPropertyValue('--font-mono');
      ctxProfile.textAlign = 'center';

      for (let t = Math.ceil(tMin / 5) * 5; t <= tMax; t += 5) {
        const x = tempToX(t);
        const isFourDeg = Math.abs(t - 4.0) < 0.01;

        ctxProfile.strokeStyle = isFourDeg ? 'rgba(56, 189, 248, 0.4)' : 'rgba(255, 255, 255, 0.08)';
        ctxProfile.setLineDash(isFourDeg ? [4, 3] : []);
        ctxProfile.beginPath();
        ctxProfile.moveTo(x, padTop);
        ctxProfile.lineTo(x, padTop + plotH);
        ctxProfile.stroke();

        ctxProfile.fillStyle = isFourDeg ? '#38bdf8' : '#6b7280';
        ctxProfile.fillText(`${t}°`, x, height - padBottom + 16);
        if (isFourDeg) {
          ctxProfile.save();
          ctxProfile.font = '8px sans-serif';
          ctxProfile.fillText('ρ_max', x, padTop - 6);
          ctxProfile.restore();
        }
      }
      ctxProfile.setLineDash([]);

      ctxProfile.textAlign = 'right';
      const depthInterval = getDepthTickInterval(D);
      for (let z = 0; z <= D; z += depthInterval) {
        const y = depthToY(z);
        ctxProfile.strokeStyle = 'rgba(255, 255, 255, 0.08)';
        ctxProfile.beginPath();
        ctxProfile.moveTo(padLeft, y);
        ctxProfile.lineTo(padLeft + plotW, y);
        ctxProfile.stroke();

        ctxProfile.fillStyle = '#6b7280';
        ctxProfile.fillText(`${z}m`, padLeft - 8, y + 4);
      }
      if (D % depthInterval !== 0 && (D % depthInterval) > (depthInterval * 0.35)) {
        const y = depthToY(D);
        ctxProfile.strokeStyle = 'rgba(255, 255, 255, 0.08)';
        ctxProfile.beginPath();
        ctxProfile.moveTo(padLeft, y);
        ctxProfile.lineTo(padLeft + plotW, y);
        ctxProfile.stroke();
        ctxProfile.fillStyle = '#6b7280';
        ctxProfile.fillText(`${D.toFixed(0)}m`, padLeft - 8, y + 4);
      }

      ctxProfile.strokeStyle = 'rgba(255, 255, 255, 0.15)';
      ctxProfile.strokeRect(padLeft, padTop, plotW, plotH);

      ctxProfile.fillStyle = '#9ca3af';
      ctxProfile.font = '10px sans-serif';
      ctxProfile.textAlign = 'center';
      ctxProfile.fillText('Water Temperature (°C)', padLeft + plotW / 2, height - 6);

      ctxProfile.save();
      ctxProfile.translate(12, padTop + plotH / 2);
      ctxProfile.rotate(-Math.PI / 2);
      ctxProfile.fillText('Depth (m)', 0, 0);
      ctxProfile.restore();

      ctxProfile.save();
      ctxProfile.lineWidth = 3;
      const curveGrad = ctxProfile.createLinearGradient(0, padTop, 0, padTop + plotH);
      curveGrad.addColorStop(0, '#f97316');
      curveGrad.addColorStop(0.5, '#06b6d4');
      curveGrad.addColorStop(1, '#3b82f6');
      ctxProfile.strokeStyle = curveGrad;

      ctxProfile.beginPath();
      waterProfile.forEach((pt, idx) => {
        const x = tempToX(pt.temp);
        const y = depthToY(pt.depth);
        if (idx === 0) ctxProfile.moveTo(x, y);
        else ctxProfile.lineTo(x, y);
      });
      ctxProfile.stroke();
      ctxProfile.restore();

      if (iceThickness > 0.001) {
        const iceTopY = Math.max(padTop - 20, padTop - iceThickness * 100);
        const sfcX = tempToX(surfaceTemp);
        const freezeX = tempToX(0.0);

        ctxProfile.save();
        ctxProfile.lineWidth = 2.5;
        ctxProfile.strokeStyle = '#a5f3fc';
        ctxProfile.setLineDash([3, 2]);
        ctxProfile.beginPath();
        ctxProfile.moveTo(sfcX, iceTopY);
        ctxProfile.lineTo(freezeX, padTop);
        ctxProfile.stroke();

        ctxProfile.fillStyle = '#e0f2fe';
        ctxProfile.beginPath();
        ctxProfile.arc(sfcX, iceTopY, 4, 0, Math.PI * 2);
        ctxProfile.fill();
        ctxProfile.restore();
      }

      const sfcX = tempToX(surfaceTemp);
      const sfcY = depthToY(0);
      ctxProfile.fillStyle = '#f97316';
      ctxProfile.beginPath();
      ctxProfile.arc(sfcX, sfcY, 5, 0, Math.PI * 2);
      ctxProfile.fill();
      ctxProfile.strokeStyle = '#ffffff';
      ctxProfile.lineWidth = 1.5;
      ctxProfile.stroke();

      if (mixedLayerDepth > 0.1 && mixedLayerDepth < D * 0.98) {
        const mlX = tempToX(mixedLayerTemp);
        const mlY = depthToY(mixedLayerDepth);
        ctxProfile.fillStyle = '#06b6d4';
        ctxProfile.beginPath();
        ctxProfile.arc(mlX, mlY, 5, 0, Math.PI * 2);
        ctxProfile.fill();
        ctxProfile.strokeStyle = '#ffffff';
        ctxProfile.lineWidth = 1.5;
        ctxProfile.stroke();
      }

      const botX = tempToX(bottomTemp);
      const botY = depthToY(D);
      ctxProfile.fillStyle = '#3b82f6';
      ctxProfile.beginPath();
      ctxProfile.arc(botX, botY, 5, 0, Math.PI * 2);
      ctxProfile.fill();
      ctxProfile.strokeStyle = '#ffffff';
      ctxProfile.lineWidth = 1.5;
      ctxProfile.stroke();
    }

    /**
     * Render Canvas 3: Time Series History Chart
     */
    // Everything derived from the history series alone (axis ranges, parsed dates) is cached
    // until the series changes, so hover and scrubbing redraws do not re-parse every point.
    let derivedCache = { history: null, length: -1, first: null, last: null, value: null };

    function getHistoryDerived(history) {
      const n = history.length;
      const c = derivedCache;
      if (c.history === history && c.length === n && c.first === history[0] && c.last === history[n - 1]) {
        return c.value;
      }
      let minT = 0;
      let maxT = 25;
      let maxHistoryIce = 0;
      for (const h of history) {
        minT = Math.min(minT, h.Tsfc, h.TwML, h.Tbot, h.Tair);
        maxT = Math.max(maxT, h.Tsfc, h.TwML, h.Tbot, h.Tair);
        if (h.hice && h.hice > maxHistoryIce) maxHistoryIce = h.hice;
      }
      // Parse dates/times for history data points
      let virtualYear = 2025;
      let prevDoy = -1;
      let hasAnyRealDate = false;
      const parsedDates = new Array(history.length);

      for (let i = 0; i < history.length; i++) {
        const h = history[i];
        let p = null;

        if (h.dateStr && typeof h.dateStr === 'string') {
          const mIso = h.dateStr.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
          if (mIso) {
            const y = parseInt(mIso[1], 10);
            const m = parseInt(mIso[2], 10) - 1;
            const d = parseInt(mIso[3], 10);
            const hr = h.hourOfDay != null ? h.hourOfDay : 0;
            p = { date: new Date(Date.UTC(y, m, d, hr)), hasRealDate: true, hasYear: true };
          } else {
            const mDoy = h.dateStr.match(/^(\d{4})-(\d{3})$/);
            if (mDoy) {
              const y = parseInt(mDoy[1], 10);
              const doy = parseInt(mDoy[2], 10);
              const hr = h.hourOfDay != null ? h.hourOfDay : 12;
              p = { date: new Date(Date.UTC(y, 0, doy, hr)), hasRealDate: true, hasYear: true };
            }
          }
        }

        if (!p && h.timeStr && typeof h.timeStr === 'string') {
          const mIso = h.timeStr.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s](\d{1,2}))?/);
          if (mIso) {
            const y = parseInt(mIso[1], 10);
            const m = parseInt(mIso[2], 10) - 1;
            const d = parseInt(mIso[3], 10);
            const hr = mIso[4] != null ? parseInt(mIso[4], 10) : (h.hourOfDay != null ? h.hourOfDay : 0);
            p = { date: new Date(Date.UTC(y, m, d, hr)), hasRealDate: true, hasYear: true };
          }
        }

        if (!p && h.dayOfYear != null && !isNaN(h.dayOfYear)) {
          const doy = Math.floor(h.dayOfYear);
          const hr = h.hourOfDay != null ? Math.floor(h.hourOfDay) : 0;
          if (prevDoy !== -1 && doy < prevDoy) {
            virtualYear++;
          }
          prevDoy = doy;
          p = { date: new Date(Date.UTC(virtualYear, 0, doy, hr)), hasRealDate: false, hasYear: false };
        }

        if (p && p.hasRealDate) {
          hasAnyRealDate = true;
        }
        parsedDates[i] = p;
      }
      const value = { minT, maxT, maxHistoryIce, parsedDates, hasAnyRealDate };
      derivedCache = { history, length: n, first: history[0], last: history[n - 1], value };
      return value;
    }

    /**
     * Calls emit(index, value) for the points to draw. Series longer than two points per pixel
     * are reduced to each pixel column's minimum and maximum (in time order), which draws the
     * same envelope with a fraction of the line segments.
     */
    function forEachPlotPoint(history, getValue, pixels, emit) {
      const n = history.length;
      if (n <= 2 * pixels) {
        for (let i = 0; i < n; i++) emit(i, getValue(history[i]));
        return;
      }
      const perBucket = n / pixels;
      for (let b = 0; b < pixels; b++) {
        const i0 = Math.floor(b * perBucket);
        const i1 = Math.min(n, Math.floor((b + 1) * perBucket));
        let iMin = i0, iMax = i0, vMin = Infinity, vMax = -Infinity;
        for (let i = i0; i < i1; i++) {
          const v = getValue(history[i]);
          if (v < vMin) { vMin = v; iMin = i; }
          if (v > vMax) { vMax = v; iMax = i; }
        }
        if (iMin <= iMax) { emit(iMin, vMin); if (iMax !== iMin) emit(iMax, vMax); }
        else { emit(iMax, vMax); emit(iMin, vMin); }
      }
    }

    function renderHistoryChart() {
      const { width, height } = setupDpiCanvas(UI.historyCanvas, ctxHistory);
      const history = state.history;

      const padLeft = 45;
      const padRight = 85;
      const padTop = 20;
      const padBottom = 30;
      const chartW = width - padLeft - padRight;
      const chartH = height - padTop - padBottom;

      ctxHistory.fillStyle = '#060912';
      ctxHistory.fillRect(0, 0, width, height);

      if (history.length < 2) {
        ctxHistory.fillStyle = '#64748b';
        ctxHistory.font = '12px sans-serif';
        ctxHistory.textAlign = 'center';
        ctxHistory.fillText('Ready. Click "Fetch & Simulate Real Weather" or "Run" to start simulation.', width / 2, height / 2);
        return;
      }

      const derived = getHistoryDerived(history);
      let { minT, maxT } = derived;
      const { maxHistoryIce, parsedDates, hasAnyRealDate } = derived;
      minT = Math.floor(minT - 2);
      maxT = Math.ceil(maxT + 2);

      const maxDepth = engine.lakeDepth;
      const iceScale = getIceAxisScale(maxHistoryIce);

      const xPos = (idx) => padLeft + (idx / (history.length - 1)) * chartW;
      const yTemp = (t) => padTop + chartH - ((t - minT) / (maxT - minT)) * chartH;
      const yDepth = (d) => padTop + (d / maxDepth) * chartH;
      const yIce = (iceH) => {
        if (!iceH || iceH <= 0.001) return 0;
        return Math.min(chartH, Math.max(2, (iceH / iceScale.maxM) * chartH));
      };

      ctxHistory.lineWidth = 1;
      const monoFont = getComputedStyle(document.body).getPropertyValue('--font-mono') || 'monospace';
      ctxHistory.font = '10px ' + monoFont;
      ctxHistory.textAlign = 'right';

      // Left Axis: Temperature (°C)
      const tStep = (maxT - minT) <= 20 ? 5 : 10;
      for (let t = Math.ceil(minT / tStep) * tStep; t <= maxT; t += tStep) {
        const y = yTemp(t);
        ctxHistory.strokeStyle = 'rgba(255, 255, 255, 0.06)';
        ctxHistory.beginPath();
        ctxHistory.moveTo(padLeft, y);
        ctxHistory.lineTo(padLeft + chartW, y);
        ctxHistory.stroke();

        ctxHistory.fillStyle = '#6b7280';
        ctxHistory.fillText(`${t}°C`, padLeft - 6, y + 3);
      }

      // Axis column titles
      ctxHistory.font = '9px ' + monoFont;
      ctxHistory.fillStyle = '#9ca3af';
      ctxHistory.textAlign = 'right';
      ctxHistory.fillText('Temp', padLeft - 6, padTop - 6);

      const xRight = padLeft + chartW;
      const xIceAxis = xRight + 38;

      // Right Axis 1: Mixed Layer Depth h_ML (meters, purple)
      ctxHistory.textAlign = 'left';
      ctxHistory.fillStyle = '#c084fc';
      ctxHistory.fillText('h_ML', xRight + 4, padTop - 6);

      ctxHistory.font = '10px ' + monoFont;
      ctxHistory.fillStyle = '#a855f7';
      // Tick marks on right edge of chart
      ctxHistory.strokeStyle = 'rgba(192, 132, 252, 0.4)';
      ctxHistory.beginPath();
      ctxHistory.moveTo(xRight, padTop);
      ctxHistory.lineTo(xRight + 3, padTop);
      ctxHistory.moveTo(xRight, padTop + chartH / 2);
      ctxHistory.lineTo(xRight + 3, padTop + chartH / 2);
      ctxHistory.moveTo(xRight, padTop + chartH);
      ctxHistory.lineTo(xRight + 3, padTop + chartH);
      ctxHistory.stroke();

      ctxHistory.fillText('0m', xRight + 5, padTop + 4);
      ctxHistory.fillText(`${(maxDepth / 2).toFixed(0)}m`, xRight + 5, padTop + chartH / 2 + 3);
      ctxHistory.fillText(`${maxDepth.toFixed(0)}m`, xRight + 5, padTop + chartH);

      // Right Axis 2: Ice Thickness h_ice (centimeters, cyan)
      ctxHistory.font = '9px ' + monoFont;
      ctxHistory.fillStyle = maxHistoryIce > 0.001 ? '#67e8f9' : 'rgba(103, 232, 249, 0.6)';
      ctxHistory.fillText('Ice', xIceAxis + 4, padTop - 6);

      ctxHistory.font = '10px ' + monoFont;
      ctxHistory.fillStyle = maxHistoryIce > 0.001 ? '#22d3ee' : 'rgba(103, 232, 249, 0.5)';

      // Vertical line & tick marks for secondary ice axis
      ctxHistory.strokeStyle = maxHistoryIce > 0.001 ? 'rgba(103, 232, 249, 0.45)' : 'rgba(103, 232, 249, 0.2)';
      ctxHistory.beginPath();
      ctxHistory.moveTo(xIceAxis, padTop);
      ctxHistory.lineTo(xIceAxis, padTop + chartH);
      ctxHistory.moveTo(xIceAxis, padTop);
      ctxHistory.lineTo(xIceAxis + 3, padTop);
      ctxHistory.moveTo(xIceAxis, padTop + chartH / 2);
      ctxHistory.lineTo(xIceAxis + 3, padTop + chartH / 2);
      ctxHistory.moveTo(xIceAxis, padTop + chartH);
      ctxHistory.lineTo(xIceAxis + 3, padTop + chartH);
      ctxHistory.stroke();

      ctxHistory.fillText(`${iceScale.ticksCm[0]}cm`, xIceAxis + 5, padTop + 4);
      ctxHistory.fillText(`${iceScale.ticksCm[1]}cm`, xIceAxis + 5, padTop + chartH / 2 + 3);
      ctxHistory.fillText(`${iceScale.ticksCm[2]}cm`, xIceAxis + 5, padTop + chartH);

      // Time axis ticks and labels dynamically generated from dataset chronology
      ctxHistory.textAlign = 'center';
      ctxHistory.font = '10px ' + getComputedStyle(document.body).getPropertyValue('--font-mono');


      const firstP = parsedDates[0];
      const lastP = parsedDates[parsedDates.length - 1];
      let totalDays = 0;
      if (firstP && lastP) {
        totalDays = (lastP.date.getTime() - firstP.date.getTime()) / (86400 * 1000);
        if (totalDays <= 0 && firstP.date > lastP.date) {
          totalDays = 365;
        }
      }

      const timeTicks = [];

      if (firstP && lastP && totalDays >= 60 && totalDays <= 500) {
        // Month-based grouping (e.g. 1-year rolling, full calendar year, 365-day benchmarks)
        const segments = [];
        let curKey = null;
        let curIdxs = [];
        let curYr = 2024;
        let curMo = 0;

        for (let i = 0; i < parsedDates.length; i++) {
          const p = parsedDates[i];
          if (!p) continue;
          const yr = p.date.getUTCFullYear();
          const mo = p.date.getUTCMonth();
          const key = `${yr}-${mo}`;
          if (key !== curKey) {
            if (curIdxs.length > 0) {
              segments.push({ year: curYr, month: curMo, idxs: curIdxs });
            }
            curKey = key;
            curYr = yr;
            curMo = mo;
            curIdxs = [i];
          } else {
            curIdxs.push(i);
          }
        }
        if (curIdxs.length > 0) {
          segments.push({ year: curYr, month: curMo, idxs: curIdxs });
        }

        const yearsPresent = new Set(segments.map(s => s.year));
        const hasMultiYear = yearsPresent.size > 1;
        const step = (chartW < 520 && segments.length > 8) ? 2 : 1;
        let lastX = -999;
        const minSpacing = 34;

        for (let segIdx = 0; segIdx < segments.length; segIdx += step) {
          const seg = segments[segIdx];
          const midIdx = (seg.idxs[0] + seg.idxs[seg.idxs.length - 1]) / 2;
          const x = xPos(midIdx);
          const moName = MONTHS[seg.month];
          let label = moName;

          if (hasAnyRealDate && hasMultiYear) {
            if (segIdx === 0) {
              label = `${moName} '${String(seg.year).slice(-2)}`;
            } else if (seg.month === 0) {
              label = `${moName} '${String(seg.year).slice(-2)}`;
            } else if (segIdx === segments.length - 1 && seg.year !== segments[0].year && seg.month !== 0) {
              label = `${moName} '${String(seg.year).slice(-2)}`;
            }
          }

          if (x - lastX >= minSpacing) {
            timeTicks.push({ x, label });
            lastX = x;
          }
        }
      } else if (firstP && lastP && totalDays > 500) {
        // Multi-year spans (> 500 days)
        const years = {};
        for (let i = 0; i < parsedDates.length; i++) {
          const p = parsedDates[i];
          if (!p) continue;
          const yr = p.date.getUTCFullYear();
          if (!years[yr]) years[yr] = [];
          years[yr].push(i);
        }
        let lastX = -999;
        for (const yr of Object.keys(years)) {
          const idxs = years[yr];
          const midIdx = (idxs[0] + idxs[idxs.length - 1]) / 2;
          const x = xPos(midIdx);
          if (x - lastX >= 40) {
            timeTicks.push({ x, label: String(yr) });
            lastX = x;
          }
        }
      } else if (firstP && lastP && totalDays >= 10 && totalDays < 60) {
        // Days (e.g. 30 days)
        const stepDays = totalDays >= 25 ? 5 : 2;
        let lastDay = -1;
        let lastX = -999;
        for (let i = 0; i < parsedDates.length; i++) {
          const p = parsedDates[i];
          if (!p) continue;
          const d = p.date.getUTCDate();
          if (d !== lastDay && (d % stepDays === 0 || d === 1)) {
            lastDay = d;
            const x = xPos(i);
            if (x - lastX >= 38) {
              timeTicks.push({ x, label: `${MONTHS[p.date.getUTCMonth()]} ${d}` });
              lastX = x;
            }
          }
        }
      } else if (firstP && lastP && totalDays >= 2 && totalDays < 10) {
        // Daily ticks (e.g. 7-10 days)
        let lastDay = -1;
        let lastX = -999;
        for (let i = 0; i < parsedDates.length; i++) {
          const p = parsedDates[i];
          if (!p) continue;
          const d = p.date.getUTCDate();
          if (d !== lastDay) {
            lastDay = d;
            const x = xPos(i);
            if (x - lastX >= 35) {
              timeTicks.push({ x, label: `${MONTHS[p.date.getUTCMonth()]} ${d}` });
              lastX = x;
            }
          }
        }
      } else {
        // Intraday, synthetic short runs, or unparsed fallback
        const timeTickInterval = Math.max(1, Math.floor(history.length / 6));
        for (let i = 0; i < history.length; i += timeTickInterval) {
          const h = history[i];
          const x = xPos(i);
          const p = parsedDates[i];
          let label;
          if (p && p.hasRealDate) {
            label = `${MONTHS[p.date.getUTCMonth()]} ${p.date.getUTCDate()} ${String(p.date.getUTCHours()).padStart(2, '0')}h`;
          } else {
            label = `D${h.dayOfYear} ${h.hourOfDay}h`;
          }
          timeTicks.push({ x, label });
        }
      }

      // Draw vertical background gridlines, axis tick marks, and text labels
      for (const t of timeTicks) {
        ctxHistory.strokeStyle = 'rgba(255, 255, 255, 0.04)';
        ctxHistory.beginPath();
        ctxHistory.moveTo(t.x, padTop);
        ctxHistory.lineTo(t.x, padTop + chartH);
        ctxHistory.stroke();

        ctxHistory.strokeStyle = 'rgba(255, 255, 255, 0.2)';
        ctxHistory.beginPath();
        ctxHistory.moveTo(t.x, padTop + chartH);
        ctxHistory.lineTo(t.x, padTop + chartH + 4);
        ctxHistory.stroke();

        ctxHistory.fillStyle = '#9ca3af';
        ctxHistory.fillText(t.label, t.x, height - 10);
      }

      ctxHistory.save();
      let hasIce = false;
      ctxHistory.beginPath();
      ctxHistory.moveTo(xPos(0), padTop);
      forEachPlotPoint(history, h => h.hice || 0, chartW, (i, iceH) => {
        let icePx = 0;
        if (iceH > 0.001) {
          hasIce = true;
          // Physical ice thickness scaled against independent secondary right axis (iceScale.maxM).
          icePx = yIce(iceH);
        }
        ctxHistory.lineTo(xPos(i), padTop + icePx);
      });
      if (hasIce) {
        ctxHistory.lineTo(padLeft + chartW, padTop);
        ctxHistory.closePath();
        ctxHistory.fillStyle = 'rgba(103, 232, 249, 0.25)';
        ctxHistory.fill();

        // Draw crisp stroke at ice-water boundary
        ctxHistory.beginPath();
        let started = false;
        forEachPlotPoint(history, h => h.hice || 0, chartW, (i, iceH) => {
          if (iceH > 0.001) {
            const x = xPos(i);
            const y = padTop + yIce(iceH);
            if (!started) {
              ctxHistory.moveTo(x, y);
              started = true;
            } else {
              ctxHistory.lineTo(x, y);
            }
          } else {
            started = false;
          }
        });
        ctxHistory.strokeStyle = 'rgba(103, 232, 249, 0.85)';
        ctxHistory.lineWidth = 1.5;
        ctxHistory.stroke();
      }
      ctxHistory.restore();

      function drawSeries(getValue, strokeStyle, lineWidth = 2, dash = []) {
        ctxHistory.save();
        ctxHistory.strokeStyle = strokeStyle;
        ctxHistory.lineWidth = lineWidth;
        ctxHistory.setLineDash(dash);
        ctxHistory.beginPath();
        let first = true;
        forEachPlotPoint(history, getValue, chartW, (idx, val) => {
          const x = xPos(idx);
          const y = yTemp(val);
          if (first) { ctxHistory.moveTo(x, y); first = false; }
          else ctxHistory.lineTo(x, y);
        });
        ctxHistory.stroke();
        ctxHistory.restore();
      }

      drawSeries(h => h.Tair, 'rgba(156, 163, 175, 0.4)', 1.5, [4, 4]);

      ctxHistory.save();
      ctxHistory.strokeStyle = '#c084fc';
      ctxHistory.lineWidth = 1.8;
      ctxHistory.beginPath();
      let firstHml = true;
      forEachPlotPoint(history, h => h.hML, chartW, (idx, hML) => {
        const x = xPos(idx);
        const y = yDepth(hML);
        if (firstHml) { ctxHistory.moveTo(x, y); firstHml = false; }
        else ctxHistory.lineTo(x, y);
      });
      ctxHistory.stroke();
      ctxHistory.restore();

      drawSeries(h => h.Tbot, '#38bdf8', 2);
      drawSeries(h => h.TwML, '#fbbf24', 2.2);
      drawSeries(h => h.Tsfc, '#f43f5e', 2.5);

      // Active dataset scrub needle / playhead
      if (state.isDatasetMode && state.datasetIndex != null && history.length > 1) {
        const curIdx = Math.min(history.length - 1, state.datasetIndex);
        const curX = xPos(curIdx);
        ctxHistory.save();
        ctxHistory.strokeStyle = '#38bdf8';
        ctxHistory.lineWidth = 1.5;
        ctxHistory.setLineDash([3, 3]);
        ctxHistory.beginPath();
        ctxHistory.moveTo(curX, padTop);
        ctxHistory.lineTo(curX, padTop + chartH);
        ctxHistory.stroke();

        // Top playhead cap (downward triangle)
        ctxHistory.setLineDash([]);
        ctxHistory.fillStyle = '#38bdf8';
        ctxHistory.beginPath();
        ctxHistory.moveTo(curX - 5, padTop - 7);
        ctxHistory.lineTo(curX + 5, padTop - 7);
        ctxHistory.lineTo(curX, padTop);
        ctxHistory.closePath();
        ctxHistory.fill();

        // Bottom playhead cap (upward triangle)
        ctxHistory.beginPath();
        ctxHistory.moveTo(curX - 5, padTop + chartH + 7);
        ctxHistory.lineTo(curX + 5, padTop + chartH + 7);
        ctxHistory.lineTo(curX, padTop + chartH);
        ctxHistory.closePath();
        ctxHistory.fill();

        const curH = history[curIdx];
        if (curH) {
          const curY = yTemp(curH.Tsfc);
          ctxHistory.fillStyle = '#f43f5e';
          ctxHistory.beginPath();
          ctxHistory.arc(curX, curY, 4.5, 0, Math.PI * 2);
          ctxHistory.fill();
          ctxHistory.strokeStyle = '#ffffff';
          ctxHistory.lineWidth = 1.5;
          ctxHistory.stroke();
        }
        ctxHistory.restore();
      }

      // Hover crosshair needle
      if (state.hoverHistoryIndex != null && state.hoverHistoryIndex >= 0 && state.hoverHistoryIndex < history.length) {
        const hX = xPos(state.hoverHistoryIndex);
        ctxHistory.save();
        ctxHistory.strokeStyle = 'rgba(255, 255, 255, 0.45)';
        ctxHistory.lineWidth = 1;
        ctxHistory.setLineDash([2, 2]);
        ctxHistory.beginPath();
        ctxHistory.moveTo(hX, padTop);
        ctxHistory.lineTo(hX, padTop + chartH);
        ctxHistory.stroke();
        ctxHistory.restore();
      }

      ctxHistory.strokeStyle = 'rgba(255, 255, 255, 0.15)';
      ctxHistory.strokeRect(padLeft, padTop, chartW, chartH);
    }

    /**
     * Render Canvas 4: Direct Calculator Thermal Profile
     */
    function renderCalcProfilePlot(profileData) {
      if (!profileData || !profileData.waterProfile) return;
      const { width, height } = setupDpiCanvas(UI.calcProfileCanvas, ctxCalcProfile);

      const { waterProfile, surfaceTemp, mixedLayerTemp, bottomTemp, mixedLayerDepth, lakeDepth, iceThickness } = profileData;
      const D = lakeDepth;
      const padLeft = 40;
      const padRight = 15;
      const padTop = 20;
      const padBottom = 25;
      const plotW = width - padLeft - padRight;
      const plotH = height - padTop - padBottom;

      let tMin = -2.0;
      let tMax = 28.0;
      if (surfaceTemp < tMin) tMin = Math.floor(surfaceTemp - 2);
      if (surfaceTemp > tMax) tMax = Math.ceil(surfaceTemp + 2);

      const tempToX = (t) => padLeft + ((t - tMin) / (tMax - tMin)) * plotW;
      const depthToY = (z) => padTop + (z / D) * plotH;

      ctxCalcProfile.fillStyle = '#060912';
      ctxCalcProfile.fillRect(0, 0, width, height);

      ctxCalcProfile.lineWidth = 1;
      ctxCalcProfile.font = '9px ' + getComputedStyle(document.body).getPropertyValue('--font-mono');
      ctxCalcProfile.textAlign = 'center';

      for (let t = Math.ceil(tMin / 5) * 5; t <= tMax; t += 5) {
        const x = tempToX(t);
        const isFourDeg = Math.abs(t - 4.0) < 0.01;

        ctxCalcProfile.strokeStyle = isFourDeg ? 'rgba(56, 189, 248, 0.35)' : 'rgba(255, 255, 255, 0.06)';
        ctxCalcProfile.setLineDash(isFourDeg ? [3, 3] : []);
        ctxCalcProfile.beginPath();
        ctxCalcProfile.moveTo(x, padTop);
        ctxCalcProfile.lineTo(x, padTop + plotH);
        ctxCalcProfile.stroke();

        ctxCalcProfile.fillStyle = isFourDeg ? '#38bdf8' : '#6b7280';
        ctxCalcProfile.fillText(`${t}°`, x, height - padBottom + 12);
      }
      ctxCalcProfile.setLineDash([]);

      ctxCalcProfile.textAlign = 'right';
      const depthInterval = getDepthTickInterval(D);
      for (let z = 0; z <= D; z += depthInterval) {
        const y = depthToY(z);
        ctxCalcProfile.strokeStyle = 'rgba(255, 255, 255, 0.06)';
        ctxCalcProfile.beginPath();
        ctxCalcProfile.moveTo(padLeft, y);
        ctxCalcProfile.lineTo(padLeft + plotW, y);
        ctxCalcProfile.stroke();

        ctxCalcProfile.fillStyle = '#6b7280';
        ctxCalcProfile.fillText(`${z}m`, padLeft - 6, y + 3);
      }
      if (D % depthInterval !== 0 && (D % depthInterval) > (depthInterval * 0.35)) {
        const y = depthToY(D);
        ctxCalcProfile.strokeStyle = 'rgba(255, 255, 255, 0.06)';
        ctxCalcProfile.beginPath();
        ctxCalcProfile.moveTo(padLeft, y);
        ctxCalcProfile.lineTo(padLeft + plotW, y);
        ctxCalcProfile.stroke();
        ctxCalcProfile.fillStyle = '#6b7280';
        ctxCalcProfile.fillText(`${D.toFixed(0)}m`, padLeft - 6, y + 3);
      }

      ctxCalcProfile.strokeStyle = 'rgba(255, 255, 255, 0.15)';
      ctxCalcProfile.strokeRect(padLeft, padTop, plotW, plotH);

      // Profile line
      ctxCalcProfile.save();
      ctxCalcProfile.lineWidth = 2.5;
      const curveGrad = ctxCalcProfile.createLinearGradient(0, padTop, 0, padTop + plotH);
      curveGrad.addColorStop(0, '#f97316');
      curveGrad.addColorStop(0.5, '#06b6d4');
      curveGrad.addColorStop(1, '#3b82f6');
      ctxCalcProfile.strokeStyle = curveGrad;

      ctxCalcProfile.beginPath();
      waterProfile.forEach((pt, idx) => {
        const x = tempToX(pt.temp);
        const y = depthToY(pt.depth);
        if (idx === 0) ctxCalcProfile.moveTo(x, y);
        else ctxCalcProfile.lineTo(x, y);
      });
      ctxCalcProfile.stroke();
      ctxCalcProfile.restore();

      // Ice profile if present
      if (iceThickness > 0.001) {
        const iceTopY = Math.max(padTop - 15, padTop - iceThickness * 100);
        const sfcX = tempToX(surfaceTemp);
        const freezeX = tempToX(0.0);

        ctxCalcProfile.save();
        ctxCalcProfile.lineWidth = 2;
        ctxCalcProfile.strokeStyle = '#a5f3fc';
        ctxCalcProfile.beginPath();
        ctxCalcProfile.moveTo(sfcX, iceTopY);
        ctxCalcProfile.lineTo(freezeX, padTop);
        ctxCalcProfile.stroke();
        ctxCalcProfile.restore();
      }
    }

    return { renderLakeColumn, renderProfilePlot, renderHistoryChart, renderCalcProfilePlot };
  }

  const api = { setupDpiCanvas, createCharts };
  Object.assign(FLake, api);
  if (typeof module !== 'undefined') module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
