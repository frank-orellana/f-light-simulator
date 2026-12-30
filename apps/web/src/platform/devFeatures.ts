// The developer features a preview build may be made with (pnpm preview --dev, or one by one; apps/web/devFeatures.ts):
// a snapshot of the latest to test on, which does not reload as code changes. The dev server has them all; so does a played
// pnpm bench --serve build, whose measuring pages (?bench) have none, as every other build a benchmark makes; no other build any.
import { measures } from './api';

const { DEV } = import.meta.env;

/** Places not published yet, and unreleased modes, aircraft and maps. */
export const SHOW_DRAFTS: boolean = DEV || (!measures && !!import.meta.env.DEV_DRAFTS);
/** The flight log: the last minutes flown can be saved, opened and played. */
export const FLIGHT_LOG: boolean = DEV || (!measures && !!import.meta.env.DEV_FLIGHT_LOG);
/** The frame rate shown from the start; it can be turned off. */
export const FRAME_RATE: boolean = DEV || (!measures && !!import.meta.env.DEV_FRAME_RATE);
/** VR: a headset's browser may enter it. */
export const VR: boolean = DEV || (!measures && !!import.meta.env.DEV_VR);
/** A preview build with any of them. */
export const SNAPSHOT: boolean = !DEV && (SHOW_DRAFTS || FLIGHT_LOG || FRAME_RATE || VR);
