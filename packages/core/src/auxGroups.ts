// Which aircraft use each switch and lever (AUX_CONTROLS): the controller setup's groups, and
// which controls may share one input. A switch can drive controls of different aircraft (flaps
// on airplanes, turtle mode on drones), as only one aircraft flies at a time; never two
// controls of the same aircraft, nor one of All or Simulator, which every aircraft uses.
import { AUX_NAMES, CONTROL_NAMES, type AuxName, type Binding, type InputName, type Mapping } from './input.ts';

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

/** Only what one kind of aircraft uses: its sticks, its own switches and those of every aircraft. */
export function mappingOf(kind: AuxGroup, mapping: Mapping): Mapping {
  return Object.fromEntries(Object.entries(mapping).filter(([name]) => {
    if ((CONTROL_NAMES as readonly string[]).includes(name)) return true;
    const group = auxGroup(name as AuxName);
    return group === kind || !ONE_AIRCRAFT.includes(group);
  })) as Mapping;
}

/** Whether two controls may be driven by the same input: only those of different aircraft. */
export function canShareInput(a: AuxName, b: AuxName): boolean {
  const ga = auxGroup(a), gb = auxGroup(b);
  return ga !== gb && ONE_AIRCRAFT.includes(ga) && ONE_AIRCRAFT.includes(gb);
}

/** The control that keeps this input from name: one that uses it, and may not share it. */
export function inputUser(name: InputName, input: Binding, mapping: Mapping): InputName | undefined {
  const isStick = (n: InputName) => (CONTROL_NAMES as readonly InputName[]).includes(n);
  return [...CONTROL_NAMES, ...AUX_NAMES].find((n) => {
    const b = mapping[n];
    if (!b || n === name || (!isStick(n) && !isStick(name) && canShareInput(name as AuxName, n as AuxName))) return false;
    if (b.hat) return b.channel === input.channel && (!input.hat || b.hat === input.hat);
    return b.channel === input.channel || b.opposite?.channel === input.channel || !!b.each?.includes(input.channel);
  });
}

/** The inputs held by the sticks, and by the switches and levers name may not share one with:
 *  raw channels, and for a hat which of its ways ("9x"), as its other way is free. */
export function inputsTaken(name: AuxName, mapping: Mapping): { channels: number[]; hats: string[] } {
  const channels: number[] = [], hats: string[] = [];
  for (const n of [...CONTROL_NAMES, ...AUX_NAMES.filter((a) => a !== name && !canShareInput(name, a))]) {
    const b = mapping[n];
    if (b?.hat) hats.push(b.channel + b.hat);
    else if (b) channels.push(b.channel, ...(b.opposite ? [b.opposite.channel] : []), ...(b.each ?? []));
  }
  return { channels, hats };
}
