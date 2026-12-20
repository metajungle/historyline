// Wikipedia as further reading: find the article about an entry, and fetch
// summaries and whole articles. Nothing here touches the page.
//
// Browsers may call these directly, but too many requests in a short time are
// refused, so everything is fetched on demand and kept while the app is open.

import { WIKIMEDIA_HEADERS } from '../config.js';

const SITE = 'https://en.wikipedia.org';
const API = `${SITE}/w/api.php`;
const SUMMARY = `${SITE}/api/rest_v1/page/summary/`;
const HTML = `${SITE}/api/rest_v1/page/html/`;

const pathOf = (title) => encodeURIComponent(title.replace(/ /g, '_'));
export const articleUrl = (title) => `${SITE}/wiki/${pathOf(title)}`;

/** The article title in a link to English Wikipedia, or null. */
export function titleFromUrl(url) {
  try {
    const { origin, pathname } = new URL(url);
    if (origin !== SITE || !pathname.startsWith('/wiki/')) return null;
    return decodeURIComponent(pathname.slice(6)).replace(/_/g, ' ') || null;
  } catch {
    return null;
  }
}

async function request(url, format = 'json') {
  let response;
  try {
    response = await fetch(url, { headers: WIKIMEDIA_HEADERS });
  } catch {
    throw new Error('Wikipedia couldn’t be reached.');
  }
  if (response.status === 400 || response.status === 404) return null; // no such title
  if (response.status === 429) throw new Error('Wikipedia is limiting requests. Wait a moment, then try again.');
  if (!response.ok) throw new Error(`Wikipedia answered ${response.status}.`);
  return response[format]();
}

const query = (params) =>
  request(`${API}?${new URLSearchParams({ format: 'json', formatversion: '2', origin: '*', ...params })}`);

/** Remember what `load` returns for each key. Failures are forgotten, so they can be retried. */
function remember(load) {
  const kept = new Map();
  return (key, ...rest) => {
    if (!kept.has(key)) {
      const result = load(key, ...rest);
      kept.set(key, result);
      result.catch(() => kept.delete(key));
    }
    return kept.get(key);
  };
}

/** { title, description, extract, image, wikidataId, ambiguous }, or null if there is no such article. */
export const fetchSummary = remember(async (title) => {
  const data = await request(SUMMARY + pathOf(title));
  return data && {
    title: data.title,
    description: data.description ?? '',
    extract: data.extract ?? '',
    image: data.thumbnail?.source ?? null,
    wikidataId: data.wikibase_item ?? null,
    ambiguous: data.type === 'disambiguation',
  };
});

/** Articles matching the text, best first: [{ title, description }]. */
export const searchArticles = remember(async (text) => {
  const data = await query({
    action: 'query', generator: 'search', gsrsearch: text, gsrlimit: '8',
    prop: 'description|pageprops', ppprop: 'disambiguation',
  });
  return (data?.query?.pages ?? [])
    .filter((page) => page.pageprops?.disambiguation === undefined)
    .sort((a, b) => a.index - b.index)
    .map(({ title, description = '' }) => ({ title, description }));
});

/** The Wikidata id of each article, as a Map by title. At most 50 titles. Redirects are followed. */
export async function resolveTitles(titles) {
  const data = await query({
    action: 'query', titles: titles.join('|'), redirects: '1', prop: 'pageprops', ppprop: 'wikibase_item',
  });
  const { normalized = [], redirects = [], pages = [] } = data?.query ?? {};
  const leadsTo = new Map([...normalized, ...redirects].map(({ from, to }) => [from, to]));
  const idOf = new Map(pages.map((page) => [page.title, page.pageprops?.wikibase_item]));
  const ids = new Map();
  for (const title of titles) {
    let target = title;
    for (let hops = 0; leadsTo.has(target) && hops < 5; hops++) target = leadsTo.get(target);
    if (idOf.get(target)) ids.set(title, idOf.get(target));
  }
  return ids;
}

/**
 * A whole article: { title, html, wikidataId }, or null. The HTML is not yet
 * safe to show: see clean.js. This is the address Wikimedia asks apps to use
 * for whole articles, as its answers can be cached.
 */
export const fetchArticle = remember(async (title) => {
  const summary = await fetchSummary(title); // also finds where a redirect leads
  const html = summary && await request(HTML + pathOf(summary.title), 'text');
  return html ? { title: summary.title, html, wikidataId: summary.wikidataId } : null;
});

// --- Which article belongs to an entry -------------------------------------
//
// An entry's `article` is the title someone chose for it: '' means there is no
// fitting article, and null that nobody chose, so it is worked out here.

const entryKey = (entry) => JSON.stringify([entry.article ?? null, entry.source?.wikipedia ?? null, entry.title]);
const found = new Map();

const match = remember(async (key, entry) => {
  const settle = (result) => { found.set(key, result); return result; };
  if (entry.article === '') return settle(null);
  const known = entry.article || titleFromUrl(entry.source?.wikipedia);
  if (known) {
    const summary = await fetchSummary(known);
    if (summary) return settle({ ...summary, guess: false });
  }
  const title = entry.title.replace(/’/g, "'").trim();
  const exact = await fetchSummary(title);
  if (exact && !exact.ambiguous) return settle({ ...exact, guess: false });
  const [first] = await searchArticles(title);
  const summary = first && await fetchSummary(first.title);
  return settle(summary ? { ...summary, guess: true } : null);
});

/** The summary of the entry's article, with `guess` true if it was only the closest match. Or null. */
export const articleFor = (entry) => match(entryKey(entry), entry);

/** What articleFor() found, if it already has: undefined while unknown. */
export const knownArticle = (entry) => (entry.article === '' ? null : found.get(entryKey(entry)));
