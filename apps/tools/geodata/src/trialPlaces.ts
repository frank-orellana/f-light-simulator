// A change of maps or world tiles, tried beside the live ones and then put in their place. NAME is the trial's; its folder is a
// whole copy of the live places (1.3 GB, a minute). Each step stops at what is wrong; only swap and undo touch the live maps.
//   pnpm places trial                                  the trials there are
//   pnpm places trial yards start                      copies the live places
//   pnpm places trial yards build kbos kdca --only=ground,terrain   builds maps in it, two at once (--lanes=1); fails if one fails
//   pnpm places trial yards tiles city 14/4686/6267 14/4686/6268    makes these tiles anew (terrain, imagery, city, ...)
//   pnpm places trial yards tiles imagery              those of that kind that today's rules would make otherwise
//   pnpm places trial yards serve --port=8791          Geodata on it: GEODATA_PORT=8791 pnpm shot ... takes its pictures
//   pnpm places trial yards compare                    what differs from live; steps in the ground of its maps
//   pnpm places trial yards swap                       into the live places; what was there into place-backups/yards-DATE; restarts Geodata
//   pnpm places trial yards undo                       live as before the swap
//   pnpm places trial yards drop                       deletes the trial (--unwanted: also one never swapped)
// The code is this copy's, the live places those of ~/.f-light-sim/settings.json ("places"; else this copy's own). Trials go to
// trials/ and place-backups/ in its "placeWork" folder. Builds are heavy: pnpm job run NAME --heavy -- pnpm places trial ...
import { spawn } from 'node:child_process';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { help } from '../../../../scripts/help.ts';
import { inLanes, lane } from './cityLanes.ts';
import { openIndex } from './db.ts';
import { keepFile } from './keepFile.ts';
import { COMPUTER_SETTINGS, DATA, PLACES_DIR, ROOT } from './paths.ts';
import { cleanerFor, isValidDynamicTile, keptWorldTile, tileToRelease, type DynamicTileKind } from './place/onDemandTiles.ts';
import { writePlacesIndex } from './place/placesIndex.ts';
import { tileName, type TileKey } from './place/simCore.ts';
import { lookUp } from './place/worldImagery.ts';
import { dropTrial, placesOf, sizeOf, startTrial, summed, swapTrial, trialChanges, undoSwap, type Changes } from './place/trial.ts';

help(import.meta.url);

interface KindTile extends TileKey { kind: DynamicTileKind }
const GEODATA = '127.0.0.1:5190/dashboard-api/services/primary/tool:geodata/restart';
const fileOf = ({ kind, ...tile }: KindTile) => join('tiles', kind, `${tileName(tile)}.${kind === 'imagery' ? 'jpg' : 'bin'}`);

if (process.send) {
  // A lane of `tiles`. One that cannot be made as players should have it leaves the one of before.
  const db = openIndex();
  lane(async (tile) => {
    const one = tile as KindTile, file = join(PLACES_DIR, fileOf(one)), old = existsSync(file) ? readFileSync(file) : undefined;
    rmSync(file, { force: true });
    const made = await tileToRelease(db, one.kind, { z: one.z, x: one.x, y: one.y }, PLACES_DIR).catch((err: unknown) => { console.error(`${fileOf(one)}: ${(err as Error).message}`); return null; });
    if (made) return old?.equals(made) ? 'same' : 'changed';
    if (old) keepFile(file, old);
    throw new Error(`${fileOf(one)}: not made`);
  });
} else await main().catch((err: unknown) => { console.error((err as Error).message); process.exitCode = 1; });

async function main() {
  const settings = existsSync(COMPUTER_SETTINGS) ? JSON.parse(readFileSync(COMPUTER_SETTINGS, 'utf8')) as { places?: string; placeWork?: string } : {};
  const live = resolve(settings.places ?? PLACES_DIR), work = resolve(settings.placeWork ?? join(DATA, 'place-work')), trials = join(work, 'trials');
  const args = process.argv.slice(2), flags = args.filter((a) => a.startsWith('--')), [name, step, ...rest] = args.filter((a) => !a.startsWith('--'));
  const lanes = Number(flags.find((f) => f.startsWith('--lanes='))?.slice(8)) || undefined;
  if (!name) {
    for (const one of existsSync(trials) ? readdirSync(trials) : []) console.log(`${one}: ${sizeOf(join(trials, one))} MB`);
    console.log(`Live: ${live}`);
    return;
  }
  if (!/^[\w-]+$/.test(name)) throw new Error(`${name}: letters, digits and - only`);
  const trial = join(trials, name), places = placesOf(trial);
  if (step !== 'start' && !existsSync(places)) throw new Error(`No trial ${name}: pnpm places trial ${name} start`);
  const env = { ...process.env, F_LIGHT_PLACES: places };
  const tell = (c: Changes) => {
    const { maps, tiles } = summed([...c.changed, ...c.added]);
    for (const map of maps) console.log(`  ${map}: ${[...c.changed, ...c.added].filter((f) => f.startsWith(`${map}/`)).map((f) => f.slice(map.length + 1)).join(', ')}`);
    for (const kind of Object.keys(tiles)) console.log(`  ${kind} tiles: ${tiles[kind]}, of them new ${c.added.filter((f) => f.startsWith(`tiles/${kind}/`)).length}`);
    if (!c.changed.length && !c.added.length) console.log('  nothing differs');
    if (c.gone.length) console.log(`  lacking: ${c.gone.length} files, such as ${c.gone[0]}`);
    return maps;
  };
  const geodata = async () => {
    // The dashboard may be on https, with a certificate of its own, which fetch refuses.
    const post = (url: string, request: typeof httpRequest) => new Promise<boolean>((done) => {
      const options = { method: 'POST', headers: { 'content-type': 'application/json' }, rejectUnauthorized: false };
      request(url, options, (r) => { r.resume(); done(r.statusCode === 200); }).on('error', () => done(false)).end('{}');
    });
    const ok = await post(`https://${GEODATA}`, httpsRequest) || await post(`http://${GEODATA}`, httpRequest);
    console.log(ok ? 'Geodata is restarted.' : 'Geodata was not restarted (no dashboard): do it yourself.');
  };
  const run = (file: string, its: string[], more: NodeJS.ProcessEnv = {}) => new Promise<number>((done) => {
    spawn(process.execPath, [join(ROOT, 'src', file), ...its], { cwd: ROOT, stdio: 'inherit', windowsHide: true, env: { ...env, ...more } }).on('close', (code) => done(code ?? 1));
  });

  switch (step) {
    case 'start': console.log(`${await startTrial(trial, live)} files copied to ${trial}`); return;
    case 'build': {
      if (!rest.length) throw new Error('Which maps?');
      const left = [...rest], failed: string[] = [], logs = join(trial, 'logs'), its = flags.filter((f) => !f.startsWith('--lanes='));
      mkdirSync(logs, { recursive: true });
      await Promise.all(Array.from({ length: lanes ?? 2 }, async () => {
        for (let slug = left.shift(); slug; slug = left.shift()) {
          const from = Date.now(), log = createWriteStream(join(logs, `${slug}.txt`)), one = slug;
          const code = await new Promise<number>((done) => {
            const proc = spawn(process.execPath, [join(ROOT, 'src', 'buildPlace.ts'), one, ...its], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env });
            for (const stream of [proc.stdout, proc.stderr]) stream.pipe(log, { end: false });
            proc.on('close', (code) => { log.end(); done(code ?? 1); });
          });
          if (code) failed.push(one);
          console.log(`${code ? 'FAIL' : 'ok  '} ${one} ${Math.round((Date.now() - from) / 1000)} s${code ? `   ${join(logs, `${one}.txt`)}` : ''}`);
        }
      }));
      writePlacesIndex(places);
      if (failed.length) throw new Error(`Failed: ${failed.join(' ')}`);
      return;
    }
    case 'tiles': {
      const [kind, ...addresses] = rest as [DynamicTileKind, ...string[]], folder = join(places, 'tiles', kind ?? '');
      if (!kind || !existsSync(folder)) throw new Error('Which kind? terrain, imagery, trees, buildings, aeroways, streets, water, piers or city');
      const tile = (text: string): KindTile => {
        const [z, x, y] = text.split(/[\\/.]/).map(Number);
        if (!isValidDynamicTile(kind, { z, x, y })) throw new Error(`${text}: no ${kind} tile`);
        return { kind, z, x, y };
      };
      let tiles = addresses.map(tile);
      if (!addresses.length) {
        const all = readdirSync(folder, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => tile(join(e.parentPath, e.name).slice(folder.length + 1)));
        const should = lookUp(cleanerFor(openIndex(), places));
        for (const one of all) if (!await keptWorldTile(kind, join(places, fileOf(one)), should)) tiles.push(one);
        console.log(`${tiles.length} of ${all.length} ${kind} tiles are made by older rules`);
      }
      process.env.F_LIGHT_PLACES = places;
      const counts = { same: 0, changed: 0 }, from = Date.now();
      const failed = await inLanes<keyof typeof counts>(fileURLToPath(import.meta.url), lanes ?? 3, tiles, (how) => {
        counts[how]++;
        if ((counts.same + counts.changed) % 100 === 0) console.log(`${counts.same + counts.changed} of ${tiles.length}, ${Math.round((Date.now() - from) / 1000)} s`);
      });
      console.log(`${counts.changed} changed, ${counts.same} the same, ${failed.length} failed, ${Math.round((Date.now() - from) / 1000)} s`);
      if (failed.length) throw new Error(`Failed, left as they were: ${failed.slice(0, 20).map(tileName).join(' ')}`);
      return;
    }
    case 'serve': process.exitCode = await run('server.ts', [], { PORT: flags.find((f) => f.startsWith('--port='))?.slice(7) ?? '8791' }); return;
    case 'compare': {
      const maps = tell(await trialChanges(trial));
      if (maps.length) await run('checkSeams.ts', maps);
      return;
    }
    case 'swap': {
      const backup = join(work, 'place-backups', `${name}-${new Date().toISOString().slice(0, 10)}`), maps = tell(await swapTrial(trial, backup));
      console.log(`Swapped; what was there: ${backup}`);
      await geodata();
      if (maps.length) { await run('checkSeams.ts', maps, { F_LIGHT_PLACES: live }); console.log(`Drafts at the next checkpoint: ${maps.join(' ')}`); }
      return;
    }
    case 'undo': console.log(`${await undoSwap(trial)} files as before`); await geodata(); return;
    case 'drop': await dropTrial(trial, flags.includes('--unwanted')); console.log(`${trial} is deleted`); return;
    default: throw new Error(`${step ?? 'Nothing'}: start, build, tiles, serve, compare, swap, undo or drop`);
  }
}
