/**
 * Text formatting helpers for the FLake web simulator.
 * Classic script (works under file://): attaches its exports to globalThis.FLake and, under
 * Node, to module.exports.
 */
(function (root) {
  'use strict';
  const FLake = root.FLake = root.FLake || {};

  function escapeHtml(str) {
    if (str == null) return '';
    return String(str).replace(/[&<>"']/g, c => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[c]));
  }

  function getClarityInfo(kappa) {
    const k = Math.max(0.01, kappa);
    const secchi = 1.7 / k;
    const euphotic = 4.6 / k;
    let badge = '';
    let badgeClass = '';
    let desc = '';
    let examples = '';

    if (k <= 0.25) {
      badge = 'Ultra-Oligotrophic';
      badgeClass = 'clarity-ultra-clear';
      desc = 'Extremely clear waters with minimal nutrients/plankton. Shortwave solar radiation penetrates deeply into the hypolimnion, creating deep summer thermoclines.';
      examples = 'Lake Superior, Lake Tahoe, Crater Lake, Lake Baikal';
    } else if (k <= 0.50) {
      badge = 'Oligotrophic (Clear)';
      badgeClass = 'clarity-oligotrophic';
      desc = 'High clarity and low productivity. Solar heating is distributed across several meters, delaying rapid surface warming.';
      examples = 'Lake Stechlin, Lake Geneva, Lake Annecy';
    } else if (k <= 0.90) {
      badge = 'Mesotrophic (Moderate)';
      badgeClass = 'clarity-mesotrophic';
      desc = 'Moderate clarity and balanced nutrient levels; standard temperate lake conditions with intermediate light attenuation.';
      examples = 'Lake Müggelsee, Lake Constance / Bodensee';
    } else if (k <= 1.60) {
      badge = 'Eutrophic (Productive)';
      badgeClass = 'clarity-eutrophic';
      desc = 'Nutrient-rich with elevated phytoplankton biomass. High light extinction concentrates heat in the upper 1–2 meters, promoting warm shallow epilimnia.';
      examples = 'Lake Heiligensee, Lake Balaton';
    } else {
      badge = 'Dystrophic / Turbid';
      badgeClass = 'clarity-turbid';
      desc = 'Severe light attenuation from high suspended sediments or humic dissolved organic matter (brown water). Very shallow mixed layers and steep thermal gradients.';
      examples = 'Lake Victoria (inshore), peatland humic lakes';
    }

    const secchiStr = secchi >= 10 ? secchi.toFixed(0) : (secchi >= 1 ? secchi.toFixed(1) : secchi.toFixed(2));
    const euphoticStr = euphotic >= 10 ? euphotic.toFixed(0) : (euphotic >= 1 ? euphotic.toFixed(1) : euphotic.toFixed(2));

    return {
      secchi: secchiStr,
      euphotic: euphoticStr,
      badge,
      badgeClass,
      desc,
      examples
    };
  }

  const api = { escapeHtml, getClarityInfo };
  Object.assign(FLake, api);
  if (typeof module !== 'undefined') module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
