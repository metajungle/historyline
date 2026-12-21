// Links to a timeline in a given view: #t/<id>?by=theme&from=1610&to=1660&hide=…&sel=…
// The view lives in the link, not in the saved timeline, so sharing one
// changes nothing for anyone else.
//
//   by     how the lanes are arranged: type, region or theme
//   from, to   the years on screen
//   hide   a hidden lane, once for each
//   sel    the selected entry: its Wikidata or other source id, or its title

const round = (year) => String(Math.round(year * 100) / 100);

/** The hash for a timeline, in a view. */
export function linkHash(id, { groupBy, view, hidden = [], selected = null } = {}) {
  const hash = `#t/${encodeURIComponent(id)}`;
  if (!groupBy) return hash;
  const params = new URLSearchParams({ by: groupBy });
  if (view) {
    params.set('from', round(view.start));
    params.set('to', round(view.start + view.span));
  }
  for (const lane of hidden) params.append('hide', lane);
  if (selected) params.set('sel', selected);
  return `${hash}?${params}`;
}

/**
 * Read a hash: { id, view } for a timeline, where view is null for a plain link
 * and otherwise { groupBy, view, hidden, selected }; null for anything else.
 */
export function parseLink(hash) {
  const match = /^#t\/([^?]+)(?:\?(.*))?$/.exec(hash);
  if (!match) return null;
  let id;
  try {
    id = decodeURIComponent(match[1]);
  } catch {
    return null;
  }
  const params = new URLSearchParams(match[2] ?? '');
  if (!params.has('by')) return { id, view: null };
  const from = Number(params.get('from'));
  const to = Number(params.get('to'));
  return {
    id,
    view: {
      groupBy: params.get('by'),
      view: params.has('from') && params.has('to') && Number.isFinite(from) && Number.isFinite(to) && to > from
        ? { start: from, span: to - from } : null,
      hidden: params.getAll('hide'),
      selected: params.get('sel'),
    },
  };
}
