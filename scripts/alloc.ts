// Bytes the flight step allocates, per step and per aircraft (FLIGHT_MODEL.md, Goals: the step
// allocates nothing). Opt-in: heap counts are too noisy for CI, so nothing runs it by itself.
//   pnpm alloc                       every flyable aircraft, in still air over flat ground
//   pnpm alloc --aircraft whoop      one aircraft (an id from core aircraft.ts)
//   pnpm alloc --wind gusty          in the wind setting's air (light, gusty: core wind.ts)
//   pnpm alloc --field               over the town airfield's ground (fieldWorld), not flat ground
//   pnpm alloc --steps 200000        steps measured per aircraft (default 200000; far fewer measure V8
//                                    still compiling, which it does anew for each kind of aircraft)
//   pnpm alloc --max 64              fails (exit 1) if any aircraft allocates more bytes per step
// Each aircraft flies a little in the air first (the JIT settles), then in blocks of 1000 steps
// between garbage collections; blocks a collection ran in are left out. Bytes per step is the
// median block's heap growth, less what an empty block grows, over its steps. A few tens of bytes
// is the harness and noise; more is the step: objects, or numbers V8 boxes where its optimiser
// gives up. Compare before and after a change. Needs node --expose-gc (the pnpm script has it).
import { PerformanceObserver } from 'node:perf_hooks';
import { AIRCRAFT, createFlightModel, isFlyable } from '../packages/core/src/aircraft.ts';
import type { FlightModel } from '../packages/core/src/flightModel.ts';
import { NEUTRAL, type Controls } from '../packages/core/src/input.ts';
import { TOWN_AIRFIELD } from '../packages/core/src/town.ts';
import { WIND_SETTINGS, windFor, windyWorld, type WindSetting } from '../packages/core/src/wind.ts';
import { fieldWorld, FLAT_WORLD, type World } from '../packages/core/src/world.ts';
import { help } from './help.ts';

help(import.meta.url);
const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const gc = (globalThis as { gc?: () => void }).gc;
if (!gc) {
  console.error('Run it with node --expose-gc (pnpm alloc does).');
  process.exit(1);
}
const STEP = 1 / 240, BLOCK = 1000;
const steps = Math.max(BLOCK, Number(flag('steps') ?? 200000));
const max = flag('max') === undefined ? undefined : Number(flag('max'));
const wind = (flag('wind') ?? 'off') as WindSetting;
if (!WIND_SETTINGS.includes(wind)) {
  console.error(`--wind: one of ${WIND_SETTINGS.join(', ')}`);
  process.exit(1);
}
const only = flag('aircraft');
const chosen = AIRCRAFT.filter((a) => isFlyable(a) && (!only || a.id === only));
if (!chosen.length) {
  console.error(`No flyable aircraft ${only}`);
  process.exit(1);
}
const ground = args.includes('--field') ? fieldWorld(TOWN_AIRFIELD) : FLAT_WORLD;
const blowing = windFor(wind, 0);
const world: World = blowing ? windyWorld(ground, blowing) : ground;

let collections = 0;
new PerformanceObserver((list) => { collections += list.getEntries().length; }).observe({ entryTypes: ['gc'] });

// The harness allocates nothing per step: one controls object, its sticks moved between blocks
// (sticks(), so the stabiliser, mixer and rates work), and the clock in a typed array (a number
// kept in a plain variable is boxed on every change).
const controls: Controls = { ...NEUTRAL, aux: {} };
const clock = new Float64Array(1);
function fly(model: FlightModel, n: number) {
  for (let i = 0; i < n; i++) model.step(controls, STEP, world, clock[0] += STEP);
}
let moves = 0;
function sticks() {
  moves++;
  controls.roll = 0.2 * Math.sin(moves * 0.7);
  controls.pitch = 0.1 * Math.sin(moves * 0.43);
  controls.yaw = 0.1 * Math.sin(moves * 0.31);
}

/** Heap growth of a block of n steps, bytes; undefined if a collection ran in it. */
function block(model: FlightModel, n: number) {
  gc!();
  const seen = collections;
  const before = process.memoryUsage().heapUsed;
  fly(model, n);
  const grown = process.memoryUsage().heapUsed - before;
  return collections === seen ? grown : undefined;
}
const median = (v: number[]) => v.sort((a, b) => a - b)[Math.floor(v.length / 2)];

const rows: { id: string; model: string; bytes: number; micros: number; blocks: number; crashed: boolean }[] = [];
for (const a of chosen) {
  const flight = a.flight!;
  const model = createFlightModel(flight);
  // In the air, at a speed it flies at: airplanes at about their cruise, the rest hovering.
  const speed = flight.model === 'airplane' ? 16 * Math.sqrt(a.span / 1.4) : 0;
  const start = (): void => model.reset([0, 0, 0], 0, { agl: 150, speed });
  start();
  if ('assist' in model) (model as { assist: string }).assist = 'trainer';
  const hover = 'hoverOutput' in model ? (model as { hoverOutput: number }).hoverOutput
    : 'hoverLever' in model ? (model as { hoverLever: number }).hoverLever : 0.6;
  controls.throttle = hover;
  fly(model, 2400);
  const empty: number[] = [], grown: number[] = [];
  for (let i = 0; i < 5; i++) { const e = block(model, 0); if (e !== undefined) empty.push(e); }
  let crashed = false;
  for (let done = 0; done < steps; done += BLOCK) {
    if (model.state.crashed || model.state.onGround) { crashed ||= model.state.crashed; start(); fly(model, 240); }
    sticks();
    const g = block(model, BLOCK);
    if (g !== undefined) grown.push(g);
  }
  const t0 = performance.now();
  fly(model, 2400);
  const micros = (performance.now() - t0) * 1000 / 2400;
  const bytes = grown.length ? Math.max(0, (median(grown) - (empty.length ? median(empty) : 0)) / BLOCK) : NaN;
  rows.push({ id: a.id, model: flight.model, bytes, micros, blocks: grown.length, crashed });
}

console.log(`Flight step allocations: ${steps} steps each, ${wind === 'off' ? 'still air' : `${wind} wind`}, ${ground === FLAT_WORLD ? 'flat ground' : TOWN_AIRFIELD.id}`);
console.log('aircraft'.padEnd(12) + 'model'.padEnd(10) + 'bytes/step'.padStart(11) + 'µs/step'.padStart(10) + 'blocks'.padStart(8));
for (const r of rows) {
  console.log(r.id.padEnd(12) + r.model.padEnd(10) + (Number.isNaN(r.bytes) ? '?' : r.bytes.toFixed(1)).padStart(11)
    + r.micros.toFixed(2).padStart(10) + String(r.blocks).padStart(8) + (r.crashed ? '  (crashed, restarted)' : ''));
}
const over = max === undefined ? [] : rows.filter((r) => !(r.bytes <= max));
if (over.length) {
  console.error(`Over ${max} bytes per step: ${over.map((r) => r.id).join(', ')}`);
  process.exit(1);
}
