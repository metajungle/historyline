"""Build data/meanwhile.json: who ruled the major realms, and the major wars,
from about 1450 to 1900, from Wikidata. The app's "Meanwhile" list uses it.

Run it from the project folder with `python3 scripts/meanwhile.py`, then look
over the changes before committing them: Wikidata has gaps and mistakes. It
prints the wars whose regions were set by hand in WAR_REGIONS, and those that
got none, so that new ones can be checked. To add
a realm, add a line to REALMS. Its offices are the Wikidata items for the
position its rulers held (P39), such as Q15390704 for "Mughal emperor"; open a
known ruler on wikidata.org to find them.
"""

import json
import re
import sys
import time
import urllib.parse
import urllib.request
from collections import defaultdict
from datetime import date
from pathlib import Path

FROM, TO = 1450, 1900
MIN_LANGUAGES = 30  # a war needs Wikipedia articles in this many languages to count as major
MAX_WAR_YEARS = 100  # longer ones are series of wars, like the Russo-Turkish wars, not one war
OUT = Path(__file__).resolve().parent.parent / 'data' / 'meanwhile.json'
SPARQL = 'https://query.wikidata.org/sparql'
HEADERS = {'User-Agent': 'Historyline/1.0 (https://historyline.net) meanwhile.py',
           'Accept': 'application/sparql-results+json'}

# Wikidata's continents (P30), as the app's regions.
CONTINENTS = {'Q46': 'Europe', 'Q48': 'Asia', 'Q15': 'Africa', 'Q49': 'Americas', 'Q18': 'Americas',
              'Q828': 'Americas', 'Q538': 'Oceania', 'Q55643': 'Oceania', 'Q3960': 'Oceania'}
MIN_SHARE = 0.3  # a war is placed in a continent with at least this share of its places and participants

# Where the fighting took place, for wars whose places and participants in
# Wikidata give the wrong continents, or none. Empires that spanned continents
# skew them: Russia counts as being in the Americas through Alaska, and colonial
# powers make wars in Africa and Asia look European. Checked by hand, main
# theatres first; the first is the region a war gets when it is added.
WAR_REGIONS = {
    'Q631799': ['Europe'],            # Russo-Turkish War (1568–1570), Astrakhan
    'Q430726': ['Europe', 'Americas'],  # Anglo-Spanish War (1585–1604)
    'Q631795': ['Europe'],            # Kalmar War
    'Q656186': ['Europe'],            # The Fronde
    'Q829104': ['Europe'],            # Russo-Turkish War (1686–1700), Azov and Crimea
    'Q1418582': ['Asia'],             # Russo-Persian War (1722–1723)
    'Q54434': ['Americas'],           # War of Jenkins' Ear
    'Q32929': ['Europe', 'Americas', 'Asia'],  # War of the Austrian Succession
    'Q976827': ['Asia'],              # Carnatic wars
    'Q33143': ['Europe', 'Americas', 'Asia'],  # Seven Years' War
    'Q40949': ['Americas', 'Europe'],  # American Revolutionary War
    'Q123210': ['Europe'],            # Russo-Turkish War (1787–1792)
    'Q870196': ['Europe'],            # Russo-Swedish War (1788–1790)
    'Q655480': ['Americas'],          # Quasi-War
    'Q468293': ['Africa'],            # First Barbary War
    'Q78994': ['Europe'],             # Napoleonic Wars
    'Q684324': ['Europe'],            # War of the Fifth Coalition
    'Q179250': ['Europe'],            # French invasion of Russia
    'Q138107': ['Europe'],            # War of the Sixth Coalition
    'Q287942': ['Europe', 'Asia'],    # Russo-Turkish War (1828–1829), Balkans and Caucasus
    'Q462964': ['Europe'],            # November Uprising
    'Q220984': ['Asia'],              # Opium Wars
    'Q129864': ['Asia'],              # Indian Rebellion of 1857
    'Q329203': ['Africa'],            # First Boer War
    'Q1514908': ['Americas'],         # Cuban War of Independence
    'Q422082': ['Asia'],              # Philippine Revolution
    'Q12583': ['Americas', 'Asia'],   # Spanish–American War
}

# (name, region, offices[, first year]). Regions are the app's continents.
# Realms that span continents are placed where their capital was. A first year
# leaves out earlier holders of the same title, such as medieval kings of Italy.
REALMS = [
    ('England and Britain', 'Europe', ['Q18810062', 'Q110324075', 'Q111722535']),
    ('France', 'Europe', ['Q18384454', 'Q3439798', 'Q3439814', 'Q5373953', 'Q191954']),
    ('Spain', 'Europe', ['Q58005590', 'Q3847454']),
    ('Holy Roman Empire and Austria', 'Europe', ['Q181765', 'Q166877']),
    ('Prussia and Germany', 'Europe', ['Q3240735', 'Q501503']),
    ('Russia', 'Europe', ['Q4147018', 'Q12370489', 'Q2618625']),
    ('Sweden', 'Europe', ['Q1268572']),
    ('Italy', 'Europe', ['Q271148'], 1805),
    ('Papacy', 'Europe', ['Q19546']),
    ('Ottoman Empire', 'Europe', ['Q15315411']),
    ('Safavid Persia', 'Asia', ['Q20110796']),
    ('Mughal India', 'Asia', ['Q15390704']),
    ('China', 'Asia', ['Q268218']),
    ('Japan, shogun', 'Asia', ['Q131767']),
    ('Japan, emperor', 'Asia', ['Q208233']),
    ('Korea', 'Asia', ['Q22304810', 'Q23665193']),
    ('Siam', 'Asia', ['Q27330121']),
    ('Ethiopia', 'Africa', ['Q10962705']),
    ('Morocco', 'Africa', ['Q14566713']),
    ('Kongo', 'Africa', ['Q926643']),
    ('Asante', 'Africa', ['Q452581']),
    ('Aztec Empire', 'Americas', ['Q750183']),
    ('Inca Empire', 'Americas', ['Q165948']),
    ('United States', 'Americas', ['Q11696']),
    ('Brazil', 'Americas', ['Q106547235']),
]


def query(text):
    url = f'{SPARQL}?{urllib.parse.urlencode({"query": text})}'
    with urllib.request.urlopen(urllib.request.Request(url, headers=HEADERS), timeout=120) as response:
        rows = json.load(response)['results']['bindings']
    time.sleep(1)  # one request at a time, with a pause, as Wikimedia asks
    return [{key: value['value'].rsplit('/', 1)[-1] for key, value in row.items()} for row in rows]


def year(value):
    """The year of a SPARQL date, or None for anything else, such as "unknown"."""
    match = re.match(r'([+-]?)(\d+)-\d\d-\d\d', value or '')
    return (-1 if match[1] == '-' else 1) * int(match[2]) if match else None


def rulers():
    offices = {office: realm[0] for realm in REALMS for office in realm[2]}
    first = {realm[0]: realm[3] if len(realm) > 3 else FROM for realm in REALMS}
    rows = query(f'''
      SELECT ?office ?person ?title ?start ?end ?died WHERE {{
        VALUES ?office {{ {' '.join(f'wd:{o}' for o in offices)} }}
        ?person p:P39 ?held. ?held ps:P39 ?office; pq:P580 ?start.
        FILTER NOT EXISTS {{ ?held wikibase:rank wikibase:DeprecatedRank }}
        OPTIONAL {{ ?held pq:P582 ?end }}
        OPTIONAL {{ ?person wdt:P570 ?died }}
        ?page schema:about ?person; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?title.
      }}''')
    # One reign per person and realm, from their first start to their last end.
    reigns = {}
    for row in rows:
        start, end = year(row['start']), year(row.get('end')) or year(row.get('died'))
        realm = offices[row['office']]
        if start is None or end is None or end < start or end < first[realm] or start > TO:
            continue
        key = (realm, row['person'])
        known = reigns.get(key)
        reigns[key] = [row['person'], row['title'], min(start, known[2]) if known else start,
                       max(end, known[3]) if known else end]
    by_realm = defaultdict(list)
    for (realm, _), reign in reigns.items():
        by_realm[realm].append(reign)
    return {realm: sorted(found, key=lambda r: (r[2], r[3])) for realm, found in by_realm.items()}


def wars():
    rows = query(f'''
      SELECT ?war ?title ?start ?end ?languages WHERE {{
        ?war wdt:P31/wdt:P279* wd:Q198; wdt:P580 ?start; wdt:P582 ?end; wikibase:sitelinks ?languages.
        FILTER(?languages >= {MIN_LANGUAGES} && ?start >= "{FROM}-01-01"^^xsd:dateTime && ?start <= "{TO}-12-31"^^xsd:dateTime)
        ?page schema:about ?war; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?title.
      }}''')
    found = {}
    for row in rows:
        start, end = year(row['start']), year(row['end'])
        if start is not None and end is not None and 0 <= end - start <= MAX_WAR_YEARS:
            found.setdefault(row['war'], [row['war'], row['title'], start, end, int(row['languages'])])
    for war in found.values():
        war.append([])
    for war, regions in war_regions(list(found)).items():
        found[war][-1] = regions
    return sorted(found.values(), key=lambda w: (w[2], w[3]))


def war_regions(ids):
    """The continents where each war took place, from the continents of its
    places (P276) and its participants (P710), or of their countries. Each item
    is split evenly between its continents, places and participants count
    equally, and a continent needs MIN_SHARE of the whole. WAR_REGIONS wins."""
    items = defaultdict(lambda: defaultdict(set))  # war -> (kind, item) -> regions
    for i in range(0, len(ids), 50):
        values = ' '.join(f'wd:{id}' for id in ids[i:i + 50])
        for row in query(f'''
          SELECT ?war ?kind ?item ?continent WHERE {{
            VALUES ?war {{ {values} }}
            {{ ?war wdt:P276 ?item BIND("place" AS ?kind) }} UNION {{ ?war wdt:P710 ?item BIND("party" AS ?kind) }}
            {{ ?item wdt:P30 ?continent }} UNION {{ FILTER NOT EXISTS {{ ?item wdt:P30 [] }} ?item wdt:P17/wdt:P30 ?continent }}
          }}'''):
            region = CONTINENTS.get(row['continent'])
            if region:
                items[row['war']][(row['kind'], row['item'])].add(region)
    found = {}
    for war in ids:
        share = defaultdict(float)
        for kind in ('place', 'party'):
            some = [regions for (k, _), regions in items[war].items() if k == kind]
            for regions in some:
                for region in regions:
                    share[region] += 1 / len(regions) / len(some)
        total = sum(share.values())
        found[war] = WAR_REGIONS.get(war) or sorted(
            (r for r, v in share.items() if total and v / total >= MIN_SHARE), key=lambda r: -share[r])
    return found


def report(realms):
    """Point out what to check: realms without rulers, and stretches without one."""
    for name, *_ in REALMS:
        reigns = realms.get(name, [])
        if not reigns:
            print(f'  {name}: no rulers found', file=sys.stderr)
            continue
        gaps, last = [], reigns[0][3]
        for _, _, start, end in reigns[1:]:
            if start > last + 2:
                gaps.append(f'{last}–{start}')
            last = max(last, end)
        print(f'  {name}: {len(reigns)} rulers, {reigns[0][2]}–{last}'
              + (f'; gaps {", ".join(gaps)}' if gaps else ''), file=sys.stderr)


def main():
    realms = rulers()
    report(realms)
    found_wars = wars()
    print(f'  {len(found_wars)} wars', file=sys.stderr)
    for war in found_wars:
        if war[0] in WAR_REGIONS or not war[-1]:
            print(f'  {war[1]}: {", ".join(war[-1]) or "no region"}{" (by hand)" if war[0] in WAR_REGIONS else ""}',
                  file=sys.stderr)
    # One ruler or war per line, so that changes are easy to review.
    lines = [f'{{"generated": "{date.today()}", "from": {FROM}, "to": {TO},', '"realms": [']
    for i, (name, region, *_) in enumerate(REALMS):
        reigns = ',\n    '.join(json.dumps(r, ensure_ascii=False) for r in realms.get(name, []))
        comma = ',' if i < len(REALMS) - 1 else ''
        lines.append(f'  {{"name": {json.dumps(name)}, "region": {json.dumps(region)}, "rulers": [\n    {reigns}]}}{comma}')
    lines += ['],', '"wars": [', ',\n'.join('  ' + json.dumps(w, ensure_ascii=False) for w in found_wars), ']}']
    OUT.write_text('\n'.join(lines) + '\n', encoding='utf-8')
    print(f'Wrote {OUT}', file=sys.stderr)


if __name__ == '__main__':
    main()
