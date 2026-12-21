# To do: Screen and settings

Part of the to-do list: legend and the other areas in [TODO.md](../TODO.md). Decisions to keep to: [DECISIONS.md](../DECISIONS.md), section Screen. Finished items go to [DONE.md](../others/DONE.md).

- [ ] Ultra graphics, what is left (the preset is in since 2026-12-17):
      - [ ] Try it on a computer with a strong graphics card: frame rate, memory, and whether it
        looks different enough from High.
      - [ ] The ground up close, the weakest part of every picture: the photo is blurred at a few
        metres. Detail textures by land cover (grass, soil, asphalt) mixed in near the eye.
      - [ ] Sharper ground photos where the source has them (USGS NAIP: 0.6 m a pixel).
      - [ ] Larger tree pictures (`sprigs`, `billboards`), and trees cast shadows past 1.2 km.
      - [ ] Grass and bushes near the runway.
      - [ ] Buildings: windows, doors and roof shapes near the eye.
      - [ ] Water that reflects the sky; ambient occlusion; supersampling (a 1.5× resolution).
      - [ ] Aircraft models with finer textures.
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
      - [ ] Remove the onboard view (Frank, 2026-12-21: the chase view covers it, and he likes it on
        no aircraft). The views left: FPV or cockpit, chase, and the RC pilot's ground view; full-size
        aircraft already skip the ground view (`viewsOf`, core `aircraft.ts`). Everywhere it is
        named: `AIRCRAFT_VIEWS`, the `views` lists and `onboard` mounts in core `aircraft.ts`,
        `FOV_VIEWS` in `settings.ts` (one format: no fallback for saved settings), `cameras.ts`, the
        in-game menu's icons, the OSD, locales, lessons that lock a view, tests and `pnpm shot`.
            - [ ] The RC airplanes' radio screen draws the onboard camera (`radioScreen.ts`):
              suggested, keep that camera for the radio screen only, as a small FPV camera on the
              model, and take it out of the view button. Frank decides.
      - [ ] Fine-tune camera views per aircraft.
      - [ ] Check portrait and landscape.
      - [ ] The change-view icons are confusing, except FPV's, which works (2026-12-18, Frank).
- [ ] Graphics presets: add each as it arrives:
      - [ ] Shadows.
      - [ ] View distance.
      - [ ] Vegetation rings (TREES.md).
      - [ ] Texture quality.
- [ ] An easier way to change mode from the OSD (2026-12-18, Frank).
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
      - [ ] Gamepad-only players: browsers start audio only after a touch or a key
        (`audio/sound.ts`), so a player who only presses controller buttons hears nothing. In
        Electron, lift the rule (the `autoplay-policy` switch); in browsers, start it on the
        first click or tap of Fly, or say so. *All browsers, Electron.*
      - [ ] Behind other windows in Electron (Alt+Tab, not minimised) the sound goes on: it is
        muted on hide and minimise only. Decide whether to quiet it when the window loses
        focus. *Electron.*
      - [ ] iPhone and iPad: Web Audio is silent with the ringer switch on mute unless the page
        asks for playback (`navigator.audioSession`, Safari 17), and a call or Siri leaves the
        audio interrupted: resume it after. *iOS Safari, iOS app.*
      - [ ] The apps: quiet on Capacitor's `pause`, back on `resume`. *Android and iOS apps.*
- [ ] Esc in full screen: browsers and Electron leave full screen on Esc, and the game may not
      get the key that also opens the menu. Check what happens, decide what Esc does there, and
      try the Keyboard Lock API (Chromium, Electron). *Computer browsers, Electron.*
- [ ] Multiple monitors, for professional simulator setups: in the Electron desktop app (one
      window per monitor; see Multiple simultaneous views in DECISIONS.md).
- [ ] VR headsets (e.g. Quest 3), like Assetto Corsa's OpenVR support; WebXR in the browser.
- [ ] FPV goggles, split screen (Multiple simultaneous views in DECISIONS.md):
      - [ ] Duplicated image (the default).
      - [ ] Stereoscopic, with two camera viewports.
