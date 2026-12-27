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

function flyMission(chosen: Mission, aircraft: AircraftSpec, level: AssistLevel): string {
  const mission = missionFor(chosen, aircraft);
  const session = new FlightSession(MAPS.find((m) => m.id === mission.map)!, createFlightModel(aircraft.flight!));
  const { position, heading, agl, speed } = mission.start;
  session.assist = level;
  session.standing = false;
  session.span = aircraft.span;
  session.startAt = { position, heading };
  session.resetTo(position, heading, agl !== undefined ? { agl, speed } : undefined);
  const runner = new MissionRunner(mission, session.sim.time);
  runner.attach(session.sim, 'local');
  const done: string[] = [];
  runner.on((e) => { if (e.type === 'objective' && e.objective) done.push(e.objective); });
  const ground = (x: number, z: number) => session.sim.world.heightAt(x, z);
  const pilot = aircraft.category === 'airplane' ? new Airplane(aircraft.id, level, ground) : new Rotor(aircraft.id, level, ground);
  let last: Vec3 | undefined;
  for (let t = 0; runner.phase === 'flying' && t < (mission.timeLimit ?? 600) + 1; t += DT) {
    const { next, target } = runner.snapshot(session.sim.time);
    if (!next) break;
    session.assist = pilot.level = levelFor(next.trigger, level);
    const at = target?.position, moving = at && { position: at, velocity: at.map((x, i) => (last ? (x - last[i]) / DT : 0)) };
    last = at && [...at];
    const controls = pilot.fly(next, moving, session.aircraft.state, DT);
    session.update(DT, runner.engineOut ? withEngineOut(controls) : controls, true);
    runner.update(session.sim.time, session.aircraft.state);
  }
  const p = session.aircraft.state.position.map(Math.round);
  return runner.phase === 'complete' ? 'complete' : `${runner.reason ?? runner.phase} at ${p.join(', ')} after ${done.join(', ') || 'nothing'}`;
}

for (const mission of MISSIONS) {
  for (const aircraft of missionAircraft(mission)) {
    test(`${mission.id} can be flown with ${aircraft.id} at every level`, () => {
      for (const level of ASSIST_LEVELS) assert.equal(flyMission(mission, aircraft, level), 'complete', level);
    });
  }
}
