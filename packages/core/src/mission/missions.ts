// The built-in missions (packages/core/src/data/missions), checked when loaded, and who may
// fly them.
import { AIRCRAFT, isFlyable, offeredIn, type AircraftSpec } from '../aircraft.ts';
import townEngineOut from '../data/missions/town-engine-out.json' with { type: 'json' };
import { parseMission, type Mission } from './mission.ts';

export const MISSIONS: readonly Mission[] = [parseMission(townEngineOut)];

export const findMission = (id: string): Mission | undefined => MISSIONS.find((m) => m.id === id);

/**
 * The aircraft that may fly this mission: flyable and offered in mission mode. Engine-failure
 * missions currently target airplanes (helicopters need autorotation support). The mission's
 * suggested aircraft come first, in order.
 */
export function missionAircraft(mission: Mission): AircraftSpec[] {
  const ok = AIRCRAFT.filter((a) => isFlyable(a) && offeredIn(a, 'mission')
    && (!mission.engineFailure || a.category === 'airplane'));
  const rank = (a: AircraftSpec) => { const i = mission.suggested?.indexOf(a.id) ?? -1; return i < 0 ? Infinity : i; };
  return ok.map((a, i) => ({ a, i })).sort((x, y) => rank(x.a) - rank(y.a) || x.i - y.i).map(({ a }) => a);
}

/** Whether a mission can start: a known mission and an aircraft that may fly it. */
export function canStartMission(missionId: string | undefined, aircraft: string | undefined): boolean {
  const mission = missionId ? findMission(missionId) : undefined;
  return !!mission && !!aircraft && missionAircraft(mission).some((a) => a.id === aircraft);
}
