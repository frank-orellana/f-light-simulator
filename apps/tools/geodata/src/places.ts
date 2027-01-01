// Searches the SQLite index (FAA airports, runways, and downloaded tile assets).
//   pnpm places GHG                 an airport by FAA or ICAO id
//   pnpm places marshfield          by name or city
//   pnpm places 42.1 -70.67 30      within 30 km of a point (default 20)
import { openIndex } from './db.ts';
import { help } from '../../../../scripts/help.ts';

help(import.meta.url);

interface Airport {
  site_no: string;
  id: string;
  icao: string | null;
  name: string;
  type: string;
  use: string;
  city: string;
  state: string;
  lat: number;
  lon: number;
  elevation_ft: number | null;
}

const db = openIndex();
const args = process.argv.slice(2);
const KM_PER_DEG = 111.32;
let found: Airport[];

if (args.length >= 2 && args.every((a) => !Number.isNaN(Number(a)))) {
  const [lat, lon, km = 20] = args.map(Number);
  const dLat = km / KM_PER_DEG;
  const dLon = km / (KM_PER_DEG * Math.cos((lat * Math.PI) / 180));
  found = (
    db
      .prepare(
        `SELECT a.* FROM airports a JOIN airports_area r ON a.rowid = r.rowid
         WHERE r.min_lon >= ? AND r.max_lon <= ? AND r.min_lat >= ? AND r.max_lat <= ?`,
      )
      .all(lon - dLon, lon + dLon, lat - dLat, lat + dLat) as unknown as Airport[]
  ).filter(
    (a) =>
      Math.hypot((a.lat - lat) * KM_PER_DEG, (a.lon - lon) * KM_PER_DEG * Math.cos((lat * Math.PI) / 180)) <= km,
  );
} else {
  const q = args.join(' ').toUpperCase();
  found = db
    .prepare(
      `SELECT * FROM airports WHERE id = ? OR icao = ? OR name LIKE ? OR city LIKE ?
       ORDER BY (id = ? OR icao = ?) DESC, name LIMIT 50`,
    )
    .all(q, q, `%${q}%`, `%${q}%`, q, q) as unknown as Airport[];
}

const runways = db.prepare('SELECT id, length_ft, width_ft, surface FROM runways WHERE site_no = ?');
const assets = db.prepare('SELECT source, what, status, bytes, path FROM assets WHERE place = ? OR place = ?');

for (const a of found) {
  const r = (runways.all(a.site_no) as { id: string; length_ft: number; width_ft: number; surface: string }[])
    .map((w) => `${w.id} ${w.length_ft}x${w.width_ft} ${w.surface}`)
    .join(', ');
  console.log(
    `${(a.icao ?? a.id).padEnd(5)} ${a.type.padEnd(13)} ${a.use} ${a.name}, ${a.city} ${a.state}` +
      `  ${a.lat.toFixed(4)},${a.lon.toFixed(4)} ${a.elevation_ft ?? '?'} ft  ${r}`,
  );
  const list = assets.all(`airport:${a.icao ?? a.id}`, `airport:${a.id}`) as {
    source: string;
    what: string;
    status: string;
    bytes: number;
    path: string | null;
  }[];
  for (const item of list) {
    console.log(`      [${item.status}] ${item.source} · ${item.what} (${(item.bytes / 1e6).toFixed(1)} MB) ${item.path ?? ''}`);
  }
}
console.log(`${found.length} found`);
