# To do: Aircraft and modes

Part of the to-do list: legend and the other areas in [TODO.md](../TODO.md). Decisions to keep to: [DECISIONS.md](../DECISIONS.md), sections Flight, and Maps and content. Finished items go to [DONE.md](../others/DONE.md).

- [ ] More airplanes, including aerobatic ones.
- [P] Full cockpits for the full-size aircraft: in their model files since 2026-12-23, rounded, with seats,
      doors, radios and headliner; untried by Frank.
- [ ] Tourer follow-ups:
      - [ ] Tune the spiral and phugoid (big pitch swings hands off).
- [ ] Helicopter follow-ups (`heliTrainer`, the 450; `heliPiston`, the piston trainer):
      - [ ] The full-size start-up checklist steps (master, starter, clutch, warm-up) before the
        spool-up: a realistic ground start now only spools the rotor up (`startCold`).
      - [ ] Validate the estimates (docs/aircraft-open-questions.md); the 450 in acro tops out
        near 360°/s of its 400 (cyclic authority):
            - [ ] With an RC pilot.
            - [ ] With a helicopter instructor.
      - [ ] 3D models (original, no maker's trade dress).
      - [ ] Playtest and tune the helicopter lessons' steps (`rcHeli.ts`, `realHeli.ts`, now
        authored and unit-tested against `SPORT_450` and `PISTON_TRAINER`).
- [ ] Whoop 75 follow-ups: fitted to the user's own 75 mm whoop's blackbox (braking ESC,
      momentum drag; docs/FLIGHT_MODEL.md). Still open:
      - [ ] The flip is about 90 ms to 750°/s, against 65 ms in the log (rate PID, feedforward).
      - [ ] Check the drag at speed: a timed straight run, or a log with a GPS module (the user
        may fit one later).
      - [ ] Tune the prop wash wobble against the real whoop (an estimate).
      - [ ] Tune ground effect against the real whoop (an estimate).
      - [ ] The model: the props are flat blades in a blur disc when spinning, no motion blur.
- [ ] Racer 5 follow-ups: tuning against a real 5" blackbox like the whoop's. Crash speeds are
      per quad now (`QuadSpec.crash`); the racer keeps the defaults (6 m/s landing, 7 m/s frame).
- [ ] Glider:
      - [ ] An airplane without a motor.
      - [ ] Thermals, later.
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
          - [P] 6. VR: the 3D remote picture (`render/xrRemotePicture.ts`); untried on the headset.
          - [P] 7. VR comfort chase (`cameras.ts` seat): follows without turning, cuts behind after 60°. Frank tries it.
          - [x] 8. Content: `rc-plane-controller` as the screenplay, en and es (played through in a test).
          - [P] 9. The other four tracks (built 2026-12-23): played through in tests and pictures, untried by Frank.
      - [P] Phase 6: in-world WebXR board (`render/xrPanels.ts`): the step, the cue, the result
        and its choices, Restart step and Skip, the achievement over the result; untried on a headset.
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
            Flown 2026-12-23 with the Cadet, the Kestrel and the Racer 5: "a little boring"; Frank
            will make it more interesting himself.
      - [ ] One gate component for poles, bars and inclined poles, turned sideways.
      - [ ] Race areas: only the world near the course is drawn, ending in haze, and flying close
            to it starts a countdown, then a restart (todo/maps.md, Race areas).
      - Frank's notes after testing, 2026-12-18: all three done 2026-12-21 (two-way steps and
        waypoints in the builder, one next-gate arrow and no start marker; done/2026-12.md).
      - Then the map editor, indoor maps (Maps) and multiplayer races (Accounts and online).
- [ ] Race starts: no collisions between pilots; manage the visibility of other pilots instead
      (RACING.md, "Multiplayer").
- [ ] Mission mode (via `Simulation.on` events):
      - [ ] Frank's notes, 2026-12-24 (his words):
            - [ ] Chase the intruder: "Intruder makes sharp turns. that would be ok for an orb but not for a plane"
            - [ ] Air show: "Roll sometimes not recognized"
            - [ ] Air show: "Loop not allowed in trainer mode which might be the one selected, instruct the
              user to change its mode or force acro/sport"
            - [ ] Air show: "low pass should be from any side"
            - [ ] Air show: "what does land on the airstrip means? I landed inside the green circle but
              didn't recognized it the first time, the second time it did, maybe direction? it is unclear."
            - [ ] Air show: "Ideally we would see visually what the mission wants us to do"
      - [ ] Engine failure landing (Frank, 2026-12-23, after flying it):
            - [ ] Open question: warn about the flaps, or give more instructions on the way down?
            - [ ] Open question: several difficulty levels for the same mission?
      - [ ] Engine failure landing for helicopters: a helicopter needs its model's own engine out for an autorotation.
- [ ] Radio screen follow-ups:
      - [ ] Tune the analog snow's range (250 to 900 m, an estimate).
      - [ ] A tilted 3D radio held in front of the Ground camera (the video as its screen
        texture, no extra display camera).

## Aircraft models
- [ ] 3D models: every aircraft is a model file (MODELS.md, "Aircraft"), with one built file and no low one. Next:
      - [ ] Model detail in the graphics presets (low file on low).
      - [ ] The low file far away (distance LOD).
      - [ ] Meshopt compression once the files grow.
