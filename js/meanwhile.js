// "Meanwhile": who ruled some of the world's major realms, and which major wars
// were fought, to give a timeline its wider setting. The list is
// data/meanwhile.json, made by scripts/meanwhile.py from Wikidata, and is
// loaded when first needed.

export const REGIONS = ['Europe', 'Asia', 'Africa', 'Americas', 'Oceania'];

let loading = null;

export function loadMeanwhile() {
  loading ??= fetch(new URL('../data/meanwhile.json', import.meta.url))
    .then((response) => {
      if (!response.ok) throw new Error();
      return response.json();
    })
    .catch(() => {
      loading = null; // so that it can be tried again
      throw new Error('The list couldn’t be loaded.');
    });
  return loading;
}

/** Lower case, without accents, so that "mughal" finds "Mughal" and "ogimachi" finds "Ōgimachi". */
const fold = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/**
 * Rulers and wars, filtered. Records are { id, title, start, end, region, realm?, regions? },
 * their years inclusive. A war's regions are where it was fought, main ones
 * first; its region, the one it gets when added, is the first of them.
 *
 *   range     [from, to) in fractional years, as itemRange() gives them; null for any time
 *   text      words that must all appear in the title or the realm's name
 *   regions   the regions to include; wars without a region are always included
 *   rulers, wars   whether to include each
 *
 * Returns { realms: [{ name, region, rulers }], wars }, realms by region and
 * everything in order of time.
 */
export function filterMeanwhile(data, { range = null, text = '', regions = REGIONS, rulers = true, wars = true }) {
  const words = fold(text).split(/\s+/).filter(Boolean);
  const matches = (...names) => words.every((word) => names.some((name) => fold(name).includes(word)));
  const during = (record) => !range || (record.start < range[1] && record.end + 1 > range[0]);
  const realms = !rulers ? [] : REGIONS.filter((region) => regions.includes(region)).flatMap((region) =>
    data.realms
      .filter((realm) => realm.region === region)
      .map((realm) => ({
        name: realm.name,
        region,
        rulers: realm.rulers
          .map(([id, title, start, end]) => ({ id, title, start, end, region, realm: realm.name }))
          .filter((ruler) => during(ruler) && matches(ruler.title, realm.name)),
      }))
      .filter((realm) => realm.rulers.length));
  return {
    realms,
    wars: !wars ? [] : data.wars
      .map(([id, title, start, end, languages, places = []]) => ({ id, title, start, end, languages, regions: places, region: places[0] ?? '' }))
      .filter((war) => during(war) && matches(war.title)
        && (!war.regions.length || war.regions.some((region) => regions.includes(region)))),
  };
}
