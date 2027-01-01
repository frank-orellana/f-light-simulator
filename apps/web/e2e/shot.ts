// A picture of the game from anywhere, without starting it or going through its menus:
//   pnpm shot                                   the chase view, High, the tourer
//   pnpm shot cockpit                           a view, or any scene of the benchmark
//   pnpm shot --at 950,700 --away 60 --up 35    looking at a place on the map (x,z), into the sun
//   pnpm shot --eye 0,40,-200 --look 0,0,100    from a point to a point (x,y,z)
//   pnpm shot --views views.json --after 8791   before and after: each view twice, compared in numbers, what differs on sheets (shotPairs.ts)
//   pnpm shot woods --ask "Do trees float?"     the answer in words (askPicture.ts): nobody has to load the picture. Also for files: pnpm shot a.png --ask "..."
// Several names take several pictures. Options: --aircraft, --preset, --season, --map,
// --sun ahead|behind|left|right (ahead: shadows fall towards the camera), --size 1280x720,
// --tree-set (another set of trees: docs/TREES.md), --tree-near (how many of its nearest are models),
// --ui (keeps the buttons and readouts), --out file.png.
// views.json: { "kbos": ["bostonBackBay", { "name": "yards", "at": [950, 700], "away": 60, "up": 35 }, { "eye": [..], "look": [..] }], "kdca": [...] }.
// --before, --after: a port of a places server (a trial of maps), a copy of the repo beside this one (cadet-env-2), or both
// (cadet-env-2:8791); before is this copy with the live maps unless told. Without --after: only the before pictures, for a change yet
// to be made here; later the same --out with --after alone is compared with them. --season summer,autumn: both. --out: a folder.
// --same: no view may differ (a faster way to draw the same). A view with "changes": true must differ and then all others may not (a
// scene of the benchmark: { "scene": "bostonBackBay", "changes": true }). Same: up to 0.1 % of the pixels and no single change over 0.03 %.
// --ask "Is anything new a fault?": about each view that changed, whole and its largest change from near.
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { help } from '../../../scripts/help.ts';
import { askPicture } from './askPicture.ts';
import { knownSeason, devServer, launch, openGame, perf } from './game.ts';
import { shotPairs } from './shotPairs.ts';

help(import.meta.url);

const { values: args, positionals } = parseArgs({
  args: process.argv.slice(2).filter((arg) => arg !== '--'),
  allowPositionals: true,
  allowNegative: false,
  options: {
    at: { type: 'string' }, away: { type: 'string', default: '60' }, up: { type: 'string', default: '35' },
    sun: { type: 'string', default: 'ahead' }, eye: { type: 'string' }, look: { type: 'string', default: '0,0,0' },
    aircraft: { type: 'string', default: 'tourer' }, preset: { type: 'string', default: 'high' },
    'tree-set': { type: 'string' }, 'tree-near': { type: 'string' },
    season: { type: 'string', default: 'summer' }, map: { type: 'string', default: 'marshfield' },
    size: { type: 'string', default: '1280x720' }, views: { type: 'string' }, before: { type: 'string' }, after: { type: 'string' },
    same: { type: 'boolean' }, ask: { type: 'string' }, ui: { type: 'boolean' }, out: { type: 'string' },
  },
});
const numbers = (text: string, count: number) => {
  const all = text.split(',').map(Number);
  if (all.length !== count || !all.every(Number.isFinite)) throw new Error(`Not ${count} numbers with commas: ${text}`);
  return all;
};
const seasons = args.season.split(',').map(knownSeason);
const VIEWS = ['ground', 'cockpit', 'onboard', 'chase'];

const [width, height] = args.size.split('x').map(Number);
const trees = { ...(args['tree-set'] && { tree_set: args['tree-set'] }), ...(args['tree-near'] && { tree_near: args['tree-near'] }) };
if (args.views) {
  const out = resolve(args.out ?? join(perf, 'pairs')), browser = await launch();
  const before = args.before ?? (args.out && args.after && existsSync(join(out, 'before')) ? undefined : process.env.GEODATA_PORT ?? '8790');
  const ok = await shotPairs(browser, args.views, out, { before, after: args.after }, { aircraft: args.aircraft, preset: args.preset, seasons, size: { width, height }, same: args.same, ask: args.ask, ...trees })
    .catch((err: unknown) => { console.error(err instanceof Error ? err.message : err); return false; });
  await browser.close();
  process.exit(ok ? 0 : 1);
}

if (args.ask && positionals.length && positionals.every((f) => /\.(png|jpe?g|webp)$/i.test(f))) {
  for (const answer of await Promise.all(positionals.map(async (f) => `${f}: ${await askPicture(f, args.ask!)}`))) console.log(answer);
  process.exit(0);
}

const server = await devServer();
const browser = await launch();
try {
  const { page, names, call } = await openGame(browser, server.url, {
    aircraft: args.aircraft, preset: args.preset, season: seasons[0], map: args.map, size: { width, height }, world: !!args.map, ...trees,
  });
  const scenes: [string, unknown][] = args.eye ? [['eye', { eye: numbers(args.eye, 3), look: numbers(args.look, 3) }]]
    : args.at ? [['at', { at: numbers(args.at, 2), away: Number(args.away), up: Number(args.up), sun: args.sun }]]
      : (positionals.length ? positionals : ['chase']).map((name) => {
        if (VIEWS.includes(name)) return [name, { view: name }];
        if (!names.includes(name)) throw new Error(`No scene ${name}; there are ${[...new Set([...VIEWS, ...names])].join(', ')}`);
        return [name, name];
      });
  if (!args.ui) await page.addStyleTag({ content: '#app > :not(canvas) { visibility: hidden !important }' });
  for (const [name, scene] of scenes) {
    const file = resolve(args.out && scenes.length === 1 ? args.out : join(perf, 'shots', `${args.aircraft}-${name}.png`));
    mkdirSync(dirname(file), { recursive: true });
    await call('show', scene);
    await page.screenshot({ path: file });
    console.log(file);
    if (args.ask) console.log(await askPicture(file, args.ask));
  }
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await browser.close();
  await server.close();
}
process.exit();
