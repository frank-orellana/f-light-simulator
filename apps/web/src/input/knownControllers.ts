// The controller database at runtime (docs/CONTROLLER_DB.md, "At runtime"): the shipped
// mappings built into the game, and the known setup of the selected controller for the setup
// screens (the maker's names on its inputs, its known issues).
import { shallowRef } from 'vue';
import { validateDb, type ControllerDb } from '@f-light/core/controllers/db';
import { withModelsOf } from '@f-light/core/controllers/edit';
import { knownSetup, type KnownSetup } from '@f-light/core/controllers/defaults';
import { SHIPPED_DB } from '@f-light/core/controllers/shipped';
import { systemFromUserAgent } from '@f-light/core/controllers/system';
import type { StickMode } from '@f-light/core/input';
import type { PadSeen } from '@f-light/core/controllers/match';

/** Where the game runs, coarse: browser family and major version, OS, platform. */
export const system = systemFromUserAgent(navigator.userAgent, false, navigator.maxTouchPoints);

/** The shipped part of the database (packages/core/src/data/controllers/shipped.json). */
export const knownDb = shallowRef<ControllerDb>(SHIPPED_DB);

// Under pnpm dev, the local server's shipped models replace the same built-in ones, so a mapping
// shipped on the controller manager is tried at once, before `pnpm controllers:export`. A model
// this server never shipped (another copy did) keeps its built-in setup.
const API = import.meta.env.VITE_API_URL;
if (import.meta.env.DEV && API && !navigator.webdriver) {
  // Never the browser's copy: a mapping just changed in the controllers app shows on reload.
  fetch(`${API}/v1/controllers/shipped`, { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null))
    .then((v) => {
      const r = v && validateDb(v);
      if (r && r.ok && r.value.mappings.length) knownDb.value = withModelsOf(r.value, SHIPPED_DB);
    })
    .catch(() => { /* no server: the built-in ones stay */ });
}

const cache = new Map<string, KnownSetup | null>();
let cachedFor: ControllerDb | null = null;
/** The known setup for a connected controller in the pilot's mode, or null. */
export function knownFor(pad: PadSeen, mode: StickMode): KnownSetup | null {
  const db = knownDb.value;
  if (cachedFor !== db) { cache.clear(); cachedFor = db; }
  const key = `${pad.key}|${pad.id}|${pad.standard}|${pad.axes}|${pad.buttons}|${mode}`;
  if (!cache.has(key)) cache.set(key, knownSetup(db, pad, system, mode));
  return cache.get(key)!;
}

/** The selected controller's known setup (set by useGamepad), for the setup screens: the
 *  maker's names on its raw channels ("SA" for Axis 5) and its model, for known issues. */
export const selectedKnown = shallowRef<KnownSetup | null>(null);
