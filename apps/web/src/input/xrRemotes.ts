// The Quest's hand remotes (and any WebXR controller) as input sources (docs/CONTROLLER_DB.md,
// "Quest 3 remotes"). In immersive VR the remotes are not in navigator.getGamepads(): each
// XRInputSource carries its own Gamepad (xr-standard mapping). Each hand is its own
// controller, keyed "xr:<profile>:<hand>", a name of its layout in the controller database, read the
// same way (axes, then buttons) and combined like the other controllers.
import { computed, shallowRef, type ComputedRef } from 'vue';
import { mappingNamed } from '@f-light/core/controllers/layouts';
import { controlsFromMapping } from '@f-light/core/controllers/match';
import { SEED_DB } from '@f-light/core/controllers/seed';
import { CONTROL_NAMES, copyMapping, flownControls, InputArbiter, resetSteps, type Binding, type ControlName, type Controls, type InputName, type Mapping, type SourceReading, type StickMode, type SwitchSteps } from '@f-light/core/input';
import { KeptPower, type PowerNow } from '@f-light/core/power';
import { mappingInMode, type Profile } from '@f-light/core/profile';
import { knownFor } from './knownControllers';
import { buzz, type Buzz } from './haptics';
import type { InputSource } from './sources';
import { powerAt, readXrRemotes, type XrRemote } from './xrRead';

export { type XrRemote } from './xrRead';

/** The remotes seen in the last frame, for the VR channel board. */
export const xrRemotes = shallowRef<XrRemote[]>([]);

/**
 * The remotes as one input source. attach() with the immersive session; detach() when it
 * ends. A remote flies with the player's saved setup for its key, else a shipped mapping, else
 * (developers' builds, as VR is) the looked-up mapping from the seed.
 */
export function createXrRemotes(profile: () => Profile, testDefaults: () => boolean, powerNow: () => PowerNow) {
  let session: XRSession | null = null;
  const arbiter = new InputArbiter();
  const steps = new Map<string, SwitchSteps>();
  /** Each remote's power on a stick that springs back. */
  const powers = new Map<string, KeptPower>();
  const seedMappings = new Map<string, Mapping | null>();

  function seedMapping(key: string, mode: StickMode): Mapping | null {
    const id = `${key}|${mode}`;
    if (!seedMappings.has(id)) {
      const known = mappingNamed(SEED_DB, key);
      seedMappings.set(id, known ? controlsFromMapping(SEED_DB, known, mode) : null);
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
    return shipped && powerAt(shipped, p.vrPower);
  }

  /** Each remote's mapping, made again only when its setup changes: it is read every frame. */
  const mappings = new Map<string, { axes: number; buttons: number; flown: ComputedRef<Mapping | null> }>();
  function flownMapping(r: XrRemote): Mapping | null {
    let made = mappings.get(r.key);
    if (made?.axes !== r.axes || made.buttons !== r.buttons) {
      const flown = computed(() => {
        const m = mappingFor(r);
        return m && copyMapping(m); // plain, and every part of it watched
      });
      mappings.set(r.key, made = { axes: r.axes, buttons: r.buttons, flown });
    }
    return made.flown.value;
  }

  const source: InputSource & {
    attach(s: XRSession): void;
    detach(): void;
    /** Vibrates one hand's remote, or both. */
    buzz(kind: Buzz, hand?: XrRemote['hand']): void;
    /** Which hand's input flies control, and how (for the lesson's arrow on that remote). */
    bindings(control: InputName): { hand: XrRemote['hand']; binding: Binding }[];
  } = {
    attach(s) { session = s; },
    detach() { session = null; xrRemotes.value = []; arbiter.reset(); steps.clear(); powers.clear(); },
    buzz(kind, hand) {
      for (const s of session?.inputSources ?? []) {
        if (!hand || s.handedness === hand) buzz(s.gamepad, kind);
      }
    },
    read(dt: number): Controls | null {
      if (!session) return null;
      const remotes = readXrRemotes(session);
      xrRemotes.value = remotes;
      const readings: SourceReading[] = [];
      for (const r of remotes) {
        const m = flownMapping(r);
        if (!m) continue;
        if (!steps.has(r.key)) { steps.set(r.key, {}); powers.set(r.key, new KeptPower()); }
        // A hand binds only its own stick's controls: the other hand's are left to it.
        const bound = new Set<ControlName>(CONTROL_NAMES.filter((n) => m[n]));
        const controls = flownControls(r.values, m, steps.get(r.key)!);
        powers.get(r.key)!.fly(controls, r.values, m.throttle, dt, powerNow());
        readings.push({ id: r.key, controls, bound });
      }
      return readings.length ? arbiter.read(readings) : null;
    },
    reset() {
      arbiter.reset();
      for (const s of steps.values()) resetSteps(s);
      for (const key of powers.keys()) powers.set(key, new KeptPower());
    },
    bindings(control) {
      return xrRemotes.value.flatMap((r) => {
        const binding = mappingFor(r)?.[control];
        return binding ? [{ hand: r.hand, binding }] : [];
      });
    },
  };
  return source;
}
