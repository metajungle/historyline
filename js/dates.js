// Historic dates.
//
// A date is { year, month, day, circa, present }. `month` and `day` are null
// when unknown, so "1453" stays a whole year instead of becoming 1 January.
// `year` is astronomical: AD 1 = 1, 1 BC = 0, 2 BC = -1. That keeps arithmetic
// right across the BC/AD boundary, where the calendar has no year zero.
//
// A position on the time axis is a fractional astronomical year. Dates are
// placed as written; Julian dates are not converted to Gregorian.

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];

const MAX_BC = 1_000_000;
const MAX_AD = 9999;

const isLeap = (y) => y < 1582
  ? y % 4 === 0
  : (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

const daysInYear = (y) => (isLeap(y) ? 366 : 365);

export const daysInMonth = (y, m) =>
  m === 2 ? (isLeap(y) ? 29 : 28) : [4, 6, 9, 11].includes(m) ? 30 : 31;

function dayOfYear(y, m, d) {
  let n = d - 1;
  for (let i = 1; i < m; i++) n += daysInMonth(y, i);
  return n;
}

/** Axis position of the start of a calendar day. */
export const position = (y, m = 1, d = 1) => y + dayOfYear(y, m, d) / daysInYear(y);

/** The calendar day containing an axis position. */
export function dateAt(pos) {
  const year = Math.floor(pos);
  // The epsilon absorbs rounding, so position() -> dateAt() gives the same day.
  let n = Math.min(Math.floor((pos - year) * daysInYear(year) + 1e-4), daysInYear(year) - 1);
  let month = 1;
  while (n >= daysInMonth(year, month)) n -= daysInMonth(year, month++);
  return { year, month, day: n + 1, circa: false, present: false };
}

/** The stretch of time [from, to) a date covers: a day, a month or a year. */
export function dateRange({ year, month, day }) {
  if (!month) return [year, year + 1];
  if (!day) return [position(year, month), month === 12 ? year + 1 : position(year, month + 1)];
  const from = position(year, month, day);
  return [from, from + 1 / daysInYear(year)];
}

export function today() {
  const now = new Date();
  return {
    year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate(),
    circa: false, present: true,
  };
}

export function formatYear(year, { ad = false } = {}) {
  if (year <= 0) return `${1 - year} BC`;
  return ad || year < 100 ? `AD ${year}` : String(year);
}

export function formatDate({ year, month, day, circa, present }) {
  if (present) return 'present';
  const parts = [day, month && MONTHS[month - 1], formatYear(year)].filter(Boolean);
  return (circa ? 'c. ' : '') + parts.join(' ');
}

const fail = (error) => ({ error });

/** Parse what someone typed. Returns { date } or { error }. */
export function parseDate(input, { allowPresent = false } = {}) {
  let text = input.trim();
  if (!text) return fail('Enter a date.');

  if (/^(present|now|today|ongoing)$/i.test(text)) {
    return allowPresent ? { date: today() } : fail('Only an end date can be “present”.');
  }

  const strip = (pattern) => {
    const next = text.replace(pattern, '').trim();
    const found = next !== text;
    text = next;
    return found;
  };

  const circa = strip(/^(circa|about|around|ca\.?|c\.?|~)\s*(?=[\da-z])/i);
  const bc = strip(/\s*(?<![a-z])(b\.?c\.?e?\.?)$/i);
  if (!bc) strip(/(\s*(?<![a-z])(a\.?d\.?|c\.?e\.?)$)|(^a\.?d\.?\s*(?=\d))/i);

  if (/^-\d/.test(text)) return fail('Write years before AD 1 like “44 BC”.');
  if (/^\d+\/\d+/.test(text)) return fail('Spell out the month, like “4 July 1776”.');
  if (/^\d{3,}\s*(–|—|-|to)\s*\d{3,}$/.test(text)) {
    return fail('Enter one date here. Events and epochs have separate start and end fields.');
  }

  let year, month = null, day = null;
  const iso = text.match(/^(\d{1,7})-(\d{1,2})(?:-(\d{1,2}))?$/);
  if (iso) {
    year = +iso[1];
    month = +iso[2];
    day = iso[3] === undefined ? null : +iso[3];
    if (month < 1 || month > 12) return fail(`There is no month ${month}.`);
  } else {
    const tokens = text
      .replace(/(\d),(\d{3})\b/g, '$1$2')
      .replace(/(\d)(st|nd|rd|th)\b/gi, '$1')
      .replace(/[,.]/g, ' ')
      .trim().split(/\s+/)
      .map((t) => {
        if (/^\d+$/.test(t)) return +t;
        if (!/^[a-z]{3,}$/i.test(t)) return null;
        const name = t.toLowerCase() === 'sept' ? 'sep' : t.toLowerCase();
        const i = MONTHS.findIndex((m) => m.toLowerCase().startsWith(name));
        return i < 0 ? null : { month: i + 1 };
      });
    const shape = tokens.map((t) => (t === null ? '?' : typeof t === 'number' ? 'n' : 'm')).join('');
    if (shape === 'n') [year] = tokens;
    else if (shape === 'mn') [{ month }, year] = tokens;
    else if (shape === 'nmn') [day, { month }, year] = tokens;
    else if (shape === 'mnn') [{ month }, day, year] = tokens;
    else return fail('Try “14 July 1789”, “May 1453”, “44 BC” or “c. 1350”.');
  }

  if (year === 0) return fail('There is no year 0: 1 BC is followed by AD 1.');
  if (bc && year > MAX_BC) return fail('The timeline starts at 1,000,000 BC.');
  if (!bc && year > MAX_AD) return fail(`The timeline ends at AD ${MAX_AD}.`);
  if (bc) year = 1 - year;
  if (day !== null && (day < 1 || day > daysInMonth(year, month))) {
    return fail(`${MONTHS[month - 1]} ${formatYear(year)} has no day ${day}.`);
  }
  return { date: { year, month, day, circa, present: false } };
}

const plural = (n, unit) => `${n.toLocaleString('en')} ${unit}${n === 1 ? '' : 's'}`;

/**
 * How far apart two dates are, no more precisely than the vaguer one allows.
 * `n` is 0 when they can't be told apart; `text` is then "the same year" etc.
 */
export function gapBetween(a, b) {
  const about = a.circa || b.circa ? 'about ' : '';
  const result = (n, unit) => ({ n, text: n ? about + plural(n, unit) : `the same ${unit}` });

  if (!a.month || !b.month) return result(Math.abs(a.year - b.year), 'year');

  const [first, last] = dateRange(a)[0] <= dateRange(b)[0] ? [a, b] : [b, a];
  let months = (last.year - first.year) * 12 + last.month - first.month;
  const exact = first.day && last.day;
  if (exact && last.day < first.day) months--; // count completed months only
  if (months >= 24) return result(Math.floor(months / 12), 'year');
  if (exact && months < 2) {
    let days = dayOfYear(last.year, last.month, last.day) - dayOfYear(first.year, first.month, first.day);
    if (last.year !== first.year) days += daysInYear(first.year);
    return result(days, 'day');
  }
  return result(months, 'month');
}
