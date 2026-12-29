// A picture of the game from anywhere, without starting it or going through its menus:
//   pnpm shot                                   the chase view, High, the tourer
//   pnpm shot cockpit                           a view, or any scene of the benchmark
//   pnpm shot --at 950,700 --away 60 --up 35    looking at a place on the map (x,z), into the sun
//   pnpm shot --eye 0,40,-200 --look 0,0,100    from a point to a point (x,y,z)
// Several names take several pictures. Options: --aircraft, --preset, --season, --map,
// --sun ahead|behind|left|right (ahead: shadows fall towards the camera), --size 1280x720,
// --tree-set (another set of trees: docs/TREES.md), --tree-near (how many of its nearest are models),
// --ui (keeps the buttons and readouts), --out file.png.
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { help } from '../../../scripts/help.ts';
import { knownSeason, devServer, launch, openGame, perf } from './game.ts';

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
    size: { type: 'string', default: '1280x720' }, ui: { type: 'boolean' }, out: { type: 'string' },
  },
});
const numbers = (text: string, count: number) => {
  const all = text.split(',').map(Number);
  if (all.length !== count || !all.every(Number.isFinite)) throw new Error(`Not ${count} numbers with commas: ${text}`);
  return all;
};
knownSeason(args.season);
const VIEWS = ['ground', 'cockpit', 'onboard', 'chase'];

const server = await devServer();
const browser = await launch();
try {
  const [width, height] = args.size.split('x').map(Number);
  const { page, names, call } = await openGame(browser, server.url, {
    aircraft: args.aircraft, preset: args.preset, season: args.season, map: args.map, size: { width, height }, world: !!args.map,
    ...(args['tree-set'] && { tree_set: args['tree-set'] }), ...(args['tree-near'] && { tree_near: args['tree-near'] }),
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
  }
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await browser.close();
  await server.close();
}
process.exit();
