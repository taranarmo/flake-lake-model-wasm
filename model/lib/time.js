/**
 * Calendar helpers: month names, leap years, day-of-year labels, hydrological years.
 * Classic script (works under file://): attaches its exports to globalThis.FLake and, under
 * Node, to module.exports.
 */
(function (root) {
  'use strict';
  const FLake = root.FLake = root.FLake || {};

  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  const DAYS_IN_MONTHS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

  function isLeapYear(year) {
    return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  }

  /**
   * "Day N (Mon DD) HH:00" for a day of year. Pass `year` to get leap-year months right;
   * without it a 365-day climatological year is assumed (day 366 is shown as Dec 31).
   */
  function getSimulatedDateString(dayOfYear, hourOfDay, year = null) {
    if (dayOfYear == null || isNaN(dayOfYear)) dayOfYear = 1;
    if (hourOfDay == null || isNaN(hourOfDay)) hourOfDay = 0;
    const leap = year != null && isLeapYear(year);
    const months = leap
      ? DAYS_IN_MONTHS.map((d, i) => (i === 1 ? 29 : d))
      : DAYS_IN_MONTHS;
    let day = Math.max(1, Math.min(leap ? 366 : 365, Math.floor(dayOfYear)));
    let monthIdx = 0;
    for (let i = 0; i < months.length; i++) {
      if (day <= months[i]) {
        monthIdx = i;
        break;
      }
      day -= months[i];
    }
    const h = Math.floor(hourOfDay).toString().padStart(2, '0');
    return `Day ${Math.floor(dayOfYear)} (${MONTHS[monthIdx]} ${day.toString().padStart(2, '0')}) ${h}:00`;
  }

  /**
   * Calculates the date boundaries for the latest complete hydrological year (water year).
   * A hydrological year in the Northern Hemisphere starts October 1st and ends September 30th.
   * If current date is past Oct 5, the hydrological year ending Sep 30 of the current calendar year is complete.
   * Otherwise, the hydrological year ending Sep 30 of the previous calendar year is used.
   */
  function getHydrologicalYearDates(refDate = new Date()) {
    const year = refDate.getUTCFullYear ? refDate.getUTCFullYear() : refDate.getFullYear();
    const month = refDate.getUTCMonth ? refDate.getUTCMonth() : refDate.getMonth(); // 0 = Jan, 9 = Oct
    const date = refDate.getUTCDate ? refDate.getUTCDate() : refDate.getDate();

    let endYear = year;
    if (month < 9 || (month === 9 && date < 5)) {
      endYear = year - 1;
    }
    const startYear = endYear - 1;
    const startD = new Date(Date.UTC(startYear, 9, 1, 0, 0, 0));
    const endD = new Date(Date.UTC(endYear, 8, 30, 23, 59, 59));
    return { startYear, endYear, startD, endD };
  }

  /** First year of the ERA5 reanalysis, and the longest year range the app will request. */
  const ERA5_FIRST_YEAR = 1940;
  const MAX_RANGE_YEARS = 10;

  /**
   * Checks a calendar-year range for a multi-year ERA5 run. Returns an error message, or null
   * when the range is valid (ERA5_FIRST_YEAR..current year, at most MAX_RANGE_YEARS years).
   */
  function validateYearRange(fromYear, toYear, now = new Date()) {
    const current = now.getUTCFullYear();
    if (!Number.isInteger(fromYear) || !Number.isInteger(toYear)) return 'Enter whole years for the range.';
    if (fromYear < ERA5_FIRST_YEAR) return `ERA5 starts in ${ERA5_FIRST_YEAR}.`;
    if (toYear > current) return `The range cannot end after ${current}.`;
    if (toYear < fromYear) return 'The last year must not be before the first year.';
    if (toYear - fromYear + 1 > MAX_RANGE_YEARS) return `At most ${MAX_RANGE_YEARS} years per run.`;
    return null;
  }

  /** UTC dates of Jan 1 of fromYear and Dec 31 of toYear, and the number of days in between. */
  function getYearRangeDates(fromYear, toYear) {
    const startD = new Date(Date.UTC(fromYear, 0, 1));
    const endD = new Date(Date.UTC(toYear, 11, 31));
    const days = Math.round((endD - startD) / 86400000) + 1;
    return { startD, endD, days };
  }

  const api = { MONTHS, DAYS_IN_MONTHS, isLeapYear, getSimulatedDateString, getHydrologicalYearDates, ERA5_FIRST_YEAR, MAX_RANGE_YEARS, validateYearRange, getYearRangeDates };
  Object.assign(FLake, api);
  if (typeof module !== 'undefined') module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
