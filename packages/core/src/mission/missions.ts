// The built-in missions (packages/core/src/data/missions), checked when loaded, and who may
// fly them.
import { AIRCRAFT, isFlyable, offeredIn, spotKindOf, type AircraftSpec } from '../aircraft.ts';
import townAirshow from '../data/missions/town-airshow.json' with { type: 'json' };
import townDelivery from '../data/missions/town-delivery.json' with { type: 'json' };
import townEngineOut from '../data/missions/town-engine-out.json' with { type: 'json' };
import townPursuit from '../data/missions/town-pursuit.json' with { type: 'json' };
import townRescue from '../data/missions/town-rescue.json' with { type: 'json' };
import { parseMission, type Mission } from './mission.ts';

export const MISSIONS: readonly Mission[] = [townEngineOut, townRescue, townDelivery, townPursuit, townAirshow].map(parseMission);

/** A landing spot smaller than this (radius, m), such as a roof, has no room for an airplane to roll out. */
const AIRPLANE_LANDING = 20;

/** Whether this aircraft can do every objective: no airplane hovers or lands on a small spot, no full-size helicopter loops or rolls. */
function canFly(mission: Mission, aircraft: AircraftSpec): boolean {
  const objectives = (mission.levels ?? [{}]).flatMap((_, i) => missionFor(mission, aircraft, i + 1).objectives);
  return objectives.every(({ trigger: t }) => {
    if (aircraft.category === 'airplane') {
      return !(t.kind === 'zone' && t.maxSpeed !== undefined) && !(t.kind === 'landing' && t.zone && t.zone.radius < AIRPLANE_LANDING);
    }
    return spotKindOf(aircraft) !== 'helicopter' || t.kind !== 'manoeuvre' || (t.manoeuvre !== 'loop' && t.manoeuvre !== 'roll');
  });
}

export const findMission = (id: string): Mission | undefined => MISSIONS.find((m) => m.id === id);

/**
 * The mission as this aircraft flies it at a level (from 1; a level it does not have: the mission
 * as written): the level's start, objectives and time limit, and the kind of aircraft's own, where
 * it has any.
 */
export function missionFor(mission: Mission, aircraft: AircraftSpec, level = 1): Mission {
  const kind = spotKindOf(aircraft);
  const { variants: forKind, ...changes } = mission.levels?.[level - 1] ?? {};
  const chosen = { ...mission.variants?.[kind], ...changes, ...forKind?.[kind] };
  return Object.keys(chosen).length ? { ...mission, ...chosen } : mission;
}

/**
 * The aircraft that may fly this mission: flyable and offered in mission mode. Engine-failure
 * missions currently target airplanes (helicopters need autorotation support). The mission's
 * suggested aircraft come first, in order. An aircraft that cannot do an objective is left out.
 */
export function missionAircraft(mission: Mission): AircraftSpec[] {
  const ok = AIRCRAFT.filter((a) => isFlyable(a) && offeredIn(a, 'mission')
    && (!mission.engineFailure || a.category === 'airplane') && canFly(mission, a));
  const rank = (a: AircraftSpec) => { const i = mission.suggested?.indexOf(a.id) ?? -1; return i < 0 ? Infinity : i; };
  return ok.map((a, i) => ({ a, i })).sort((x, y) => rank(x.a) - rank(y.a) || x.i - y.i).map(({ a }) => a);
}

/** Whether a mission can start: a known mission and an aircraft that may fly it. */
export function canStartMission(missionId: string | undefined, aircraft: string | undefined): boolean {
  const mission = missionId ? findMission(missionId) : undefined;
  return !!mission && !!aircraft && missionAircraft(mission).some((a) => a.id === aircraft);
}
