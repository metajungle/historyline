// A saved timeline is one JSON document:
//
//   {
//     format: 'history-timeline', version: 1,
//     id, title, description, creator,
//     createdAt, updatedAt,            ISO 8601 timestamps
//     entries: [{ type, title, start, end, region, theme, description, source, article }],
//     view: {
//       groupBy,                       'type' | 'region' | 'theme'
//       lanes: { [groupBy]: { order: [key], hidden: [key] } },
//       start, span,                   the visible period, in fractional years
//     },
//   }
//
// Dates are stored as the app holds them: { year, month, day, circa, present },
// with astronomical years (1 BC = 0). An end of "present" is stored as such and
// becomes the current date when the timeline is opened.
//
// `article` is the title of the Wikipedia article someone chose for the entry,
// '' if they chose none, or null to let the app find one.
//
// Documents are plain data, so they can live anywhere JSON can: the browser,
// a file, a database row or a file in a Git repository.

import { daysInMonth, today } from './dates.js';
import { GROUPINGS, TYPES } from './types.js';

export const FORMAT = 'history-timeline';
export const VERSION = 1;

/** Build a document from the app's state. */
export function toDocument({ meta, items, groupBy, arrangements, view }) {
  return {
    format: FORMAT,
    version: VERSION,
    id: meta.id,
    title: meta.title,
    description: meta.description,
    creator: meta.creator,
    createdAt: meta.createdAt,
    updatedAt: meta.updatedAt,
    entries: items.map(({ type, title, start, end, region, theme, description, source, article }) =>
      ({ type, title, start, end, region, theme, description, source: source ?? null, article: article ?? null })),
    view: {
      groupBy,
      lanes: Object.fromEntries(Object.entries(arrangements).map(([key, { order, hidden }]) =>
        [key, { order: [...order], hidden: [...hidden] }])),
      start: view.start,
      span: view.span,
    },
  };
}

const text = (value) => (typeof value === 'string' ? value : '');

function readDate(value, { allowPresent }) {
  if (!value || typeof value !== 'object') return null;
  if (value.present) return allowPresent ? today() : null;
  const { year, month = null, day = null } = value;
  if (!Number.isInteger(year)) return null;
  if (month !== null && !(Number.isInteger(month) && month >= 1 && month <= 12)) return null;
  if (day !== null && !(month && Number.isInteger(day) && day >= 1 && day <= daysInMonth(year, month))) return null;
  return { year, month, day, circa: !!value.circa, present: false };
}

/**
 * Read a document back into the app's shape: { meta, entries, groupBy,
 * arrangements, view, skipped }. Entries that can't be read are left out and
 * counted in `skipped`, rather than failing the whole timeline.
 */
export function fromDocument(doc) {
  if (!doc || doc.format !== FORMAT) throw new Error('This isn’t a saved timeline.');
  if (doc.version > VERSION) throw new Error('This timeline was saved by a newer version of the app.');

  let skipped = 0;
  const entries = [];
  for (const entry of Array.isArray(doc.entries) ? doc.entries : []) {
    const type = TYPES[entry?.type] ? entry.type : null;
    const start = readDate(entry?.start, { allowPresent: false });
    const end = readDate(entry?.end, { allowPresent: true });
    if (!type || !start || !text(entry.title) || (!end && !TYPES[type].endOptional)) {
      skipped++;
      continue;
    }
    entries.push({
      type, title: text(entry.title), start, end,
      region: text(entry.region), theme: text(entry.theme), description: text(entry.description),
      source: entry.source && typeof entry.source === 'object' ? entry.source : null,
      article: typeof entry.article === 'string' ? entry.article : null,
    });
  }

  const view = doc.view ?? {};
  const arrangements = Object.fromEntries(Object.keys(GROUPINGS).map((key) => {
    const lanes = view.lanes?.[key] ?? {};
    const keys = (list) => (Array.isArray(list) ? list.filter((k) => typeof k === 'string') : []);
    return [key, { order: keys(lanes.order), hidden: new Set(keys(lanes.hidden)) }];
  }));

  return {
    meta: {
      id: text(doc.id) || null,
      title: text(doc.title),
      description: text(doc.description),
      creator: text(doc.creator),
      createdAt: text(doc.createdAt) || null,
      updatedAt: text(doc.updatedAt) || null,
    },
    entries,
    groupBy: GROUPINGS[view.groupBy] ? view.groupBy : 'type',
    arrangements,
    view: Number.isFinite(view.start) && view.span > 0 ? { start: view.start, span: view.span } : null,
    skipped,
  };
}

export function newId() {
  return crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
