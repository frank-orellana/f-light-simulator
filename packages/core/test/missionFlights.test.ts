// Every built-in mission can be flown to its end by every aircraft it offers, at every assist
// level: a scripted pilot (testPilot.ts) does it, with the sticks alone. A mission, an aircraft or
// a level that fails here asks for something the aircraft cannot do, or needs a better pilot.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFlightModel, type AircraftSpec } from '../src/aircraft.ts';
import { ASSIST_LEVELS, type AssistLevel } from '../src/assist.ts';
import { MAPS } from '../src/maps.ts';
import type { Vec3 } from '../src/math.ts';
import type { Mission } from '../src/mission/mission.ts';
import { MISSIONS, missionAircraft, missionFor } from '../src/mission/missions.ts';
import { MissionRunner, withEngineOut } from '../src/mission/runner.ts';
import { FlightSession } from '../src/session.ts';
import { Airplane, Rotor } from './testPilot.ts';

const DT = 1 / 60;

/** The level the mission's card offers for its next figure, where the chosen one cannot fly it. */
function levelFor(trigger: Mission['objectives'][number]['trigger'], level: AssistLevel): AssistLevel {
  if (trigger.kind !== 'manoeuvre') return level;
  if (trigger.manoeuvre === 'loop' || trigger.manoeuvre === 'roll') return level === 'easy' || level === 'trainer' ? 'sport' : level;
  return level === 'easy' ? 'trainer' : level;
}

/** A flap call as it first showed: the notch, where the aircraft was, and its track over the ground. */
interface Called { notch: number; position: Vec3; track: number }

/**
 * Flies a mission as this aircraft has it, lowering the flaps as the mission calls for them;
 * touched is where it first came down.
 */
function flyMission(mission: Mission, aircraft: AircraftSpec, level: AssistLevel): { result: string; touched?: Vec3; calls: Called[] } {
  const session = new FlightSession(MAPS.find((m) => m.id === mission.map)!, createFlightModel(aircraft.flight!));
  const { position, heading, agl, speed } = mission.start;
  session.assist = level;
  session.standing = false;
  session.span = aircraft.span;
  session.startAt = { position, heading };
  session.resetTo(position, heading, agl !== undefined ? { agl, speed } : undefined);
  const runner = new MissionRunner(mission, session.sim.time, aircraft.flight);
  const notches = aircraft.flight?.model === 'airplane' ? (aircraft.flight.spec.wing.flap?.glide?.ratios.length ?? 1) - 1 : 0;
  const calls: Called[] = [];
  let flaps = 0;
  runner.attach(session.sim, 'local');
  const done: string[] = [];
  runner.on((e) => { if (e.type === 'objective' && e.objective) done.push(e.objective); });
  let touched: Vec3 | undefined;
  session.sim.on((e) => { if (e.type === 'landing') touched ??= [...session.aircraft.state.position]; });
  const ground = (x: number, z: number) => session.sim.world.heightAt(x, z);
  const pilot = aircraft.category === 'airplane' ? new Airplane(aircraft.id, level, ground) : new Rotor(aircraft.id, level, ground);
  let last: Vec3 | undefined;
  for (let t = 0; runner.phase === 'flying' && t < (mission.timeLimit ?? 600) + 1; t += DT) {
    const { next, target, flaps: call } = runner.snapshot(session.sim.time);
    if (!next) break;
    if (call && call.notch !== calls.at(-1)?.notch) {
      const { position: p, velocity: [vx, , vz] } = session.aircraft.state;
      calls.push({ notch: call.notch, position: [...p], track: Math.atan2(vx, vz) });
      flaps = call.notch / notches;
    }
    session.assist = pilot.level = levelFor(next.trigger, level);
    const at = target?.position, moving = at && { position: at, velocity: at.map((x, i) => (last ? (x - last[i]) / DT : 0)) };
    last = at && [...at];
    const flown = pilot.fly(next, moving, session.aircraft.state, DT);
    const controls = flaps ? { ...flown, aux: { ...flown.aux, flaps } } : flown;
    session.update(DT, runner.engineOut ? withEngineOut(controls) : controls, true);
    runner.update(session.sim.time, session.aircraft.state);
  }
  const p = session.aircraft.state.position.map(Math.round);
  const result = runner.phase === 'complete' ? 'complete' : `${runner.reason ?? runner.phase} at ${p.join(', ')} after ${done.join(', ') || 'nothing'}`;
  return { result, touched, calls };
}

for (const mission of MISSIONS) {
  for (const aircraft of missionAircraft(mission)) {
    test(`${mission.id} can be flown with ${aircraft.id} at every level`, () => {
      for (const level of ASSIST_LEVELS) assert.equal(flyMission(missionFor(mission, aircraft), aircraft, level).result, 'complete', level);
    });
  }
}

// An engine failure's levels, gliding all the way (the pilot never opens the throttle, so the
// powered seconds before the failure are spare): each comes down on the runway, and still
// does from a start somewhat lower or higher.
const HEIGHT_MARGIN = 0.15;
for (const mission of MISSIONS.filter((m) => m.engineFailure)) {
  for (const [i] of (mission.levels ?? []).entries()) {
    for (const aircraft of missionAircraft(mission)) {
      test(`${mission.id} level ${i + 1} is landed by ${aircraft.id} on the runway, with height to spare either way`, () => {
        const chosen = missionFor(mission, aircraft, i + 1);
        const { start } = chosen;
        for (const share of [1 - HEIGHT_MARGIN, 1, 1 + HEIGHT_MARGIN]) {
          const agl = start.agl! * share;
          const at = { ...chosen, start: { ...start, position: [start.position[0], agl, start.position[2]] as Vec3, agl } };
          for (const level of share === 1 ? ASSIST_LEVELS : (['easy', 'trainer'] as const)) {
            const { result, touched, calls } = flyMission(at, aircraft, level);
            const where = `${level} from ${Math.round(agl)} m`;
            assert.equal(result, 'complete', where);
            // The town's main runway: 700 by 18 m, along z at x 70.
            assert.ok(Math.abs(touched![0] - 70) <= 9 && Math.abs(touched![2]) <= 350, `${where}: touched down at ${touched!.map(Math.round).join(', ')}`);
            // Flaps: each notch once, in order, on the runway's line, never before; an airplane
            // without flaps hears of none. From the design height all of them are called.
            const notches = calls.map((c) => c.notch);
            assert.deepEqual(notches, notches.map((_, n) => n + 1), where);
            if (aircraft.id !== 'tourer') assert.equal(calls.length, 0, where);
            else if (share >= 1) assert.ok(calls.length > 0, `${where}: no flaps called`);
            for (const c of calls) assert.ok(Math.abs(c.position[0] - 70) <= 60 && Math.abs(Math.cos(c.track)) >= 0.86,
              `${where}: flaps ${c.notch} called at ${c.position.map(Math.round).join(', ')}`);
          }
        }
      });
    }
  }
}
