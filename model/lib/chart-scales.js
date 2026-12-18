/**
 * Axis scaling helpers shared by the lake-column and history charts.
 * Classic script (works under file://): attaches its exports to globalThis.FLake and, under
 * Node, to module.exports.
 */
(function (root) {
  'use strict';
  const FLake = root.FLake = root.FLake || {};

  function getDepthTickInterval(D) {
    if (D <= 8) return 1;
    if (D <= 15) return 2;
    if (D <= 35) return 5;
    if (D <= 80) return 10;
    if (D <= 200) return 25;
    if (D <= 500) return 50;
    if (D <= 1000) return 100;
    return 200;
  }

  /**
   * Determine scale ceiling and tick values for the secondary ice thickness axis.
   * Keeps ticks round, legible, and formatted in centimeters.
   */
  function getIceAxisScale(maxIceM) {
    let maxM = 0.5; // default 50cm scale if no ice
    if (maxIceM != null && maxIceM > 0.001) {
      if (maxIceM <= 0.20) maxM = 0.20;
      else if (maxIceM <= 0.40) maxM = 0.40;
      else if (maxIceM <= 0.60) maxM = 0.60;
      else if (maxIceM <= 1.00) maxM = 1.00;
      else if (maxIceM <= 1.50) maxM = 1.50;
      else if (maxIceM <= 2.00) maxM = 2.00;
      else maxM = Math.ceil(maxIceM * 2) / 2;
    }
    const ticksCm = [0, Math.round((maxM / 2) * 100), Math.round(maxM * 100)];
    return { maxM, ticksCm };
  }

  const api = { getDepthTickInterval, getIceAxisScale };
  Object.assign(FLake, api);
  if (typeof module !== 'undefined') module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
