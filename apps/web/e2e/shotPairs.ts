// Pictures of the same views before and after a change, and only what differs put side by side: for pnpm shot --views (shot.ts).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import type { Browser } from 'playwright';
import sharp from 'sharp';
import { askPicture } from './askPicture.ts';
import { devServer, openGame, root, type GameOptions } from './game.ts';
import { type Difference, difference, isSame, SMALL } from './pictureDiff.ts';

/** A view of the list: a scene of the benchmark by its name, or what the page's `show` takes, with a name for the picture. */
type View = string | { name?: string; scene?: string; changes?: boolean; eye?: number[]; look?: number[]; at?: number[]; away?: number; up?: number; sun?: string; view?: string };
/** `changes`: whether it must differ; undefined: nothing is expected. */
interface Shot { name: string; before: string; after: string; changes?: boolean }
type Compared = Shot & { differs: Difference };

const HALF = 800, ROWS = 5, LABEL = 26;
/** Views that a question is asked about, those that changed most: as many readers at once. */
const MOST_ASKED = 6;

/** One side: a port of a places server (8791), a copy of the repo beside this one (cadet-env-2), or both (cadet-env-2:8791). */
function side(text: string) {
  const [, copy, port] = /^(?:([^:]*[^:\d][^:]*))?:?(\d+)?$/.exec(text) ?? [];
  if (!copy && !port) throw new Error(`${text}: a port, a copy's folder name, or copy:port`);
  const at = copy ? resolve(root, '../../..', copy, 'apps/web') : root;
  if (!existsSync(at)) throw new Error(`No copy ${copy} beside this one`);
  return { at, port: port ?? process.env.GEODATA_PORT ?? '8790', commit: execFileSync('git', ['rev-parse', '--short=8', 'HEAD'], { cwd: at, encoding: 'utf8' }).trim() };
}

async function compare(shot: Shot): Promise<Compared> {
  const [a, b] = await Promise.all([shot.before, shot.after].map((f) => sharp(f).removeAlpha().resize({ ...SMALL, fit: 'fill' }).raw().toBuffer()));
  return { ...shot, differs: difference(a, b, SMALL.width, SMALL.height) };
}

/** One view for a reader (askPicture.ts): both pictures whole, and under them its largest change from near, where a small fault shows. */
async function closeUp(file: string, { before, after, differs: { box } }: Compared, size: { width: number; height: number }) {
  const high = Math.round(HALF * size.height / size.width), spot = { width: Math.round(size.width / 3), height: Math.round(size.height / 3) };
  const from = (middle: number, whole: number, part: number) => Math.round(Math.min(whole - part, Math.max(0, middle * whole - part / 2)));
  const left = from((box.left + box.right) / 2, size.width, spot.width), top = from((box.top + box.bottom) / 2, size.height, spot.height);
  const parts = await Promise.all([before, after].flatMap((f) => [sharp(f), sharp(f).extract({ left, top, ...spot })]).map((p) => p.resize(HALF - 2, high - 2, { fit: 'fill' }).toBuffer()));
  await sharp({ create: { width: HALF * 2, height: high * 2, channels: 3, background: '#222' } })
    .composite(parts.map((input, i) => ({ input, left: i < 2 ? 0 : HALF + 2, top: i % 2 ? high + 2 : 0 }))).jpeg({ quality: 88 }).toFile(file);
}

const percent = (share: number, digits = 1) => `${(share * 100).toFixed(digits)} %`;
/** What differs, for who doesn't see it: how much, the largest change and where it is, and the colours. */
function inWords({ share, patch, box, colour }: Difference) {
  if (!share) return '';
  const middle = [(box.left + box.right) / 2, (box.top + box.bottom) / 2].map((v) => Math.round(v * 100));
  return `largest ${percent(patch, 2)} at ${middle[0]} % from the left, ${middle[1]} % from the top; red ${colour[0]}, green ${colour[1]}, blue ${colour[2]}`;
}

async function sheet(file: string, shots: readonly Compared[], shape: number) {
  const high = Math.round(HALF * shape), rows = await Promise.all(shots.map(async (shot, row) => {
    const top = row * (high + LABEL), text = `${shot.name}   ${percent(shot.differs.share)}   before | after`.replace(/[<&]/g, '');
    const label = Buffer.from(`<svg width="${HALF * 2}" height="${LABEL}"><text x="6" y="19" font-family="Arial" font-size="17" fill="#fff">${text}</text></svg>`);
    const pictures = await Promise.all([shot.before, shot.after].map((f) => sharp(f).resize(HALF - 2, high, { fit: 'fill' }).toBuffer()));
    return [{ input: label, left: 0, top }, ...pictures.map((input, i) => ({ input, left: i * (HALF + 2), top: top + LABEL }))];
  }));
  await sharp({ create: { width: HALF * 2, height: shots.length * (high + LABEL), channels: 3, background: '#222' } }).composite(rows.flat()).jpeg({ quality: 85 }).toFile(file);
}

export async function shotPairs(browser: Browser, list: string, out: string, sides: { before?: string; after?: string }, options: Omit<GameOptions, 'map' | 'season'> & { seasons: string[]; same?: boolean; ask?: string }) {
  const views = JSON.parse(readFileSync(list, 'utf8')) as Record<string, View[]>, { seasons, same, ask, ...game } = options;
  const marked = Object.values(views).flat().some((v) => typeof v === 'object' && v.changes);
  const shots: Shot[] = [], failed: string[] = [], told: string[] = [];
  const nameOf = (map: string, season: string, view: View, i: number) => `${map}-${typeof view === 'string' ? view : view.name ?? view.scene ?? i + 1}${seasons.length > 1 ? `-${season}` : ''}`;
  for (const which of ['before', 'after'] as const) mkdirSync(join(out, which), { recursive: true });
  for (const map of Object.keys(views)) for (const season of seasons) views[map].forEach((view, i) => {
    const name = nameOf(map, season, view, i);
    shots.push({ name, before: join(out, 'before', `${name}.png`), after: join(out, 'after', `${name}.png`),
      ...(same ? { changes: false } : marked && { changes: typeof view === 'object' && !!view.changes }) });
  });
  if (new Set(shots.map((s) => s.name)).size < shots.length) throw new Error('Two views of a map have the same name');

  // One side after the other: the graphics card would be no quicker with both.
  for (const which of ['before', 'after'] as const) {
    const given = sides[which];
    if (!given) continue;
    const { at, port, commit } = side(given);
    told.push(`${which}: ${basename(resolve(at, '../..'))} ${commit}, maps of ${port}`);
    process.env.GEODATA_PORT = port; // read as the dev server starts
    const server = await devServer(at);
    try {
      for (const map of Object.keys(views)) for (const season of seasons) {
        const { page, call } = await openGame(browser, server.url, { ...game, season, map, world: true });
        await page.addStyleTag({ content: '#app > :not(canvas) { visibility: hidden !important }' });
        for (const [i, view] of views[map].entries()) {
          const name = nameOf(map, season, view, i);
          try {
            await call('show', typeof view === 'object' && view.scene ? view.scene : typeof view === 'object' && view.at ? { away: 60, up: 35, sun: 'ahead', ...view } : view);
            await page.screenshot({ path: join(out, which, `${name}.png`) });
          } catch (err) { failed.push(`${which} ${name}: ${(err as Error).message.slice(0, 200)}`); }
        }
        await page.close();
      }
    } finally { await server.close(); }
  }

  // A run that broke off leaves a part of its pictures: the next one into the same folder would compare only those, and say nothing.
  if (sides.after) for (const s of shots) if (existsSync(s.after) && !existsSync(s.before)) failed.push(`${s.name}: no picture from before; take both sides again`);
  const compared = await Promise.all(shots.filter((s) => existsSync(s.before) && existsSync(s.after) && !failed.some((f) => f.includes(` ${s.name}:`)))
    .map(compare));
  compared.sort((a, b) => b.differs.share - a.differs.share);
  writeFileSync(join(out, 'differences.json'), JSON.stringify({ sides: told, views: compared.map(({ name, changes, differs }) => ({ name, changes, ...differs })) }, null, 1));
  for (const line of told) console.log(line);
  for (const { name, differs } of compared) console.log(`${percent(differs.share).padStart(8)}  ${name}  ${inWords(differs)}`);
  const seen = compared.filter((s) => !isSame(s.differs)), { width = 1280, height = 720 } = game.size ?? {};
  for (let i = 0; i < seen.length; i += ROWS) {
    const file = join(out, `sheet-${i / ROWS + 1}.jpg`);
    await sheet(file, seen.slice(i, i + ROWS), height / width);
    console.log(file);
  }
  if (compared.length > seen.length) console.log(`${compared.length - seen.length} the same, on no sheet`);
  if (ask) {
    const answers = seen.slice(0, MOST_ASKED).map(async (s) => {
      const file = join(out, `${s.name}-near.jpg`);
      await closeUp(file, s, { width, height });
      return `\n${s.name}: ${await askPicture(file, `Left: before a change, right: after it. Above the whole view, below its largest change from near. ${ask}`)}`;
    });
    for (const answer of await Promise.all(answers)) console.log(answer);
    if (seen.length > MOST_ASKED) console.log(`\nNot asked about the other ${seen.length - MOST_ASKED}, which changed less`);
  }
  for (const { name, changes, differs } of compared) {
    if (changes === false && !isSame(differs)) failed.push(`${name}: should be the same`);
    if (changes && isSame(differs)) failed.push(`${name}: should have changed`);
  }
  for (const one of failed) console.error(`FAIL ${one}`);
  return !failed.length;
}
