// pnpm bench --on SERIAL --vr: the benchmark's scenes in immersive VR on a headset, worn or not (docs/TOOLS.md,
// "VR with nobody wearing it"). The page enters VR as with the game's button, the head held level at each scene's camera;
// how it went comes from the page and from the headset's own log, a line a second. A picture of both eyes at each scene.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import type { BenchReport, BenchResult, Headset } from '../src/dev/bench.ts';
import { showVr } from './benchResults.ts';
import { openGame, perf } from './game.ts';
import { deviceFrom, deviceName, saveResult } from './perfStore.ts';
import { median } from './table.ts';
import { adbOf, browserTab, type UsbRun } from './usb.ts';

/** The dev server's address: the headset's browser asks its wearer once for each address before it enters VR, and here it did. */
const PORT = 5173;
/** A scene takes under a minute; a page whose frames stopped never answers. */
const LONGEST_MS = 4 * 60_000;
/** A Quest 3's panels are turned by so many degrees, the left one's picture to the left and the right one's to the right: its screenshots are too. */
const PANEL_TURN = 21;

/** What the headset's log says between these times, ms by its own clock. */
function headsetSays(log: string, [from, to]: [number, number]): Headset {
  const seconds = log.split('\n').flatMap((text) => {
    const at = Number(/^\s*(\d+\.\d+)/.exec(text)?.[1]) * 1000;
    // A line is about the second before it.
    if (!(at >= from + 1000 && at <= to)) return [];
    const of = (what: RegExp) => Number(what.exec(text)?.[1]);
    return [{
      fps: of(/FPS=(\d+)/), target: of(/FPS=\d+\/(\d+)/), stale: of(/Stale=(\d+)/), app: of(/,App=([\d.]+)ms/), gpuMHz: of(/\/(\d+)MHz/),
      gpu: Math.round(100 * of(/GPU%=([\d.]+)/)), cpu: Math.round(100 * of(/CPU%=([\d.]+)/)), hot: of(/Temp=([\d.]+)C/),
    }];
  });
  if (seconds.length < 3) throw new Error(`The headset's log has ${seconds.length} lines of that scene: did it leave VR?`);
  return Object.fromEntries((Object.keys(seconds[0]) as (keyof Headset)[]).map((key) => [key, median(seconds.map((one) => one[key]))])) as unknown as Headset;
}

/** Both eyes as the wearer sees them: the headset's screenshot, each half turned upright. */
async function picture(serial: string, file: string) {
  const shot = sharp(execFileSync('adb', ['-s', serial, 'exec-out', 'screencap', '-p'], { maxBuffer: 2 ** 28 }));
  const { width, height } = await shot.metadata(), wide = width / 2;
  const eyes = await Promise.all([0, 1].map(async (eye) => {
    const half = await shot.clone().extract({ left: eye * wide, top: 0, width: wide, height }).toBuffer();
    const turned = sharp(await sharp(half).rotate(eye ? -PANEL_TURN : PANEL_TURN, { background: '#000' }).png().toBuffer()), size = await turned.metadata();
    return turned.extract({ left: Math.round((size.width - wide) / 2), top: Math.round((size.height - height) / 2), width: wide, height }).toBuffer();
  }));
  await sharp({ create: { width, height, channels: 3, background: '#000' } }).composite(eyes.map((input, eye) => ({ input, left: eye * wide, top: 0 }))).png().toFile(file);
}

function within<T>(what: string, doing: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout;
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`${what}: no answer in ${LONGEST_MS / 60_000} minutes`)), LONGEST_MS); });
  return Promise.race([doing, late]).finally(() => clearTimeout(timer));
}

/** What went wrong, a line each: none when every preset was measured. */
export async function runInVr(run: UsbRun, say: (text: string) => void): Promise<string[]> {
  const adb = adbOf(run.serial), undo: (() => unknown)[] = [], shots = join(perf, 'shots', 'vr');
  mkdirSync(shots, { recursive: true });
  try {
    const page = await browserTab({ url: `http://localhost:${PORT}` }, adb, undo);
    adb('reverse', `tcp:${PORT}`, `tcp:${new URL(run.url).port}`);
    undo.push(() => adb('reverse', `tcp:${PORT}`, `tcp:${PORT}`));
    const { scenes: asked, map, aircraft, season, tree_set, tree_near } = run.query;
    for (const preset of run.presets) {
      const { names, call } = await openGame(page.context().browser()!, `http://localhost:${PORT}/`, {
        preset, aircraft, season, ...(tree_set && { tree_set }), ...(tree_near && { tree_near }), ...(map && { map, world: true }),
      }, page);
      const wrong = asked?.split(',').filter((name) => !names.includes(name));
      if (wrong?.length) throw new Error(`No scene ${wrong.join(', ')}; there are ${names.join(', ')}`);
      await within('Entering VR', call('enterVr'));
      const scenes: Record<string, BenchResult> = {};
      for (const name of (asked?.split(',') ?? names).filter((one) => one !== 'chase')) { // a view VR does not have
        say(`${preset}, ${name}`);
        adb('shell', 'am', 'broadcast', '-a', 'com.oculus.vrpowermanager.prox_close'); // worn, still: one lying down is put to rest in minutes
        const { measured, ...result } = await within(name, call<BenchResult>('run', name));
        const log = adb('logcat', '-d', '-v', 'epoch', '-s', 'VrApi', '-T', (measured![0] / 1000).toFixed(3));
        scenes[name] = { ...result, headset: headsetSays(log, measured!) };
        await picture(run.serial, join(shots, `${preset}-${name}${map ? `-${map}` : ''}${tree_set ? `-${tree_set}` : ''}.png`));
      }
      const report = await call<BenchReport>('report', scenes);
      await within('Leaving VR', call('leaveVr'));
      saveResult({
        ...report, session: `${new Date().toISOString().slice(0, 19)} ${run.id}`, name: deviceName(deviceFrom(report.device, report.gpu)),
        screen: 'vr', refresh: 1000 / Object.values(scenes)[0].headset!.target, awake: true, from: run.from,
      });
      showVr(report);
    }
    say(`done; both eyes at each scene: ${shots}`);
    return [];
  } catch (err) {
    return [err instanceof Error ? err.message : String(err)];
  } finally {
    // The tab's end is VR's too.
    for (const step of undo.reverse()) try { await step(); } catch (err) { console.warn(`${run.serial}: ${String(err)}`); }
  }
}
