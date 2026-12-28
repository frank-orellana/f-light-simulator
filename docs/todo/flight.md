# To do: Flight

Part of the to-do list: legend and the other areas in [TODO.md](../TODO.md). Decisions to keep to: [DECISIONS.md](../DECISIONS.md), section Flight. Finished items go to [DONE.md](../others/DONE.md).

- [ ] *(maybe)* JSBSim adapter as a `FlightModel`, only for full-size aircraft, as a separate
      WebAssembly module loaded on demand (LGPL-2.1: library source offered, replaceable
      module, no ban on reverse engineering in our terms; not on consoles).
- [ ] Aircraft setup (core `setup.ts`, `ui/AircraftSetup.vue`, saved per aircraft in the
      profile, opened from the selection screens, before or during a flight). Built: the FPV
      camera angle, and rates (a quad's Betaflight rates per axis and its easy and trainer
      levels' own, an airplane's dual rates and expo).
- [ ] Realism as a preset, beside the assist level (Frank, 2026-12-28; DECISIONS.md, Flight): Relaxed, Realistic, and Custom once the
      player changes a setting that belongs to it. Today it is a yes or no (`flight.realistic`, core `profile.ts`,
      `selectRealism`) that sets only the flight time and the cold start:
      - [ ] Core: what each preset sets, in one table: wind, flight time and fuel, cold start and its checklist. Which one the
        profile matches is worked out from its settings, so Custom needs no field of its own.
      - [ ] Wind: Relaxed off, Realistic on. It is a setting of its own now (Settings, Flying: off, light, gusty; free flight
        only). Proposed for Realistic: light. Frank confirms the strength.
      - [ ] The chips under the assist level and Settings show the same preset, "Custom" among them, in `en` and `es`.
      - [ ] Choosing a preset from Custom puts its settings back.
      - [ ] The windsock shows the wind (`render/airfieldAids.ts` takes a wind, `scene.ts` passes none).
      - [ ] Tests: each preset's settings, changing one gives Custom, changing it back gives the preset again.
      - [ ] *(later)* More settings in the presets.
- [ ] Assist follow-ups:
      - [ ] Tune the levels with real pilots (easy's dive limit near the ground, 15 m to 3 m,
        included).
- [ ] Phone as a controller: a page or app on the same network that controls the PC session
      with touch sticks.
      - [ ] Pairing the phone with the PC session (shares the room mechanism; see Realtime
        networking in DECISIONS.md).
      - [ ] The phone page: touch sticks and the main switches, controller-first menus aside.
      - [ ] Controls from the phone into the game as one more controller.
- [ ] Marshfield:
      - [ ] Building heights from lidar (3DEP surface minus ground) instead of guesses.
      - Trees beyond the 2 km square: see Trees and vegetation.
