# To do: Aircraft and modes

Part of the to-do list: legend and the other areas in [TODO.md](../TODO.md). Decisions to keep to: [DECISIONS.md](../DECISIONS.md), sections Flight, and Maps and content. Finished items go to [DONE.md](../others/DONE.md).

- [ ] More airplanes, including aerobatic ones.
- [ ] Full cockpits for the full-size aircraft, starting with the tourer. Now boxes: frame,
      window frames, seats, door panels, carpet and headliner (`render/cabin.ts`).
      - [ ] The panel's master, avionics and magneto switches move (the panel is in DONE.md).
- [ ] Tourer follow-ups:
      - [ ] Tune the spiral and phugoid (big pitch swings hands off).
- [ ] Helicopter follow-ups (`heliTrainer`, the 450; `heliPiston`, the piston trainer):
      - [ ] A start-up and spool-up procedure: both start spun up at their governed rpm.
      - [ ] Validate the estimates (docs/aircraft-open-questions.md); the 450 in acro tops out
        near 360°/s of its 400 (cyclic authority):
            - [ ] With an RC pilot.
            - [ ] With a helicopter instructor.
      - [ ] 3D models (original, no maker's trade dress).
      - [ ] Mission mode for the piston trainer.
      - [ ] Playtest and tune the helicopter lessons' steps (`rcHeli.ts`, `realHeli.ts`, now
        authored and unit-tested against `SPORT_450` and `PISTON_TRAINER`).
- [ ] Whoop 75 follow-ups: fitted to the user's own 75 mm whoop's blackbox (braking ESC,
      momentum drag; docs/FLIGHT_MODEL.md). Still open:
      - [ ] The flip is about 90 ms to 750°/s, against 65 ms in the log (rate PID, feedforward).
      - [ ] Check the drag at speed: a timed straight run, or a log with a GPS module (the user
        may fit one later).
      - [ ] Tune the prop wash wobble against the real whoop (an estimate).
      - [ ] Tune ground effect against the real whoop (an estimate).
      - [ ] The model (packages/core/src/data/models/whoop.json): its canopy cheeks are still blocks.
      - [ ] The model: the props are flat blades in a blur disc when spinning, no motion blur.
- [ ] Racer 5 follow-ups: tuning against a real 5" blackbox like the whoop's. Crash speeds are
      per quad now (`QuadSpec.crash`); the racer keeps the defaults (6 m/s landing, 7 m/s frame).
- [ ] Glider:
      - [ ] An airplane without a motor.
      - [ ] Thermals, later.
- [ ] "How to fly", Bank right on a flat screen: the label "Watch the wing tips" (`render/partTag.ts`)
      lands on the big message; the Cadet from its model file sits 3 cm lower in view. The message
      cannot just move up: on phones it would cover the buttons.
- [ ] Training mode: guided lessons across all five disciplines, from taxiing to landing
      (see [TRAINING.md](../TRAINING.md)). Phases 1–5 are built: core runner & spawns, pooled 3D
      markers & pulsing surface callouts, weighted 70% grading & timer, redesigned training
      menu (`Training.dc.html`), and all 5 tracks / 19 lessons (`en`/`es`). Next:
      - [ ] Your controller, the first lesson of every track (TRAINING.md, "Your controller"):
        - [x] Core: `lockView` on a lesson, the notice when the view is changed.
        - [x] rcPlane's lesson (`rc-plane-controller`, built 2026-12-21): the meet steps move there from `rc-plane-controls`, chase view
              held, throttle, a short roll; the taxi lesson starts in chase, then the ground view.
        - [x] The other four tracks' lessons (the tourer's control checks move too): the
              helicopters and drone share `lessons/controller.ts`; untried in play.
        - [P] The controller drawing per input: on screens the sticks along the bottom show
          during a hint, with the asked keys lit when the keyboard flies, or only the arrows
          (laid out by the stick mode) with a controller, radio or touch; in VR the remotes'
          drawing on the card, redrawn 2026-12-21 after Frank's reference (whole remotes from
          above, side view for the trigger); the turn also lights the rudder. Untried by Frank.
        - [ ] The screenplay (Frank, 2026-12-21; TRAINING.md, "Your controller": "The
              screenplay" and "Build order"), RC airplane first; one item per commit:
          - [x] 1. Core schema: banner, freeze, tag, autopilot, after, fade, timeout, scene start, `hud`
                (the runner and snapshot; the web app does not use them yet).
          - [x] 2. Autopilot holds: speed, height, wings level (`autopilot.ts`, through the rescue switch).
          - [x] 3. Flat: banner, card as title and picture, readouts hidden, world paused, fade.
          - [P] 4. 3D tags on the aircraft's parts (`render/partTag.ts`), flat and VR; untried on the headset.
          - [P] 5. VR: banner board, fade, card placed by the aircraft, haptics and glow on the
                real remote; the remotes' guide not opened before this lesson. Done: the card by the aircraft in
                the chase, the banner as the card's head, no readouts. The banner's
                own board, the glow, the fade, the haptics and the guide are in; untried on the headset.
          - [ ] 6. VR: the 3D remote picture.
          - [P] 7. VR comfort chase (`cameras.ts` seat): follows without turning, cuts behind after 60°. Frank tries it.
          - [x] 8. Content: `rc-plane-controller` as the screenplay, en and es (played through in a test).
          - [ ] 9. The other four tracks, after Frank has played it.
      - [P] Phase 6: in-world WebXR board (`render/xrPanels.ts`): the step, the cue, the result
        and its choices, Restart step and Skip; untried on a headset. Still to do: the
        achievement banner.
      - [ ] Live playtest tuning on the 4 newer tracks.
      - [ ] *(optional)* Leaderboards.
- [P] Race mode: gates against the clock, one-way or circuits with laps (see [RACING.md](../RACING.md)).
      Steps 1 and 2 are in: core `gates.ts` (shared with training), `race/` (track format, the
      runner, who fits which track), the first town track, and racing on screen (gates, HUD,
      results, the race menu), and step 3: sounds, the next-gate arrow, forgiving poles and
      bars, solid gates (off on Easy), personal bests, the best-lap ghost, telemetry, guide and
      ghost settings. Step 4, the track builder (`apps/tools/race-track-builder`,
      `pnpm --filter race-track-builder dev`): first slice and test fly in, copy and paste, grid snapping
      and dragging steps in the course list.
      - [ ] Play it on a phone and tune it.
      - [ ] Play it on a desktop and tune it.
      - [ ] Frank: fly and tune Marshfield Tree-line pylons (`marshfield-tree-pylons`) in the track builder.
      - [ ] One gate component for poles, bars and inclined poles, turned sideways.
      - [ ] Race areas: only the world near the course is drawn, ending in haze, and flying close
            to it starts a countdown, then a restart (todo/maps.md, Race areas).
      - Frank's notes after testing, 2026-12-18: all three done 2026-12-21 (two-way steps and
        waypoints in the builder, one next-gate arrow and no start marker; done/2026-12.md).
      - Then the map editor, indoor maps (Maps) and multiplayer races (Accounts and online).
- [ ] Race starts: no collisions between pilots; manage the visibility of other pilots instead
      (RACING.md, "Multiplayer").
- [ ] Mission mode (via `Simulation.on` events):
      - [ ] Rescues: a rescue mission to play (the runner's slow hover is in, DONE.md).
      - [ ] Deliveries: a delivery mission to play (the runner's load and unload are in, DONE.md).
      - [ ] Pursuit: a pursuit mission to play, its target drawn (the runner's pursuit is in, DONE.md).
      - [ ] Air shows: a show to fly, its figures shown (the runner's loops and rolls are in, DONE.md).
      - [ ] Engine failure landing for helicopters: a helicopter needs its model's own engine out for an autorotation.
- [ ] Radio screen follow-ups:
      - [ ] Tune the analog snow's range (250 to 900 m, an estimate).
      - [ ] A tilted 3D radio held in front of the Ground camera (the video as its screen
        texture, no extra display camera).

## Aircraft models
- [ ] 3D models: `pnpm models` builds each airplane in Blender from its flight spec
      (apps/tools/asset-pipeline/models), to apps/web/public/models. Cadet done (high and low detail).
      The Cadet is a model file now, built with no Blender (MODELS.md, "Aircraft"), with one file and no
      low one yet; new aircraft can start as model files. Next:
      - [ ] Model detail in the graphics presets (low file on low).
      - [ ] The low file far away (distance LOD).
      - [ ] Meshopt compression once the files grow.
      - [ ] Hand detail and paint in Blender on top of the generated base.
