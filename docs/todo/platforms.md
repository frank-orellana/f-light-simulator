# To do: Platforms

Part of the to-do list: legend and the other areas in [TODO.md](../TODO.md). Decisions to keep to: [DECISIONS.md](../DECISIONS.md), section Desktop. Finished items go to [DONE.md](../others/DONE.md).

## Shared release checks

Use [the bundled preview](../TOOLS.md) for local play. Package the release build from
`apps/web/dist`. Keep the API endpoint explicit per target and check the installed app
with and without connectivity.

- [ ] **The new name everywhere a player sees it** (docs/DECISIONS.md, Release). In this order:
      1. the shown names: page titles, web manifest, landing page, mails, Android label, the apps' page, the tools' titles: done. Left of it:
         the names nobody may take (`packages/core/src/account.ts`) have "f-light", not "Cadet Flight";
      2. the apps' ids and the desktop app's program and data folder, to `com.cadetflight.simulator` (Frank, 2027-01-01, for now): done; it can't change after
         the first release in a store, and every installed app has to be installed anew;
      3. the test site to `test.cadetflight.com`, with `f-light-test.frank-orellana.com` sending people on (Frank's yes, 2027-01-01), once 1 is
         in main; the API has to allow the new address first (`apps/server/README.md`). cadetflight.com itself stays free for the beta;
      4. the files that go with a map (`LICENCE_TEXT` in `apps/tools/geodata/src/place/osmLicence.ts`), at the next rebuild of all maps.
- [ ] **About 2027-02-01: remove the old test address** `f-light-test.frank-orellana.com` and its forwarding (Frank, 2027-01-01), a month after the
      move to `test.cadetflight.com`: in Cloudflare, and where the code, the API's allowed addresses and the docs still name it. The test API and
      the map store (`api-test`, `maps-test`) have to be on cadetflight.com before that old domain can go altogether.
- [ ] Compare store download sizes with [the Windows inventory](../TOOLS.md#windows-downloads). Decide
      which places each build bundles (`bundleIn`, DECISIONS.md, Maps and content) and how updates
      work within each store's size limits.
- [ ] Run cold launch, free flight, suspend/resume and saved profile checks on each
      target. Record load time and sustained frame times on real hardware.

## Platform differences

Features that work in Chrome on a computer but need their own code or a test elsewhere. The
whole list, with the code each touches: [PLATFORMS.md](../PLATFORMS.md). Each item ends with the
platforms it affects. Sound and full screen on the keyboard are in [Screen and settings](screen.md).

- [ ] Full screen in the iOS app: hide the status bar, as the Android app hides its bars (`ui/fullscreen.ts`).
      The Full screen button stays hidden on iPhone (`canFullscreen`). *iOS app.*
- [ ] Turning the screen in the iOS app (none yet): `screen.orientation.lock` never works on
      iPhone; give it a plugin like the Android app's (`ScreenTurnPlugin.java`), or a fixed
      orientation in its settings. *iOS app.*
- [ ] Keep the screen on in the apps while flying with a controller: the game asks for the Screen
      Wake Lock (`platform/wakeLock.ts`, browsers done). Check that Android's WebView keeps the
      screen on with it (the kPad, 2+ minutes with a gamepad), else the app's own plugin sets
      `FLAG_KEEP_SCREEN_ON` while flying. *Android and iOS apps.*
- [ ] Saving a file (controller file, account data export): in the Android app done since 2026-12-26
      (`PhonePlugin.java` puts it in Downloads, no permission asked); see on the phone that it opens
      from there. Check the save dialog in Electron and downloads on Quest and iOS Safari; an iOS app
      needs a way of its own (`<a download>` is ignored there too). *Android, Electron, Quest, iOS.*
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
      device (Settings, Downloads); what is missing is the page itself. Decide with the Quest PWA
      (below) whether phones and computers get an installable site. *Web.*
      - [ ] Frank, 2026-12-18: the sim needs to work offline.
- [ ] The game inside other sites' pages, such as itch.io (Frank, 2026-12-28: yes, with a plan). The plan and what differs in a frame:
      [PLATFORMS.md](../PLATFORMS.md#inside-other-sites-pages). *Web.*
      - [ ] itch.io: upload a web build to a hidden page there. It fits: 499 files, 51.2 MB. With it, a real controller, a headset and a phone.
      - [ ] The game knows that it is in a frame: sign-in opens in a tab of its own, and "Open in its own page" is offered.
      - [ ] Our own address in others' frames: a list of allowed sites in `apps/web/securityHeaders.ts` (`hostedHeaders`), with its test and
        comment. `X-Frame-Options` cannot hold a list, so it goes.
      - [ ] Frank: which sites besides itch.io?
- [P] Browser tests: run the smoke test in Firefox and WebKit too (welcome to free flight on pull
      requests is in, done file). *Firefox, Safari.*
      - [ ] Full screen, and a setting kept after reload, in all three engines.

## Mobile

Android APK tests start at Android 11 (kPad). The BV4900Pro stays in the browser (DECISIONS.md, Mobile).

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
      - [P] Build per OS from one script: Windows has `pnpm desktop build` (electron-builder,
            an NSIS installer and a portable exe, built in CI; `desktop build --test` and `desktop build --dev` beside it; TOOLS.md, Windows downloads). Linux has the same command (an AppImage), what is left of it is below; macOS later.
      - [ ] App icon: for now the game's favicon: `apps/desktop/icon.ico` for Windows (made from it by
            `asset-pipeline/brand/windowsIcon.ts`), and its goggles alone as the Android adaptive icon (`mipmap-anydpi-v26`) and
            opening screen (`values/styles.xml`) (Frank, 2026-12-23: "see how it goes"). Revisit
            before the closed beta: a final icon.
      - [ ] Windows code signing (Microsoft's Artifact Signing, about $10 a month, or an OV
            certificate; waits for the LLC and its accounts). The Microsoft Store's MSIX package
            needs none: the Store signs it.
      - [ ] Linux, with Windows one of the first two systems (Frank, 2026-12-28; DECISIONS.md, Desktop):
            - [ ] Try it on the Satellite laptop, which runs Linux: start, a free flight, a controller, sound, full screen, saves.
            - [ ] Controllers in Electron on Linux: which ids and layouts they report.
            - [ ] Sign-in through the system's browser and back by the app's address: Linux registers it another way than Windows.
            - [ ] Where the token is kept when there is no key store (`safeStorage`).
            - [ ] Its update feed, beside `desktop/windows/`.
            - [ ] The Steam Deck, once there is one to try: its screen, its controls, the game mode.
      - [ ] *(later)* macOS: a build, signing and notarisation.
      - [P] Auto-update for the direct download: built (`apps/desktop/update.cjs`, electron-updater;
            TOOLS.md, Windows downloads, "Auto-update"), off in Steam launches and in builds without
            `FLIGHT_UPDATE_URL`. CI runs the check against an address that never answers. Left:
            - [ ] Frank: the feed's R2 folder is `desktop/windows/` beside the places for now (Frank,
                  2026-12-23: "ok for now"); confirm it, and its public address, at the first
                  upload; build with it and upload the three files.
            - [ ] Try it once: install a version, upload a higher one, start the game twice.
            - [ ] Signed installers: once there is a certificate, add the publisher name so the
                  updater checks each download's signature.
      - [ ] *(later)* The Microsoft Store: an MSIX (`appx`) target in the same config, its updater off.
- [ ] Multiple monitors in the desktop app (Screen and settings).
      - [ ] On a second screen faster than the main one the game still gets the main one's rate (60 on a 165 Hz screen). Chromium's
            `UseCompositorClockVSyncInterval` lifts it, but makes the main screen uneven: switch it on only for that case, which must be known before
            Electron is ready (say, kept from the last run). PERFORMANCE.md, "A fast monitor that stops at 60 fps".

## Quest and other platforms

- [ ] Host the PWA over HTTPS (Frank; the manifest has its stable id, scope, launch URL and icons:
      `apps/web/public/site.webmanifest`). Test windowed launch, cache updates and offline
      behavior on Quest 3.
- [ ] Decide whether to offer a free windowed site and a paid direct-to-VR store app. The game itself is free, with packages
      later (Frank, 2026-12-28; DECISIONS.md, Online), so a paid app would be an exception to that.
      Verify upfront pricing eligibility and purchase validation for hosted content
      before committing. A launch URL or debug flag cannot prove ownership.
- [ ] Prototype a [Meta Quest PWA](https://developers.meta.com/vr/documentation/web/pwa-overview/)
      with Bubblewrap `--metaquest`, signing and Digital Asset Links. Sideload on Quest 3.
      Test immersive launch directly into WebXR, session failure, exit and re-entry.
      Automate launch paths with mocked XR and verify tracking and comfort on hardware.
- [ ] Quest 3 immersive VR (WebXR): flies with a gamepad, a radio or the remotes. Could ship as a
      web app in the Meta store. Remaining:
      - [ ] Supported immersive flight.
      - [ ] The first picture in VR sooner. After Fly a board "Loading the map…" is all there is in the headset until the scenery near by and the trees' pictures
        are in (12 s at most: `settleScenery` in `App.vue`, `sceneryWaits` in `render/scene.ts`), so that no tree is black and nothing pops up. Measured 2027-01-01 on the
        Quest 3, High, 5 starts each, medians, from VR's first frame to the picture: the Mall 4.7 s, Boston 3.2 (when the map was built behind the menu: 0.8 and 0.65);
        from Fly to the flight's begin 9.2 and 8.1 s (12.2).
        To try: VR begins only once the scenery is ready.
      - [P] Frame rate (72–90 fps): VR asks for 72 Hz with fixed foveation; an automatic preset
        steps down under 65 fps in VR, never below Medium. Both eyes in one pass since 2026-12-23
        (`render/multiview.ts`; PERFORMANCE.md, "VR: both eyes in one pass"): lessons at 72, Medium
        70–72. High with the new trees is under it on the ground (56-62 in and over the woods): the GPU, mostly
        antialiasing (the table there). `pnpm stats` lists VR reports apart ("high VR"). Left: Frank wearing it;
        woods and races. Quad layers for sharper panels can be tried (the layers feature is on).
      - [P] In-world UI (`render/xrPanels.ts`; the DOM is not visible in immersive VR): readouts and
        alerts on a board; the Menu control pauses with a menu picked by stick, trigger or a laser
        from each remote; a drone's OSD in its FPV view; a lesson's step and result (TRAINING.md,
        Phase 6); a race's clock, laps and results. Untried on a headset.
      - [ ] VR usability (Frank, 2026-12-21 and 2026-12-22). All built, untried on a headset:
        - [P] As a flight begins from the menu on a headset: VR or the window, in two large cards (`ui/VrChoice.vue`);
              the flight waits, and the small Enter VR button stays for later. A gamepad's button cannot start
              VR (the browser wants a trigger, a tap or a key): the card says so.
        - [P] First time in VR: a board teaching the remotes, again from the pause menu ("Remote controls").
        - [P] Throttle on the left trigger by default (the Quest sticks spring back); on the stick is a
              setting (Settings > General, Flying).
        - [P] The readouts board lower and to the right, and movable by the grip; kept per headset
              ("Put boards back" undoes it).
        - [P] VR left and entered again within seconds, and the game stood still (seen once, from a script). Not seen again in 6
              tries, 0.3 to 3.5 s after leaving, nor with the new session ended at once: the game goes on in the window. Likely cause:
              the headset's home came up as VR began. The session is then hidden, not ended, and draws no frame until the
              browser's "Resume" or "Quit" above the page. Ended from there (tried from a script), the game goes on. Left: Frank
              presses the home button in VR, then Resume.
        - [P] The lesson board follows the view lazily, low beside the aircraft.
        - [P] The stick arrows on the lesson board, as a drawing of the remotes (TRAINING.md, "Your controller").
        - [P] The radio in VR's Ground view: Frank's model (`render/radioModel.ts`), 1.25 times its real size, its sticks
              following the controls and the telemetry on its screen, no video. Tried in the emulator only
              (`pnpm storyboard vr-radio`). Left: the video, after a cheaper radio pass measured on the Quest.
        - [P] The radio in the Ground view comes along where the head turns, and the pause menu can be moved by the grip
              too; a board that moves has a lit edge while a remote points at it (Frank, 2026-12-27). Tried in the
              emulator only: how it feels, and whether the edge shows enough, is for the Quest.
        - [P] The comfort chase nearer: 1.3 spans behind (`vrChase.test.ts`). Frank, 2026-12-27: the distance is fine,
              but too far to see the parts move (aircraft.md, Training mode).
        - [P] Sharper text: 1.2 times the pixels per side (`VR_PIXELS`, xr.ts), no foveation while a
              guide or menu is read. Frank, 2026-12-28: the text looks good now. On High over the woods 59 fps with it, 68-69 at 1.0 (PERFORMANCE.md, "VR: both eyes in one pass").
        - [P] Flying VR with a gamepad or a radio: the lesson draws its two sticks; Start pauses, A
              chooses, B goes back. Tried in the emulator only. Left: a radio has no button to pause
              unless set up with one; setting a controller up without leaving VR.
      - [P] Headset cameras for Ground and Cockpit: the headset rides a seat per view (the
        pilot's spot, or the eye on the aircraft); Reset view recentres. Untried on a headset.
      - [P] No Chase or Onboard view (motion sickness): left out of the views in VR; a crash from on board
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
