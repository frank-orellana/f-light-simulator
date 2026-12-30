// The camera views by name, apart from the cameras (cameras.ts): the setup screens name them, also in
// the controllers app, which must not load the 3D engine for it.
/** ground: standing beside the runway; cockpit: pilot's seat or FPV camera; onboard: an RC airplane's or helicopter's camera, on the model; chase: follows behind. */
export const VIEWS = ['ground', 'cockpit', 'onboard', 'chase'] as const;
export type View = typeof VIEWS[number];
/** The view after this one in an aircraft's list (all of them by default); from one not in it, its first. */
export const nextView = (view: View, views: readonly View[] = VIEWS) => views[(views.indexOf(view) + 1) % views.length];
