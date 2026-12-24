# Training mode

> **For agents.** Spec and plan for Training mode. Code: core `training.ts`, `tutorials.ts`, `lessons/`,
> `data/tutorials.json`; web `render/training.ts`. To change a lesson, read "Curriculum
> specification" (its track only); the step engine, "Core architecture"; what may be HTML and
> what must be in the 3D scene, "HTML vs 3D environment (WebXR boundary)". What is left:
> "Implementation plan" and todo/aircraft.md, Training mode.

Training mode guides a pilot from first stick movements to confident takeoffs, circuits,
hovers, aerobatics and landings across all five aircraft disciplines: RC planes, full-size
planes, RC helicopters, full-size helicopters, and FPV drones. It also covers **Training
pursuit** — following a moving 3D orb to practise turns, speed, height and flow without
dry drills.

This document specifies what Training mode will do, how it is structured across
`packages/core`, `apps/web/src/render` and `apps/web/src/ui`, what stays pure HTML versus
what must live entirely inside the 3D scene for WebXR, the lesson curriculum, and the
phased implementation plan.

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

## Goals

1. **Core owns the rules.** Step progression, spatial triggers, hold timers, checkpoints,
   pursuit paths and scoring live in `packages/core` with zero DOM, Vue or Babylon
   dependencies, covered by `pnpm test`.
2. **Spatial means 3D.** Anything tied to a place in the world (gates, landing pads, hover
   boxes, glideslope chevrons, pursuit orb, direction cues) is drawn as real 3D geometry in
   Babylon — never faked with 2D screen overlays.
3. **WebXR-ready from day one.** In an immersive WebXR headset session the HTML DOM is
   invisible. Every lesson outputs a single renderer-agnostic `TrainingSnapshot` so flat
   screens can use HTML for text chrome while WebXR renders an in-world 3D board from the
   same state, with zero changes to lesson logic.
4. **Input- and mode-agnostic.** Prompts speak in flying functions (*throttle*, *pitch*,
   *roll*, *yaw*, *collective*, *flaps*), never hard-coded stick sides or gamepad buttons.
   Visual hints follow `profile.stickMode`, keyboard bindings (`profile.keys`), touch
   sticks, or connected controllers automatically.
5. **Forgiving and fast to retry.** Crashing or straying far off course resets cleanly to
   the current step's checkpoint (including mid-air spawns for approach/turn lessons) instead
   of forcing the pilot back to step 1.
6. **Budget-phone and 72–90 Hz VR friendly.** Training props share a handful of frozen
   unlit materials, simple primitives or instanced meshes, and zero per-frame allocations.
   In-world textures redraw only when the prompt or discrete progress changes.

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

### In-lesson menu
- No Paused panel and no Exit lesson. In a lesson the Menu button (Esc / B) opens the lesson
  list, which pauses the lesson. It shows Back to lesson (top right, cancels any changes) and a
  bottom bar with Resume (primary, only while the lesson, category and aircraft are unchanged)
  and New lesson; New lesson with the same lesson starts it again. Picking another lesson,
  category or aircraft only offers New lesson, with a note that the progress is lost. The quick
  buttons stay on screen: Menu, Restart lesson (reset), View, Time speed, Fullscreen. Mocks:
  page "Training" boards "Lessons opened from a lesson".

## HTML vs 3D environment (WebXR boundary)

In `immersive-vr` WebXR (Quest 3 browser, PC VR via OpenXR), **the browser does not display
HTML DOM elements over the stereo view** (WebXR's `dom-overlay` feature is for handheld
mobile AR, not immersive VR headsets). Anything the pilot must see or interact with during
an immersive VR flight has to exist inside the Babylon 3D scene.

At the same time, flat-screen players (desktop, phones, tablets, Quest 2D browser before
entering VR) benefit from crisp, responsive HTML for menus, settings, accessibility and
small-screen layout.

The rule is therefore a clean split driven by one core data contract (`TrainingSnapshot`):
- **Pre-flight setup & menus** start as pure HTML (`StartMenu.vue`, `SettingsScreen.vue`,
  `ControllerDialog.vue`, `AircraftSetup.vue`). Even on a headset, the player opens the
  page in the 2D browser window before clicking *Enter VR*. Once in-VR menus exist, a thin
  3D panel can read the same `core/menu.ts` and `core/tutorials.ts` helpers.
- **All spatial flight aids** are **always 3D** in Babylon (`render/training.ts`), used
  identically on flat screens and in WebXR.
- **In-flight coaching text, progress, control hints and end-of-lesson actions** have a
  **dual view** of `TrainingSnapshot`: lightweight Vue HTML on flat screens, and an
  in-world 3D board + diegetic highlights inside the scene when WebXR is active.

### Element-by-element responsibility matrix

| Training element | Flat screen (desktop / phone) | Always in 3D scene (flat + WebXR) | WebXR immersive VR (3D only) | Implementation notes |
|---|---|---|---|---|
| **Spatial targets**: taxi gates, climb/circuit hoops, landing pads, hover boxes/cylinders, glideslope chevrons | Rendered by the 3D scene | **Yes** (`render/training.ts`) | Same 3D meshes | Real world coordinates (`packages/core`), stereo depth and parallax for free. |
| **Pursuit orb & ribbon trail** | Rendered by the 3D scene | **Yes** (`render/training.ts`) | Same 3D orb + trail | Orb colour, halo fill ring and fading path ribbon communicate range and progress without text. |
| **3D directional cues**: ground taxi centerline, next-gate beacon, 3D arrow toward active target | 3D cues + optional 2D edge indicator (like `OsdHomeArrow`) when target is off-screen | **Yes** (`render/training.ts`) | 3D cues only (no 2D edge arrow; pilot turns head or glances at cockpit/pilot-side 3D compass) | Avoids forcing the pilot to hunt for a distant gate on narrow phone screens or wide VR fields of view. |
| **Active step instruction, step counter (`2 / 5`) & hold/objective progress bar** | Pure HTML card (`ui/TrainingHud.vue`), crisp text, `role="status"` | — | In-world 3D board (`render/xrPanels.ts`) rendered to a `DynamicTexture` quad (same pattern as `render/cabin.ts`) | Both consume `TrainingSnapshot` and the same i18n keys. `xrPanels.ts` redraws its canvas only when text or discrete progress changes (never every frame). |
| **Stick / control hints** (e.g. "pull elevator back", "add right rudder") | HTML highlight arrows on `OnScreenSticks.vue` / `VirtualStick.vue` + keyboard keycap badge (`keyHints`) | Moving surfaces & rotors on the 3D aircraft (`movingParts.ts`, `heli.ts`) | Diegetic 3D cues: highlighted yoke/collective/pedals in `render/cabin.ts` (Cockpit) or held 3D radio gimbals in Ground view (see TODO "Radio screen follow-ups") | Never hard-code stick sides; read `profile.stickMode` and active input source. |
| **Step feedback**: gate passed, warning ("slow down", "watch rotor RPM"), step complete | Short HTML banner / status pill | 3D state change on the marker (ring flashes green and fades, hover box fills, orb glows) | 3D marker change + status strip on `xrPanels.ts` | Pair with Web Audio chimes (`platform/audio.ts`, works identically in flat browsers and WebXR). |
| **Lesson complete / failed / checkpoint retry overlay** (Replay, Next lesson, Menu) | Pure HTML modal (`ui/TrainingSummary.vue`), controller-first focus | — | `xrPanels.ts` switches to completion card, operable with bound controller actions (Reset = retry, Next = advance) or XR pointer | Pilot never has to lift the headset between lessons in a track. |
| **Achievement unlocked toast** | Pure HTML toast (`ui/AchievementToast.vue`) | — | Brief badge banner at the top of `xrPanels.ts` | Triggered by `recordTutorialCompletion().unlocked`. |
| **Track/lesson browser, aircraft setup, controller calibration, account login** | Pure HTML (`StartMenu.vue`, `AircraftSetup.vue`, `ControllerDialog.vue`, `WelcomeScreen.vue`) | — | Flat browser before entering VR; later a minimal in-world 3D lesson switcher reading `core/tutorials.ts` | Keeps complex forms and calibration in HTML where they belong. |

### WebXR placement & comfort rules

To make lessons usable in Quest 3 and PC VR without motion sickness or neck strain:

1. **Never head-lock instruction panels.** A HUD glued to the pilot's face causes eye strain
   and hides the horizon. Anchor `xrPanels.ts` to the world or cockpit instead:
   - **Ground view (RC planes, RC helis):** world-anchored angled slate / lectern slightly
     down and to the left of `FieldMap.pilot` (~1.2 m away, out of the main sky sightline,
     readable with a quick glance).
   - **Cockpit view (full-size planes & helis):** attached to `cabin.node` (`COCKPIT_LAYER`)
     as a small kneeboard or co-pilot-side glareshield tablet, moving cleanly with the cabin.
   - **FPV view (drones):** curved virtual-goggle HUD strip at a comfortable focal distance
     (~2 m) inside the FPV frame, matching real FPV goggle OSD placement.
2. **Never force Chase view in WebXR**, except the comfort chase of "Your controller"
   (it follows without turning, and fades before the aircraft turns far; Frank tries it
   first). Chase view is otherwise disabled in VR due to motion sickness. Every other
   lesson's recommended view is `ground` (RC) or `cockpit` (full-size and FPV).
3. **No auto-zoom or forced camera rotation in VR Ground view.** On a flat screen, Ground
   view turns and zooms the camera to track the RC model (`render/cameras.ts`). In WebXR,
   the headset controls gaze directly, so RC lessons keep markers and flight envelopes
   within comfortable naked-eye distance of `FieldMap.pilot` (~15–150 m).
4. **Keep step copy short.** One concise sentence per step (≤ 65 characters where possible;
   a banner about 8 words, see "Your controller")
   so it fits cleanly on both a narrow portrait phone and a low-resolution `DynamicTexture`
   board in VR.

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

## Training pursuit ("follow an orb")

Training pursuit turns control-coordination drills into an immediate, readable 3D game
mechanic — and it is one of the strongest training formats in WebXR because stereoscopic
depth makes judging distance to a floating 3D target completely intuitive.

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
materials, GlowLayer and guide tube to `render/neon.ts` (see [RACING.md](RACING.md)).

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

## Your controller: the first lesson of every track (Frank, 2026-12-21)

> **For agents.** This section is the design of the first lesson. It is written to be built in
> small commits by any agent: read "The screenplay" for what the player sees, "What each layer
> looks like" for how, then build "Build order" one item at a time. Do not add text the
> screenplay does not have: the lesson's whole point is that the player is not reading.

Usability comes first. Before any flying skill, each track opens with a lesson on the player's
own controller: what moves what. It is the same lesson for every input (keyboard, gamepad,
radio, touch, the headset's remotes), on a flat screen and in VR. The RC airplane's
(`rc-plane-controller`) is designed here first; the other four tracks follow its pattern once
Frank has played it (a helicopter or drone uses its own controls and "roll" for "bank").

### Principles (from Frank's notes and VR onboarding guidance)

- **Show, don't tell.** Every control is taught by showing it, not describing it: the control
  moves on a picture of the player's own controller, then the player moves it, then the
  aircraft part moves with it. A player who reads nothing still finishes the lesson.
- **One control at a time**, each in the same rhythm (a *beat*):
  1. **Show:** a big message names the action in a few words; the world is paused; the
     controller picture plays the movement in a loop.
  2. **Try:** as soon as the player moves that control, the picture stops looping and follows
     the player's hand instead (a mirror), and the part on the aircraft glows and moves.
  3. **Apply:** the world runs again and the aircraft answers.
  4. **Notice:** one short line points at what just happened (at most one per control).
  5. **Done:** "Good!", a second, and a fade to the next scene.
- **Few words, big.** At most about 8 words per message. Nothing to read longer than a line;
  no paragraphs anywhere. The remotes' guide (`vrGuide()` in `App.vue`, now a
  drawing) does not open before this lesson, which replaces it; it opens on the first other flight in VR
  and from the pause menu.
- **Look at the aircraft, not at the text.** The player watches the aircraft; everything they
  need sits near it: the instruction card just above and to the left of it, labels on the
  aircraft itself, the controller picture on the card. The flight readouts are hidden in this
  lesson.
- **Only what is taught works.** Controls not yet taught are held (an autopilot flies them);
  the view can't be changed (a short notice says so); Pause (Menu or Esc), Skip step and Leave
  always work.
- **Forgiving.** Nothing fails hard: off course, too slow or too long (1:30 a scene) fades back
  to the start of the scene. Rings are wide and not solid.

Advice on Frank's notes (points to change or watch):
- **The rudder line is backwards.** With the stick right, the rudder's back edge swings right
  (seen from behind), which pushes the tail left and the nose right: the rudder moves *with*
  the turn. Use "See the rudder swing right? It turns the nose right." The surprising ones are
  the elevator (pull the stick *down* for nose *up*) and the ailerons (one goes up, the other
  down): the notice lines go there.
- **Chase view in VR** (scenes 1–8 are flown seen from behind): a camera that follows a moving
  aircraft makes many people sick. It is acceptable only as a *comfort chase*: the viewpoint
  moves with the aircraft but never turns (it keeps the heading it had when the scene began),
  follows smoothly, and the scene fades and resets before the aircraft turns far. Scenes
  where the aircraft turns a lot (7, 8) have the viewpoint stay put instead and watch the
  aircraft fly around it, like a spectator. Frank tries this first; if it is not comfortable,
  VR plays those scenes from a fixed viewpoint beside the runway.
- **Words are not needed for "pause and look"**: freezing the world while the controller is
  shown already does it.
- **Sound and touch help more than words in VR**: a soft chime on each "Good!", and the remote
  to use buzzes once when a beat shows it (built: `input/haptics.ts`). A voice
  reading the big messages is the best guide of all (later; record or synthesise per language).

### The screenplay (RC airplane, `rc-plane-controller`)

Each row is a lesson step (one beat or part of one). "Banner" is the big message; "card" is
the instruction card by the aircraft; "tag" is the label on the aircraft. Text in quotes is
the English copy (keys `rcPlaneController.*`; Spanish alongside).

| # | Scene | Banner | Card (picture) | Tag | Goal to advance | Then |
|---|---|---|---|---|---|---|
| 1 | Runway, still, chase view. Frozen. | "Let's get started!" | — | — | 2.5 s | — |
| 1b | Same. Frozen. | "Pause any time: the Menu button" | Menu shown | — | the pause menu opened and closed (pointing at Resume with the trigger, or Menu again) | "Good!" |
| 2 | Same. Frozen. | "Power: pull the left trigger" | throttle shown | Propeller: "Power" | throttle ≥ 0.5, 0.3 s (try) | — |
| 3 | Same. Runs. Throttle works. | "Now on the plane: pull it" | throttle mirrored | — | speed ≥ 5 m/s | "Good!" → fade |
| 4 | In the air: 60 m up, 15 m/s, level, runway heading; autopilot holds speed, height and wings. Frozen. | "Turn the nose: left stick, left and right" | yaw shown | Rudder: "Watch the tail fin" | yaw moved (try) | runs |
| 5 | Same, runs. | "Move it right" | yaw mirrored | same | yaw ≥ +MEET, 0.5 s | notice: "See the rudder swing right? The nose follows." 2.5 s |
| 6 | Same. | "Now left" | yaw mirrored | same | yaw ≤ −MEET, 0.5 s | "Good!" → fade, back to the scene's start |
| 7 | Same start. Frozen. | "Nose up: pull the right stick down" | pitch (down) shown | Elevator: "Watch the tail" | pitch ≥ +MEET (try) | runs |
| 8 | Runs. | "Pull it down: the nose goes up" | pitch mirrored | same | pitch ≥ +MEET, 0.5 s; or climbed 5 m | notice: "Down for up: like pulling back on a plane." 2.5 s |
| 9 | Runs. | "Now push it up: the nose goes down" | pitch mirrored | same | pitch ≤ −MEET, 0.5 s | "Good!" → fade, reset |
| 10 | Same start. Frozen. | "Bank: right stick, left and right" | roll shown | Ailerons: "Watch the wing tips" | roll moved (try) | runs |
| 11 | Runs. | "Bank right" | roll mirrored | same | bank ≥ 20° right | notice: "One aileron up, one down: the wings tilt." 2.5 s |
| 12 | Runs. | "Now bank left" | roll mirrored | same | bank ≥ 20° left | "Good!" → fade, reset |
| 13 | Same start. Runs; autopilot holds speed and height only. | "To turn: bank, and a little rudder" | roll + yaw shown together | — | heading changed 90° | "Good!" → fade |
| 14 | Same start, three rings ahead: one bending left, two bending right. | "Put it together: fly through the rings" | all three mirrored | — | three rings (wide, soft) | "Good!" → fade |
| 15 | Ground view (the RC pilot's spot), the plane on the strip in front. Frozen. | "Now as an RC pilot" | — | — | 2.5 s | — |
| 15b | Same. Frozen. | "Your radio's screen shows the airplane's view: use it when it is far away" (VR, no video there: "…its speed and height: look down at it") | — | — | 6 s | — |
| 16 | Runs; autopilot holds nothing. | "Full power: pull the left trigger" | throttle | — | throttle ≥ 0.9 | — |
| 17 | Runs. | "Then nose up: right stick down" | pitch | — | lift off, 3 m up | "Good!" → fade |
| 18 | Ground view, in the air ahead of the pilot, three rings curving right. Autopilot holds speed and height. | "Turn right through the rings: right stick right" | roll | — | three rings gone by (a missed one counts as gone by) | "You flew!" → lesson complete |

Notes:
- **Scenes 4–14 time out at 1:30**, fading back to the scene's start ("Let's try that again",
  banner). Leaving the area (500 m) or crashing does the same.
- **The steps between fades reset the aircraft** (`checkpoint` with `teleportOnEnter`), so the
  player never has to recover from where the last scene left them.
- **The words name the player's own controller** (see "The controller picture"): "left
  trigger" is for the remotes; a radio says "left stick up", a gamepad its button names, a
  keyboard its keys ("Power: press W"). The banner and card come from `trainingCopy.ts`,
  which already knows the input kind and the player's bindings.
- **Scene 1b teaches getting around**: the pause menu is where Resume, Reset, Skip step,
  View and Leave VR live, pointed at with either remote and chosen with its trigger; opening it
  once is the whole lesson in it. On a flat screen the same beat shows Esc (or the gamepad's
  Menu, from its mapping).
- **Taxi, landing and the rest** are later lessons, in the same style (banners, tags, the
  picture), assuming the player knows this lesson. The taxi lesson (`rc-plane-controls`)
  keeps its gates and stop box, first in the chase view, then "Now as an RC pilot" in the
  ground view (RC airplanes only).

### The other tracks (built 2026-12-23, untried by Frank)

The same scenes and words (`lessons/controller.ts`: `openingSteps`, `controlScene`); what differs:
- **Real airplane** (`realPlane.ts`): scenes 1 to 14 in the Tourer, 300 m up at 50 m/s over the main
  runway, wider rings further apart. The end is from the cockpit: full power, lift off.
- **Helicopters and drone** (`rotorController`): lift off; then in a hover the autopilot holds the
  height (`hover`: the easy level with the power centred) while each control is met: turn the nose,
  forward and back, sideways. Three rings. The end is as its pilot sees it (RC: standing near it;
  full size: the cockpit; drone: its camera): lift off and land, the easy level helping (`easy`), so
  the power let down comes down slowly.
`controllerLesson.test.ts` flies every one through on every aircraft its track offers.

### What each layer looks like

Four layers, the same in VR and on a flat screen (in VR all are 3D in the scene; on a flat
screen the banner and card are HTML, the tags 3D).

**Banner** (the big message):
- VR: a board 1.5 m away, placed once in front of where the player looks when it appears
  (world-locked, never head-locked), a little above eye height; text ~70 mm tall (about 2.7°),
  bold. Fades in 250 ms, out 250 ms. No box: white text with a soft dark shadow, or a dark
  translucent plate when the sky behind is bright.
- Flat: centred across the upper third of the screen, large (about 5 % of screen height),
  same fade.
- Built in VR (`render/xrPanels.ts`): on a dark plate, over the aircraft and gliding with it, in the
  ground view where the player looked; the card is then smaller, without words.
- One at a time; a new banner replaces the old one.

**Card** (the instruction and the controller picture):
- Shows a one- or two-word title (the action: "Power", "Turn", "Nose up", "Bank") and the
  **controller picture**; no sentences.
- VR: placed relative to the aircraft as seen from the head: about 20° left and 12° above
  the line to the aircraft, 1.2 m away, facing the eyes, following lazily as the aircraft
  moves (the existing `follow()` in `xrPanels.ts`, re-aimed at the aircraft instead of the
  view). It can still be moved with the grip and then stays.
- Flat: top left of the screen, beside the aircraft (chase view keeps the aircraft centred).
- Hidden on banner-only steps (1, 15).

**Tag** (a label on the aircraft part):
- A short label ("Watch the tail fin") with a thin leader line to the part, which glows and
  pulses (the callouts in `render/training.ts`). Built (`render/partTag.ts`), in 3D for both VR
  and flat screens; it takes the place of the callout's arrows, and the ailerons and the elevator
  get a line to each side.
- **The words keep still and only the lines follow the part** (Frank, 2026-12-23: words on the part
  moved too much, off the screen or onto the banner). Flat: top right, above the banner's line.
  VR: right of the banner, fixed to the seat. In VR the banner and the card also hold still
  until the aircraft is 8° from where they were placed by.

**Controller picture** (what to press):
- The remotes (VR): a picture of the one remote to use, large, the control glowing and moving:
  the trigger squeezing, the stick tilting left-right or down-up. In "show" it loops the
  movement; in "try" it follows the player's own hand. Built (`render/xrRemotePicture.ts`): a copy
  of the very model Babylon loaded for the hand, its stick or trigger lit and moved between the
  model's own end positions; back to the loop 1.5 s after the hand stops. The 2D drawing in
  `xrRemotesDrawing.ts` is the fallback: no model loaded, or a step on the Menu button. The real remote in the hand also glows on
  the same component (`render/xrGlow.ts`; the models have no Menu button to light) and buzzes once.
- The 2D drawing (since 2026-12-21, after Frank's reference drawing of the Touch Plus remotes):
  both remotes from above (stick, X/Y or A/B, Menu, thumb rest) under the card's words, the
  part to use glowing with an arrow gliding the way to push; a remote's side view (trigger,
  grip) beside it when its trigger is asked for; a remote with nothing to do is faded. A step
  that uses two controls (`alsoHints`, the turn's rudder with the bank) lights both. The
  controller manager draws the same shapes with what each part does (its VR page and VR check).
- Radio and gamepad: the two sticks (the on-screen sticks' drawing, `VirtualStick.vue`), the
  one to move lit, an arrow showing the way; a gamepad's trigger or buttons named from the
  player's mapping.
- Keyboard: the keys, as key caps, the ones to press lit (`VirtualStick.vue`'s `keyed`), and
  for power the throttle keys.
- Touch: the on-screen sticks themselves light up (they are where the thumbs are).
- Never a fixed layout: everything comes from the player's bindings (`xrSource.bindings`,
  `keyHints`, the gamepad mapping).

**Typography:**
- Barlow (already bundled) SemiBold or Bold; Barlow Condensed only for numbers. Meta's
  guidance: sans-serif, large x-height, heavier weights in VR, no thin strokes, no text in
  depth effects.
- Sizes in VR as angles: banner ~2.7°, card title ~1.5°, tag ~1°, nothing under ~0.8°.
  Essential content within the central ~55° of the view.
- High contrast: near-white (#F4F6F8) on a dark plate (rgba(16,20,26,0.8)); accent #FFAA44
  for "this one" (the lit control, the glow), as the stick pads use.

**Sound and touch (VR):** a chime on every "Good!", a soft tick when a beat starts; the remote
to use pulses once (0.6 strength, 80 ms) when its control is shown.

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

Acceptance (Frank plays it, flat and Quest): a new player finishes without reading anything
but the banners; never looks away from the aircraft to find the instructions; never sees a
paragraph; can pause, skip a step and leave at any time; a keyboard player finishes too.

## Curriculum specification (5 tracks, 24 lessons)

Each track opens with its "Your controller" lesson (see above); the lessons below follow it.

Every lesson ID below matches `packages/core/src/data/tutorials.json` and
`apps/web/src/i18n/locales/{en,es}.ts`. All lessons currently target `town` (`TOWN_AIRFIELD`:
160 m RC strip at `x = 0`, 700 m main runway at `x = 70`, apron at `x = 100`, flat roof at
`[-42, 6, -20]`, RC pilot at `[-12, 1.7, -30]`).

Checklists as steps (2026-12-16, core `lessons/checklist.ts`): `checklistSteps(kind, phase)`
makes one step per item of a full-size checklist phase (`checklists.ts`), shown in the
checklist's own words with its key. Items the controls show (flaps, parking brake, engine,
throttle, brakes, collective, pedals) pass once they are so; the others are read (a `wait`
goal). Not graded (weight 0). Used now: Before takeoff at the start of `real-plane-takeoff`,
Before lift-off at the start of `real-heli-hover`.

### Track 1: RC planes (`rcPlane` — Cadet 140, Kestrel 160 · Ground view)

| Lesson ID | Assist | Anchor & spawn | Steps (goals & 3D markers) |
|---|---|---|---|
| `rc-plane-controls` | `trainer` | `rcStrip` (ground) | 1. **Check sticks**: move aileron, elevator, rudder (watch surfaces move on model). 2. **Add gentle throttle**: roll forward onto the strip. 3. **Taxi through 2 ground gates** along `x = 0` using rudder. 4. **Stop in taxi zone**: cut throttle and slow to a stop inside the marked box. |
| `rc-plane-takeoff` | `trainer` | `rcStrip` (ground) | 1. **Accelerate straight** through a runway centerline gate. 2. **Lift off**: pull gentle elevator (`onGround === false`). 3. **Steady climb**: fly through 2 rising climb gates to 25–40 m AGL. 4. **Level out**: hold 25–45 m AGL for 3 s. |
| `rc-plane-turns` | `trainer` | `rcStrip` (airborne, 30 m AGL, 14 m/s) | 1. **Turn away**: bank left through 2 outbound gates (90° then 180°). 2. **Fly back toward yourself** (teaches reversed left/right RC orientation) through a wide return gate or following a gentle **pursuit orb** oval. 3. **Complete a smooth figure-8 / full oval** staying inside sight. |
| `rc-plane-landing` | `trainer` | `rcStrip` (airborne on base/final, 25 m AGL, 14 m/s, aligned toward strip) | 1. **Align with the strip**: pass through 2 descending approach gates (glideslope chevrons). 2. **Ease off throttle & flare**: cross threshold below 6 m AGL. 3. **Touch down & stop**: land inside the `rcStrip` landing zone without crashing and roll to a slow speed. |

### Track 2: Real planes (`realPlane` — Tourer · Cockpit view)

| Lesson ID | Assist | Anchor & spawn | Steps (goals & 3D markers) |
|---|---|---|---|
| `real-plane-cockpit` | `trainer` | `mainRunway` (ground, south end) | 1. **Control check**: move yoke (roll/pitch), rudder and flaps (`aux.flaps` or F/G keys) while observing the 3D cabin gauges & yoke. 2. **Taxi**: apply light throttle and steer with rudder through 2 taxi gates along `x = 70`. 3. **Hold short**: bring throttle to idle and settle inside the hold-short box *(tolerates the Tourer's 10 cm/s idle creep until wheel brakes are implemented)*. |
| `real-plane-takeoff` | `trainer` | `mainRunway` (ground, `x = 70, z = -300`) | 1. **Full power**: push throttle > 90% and hold centerline through a runway gate (countering left pull with right rudder). 2. **Rotate**: reach liftoff speed (~30 m/s / ~60 kt) and lift off cleanly. 3. **Climb out**: climb through 2 departure gates to 120–160 m AGL without triggering the stall warning. |
| `real-plane-circuit` | `trainer` | `mainRunway` (airborne, 150 m AGL, 42 m/s, upwind) | 1. **Crosswind turn**: climb/hold 150 m AGL, turn 90° through crosswind gate. 2. **Downwind leg**: fly parallel to `x = 70` through 2 downwind gates holding 130–180 m AGL and steady cruise speed. 3. **Base & final**: descend through base gate and line up with the final approach gate. |
| `real-plane-landing` | `trainer` | `mainRunway` (airborne on final, 90 m AGL, 38 m/s, 800 m south of threshold) | 1. **Set flaps**: deploy flaps (`aux.flaps > 0.3`) and slow toward approach speed. 2. **Follow the glideslope**: fly through 3 descending approach gates lined with 3D glideslope chevrons. 3. **Flare & touchdown**: touch down gently inside the runway landing zone (low sink rate, no crash) and slow down on the runway. |

### Track 3: RC helicopters (`rcHeli` — 450 Electric Sport · Ground view)

*(Note: `heliTrainer` starts spun up at governed RPM today; once a start-up/spool-up
procedure is added per `TODO.md`, prepend a spool-up step to `rc-heli-hover`. Validate all
thresholds against `SPORT_450` in playtesting.)*

| Lesson ID | Assist | Anchor & spawn | Steps (goals & 3D markers) |
|---|---|---|---|
| `rc-heli-hover` | `trainer` | `rcPad` (ground, tail toward `map.pilot`) | 1. **Lift off tail-in**: raise collective smoothly to 1–3 m AGL inside the 3D hover cylinder. 2. **Steady hover**: hold inside the cylinder (radius ~4 m, speed < 1.5 m/s) for 5 s while filling the 3D ring. 3. **Gentle set-down**: lower collective smoothly and touch down inside the pad. |
| `rc-heli-orientation` | `trainer` | `rcPad` (airborne or ground hover, tail-in) | 1. **Tail-in hover** (3 s). 2. **Side-in left**: yaw 90° left relative to pilot and hold inside the hover cylinder (4 s). 3. **Side-in right**: yaw to 90° right and hold (4 s). 4. **Nose-in hover**: yaw to face the pilot (±30°) and hold steady (4 s). |
| `rc-heli-forward` | `trainer` | `rcPad` (ground/hover) | 1. **Transition forward**: pitch nose slightly down from hover and fly through the first departure gate. 2. **Gentle oval**: fly an oval of wide 3D gates (or follow a slow **pursuit orb**) in front of the pilot at 5–15 m AGL. 3. **Return to hover**: slow down and settle into the hover cylinder above `rcPad`. |
| `rc-heli-landing` | `trainer` | `rcPad` (offset 20 m, 4 m AGL hover) | 1. **Hover-taxi**: move slowly across to the highlighted landing pad zone (avoiding fast descent / vortex ring). 2. **Vertical descent**: descend steadily inside the pad cylinder. 3. **Soft touchdown**: touch down softly (`maxSinkRate`) inside the target circle. |

### Track 4: Real helicopters (`realHeli` — Piston Trainer · Cockpit view)

*(Grounded in `docs/aircraft-references.md`: Robinson R22-class hover ~5 ft / 1.5 m,
keep rotor RPM in green, watch low-G and vortex ring warnings.)*

| Lesson ID | Assist | Anchor & spawn | Steps (goals & 3D markers) |
|---|---|---|---|
| `real-heli-hover` | `trainer` | `apron` (ground, `x = 100, z = -15`) | 1. **Lift into hover**: raise collective smoothly while adding anti-torque pedal to hold heading; rise to 1–3 m AGL inside the 3D hover box. 2. **Hold hover**: stay inside the box (low drift, heading within ±15°, no `lowRpm` warning) for 5 s. 3. **Pedal turn in hover**: yaw smoothly 90° and hold 3 s. |
| `real-heli-transition` | `trainer` | `apron` (ground) | 1. **Hover check**: lift to ~2 m AGL on the apron. 2. **Accelerate through translational lift**: ease cyclic forward, climb smoothly through 2 departure gates to 40–60 m AGL without `lowRpm` or `lowG` warnings. 3. **Steady climb/cruise**: hold forward speed (> 20 m/s) and height for 4 s. |
| `real-heli-approach` | `trainer` | `apron` (airborne on approach, 60 m AGL, 25 m/s, 350 m out) | 1. **Glidepath descent**: follow 3 descending 3D approach gates toward the apron while keeping `vortexRing` off. 2. **Decelerate to hover**: slow below 2 m/s inside the apron hover box at 2–5 m AGL. 3. **Clean touchdown**: lower collective smoothly and touch down softly on the pad. |

### Track 5: FPV drones (`fpvDrone` — Whoop 75, Racer 5 · Cockpit/FPV view)

| Lesson ID | Assist | Anchor & spawn | Steps (goals & 3D markers) |
|---|---|---|---|
| `fpv-drone-hover` | `easy` | `rcPad` (ground) | 1. **Take off**: raise throttle gently and rise into the low 3D hover ring (1–3 m AGL, `easy` altitude hold helps). 2. **Climb & hold**: rise into the higher ring (4–6 m AGL) and hold 3 s. 3. **Yaw & spot landmarks**: rotate 180° slowly in place to get comfortable reading the tilted FPV horizon. |
| `fpv-drone-forward` | `trainer` | `rcPad` (ground) | 1. **Pitch forward**: lift off and fly through the first wide FPV gate down the strip. 2. **Coordinated turns**: fly a 4-gate slalom (or follow a **pursuit orb**) using roll and yaw together so turns stay flat and smooth. 3. **Finish loop**: pass the final gate without crashing. |
| `fpv-drone-acro` | `acro` | `rcPad` (airborne, 15 m AGL, 6 m/s) | *(Soft warning if the pilot's flight-mode switch is not in Acro.)* 1. **Hold attitude manually**: fly level for 3 s without self-levelling. 2. **Banked turn & level out**: bank > 20° through a wide sky gate, then manually counter-roll back to level. 3. **Air gate flow**: pass 3 wide airborne gates cleanly in Acro. |
| `fpv-drone-landing` | `trainer` | `rcPad` (airborne, 12 m AGL, 5 m/s, 40 m out) | 1. **Slow down & pitch back**: cancel forward speed over the landing pad (marked with a tall vertical beacon so it is visible despite FPV camera tilt). 2. **Descend onto pad**: touch down softly inside the pad zone *(optional bonus/variant: land on the flat roof at `[-42, 6, -20]`)*. 3. **Cut throttle / disarm**: bring throttle to zero (and flip `aux.arm` off if bound). |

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

## Open questions & dependencies

- **Tourer wheel brakes:** Automatic idle braking (`easy`/`trainer`) and manual down-elevator
  braking (`sport`/`acro`) now live in `contacts.ts`/`airplane.ts`, so `real-plane-cockpit`
  and `real-plane-landing` stop cleanly inside their boxes. A dedicated brake pedal/button
  control remains open in `TODO.md`.
- **Helicopter spool-up:** Both helicopters currently start spun up at governed RPM. Keep
  hover lessons starting spun up for now, and add a start-up step once realistic start-up
  is built.
- **Drone arm switch:** Not every player binds `Controls.aux.arm`. `fpv-drone-landing`
  should complete on throttle-at-zero when no arm switch is bound, and ask to disarm when
  one is bound.
- **Map expansion:** Adding `marshfield` (and future maps) to `tutorials.json` only
  requires defining matching `FieldMap.anchors` on those maps — lesson definitions stay
  unchanged.
- **Audio & voiceover:** Short Web Audio chimes (gate pass, step complete, warning) work
  identically on flat screens and in WebXR and should be added once `platform/audio.ts`
  exists; spoken callouts can later key off `promptKey` without changing core.
- **Controller-first navigation:** `TrainingSummary.vue` (Replay / Next lesson / Menu)
  should support gamepad/radio button navigation from the start so desktop, TV, Steam Deck
  and VR pilots never have to reach for a mouse.
