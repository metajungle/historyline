// What an entry is connected to: the things its Wikipedia article links to
// most, and the relations Wikidata records. Only things with dates count, as
// the others can't be put on a timeline. Nothing here touches the page.

import { articleLinks } from './clean.js';
import { itemRange } from './items.js';
import { fetchCandidates, fetchRelations, placeCandidates } from './sources/wikidata.js';
import { fetchArticle, resolveTitles, titleFromUrl } from './sources/wikipedia.js';

const LINKS = 100; // how many of the article's links to look into
const BATCH = 50; // the most that Wikipedia and Wikidata look up at once
const PAGE = 8;

// Wikidata's properties, as what the other thing is to the entry. `weight` is
// how much the relation says: one of many battles in a war says less than its
// successor.
const RELATIONS = {
  P361: ['Includes this', 3], P155: ['Came before', 3], P156: ['Came after', 3],
  P1365: ['Came before', 3], P1366: ['Came after', 3], P828: ['A cause', 3], P1542: ['A result', 3],
  P793: ['Key event', 3], P737: ['An influence', 3], P1066: ['Teacher', 3], P802: ['Student', 2],
  P22: ['Father', 2], P25: ['Mother', 2], P26: ['Spouse', 2], P40: ['Child', 1.5], P3373: ['Sibling', 1.5],
  P112: ['Founder', 3], P800: ['Notable work', 2], P1344: ['Took part in this', 2], P607: ['Fought in this', 2],
  P710: ['Took part', 1], P527: ['Part of this', 1],
};

/** How strongly to suggest a candidate for an entry. Higher is better. */
export function score(candidate, entry, { mentions = 0, lead = false, weight = 0 }) {
  const [start, end] = itemRange(entry);
  const [from, to] = itemRange(candidate);
  const gap = Math.max(from - end, start - to, 0);
  // States and the like that far outlast the entry are background, not news.
  const background = to - from > Math.max(150, 3 * (end - start)) ? 3 : 0;
  return weight + Math.log2(1 + mentions) + (lead ? 1 : 0)
    + (gap === 0 ? 1.5 : gap < 50 ? 0.5 : gap < 150 ? -0.5 : -2) - background;
}

/**
 * Look for things related to an entry, given the title of its article. Returns
 * a function that gives the next few each time, as [{ candidate, title, reason }],
 * and none when there are no more. `skip(candidate)` leaves some out.
 */
export async function findRelated(entry, articleTitle, skip) {
  const article = await fetchArticle(articleTitle);
  if (!article) return async () => [];
  const links = articleLinks(article.html)
    .map((link, i) => ({ ...link, rank: Math.log2(1 + link.mentions) + (link.lead ? 1 : 0) - i / 1000 }))
    .sort((a, b) => b.rank - a.rank)
    .slice(0, LINKS);

  // Everything known about each thing, by its Wikidata id.
  const known = new Map();
  const about = (id) => {
    if (!known.has(id)) known.set(id, { id, mentions: 0, lead: false, weight: 0, label: '' });
    return known.get(id);
  };
  const relations = article.wikidataId ? await fetchRelations(article.wikidataId, Object.keys(RELATIONS)) : [];
  for (const { property, id } of relations) {
    const [label, weight] = RELATIONS[property];
    const thing = about(id);
    if (weight > thing.weight) Object.assign(thing, { label, weight });
  }
  for (let i = 0; i < links.length; i += BATCH) {
    const batch = links.slice(i, i + BATCH);
    const ids = await resolveTitles(batch.map((link) => link.title));
    for (const { title, mentions, lead } of batch) {
      if (!ids.has(title)) continue;
      const thing = about(ids.get(title));
      thing.mentions += mentions; // the same article can be linked under several names
      thing.lead ||= lead;
    }
  }
  known.delete(article.wikidataId);

  const promise = (thing) => thing.weight + Math.log2(1 + thing.mentions) + (thing.lead ? 1 : 0);
  const queue = [...known.values()].sort((a, b) => promise(b) - promise(a));
  let ready = [];

  return async function next() {
    const wanted = () => ready.filter(({ candidate }) => !skip(candidate));
    while (queue.length && wanted().length < PAGE) {
      const batch = queue.slice(0, BATCH);
      const found = await fetchCandidates(batch.map((thing) => thing.id));
      queue.splice(0, BATCH); // only now, so that a failed request can be tried again
      for (const candidate of found) {
        const thing = known.get(candidate.source.id);
        const title = titleFromUrl(candidate.source.wikipedia);
        if (!thing || !title || candidate.missing) continue;
        const reason = thing.label
          || (thing.mentions > 1 ? `Mentioned ${thing.mentions} times` : 'Mentioned in the article');
        ready.push({ candidate, title, reason, score: score(candidate, entry, thing) });
      }
      ready.sort((a, b) => b.score - a.score);
    }
    ready = wanted();
    const page = ready.splice(0, PAGE);
    // Regions come from a slower service, so they are filled in when they arrive.
    placeCandidates(page.map((row) => row.candidate));
    return page;
  };
}
