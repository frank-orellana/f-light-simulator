// Where measurements are kept: one folder for this user, shared by every copy of the repo on this
// computer (docs/PERFORMANCE.md, "Where results are kept"). FLIGHT_PERF_DIR overrides it.
//   results/       a file for each preset a device, or pnpm bench here, measured
//   devices.json   each device's name, by its hardware: the same in every browser; edit it to rename one
//   hitches.jsonl  long frames while playing on a dev server
//   serving/       the benchmark servers running now, a file each, by process id
//   profiles/      what pnpm prof --capture saved, a folder each
//   archive/       older files of single experiments, by the copy they came from; moved here by hand
// Only Node here: vite.config.ts loads it too.
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readVersion } from '../../../packages/core/src/version.ts';

const repo = fileURLToPath(new URL('../../..', import.meta.url));
/** Runs kept of each device, browser, screen, preset and ?map=; and files altogether, as devices get new names. */
export const KEEP = 10, KEEP_ALL = 1000;
export const KEEP_PROFILES = 100;
const KEEP_HITCHES = 2000;
/** A build with no process in its name was made before they had one: left alone for so long, in case it is in use. */
const OLD_BUILD_MS = 2 * 3600_000;

export const perfDir = () => process.env.FLIGHT_PERF_DIR ? resolve(process.env.FLIGHT_PERF_DIR) : join(homedir(), '.f-light-sim', 'perf');
const resultsDir = () => join(perfDir(), 'results');
export const hitchesFile = () => join(perfDir(), 'hitches.jsonl');

/** The copy of the repo that took a result: its folder's name, the branch it was on, and what was tried (--note). */
export interface From { copy: string; branch?: string; note?: string }
interface Kept { name?: string; device?: Hardware; gpu?: string; browser?: string; screen?: string; preset?: string; refresh?: number; awake?: boolean; map?: string; session?: string; from?: From }
export interface Serving { pid: number; urls: string[]; version: string; from: From; since: string }

const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
export function thisCopy(): From {
  let branch: string | undefined;
  try { branch = git('branch', '--show-current') || undefined; } catch { /* no git */ }
  return { copy: basename(repo), branch, note: process.env.FLIGHT_PERF_NOTE || undefined };
}

const alive = (pid: number) => {
  try {
    process.kill(pid, 0); // only asks if it runs
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
};
const filesIn = (dir: string, ending: string) => existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith(ending)).sort() : [];
/** undefined: gone meanwhile, or half written by another copy. */
function readJson<T>(path: string): T | undefined {
  try { return JSON.parse(readFileSync(path, 'utf8')) as T; } catch { return undefined; }
}

/** What a page can tell of the device it is on. */
export interface Hardware { userAgent: string; cores: number; screen: readonly number[]; pixelRatio: number }
export interface Device { name: string; system: string; graphics: string; cores: number; screen: [number, number] }
const devicesFile = () => join(perfDir(), 'devices.json');
const firstOf = (names: readonly string[], text: string) => names.find((name) => new RegExp(name, 'i').test(text)) ?? '?';

/** The device as any of its browsers describes it: they differ in the graphics chip's model and in the size of a pixel. */
export function deviceFrom({ userAgent, cores, screen, pixelRatio }: Hardware, gpu = ''): Omit<Device, 'name'> {
  const maker = firstOf(['Adreno', 'Mali', 'PowerVR', 'NVIDIA', 'AMD', 'Radeon', 'Intel', 'Apple'], gpu);
  const [long, short] = screen.map((side) => Math.round(side * pixelRatio)).sort((a, b) => b - a);
  return { system: firstOf(['Android', 'iPhone', 'iPad', 'Windows', 'Mac', 'Linux'], userAgent), graphics: maker === 'Radeon' ? 'AMD' : maker, cores, screen: [long, short] };
}
/** A page's pixels, times how many of the screen's each is, come out a few off. */
const near = (a: number, b: number) => Math.abs(a - b) <= 0.01 * a;
const sameDevice = (a: Omit<Device, 'name'>, b: Omit<Device, 'name'>) => a.system === b.system && a.graphics === b.graphics && a.cores === b.cores
  && near(a.screen[0], b.screen[0]) && near(a.screen[1], b.screen[1]);

/** The name a device goes by; one never seen gets one from what it is. */
export function deviceName(is: Omit<Device, 'name'>): string {
  return readJson<Device[]>(devicesFile())?.find((d) => sameDevice(d, is))?.name ?? `${is.system} ${is.graphics} ${is.screen.join('x')}`;
}
/** Keeps the name of a device seen for the first time; one that is known keeps its own. */
export function rememberDevice(name: string, is: Omit<Device, 'name'>) {
  const all = readJson<Device[]>(devicesFile()) ?? [];
  if (all.some((d) => sameDevice(d, is))) return;
  mkdirSync(perfDir(), { recursive: true });
  writeFileSync(devicesFile(), `${JSON.stringify([...all, { name, ...is }], null, 1)}\n`);
}

/** Keeps what a device measured, with the copy that took it, and deletes that device's oldest. */
export function saveResult(data: Kept, now = new Date()) {
  const dir = resultsDir();
  mkdirSync(dir, { recursive: true });
  if (data.name && data.device) rememberDevice(data.name, deviceFrom(data.device, data.gpu));
  const stamp = now.toISOString().slice(0, 23);
  const name = `${stamp} ${data.name || 'unnamed'} ${data.browser ?? 'failed'} ${data.screen} ${data.preset}${data.map ? ` ${data.map}` : ''}`.replace(/[^\w-]+/g, '-');
  const file = join(dir, `${name}.json`);
  writeFileSync(file, `${JSON.stringify({ ...data, from: data.from ?? thisCopy() }, null, 1)}\n`);
  prune();
  return file;
}

/** Oldest first. */
export function readResults<T>(): T[] {
  return filesIn(resultsDir(), '.json').flatMap((name) => readJson<T>(join(resultsDir(), name)) ?? []);
}

/** A file's name without its time and the browser's version: who, on what and which preset. */
const deviceOf = (name: string) => name.replace(/^.{19}(-\d{3})?-/, '').replace(/-(Chrome|Edge|Firefox|Safari)-\d+/, '-$1');

/** The names start with the time, so by name is by age. */
function prune() {
  const groups = new Map<string, number>();
  for (const [i, name] of filesIn(resultsDir(), '.json').reverse().entries()) {
    const who = deviceOf(name), seen = (groups.get(who) ?? 0) + 1;
    groups.set(who, seen);
    if (seen > KEEP || i >= KEEP_ALL) rmSync(join(resultsDir(), name), { force: true });
  }
}

export interface Capture { folder: string; version: string; from: From; what: string }
const profilesDir = () => join(perfDir(), 'profiles');
/** A folder for one capture of the profiler, which says what it is of; the oldest go. */
export function newCapture(target: string, version: string, what: string) {
  const all = existsSync(profilesDir()) ? readdirSync(profilesDir()).sort() : [];
  for (const name of all.slice(0, Math.max(0, all.length - KEEP_PROFILES + 1))) rmSync(join(profilesDir(), name), { recursive: true, force: true });
  const folder = join(profilesDir(), `${Date.now()}-${target}`);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'source.json'), `${JSON.stringify({ version, from: thisCopy(), what }, null, 1)}\n`);
  return folder;
}
/** Oldest first; those without a source.json are from before captures were shared. */
export function captures(): Partial<Capture>[] {
  return existsSync(profilesDir()) ? readdirSync(profilesDir()).sort().map((name) =>
    ({ ...readJson<Capture>(join(profilesDir(), name, 'source.json')), folder: join(profilesDir(), name) })) : [];
}

export function saveHitches(data: object) {
  mkdirSync(perfDir(), { recursive: true });
  appendFileSync(hitchesFile(), `${JSON.stringify({ received: new Date().toISOString(), from: thisCopy(), ...data })}\n`);
  if (statSync(hitchesFile()).size < 1_000_000) return;
  const lines = readFileSync(hitchesFile(), 'utf8').trimEnd().split('\n');
  if (lines.length > KEEP_HITCHES) writeFileSync(hitchesFile(), `${lines.slice(-KEEP_HITCHES / 2).join('\n')}\n`);
}

/** Tells the other copies of a benchmark server, until this process ends. */
export function announce(urls: string[], version: string) {
  const dir = join(perfDir(), 'serving'), file = join(dir, `${process.pid}.json`);
  mkdirSync(dir, { recursive: true });
  const serving: Serving = { pid: process.pid, urls, version, from: thisCopy(), since: new Date().toISOString() };
  writeFileSync(file, `${JSON.stringify(serving, null, 1)}\n`);
  process.on('exit', () => rmSync(file, { force: true }));
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => process.exit());
}

/** The benchmark servers that run now, in any copy. */
export function servers(): Serving[] {
  const dir = join(perfDir(), 'serving');
  return filesIn(dir, '.json').flatMap((name) => {
    if (alive(parseInt(name))) return readJson<Serving>(join(dir, name)) ?? [];
    rmSync(join(dir, name), { force: true });
    return [];
  });
}

/** Deletes the benchmark's builds, or the commits checked out for them, whose process (their name ends with it) has ended. */
export function removeOldBuilds(builds: string) {
  for (const name of existsSync(builds) ? readdirSync(builds) : []) {
    const path = join(builds, name), pid = Number(/-(\d+)$/.exec(name)?.[1]);
    if (pid ? alive(pid) : Date.now() - statSync(path).mtimeMs < OLD_BUILD_MS) continue;
    rmSync(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

interface Described { sha: string; dirty: boolean; age: string; subject: string }
const described = new Map<string, Described>();
/** What a version (version.ts) is to this copy: its commit, and how far behind it is. */
export function describeVersion(version = ''): Described {
  let known = described.get(version);
  if (!known) described.set(version, known = lookUp(version));
  return known;
}
function lookUp(version: string): Described {
  const { commit: sha, dirty } = readVersion(version);
  if (!sha) return { sha: '?', dirty: false, age: 'unknown commit', subject: '' };
  let age: string, subject = '';
  try {
    subject = git('log', '-1', '--format=%s', sha);
    const [ahead, behind] = git('rev-list', '--left-right', '--count', `${sha}...HEAD`).split(/\s+/).map(Number);
    age = ahead ? `not in this copy's branch${behind ? `, which has ${behind} it lacks` : ''}` : behind ? `${behind} behind this copy` : 'this copy\'s commit';
  } catch {
    age = 'not known here: git fetch';
  }
  return { sha, dirty, age, subject };
}
