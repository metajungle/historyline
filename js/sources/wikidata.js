// Wikidata as a source of entries: search, fetch, and convert to the app's
// own item shape. Nothing here touches the page.
//
// Why Wikidata: browsers may call it directly, and its dates say how precise
// they are (day, month, year, decade...) and which calendar they are in, which
// the app's date model can keep.

import { WIKIMEDIA_HEADERS } from '../config.js';
import { daysInMonth, today } from '../dates.js';

const API = 'https://www.wikidata.org/w/api.php';
const SPARQL = 'https://query.wikidata.org/sparql';

async function get(url, params, signal) {
  const query = new URLSearchParams({ format: 'json', origin: '*', ...params });
  let response;
  try {
    response = await fetch(`${url}?${query}`, { headers: WIKIMEDIA_HEADERS, signal });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new Error('Wikidata couldn’t be reached.');
  }
  if (!response.ok) throw new Error(`Wikidata answered ${response.status}`);
  return response.json();
}

/** Entities whose label or alias matches the text, best first. */
export async function search(text, signal) {
  const data = await get(API, {
    action: 'wbsearchentities', search: text, language: 'en', uselang: 'en', type: 'item', limit: '12',
  }, signal);
  return data.search.map(({ id, label, description }) => ({ id, label, description }));
}

export async function fetchEntities(ids, signal) {
  const data = await get(API, {
    action: 'wbgetentities', ids: ids.join('|'), languages: 'en',
    props: 'labels|descriptions|claims|sitelinks/urls', sitefilter: 'enwiki',
  }, signal);
  return Object.values(data.entities).filter((entity) => !entity.missing);
}

// Continents, named the way the app's regions are. North and South America
// share a lane, as the Americas usually share a history course.
const CONTINENTS = {
  Q46: 'Europe', Q48: 'Asia', Q15: 'Africa', Q49: 'Americas', Q18: 'Americas', Q828: 'Americas',
  Q538: 'Oceania', Q3960: 'Oceania', Q55643: 'Oceania', Q51: 'Antarctica',
};

/** The continent of each country, for entities that only name a country. */
export async function fetchContinents(countryIds, signal) {
  if (!countryIds.length) return new Map();
  const data = await get(SPARQL, {
    query: `SELECT ?c ?k WHERE { VALUES ?c { ${countryIds.map((id) => `wd:${id}`).join(' ')} } ?c wdt:P30 ?k }`,
  }, signal);
  const continents = new Map();
  for (const { c, k } of data.results.bindings) {
    const country = c.value.split('/').pop();
    const name = CONTINENTS[k.value.split('/').pop()];
    if (name && !continents.has(country)) continents.set(country, name);
  }
  return continents;
}

// --- Conversion ------------------------------------------------------------

/** The statements Wikidata ranks best: preferred if there are any, else normal. */
function best(entity, property) {
  const statements = (entity.claims[property] ?? [])
    .filter((s) => s.rank !== 'deprecated' && s.mainsnak.snaktype === 'value');
  const preferred = statements.filter((s) => s.rank === 'preferred');
  return preferred.length ? preferred : statements;
}

const ids = (entity, property) => best(entity, property).map((s) => s.mainsnak.datavalue.value.id);

const CIRCA = 'Q5727902';
const MIN_YEAR = -999_999;
const MAX_YEAR = 9999;

/**
 * Convert a Wikidata time statement to the app's date. Wikidata writes 44 BC
 * as -0044; the app counts astronomically, so that becomes -43. Precision 11
 * is a day, 10 a month, 9 a year; anything coarser is an approximate year.
 */
export function toDate(statement) {
  const { time, precision } = statement.mainsnak.datavalue.value;
  const match = /^([+-])(\d+)-(\d\d)-(\d\d)/.exec(time);
  if (!match) return null;
  const written = +match[2];
  const year = match[1] === '-' ? 1 - written : written;
  if (written === 0 || year < MIN_YEAR || year > MAX_YEAR) return null;
  const month = precision >= 10 && +match[3] ? +match[3] : null;
  let day = precision >= 11 && month && +match[4] ? +match[4] : null;
  if (day > daysInMonth(year, month)) day = null;
  const qualifiers = statement.qualifiers ?? {};
  const circa = precision < 9
    || !!qualifiers.P1319 || !!qualifiers.P1326 // "earliest" or "latest" date given
    || (qualifiers.P1480 ?? []).some((q) => q.datavalue?.value.id === CIRCA);
  return { year, month, day, circa, present: false };
}

const firstDate = (entity, ...properties) => {
  for (const property of properties) {
    for (const statement of best(entity, property)) {
      const date = toDate(statement);
      if (date) return date;
    }
  }
  return null;
};

// Classes whose long-lasting members are epochs rather than events.
const EPOCH_CLASSES = new Set([
  'Q11514315', // historical period
  'Q6428674', // era
  'Q164950', // dynasty
  'Q3024240', // historical country
  'Q48349', // empire
  'Q968159', // art movement
  'Q2198855', // cultural movement
  'Q8432', // civilisation
  'Q465299', // archaeological culture
]);
// Entities that are about words or pages rather than anything in history.
const NOT_HISTORY = new Set([
  'Q4167410', // disambiguation page
  'Q101352', // family name
  'Q202444', // given name
  'Q12308941', // male given name
  'Q11879590', // female given name
  'Q3409032', // unisex given name
  'Q4167836', // category
  'Q11266439', // template
]);
const HUMAN = 'Q5';
const OLDEST_LIVING = 120;

const yearOf = (date) => date.year + ((date.month ?? 1) - 1) / 12;

/**
 * Turn an entity into a candidate entry: { id, type, title, start, end,
 * region, theme, description, source, missing }. `missing` names what
 * Wikidata lacks for the entry to be complete, such as 'an end date'.
 */
export function toCandidate(entity, continents = new Map()) {
  const classes = ids(entity, 'P31');
  const candidate = {
    title: entity.labels.en?.value ?? entity.id,
    description: entity.descriptions.en?.value ?? '',
    region: ids(entity, 'P30').map((id) => CONTINENTS[id]).find(Boolean)
      ?? ids(entity, 'P17').map((id) => continents.get(id)).find(Boolean) ?? '',
    theme: '',
    source: {
      name: 'Wikidata',
      id: entity.id,
      url: `https://www.wikidata.org/wiki/${entity.id}`,
      wikipedia: entity.sitelinks?.enwiki?.url ?? null,
    },
    start: null,
    end: null,
    missing: null,
  };

  const born = firstDate(entity, 'P569');
  if (classes.includes(HUMAN) || born) {
    const died = firstDate(entity, 'P570');
    // Only people are assumed alive; an old racehorse without a death date is not.
    const living = !died && born && classes.includes(HUMAN) && today().year - born.year < OLDEST_LIVING;
    return {
      ...candidate, type: 'person', start: born, end: died ?? (living ? today() : null),
      missing: !born ? 'a birth date' : !died && !living ? 'a death date' : null,
    };
  }

  // A start and an end, or a founding and a dissolution, make a span.
  const start = firstDate(entity, 'P580', 'P571');
  const end = firstDate(entity, 'P582', 'P576');
  if (start && end) {
    const years = yearOf(end) - yearOf(start);
    const sameDay = years === 0 && start.day && start.day === end.day;
    if (sameDay) return { ...candidate, type: 'event', start };
    const epoch = years >= 150 || (years >= 40 && classes.some((c) => EPOCH_CLASSES.has(c)));
    return { ...candidate, type: epoch ? 'epoch' : 'event', start, end };
  }

  const date = firstDate(entity, 'P585', 'P577', 'P1191', 'P619');
  if (date) return { ...candidate, type: 'event', start: date };

  if (start || end) {
    // A start with no end may be ongoing or simply unrecorded: let the person decide.
    return { ...candidate, type: 'event', start, end, missing: start ? 'an end date' : 'a start date' };
  }
  return { ...candidate, type: null, missing: 'a date' };
}

/** The continents needed to place these entities. Empty if the query service fails. */
async function continentsFor(entities, signal) {
  const countries = entities
    .filter((e) => !ids(e, 'P30').some((id) => CONTINENTS[id]))
    .flatMap((e) => ids(e, 'P17'));
  try {
    return await fetchContinents([...new Set(countries)].slice(0, 60), signal);
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    return new Map(); // regions are a nicety; a slow service should not block results
  }
}

const isHistory = (entity) => !ids(entity, 'P31').some((c) => NOT_HISTORY.has(c));

/** The candidate for one entity, or null if it can't be an entry. */
export async function fetchCandidate(id, signal) {
  const [entity] = await fetchEntities([id], signal);
  if (!entity || !isHistory(entity)) return null;
  return toCandidate(entity, await continentsFor([entity], signal));
}

/** What the given properties of an entity point to: [{ property, id }]. */
export async function fetchRelations(id, properties) {
  const [entity] = await fetchEntities([id]);
  if (!entity) return [];
  return properties.flatMap((property) => best(entity, property)
    .filter((statement) => statement.mainsnak.datatype === 'wikibase-item')
    .map((statement) => ({ property, id: statement.mainsnak.datavalue.value.id })));
}

const entityOf = new WeakMap(); // the entity each candidate below was made from

/** Candidates for up to 50 entities. Regions known only by country are left to placeCandidates(). */
export async function fetchCandidates(ids) {
  return (await fetchEntities(ids)).filter(isHistory).map((entity) => {
    const candidate = toCandidate(entity);
    entityOf.set(candidate, entity);
    return candidate;
  });
}

/** Fill in the regions of candidates from fetchCandidates() that don't have one yet. */
export async function placeCandidates(candidates) {
  const unplaced = candidates.filter((candidate) => !candidate.region && entityOf.has(candidate));
  const continents = await continentsFor(unplaced.map((candidate) => entityOf.get(candidate)));
  for (const candidate of unplaced) candidate.region = toCandidate(entityOf.get(candidate), continents).region;
}

/**
 * Search and return candidates: complete ones first, then those missing a
 * date, then undated ones, each in Wikidata's order.
 */
export async function find(text, signal) {
  const hits = await search(text, signal);
  if (!hits.length) return [];
  const entities = await fetchEntities(hits.map((hit) => hit.id), signal);
  const continents = await continentsFor(entities, signal);
  const byId = new Map(entities.map((e) => [e.id, e]));
  const rank = (c) => (!c.missing ? 0 : c.type ? 1 : 2);
  return hits
    .filter((hit) => byId.has(hit.id) && isHistory(byId.get(hit.id)))
    .map((hit) => {
      const candidate = toCandidate(byId.get(hit.id), continents);
      // The search's own description is more often present than the entity's.
      return { ...candidate, description: candidate.description || hit.description || '' };
    })
    .sort((a, b) => rank(a) - rank(b));
}
