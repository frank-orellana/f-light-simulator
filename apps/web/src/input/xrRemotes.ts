// The Quest's hand remotes (and any WebXR controller) as input sources (docs/CONTROLLER_DB.md,
// "Quest 3 remotes"). In immersive VR the remotes are not in navigator.getGamepads(): each
// XRInputSource carries its own Gamepad (xr-standard mapping). Each hand is its own
// controller, keyed "xr:<profile>:<hand>" like a layout in the controller database, read the
// same way (axes, then buttons) and combined like the other controllers.
import { shallowRef } from 'vue';
import { mappingFromLayout } from '@f-light/core/controllers/match';
import { SEED_DB } from '@f-light/core/controllers/seed';
import { CONTROL_NAMES, InputArbiter, readControls, type Binding, type ControlName, type Controls, type Mapping, type SourceReading, type StickMode, type SwitchSteps } from '@f-light/core/input';
import { mappingInMode, type Profile } from '@f-light/core/profile';
import { knownFor } from './knownControllers';
import type { InputSource } from './sources';
import { readXrRemotes, type XrRemote } from './xrRead';

export { xrKey, type XrRemote } from './xrRead';

/** xr-standard: the trigger is the first button, after the four axes. */
const XR_TRIGGER = 4;

/**
 * The remotes' sticks spring back to the middle, so power does not stay where it was put: a
 * shipped layout's throttle moves to the trigger of the hand whose stick had it (the left in
 * Mode 2), from released (none) to pulled (full), and that stick's up and down is left free.
 * A setup the player saved is theirs, as it is. (A setting to keep it on the stick: later.)
 */
function throttleOnTrigger(m: Mapping): Mapping {
  if (!m.throttle || m.throttle.channel === XR_TRIGGER) return m;
  return { ...m, throttle: { channel: XR_TRIGGER, rest: 0, min: 0, max: 1, sign: 1 } };
}

/** The remotes seen in the last frame, for the VR channel board. */
export const xrRemotes = shallowRef<XrRemote[]>([]);

/**
 * The remotes as one input source. attach() with the immersive session; detach() when it
 * ends. A remote flies with the player's saved setup for its key, else a shipped layout, else
 * (the VR test, dev only) the looked-up layout from the seed.
 */
export function createXrRemotes(profile: () => Profile, testDefaults: () => boolean) {
  let session: XRSession | null = null;
  const arbiter = new InputArbiter();
  const steps = new Map<string, SwitchSteps>();
  const seedMappings = new Map<string, Mapping | null>();

  function seedMapping(key: string, mode: StickMode): Mapping | null {
    const id = `${key}|${mode}`;
    if (!seedMappings.has(id)) {
      const layout = SEED_DB.layouts.find((l) => l.match.key === key);
      seedMappings.set(id, layout ? mappingFromLayout(SEED_DB, layout, mode) : null);
    }
    return seedMappings.get(id)!;
  }

  function mappingFor(r: XrRemote): Mapping | null {
    const p = profile();
    const saved = mappingInMode(p.controllers[r.key], p.stickMode);
    if (saved) return saved;
    const seen = { key: r.key, id: r.profiles.join(' '), standard: false, axes: r.axes, buttons: r.buttons };
    const known = knownFor(seen, p.stickMode);
    const shipped = known?.flies ? known.profile.mapping ?? null : testDefaults() ? seedMapping(r.key, p.stickMode) : null;
    return shipped && throttleOnTrigger(shipped);
  }

  const source: InputSource & {
    attach(s: XRSession): void;
    detach(): void;
    /** Which hand's input flies control, and how (for the lesson's arrow on that remote). */
    bindings(control: ControlName): { hand: XrRemote['hand']; binding: Binding }[];
  } = {
    attach(s) { session = s; },
    detach() { session = null; xrRemotes.value = []; arbiter.reset(); steps.clear(); },
    read(): Controls | null {
      if (!session) return null;
      const remotes = readXrRemotes(session);
      xrRemotes.value = remotes;
      const readings: SourceReading[] = [];
      for (const r of remotes) {
        const m = mappingFor(r);
        if (!m) continue;
        if (!steps.has(r.key)) steps.set(r.key, {});
        // A hand binds only its own stick's controls: the other hand's are left to it.
        const bound = new Set<ControlName>(CONTROL_NAMES.filter((n) => m[n]));
        readings.push({ id: r.key, controls: readControls(r.values, m, steps.get(r.key)), bound });
      }
      return readings.length ? arbiter.read(readings) : null;
    },
    reset() { arbiter.reset(); },
    bindings(control) {
      return xrRemotes.value.flatMap((r) => {
        const binding = mappingFor(r)?.[control];
        return binding ? [{ hand: r.hand, binding }] : [];
      });
    },
  };
  return source;
}
