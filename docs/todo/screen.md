# To do: Screen and settings

Part of the to-do list: legend and the other areas in [TODO.md](../TODO.md). Decisions to keep to: [DECISIONS.md](../DECISIONS.md), section Screen. Finished items go to [DONE.md](../others/DONE.md).

- [ ] Ultra graphics, what is left:
      - [ ] On a computer with a strong graphics card, measure frame rate and memory (Frank,
        2026-12-23: it looks good on his PC).
      - [ ] The ground up close: grass, dirt and paving are in; by land cover next (todo/maps.md,
        Ground close up).
      - [ ] Sharper ground photos where the source has them (USGS NAIP: 0.6 m a pixel).
      - [ ] Larger tree pictures (`sprigs`, `billboards`).
      - [ ] Grass and bushes near the runway.
      - [ ] Buildings: windows, doors and roof shapes near the eye.
      - [ ] Water that reflects the sky.
      - [ ] Aircraft models with finer textures.
- [ ] In-game menu: the remaining choices in docs/design/README.md, "Built differently from the mocks".
- [ ] On a phone in the browser, not full screen, the race clock lies over the readings (and on a
      Galaxy S21 over the buttons): too little height for both. Seen 2026-12-23.
- [ ] On a phone on its side:
      - [ ] A lesson's card covers a part of the drone OSD.
      - [ ] In the browser, not full screen (S21), the right stick covers the button that lowers the flaps.
- [ ] Welcome screen:
      - [ ] A "recommended radio controllers" link (affiliate, with its "we may earn a
        commission" note) once there is a page to link to.
      - [ ] Link "How to set up your controller" to the guide page once it exists (it opens
        Settings > Controls until then).
- [ ] Camera views:
      - [ ] Fine-tune camera views per aircraft.
      - [ ] Check portrait and landscape.
- [ ] Fewer pixels while a phone is hot and slowing down: not before all the code and architecture
      problems are fixed (Frank, 2026-12-26); then try it, and Frank decides. 85 % of the pixels each
      way is 28 % fewer; buttons and text stay sharp, the picture slightly softer, back once cooled.
      Then measure 12 flights in a row on the S21 Ultra (it slowed after the 9th, to 46 fps:
      PERFORMANCE.md, "What the GPU worked out and nobody saw").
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
- [ ] Sound (core `sound.ts` levels, `web/src/audio/sound.ts` synthesises them): every sound is a
      first pass. Next:
      - [ ] Listen and tune on real devices, first the untried ones: the piston tone, rolling, the
        menu tick, flaps, the stall buffet and helicopter blade slap.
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
