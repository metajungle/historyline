// Counts how often saved timelines are opened, for the statistics in
// Supabase (see supabase/schema.sql). Each browser counts a timeline at most
// once a day, and never one it created.

import { store } from './store/index.js';

const SEEN = 'history:viewed';

/**
 * Whether a view of `id` on `day` (YYYY-MM-DD) should be counted, given the
 * days timelines were last counted on, and those days updated. Entries from
 * earlier days are dropped, so the list stays short.
 */
export function countView(seen, id, day) {
  const kept = Object.fromEntries(Object.entries(seen ?? {}).filter(([, last]) => last === day));
  if (kept[id]) return { count: false, seen: kept };
  return { count: true, seen: { ...kept, [id]: day } };
}

/** Counts one view of a timeline just opened, unless it shouldn't be. */
export function recordView(doc) {
  if (!doc?.id || doc.editable || !store.recordView) return;
  let seen = {};
  try {
    seen = JSON.parse(localStorage.getItem(SEEN)) ?? {};
  } catch {
    // Unreadable: start over.
  }
  const day = new Date().toISOString().slice(0, 10);
  const result = countView(seen, doc.id, day);
  if (!result.count) return;
  try {
    localStorage.setItem(SEEN, JSON.stringify(result.seen));
  } catch {
    // Storage full or blocked: count anyway.
  }
  store.recordView(doc.id);
}
