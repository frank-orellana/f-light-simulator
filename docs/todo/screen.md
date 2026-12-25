# To do: Screen and settings

Part of the to-do list: legend and the other areas in [TODO.md](../TODO.md). Decisions to keep to: [DECISIONS.md](../DECISIONS.md), section Screen. Finished items go to [DONE.md](../others/DONE.md).

- [ ] Ultra graphics, what is left (the preset is in since 2026-12-17):
      - [ ] Try it on a computer with a strong graphics card: frame rate, memory, and whether it
        looks different enough from High. Frank, 2026-12-23: on his PC it looks good; frame rate
        and memory not measured yet.
      - [ ] The ground up close, the weakest part of every picture: the photo is blurred at a few
        metres. Detail textures by land cover (grass, soil, asphalt) mixed in near the eye.
      - [ ] Sharper ground photos where the source has them (USGS NAIP: 0.6 m a pixel).
      - [ ] Larger tree pictures (`sprigs`, `billboards`).
      - [ ] Grass and bushes near the runway.
      - [ ] Buildings: windows, doors and roof shapes near the eye.
      - [ ] Water that reflects the sky.
      - [ ] Aircraft models with finer textures.
- [ ] Frank's notes, 2026-12-24 (his words):
      - [ ] Misc: "aircraft starting point looks weird and moves non naturally, can we just make it a
        pillar of light, similar to the ones in some missions?"
      - [ ] In game: "I'm going to need some way to see the controller mapping in game, if it is one of
        the controllers for which we have an svg diagram show it, otherwise something similar to the
        controller setup page, but it's goal is to help the user remember their controllers in game.
        Maybe a help icon next to the controller icon (if no controller is connected, keyboard
        instructions should appear"
- [ ] In-game menu follow-ups (the implemented menu and Settings are in DONE.md):
      - [ ] The remaining choices in the design README under "Built differently from the
        mocks".
- [ ] On a phone in the browser, not full screen, the race clock lies over the readings (and on a
      Galaxy S21 over the buttons): too little height for both. Seen 2026-12-23.
- [ ] Welcome screen:
      - [ ] A "recommended radio controllers" link (affiliate, with its "we may earn a
        commission" note) once there is a page to link to.
      - [ ] Link "How to set up your controller" to the guide page once it exists (it opens
        Settings > Controls until then).
- [ ] Camera views:
      - [ ] Fine-tune camera views per aircraft.
      - [ ] Check portrait and landscape.
- [ ] Graphics presets: add each as it arrives:
      - [ ] Shadows.
      - [ ] View distance. In a race it is the race area's haze, and the presets may give more
            detail inside the area (todo/maps.md, Race areas).
      - [ ] Vegetation rings (TREES.md).
      - [ ] Texture quality.
- [ ] Drone OSD:
      - [ ] Check it in flight, on a phone in both orientations and with the sizes in the
        layout editor.
      - [ ] Later: RSSI, as Betaflight's default shows it, once there is a link quality to show.
      - [ ] Later: the same canvas in WebXR.
- [ ] Sound: a first version is in (core `sound.ts` levels, `web/src/audio/sound.ts` synthesises
      them; volume in Settings > General): motor tone from its propeller or rotor, a piston
      engine's own tone, wind from airspeed, wheels rolling, a crash thud, the stall beep, a tick
      in the menus. Flaps, the stall buffet and helicopter blade slap are in, untried. Next:
      - [ ] Listen and tune on real devices: the piston tone, the rolling and the tick are
        untried first passes.
      - [ ] Listen to flaps, the stall buffet and helicopter blade slap.
      - [ ] Recorded samples per aircraft type.
      - [ ] The landing gear (no aircraft retracts it yet).
      - [ ] Behind other windows in Electron (Alt+Tab, not minimised) the sound goes on: it is
        muted on hide and minimise only. Decide whether to quiet it when the window loses
        focus. *Electron.*
      - [ ] iPhone and iPad: Web Audio is silent with the ringer switch on mute unless the page
        asks for playback (`navigator.audioSession`, Safari 17), and a call or Siri leaves the
        audio interrupted: resume it after. *iOS Safari, iOS app.*
      - [ ] The apps: quiet on Capacitor's `pause`, back on `resume`. *Android and iOS apps.*
- [ ] Multiple monitors, for professional simulator setups: in the Electron desktop app (one
      window per monitor; see Multiple simultaneous views in DECISIONS.md).
- [ ] VR headsets (e.g. Quest 3), like Assetto Corsa's OpenVR support; WebXR in the browser.
- [ ] FPV goggles (Settings > Graphics; the two views are in): the OSD and the menus are drawn
      once across the whole screen; draw them in each half.
