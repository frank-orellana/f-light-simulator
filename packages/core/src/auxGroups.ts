// Which aircraft use each switch and lever (AUX_CONTROLS): the controller setup's groups, and
// which controls may share one input. A switch can drive controls of different aircraft (flaps
// on airplanes, turtle mode on drones), as only one aircraft flies at a time; never two
// controls of the same aircraft, nor one of All or Simulator, which every aircraft uses.
import { auxWay, type AuxName, type Mapping } from './input.ts';

export const AUX_GROUPS = {
  all: ['flightMode', 'rescue', 'rates'],
  drones: ['arm', 'turtle'],
  airplanes: ['flaps', 'gear', 'brake', 'parkingBrake', 'spoilers', 'trim', 'engineStop'],
  helicopter: ['collective', 'throttleHold', 'governor', 'twistGrip'],
  simulator: ['reset', 'view', 'fastForward', 'menu', 'lookSide', 'lookUp', 'resetView', 'outsideView'],
} as const satisfies Record<string, readonly AuxName[]>;
export type AuxGroup = keyof typeof AUX_GROUPS;
export const AUX_GROUP_NAMES = Object.keys(AUX_GROUPS) as AuxGroup[];

/** Groups of one kind of aircraft; the others are used by all of them. */
const ONE_AIRCRAFT: AuxGroup[] = ['drones', 'airplanes', 'helicopter'];

export function auxGroup(name: AuxName): AuxGroup {
  return AUX_GROUP_NAMES.find((g) => (AUX_GROUPS[g] as readonly AuxName[]).includes(name))!;
}

/** Whether two controls may be driven by the same input: only those of different aircraft. */
export function canShareInput(a: AuxName, b: AuxName): boolean {
  const ga = auxGroup(a), gb = auxGroup(b);
  return ga !== gb && ONE_AIRCRAFT.includes(ga) && ONE_AIRCRAFT.includes(gb);
}

/** Channels the other switches and levers hold that name may not share. */
export function auxChannelsTaken(name: AuxName, mapping: Mapping): number[] {
  const out: number[] = [];
  for (const g of AUX_GROUP_NAMES) {
    for (const n of AUX_GROUPS[g] as readonly AuxName[]) {
      const b = mapping[n];
      // A hat's other way (look up beside look sideways) leaves the channel free.
      const otherWay = !!b?.hat && !!auxWay(name) && auxWay(name) !== b.hat;
      if (b && n !== name && !canShareInput(name, n) && !otherWay) out.push(b.channel);
    }
  }
  return out;
}
