// Indexes which imagery sources cover each airport (imageryCoverage.ts) and shows them.
//   pnpm imagery-coverage            rebuild the airport_imagery table, print a summary
//   pnpm imagery-coverage KGHG GHG   also list those airports' sources, recommended and sharpest first
// Run it again after the sources or the airports change (pnpm seed, pnpm airports).
import { openIndex } from './db.ts';
import { imageryForAirport, indexImageryCoverage } from './imageryCoverage.ts';
import { help } from '../../../../scripts/help.ts';

help(import.meta.url);

const db = openIndex();
const written = indexImageryCoverage(db);
const { airports } = db.prepare('SELECT count(DISTINCT site_no) AS airports FROM airport_imagery').get() as { airports: number };
console.log(`${written} airport-source pairs, ${airports} airports covered by a regional imagery source.`);

for (const code of process.argv.slice(2)) {
  const site = db.prepare('SELECT site_no, id, icao, name FROM airports WHERE id = ? OR icao = ? LIMIT 1')
    .get(code.toUpperCase(), code.toUpperCase()) as { site_no: string; id: string; icao: string | null; name: string } | undefined;
  if (!site) { console.log(`${code}: no such airport in the index`); continue; }
  const list = imageryForAirport(db, site.site_no);
  console.log(`\n${site.icao ?? site.id} ${site.name}: ${list.length} regional source(s)`);
  for (const s of list) {
    const res = s.resolution_m >= 9999 ? '?' : `${s.resolution_m} m`;
    console.log(`  ${s.recommended ? '*' : ' '} ${s.source.padEnd(40)} ${res.padStart(8)}  z${s.max_zoom}`);
  }
}
db.close();
