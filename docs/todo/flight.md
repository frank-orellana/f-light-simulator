# To do: Flight

Part of the to-do list: legend and the other areas in [TODO.md](../TODO.md). Decisions to keep to: [DECISIONS.md](../DECISIONS.md), section Flight. Finished items go to [DONE.md](../others/DONE.md).

- [ ] *(maybe)* JSBSim adapter as a `FlightModel`, only for full-size aircraft, as a separate
      WebAssembly module loaded on demand (LGPL-2.1: library source offered, replaceable
      module, no ban on reverse engineering in our terms; not on consoles).
- [ ] Coming down in water looks unnatural (Frank, 2026-12-26, report 1226-CFFAD, with its flight; not urgent): sink more slowly, or let the view follow
      the aircraft under water.
- [ ] Aircraft setup (core `setup.ts`, `ui/AircraftSetup.vue`, saved per aircraft in the
      profile, opened from the selection screens, before or during a flight). Built: the FPV
      camera angle, and rates (a quad's Betaflight rates per axis and its easy and trainer
      levels' own, an airplane's dual rates and expo).
- [ ] Realism setting, beside the assist level: relaxed (engine running, ready to go, quick
      resets) or realistic. Each realistic part on its own:
      - [ ] Wind: a setting of its own now (Settings, Flying: off, light, gusty; free flight
        only). Open: whether Realistic should pick one, and the windsock showing it
        (`render/airfieldAids.ts` takes a wind, `scene.ts` passes none).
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
