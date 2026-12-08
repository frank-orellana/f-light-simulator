// Runs the behaviour cases in cases/airplanes.json (see "about" there).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createFlightModel, findAircraft } from '../src/aircraft.ts';
import { NEUTRAL, type Controls } from '../src/input.ts';
import { rotate } from '../src/math.ts';
import { FLAT_WORLD } from '../src/world.ts';

type Range = [number, number];
type Value = number | Range; // held, or ramped from..to
interface Case {
  name: string;
  aircraft: string;
  start: 'parked' | { height: number; speed: number };
  inputs: ({ seconds: number } & Partial<Record<'throttle' | 'roll' | 'pitch' | 'yaw', Value>>)[];
  expect: Partial<Record<'speed' | 'climb' | 'height' | 'bank' | 'rollRate' | 'yawRate' | 'glideRatio' | 'minFlyingSpeed'
    | 'rpm' | 'thrust', Range>>
    & { onGround?: boolean; crashed?: boolean };
}

const { cases } = JSON.parse(readFileSync(new URL('cases/airplanes.json', import.meta.url), 'utf8')) as { cases: Case[] };
const DT = 1 / 240;
const DEG = 180 / Math.PI;

for (const c of cases) {
  test(c.name, () => {
    const model = createFlightModel(findAircraft(c.aircraft)!.flight!);
    model.reset([0, 0, 0]);
    const s = model.state;
    if (c.start !== 'parked') {
      Object.assign(s, { onGround: false });
      s.position[1] = c.start.height;
      s.velocity[2] = c.start.speed;
    }
    let minFlyingSpeed = Infinity;
    for (const stretch of c.inputs) {
      const steps = Math.round(stretch.seconds / DT);
      for (let i = 0; i < steps; i++) {
        const controls: Controls = { ...NEUTRAL };
        for (const name of ['throttle', 'roll', 'pitch', 'yaw'] as const) {
          const v = stretch[name];
          if (v !== undefined) controls[name] = typeof v === 'number' ? v : v[0] + (v[1] - v[0]) * (i / steps);
        }
        model.step(controls, DT, FLAT_WORLD);
        if (s.velocity[1] > -3) minFlyingSpeed = Math.min(minFlyingSpeed, Math.hypot(...s.velocity));
      }
    }
    const horizontal = Math.hypot(s.velocity[0], s.velocity[2]);
    const measured = {
      speed: Math.hypot(...s.velocity),
      climb: s.velocity[1],
      height: s.position[1],
      bank: Math.asin(-rotate(s.orientation, [1, 0, 0])[1]) * DEG,
      rollRate: -s.rates[2] * DEG,
      yawRate: s.rates[1] * DEG,
      rpm: s.power?.rpm ?? NaN,
      thrust: s.power?.thrust ?? NaN,
      glideRatio: horizontal / Math.max(1e-6, -s.velocity[1]),
      minFlyingSpeed,
    };
    const { onGround, crashed, ...ranges } = c.expect;
    if (onGround !== undefined) assert.equal(s.onGround, onGround, 'onGround');
    if (crashed !== undefined) assert.equal(s.crashed, crashed, 'crashed');
    for (const [key, [low, high]] of Object.entries(ranges) as [keyof typeof measured, Range][]) {
      const v = measured[key];
      assert.ok(v >= low && v <= high, `${key} ${v.toFixed(2)} not in [${low}, ${high}]`);
    }
  });
}
