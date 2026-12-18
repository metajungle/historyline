import { dateRange, formatDate, gapBetween } from './dates.js';
import { GROUPINGS, TYPES } from './types.js';

// An item is { id, type, title, start, end, region, theme, description }. `end`
// is null for single-date types; region and theme may be ''. Items are plain data, so a set can be saved as JSON later.

/** The stretch of the axis [from, to) an item covers. */
export function itemRange(item) {
  const [from, to] = dateRange(item.start);
  return item.end ? [from, dateRange(item.end)[1]] : [from, to];
}

/** An entry with no end date is a single point in time. */
export const isPoint = (item) => !item.end;

export function formatItemDates(item) {
  return item.end ? `${formatDate(item.start)} – ${formatDate(item.end)}` : formatDate(item.start);
}

/**
 * Sort items into lanes by type, region or theme: [{ key, label, items }].
 * Lanes listed in `order` come first, in that order. The rest follow by name,
 * with items that have no region or theme in a last lane. Within a lane, items
 * are ordered by type and then by time.
 */
export function groupItems(items, groupBy, order = []) {
  const types = Object.keys(TYPES);
  const groups = new Map();
  for (const item of items) {
    const key = item[groupBy];
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  const byDefault = groupBy === 'type'
    ? (a, b) => types.indexOf(a) - types.indexOf(b)
    : (a, b) => !a - !b || a.localeCompare(b);
  const rank = (key) => (order.includes(key) ? order.indexOf(key) : order.length);
  const compare = (a, b) => rank(a) - rank(b) || byDefault(a, b);
  return [...groups.keys()].sort(compare).map((key) => ({
    key,
    label: groupBy === 'type' ? TYPES[key].plural : key || GROUPINGS[groupBy].none,
    items: groups.get(key).sort((a, b) => {
      const [a0, a1] = itemRange(a), [b0, b1] = itemRange(b);
      return types.indexOf(a.type) - types.indexOf(b.type) || a0 - b0 || b1 - a1;
    }),
  }));
}

/** Move a lane one step up (-1) or down (1), stepping over hidden lanes. */
export function moveLane(keys, hidden, key, step) {
  const visible = keys.filter((k) => !hidden.has(k));
  const neighbour = visible[visible.indexOf(key) + step];
  if (neighbour === undefined) return keys;
  const next = keys.filter((k) => k !== key);
  next.splice(next.indexOf(neighbour) + (step > 0 ? 1 : 0), 0, key);
  return next;
}

export const overlaps = ([a0, a1], [b0, b1]) => a0 < b1 && b0 < a1;

/** "began 12 years earlier", "3 years in", "ended the same year"... */
function phrase(verb, from, to, direction) {
  const gap = gapBetween(from, to);
  return [verb, gap.text, gap.n ? direction : ''].filter(Boolean).join(' ');
}

/** Where every other item sits in time, relative to `item`. */
export function relate(item, items, nearest = 3) {
  const range = itemRange(item);
  const during = [], before = [], after = [];

  for (const other of items) {
    if (other.id === item.id) continue;
    const r = itemRange(other);
    const { began, ended } = isPoint(other) ? { began: '', ended: '' } : TYPES[other.type];
    if (overlaps(range, r)) {
      const earlier = r[0] < range[0];
      const direction = earlier ? 'earlier' : item.end ? TYPES[item.type].into : 'later';
      during.push({ item: other, at: r[0], text: phrase(began, other.start, item.start, direction) });
    } else if (r[1] <= range[0]) {
      before.push({ item: other, at: r[1], text: phrase(ended, other.end ?? other.start, item.start, 'earlier') });
    } else {
      after.push({ item: other, at: r[0], text: phrase(began, other.start, item.end ?? item.start, 'later') });
    }
  }
  const byTime = (a, b) => a.at - b.at;
  return {
    during: during.sort(byTime),
    before: before.sort(byTime).slice(-nearest),
    after: after.sort(byTime).slice(0, nearest),
  };
}
