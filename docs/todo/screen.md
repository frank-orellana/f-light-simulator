# To do: Screen and settings

Part of the to-do list: legend and the other areas in [TODO.md](../TODO.md). Decisions to keep to: [DECISIONS.md](../DECISIONS.md), section Screen. Finished items go to [DONE.md](../others/DONE.md).

- [ ] Frank's list of 2026-12-17 (the geodata part is in geodata.md, the loading part in bugs.md):
      - [ ] Pause the sound while the screen is hidden.
      - [ ] Ultra graphics: High stays about as it is; Ultra, for high-end devices, shows more
        terrain, building and tree detail and better textures. First the menu entry and what is
        cheap to do; list the rest here.
      - [ ] Improve the flaps OSD element.
      - [ ] Look left/right and up/down hints: just an arrowhead blinking where the player must
        press, orange, then green when done.
      - [ ] Map names don't show in portrait on a phone.
      - [ ] A way to rotate the screen while in fullscreen.
      - [ ] Welcome screen: a shorter wait (3 s) when it isn't the first visit, loading what is
        needed next meanwhile.
      - [ ] Frame rate overlay: confirm its detail is dev only, lay it out vertically, and stop the
        flicker (it changes size all the time).
      - [ ] Pilot (ground) view: it says "The ground view zooms itself" but never does. Zoom by
        itself for planes and for the remote, and let the player zoom.
      - [ ] Ground view: which field of view is it? Trees look closer than they are.
      - [ ] RC flying area: as far as the point where the radio's picture is lost in snow.
- [ ] In-game menu follow-ups (the implemented menu and Settings are in DONE.md):
      - [ ] Controller focus and A/B hints on the selection screens.
      - [ ] A mission screen (missions aren't playable yet).
      - [ ] The remaining choices in the design README under "Built differently from the
        mocks".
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
      - [ ] View distance.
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
- [ ] Multiple monitors, for professional simulator setups: in the Electron desktop app (one
      window per monitor; see Multiple simultaneous views in DECISIONS.md).
- [ ] VR headsets (e.g. Quest 3), like Assetto Corsa's OpenVR support; WebXR in the browser.
- [ ] FPV goggles, split screen (Multiple simultaneous views in DECISIONS.md):
      - [ ] Duplicated image (the default).
      - [ ] Stereoscopic, with two camera viewports.
