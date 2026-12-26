# History: docs/RACING.md

Moved out of docs/RACING.md on 2026-12-26. Not default reading.

## Track builder: the original plan list (most of it built)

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


## Track builder: dated progress notes

**Run it:** `pnpm --filter race-track-builder dev`, then http://localhost:5180 (`?track=<id>` opens
one; `?map=<place>` opens a map or published place for a new track, and the new-track map list has
every place in the catalog). Built so far (2026-12-13), first slice:

- Later (2026-12-14 and 15): copy and paste, snapping to a grid, dragging a step in the course
  list onto another, and a check for start slots off the ground.

Multi-select (2026-12-16): Shift+click in the view or the lists picks several gates and slots,
Ctrl+A every gate; they move and turn together about the one with the gizmos, and Delete takes
them all (core `moveItems`, `removeItems`). No box select yet.

Next: a Marshfield track made with it.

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

