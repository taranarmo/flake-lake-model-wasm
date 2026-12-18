/**
 * Shareable links: encodes the forcing mode and its inputs into the page's query string and
 * reads them back, validating every value so a hand-edited URL cannot inject odd input.
 *
 *   ?mode=api&lat=52.43&lon=13.63&period=pastYear&depth=4.9&kappa=1.2&run=1
 *   ?mode=api&lat=61.7&lon=34.4&period=years&from=2015&to=2020&run=1
 *   ?mode=curated&lake=stechlin&run=1
 *   ?mode=perpetual&lake=custom_coords&lat=61.7&lon=34.4&run=1
 *
 * Classic script (works under file://): attaches its exports to globalThis.FLake and, under
 * Node, to module.exports.
 */
(function (root) {
  'use strict';
  const FLake = root.FLake = root.FLake || {};

  const MODES = ['api', 'curated', 'perpetual', 'custom', 'manual'];
  const KEY_PATTERN = /^[a-z0-9_]{1,40}$/;

  function finiteIn(value, min, max) {
    const n = parseFloat(value);
    return Number.isFinite(n) && n >= min && n <= max ? n : null;
  }

  /**
   * Builds a query string ("mode=...&...") from link parameters; null/undefined values are left
   * out and numbers are rounded to a sensible precision.
   */
  function buildPermalinkQuery(params) {
    const q = new URLSearchParams();
    const round = { lat: 4, lon: 4, depth: 2, kappa: 3 };
    for (const [key, value] of Object.entries(params)) {
      if (value == null || value === '' || value === false) continue;
      if (key === 'run') { q.set('run', '1'); continue; }
      if (key in round) {
        const n = parseFloat(value);
        if (Number.isFinite(n)) q.set(key, String(parseFloat(n.toFixed(round[key]))));
        continue;
      }
      q.set(key, String(value));
    }
    return q.toString();
  }

  /**
   * Parses and validates link parameters from a query string. Unknown or invalid values are
   * dropped. Returns null when the query has no valid `mode`.
   * @param {string} search - location.search (with or without the leading "?")
   * @param {Object} [allowed] - { lakes: [...], perpetualLakes: [...], periods: [...] } whitelists
   */
  function parsePermalink(search, allowed = {}) {
    const q = new URLSearchParams(search || '');
    const mode = q.get('mode');
    if (!MODES.includes(mode)) return null;

    const link = { mode, run: q.get('run') === '1' };
    const lat = finiteIn(q.get('lat'), -90, 90);
    const lon = finiteIn(q.get('lon'), -180, 180);
    if (lat != null && lon != null) { link.lat = lat; link.lon = lon; }
    const depth = finiteIn(q.get('depth'), 0.5, 2500);
    if (depth != null) link.depth = depth;
    const kappa = finiteIn(q.get('kappa'), 0.05, 10);
    if (kappa != null) link.kappa = kappa;

    const period = q.get('period');
    if (period && (!allowed.periods || allowed.periods.includes(period))) link.period = period;
    // Multi-year ERA5 range (period=years); range rules are checked again by validateYearRange
    const fromYear = finiteIn(q.get('from'), 1900, 2200);
    const toYear = finiteIn(q.get('to'), 1900, 2200);
    if (fromYear != null && toYear != null) {
      link.from = Math.floor(fromYear);
      link.to = Math.floor(toYear);
    }

    const lake = q.get('lake');
    if (lake) {
      const list = mode === 'perpetual' ? allowed.perpetualLakes : allowed.lakes;
      if (KEY_PATTERN.test(lake) && (!list || list.includes(lake))) link.lake = lake;
      else link.run = false; // never auto-run something other than what the link asked for
    }
    return link;
  }

  const api = { buildPermalinkQuery, parsePermalink };
  Object.assign(FLake, api);
  if (typeof module !== 'undefined') module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
