# History: docs/todo/platforms.md

Moved out of docs/todo/platforms.md on 2026-12-26: the whole file as it stood before it was compacted (main ca116ab3). Not default reading.

## To do: Platforms

Part of the to-do list: legend and the other areas in [TODO.md](../../TODO.md). Decisions to keep to: [DECISIONS.md](../../DECISIONS.md), section Desktop. Finished items go to [DONE.md](../DONE.md).

## Shared release checks

Use [the bundled preview](../../TOOLS.md) for local play. Package the release build from
`apps/web/dist`. Keep the API endpoint explicit per target and check the installed app
with and without connectivity.

- [ ] Compare store download sizes with [the Windows inventory](../../TOOLS.md#standalone-windows-test). Decide
      which places each build bundles (`bundleIn`, DECISIONS.md, Maps and content) and how updates
      work within each store's size limits.
- [ ] Run cold launch, free flight, suspend/resume and saved profile checks on each
      target. Record load time and sustained frame times on real hardware.

## Platform differences

Features that work in Chrome on a computer but need their own code or a test elsewhere. The
whole list, with the code each touches: [PLATFORMS.md](../../PLATFORMS.md). Each item ends with the
platforms it affects. Sound and full screen on the keyboard are in [Screen and settings](../../todo/screen.md).

- [ ] Full screen in the apps: hide the system bars (Android immersive mode, the iOS status bar).
      The Full screen button stays hidden on iPhone (`canFullscreen`). *Android and iOS apps.*
- [ ] Turning the screen in the iOS app (none yet): `screen.orientation.lock` never works on
      iPhone; give it a plugin like the Android app's (`ScreenTurnPlugin.java`), or a fixed
      orientation in its settings. *iOS app.*
- [ ] Hidden window in Electron: with background throttling off, `document.hidden` stays false, so
      the game keeps drawing while minimised, and the frame report and telemetry sent on
      `visibilitychange` wait until quit. Send hidden and shown from the preload API and treat them
      as `document.hidden` (keep reading the controllers). *Electron.*
- [ ] Keep the screen on in the apps while flying with a controller: the game asks for the Screen
      Wake Lock (`platform/wakeLock.ts`, browsers done). Check that Android's WebView keeps the
      screen on with it (the kPad, 2+ minutes with a gamepad), else the app's own plugin sets
      `FLAG_KEEP_SCREEN_ON` while flying. *Android and iOS apps.*
- [ ] Saving a file (controller file, account data export; `<a download>` with a blob URL):
      Android's WebView ignores it, so use Capacitor's Filesystem and Share in the apps. Check the
      save dialog in Electron and downloads on Quest and iOS Safari. *Apps, Electron, Quest, iOS.*
- [ ] Opening a file (controller import, `<input type="file">`): check the picker in the Android
      and iOS apps, Electron and Quest. *Apps, Electron, Quest.*
- [ ] Saves in the apps: iOS can clear an app's WebView storage, so keep the profile with
      Capacitor Preferences there (browsers ask for persistent storage after a flight,
      `platform/storage.ts`, done). Profile sync only helps signed-in players. *iOS app.*
- [ ] The first graphics preset and layout (`guessPreset`, `formFactor`) on: the Steam Deck (a
      touch screen: taken for a tablet with touch sticks?), Electron on weak laptops, iPads (they
      say Macintosh) and the apps. In Electron, read the GPU's state (`app.getGPUFeatureStatus`)
      to notice software rendering. *Steam Deck, Electron, iPad, apps.*
- [ ] Touch sticks: the system's edge gestures near the sticks (Android's back swipe, the iPhone
      home bar, Safari's swipe back), Safari's long-press and double-tap, and several fingers at
      once in the apps' WebViews. *Phones, tablets, apps.*
- [ ] VR in the phone apps: Android's WebView and iOS have no WebXR. Check the VR button stays
      hidden there (`canEnterVr`). *Apps, iOS.*
- [ ] Offline in the browser: no web app manifest or service worker, so the site needs a
      connection; only the desktop app plays its bundled places offline. Maps can be kept on the
      device since 2026-12-24 (Settings, Downloads), so what is missing is the page itself. Decide with the Quest PWA
      (below) whether phones and computers get an installable site. *Web.*
      - [ ] Frank, 2026-12-18: the sim needs to work offline.
- [P] Browser tests: run the smoke test in Firefox and WebKit too (welcome to free flight on pull
      requests is in, done file). *Firefox, Safari.*
      - [ ] Full screen, and a setting kept after reload, in all three engines.

## Mobile

Android APK tests start at Android 11 (kPad). Keep the BV4900Pro for web performance tests only.

- [ ] Android and iOS with Capacitor:
      - [ ] CI emulator test with Espresso-Web for welcome through free flight, native
        Back and resume. Repeat [the USB test](../../TOOLS.md#android-debug-build) on an emulator.
      - [ ] Verify gamepads, rotation and system bar insets.
      - [ ] Confirm the permanent Play application ID before uploading. Add connected API configuration.
      - [ ] Google Play signing, version codes and release AAB. Test split installs with
        bundletool, then the internal track and pre-launch report. Check target SDK,
        data safety and account deletion before submission.
      - [ ] iOS build.
      - [ ] Sign-in and deep links (Accounts).

## Desktop with Electron
Decided (DECISIONS.md). Prototype the risky parts first; if one fails, note it in DECISIONS.md
before building further.
- [ ] Prototype the requirements that could rule Electron out:
      - [ ] Verify the Pocket and a standard gamepad in Electron, including background
        input with throttling off. T.Flight confirmed working on Windows.
      - [ ] Steamworks binding (for example steamworks.js) loads and talks to the Steam client.
      - [ ] The Steam overlay over the game window (known to be tricky with Electron's GPU
        process).
      - [ ] WebXR through SteamVR's OpenXR inside Electron (see Desktop: PC VR route in Decide
        early).
      - [ ] Two windows on two monitors at a playable frame rate.
- [ ] `apps/desktop`: an Electron app in the pnpm workspace that loads the built web game:
      - [ ] Production API and sign-in for the connected package. Keep the offline flight test.
        The content security policy already allows the build's API and places origins
        (`origins.json`, DONE.md).
      - [ ] Window size and quit from the game's menus through the preload API.
- [ ] `platform/` in the web game: use the desktop app's preload API for windows and storage
      where it exists (`platform/desktop.ts` detects it and reads Steam, DONE.md); the browser
      build keeps working unchanged.
- [ ] Steam:
      - [ ] Steamworks partner account and app (Frank: the account and its app fee are his).
      - [ ] Steam achievements through `GameAccountBridge` (`syncAchievements`), with the
        `platformIds` in `data/tutorials.json`.
      - [ ] Steam Input and Steam Deck:
            - [ ] Controller-first menus.
            - [ ] The Deck's screen size.
            - [ ] The on-screen keyboard for text fields.
      - [ ] Upload builds with SteamPipe (depots per OS); a beta branch for testing.
      - [ ] Store page assets (capsules, screenshots, trailer).
- [ ] Packaging (tool, OSes and distribution as decided in DECISIONS.md):
      - [P] Build per OS from one script: Windows has `pnpm desktop:installer` (electron-builder,
            an NSIS installer, built in CI; TOOLS.md, Windows installer). Other OSes when they
            become targets.
      - [ ] App icon: for now the game's favicon: `apps/web/public/icon-512.png` for the Windows
            installer, and its goggles alone as the Android adaptive icon (`mipmap-anydpi-v26`; the
            splash keeps `drawable/flight.xml`) (Frank, 2026-12-23: "see how it goes"). Revisit
            before the closed beta: a final icon, and the desktop window's icon when run unpackaged.
      - [ ] Windows code signing (Microsoft's Artifact Signing, about $10 a month, or an OV
            certificate; waits for the LLC and its accounts). The Microsoft Store's MSIX package
            needs none: the Store signs it.
      - [ ] macOS signing and notarisation, if macOS is a target.
      - [ ] Linux build for the Steam Deck, if Linux is a target.
      - [P] Auto-update for the direct download: built (`apps/desktop/update.cjs`, electron-updater;
            TOOLS.md, Windows installer, "Auto-update"), off in Steam launches and in builds without
            `FLIGHT_UPDATE_URL`. CI runs the check against an address that never answers. Left:
            - [ ] Frank: the feed's R2 folder is `desktop/windows/` beside the places for now (Frank,
                  2026-12-23: "ok for now"); confirm it, and its public address, at the first
                  upload; build with it and upload the three files.
            - [ ] Try it once: install a version, upload a higher one, start the game twice.
            - [ ] Bump the version for each release (`apps/web/package.json`), or a script that does.
            - [ ] Signed installers: once there is a certificate, add the publisher name so the
                  updater checks each download's signature.
      - [ ] *(later)* The Microsoft Store: an MSIX (`appx`) target in the same config, its updater off.
- [ ] Multiple monitors in the desktop app (Screen and settings).

## Quest and other platforms

- [ ] Host the PWA over HTTPS (Frank; the manifest has its stable id, scope, launch URL and icons:
      `apps/web/public/site.webmanifest`). Test windowed launch, cache updates and offline
      behavior on Quest 3.
- [ ] Decide whether to offer a free windowed site and a paid direct-to-VR store app.
      Verify upfront pricing eligibility and purchase validation for hosted content
      before committing. A launch URL or debug flag cannot prove ownership.
- [ ] Prototype a [Meta Quest PWA](https://developers.meta.com/vr/documentation/web/pwa-overview/)
      with Bubblewrap `--metaquest`, signing and Digital Asset Links. Sideload on Quest 3.
      Test immersive launch directly into WebXR, session failure, exit and re-entry.
      Automate launch paths with mocked XR and verify tracking and comfort on hardware.
- [ ] Quest 3 immersive VR (WebXR). The basic dev test (`?xr=1`) enters VR and flies with
      a gamepad or real radio without UI (DONE.md). Could ship as a web app in the Meta store.
      Remaining:
      - [ ] Supported immersive flight.
      - [P] Measure frame rate (72–90 fps, drawn per eye): reports from VR carry `xr` and the
        eyes' pixels, and `pnpm stats` lists them apart ("high VR"). First flight (2026-12-18): 55 fps on
        High against 90 Hz. VR now asks for 72 Hz with fixed foveation, and an automatic preset
        steps down under 65 fps in VR, never below Medium (Low is too poor there), and the flat
        screen's comes back after. Check Medium holds 72; if not, make Medium cheaper in VR.
        Measured 2026-12-18 on Quest 3 (browser 158, Babylon 9.40), Medium, ground view: 61–65 fps
        at 72 Hz, CPU-bound (GPU about 40% busy). Babylon's drawing is 61% of CPU time: about
        390 draw calls for 188 meshes, every one sent once per eye (40%), and the 4300-mesh
        visibility pass run once per eye (13%); the game's own code is about 3%. Shadows off gave
        +4 fps, trees off +4, fog and buildings nothing. Since 2026-12-23 both eyes are drawn in
        one pass (`render/multiview.ts`; PERFORMANCE.md, "VR: both eyes in one pass"): lessons at
        72, Medium and High 70–72. Its 2 fps of 2026-12-18 did not come back; the cause was not found.
        Still to do: Frank wearing it; woods and races.
        Quad layers for sharper panels can be tried now (the layers feature is on).
      - [P] In-world UI (the DOM is not visible in immersive VR): `render/xrPanels.ts`. The
        flight readouts and an alert on a board below the view, on the seat; the Menu control
        pauses with a menu (Resume, Reset, the next view, Reset view, Leave VR), picked with a
        stick and the trigger or the stick right. The paused flight keeps drawing in VR. A drone's
        OSD in its FPV view, as its goggles show it (the readouts board then shows only an alert);
        untried on a headset. A lesson's step on a board beside the readouts, its result and
        choices as a menu (TRAINING.md, Phase 6); a race's clock, laps and results the same
        way, its countdown and missed gate on the readouts. The remotes point at the menu (a
        laser each; the item touched is picked, the trigger chooses). Untried on a headset.
      - [ ] VR usability first (Frank, 2026-12-21):
        - [P] First time in VR: a board teaching the remotes (fly, pause with Menu, pick and
              choose in menus, change view, reset view, leave VR), closed with the trigger; again
              from the pause menu ("Remote controls").
        - [P] Throttle on the left trigger by default (the Quest sticks spring back to centre);
              left stick up and down free; changeable later in the remotes' setup.
        - [P] The readouts board out of the way (it sat between the pilot and the airplane):
              lower and to the right; and movable: point at a board, hold the grip, move it;
              where it was put is kept, on that headset, for the next times in VR ("Put boards
              back" in the pause menu undoes it).
        - [P] The lesson board follows the view (lazy follow): it stays low in the view, beside
              the aircraft being watched, and catches up when the head turns past a margin.
        - [P] The stick arrows move off the real remotes onto the lesson board, as a drawing
              of the remotes (TRAINING.md, "Your controller").
              All five built 2026-12-21, untried on a headset. Throttle on the stick is a setting
              (Settings > General, Flying, 2026-12-22).
        - [P] The radio in VR's Ground view (Frank, 2026-12-21: "if it's not too costly"). The
              flat screen's radio draws the aircraft's onboard camera, a second render of the
              scene (`render/radioScreen.ts`); in VR it is off (`scene.ts`, `radio.update(vr ?
              null …)`), the Quest already short of 72 fps. Cheap first: the transmitter on a
              board in the hands (or the real remotes' place), with its gimbals and the
              telemetry line, no video. The video after single-pass stereo or a cheaper radio
              pass, measured on the Quest (`pnpm stats`, "high VR").
              Done cheap (`render/xrRadio.ts`): a board low in front, gimbals and telemetry, the
              grip moves it; untried on the headset. Left: the video.
        - [P] The comfort chase nearer, as large as on a PC (Frank, 2026-12-22): 1.3 spans behind,
              it was 2.2 and at least 3 m. In flight it still trailed 2 m further back; fixed the same day
              (`vrChase.test.ts`). Untried on the headset.
        - [P] Blurry text (Frank, 2026-12-22): 1.2 times the pixels per side (`VR_PIXELS`, xr.ts),
              no foveation while the guide or the menu is read, both boards denser with larger
              words. To measure on the Quest: the frame rate with those pixels (`pnpm stats`,
              "high VR"); lower it if it drops.
        - [P] Flying VR with a gamepad or a radio (Frank, 2026-12-22): the lesson names and draws
              its two sticks; Start pauses, A chooses, B goes back; no remotes' guide at the
              start; a controller not set up says so. Tried with a pretend gamepad in the
              emulator only. Left: a radio has no button to pause, unless set up with one; setting
              a controller up without leaving VR.
      - [P] Headset cameras for Ground and Cockpit: the headset rides a seat per view (the
        pilot's spot, or the eye on the aircraft); Reset view recentres. Untried on a headset.
      - [P] No Chase view (motion sickness): left out of the views in VR; a crash from on board
        is watched from the ground. Untried on a headset.
      - [ ] Capture controls in the 3D scene: naming and choosing actions inside VR (the
        manager's VR check already shows the remotes' raw channels and expected names; saving
        happens on the manager page).
      - [ ] Optional HTTPS dev server on the LAN: choose a plugin only if the documented
        `adb reverse` and browser-flag options are insufficient.
- [ ] PC VR in the browser (Chrome and Edge run WebXR on OpenXR, e.g. SteamVR).
- [ ] *(maybe)* PS5, Xbox, Switch: no web runtime there, so a native client (Godot, Unity
      or Unreal) reusing core, content and the server API. Needs developer approval and kits.
      Babylon Native is not a proven route to consoles.

## Far future *(maybe)*
- [ ] SDR: see your real drone on screen with an SDR-capable Wi-Fi chip, or even control it.
- [ ] Own hardware that works seamlessly with the app: controller, SDR dongle, drones, FPV
      systems (goggles, VRx), controlling or watching a drone from the PC.
