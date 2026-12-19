# To do: Platforms

Part of the to-do list: legend and the other areas in [TODO.md](../TODO.md). Decisions to keep to: [DECISIONS.md](../DECISIONS.md), section Desktop. Finished items go to [DONE.md](../others/DONE.md).

## Shared release checks

Use [the bundled preview](../TOOLS.md) for local play. Package the release build from
`apps/web/dist`. Keep the API endpoint explicit per target and check the installed app
with and without connectivity.

- [ ] Compare store download sizes with [the Windows inventory](../TOOLS.md#standalone-windows-test). Decide
      which places each build bundles (`bundleIn`, DECISIONS.md, Maps and content) and how updates
      work within each store's size limits.
- [ ] Run cold launch, free flight, suspend/resume and saved profile checks on each
      target. Record load time and sustained frame times on real hardware.

## Platform differences

Features that work in Chrome on a computer but need their own code or a test elsewhere. The
whole list, with the code each touches: [PLATFORMS.md](../PLATFORMS.md). Each item ends with the
platforms it affects. Sound and full screen on the keyboard are in [Screen and settings](screen.md).

- [ ] Full screen in the apps: hide the system bars (Android immersive mode, the iOS status bar).
      The Full screen button stays hidden on iPhone (`canFullscreen`). *Android and iOS apps.*
- [ ] Full screen in Electron: the window's own full screen (F11, and kept across launches through
      the preload API), not only the page's. *Electron.*
- [ ] Turning the screen: `screen.orientation.lock` works only in full screen in Android browsers
      and never on iPhone. The apps need a plugin, or a fixed orientation in their settings.
      *Android and iOS apps.*
- [ ] Hidden window in Electron: with background throttling off, `document.hidden` stays false, so
      the game keeps drawing while minimised, and the frame report and telemetry sent on
      `visibilitychange` wait until quit. Send hidden and shown from the preload API and treat them
      as `document.hidden` (keep reading the controllers). *Electron.*
- [ ] Back from the background on a phone: the page stops, and the flight carries on from where it
      was (App.vue cuts the long frame). Open the menu over the paused flight on return instead
      (`visibilitychange`; Capacitor's `pause` and `resume`). *Phones, tablets, apps, Quest.*
- [ ] Keep the screen on while flying with a controller and no touches: the Screen Wake Lock API in
      browsers (only the benchmark uses it now), a keep-awake plugin in the apps,
      `powerSaveBlocker` in Electron. *Phones, tablets, apps, Electron.*
- [ ] Saving a file (controller file, account data export; `<a download>` with a blob URL):
      Android's WebView ignores it, so use Capacitor's Filesystem and Share in the apps. Check the
      save dialog in Electron and downloads on Quest and iOS Safari. *Apps, Electron, Quest, iOS.*
- [ ] Opening a file (controller import, `<input type="file">`): check the picker in the Android
      and iOS apps, Electron and Quest. *Apps, Electron, Quest.*
- [ ] Saves in `localStorage` (profile, settings, OSD layout): Safari clears them after 7 days
      without a visit for a site not on the Home Screen, and iOS can clear an app's WebView
      storage. Ask for persistent storage (`navigator.storage.persist`), and in the apps keep the
      profile with Capacitor Preferences. Profile sync only helps signed-in players. *iOS Safari,
      iOS app, other browsers.*
- [ ] Links out (the setup guide, recommended controllers, privacy policy): Electron denies new
      windows and navigation, so a link does nothing. Open allowed addresses in the system browser
      (`shell.openExternal`), and with Capacitor's Browser plugin in the apps. *Electron, apps.*
- [P] Platform detection in one place: core `runtime.ts` names the build (web, Quest browser,
      WebXR, Electron, Steam, the Android and iOS apps) and every telemetry batch sends it with the
      app's version; `pnpm stats` counts installs per build. Left:
      - [ ] The Steam build says so through its preload API (`steam` in `platform/runtime.ts`).
      - [ ] `platform/device.ts` has its own checks: move them onto core's. *Electron, Steam, apps.*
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
      connection; only the desktop app plays its bundled places offline. Decide with the Quest PWA
      (below) whether phones and computers get an installable site. *Web.*
      - [ ] Frank, 2026-12-18: the sim needs to work offline.
      - [ ] Save logs while offline and submit them later.
- [P] Browser tests: run the smoke test in Firefox and WebKit too. *Firefox, Safari.*
      - [x] Welcome to free flight in Firefox and WebKit on pull requests (`smoke --browser`).
      - [ ] Full screen, and a setting kept after reload, in all three engines.

## Mobile

Android APK tests start at Android 11 (kPad). Keep the BV4900Pro for web performance tests only.

- [ ] Android and iOS with Capacitor:
      - [ ] CI emulator test with Espresso-Web for welcome through free flight, native
        Back and resume. Repeat [the USB test](../TOOLS.md#android-debug-build) on an emulator.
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
            - [ ] The content security policy in `main.cjs` (`connect-src 'self'`) blocks the
              production API, remote places (`VITE_PLACES_BASE_URL`) and telemetry: allow only
              those origins.
      - [ ] Security defaults: context isolation, sandbox, no Node in the page, a small preload
        API, a content security policy, no navigation away from the game.
      - [ ] The default menu in the packaged game: `autoHideMenuBar` shows it again on Alt, and
        its shortcuts reload (Ctrl+R), open developer tools (Ctrl+Shift+I), zoom and close the
        window (Ctrl+W). Remove it there (`Menu.setApplicationMenu(null)`); developer tools in
        dev only.
      - [ ] Window size and quit from the game's menus through the preload API.
- [ ] `platform/` in the web game: detect the desktop app and use its preload API (Steam,
      windows, storage) where it exists; the browser build keeps working unchanged.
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
      - [ ] Build per OS from one script (`pnpm desktop:build` or similar).
      - [ ] Windows code signing.
      - [ ] macOS signing and notarisation, if macOS is a target.
      - [ ] Linux build for the Steam Deck, if Linux is a target.
      - [ ] Auto-update for a build outside Steam, if there is one.
- [ ] Multiple monitors in the desktop app (Screen and settings).

## Quest and other platforms

- [ ] Prepare a hosted HTTPS PWA with manifest, stable ID, scope, launch URL and icons.
      Test windowed launch, cache updates and offline behavior on Quest 3.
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
        +4 fps, trees off +4, fog and buildings nothing. Multiview (one pass for both eyes, through
        Babylon's WebXR layers feature, preferMultiviewOnInit, needs engine.multiview) falls to
        2 fps with the page idle; the layers projection layer without multiview runs as before,
        so no gain; quad layers for sharper panels were skipped with it. Next: why multiview
        stalls, or one visibility pass for both eyes.
      - [P] In-world UI (the DOM is not visible in immersive VR): `render/xrPanels.ts`. The
        flight readouts and an alert on a board below the view, on the seat; the Menu control
        pauses with a menu (Resume, Reset, the next view, Reset view, Leave VR), picked with a
        stick and the trigger or the stick right. The paused flight keeps drawing in VR. Still to do: pointing
        with the remotes, the drone OSD in FPV, lessons and races (TRAINING.md, Phase 6).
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
