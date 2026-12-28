# To do: Aircraft and modes

Part of the to-do list: legend and the other areas in [TODO.md](../TODO.md). Decisions to keep to: [DECISIONS.md](../DECISIONS.md), sections Flight, and Maps and content. Finished items go to [DONE.md](../others/DONE.md).

- [ ] More airplanes, including aerobatic ones.
- [ ] Seaplane follow-ups (`floatplane`; FLIGHT_MODEL.md, "Floats"):
      - [ ] Frank: try it (take-off, landing, taxiing) and say what to tune.
      - [ ] Wake and spray, and a sound of water (today the rumble of wheels).
      - [ ] Waves, that rock it: the water is flat.
- [P] Full cockpits for the full-size aircraft: in their model files (seats, doors, radios,
      headliner); untried by Frank.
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
      - [ ] Playtest and tune the helicopter lessons' steps (`rcHeli.ts`, `realHeli.ts`; unit-tested
        against `SPORT_450` and `PISTON_TRAINER`).
- [ ] Whoop 75 follow-ups (fitted to Frank's own whoop's blackbox; docs/FLIGHT_MODEL.md):
      - [ ] The flip is about 90 ms to 750°/s, against 65 ms in the log (rate PID, feedforward).
      - [ ] Check the drag at speed: a timed straight run, or a log with a GPS module (Frank
        may fit one later).
      - [ ] Tune the prop wash wobble against the real whoop (an estimate).
      - [ ] Tune ground effect against the real whoop (an estimate).
      - [ ] The model: the props are flat blades in a blur disc when spinning, no motion blur.
- [ ] Racer 5 follow-ups: tuning against a real 5" blackbox like the whoop's. Crash speeds are
      per quad now (`QuadSpec.crash`); the racer keeps the defaults (6 m/s landing, 7 m/s frame).
- [ ] Glider:
      - [ ] An airplane without a motor.
      - [ ] Thermals, later.
- [ ] Training mode ([TRAINING.md](../TRAINING.md)): five tracks, 24 lessons, built. What is left
      is Frank's try, mostly on the headset (FRANK.md, "On the Quest 3"):
      - [ ] Your controller, the first lesson of every track (TRAINING.md, "Your controller"):
        - [P] The controller drawing per input: the sticks along the bottom during a hint (asked keys
          lit for the keyboard, arrows by stick mode for a controller, radio or touch); in VR the
          remotes' drawing on the card, after Frank's reference; the turn lights the rudder. Untried by Frank.
        - [ ] The screenplay (Frank, 2026-12-21; TRAINING.md, "The screenplay" and "Build order"), every
              item built; untried by Frank on the headset:
          - [P] 4. 3D tags on the aircraft's parts (`render/partTag.ts`), flat and VR.
          - [P] 5. VR: the card by the aircraft in the chase, the banner's own board, the glow and
                haptics on the real remote, the fade, the remotes' guide not opened before this lesson.
          - [P] 6. VR: the 3D remote picture (`render/xrRemotePicture.ts`).
          - [P] 7. VR comfort chase (`cameras.ts` seat): follows without turning, cuts behind after 60°.
          - [P] 9. The other four tracks: played through in tests and pictures.
      - [P] Phase 6: in-world WebXR board (`render/xrPanels.ts`): the step, the cue, the result
        and its choices, Restart step and Skip, the achievement over the result; untried on a headset.
        - [ ] After Frank's first try of "How to fly" in VR (2026-12-27; flat and VR unless it says otherwise):
          - [ ] The same for every lesson: each moment shows and asks only what it teaches. Done for "How to fly" and
                the four RC airplane lessons (docs/TRAINING.md, "Taxi, landing and the rest"); the other 15
                after Frank has tried these.
          - [ ] Helicopters, "How to fly": a still step for the cyclic with the rotor disc as drawn now, before
                `tilt-forward` and `slide-right` (`rotorController`, core `lessons/controller.ts`). Not started. The
                airplanes' steps are the pattern (`freeze`, a control goal's `bothWays`; docs/TRAINING.md):
                - A frozen step calls `FlightModel.pose` (`session.ts`); only the airplane has one, so a helicopter's
                  parts stand still. It needs its own in `helicopter.ts`: ease `parts.discPitch` to
                  `-pitch * rotor.cyclic` and `parts.discRoll` to `roll * rotor.cyclic` (its hover values).
                - Pose `parts` only, not the model's own `discPitch`/`discRoll`: those make the moments, and past
                  `flapStop` a crash. `parts` is set from them on every flown step, so it needs an ease back
                  (the airplane's `easeFromPose`).
                - `render/heli.ts` already tilts the head by both, and `cabin.ts` leans the cyclic stick.
                - To see in pictures: whether the few degrees read from the chase view, and the blur disc, as
                  `parts.rotor` does not turn while frozen.
          - [ ] *(ideas, each needs more than a lesson)* Still steps for the swashplate and the blades' pitch: parts to
                model and to move, as nothing drawn moves with them today (`parts.collective` is there). For the
                drone's four rotor speeds: a state for each rotor, and a way to draw it.
      - [ ] See every lesson step by step without playing it (Frank, 2026-12-27): `pnpm lessons`, text made from the
            lessons' code, so it cannot go out of date; later with a picture of each step (`pnpm storyboard`, now
            "How to fly" and the RC airplane lessons).
      - [ ] *(idea, Frank 2026-12-27; not decided)* Build and edit lessons in the race track builder. Lessons are already
            plain data and share the races' gates.
      - [ ] Live playtest tuning on the 4 newer tracks.
      - [ ] *(optional)* Leaderboards.
- [P] Race mode ([RACING.md](../RACING.md)): races, the track builder
      (`pnpm --filter race-track-builder dev`) and three tracks are in. Left:
      - [ ] Play it on a phone and tune it.
      - [ ] Play it on a desktop and tune it.
      - [ ] Frank: make Marshfield Tree-line pylons (`marshfield-tree-pylons`) more interesting in the
            track builder (flown 2026-12-23: "a little boring").
      - [ ] One gate component for poles, bars and inclined poles, turned sideways.
      - [ ] Race areas: only the world near the course is drawn, ending in haze, and flying close
            to it starts a countdown, then a restart (todo/maps.md, Race areas).
      - Then indoor maps (todo/maps.md) and multiplayer races (todo/online.md).
- [ ] Race starts: no collisions between pilots; manage the visibility of other pilots instead
      (RACING.md, "Multiplayer").
- [ ] Mission mode (via `Simulation.on` events):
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
