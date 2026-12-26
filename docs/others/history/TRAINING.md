# History: docs/TRAINING.md

Moved out of docs/TRAINING.md on 2026-12-26. Not default reading.

## Intro: code built and still to build (as of 2026-12-23)

Code already built:
- `packages/core/src/data/tutorials.json` and `packages/core/src/tutorials.ts` (tracks,
  lessons, allowed aircraft/maps, default assist level)
- `packages/core/src/map.ts`, `town.ts`, `flightModel.ts`, `session.ts`, `contacts.ts`
  (named map anchors, airborne spawns, main-wheel braking)
- `packages/core/src/training.ts` (lesson step engine, goal evaluators including `pursuit`,
  checkpoints, `lockControls`, `speedGuide`, `trackGuide`, live center coaching cues `liveCue`,
  persistent full-course guide splines, weighted 70% grading, `TrainingSnapshot`)
- `packages/core/src/lessons/` (`rcPlane.ts`, `realPlane.ts`, `rcHeli.ts`, `realHeli.ts`,
  `fpvDrone.ts`, `lessons.ts` — all 24 lessons across 5 tracks, covered by `pnpm test`;
  unplaytested tracks gated via `comingSoon` in `data/tutorials.json`)
- `packages/core/src/achievements.ts`, `progress.ts`, `gameAccount.ts` (lesson & track
  achievements, monotonic `Profile.progress` with `bestScore` & `bestTime`, `GameAccountBridge`)
- `apps/web/src/render/training.ts` and `scene.ts` (static Fresnel neon-tube gates — standing
  arches on the ground, full rings in the sky — slim persistent `CreateTube` guide lines,
  zones, hover volumes, blue/green/orange path boxes, neon pursuit orbs, quality-scaled
  whitelisted `GlowLayer` on main camera only, pulsing control-surface highlights & pointers)
- `apps/web/src/ui/StartMenu.vue` (`training` screen per `docs/design/source/Training.dc.html`),
  `TrainingHud.vue`, `TrainingSummary.vue`, `VirtualStick.vue` (controller-aware cues, center
  live coaching pill, Restart step / Restart lesson, speed/steer stick feedback, 4 s fail
  countdown, manual view-switch preservation, graded summary card)
- `apps/web/src/platform/gameAccount.ts` (local web stub) and `apps/web/src/i18n/locales/{en,es}.ts`
  (full English & Spanish copy for all 5 tracks and 24 lessons)

Code still to build:
- The rest of Phase 6 (the in-world board is built in `render/xrPanels.ts`; see the plan)
- Optional leaderboards / account sync (paired with Accounts and online)

## What is already built vs what is missing

| Piece | Status | Notes |
|---|---|---|
| Track & lesson catalogue | Built | 5 tracks, 24 lessons in `data/tutorials.json` and `tutorials.ts`; all 5 tracks have flyable aircraft on `town`. |
| Achievements & offline progress | Built | `progress.ts` (`completedAt`, `bestStep`, `bestScore`, `bestTime`, `aircraft`), `achievements.ts` (lesson + incremental track unlocks), `mergeProgress`, `syncAchievements`. |
| Training start menu | Built | `StartMenu.vue` (`training` screen redesigned per `Training.dc.html`): track pill counters, auto-select next unfinished lesson, score/time status pills, live aircraft preview, locked lesson assist. |
| Lesson execution engine | Built | `packages/core/src/training.ts` wired into `App.vue`: all goal primitives (including `pursuit`), `lockControls`, `speedGuide`, `trackGuide`, 4 s fail countdown, weighted 70% grading, and `recordTutorialStep` / `recordTutorialScore` / `recordTutorialCompletion`. |
| Map spawn anchors & airborne starts | Built | Named anchors (`rcStrip`, `rcPad`, `mainRunway`, `apron`, `roof`) on `TOWN_AIRFIELD`; optional `SpawnOptions` (`agl`, `speed`) on all three flight models and `FlightSession.resetTo()`. |
| 3D training visuals | Built | `apps/web/src/render/training.ts`: static Fresnel neon-tube gates (standing arches on ground, full rings in sky), slim persistent `CreateTube` course guide lines, ground zones, hover cylinders, blue/green/orange path boxes, neon pursuit orb, pulsing control-surface highlights + pointers, and quality-scaled main-camera `GlowLayer` (off on `low` and outside training). |
| All 5 lesson tracks (24 lessons) | Built | `packages/core/src/lessons/{rcPlane,realPlane,rcHeli,realHeli,fpvDrone}.ts` + `en.ts`/`es.ts`. All 5 RC plane lessons are enabled; the other 4 tracks are authored and unit-tested with real flight models and gated via `comingSoon` in `data/tutorials.json` until live-playtested. |
| Training pursuit | Built | Catmull-Rom spline neon orb with adaptive rubber-banding and continuous guide line, integrated into `rc-plane-turns`, `fpv-drone-forward`, and `rc-heli-forward`. |
| Flat-screen HUD & graded summary | Built | `TrainingHud.vue` (controller-aware cues, center `liveCue` pill, Restart step & Restart lesson, live timer, warnings, 4 s fail countdown), `VirtualStick.vue` (green speed-reached & steer cues), `TrainingSummary.vue` (70% pass-mark bar, score breakdown, Replay / Next lesson / Menu). |
| WebXR in-world board (`xrPanels.ts`) | Partial (Phase 6) | The step's card on a board left of the readouts, the live cue on the readouts, the result card with Next lesson, Replay and Leave VR as a menu; Restart step and Skip in the paused menu. Same words as the flat card (`ui/trainingCopy.ts`). Untried on a headset. |
| Telemetry, leaderboards & account sync | Partial | First visit opens the `mode` screen; `bestScore`/`bestTime` stored locally; `tutorial_start`/`tutorial_finish` telemetry events are sent (built); leaderboards and account login/sync wait on Accounts & online. |

## Core architecture (`packages/core`)

### Module layout & seams

```
packages/core/src/
  tutorials.ts          (existing) Track & lesson catalogue from data/tutorials.json
  achievements.ts       (existing) Canonical achievement IDs + store overrides
  progress.ts           (existing) Offline Progress, monotonic merge, unlocks
  gameAccount.ts        (existing) Platform sync bridge contract
  training.ts           (new)      TrainingRunner state machine, goal evaluators,
                                   pursuit orb solver, TrainingSnapshot
  lessons/              (new)      Pure data definitions per track:
    rcPlane.ts                     rc-plane-* lessons
    realPlane.ts                   real-plane-* lessons
    rcHeli.ts                      rc-heli-* lessons
    realHeli.ts                    real-heli-* lessons
    fpvDrone.ts                    fpv-drone-* lessons
    index.ts                       Lookup by tutorial id
```

Keeping lesson definitions in typed pure-TS data modules (or JSON validated by tests) keeps
them tree-shakeable, strongly typed against goal primitives, engine-neutral, and testable
without a browser.

### Minimal seams needed in existing core modules

1. **Map spawn anchors (`packages/core/src/map.ts`, `town.ts`):**
   Currently `FieldMap` has only one `start` and `startHeading`. Add an optional
   `anchors?: Record<string, { position: Vec3; heading: number; pilot?: Vec3 }>` on
   `FieldMap` (or derive named anchors cleanly for `town`):
   - `rcStrip`: `[0, 0, -40]`, heading `0`, pilot `[-8, 1.7, -28]` (current `TOWN_AIRFIELD.start`)
   - `mainRunway`: `[70, 0, -300]`, heading `0` (south threshold of the 700 m runway, for `tourer`)
   - `apron`: `[100, 0, -15]`, heading `0` (concrete apron, for `heliPiston` hover & approach)
   - `rcPad`: `[0, 0, -10]`, heading `0`, pilot `[-12, 1.7, -30]` (open hover spot directly in front of the RC pilot)
   - `roof`: `[-42, 6, -20]`, heading `0` (flat office roof 6 m up, optional precision landing target)
   Using named anchors means lessons stay portable when `marshfield` or future maps add the
   same anchor names.

2. **Airborne spawns (`packages/core/src/flightModel.ts`, `session.ts`):**
   `FlightModel.reset(at, heading)` currently always parks the aircraft stationary on the
   ground. Extend it with an optional third argument:
   ```ts
   export interface SpawnOptions {
     /** Height above ground at `at` (m). Absent or 0: parked on the ground. */
     agl?: number;
     /** Initial forward airspeed along `heading` (m/s). */
     speed?: number;
   }
   ```
   When `agl > 0`, each flight model (`ComponentAirplane`, `Quadcopter`, `Helicopter`) sets
   `position = [at[0], at[1] + agl, at[2]]`, `velocity` along `heading` at `speed`,
   `onGround = false`, and spins up props/rotors to match cruise/hover so airborne lessons
   (turns, circuits, approaches, acro) start smoothly without an initial nose-dive or rotor
   droop.

3. **Training-aware reset in `FlightSession` (`packages/core/src/session.ts`):**
   `FlightSession` stays focused on free flight and physics stepping. Either:
   - Pass an optional `TrainingRunner` to `FlightSession` (or let `TrainingRunner` wrap/observe
     `FlightSession` via `sim.on` + `update(dt, state, controls)`).
   - When a lesson is active, crashing or exceeding a step's failure bound triggers the
     **step checkpoint reset** (putting the aircraft back at the current step's spawn pose
     after a short `CRASH_RESET` pause, or immediately on manual Reset) rather than always
     returning to `map.start`.

### Lesson & step schema (`packages/core/src/training.ts`)

Every lesson is a list of ordered `LessonStep`s plus lesson-level defaults:

```ts
export interface SpawnPose {
  /** Named map anchor (e.g. 'rcStrip', 'mainRunway', 'apron'); defaults to map.start. */
  anchor?: string;
  /** Offset from the anchor in the anchor's local frame: [right, agl, forward] (m). */
  offset?: Vec3;
  /** Heading offset from the anchor's heading (rad). */
  headingOffset?: number;
  /** Initial forward speed (m/s) for airborne starts. */
  speed?: number;
}

export interface ControlHint {
  control: 'roll' | 'pitch' | 'yaw' | 'throttle' | 'collective' | 'flaps' | 'arm';
  /** -1 negative/down, 1 positive/up, 0 centre/hold. */
  direction: -1 | 0 | 1;
}

export interface LessonDefinition {
  id: string; // matches TutorialSpec.id in data/tutorials.json
  /** Preferred camera view on flat screens; WebXR uses 'ground' or 'cockpit' only. */
  recommendedView: 'ground' | 'cockpit';
  /** Initial spawn for step 1 (and default checkpoint if a step omits its own). */
  spawn: SpawnPose;
  /** Optional perimeter override around the anchor (m) so straying resets sooner. */
  areaRadius?: number;
  steps: readonly LessonStep[];
}

export interface LessonStep {
  id: string;
  /** Locale key under `training.steps.<lessonId>.<stepId>` (prompt + optional stuck hint). */
  promptKey: string;
  /** Optional visual cue on sticks/yoke/key hints. */
  controlHint?: ControlHint;
  /** Seconds without progress before showing the step's extra hint. */
  hintAfter?: number;
  /** Spawn pose used if the pilot crashes or resets during this step. */
  checkpoint?: SpawnPose;
  /** Reset the aircraft to `checkpoint` automatically when entering this step (e.g. jump to final approach). */
  teleportOnEnter?: boolean;
  /** 3D markers shown during this step (resolved against the anchor). */
  markers?: readonly StepMarkerSpec[];
  /** Completion predicate (may hold a timer). */
  goal: StepGoal;
  /** Optional soft failures (e.g. left runway while taxiing, vortex ring, wrong assist). */
  fail?: readonly StepFail[];
}
```

### Composable goal primitives

Every lesson in all five tracks (plus pursuit) is built from nine small, testable goal
primitives — and `gateSequence` directly lays the groundwork for **Race mode** later:

| Goal kind | Parameters | Evaluates true when… | Used by |
|---|---|---|---|
| `control` | `control`, `min` or `max`, `holdSeconds?` | Named control input crosses threshold (and holds if set). | Pre-flight stick checks, flaps deployment, disarm/throttle cut. |
| `zone` | `center` (anchor-local), `shape: 'circle' \| 'rect'`, `size`, `maxAgl?`, `holdSeconds?` | Aircraft is inside the horizontal footprint (and below `maxAgl` if given) for `holdSeconds`. | Taxi boxes, hold-short lines, hover pads, landing zones. |
| `gateSequence` | `gates: { at, heading, radius, height? }[]`, `ordered: true` | Aircraft crosses each gate's plane within `radius` in order, moving roughly forward through it (segment-plane intersection across the 240 Hz step so fast planes never tunnel through). | Taxi gates, climb corridors, circuits, FPV slalom, approach tunnels. |
| `altitude` | `minAgl?`, `maxAgl?`, `holdSeconds?` | Height above ground stays in `[minAgl, maxAgl]` for `holdSeconds`. | Climb targets, circuit altitude, FPV height rings. |
| `speed` | `min?`, `max?`, `kind: 'air' \| 'ground'`, `holdSeconds?` | Speed stays in range for `holdSeconds`. | Rotation speed, cruise speed, taxi speed limit, full stop. |
| `heading` | `targetOffset` or `turnDelta`, `tolerance`, `holdSeconds?` | Aircraft turns by cumulative signed `turnDelta` (e.g. ±90°, 180°, 360°) or holds a heading relative to anchor/pilot. | Level turns, RC heli side-in / nose-in yaw, crosswind/downwind legs. |
| `hover` | `center`, `radius`, `minAgl`, `maxAgl`, `maxSpeed`, `maxBank?`, `yawRelativeToPilot?`, `holdSeconds` | Aircraft stays inside a 3D hover cylinder at low horizontal/vertical speed (and optional orientation relative to `map.pilot`) for `holdSeconds`. | RC heli tail-in / side-in / nose-in, real heli hover, FPV drone hover. |
| `landing` | `zone`, `maxSinkRate`, `stopSpeed` | Aircraft touches down (`onGround && !crashed`) inside `zone` below `maxSinkRate` and slows below `stopSpeed` (tolerating small idle creep where no wheel brakes exist yet). | All landing lessons (planes, helis, drones). |
| `pursuit` | `path: PursuitPath`, `captureRadius`, `targetSeconds` | Aircraft stays within `captureRadius` of the moving 3D orb for cumulative `targetSeconds` (or completes a lap within tolerance). | Training pursuit drills, RC turns, FPV flow, heli circuits. |
| `all` / `any` | `goals: StepGoal[]`, `holdSeconds?` | All (or any) child goals hold simultaneously (or consecutively when `sequential: true`). | Combined checks, e.g. climb height + heading + speed. |

### `TrainingSnapshot` (the UI & 3D contract)

`TrainingRunner.snapshot()` returns a plain object read by both `apps/web/src/render/training.ts`
and `apps/web/src/ui/TrainingHud.vue` (or `render/xrPanels.ts` in WebXR):

```ts
export interface TrainingMarker {
  id: string;
  kind: 'gate' | 'zone' | 'volume' | 'path' | 'orb' | 'pointer';
  state: 'active' | 'next' | 'passed' | 'warning';
  /** World-space metres (x right, y up, z forward). */
  position: Vec3;
  /** Optional orientation (rad) or dimensions/points depending on kind. */
  heading?: number;
  pitch?: number;
  radius?: number;
  size?: Vec3;
  points?: readonly Vec3[];
  /** 0..1 continuous fill (e.g. hover hold progress or pursuit capture ring). */
  progress?: number;
}

export interface TrainingSnapshot {
  tutorialId: string;
  trackId: TutorialTrackId;
  phase: 'running' | 'step_complete' | 'lesson_complete' | 'failed';
  stepIndex: number;       // 0-based
  stepCount: number;
  stepId: string;
  promptKey: string;
  /** Non-null once the pilot has been stuck for `hintAfter` seconds. */
  hintKey: string | null;
  /** Structured values for i18n formatting (e.g. remaining hold seconds, gates passed). */
  promptParams: Record<string, number | string>;
  /** 0..1 progress of the active step (gates done, hold timer, or pursuit time). */
  stepProgress: number;
  controlHint: ControlHint | null;
  /** Soft warning key (e.g. 'lowRpm', 'vortexRing', 'assistMismatch', 'tooFast'). */
  warningKey: string | null;
  /** Reason key when phase === 'failed' (before checkpoint reset). */
  failKey: string | null;
  /** 3D world-space objects to render in Babylon. */
  markers: readonly TrainingMarker[];
  /** Elapsed lesson time (s) and attempt count, shown on the completion summary. */
  elapsed: number;
  attempts: number;
  /** Next lesson in the same track, if any (for the "Next lesson" button). */
  nextTutorialId: string | null;
}
```

Because `TrainingSnapshot` contains world-space positions in SI metres and i18n keys with
structured parameters, the 3D renderer, the flat Vue HUD, and a future WebXR 3D board are
all thin, stateless views over the exact same data.

## Training pursuit, how it works (original text)

### How it works in `packages/core`

- **Parametric path (`PursuitPath`):** Closed or open Catmull-Rom spline (or analytical
  oval / figure-8 / slalom) defined relative to a map anchor and ground height
  (`heightAt(map, x, z) + agl`), so the orb never clips into terrain or trees.
- **Class-matched speed & adaptive pacing:** Each pursuit defines a `baseSpeed` suited to
  the aircraft class (~6 m/s for Whoop/RC Heli, ~12–14 m/s for Cadet/Kestrel, ~35–40 m/s
  for Tourer, ~18 m/s for Racer 5) plus gentle **rubber-banding**:
  - Ahead of the aircraft by more than `leadDistance`: the orb slows down (to a safe
    minimum speed above the aircraft's stall speed!) so the pilot can catch up instead of
    losing sight of it.
  - Inside `captureRadius`: the orb cruises smoothly along the path and increments the
    capture timer/score.
  - Pilot overtakes the orb: the orb accelerates gently ahead so it always stays in front
    as a guide rather than behind the tail.
- **100% 3D feedback (`apps/web/src/render/training.ts`):**
  - Glowing sphere with an outer halo ring that fills from 0° to 360° as `progress` rises.
  - Shifts from amber (outside capture range) to bright cyan/green (locked in range).
  - Short fading ribbon / dotted breadcrumb trail ahead of and behind the orb so the pilot
    can read upcoming turns early (especially helpful in RC Ground view and FPV).
- **Where it fits:**
  1. As a step inside existing lessons (`rc-plane-turns`, `rc-heli-forward`,
     `fpv-drone-forward`) where following a smooth path teaches turns and spatial
     orientation better than text alone.
  2. As a dedicated pursuit lesson or selectable drill per track later (adding an entry in
     `data/tutorials.json` is purely data-driven).

## 3D training visuals (`apps/web/src/render/training.ts`)

Race mode will share these: the gate crossing test moves to core `gates.ts`, and the neon
materials, GlowLayer and guide tube to `render/neon.ts` (see [RACING.md](../../RACING.md)).

All spatial visuals are owned by one lightweight Babylon module updated each frame from
`TrainingSnapshot.markers`:

- **Gates (`kind: 'gate'`):** Octagonal or 16-segment torus / thin frame mesh oriented to
  `heading` and `pitch`, with inner directional chevron arrows showing the entry side.
  - `active`: bright orange/amber unlit material (subtle pulse).
  - `next`: muted translucent white/blue so the pilot can anticipate the next turn.
  - `passed`: brief green flash, then hidden/recycled from pool.
- **Ground zones (`kind: 'zone'`):** Flat disc or rectangle raised 4 cm above the surface
  (using `inFront()` / depth offset as `render/field.ts` does for runway markings to avoid
  z-fighting) with a high-contrast border ring (e.g. H-pad circle for helicopters, runway
  touchdown box for planes).
- **Hover volumes (`kind: 'volume'`):** Translucent vertical cylinder/box with a crisp
  base ring and top ring; an inner ring rises or fills with `progress` (0..1) while the
  pilot holds steady.
- **Paths & glideslopes (`kind: 'path'`):** Low-poly chevron markers spaced along the
  approach or taxi line, animated with a gentle wave along the direction of travel.
- **Pursuit orb (`kind: 'orb'`):** Low-poly icosphere + billboarded progress ring + ribbon
  trail.
- **3D pointer (`kind: 'pointer'`):** Small unlit 3D arrow placed a short distance ahead of
  the aircraft (or near the RC pilot in Ground view) pointing toward the active marker when
  it lies outside the forward view cone.
- **Performance discipline:**
  - Pre-allocate a small fixed pool per marker kind (e.g. 8 gates, 2 zones, 1 volume, 1 orb,
    1 pointer) and toggle `setEnabled(false)` when unused — zero mesh creation or disposal
    mid-flight.
  - Share frozen unlit `StandardMaterial`s (active, next, passed, warning, translucent) —
    no dynamic shadows cast by training markers (`castsShadow` excludes them).
  - Reuse scratch `Vector3` / `Quaternion` objects in `update()` — zero per-frame garbage.

## Your controller: engine fields and build order (original text)

### What the lesson engine needs (core, `training.ts`)

New, all optional, so other lessons are unchanged:
- `LessonStep.banner?: string`: i18n key of the big message shown while the step runs.
- `LessonStep.freeze?: boolean`: the world is paused during the step (the App does not step
  the flight model; the runner still reads the controls, so "try" goals pass).
- `LessonStep.tag?: { part: PartCallout | 'propeller'; textKey: string }`: the label on a part.
- `LessonStep.autopilot?: readonly ('speed' | 'height' | 'wings')[]`: what the autopilot
  holds while the player is not taught it (core `assist.ts` gains a hold for each; the player's
  input on those axes is replaced, not added).
- `LessonStep.after?: { textKey: string; seconds: number }`: the notice line (or "Good!") shown
  as a banner once the goal is met, before the next step; replaces `STEP_COMPLETE_PAUSE` for
  that step.
- `LessonStep.fade?: boolean`: entering the step fades out and in (with `teleportOnEnter`);
  the snapshot gives `fade: 0..1` for the renderer (VR: a dark sphere round the head; flat:
  a full-window fade).
- `StepFail` gains `{ kind: 'timeout'; seconds: number }`, resetting to the scene's first step.
- `LessonStep.sceneStart?: boolean`: a failure goes back to the nearest step marked so.
- `LessonDefinition.hud?: 'minimal'`: no flight readouts (flat OSD and VR readouts board).
- Goal `bank: { min?: number; max?: number }` (degrees, + right) if not already expressible.
- `TrainingSnapshot` carries `banner`, `tag`, `freeze`, `fade` and the step's `controlHint`
  as before; the copy is resolved in the web app (`trainingCopy.ts`).
- `MEET_THROW` (35 %) for every "move it" goal: keys reach it (pitch keys stop at 40 %), and
  the test "every control goal can be reached with keys" keeps it so.

### Build order (one commit each, `pnpm check` each)

1. Core schema: the fields above, runner behaviour (freeze flag passed through, `after`,
   timeout and scene start, fade timing), with tests driving `TrainingRunner` through a
   scripted beat (show → try → apply → notice → next) and a timeout reset.
2. Autopilot holds (`assist.ts`): speed, height, wings level; a test that the RC trainer flies
   level for 60 s on its own at the scene's checkpoint.
3. Web, flat: the banner (new `TrainingBanner.vue`), the card reduced to a title and the
   picture, readouts hidden with `hud: 'minimal'`, the world paused while `freeze`, the fade.
4. Web, 3D tags (`render/partTag.ts`): label and leader line on the callout part. Done.
5. VR: banner board and fade sphere (`xrPanels.ts`); card placed relative to the aircraft;
   the remotes' guide card removed (the lesson replaces it); the haptic pulse and the glow on
   the real remote's component.
6. VR: the 3D remote picture (cloned model, animated component), replacing the 2D drawing.
7. VR comfort chase (`scene.ts`, `cameras.ts`): follows without turning; fixed spectator
   viewpoint for turning scenes. Frank tries it on the Quest before anything else builds on it.
8. Content: `rc-plane-controller` rewritten as the screenplay, copy in en and es (short!), its
   score weights summing to 100, the test above passing.
9. After Frank has played it: the same pattern for `real-plane-controller`, the helicopters
   and the drone (`lessons/controller.ts`).

## Onboarding, progression, achievements & telemetry

- **Start screen onboarding (`TODO.md`):**
  - First visit opens the `mode` screen (`core/menu.ts: startScreen`), where **Training** is
    option 1 and **Free flight** is option 2 (one tap to skip training).
  - Once account sync exists, add a non-blocking **Sign in** button on the start screen
    header so returning players can pull `Profile.progress` before choosing a lesson. Never
    require login to fly or complete lessons.
- **Wiring existing progression (`packages/core/src/progress.ts`):**
  - Whenever `TrainingRunner` emits `step_completed` (1-based step index `k`), call
    `recordTutorialStep(profile.progress, tutorialId, k)` and save.
  - Whenever `TrainingRunner` emits `lesson_completed`, call
    `recordTutorialCompletion(profile.progress, tutorialId, { aircraft })`, save, run
    `syncAchievements(profile.progress, gameAccount)`, and surface any `unlocked`
    achievements (lesson badge and, when the track finishes, track badge).
  - If the pilot overrides the lesson's default assist level (e.g. flies `rc-plane-takeoff`
    in `sport` or `easy`), allow it — except `fpv-drone-acro`, which requires `acro` to
    teach acro flight and displays a clear warning if switched away.
- **Anonymous telemetry (`packages/core/src/telemetry.ts`):**
  Add opt-out events following `ARCHITECTURE.md` (no accounts, no IPs):
  - `tutorial_start`: `{ tutorial, track, aircraft, map, assist, xr }`
  - `tutorial_finish`: `{ tutorial, aircraft, completed, stepReached, attempts, seconds, xr }`
  This immediately reveals where players get stuck or abandon a lesson so tolerances and
  prompts can be tuned with data. Built: `xr` is false until WebXR is in; `completed` means
  every step was done (the grade is not sent); a lesson left, replayed or replaced before the
  end sends `completed: false` with the step it reached.

## Implementation plan

Ship in small, reviewable vertical slices (one commit per concern):

1. **Phase 1 — Core spawns & training engine (`packages/core`) — Done:**
   - Named map anchors (`FieldMap.anchors`) on `TOWN_AIRFIELD`, optional `SpawnOptions`
     (`agl`, `speed`) on all three flight models, and main-wheel braking in `contacts.ts`/`airplane.ts`.
   - `packages/core/src/training.ts`: `TrainingRunner`, all goal primitives, checkpoint resets,
     `lockControls`, `speedGuide`, `trackGuide`, weighted 70% grading, `TrainingSnapshot`,
     covered by `packages/core/test/training.test.ts`.
2. **Phase 2 — 3D spatial markers (`apps/web/src/render/training.ts`) — Done:**
   - Pooled frozen-material 3D markers (gates, ground zones, hover volumes, blue/green/orange
     path boxes, pulsing control-surface highlights, 3D pointers) hooked into `scene.ts`.
3. **Phase 3 — First playable vertical slice (RC Plane track + flat-screen HUD + menu) — Done:**
   - All 4 `rcPlane` lessons, `TrainingHud.vue`, `TrainingSummary.vue`, animated stick cues in
     `VirtualStick.vue`, redesigned Training menu (`Training.dc.html`), and `progress.ts` wiring.
4. **Phase 4 — Training pursuit (orb & ribbon) — Done:**
   - Catmull-Rom spline `pursuit` goal with adaptive rubber-banding in `training.ts` (unit-tested),
     pulsing orb + progress halo + ribbon trail in `render/training.ts`, integrated into
     `rc-plane-turns`, `fpv-drone-forward`, and `rc-heli-forward`.
5. **Phase 5 — Remaining 4 tracks (`fpvDrone`, `realPlane`, `rcHeli`, `realHeli`) — Done:**
   - All 15 remaining lessons (19/19 total) authored with weighted 70% grading and full `en.ts`
     and `es.ts` translations; spawns, checkpoints, and weights verified with real flight models
     in `packages/core/test/lessons.test.ts` (live pilot playtest tuning still open).
6. **Phase 6 — WebXR in-world training UI (with Quest 3 WebXR) — Next:**
   - Built in `apps/web/src/render/xrPanels.ts`: a `DynamicTexture` board reading
     `TrainingSnapshot` (through `ui/trainingCopy.ts`, the flat card's words), on the
     headset's seat left of the readouts, low and turned to the eyes: beside the pilot in
     Ground, in the cockpit in Cockpit and FPV. The result card's choices are the VR menu
     (stick and trigger); an achievement on the big message's board over the result. Still to do: try it on a headset.
   - Suppress flat HTML training overlays when an XR session is active; bind controller
     actions for Retry and Next lesson; disable auto-zoom and Chase view in XR.
   - Profile frame rate on Quest 3 (target 72–90 fps stereo) and confirm zero `DynamicTexture`
     redraws on steady frames.

## Open questions & dependencies (resolved)

- **Tourer wheel brakes:** Automatic idle braking (`easy`/`trainer`) and manual down-elevator
  braking (`sport`/`acro`) now live in `contacts.ts`/`airplane.ts`, so `real-plane-cockpit`
  and `real-plane-landing` stop cleanly inside their boxes. A dedicated brake pedal/button
  control remains open in `TODO.md`.

## Curriculum notes (stale)

*(Note: `heliTrainer` starts spun up at governed RPM today; once a start-up/spool-up
procedure is added per `TODO.md`, prepend a spool-up step to `rc-heli-hover`. Validate all
thresholds against `SPORT_450` in playtesting.)*
