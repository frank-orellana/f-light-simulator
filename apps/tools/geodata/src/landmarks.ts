// Fills the index's landmarks table (db.ts), which build-place puts in place.json.
//   pnpm landmarks wikidata                     peaks, canyons, bridges, towers, dams, parks, lighthouses in the US
//   pnpm landmarks wikidata --country Q183      another country (its Wikidata item)
//   pnpm landmarks wikidata --bbox -71.5,41.5,-69.8,42.6 --kinds mountain,lighthouse --limit 2000
//   pnpm landmarks gnis MA RI                   US place names from USGS GNIS, by state (downloads)
//   pnpm landmarks gnis path/to/DomesticNames_MA.txt   or a file already downloaded (.txt or .zip)
// Importing again replaces each landmark's row (same id), so it is safe to repeat.
import { existsSync, readFileSync } from 'node:fs';
import { unzipSync } from 'fflate';
import { ensureSourcesSeeded, openIndex, upsertSources } from './db.ts';
import { DEFAULT_SOURCES } from './defaultSources.ts';
import { GNIS_SOURCE, gnisStateUrl, landmarksFromGnis } from './landmarks/gnis.ts';
import { upsertLandmarks } from './landmarks/store.ts';
import { landmarksFromSparql, WIKIDATA_ENDPOINT, WIKIDATA_KINDS, WIKIDATA_SOURCE, wikidataQuery, type SparqlResults, type WikidataArea } from './landmarks/wikidata.ts';
import { UA } from './paths.ts';
import { help } from '../../../../scripts/help.ts';

help(import.meta.url);

const [what, ...rest] = process.argv.slice(2);

/** The index, with the source's row there: landmarks refer to it. A row already there is kept as edited. */
function indexWith(source: string) {
  const db = openIndex();
  ensureSourcesSeeded(db, DEFAULT_SOURCES);
  if (!db.prepare('SELECT 1 FROM sources WHERE id = ?').get(source)) {
    upsertSources(db, DEFAULT_SOURCES.filter((s) => s.id === source));
  }
  return db;
}
const option = (name: string) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest[i + 1] : undefined;
};

async function wikidata() {
  const bbox = option('bbox');
  const area: WikidataArea = bbox
    ? { bbox: bbox.split(',').map(Number) as [number, number, number, number] }
    : { country: option('country') ?? 'Q30' };
  const kinds = option('kinds')?.split(',') ?? Object.keys(WIKIDATA_KINDS);
  const limit = Number(option('limit') ?? 5000);
  const db = indexWith(WIKIDATA_SOURCE);
  for (const kind of kinds) {
    const query = wikidataQuery(kind, area, limit);
    const ask = () => fetch(`${WIKIDATA_ENDPOINT}?query=${encodeURIComponent(query)}`, {
      headers: { Accept: 'application/sparql-results+json', 'User-Agent': UA },
    });
    let res = await ask();
    if (res.status === 429) { // too many queries in a row: wait as long as it says, then once more
      const wait = Math.min(Number(res.headers.get('retry-after')) || 60, 300);
      console.log(`${kind}: Wikidata asks to wait ${wait} s`);
      await new Promise((resolve) => setTimeout(resolve, wait * 1000));
      res = await ask();
    }
    if (!res.ok) { console.error(`${kind}: Wikidata answered ${res.status}`); continue; }
    const rows = landmarksFromSparql(kind, (await res.json()) as SparqlResults);
    upsertLandmarks(db, WIKIDATA_SOURCE, rows);
    console.log(`${kind}: ${rows.length} landmarks${rows.length >= limit ? ' (the limit: raise --limit or narrow --bbox)' : ''}`);
  }
  db.close();
}

async function gnis() {
  if (!rest.length) throw new Error('gnis: name states (MA RI) or files');
  const db = indexWith(GNIS_SOURCE);
  for (const arg of rest) {
    let bytes: Uint8Array;
    if (existsSync(arg)) bytes = readFileSync(arg);
    else {
      const res = await fetch(gnisStateUrl(arg.toUpperCase()), { headers: { 'User-Agent': UA } });
      if (!res.ok) { console.error(`${arg}: USGS answered ${res.status}`); continue; }
      bytes = new Uint8Array(await res.arrayBuffer());
    }
    // A zip (PK…): its DomesticNames_*.txt.
    if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
      const files = unzipSync(bytes, { filter: (f) => /DomesticNames_[^/]*\.txt$/i.test(f.name) });
      const text = Object.values(files)[0];
      if (!text) { console.error(`${arg}: no DomesticNames text file in the zip`); continue; }
      bytes = text;
    }
    const rows = landmarksFromGnis(new TextDecoder().decode(bytes));
    upsertLandmarks(db, GNIS_SOURCE, rows);
    console.log(`${arg}: ${rows.length} landmarks`);
  }
  db.close();
}

if (what === 'wikidata') await wikidata();
else if (what === 'gnis') await gnis();
else console.log('pnpm landmarks wikidata [--country Q30 | --bbox w,s,e,n] [--kinds a,b] [--limit n]\npnpm landmarks gnis MA [RI …] | <file.txt|file.zip>');
