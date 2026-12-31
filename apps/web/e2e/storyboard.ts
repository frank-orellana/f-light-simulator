// Plays the game by itself and keeps a picture of each moment, to look at later without running
// it or wearing a headset (VR is the emulated Quest). Open the page it prints: arrows step
// through a run, Space plays it, C compares with the run before.
//   pnpm storyboard                        every storyboard (--list names them)
//   pnpm storyboard how-to-fly-vr          one, or several
//   pnpm storyboard --note "bigger text"   a few words shown with the run
//   pnpm storyboard --open                 opens the page after; alone with --view: only opens it
//   pnpm storyboard --keep 5               deletes all but the 5 newest runs, and takes no pictures
//   pnpm storyboard --clear                deletes every run
// Options: --aircraft kestrel (lessons), --size 1280x720, --plain (the scene alone, without texts and instruments), --dir folder (else STORYBOARD_DIR, else
// D:\dev\flight-simulator\storyboards where that drive has the folder, else apps/web/.perf/storyboards).
import { execFileSync, spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { help } from '../../../scripts/help.ts';
import { devServer, launch, perf, root } from './game.ts';
import { STORYBOARDS, type Frame } from './storyboards.ts';
import { BOARD_LESSON } from './storyboardLessons.ts';

help(import.meta.url);

const { values: args, positionals } = parseArgs({
  args: process.argv.slice(2).filter((arg) => arg !== '--'),
  allowPositionals: true,
  options: {
    list: { type: 'boolean' }, open: { type: 'boolean' }, view: { type: 'boolean' }, clear: { type: 'boolean' },
    keep: { type: 'string' }, note: { type: 'string', default: '' }, aircraft: { type: 'string', default: 'cadet' },
    size: { type: 'string', default: '1280x720' }, plain: { type: 'boolean' }, dir: { type: 'string' },
  },
});

/** Playwright adds it while it takes a picture. */
const PLAIN = '#app > :not(canvas), body > :not(#app) { visibility: hidden !important }';

interface Run {
  id: string; at: string; commit: string; changed: boolean; note: string; aircraft: string;
  boards: { name: string; title: string; lesson?: string; frames: Frame[]; error?: string }[];
}

const SHARED = 'D:\\dev\\flight-simulator';
const dir = resolve(args.dir ?? process.env.STORYBOARD_DIR
  ?? (process.platform === 'win32' && existsSync(SHARED) ? join(SHARED, 'storyboards') : join(perf, 'storyboards')));
const runsDir = join(dir, 'runs'), page = join(dir, 'index.html');

/** The runs kept, newest first: only folders this tool wrote (they hold a run.json). */
const runs = () => (existsSync(runsDir) ? readdirSync(runsDir) : [])
  .filter((id) => existsSync(join(runsDir, id, 'run.json'))).sort().reverse();
const sizeOf = (id: string) => readdirSync(join(runsDir, id)).reduce((sum, file) => sum + statSync(join(runsDir, id, file)).size, 0);
const mb = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`;

/** The page and its list of runs: a script, as a page opened from disk cannot fetch. */
function writePage() {
  mkdirSync(runsDir, { recursive: true });
  copyFileSync(join(root, 'e2e', 'storyboard.html'), page);
  const all = runs().map((id) => ({ ...JSON.parse(readFileSync(join(runsDir, id, 'run.json'), 'utf8')) as Run, bytes: sizeOf(id) }));
  writeFileSync(join(dir, 'runs.js'), `window.RUNS = ${JSON.stringify(all).replaceAll('<', '\\u003c')};\n`);
  return all.reduce((sum, run) => sum + run.bytes, 0);
}
function open() {
  const [command, ...rest] = process.platform === 'win32' ? ['explorer.exe', page] : process.platform === 'darwin' ? ['open', page] : ['xdg-open', page];
  spawn(command, rest, { detached: true, stdio: 'ignore' }).unref();
}
function remove(ids: string[]) {
  const freed = ids.reduce((sum, id) => sum + sizeOf(id), 0);
  for (const id of ids) rmSync(join(runsDir, id), { recursive: true });
  const left = writePage();
  console.log(`Deleted ${ids.length} runs (${mb(freed)}); ${runs().length} left (${mb(left)}) in ${dir}`);
}

async function take() {
  const names = positionals.length ? positionals : Object.keys(STORYBOARDS);
  const unknown = names.filter((name) => !(name in STORYBOARDS));
  if (unknown.length) throw new Error(`No storyboard ${unknown.join(', ')}; there are ${Object.keys(STORYBOARDS).join(', ')}`);
  const [width, height] = args.size.split('x').map(Number);
  if (!(width > 0 && height > 0)) throw new Error(`Not a size: ${args.size}`);

  const git = (...command: string[]) => execFileSync('git', command, { cwd: root, encoding: 'utf8' }).trim();
  const now = new Date(), commit = git('rev-parse', '--short', 'HEAD');
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString();
  const id = `${local.slice(0, 19).replace('T', '_').replaceAll(':', '-')}_${commit}`;
  const to = join(runsDir, id);
  mkdirSync(to, { recursive: true });

  const server = await devServer(), browser = await launch();
  const run: Run = { id, at: now.toISOString(), commit, changed: !!git('status', '--porcelain'), note: args.note, aircraft: args.aircraft, boards: [] };
  try {
    // Side by side, a window each: they do not wait for one another.
    run.boards = await Promise.all(names.map(async (name) => {
      const frames: Frame[] = [];
      const context = await browser.newContext({ locale: 'en-US', viewport: { width, height } });
      try {
        await STORYBOARDS[name].play({
          page: await context.newPage(), url: server.url, aircraft: args.aircraft,
          async keep(tab, step, caption) {
            const file = `${name}-${String(frames.length + 1).padStart(2, '0')}-${step}.jpg`;
            await tab.screenshot({ path: join(to, file), type: 'jpeg', quality: 88, style: args.plain ? PLAIN : undefined });
            frames.push({ file, step, caption });
          },
        });
        console.log(`ok   ${name}: ${frames.length} pictures`);
        return { name, title: STORYBOARDS[name].title, lesson: BOARD_LESSON[name], frames };
      } catch (err) {
        const error = err instanceof Error ? err.message.split('\n')[0] : String(err);
        console.error(`FAIL ${name} after ${frames.length} pictures: ${error}`);
        process.exitCode = 1;
        return { name, title: STORYBOARDS[name].title, lesson: BOARD_LESSON[name], frames, error };
      } finally {
        await context.close();
      }
    }));
  } finally {
    writeFileSync(join(to, 'run.json'), JSON.stringify(run, null, 1));
    await browser.close();
    await server.close();
  }
  const total = writePage();
  console.log(`${page}\n${runs().length} runs kept, ${mb(total)} (pnpm storyboard --keep 5, or --clear)`);
}

try {
  if (args.list) for (const [name, { title }] of Object.entries(STORYBOARDS)) console.log(`${name.padEnd(28)}${title}`);
  else if (args.clear) remove(runs());
  else if (args.keep !== undefined) {
    if (!/^\d+$/.test(args.keep)) throw new Error(`Not a number of runs: ${args.keep}`);
    remove(runs().slice(Number(args.keep)));
  } else if (args.view) writePage();
  else await take();
  if (args.open || args.view) open();
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
}
process.exit();
