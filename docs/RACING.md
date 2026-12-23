# Race mode

> **For agents.** Requirements, design and plan for races, the track builder and the map editor. Code:
> core `gates.ts`, `race/`; the builder in `apps/tools/race-track-builder`. Gates: "Gates"; the
> track format: "Tracks"; runner and timing: "Core: the race runner"; the builder: "Track
> builder"; what a race draws and where it ends: "The race area"; status: "Plan". Open work: todo/aircraft.md (Race mode) and todo/maps.md.

Race mode is gates against the clock: fly a track of gates in order, as fast as possible.
Tracks are data. A track builder in the game makes them, at first for developers. A map
editor built on the same tools adds buildings and props, and later indoor maps. Races are
single-player first, but every piece is keyed by pilot id so multiplayer races fit later.

This document holds the requirements, the design and the build plan (Plan, near the end).
What is left to build is also in todo/aircraft.md and todo/maps.md.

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

Decided (2026-12-12):
9. **Any aircraft that fits.** A track is not for one class: a racer-drone track is also
   for whoops, RC planes and RC helicopters. An aircraft may fly a track only if it fits
   through the track's smallest gate (see "Who may fly a track").
10. **Times by assist level.** Every assist level may race. Leaderboards show a time against
    others in the same level (a lap in horizon against horizon laps), with an option to show
    all.
11. **A crash does not void a lap** in best-lap mode; only a restart does.
12. **Player tracks are shared and rated by players.** Moderation is undecided (with
    accounts).
13. **The builder is its own subproject**, like geodata: it builds tracks and map objects
    and later publishes them (see "Track builder").

Decided (2026-12-23):
14. **A race draws only its race area**, so its scenery can be of high quality at the highest
    frame rate: outdoors the world ends in haze 25 to 500 m from the race line (set per track),
    and flying close to the haze starts a countdown, then a restart as after a crash; indoors the world is the room,
    with a low-quality backdrop outside its windows (see "The race area").

Added here, because they are cheap now and costly later:
- **Fair timing.** Times are sim time, interpolated inside the physics step, so they do not
  depend on frame rate (see "Timing").
- **Gate placement apart from course order.** A gate can be flown twice (a figure 8), so the
  order is a list of gate ids, not the gate list itself.
- **Every gate and start slot has a stable id**, for splits, edits, undo and network messages.
- **Tracks are versioned JSON**, engine-neutral ("Maps as data", "Engine-neutral content" in
  TODO.md), checked by a parser in core.
- **Times kept per aircraft and assist level**, so boards can group them either way.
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
| Start slot | A place and heading an aircraft starts from. One is enough; several, set by the map designer, for multiplayer grids. Each pilot gets a free one at random. |
| Format | How a run is scored: time trial, laps, best lap… |

## Gates

### Kinds

Each kind is a shape for the pass test and a look. Sizes are inner openings, in metres.

| Kind | Passes when the aircraft crosses the gate's plane… | Look | Default size |
|---|---|---|---|
| `square` (default) | inside a rectangle `width × height`: any rectangle, wide or tall, not only squares | padded frame with neon edges, standing, or floating on legs | 1.5 × 1.5 (drone racing's 5 ft gate) |
| `arch` | inside a rectangle, open at the top (pylon pair, air-race gate) | two tall poles, neon bands | 10 × 20 (planes) |
| `ring` | inside a circle of `radius` | training's neon ring | r 0.75 |
| `pole` | on one `side` of a vertical bar (`left` or `right` of the race direction), within `reach`, up to `extend` (3) times its height | a pole or flag | h 3, reach 30 |
| `bar` | above (`side: 'above'`) or under (`'below'`, a limbo) a horizontal bar, within `reach`, and up to `extend` (2) times its length past each end | a horizontal pole on two posts | 3 long at 1 m, reach 20 |
| `checkpoint` | inside a large rectangle; only a waypoint unless `required` (below) | nothing; a faint frame when `required` | 20 × 10 |
| `startFinish` | as `square`, but it is the timing line | chequered arch with the lap counter | 3 × 2 |

Poles and bars are forgiving on purpose: a 3 m pole counts a pass on its side up to 9 m up,
and a 3 m bar counts 6 m past each end (15 m in all). `extend` sets it per gate (0: only
the drawn pole or bar); the defaults are `POLE_EXTEND` and `BAR_EXTEND` in `gates.ts`.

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

Built: core `gates.ts` (`Gate`, `gateCrossing(prev, curr, gate, options)` returning
`{ result: 'passed' | 'missed', t, u, v }` or null, `gateMiddle`, `gateOpening`).
Training's ring gates call it (a ring centred where the lesson puts it), with the same
behaviour. Race code imports `gates.ts`, never `training.ts`.

Because the test is segment-against-plane, a fast aircraft never tunnels through a gate, and
a low frame rate only lengthens the segment.

### Solid gates

Real gates are things to hit (built). A track setting `solidGates` (default on) makes each
gate's frame, posts, legs, poles and bars solid boxes (`gateSolids` in `gates.ts`), the
size they are drawn (`gateBeam`, `POLE_THICKNESS`; the renderer uses the same). They go
to `fieldWorld` as `solids`, through `FlightSession.setSolids`: hit by `touchAt` like
buildings, but never stood on by `heightAt`, so under a gate's top beam is not a roof (ground
effect, respawn height). Hitting one hard is a crash, a slow bump is not.
- Only level gates are solid (boxes turn about the vertical only); tilted gates, rings and
  checkpoints are not, for now.
- Boxes are at least `SOLID_DEPTH` (0.3 m) deep along the gate's facing: at the 240 Hz
  physics step a 45 m/s quad moves 0.19 m, so it cannot step over one. Checked with a
  whoop and a 5" quad: posts stop them at every speed, the opening never touches them.
- Off on Easy for now (the open question below: soft or off).
- Thin boxes trapped drones ("drones stuck in walls", fixed): see FLIGHT_MODEL.md, Contacts.
  A core test flies a racer into a post and the top beam at several speeds.

### Look

"Better than training's", and the same family:
- **Shared neon** (built): `render/neon.ts` holds the Fresnel neon and flat materials and the
  GlowLayer; `render/training.ts` and `render/race.ts` each make a kit from it and turn
  their glow on only while they show something.
- **Gates are built once per track** (built), not pooled per frame like training's. Each gate
  is two meshes (the dark frame body merged into one, the neon edges into another, whose
  material shows its state), its number, and a banner on start/finish: about three draw
  calls a gate. Frozen world matrices and materials. The frame bodies cast shadows with the
  scenery's (`sceneryShade.ts`, the presets with all shadows), on maps drawn once and kept,
  not every frame. Thin instances are for later, if long tracks show the draw calls on phones.
- **State colours:** next gate bright, the one after dimmer, the rest faint, passed gates
  green then faint, a missed gate orange until passed. The next gate pulses.
- **Glowing glass** shows where to fly: over the whole opening of a gate, and beside a pole or
  over or under a bar and in an arch, brightest where it is best and fading towards what is
  allowed but far from it (`render/neon.ts`, `glass`). On every preset: filling the screen, it costs
  0.3 ms a frame on Low and 0.8 on High on a Galaxy S21, and 1.8 (Low) and 2.7 (Medium) on a
  Blackview BV4900 Pro.
- **Sounds** (`audio/sound.ts` cues): a chime per gate, a low buzz for a miss, countdown
  beeps and GO, a lap chime (brighter for a new best), a finish fanfare.
- **Numbers.** The course position floats over each gate, facing the camera (a small
  texture drawn once per gate); a gate flown twice shows both ("3·7").
- **Start/finish** has a chequered banner; start slots show as pads on the ground. No arrows.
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

- **Standing start** (default): on a start slot, controls held at idle through a 3 s
  countdown (`RaceSnapshot.holdControls`), so there are no false starts. The clock runs from
  "go"; the first crossing of the start/finish opens lap 1, which therefore includes the
  run-up from the slot.
- **Flying start:** airborne at a slot (`SpawnOptions` `agl`, `speed`, which every flight
  model has); the clock starts at the first crossing of the start gate.

### Formats

| Format | Ends when | Ranks by |
|---|---|---|
| `laps` | the finish (one-way), or `laps` laps done (circuit) | total time |
| `bestLap` | the pilot leaves (endless) | best single lap |
| `practice` | the pilot leaves | nothing kept; splits shown |

Later: elimination and head-to-head (multiplayer), time attack (gates add time to a
countdown), consecutive laps (the best three in a row).

### Rules a track sets

- `missedGate`: `mustPass` (default: the next gate does not count until the missed one is
  flown; real drone races do this), `penalty` (+`penaltySeconds` and carry on), or
  `voidLap` (the lap counts for nothing, the run goes on).
- `crash`: `lastGate` (put back at the last gate passed, facing the next, clock running:
  default) or `restart` (the run starts again). A crash never voids a lap; only a restart
  drops the lap in progress (the best lap stays). Flying close to the race area's haze counts
  as a crash ("The race area").
- `suggested`: aircraft the menu offers first. It does not limit who may fly.
- Every assist level may race; the level flown is saved with each time. One race is flown in one
  level: the menu only offers a new race for another, and a controller's flight mode switch
  starts the race again (Frank, 2026-12-23). Also, boards compare a
  time with others in the same level first (an option shows all levels).

### Who may fly a track

Any aircraft that fits through the course's smallest gate: its span (`AircraftSpec.span`)
times `FIT_CLEARANCE` (1.25) must be no more than the smallest opening (`trackOpening`).
Square, start/finish and checkpoint gates open `min(width, height)`, a ring its diameter, an
arch its width, a bar flown under its height; poles and bars flown over do not limit it. So a
track with 2.5 m gates takes whoops, racers, RC helicopters and RC planes up to 2 m of span,
and not the full-size aircraft. A track meant for planes too uses bigger gates than drone
racing's 1.5 m.

### Data

Built-in tracks in `packages/core/src/data/tracks/<id>.json`, imported like
`tutorials.json`; a parser in core checks them and moves older versions forward. Positions
are in the map's world metres (x east, y up, z north), `y` absolute: the builder snaps to the
surface under a gate, and absolute heights work on roofs and indoors. Angles in radians, as
`MapAnchor` uses.

The types are `RaceTrack`, `RaceGate`, `CourseStep` and `StartSlot` in core
`race/track.ts`, gates' own fields in `gates.ts`. The first track is
`data/tracks/town-strip-loop.json`. In short: gates (id, kind, position, heading, pitch,
roll, width, height, side, reach), the course (gate ids, maybe `reverse`, or `twoWay` to count either way), start slots, and
the rules above. `parseTrack` lists every problem it finds and fills the defaults
(standing start, mustPass, lastGate, solid gates, guide `ahead`, 3 laps on a circuit).

Names and descriptions live in the locales (`race.tracks.<id>.name`), as aircraft names do.
Player-made tracks carry their own name as data (not translated).

## Core: the race runner

`packages/core/src/race/`, no DOM, Babylon or Vue, covered by `pnpm test`:

| File | Holds |
|---|---|
| `gates.ts` (core root, shared with training) | gate shapes, `gatePass`, the boxes of solid gates, the guide curve's points |
| `race/track.ts` | `RaceTrack` types, `parseTrack` (checks, versions), `fitsTrack` |
| `race/check.ts` | `checkTrack`: whether a track can be flown in order on its map ("Track checker") |
| `race/tracks.ts` | the built-in tracks, `findTrack`, `tracksOn(map)` |
| `race/runner.ts` | `RaceRunner`: per-pilot state machine and timing |
| `race/results.ts` | ranking, best laps and splits, personal bests to merge into `Profile.progress` |

`RaceRunner` holds pilots by id (like `Simulation`), and reads each one's state each step:

- Phases per pilot: `grid` → `countdown` → `racing` → `finished`.
- Per pilot: next course index, lap, run start time, lap start, splits, best lap, missed
  gates, penalties, last gate passed (for crash resets).
- `update(time, id, position)` every frame with each aircraft's position (the runner keeps
  the previous one); `place(id, position, time)` after a reset or respawn, so no gate counts
  across the jump. Events through `on()`, like `Simulation.on`: `go`, `gate`, `missed`,
  `lap`, `finish`.
- Missing a gate: crossing its plane near but outside it, or flying the gate after it while
  it is still to do. The track's `missedGate` rule then applies; the first gate of a run
  must always be flown.
- `respawnPose(id, groundAt)`: 3 m past the last gate passed, facing on, at its middle's
  height (or the slot), as `FlightSession.resetTo` takes it. Airplanes will need a speed
  added by the caller. `restart(id, time)`: the run again from the grid.
- `standings()`: finished pilots by time, then the others by progress (laps format), or by
  best lap (endless formats).
- `snapshot(id)`: a plain `RaceSnapshot` for the HUD, the 3D gates and the WebXR card (`render/xrPanels.ts`),
  as `TrainingSnapshot` is for lessons: phase, countdown, time, lap / laps, gate / gates,
  last lap, best lap, split delta against the best, gate states, position (multiplayer).

Wiring: like the training runner, it observes the `FlightSession`. The session's resets
need two hooks the race sets: where a crash puts the aircraft back (the last gate passed, or
the slot), and the start slot as `startAt`. The track must fit inside the flying area of the
views it is flown in (`checkTrack` checks), and, once race areas are built, inside its race
area ("The race area").

### Timing

- **Sim time**, the sum of the physics steps, not the browser clock. App.vue cuts a frame to
  0.1 s, so below 10 fps the sim runs slower than real time (checked; DONE.md, Decide early);
  sim time stays fair.
- A crossing's time is interpolated between the previous and this update, from where the
  move crosses the gate's plane: times are finer than a frame and the same at 30 or 144 fps.
- Shown to the hundredth, kept to the millisecond.

### Recording and ghosts

Built: core `race/recording.ts`. `LapRecorder` keeps the lap being flown as pose samples
(lap clock, position, orientation) at `GHOST_RATE` (20 Hz), on the snapshot's `lapClock`
(seconds into the lap, penalties not counted); `finishLap` turns it into a `Ghost`, and
`ghostPose` plays one back (lerp, and normalised lerp the short way round).
`encodeGhost`/`decodeGhost` store it rounded (cm, ms) and checked: about 30 kB for 30 s.

The app records every lap; a lap that is a new personal best becomes the ghost, saved in
`localStorage` per best's key (`platform/ghostStore.ts`, beside the profile, not in it).
The ghost flies while a lap runs and stops at its end: a see-through magenta copy of the
flown aircraft (`render/ghost.ts`, its meshes cloned once, sharing geometry), no collision,
seen from every view.

Later: whole-run recordings with the gate events for replays, checking leaderboard times,
and reproducing bugs; a
ghosts of other pilots with accounts.

### Track checker

Built 2026-12-21: core `race/check.ts`, `checkTrack(track, map, { structures })`, tests in
`test/trackCheck.test.ts`, whose first test checks every file in `data/tracks/` and every
built-in track on its map, loaded with its terrain and buildings files. So a track that
cannot be flown fails `pnpm test`. Nothing is drawn or shown; the builder's list will read
the same problems.

- **It flies the course.** A line from the first slot through every gate's middle, along
  the way the step counts (reversed, or two-way from the side it comes from), `LEAD` (3 m)
  straight before and after. Between gates the first clear leg of: straight, climbing over
  (5 to 80 m), or stepping 5 to 40 m to a side. The line is flown with `RaceRunner` itself,
  every lap, and must count every step in order, miss none and finish.
- **It checks against the map:** the ground, the map's structures and trees (the tree file
  is not loaded), and the track's own solid gates. `structures` adds more, such as the map
  objects' boxes (`props.ts`, `objectBoxes` with `boxStructure`), so a deck is a deck.
- **Problems are data**: a code, error or warning, and the gate, step, slot, what is in the
  way and where. Errors: `outsideArea`, `buried`, `inSolid`, `blockedGate` (the straight run
  through a gate hits something), `unreachable`, `order`, `noAircraft`, `slotsTooClose` (by
  the widest aircraft that may race, at least 2 m), `slotInGate`. Warnings: `outsideGroundView`,
  `detour` (the straight line hits something, a way round is clear), `lowClearance`,
  `slotOnDeck` (it starts on top), `noStartFinish`.
- **To add, the race area** ("The race area"): `outsideRaceArea`, an error, where the flown
  line, a gate or a slot leaves the race's fly area polygon (or the haze); a warning where the
  polygon's edge cuts into a gate's straight run-up or exit (`LEAD`).
- **Levels:** the room under a deck along the line (its underside down to what is under the
  line) counts like a gate's opening: `opening` and `fits` use it. `fitsTrack` and the race
  menu do not yet; wiring it in changes who is offered a track with a bridge.

## Web

| Piece | Where |
|---|---|
| Race gates, start pads, guide tube (built); ghost (later) | `render/race.ts`, using `render/neon.ts`; `Renderer.setRace`, `setRaceProgress` |
| HUD: countdown, time, lap, gate, last/best lap, delta, missed-gate warning, position | `ui/RaceHud.vue` |
| Results: total, laps with the best marked, Race again (focused) / Track list | `ui/RaceSummary.vue` |
| Track list, aircraft that fit, assist level | `StartMenu.vue`, its `race` screen; core `menu.ts` |
| Restart: the Reset quick button (R, or a controller's reset button), or New race with the same settings | `InGameMenu.vue` quick buttons; the race selection screen |
| Pause, leave or change the race: the Menu button opens the race selection screen (Back to race, Resume, New race); no Restart race or Exit race items | see docs/design/README.md, "In flight and the selection screens" |
| Wiring | `App.vue`: `startRace`, `toGrid`, `restartRace`; the session's `respawn` and `crashDelay` (2 s) |
| Track builder and map editor | their own subproject, `apps/tools/race-track-builder` (see below) |
| Strings | the builder's own `src/i18n/locales` |

Race is in `AVAILABLE_MODES`, so its menus are on in every build (asked for, 2026-12-12).
Hide it again in release builds if needed (TODO "Hide unreleased features"). The 450 RC
helicopter is offered in races, since it fits the gates.

During a standing start's countdown the controls are held at idle (`NEUTRAL`). After a
crash the aircraft is back past the last gate after 2 s; airplanes come back flying at
`AIRPLANE_RESPAWN_SPEED`. Each reset tells the runner (`place`), so no gate counts
across the jump.

## Track builder

Its own subproject, `apps/tools/race-track-builder`, as geodata is `apps/tools/geodata`: it builds tracks and map
objects and later publishes them (to the repo now, to a CDN or R2 bucket and the server
later, next to geodata's built places). A developer tool first, later for players (then
inside the game, or the same pages served to them).

It imports core for the data and its edits, and the game's renderer to show the map, gates
and props exactly as races do. Decided at step 4: it imports the game's code from
`apps/web/src` by path (the `@web` alias), the whole renderer (`startRenderer`, with its
dev free camera) rather than pieces, and serves the game's `public/` folder, so maps, tiles
and models load as in the game. A `packages/render` can come when a third app needs it.

**Run it:** `pnpm --filter race-track-builder dev`, then http://localhost:5180 (`?track=<id>` opens
one; `?map=<place>` opens a map or published place for a new track, and the new-track map list has
every place in the catalog). Built so far (2026-12-13), first slice:
- The game's renderer with its free camera (drag to look around, right-drag or Shift-drag
  to move, wheel to zoom) and two hooks added for tools: `Renderer.scene` and
  `setPointerClaim` (presses on a gizmo or a gate are the builder's, not the camera's).
- Click a gate or a start slot in the view or the lists to pick it: it glows as a race's
  next gate does (the whole course's guide shows). Babylon gizmos move it (world axes) or
  turn it (heading, 15° snaps); a gate standing on the ground stays on it while moved.
  Number fields for every gate and slot field (angles in degrees).
- Add any kind of gate where the camera looks, facing the same way, after the picked
  gate's step; a start slot; duplicate (beside it); delete; face the next gate; onto the
  ground; fly it again (a step through it); look at it.
- The builder always shows the full race line. Under Guide waypoints, pick the leg into a
  numbered gate to add points at the camera target, adjust their coordinates, and reorder
  them. The race line runs through these points in order. Only gates count in the race.
- A checkpoint is a waypoint with a direction (core `track.ts`, `countedSteps`): the race line
  goes through it the way it faces, and once flown through, a crash puts the aircraft back there.
  Skipping it is no miss, and it is not drawn in a race. After a crash at a gate, the aircraft
  faces the next waypoint or checkpoint of the leg, if it has one. Must be flown through
  (`required`) makes it count as a gate; the first gate, and a one-way course's last, always count.
- Tools down the side of the view: E select (the default: no arrows in the way), W move, R turn,
  G grid. What a click would pick is outlined under the pointer.
- A start slot shows as an arrow at the height the aircraft starts at, on the road or deck over
  it, facing its way; drag it up for a start in the air.
- Edits not saved are kept in the browser, one copy per course and per map (`src/unsaved.ts`),
  and offered again when it is opened.
- The course list: earlier, later, the other way, out of the course. Start slots. Every
  track setting, and the suggested aircraft. A new track on any map.
- Undo and redo (core `History`), keys (E select, W move, R turn, F look, Ctrl+D, Delete, Ctrl+Z,
  Ctrl+Y, Ctrl+S, Escape).
- Checks (core `editor/checks.ts`), listed by gate, step or slot, click to go there;
  errors stop Test Fly and release. Save draft keeps incomplete layouts.
- [Drafts and local release](CONTENT_RELEASES.md): Save draft writes content/drafts/tracks/<id>.json.
  Release locally promotes the saved course into core and registers it for game builds.
- Test fly: Test fly (the first slot), or Fly from here on a slot or a gate, opens the game
  (its dev server, at the address under Test flying; default http://localhost:5173/) in one
  window kept for test flights, with the track as it is now in the URL (`#test-track=…`,
  core `editor/testRun.ts`). From a gate it is a flying start 30 m before it, through the
  rest of the course and, on a circuit, back through the start/finish. The game flies it at
  once and again each time the builder sends it, as a test track (`setTestTrack`: found
  before a built-in one with the same id). Dev only; no personal best, ghost or telemetry
  is kept from it. Tested before saving: errors in Checks stop it as they stop a release.
- Tooltips on every button and field.
- Later (2026-12-14 and 15): copy and paste, snapping to a grid, dragging a step in the course
  list onto another, and a check for start slots off the ground.

Multi-select (2026-12-16): Shift+click in the view or the lists picks several gates and slots,
Ctrl+A every gate; they move and turn together about the one with the gizmos, and Delete takes
them all (core `moveItems`, `removeItems`). No box select yet.

Next: a Marshfield track made with it.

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
  rules, suggested aircraft, guide).
- **Undo and redo** for everything.
- **Test fly:** one key flies the track from a chosen slot or gate; Escape comes back to the
  editor where the camera was (the builder opens the game on the track, or embeds its flight).
- **Save and load:** the builder opens working drafts before released courses; export and import a file;
  player tracks later in a `TrackStore` (local first, the server once accounts exist),
  shared and rated by players.
- **Checks** (core `checkTrack`, "Track checker"; the builder's list is still to do), shown as a list: gates buried in terrain or a structure,
  gates outside the flying area, a course that turns back through a gate's back, slots off the
  ground or on top of each other, a start/finish missing on a circuit.

### How it is built

- **Edits are pure data operations in core** (`editor/edits.ts`, built): `addGate`,
  `updateGate`, `removeGate`, `duplicateGate`, `addStep`, `moveStep`, `reverseStep`,
  `addSlot`, `setSettings`… each returns a new track and never changes the one given, so
  undo keeps the old tracks (`History`, snapshots: tracks are small). Unit-tested in
  `editor.test.ts`. A shared editing session later sends the edits themselves; they can
  return their inverses then.
- The builder's own code (`apps/tools/race-track-builder`) is only selection, gizmos, panels and the camera.
  It renders the track with `render/race.ts`, so what the builder shows is what races show.
- Selection and gizmos are shared with the map editor: build them generic over "things with
  a place, a turn and a size".

## Map editor

Same editor, a second layer: **map objects** next to the track.

- **Objects.** A `MapObject` is `{ id, kind, position, heading, pitch?, roll?, scale?, bend? }`, where
  `kind` is a catalogue id. Existing `Structure` boxes (runways, hangars, houses) stay and
  become editable as objects too.
- **Round corners** (2026-12-23). `bend` on a `MapObject`: the rad it turns from its back to its front, right for
  positive; its length stays, its look and its boxes curve (`model/bend.ts`). Only kinds that say `bends`: kerbs,
  walls, barriers, fences. In the builder an object within 30 m of a road shows how far it is from its edge, "Fit to
  road" and "Continue", which adds more after it, end to end (`editor/alongRoad.ts`). Within 30 cm of the edge a
  piece takes the road's height and bank, and one lying on the road is laid on its surface where it twists;
  farther out it stands on the ground. Straight ones are still thin
  instances; the bent ones of a kind are one mesh per material.
- **Catalogue** (core `props.ts`): for each kind its model file, footprint, and **collision
  boxes** in its own frame. The physics only knows boxes (`world.ts`), so a tunnel is a few
  boxes, a slide a few more. Models are glTF with a low-detail version, built from a model
  file: a list of named parts, edited in the builder ([MODELS.md](MODELS.md)).
- **First kinds:** building and house (the generators exist), container, tunnel, ramp, wall,
  playground (slide, swings, climbing frame), tables and shelves, inflatable obstacles,
  trees, lights, flags.
- **Turned boxes.** Done in the physics: `Structure.pitch` and `roll`, for ramps and tunnels
  (touchAt moves the point into the box's frame first; the rest is the same). Not drawn yet.
- **Where it is saved.** A map is its base (terrain, imagery and buildings from geodata, or a
  made-up ground like town's) plus an objects file, `maps/<id>/objects.json`, versioned like
  tracks. Town's hand-written structures move into that file over time ("Maps as data").
- **Drawing.** Objects of one kind are thin instances of one mesh; static, frozen; they
  join the shadow casters and the graphics presets' detail like buildings.

- **Built in core (2026-12-21, `props.ts`, tests in `test/props.test.ts`).** The catalogue `PROPS` (kinds `kartTrack`, `pitLane`, `footpath`, `kerb`,
  `tyreWall`, `footbridge`, `pillar`, each with its model files, source, licence and credit,
  checked by `catalogueProblems`); `MapObject` and `RoadPiece` (a centreline of points, each with
  its height, bank and width) in the objects file, `src/data/maps/<map>/objects.json`, read by
  `parseMapObjects`, which lists every problem. `objectBoxes` gives every object's and road's
  collision boxes in world axes (road boxes have their top on the centreline and an underside
  their kind's thickness below it, so a raised stretch is a deck open below), `boxStructure`
  makes one a `Structure` for `fieldWorld`. A road's look and collision share one surface, the
  ribbon: `roadEdges` (its banked, mitred edges) and `roadSurface` (the rows its mesh runs
  through); `roadBoxes` are cut until each keeps within `ROAD_TOLERANCE` (5 cm) of it, with no
  solid road outside it and no hole in it (`roadSurfaceAt` gives the drawn heights, for the
  builder and tests). A box lies along its stretch or along one of its edges, so a stretch whose
  width changes takes a few boxes, not one a metre. A turn is at most 90° at one point. `levelsAt` gives the levels to snap
  to (tops covered by another solid left out) and `headroomAt` the room under a deck. Working out
  the boxes takes about 0.15 to 0.3 s for the example (209 boxes) in Node, so do it once when a
  map loads. An example with the overpass: `test/cases/karting-overpass.objects.json`.

- Maps with authored objects draw the roads from their ribbon rows and the models in batches by
  material. The game and builder share that renderer. Flight and track checks use the same
  collision boxes, computed once per objects file.

### Requirements from Frank (2026-12-21)

The map editor lives in the track builder (one editor, not a second tool), and it is used a
lot: karting and real car circuits, playgrounds, fountains, trees and other 3D things, on
made-up maps and real places alike.

- **3D from the start, not a flat layer.** Anything can stand above or below anything else.
  The first test is the town's karting circuit with an overpass: the track runs over its own
  footbridge, and pilots fly under it. So:
  - A **road piece** (karting track, car circuit, path) is a ribbon along a centreline of points,
    each point with its own height and bank, not a shape drawn on the ground. It can rise onto a
    bridge, cross itself at another level, and go back down.
  - **Decks and undersides are real.** A bridge or overpass is solid on its top and its
    underside, open below (`Structure.bottom` above the ground: the physics has it already), with
    pillars or walls as their own pieces. Ramps and banking use the turned boxes (`pitch`,
    `roll`: in the physics, not drawn yet).
  - **Placing snaps to the surface under the pointer at that level**: the ground, a deck or a
    roof. A gate, a prop or a start slot can go under a bridge or on top of it.
  - **The checks know about levels**: the track checker and "Who may fly a track" measure the
    clearance under a bridge like a gate's opening.
- **Models from outside sources may be used**, as long as the licence allows a commercial game
  and does not forbid changes. Each catalogue kind records where its model came from, its
  licence and the credit to show, as the controller database does for its facts. A model is
  converted to glTF and given our own low-detail version and collision boxes. Sources to look at
  first, all checked again before use:
  - Kenney (kenney.nl): game asset kits, CC0.
  - Quaternius (quaternius.com): low-poly model packs, CC0.
  - Poly Haven (polyhaven.com): models, textures and skies, CC0.
  - ambientCG (ambientcg.com): textures (asphalt, kerbs, grass, concrete), CC0.
  - Poly Pizza (poly.pizza): low-poly models, each CC0 or CC BY: check each one.
  - Sketchfab: per model; CC BY is fine with a credit, never NC (non-commercial) or ND (no
    changes), and nothing ripped from other games.
  CC BY needs a credits screen in the game (none yet: build it with the first such model).
  Our own model files ([MODELS.md](MODELS.md)) are the default for simple shapes.
- **Real places:** circuits that OpenStreetMap maps as `highway=raceway` (kart and car tracks)
  can be imported by the geodata tool into the same objects file, then fixed in the editor.
  OSM data is ODbL: keep it apart as geodata keeps buildings (todo/geodata.md, ODbL).

## The race area

Decided by Frank (2026-12-23; DECISIONS.md, Maps and content). A race keeps to a small piece of
its map, so the scenery there can be of high quality while the frame rate stays at its highest.
It holds on real places and made-up maps alike. None of it is built yet (todo/maps.md, Race
areas). Free flight, training and missions keep the flying area as it is (core `map.ts`,
`flyingArea`), also on maps that have races.

- **Outdoor: haze round the race line.** The race area is everything within the track's race
  radius of the race line: the line the track checker flies from the start slots through every
  gate, with its detours ("Track checker"). The distance is measured flat, over the ground, so
  the edge is a wall at any height, like the flying area's today (Frank, 2026-12-23). The radius is 25 to 500 m and set per race track, not per map (a field such as
  `raceRadius` in the track file; Frank, 2026-12-23), so a whoop course and a plane circuit on
  the same map each get their own. At the edge the world fades into haze, as at the flying area's haze wall today
  (`render/boundary.ts`), and nothing beyond it is drawn: no terrain, imagery, buildings, trees,
  world tiles or hills.
- **Near the haze, a countdown.** Flying close to the haze counts as leaving the flying area, as
  in free flight (core `session.ts`, `OUTSIDE_RESET`): a countdown starts, flying back in stops
  it, and when it ends the pilot restarts as after a crash, by the track's `crash` rule (back at
  the last gate with `lastGate`, or the run again with `restart`; "Rules a track sets"). Frank,
  2026-12-23:
  - **The fly area polygon.** Leaving it starts the countdown. It lies inside the haze or along
    it, and is drawn by hand (or by an agent) to the track's shape and size, in the track
    builder.
  - **The countdown's length** has a default per kind of aircraft, which a race track may
    override (like the haze distance and the polygon, per track). The starting values are 5 s
    for drones, 10 s for RC helicopters, 15 s for RC planes, 30 s for helicopters and 45 s for
    airplanes, to tune after flying the town karting race and the Marshfield pylons.
  - **Haze distances for today's tracks** (Frank, 2026-12-23; to set in the track files once
    the field exists): town karting about 50 m, town strip loop 150 m, Marshfield Tree-line
    pylons 300 m (planes need room to turn).
  - **The haze does nothing.** It is not a wall and does not reset: the pilot flies back, or flies
    on into nothing until the countdown ends and restarts them.
- **Indoor: the room is the world.** An indoor race map draws only the indoor space ("Indoor
  maps"). Where it has windows or open doors, a low-quality backdrop is drawn outside them:
  flat or low-poly trees, mountains far off, a sky. It is not solid and nothing behind it is
  drawn: flying out through an opening starts the same countdown.
- **Hybrid tracks**, partly outdoors and partly indoors (in and out of a hangar, say), follow the
  outdoor rules: the haze, the fly area polygon and its countdown (Frank, 2026-12-23).
- **What it frees.** Inside the area the graphics presets can afford more near the eye (detail
  textures, grass, denser trees, finer buildings, shadows for all of it), and the view distance
  is the haze, not the scenery's edge. The presets keep their job: Low on the budget phone must
  still hold its frame rate (DECISIONS.md, "Performance budget"), so `pnpm bench` gets a race
  scene.
- **What it needs from the data and the tools.**
  - The track's race radius, with its check (25 to 500 m), and the fly area polygon where the
    countdown starts.
  - The track checker's new problems (above, "Track checker").
  - A race package can carry only the area: the terrain, imagery, buildings and objects within
    the radius, and the backdrop, not the whole place (todo/geodata.md, Places bundled per build;
    CONTENT_RELEASES.md, "Build selection and delivery").
  - The track builder draws the area's edge and lists the new problems.

## Indoor maps

For whoops above all: a gym, a warehouse, a house.
- A map with a floor instead of terrain, walls and a ceiling as boxes (a ceiling is a box
  with `bottom` above the floor), no sky, hills or world tiles.
- `FieldMap` gains an environment: `outdoor` (sun and sky) or `indoor` (its own lights,
  no sun shadows, baked light later), and a ceiling height for the camera and the views.
- The flying area is the room: walls stop the aircraft, so no outside-the-perimeter
  countdown; the ground view stands in the room.
- In a race the room is the whole world ("The race area"): outside it, only a low-quality
  backdrop seen through windows and open doors (fake trees, mountains far off). Flying out
  through an opening starts the same countdown as near the outdoor haze.
- Small spaces can afford more detail; measure on the budget phone and Quest 3 anyway.

## Maps and first tracks

- **Town** (training map, and a race park): first a one-way sprint down the RC strip and
  back over the lounge roof; then a circuit round the hangars, the lounge and the houses
  where drones start; then race props (the map editor) for a proper drone course.
- **Marshfield** (a real place): a circuit for RC planes around the field with `arch` and
  `pole` gates (pylon racing), and a drone course among the hangars.
- Gate sizes decide who flies (see "Who may fly a track"): tight whoop courses have small
  gates (about 0.6–1 m, to check against real whoop races); courses with 2.5 m gates or
  bigger also take RC planes and helicopters; plane courses use arches and poles.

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

- Events, anonymous like the others (built): `race_start` `{ track, aircraft, assist, format }`
  and `race_finish` `{ …the same, finished, laps, seconds, bestLap, missed, crashes }`, sent
  at the finish, or with `finished: false` when a race is left or restarted while racing.
- Personal bests per track, aircraft and assist level (built): `Progress.races`, keyed by
  `raceKey(track, aircraft, assist)`, best lap and best race time, merged monotonically
  like lesson scores (`recordRaceResult` in `progress.ts`). Counted laps and finished
  races are kept, practice is not. The HUD shows the PB; the results say when one is beaten.
- Leaderboards and achievements wait on accounts. A board shows a time against the same
  assist level first (horizon against horizon), with an option for all levels; also
  filterable by aircraft.

## Plan

Small vertical slices, one commit per concern:

1. **Core gates and runner** (done 2026-12-12). `gates.ts` (training's lessons use it),
   `race/track.ts`, `race/tracks.ts`, `race/runner.ts` (one-way, laps, best lap, practice,
   the missed-gate rules, restart, respawn, standings), tests in `gates.test.ts` and
   `race.test.ts`, and the first town track (`town-strip-loop`).
2. **Racing on screen** (done 2026-12-12, not yet played on devices). `render/neon.ts`;
   `render/race.ts` (rectangles of any size, rings, arches, poles, bars, checkpoints,
   start/finish, numbers, guide, start pads, state colours); `RaceHud.vue`, countdown,
   `RaceSummary.vue`; the race screen in the start menu; Restart and Exit race in the
   in-game menu; crash respawns past the last gate through the session.
   Changed 2026-12-13: the Paused panel, Restart race and Exit race go away. The Menu button
   opens the race selection screen, which pauses the race: Back to race (top right, cancels
   any changes), then Resume (while the race, map and aircraft are unchanged) and New race.
   New race leaves the old one; with the same settings it is a restart. Reset (R, or a
   controller button) also restarts. The aircraft is fixed during a race, so picking another
   aircraft, map or race only offers New race, with a note that progress is lost. See
   docs/design/README.md, "In flight and the selection screens".
3. **Rules and bests.** Done 2026-12-13: forgiving poles and bars (`extend`), sounds and
   the next-gate arrow, solid gates, personal bests in the profile, recording and the
   best-lap ghost, race telemetry, and player settings for the guide line and the ghost
   (Settings, Flying: `raceGuide`, the track's or one for all; `raceGhost`).
4. **Track builder** (`apps/tools/race-track-builder`): editor camera, gizmos, palette, course list, slots, settings,
   undo, test fly, save into the repo, checks. Then a Marshfield track made with it.
   First slice in (2026-12-13), test fly and tooltips (2026-12-13): all but copy and
   paste, multi-select and grid snapping ("Track builder" above).
5. **Map editor:** map objects, the catalogue and first prop models, turned boxes in the
   physics, objects files; town's race park.
6. **Indoor maps:** environment, floor, walls and ceiling, lights; a first indoor track.
7. **Multiplayer races** with the rooms (Accounts and online), leaderboards.
8. **Race areas** ("The race area"): the map's radius, the area, the fly area polygon and its
   countdown in core with tests, the checker's new problems, then the haze and drawing only the area, the
   presets inside it and race packages. Indoor maps (step 6) take their window backdrops from
   it.

## Open questions

- Whoop gate sizes: about 0.6–1 m, to check against real whoop races.
- Solid gates on Easy: off, or soft (bump, no crash)? Leaning to soft: nothing hard-crashes
  in easy. Off for now.
- Player tracks are shared and rated; moderated or not? (With accounts.)
- Track files grow with props: one file per track plus one per map, or a package per place
  like the POI packages (TERRAIN.md)?
