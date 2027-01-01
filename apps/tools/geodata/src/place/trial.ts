// A trial of maps: a whole copy of the live places folder, built and looked at beside it, then put in its place, with what
// was there kept (trialPlaces.ts is the command). Of both it keeps each file's size and time at the start: what is changed
// in the trial is what differs from that, and a live file that differs was changed by another meanwhile, and is not written over.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { copyFile, mkdir, readFile, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { writePlacesIndex } from './placesIndex.ts';

const RECORD = 'trial.json', INDEX = 'index.json';
/** Files copied or looked at together: more is no faster on one drive. */
const TOGETHER = 32;
interface TrialState { live: string; files: Record<string, [live: string, trial: string]>; swapped?: { backup: string; changed: string[]; added: string[] } }
export interface Changes { changed: string[]; added: string[]; gone: string[] }

const places = (trial: string) => join(trial, 'places');
const mark = async (file: string) => { const s = await stat(file).catch(() => undefined); return s ? `${s.size}:${Math.round(s.mtimeMs)}` : ''; };
const read = (trial: string): TrialState => {
  if (!existsSync(join(trial, RECORD))) throw new Error(`${trial} is no trial: pnpm places trial NAME start`);
  return JSON.parse(readFileSync(join(trial, RECORD), 'utf8')) as TrialState;
};
const keep = (trial: string, record: TrialState) => writeFileSync(join(trial, RECORD), JSON.stringify(record));
const filesOf = (folder: string) => readdirSync(folder, { recursive: true, withFileTypes: true }).filter((e) => e.isFile())
  .map((e) => join(e.parentPath, e.name).slice(folder.length + 1).replaceAll('\\', '/')).filter((f) => !f.endsWith('.tmp'));
async function each<T>(all: readonly T[], work: (one: T) => Promise<void>): Promise<void> {
  const left = [...all].reverse();
  await Promise.all(Array.from({ length: TOGETHER }, async () => { for (let one = left.pop(); one !== undefined; one = left.pop()) await work(one); }));
}
async function copyAll(files: readonly string[], from: string, to: string): Promise<void> {
  for (const folder of new Set(files.map((f) => dirname(join(to, f))))) await mkdir(folder, { recursive: true });
  await each(files, (f) => copyFile(join(from, f), join(to, f)));
}

/** A new trial: all of the live places copied. How many files. */
export async function startTrial(trial: string, live: string): Promise<number> {
  if (existsSync(trial)) throw new Error(`${trial} is there already: go on with it, or drop it`);
  const files = filesOf(live), record: TrialState = { live, files: {} };
  mkdirSync(trial, { recursive: true });
  // First what live is, then its copy: a file changed in between counts as changed by another.
  await each(files, async (f) => { record.files[f] = [await mark(join(live, f)), '']; });
  await copyAll(files, live, places(trial));
  await each(files, async (f) => { record.files[f][1] = await mark(join(places(trial), f)); });
  keep(trial, record);
  return files.length;
}

/** What the trial has otherwise than live had at its start, by its bytes. The index is made anew and is no change. */
export async function trialChanges(trial: string): Promise<Changes> {
  const { live, files } = read(trial), folder = places(trial), out: Changes = { changed: [], added: [], gone: [] };
  const now = filesOf(folder), there = new Set(now);
  await each(now.filter((f) => f !== INDEX), async (f) => {
    if (!files[f]) { out.added.push(f); return; }
    if (await mark(join(folder, f)) === files[f][1]) return;
    const old = join(live, f);
    if (!existsSync(old) || !readFileSync(old).equals(readFileSync(join(folder, f)))) out.changed.push(f);
  });
  out.gone = Object.keys(files).filter((f) => !there.has(f));
  for (const list of Object.values(out) as string[][]) list.sort();
  return out;
}

/** Puts the trial's changes into the live places; what was there goes to backup. Nothing is written if live was changed meanwhile. */
export async function swapTrial(trial: string, backup: string): Promise<Changes> {
  const record = read(trial), { live, files } = record, changes = await trialChanges(trial), { changed, added, gone } = changes;
  if (record.swapped) throw new Error(`Swapped already; its backup: ${record.swapped.backup}`);
  if (gone.length) throw new Error(`The trial lacks ${gone.length} files that live has: ${gone.slice(0, 5).join(', ')}`);
  if (!changed.length && !added.length) throw new Error('Nothing is changed.');
  if (existsSync(backup)) throw new Error(`${backup} is there already`);
  // The live server makes tiles of older rules anew by itself: what is the trial's already, byte for byte, is no other's change.
  const alike = async (f: string) => existsSync(join(live, f)) && (await readFile(join(live, f))).equals(await readFile(join(places(trial), f)));
  const others: string[] = [];
  await each(changed, async (f) => { if (await mark(join(live, f)) !== files[f][0] && !await alike(f)) others.push(f); });
  await each(added, async (f) => { if (existsSync(join(live, f)) && !await alike(f)) others.push(f); });
  if (others.length) throw new Error(`Live was changed since the trial began, nothing is swapped: ${others.sort().slice(0, 10).join(', ')}${others.length > 10 ? ` and ${others.length - 10} more` : ''}`);
  await copyAll([...changed, ...(existsSync(join(live, INDEX)) ? [INDEX] : [])], live, backup);
  // Kept before the first live file is written: a swap cut short can be undone.
  keep(trial, { ...record, swapped: { backup, changed, added } });
  await copyAll([...changed, ...added], places(trial), live);
  writePlacesIndex(live);
  return changes;
}

/** Live as it was before the swap. */
export async function undoSwap(trial: string): Promise<number> {
  const { swapped, ...record } = read(trial);
  if (!swapped) throw new Error('Not swapped.');
  await copyAll(swapped.changed, swapped.backup, record.live);
  for (const f of swapped.added) rmSync(join(record.live, f), { force: true });
  writePlacesIndex(record.live);
  await each(swapped.changed, async (f) => { record.files[f][0] = await mark(join(record.live, f)); });
  keep(trial, record);
  return swapped.changed.length + swapped.added.length;
}

/** Deletes the trial; one with changes that are not live only when told that they are not wanted. */
export async function dropTrial(trial: string, unwanted: boolean): Promise<void> {
  const { swapped } = read(trial);
  if (!swapped && !unwanted) {
    const { changed, added } = await trialChanges(trial);
    if (changed.length) throw new Error(`${changed.length} changed files (${added.length} new) are not live. To delete them all the same: --unwanted`);
  }
  rmSync(trial, { recursive: true, force: true });
}

/** The maps whose own files are among these, and how many of each kind of world tile. */
export function summed(files: readonly string[]): { maps: string[]; tiles: Record<string, number> } {
  const maps = new Set<string>(), tiles: Record<string, number> = {};
  for (const [first, second] of files.map((f) => f.split('/'))) if (first === 'tiles') tiles[second] = (tiles[second] ?? 0) + 1; else maps.add(first);
  return { maps: [...maps], tiles };
}
export const placesOf = places;
/** Size of what a trial holds, MB, for the list. */
export const sizeOf = (trial: string) => Math.round(filesOf(places(trial)).reduce((sum, f) => sum + statSync(join(places(trial), f)).size, 0) / 1e6);
