// The watch on the computer's temperature, `pnpm load --heat`: a reading every 2 s, its averages over 3, 10 and
// 20 min, and an event when one reaches its limit and when it is cool again. In ~/.f-light/heat: settings.json (the limits),
// now.json (the last reading), events.log (a line for each event, to listen to), YYYY-MM-DD.csv (every reading, to plot).
import { spawn, type ChildProcess } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULTS, HEAT_FOLDER, heatSettings, readState, wasHot, watchRunning, writeState, type HeatSettings, type Temperatures } from './heat.ts';

const SENSORS = { processor: 'processor', card: 'graphics card' } as const;
type Sensor = keyof typeof SENSORS;
const span = (seconds: number) => (seconds < 60 ? `${seconds} s` : `${seconds / 60} min`);
const round = (degrees: number) => Math.round(degrees * 10) / 10;

/** Keeps the readings of the longest average, and says when it becomes hot or cool. */
export class Averages {
  hot: boolean;
  why: string;
  private readings: (Temperatures & { at: number })[] = [];
  constructor(hot = false, why = '') { this.hot = hot; this.why = why; }

  add(at: number, now: Temperatures, { everySeconds, limits, resumeAt, resumeSeconds }: HeatSettings) {
    this.readings.push({ at, ...now });
    const longest = Math.max(resumeSeconds, ...limits.map((l) => l.seconds)) * 1000;
    while (this.readings[0].at <= at - longest) this.readings.shift();
    /** NaN until most of the time has been read: a start or a sleep is not an average. */
    const average = (sensor: Sensor, seconds: number) => {
      let sum = 0, count = 0;
      for (let i = this.readings.length - 1; i >= 0 && this.readings[i].at > at - seconds * 1000; i--) {
        if (!Number.isNaN(this.readings[i][sensor])) { sum += this.readings[i][sensor]; count++; }
      }
      return count >= Math.max(1, Math.floor(seconds / everySeconds * 0.8)) ? round(sum / count) : NaN;
    };
    const averages = { processor: limits.map((l) => average('processor', l.seconds)), card: limits.map((l) => average('card', l.seconds)) };
    let event: 'hot' | 'cool' | undefined;
    if (!this.hot) {
      for (const sensor of ['processor', 'card'] as const) {
        const i = limits.findIndex((l, n) => averages[sensor][n] >= l.degrees);
        if (i < 0) continue;
        this.hot = true;
        this.why = `${SENSORS[sensor]}: ${span(limits[i].seconds)} average ${averages[sensor][i]} °C, limit ${limits[i].degrees}`;
        event = 'hot';
        break;
      }
    } else {
      const last = [average('processor', resumeSeconds), average('card', resumeSeconds)].filter((d) => !Number.isNaN(d));
      if (last.length && Math.max(...last) <= resumeAt) { this.hot = false; this.why = ''; event = 'cool'; }
    }
    return { averages, event };
  }
}

/** A program that prints a reading every few seconds, started again when it ends. */
function stream(program: string, args: string[], read: (line: string) => number) {
  let latest = { at: 0, degrees: NaN }, child: ChildProcess | undefined, stopped = false;
  const start = () => {
    if (stopped) return;
    let rest = '';
    child = spawn(program, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    child.stdout!.on('data', (data: Buffer) => {
      const lines = (rest + data.toString()).split(/\r?\n/);
      rest = lines.pop()!;
      for (const line of lines) { const degrees = read(line); if (!Number.isNaN(degrees)) latest = { at: Date.now(), degrees }; }
    });
    child.on('error', () => { /* not on this computer; `close` follows */ });
    child.on('close', () => setTimeout(start, 10_000));
  };
  start();
  return { now: (maxAge: number) => (Date.now() - latest.at < maxAge ? latest.degrees : NaN), stop: () => { stopped = true; child?.kill(); } };
}

/** "2027-01-01 10:23:04", this computer's time. */
const stamp = (at: number) => new Date(at).toLocaleString('sv');

/** Watches until stopped. */
export function watchHeat(folder = HEAT_FOLDER) {
  const before = readState(folder), other = watchRunning(before);
  if (other) { console.log(`The watch already runs (process ${other}).`); return; }
  mkdirSync(folder, { recursive: true });
  // There from the start, for whoever listens to it.
  appendFileSync(join(folder, 'events.log'), '');
  const settingsFile = join(folder, 'settings.json');
  if (!existsSync(settingsFile)) writeFileSync(settingsFile, `${JSON.stringify(DEFAULTS, null, 2)}\n`);
  let settings = heatSettings(folder), broken = '', header = '', day = '';
  const every = settings.everySeconds;
  const board = stream('typeperf', ['\\Thermal Zone Information(*)\\High Precision Temperature', '-si', String(every)], (line) => {
    const tenths = Number(/^"[^"]*","([\d.]+)"/.exec(line)?.[1] ?? NaN);
    return round(tenths / 10 - 273.15);
  });
  const card = stream('nvidia-smi', ['--query-gpu=temperature.gpu', '--format=csv,noheader', `--loop=${every}`], (line) => Number(line.trim() || NaN));
  const averages = new Averages(wasHot(before), before?.why);
  console.log(`Watching, every ${every} s; settings, events and readings in ${folder}`);

  const look = () => {
    try { settings = heatSettings(folder); broken = ''; } catch (err) {
      const why = err instanceof Error ? err.message : String(err);
      if (why !== broken) console.error(`${why}. The settings before it stay.`);
      broken = why;
    }
    const at = Date.now(), now = { processor: board.now(every * 3000), card: card.now(every * 3000) };
    // Nothing to say: whoever asks then sees an old state, and reads for itself.
    if (Number.isNaN(now.processor) && Number.isNaN(now.card)) return;
    const { averages: means, event } = averages.add(at, now, settings);
    writeState({ at, ...now, averages: means, hot: averages.hot, why: averages.why, watch: process.pid }, folder);
    if (event) {
      const line = `${stamp(at)} ${event === 'hot' ? `HOT ${averages.why}; start no heavy work until ${settings.resumeAt} °C` : `COOL back at ${settings.resumeAt} °C: heavy work may start`}`;
      appendFileSync(join(folder, 'events.log'), `${line}\n`);
      console.log(line);
    }
    const columns = ['time', ...(['processor', 'card'] as const).flatMap((s) => [s, ...settings.limits.map((l) => `${s}_${l.seconds}s`)]), 'hot'].join(',');
    const today = stamp(at).slice(0, 10), file = join(folder, `${today}.csv`);
    if (today !== day) {
      day = today;
      // A second start of the day goes on below the first's columns when they are the same.
      header = existsSync(file) ? readFileSync(file, 'utf8').split('\n').findLast((l) => l.startsWith('time,')) ?? '' : '';
      const oldest = stamp(at - settings.keepDays * 86_400_000).slice(0, 10);
      for (const name of readdirSync(folder)) if (/^\d{4}-\d\d-\d\d\.csv$/.test(name) && name.slice(0, 10) < oldest) rmSync(join(folder, name), { force: true });
    }
    const cells = [stamp(at), now.processor, ...means.processor, now.card, ...means.card].map((v) => (Number.isNaN(v) ? '' : v));
    appendFileSync(file, `${columns === header ? '' : `${columns}\n`}${cells.join(',')},${averages.hot ? 1 : 0}\n`);
    header = columns;
  };
  setInterval(() => {
    // A file that Excel holds open can't be written: the watch itself goes on.
    try { look(); } catch (err) { console.error(err instanceof Error ? err.message : err); }
  }, every * 1000);
  const stop = () => { board.stop(); card.stop(); process.exit(); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
