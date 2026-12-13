# Race mode

Race mode is gates against the clock: fly a track of gates in order, as fast as possible.
Tracks are data. A track builder in the game makes them, at first for developers. A map
editor built on the same tools adds buildings and props, and later indoor maps. Races are
single-player first, but every piece is keyed by pilot id so multiplayer races fit later.

This document holds the requirements, the design and the build plan (Plan, near the end).
What is left to build is also in TODO.md ("Aircraft and modes", "Maps").

## Requirements

From the user (2026-12-12):
1. **Maps to race on.** `town` (to become the training map, with a race track as well) and
   `marshfield` first. Tracks can be on real places or on maps made for racing.
2. **Better gates than training's, and more kinds.** The default gate is a square. Bars too:
   pass on one side of a vertical bar, or above a horizontal one.
3. **One-way or circuit.** One-way runs from a start to a finish, like a lesson. A circuit
   ends at the start gate and can be flown for laps.
4. **Race formats:** a set number of laps, endless laps with the best lap kept, and others
   later.
5. **A track defined in code first**, then a **visual track builder**: add, move, delete,
   resize, copy and paste gates; set start points; set the race's properties (one-way or
   circuit, laps, format…).
6. **A map editor:** add and edit buildings and other 3D things (playgrounds, tunnels,
   furniture). Later, **indoor maps**.
7. **Reuse training's gates and neon guide tubes.**
8. **Multiplayer later**, in races, free flight and maybe other modes.

Added here, because they are cheap now and costly later:
- **Fair timing.** Times are sim time, interpolated inside the physics step, so they do not
  depend on frame rate (see "Timing").
- **Gate placement apart from course order.** A gate can be flown twice (a figure 8), so the
  order is a list of gate ids, not the gate list itself.
- **Every gate and start slot has a stable id**, for splits, edits, undo and network messages.
- **Tracks are versioned JSON**, engine-neutral ("Maps as data", "Engine-neutral content" in
  TODO.md), checked by a parser in core.
- **Aircraft classes per track.** Times are only comparable within a class (whoop, 5-inch,
  RC plane…), and gate sizes depend on it.
- **Controller-first while racing.** HUD, countdown and results work with a gamepad or radio.
  The builder and map editor are developer tools: mouse and keyboard first.

## Words

| Word | Means |
|---|---|
| Track | A map id, its gates, the course order, start slots and race settings. One JSON file. |
| Gate | Something to fly through, past or over, with a place, a facing and a size. |
| Course | The gates in the order they must be passed (`sequence`). |
| Split | The time at each gate in the course. |
| Lap | One pass of the course on a circuit, start/finish gate to start/finish gate. |
| Run | One attempt: from the start (or the first gate) to the finish, all laps. |
| Start slot | A place and heading an aircraft starts from. Several, for multiplayer grids. |
| Format | How a run is scored: time trial, laps, best lap… |

## Gates

### Kinds

Each kind is a shape for the pass test and a look. Sizes are inner openings, in metres.

| Kind | Passes when the aircraft crosses the gate's plane… | Look | Default size |
|---|---|---|---|
| `square` (default) | inside a rectangle `width × height` | padded square frame with neon edges, on legs or floating | 1.5 × 1.5 (drone racing's 5 ft gate) |
| `arch` | inside a rectangle, open at the top (pylon pair, air-race gate) | two tall poles, neon bands | 10 × 20 (planes) |
| `ring` | inside a circle of `radius` | training's neon ring | r 0.75 |
| `pole` | on one `side` of a vertical bar (`left` or `right` of the race direction), within `reach` | a pole or flag | h 3, reach 30 |
| `bar` | above (`side: 'above'`) or under (`'below'`, a limbo) a horizontal bar, within its length and `reach` | a horizontal pole on two posts | 3 long at 1 m, reach 20 |
| `checkpoint` | inside a large rectangle, unseen or faint | none, or a faint plane | for long real-world tracks |
| `startFinish` | as `square`, but it is the timing line | chequered arch with the lap counter | 3 × 2 |

A dive gate is a `square` or `ring` pitched 90°. A ladder or a double gate is several gates;
a "stacked" kind can come later if the builder needs it.

### Shared geometry with training

Every gate is a frame (`position`, `heading`, `pitch`, `roll`) and a 2D pass region in its own
plane: `u` to the right, `v` up, from the **middle of its bottom edge** (where it stands, so
resizing keeps it on the ground). The pass test is the one training already uses
(`gateCrossResult` in core `training.ts`), generalised:

1. Take the aircraft's move this step, `prev → curr`.
2. If it crosses the gate's plane in the right direction, find where (`t`, 0..1 along the
   move) and that point in the gate's `u, v`.
3. Test `u, v` against the kind's region: rectangle, circle, or half-plane (`pole`: `u ≤ 0`
   or `u ≥ 0`, within `reach`; `bar`: `v` above or under the bar, `|u|` within its length).

Plan: move that test into a new core `gates.ts` (`GateShape`, `gatePass(prev, curr, gate)`
returning `{ result: 'passed' | 'missed' | null, t }`). Training's `GateSpec` becomes a
`ring` with a centre instead of a base, and keeps its behaviour; its tests must still pass.
Race code imports `gates.ts`, never `training.ts`.

Because the test is segment-against-plane, a fast aircraft never tunnels through a gate, and
a low frame rate only lengthens the segment.

### Solid gates

Real gates are things to hit. A track setting `solidGates` (default on, off in the easy
assist level) adds each gate's frame, legs and bars as solid boxes to the `World`
(`fieldWorld` in `world.ts`: structures are boxes already, in a grid). Hitting one is a
crash. Frames are four thin boxes; poles and bars are one each. Note the open bug "drones
stuck in walls" (TODO.md): thin boxes make it more likely, so test it there first.

### Look

"Better than training's", and the same family:
- **Shared neon.** Move the Fresnel neon materials, GlowLayer set-up and guide-tube builder
  out of `render/training.ts` into `render/neon.ts`; `render/training.ts` and the new
  `render/race.ts` both use it.
- **Gates are built once per track**, not pooled per frame like training's: a track can have
  60 gates. One mesh per kind and part, drawn as thin instances, with a per-instance colour
  for state. Frozen materials, no shadows from gates on Low.
- **State colours:** next gate bright, the one after dimmer, the rest faint, passed gates
  green then faint, a missed gate orange until passed.
- **Numbers.** The course position floats over each gate (a small atlas texture, not text
  meshes); a gate flown twice shows both.
- **Start/finish** is chequered and shows the lap; start slots show as pads on the ground.
- **Original designs**, no league or sponsor branding (the build's brand check applies).

### Guide tube

Training's persistent neon guide spline, through the course: a Catmull-Rom curve through
each gate's centre, leaving along the gate's facing. A track setting and a player setting
choose `full` (the whole course: practice, easy), `ahead` (the next two or three gates:
default) or `off` (for times that count). Built when the track loads or the setting changes;
`ahead` shows a moving slice of the same tube.

## Tracks

### Layouts

- **One-way:** start → gates → finish gate. `laps` is 1.
- **Circuit:** the course ends back at the start/finish gate; `laps` ≥ 1, or endless.

### Starts

- **Standing start** (default): on a start slot, motors armed, held by the countdown.
  Leaving the slot before "go" is a false start (a time penalty, or back to the slot).
- **Flying start:** airborne at a slot (`SpawnOptions` `agl`, `speed`, which every flight
  model has); the clock starts at the first crossing of the start gate.

### Formats

| Format | Ends when | Ranks by |
|---|---|---|
| `timeTrial` | the finish (one-way) or the last lap | total time |
| `laps` | `laps` laps done | total time |
| `bestLap` | the pilot leaves (endless) | best single lap |
| `practice` | the pilot leaves | nothing kept; splits shown |

Later: elimination and head-to-head (multiplayer), time attack (gates add time to a
countdown), consecutive laps (the best three in a row).

### Rules a track sets

- `missedGate`: `mustPass` (default: the next gate does not count until the missed one is
  flown; real drone races do this), `penalty` (+`penaltySeconds` and carry on), or
  `voidLap` (the lap counts for nothing, the run goes on).
- `crash`: `lastGate` (put back at the last gate passed, facing the next, clock running:
  default) or `restart` (the run starts again).
- `classes`: the aircraft classes allowed, the first one suggested.
- Assist levels are all allowed; the level flown is saved with each time. Whether ranked
  boards take only acro is an open question.

### Data

Built-in tracks in `packages/core/src/data/tracks/<id>.json`, imported like
`tutorials.json`; a parser in core checks them and moves older versions forward. Positions
are in the map's world metres (x east, y up, z north), `y` absolute: the builder snaps to the
surface under a gate, and absolute heights work on roofs and indoors. Angles in radians, as
`MapAnchor` uses.

```ts
// core race/track.ts (sketch)
export type GateKind = 'square' | 'arch' | 'ring' | 'pole' | 'bar' | 'checkpoint' | 'startFinish';

export interface RaceGate {
  id: string;                 // stable, e.g. 'g7'
  kind: GateKind;
  position: Vec3;             // middle of its bottom edge
  heading: number;            // race direction through it
  pitch?: number;
  roll?: number;
  size: [number, number];     // width, height (ring: diameter, diameter; pole/bar: length, reach)
  side?: 'left' | 'right' | 'above' | 'below'; // pole and bar
  look?: string;              // variant: 'legs' | 'hanging' | 'flag' …
}

export interface CourseStep { gate: string; reverse?: boolean }

export interface StartSlot { id: string; position: Vec3; heading: number; agl?: number; speed?: number; pilot?: Vec3 }

export interface RaceTrack {
  version: 1;
  id: string;
  map: string;                // FieldMap.id
  layout: 'oneWay' | 'circuit';
  format: 'timeTrial' | 'laps' | 'bestLap' | 'practice';
  laps: number;               // 0: endless
  start: 'standing' | 'flying';
  gates: RaceGate[];
  sequence: CourseStep[];     // circuit: begins and ends at the startFinish gate, listed once
  slots: StartSlot[];
  classes: string[];
  missedGate: 'mustPass' | 'penalty' | 'voidLap';
  penaltySeconds?: number;
  crash: 'lastGate' | 'restart';
  solidGates: boolean;
  guide: 'full' | 'ahead' | 'off';
}
```

Names and descriptions live in the locales (`race.tracks.<id>.name`), as aircraft names do.
Player-made tracks carry their own name as data (not translated).

## Core: the race runner

`packages/core/src/race/`, no DOM, Babylon or Vue, covered by `pnpm test`:

| File | Holds |
|---|---|
| `gates.ts` (core root, shared with training) | gate shapes, `gatePass`, the boxes of solid gates, the guide curve's points |
| `race/track.ts` | `RaceTrack` types, `parseTrack` (checks, versions), `validateTrack` (see Builder) |
| `race/runner.ts` | `RaceRunner`: per-pilot state machine and timing |
| `race/results.ts` | ranking, best laps and splits, personal bests to merge into `Profile.progress` |

`RaceRunner` holds pilots by id (like `Simulation`), and reads each one's state each step:

- Phases per pilot: `grid` → `countdown` → `racing` → `finished` (or `left`).
- Per pilot: next course index, lap, run start time, lap start, splits, best lap, missed
  gates, penalties, last gate passed (for crash resets).
- `update(time, id, prev, curr)` with each aircraft's move. Events through `on()`, like
  `Simulation.on`: `gate`, `missed`, `lap`, `finish`, `falseStart`, `penalty`.
- `snapshot(id)`: a plain `RaceSnapshot` for the HUD, the 3D gates and a later WebXR board,
  as `TrainingSnapshot` is for lessons: phase, countdown, time, lap / laps, gate / gates,
  last lap, best lap, split delta against the best, gate states, position (multiplayer).

Wiring: like the training runner, it observes the `FlightSession`. The session's resets
need two hooks the race sets: where a crash puts the aircraft back (the last gate passed, or
the slot), and the start slot as `startAt`. The track must fit inside the flying area of the
views it is flown in (`validateTrack` checks).

### Timing

- **Sim time**, the sum of the physics steps, not the browser clock. App.vue cuts a frame to
  0.1 s, so below 10 fps the sim runs slower than real time (TODO.md, "Speed feels slower");
  sim time stays fair.
- A crossing's time is `t0 + t × step`, from the crossing point inside the move: times are
  finer than a frame and the same at 30 or 144 fps.
- Shown to the hundredth, kept to the millisecond.

### Recording and ghosts

Record each run as pose samples (position, orientation) at 20 Hz with the gate events. Uses:
a ghost of the best lap to race against (drawn as a faint copy of the aircraft, no collision),
replays, checking leaderboard times later, and reproducing bugs (TODO.md needs a recorded
flight for "drones stuck in walls"). Start in core (`race/recording.ts`, plain arrays), saved
locally with the personal best.

## Web

| Piece | Where |
|---|---|
| Race gates, start pads, guide tube, ghost | `render/race.ts`, using `render/neon.ts` |
| HUD: time, lap, gate, last/best lap, split delta, countdown lights | `ui/RaceHud.vue` |
| Results: times, laps, splits, personal best, Retry / Next track / Menu | `ui/RaceSummary.vue`, controller-first |
| Track list on the start menu | `StartMenu.vue`, a `race` screen; core `menu.ts` gains it |
| Track builder and map editor | `apps/web/src/editor/` (see below) |
| Strings | every file in `i18n/locales` |

The mode is in `FLIGHT_MODES` already (`aircraft.ts`); add it to `AVAILABLE_MODES` only in
dev builds until it is ready (see TODO "Hide unreleased features").

## Track builder

A developer tool first, inside the game (dev builds only), later for players.

### What it does

- **Camera:** a free-fly editor camera (there is none yet: `cameras.ts` has ground, cockpit,
  onboard, chase), with orbit around the selection and "jump to gate".
- **Gates:** add from a palette of kinds; select (click, box, list); move, turn and resize
  with gizmos (Babylon's `GizmoManager`) or number fields; delete; duplicate; copy and paste
  (as JSON on the clipboard, pasted at the point under the cursor); multi-select moves
  together.
- **Snapping:** to the surface under a gate (terrain, roof, floor), to a grid, to 15° turns;
  "face the next gate".
- **Course:** the order as a list (drag to reorder, add a gate twice, reverse a step); the
  guide tube shows it live.
- **Start:** add, move and delete start slots; pick the start/finish gate.
- **Track settings:** a panel for every `RaceTrack` field (layout, format, laps, start kind,
  rules, classes, guide).
- **Undo and redo** for everything.
- **Test fly:** one key flies the track from a chosen slot or gate; Escape comes back to the
  editor where the camera was.
- **Save and load:** in dev, a Vite dev-server endpoint writes the JSON into
  `packages/core/src/data/tracks/` so a track can be committed; everywhere, export and import
  a file; player tracks later in a `TrackStore` (local first, the server once accounts exist).
- **Checks** (`validateTrack`), shown as a list: gates buried in terrain or a structure,
  gates outside the flying area, a course that turns back through a gate's back, slots off the
  ground or on top of each other, a start/finish missing on a circuit.

### How it is built

- **Edits are pure data operations in core** (`editor/edits.ts`): `addGate`, `moveGate`,
  `setSequence`… each returns the new track and its inverse. Undo is a stack of inverses;
  the operations are unit-tested, and the same ones serve the map editor, and a shared
  editing session later.
- The web side (`apps/web/src/editor/`) is only selection, gizmos, panels and the camera.
  It renders the track with `render/race.ts`, so what the builder shows is what races show.
- Selection and gizmos are shared with the map editor: build them generic over "things with
  a place, a turn and a size".

## Map editor

Same editor, a second layer: **map objects** next to the track.

- **Objects.** A `MapObject` is `{ id, kind, position, heading, pitch?, roll?, scale }`, where
  `kind` is a catalogue id. Existing `Structure` boxes (runways, hangars, houses) stay and
  become editable as objects too.
- **Catalogue** (core `props.ts`): for each kind its model file, footprint, and **collision
  boxes** in its own frame. The physics only knows boxes (`world.ts`), so a tunnel is a few
  boxes, a slide a few more. Models are glTF, our own, made by Blender scripts like the
  aircraft (`tools/models/props.py`), with a low-detail version.
- **First kinds:** building and house (the generators exist), container, tunnel, ramp, wall,
  playground (slide, swings, climbing frame), tables and shelves, inflatable obstacles,
  trees, lights, flags.
- **Turned boxes.** `Structure` turns about the vertical only. Ramps and tunnels need pitch
  and roll: give boxes a full orientation (touchAt moves the point into the box's frame first;
  the rest is the same).
- **Where it is saved.** A map is its base (terrain, imagery and buildings from geodata, or a
  made-up ground like town's) plus an objects file, `maps/<id>/objects.json`, versioned like
  tracks. Town's hand-written structures move into that file over time ("Maps as data").
- **Drawing.** Objects of one kind are thin instances of one mesh; static, frozen; they
  join the shadow casters and the graphics presets' detail like buildings.

## Indoor maps

For whoops above all: a gym, a warehouse, a house.
- A map with a floor instead of terrain, walls and a ceiling as boxes (a ceiling is a box
  with `bottom` above the floor), no sky, hills or world tiles.
- `FieldMap` gains an environment: `outdoor` (sun and sky) or `indoor` (its own lights,
  no sun shadows, baked light later), and a ceiling height for the camera and the views.
- The flying area is the room: walls stop the aircraft, so no outside-the-perimeter
  countdown; the ground view stands in the room.
- Small spaces can afford more detail; measure on the budget phone and Quest 3 anyway.

## Maps and first tracks

- **Town** (training map, and a race park): first a one-way sprint down the RC strip and
  back over the lounge roof; then a circuit round the hangars, the lounge and the houses
  where drones start; then race props (the map editor) for a proper drone course.
- **Marshfield** (a real place): a circuit for RC planes around the field with `arch` and
  `pole` gates (pylon racing), and a drone course among the hangars.
- Each track names its classes: whoop and 5-inch tracks have small square gates close
  together; plane tracks have arches and poles far apart.

## Multiplayer

Not built now; what keeps it possible:
- `RaceRunner` holds pilots by id; nothing assumes one pilot.
- Race state is server-authoritative later: the room holds the track id, start time and
  results; clients report gate crossings with their sim times; the server checks order and
  plausibility (speed between gates, the recording). No lockstep, no shared physics
  (ARCHITECTURE.md, "Multiplayer").
- Countdown against the server's clock (an offset measured on join).
- Other pilots are drawn like ghosts (no collision between aircraft at first).
- One room mechanism for races, free flight and the phone as a controller ("Networking
  once" in TODO.md).

## Telemetry and progress

- Events, anonymous like the others: `race_start` `{ track, aircraft, class, assist, format }`
  and `race_finish` `{ track, aircraft, completed, laps, seconds, bestLap, missed, crashes }`.
- Personal bests per track and class in `Profile.progress` (merged monotonically like lesson
  scores), with the recording of the best lap.
- Leaderboards and achievements wait on accounts.

## Plan

Small vertical slices, one commit per concern:

1. **Core gates and runner.** `gates.ts` from training's test (training tests still pass),
   `race/track.ts`, `race/runner.ts` with one-way, laps and best lap, timing inside the step,
   tests. A first town track written as data.
2. **Racing on screen.** `render/neon.ts` out of `render/training.ts`; `render/race.ts`
   (square, ring, pole, bar, start/finish, guide tube, numbers, states); `RaceHud.vue`,
   countdown, `RaceSummary.vue`; a race screen in the start menu (dev builds).
3. **Rules and bests.** Solid gates, missed-gate and crash rules, false starts, personal bests
   in the profile, recording and the best-lap ghost, telemetry.
4. **Track builder** (dev): editor camera, gizmos, palette, course list, slots, settings,
   undo, test fly, save into the repo, checks. Then a Marshfield track made with it.
5. **Map editor:** map objects, the catalogue and first prop models, turned boxes in the
   physics, objects files; town's race park.
6. **Indoor maps:** environment, floor, walls and ceiling, lights; a first indoor track.
7. **Multiplayer races** with the rooms (Accounts and online), leaderboards.

## Open questions

- Gate sizes per class: 1.5 m squares for 5-inch; whoop gates smaller (about 0.6–1 m, to
  check against real whoop races); arches for planes sized by wingspan.
- Ranked times: every assist level, or acro only (and easy separately)?
- Does a crash in `bestLap` void the current lap?
- Solid gates on Easy: off, or soft (bounce, no crash)?
- Player tracks: shared and rated by players, moderated? (Ties to accounts.)
- Track files grow with props: one file per track plus one per map, or a package per place
  like the POI packages (TERRAIN.md)?
