# To do: Platforms

Part of the to-do list: legend and the other areas in [TODO.md](../TODO.md). Decisions to keep to: [DECISIONS.md](../DECISIONS.md), section Desktop. Finished items go to [DONE.md](../others/DONE.md).

- [ ] Android and iOS with Capacitor:
      - [ ] Android build.
      - [ ] iOS build.
      - [ ] The hardware back button acts as Esc there too (the web game's back guard,
        `platform/backButton.ts`; Capacitor's `backButton` event).
      - [ ] Sign-in and deep links (Accounts).

## Desktop with Electron
Decided (DECISIONS.md). Prototype the risky parts first; if one fails, note it in DECISIONS.md
before building further.
- [ ] Prototype the requirements that could rule Electron out:
      - [ ] Gamepads and radios through the Gamepad API in Electron (the HOTAS One's
        Chromium/Electron layout is already tested on Windows; also the Pocket and a standard
        gamepad), with background throttling off so input keeps flowing.
      - [ ] Steamworks binding (for example steamworks.js) loads and talks to the Steam client.
      - [ ] The Steam overlay over the game window (known to be tricky with Electron's GPU
        process).
      - [ ] WebXR through SteamVR's OpenXR inside Electron (see Desktop: PC VR route in Decide
        early).
      - [ ] Two windows on two monitors at a playable frame rate.
- [ ] `apps/desktop`: an Electron app in the pnpm workspace that loads the built web game:
      - [ ] Serve the built `apps/web` files through a custom protocol (not `file://`), so
        modules, workers and relative paths behave as on the web.
      - [ ] API base URL pointing to production; bundled places and assets work offline.
      - [ ] Security defaults: context isolation, sandbox, no Node in the page, a small preload
        API, a content security policy, no navigation away from the game.
      - [ ] Fullscreen, window size and quit from the game's menus through the preload API.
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
      - [ ] A CI job that builds the desktop app.
- [ ] Multiple monitors in the desktop app (Screen and settings).
- [ ] Quest 3 immersive VR (WebXR). The basic dev test enters VR in Ground view and flies with
      a gamepad or real radio without UI (DONE.md). Could ship as a web app in the Meta store.
      Remaining:
      - [ ] Supported immersive flight.
      - [ ] Measure frame rate (72–90 fps, drawn per eye).
      - [ ] In-world UI (the DOM is not visible in immersive VR).
      - [ ] Headset cameras for Ground and Cockpit.
      - [ ] No Chase view (motion sickness).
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
