// The built-in missions (packages/core/src/data/missions), checked when loaded, and who may
// fly them.
import { AIRCRAFT, isFlyable, offeredIn, type AircraftSpec } from '../aircraft.ts';
import townAirshow from '../data/missions/town-airshow.json' with { type: 'json' };
import townDelivery from '../data/missions/town-delivery.json' with { type: 'json' };
import townEngineOut from '../data/missions/town-engine-out.json' with { type: 'json' };
import townPursuit from '../data/missions/town-pursuit.json' with { type: 'json' };
import townRescue from '../data/missions/town-rescue.json' with { type: 'json' };
import { parseMission, type Mission } from './mission.ts';

export const MISSIONS: readonly Mission[] = [townEngineOut, townRescue, townDelivery, townPursuit, townAirshow].map(parseMission);

/** A slow hover over a spot (a rescue): no airplane can hold one. */
const hovers = (mission: Mission) => mission.objectives.some((o) => o.trigger.kind === 'zone' && o.trigger.maxSpeed !== undefined);

export const findMission = (id: string): Mission | undefined => MISSIONS.find((m) => m.id === id);

/**
 * The aircraft that may fly this mission: flyable and offered in mission mode. Engine-failure
 * missions currently target airplanes (helicopters need autorotation support). The mission's
 * suggested aircraft come first, in order. A slow hover goes to helicopters and drones.
 */
export function missionAircraft(mission: Mission): AircraftSpec[] {
  const ok = AIRCRAFT.filter((a) => isFlyable(a) && offeredIn(a, 'mission')
    && (!mission.engineFailure || a.category === 'airplane') && (!hovers(mission) || a.category !== 'airplane'));
  const rank = (a: AircraftSpec) => { const i = mission.suggested?.indexOf(a.id) ?? -1; return i < 0 ? Infinity : i; };
  return ok.map((a, i) => ({ a, i })).sort((x, y) => rank(x.a) - rank(y.a) || x.i - y.i).map(({ a }) => a);
}

/** Whether a mission can start: a known mission and an aircraft that may fly it. */
export function canStartMission(missionId: string | undefined, aircraft: string | undefined): boolean {
  const mission = missionId ? findMission(missionId) : undefined;
  return !!mission && !!aircraft && missionAircraft(mission).some((a) => a.id === aircraft);
}
