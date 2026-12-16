# To do

**Frank:** [P5 accounts and deployment checklist](#p5-setup-for-frank) · [LLC and launch decisions](#account-owner-and-llc)

Features still to build, roughly in order within each section. Design notes for several of
them are in ARCHITECTURE.md ("Seams for later features"). Ideas marked *(maybe)* may never be
built, but are listed so today's design doesn't rule them out.

Finished items are in [docs/others/DONE.md](others/DONE.md), in the same sections.

Bigger items are split into sub-items that can each be done, reviewed and ticked on their own.
A parent item is done when all its sub-items are.

### Legend
[ ]: Not started.
[P]: In progress
[X]: Done. Should move to DONE.md

## Again and again
Not finished once done: write the date of the last time.
- **Benchmark on the real devices** (S25 Ultra, Quest 3, budget phone): every couple of weeks or
  after a large visual change. `pnpm bench --serve`, open the address it prints on each and tap
  Start (10 to 20 minutes), then `pnpm bench --results`; write them in PERFORMANCE.md, Measured so
  far. Last: 2026-12-15 (not the Quest 3).
- **Read the telemetry:** `pnpm stats`, weekly, for new errors and slow devices; `--remote` once
  players are on production. Last: 2026-12-15 (local).

## Decide early
Cheap to allow for now, expensive to retrofit. Check these before building nearby code.

### Open
- **Accounts: email delivery.** Confirm sender domain and choose Resend (recommended for
  beta) or Postmark. As of 2026-12-15, [Workers Free](https://developers.cloudflare.com/changelog/post/2026-11-24-email-sending-workers-free/)
  sends only to verified destinations. [Resend](https://resend.com/pricing) offers 3,000/month
  with a 100/day cap, [Postmark](https://postmarkapp.com/pricing) 100/month free. Count retries
  and resets too. Recheck limits before launch and revisit SES at scale.
- **Accounts: launch review.** Review the seven-day deletion default and confirm age requirements
  with a privacy reviewer for each launch market and store before collecting account data.
- **Player-created content policy.** Tracks are intended to be shared and rated
  (`RACING.md`); decide what players may publish (tracks first, maps later) and how publishing
  is governed: owner-curated only, review before publication, or open publication with reports
  and takedowns. Also decide who can remove content and what licence contributors grant.
- **Business model and content access.** Choose the launch model: free (possibly with
  affiliate links), paid up front, free with in-app purchases, or a subscription/supporter
  tier. Decide what stays free (aircraft, tracks, maps) and whether paid access can unlock
  higher-detail streamed map data; this affects accounts, stores and geodata delivery.
- **Desktop: operating systems.** Windows first, or Windows, Linux (Steam Deck) and macOS
  from the start. Each adds a build to test and sign; macOS needs an Apple developer account
  for notarisation, Windows a code-signing certificate to avoid SmartScreen warnings.
- **Desktop: distribution outside Steam.** Steam only, or also a direct download (itch.io or
  our own site) that then needs its own auto-update (electron-updater) and signing.
- **Desktop: Electron packaging tool.** Electron Forge or electron-builder. Forge is the
  official tool chain; electron-builder has more targets and its own auto-updater. Pick one
  with the two decisions above.
- **Desktop: PC VR route.** Electron's support for WebXR (PC VR through SteamVR's OpenXR) is
  not certain. If the prototype (Platforms, Electron) shows it doesn't work, decide whether
  PC VR stays in Chrome and Edge only, or waits for a native client.

### Decided (keep to these)
- **Full-size realism** (2026-12-15). Share the RC flight-time switch. Realistic
  defaults to finite fuel on models with a tank, Relaxed to unlimited. A fresh flight
  refills the tank. Keep checklists available in both modes. In Realistic, open the
  preflight checklist on a fresh ground start, never on resume or an airborne start.
  Allow dismissal without blocking controls. Grading belongs to training.
- **RC realism** (2026-12-15). Selecting Realistic should enable the existing finite
  flight time (`realBattery`), Relaxed should default to unlimited. Keep the individual
  override and preserve saved choices on migration. Both modes keep voltage sag and
  the elapsed timer. A fresh flight starts with a full pack.
- **Realtime networking** (2026-12-15). Use one Durable Object per room behind the Worker.
  Serialize joins, countdowns and results there. Keep room rules portable in core,
  with Cloudflare bindings in server index.ts. Use the same WebSocket relay for phone
  control. A short-lived single-use pairing code grants input for one pilot only.
  Discard stale sequences and release held controls on disconnect. Measure relay latency
  before adding direct WebRTC. Clients simulate locally and the room validates crossings
  as in RACING.md. D1 stores durable results, never per-frame input.
- **Multiple simultaneous views** (2026-12-15). Use one engine and scene per window.
  On web and mobile, add a radio render target only when visible in Ground view.
  Split goggles duplicate one image by default, with two camera viewports for stereo.
  WebXR owns the two eye views instead. Disable the radio pass in both headset modes
  to bound cost. On Electron, give each extra monitor its own window and scene fed
  by snapshots from the primary simulation. This avoids cross-window frame copies
  but duplicates GPU resources. Gate extra windows on the two-monitor prototype.
- **Aircraft catalogue format** (2026-12-15). Keep specs and flight factories in typed core
  TypeScript. A catalogue entry can select a model and its parameters together, and the
  model generator already consumes those specs. Keep names in locales and glTF independent
  of behaviour. If a second engine needs the data, export versioned JSON from the same
  source and validate it on import, without maintaining a second editable catalogue.
- **Coordinates for world-spanning content** (2026-12-15). Keep tracks, missions and room
  positions confined to one map in its fixed frame (map id, x east, y up, z north in metres,
  absolute y as in RACING.md). For routes and rooms spanning real maps, persist WGS84
  latitude and longitude in degrees and altitude in metres above mean sea level. Tag the
  frame in new formats. Convert near the active origin for physics, accounting for origin
  elevation. Never save or transmit a client's floating offset. Existing tracks need no
  migration. Fictional maps have no geographic frame.
- **Map content boundary** (2026-12-15). Keep terrain, imagery, surveyed buildings,
  runways and gates in the geodata build. Put authored props and reusable spawns in
  `maps/<id>/objects.json` (RACING.md). Tracks own their grids and missions own their
  triggers in separate versioned files. Resolve each against the stable map id (place id
  for a built POI), never a build timestamp. Reject missing references in the editor so
  rebuilding imagery cannot silently move a start or drop a trigger.
- **Desktop packaging: Electron** (2026-12-15): the desktop and Steam builds wrap the web game
  in Electron. Prototype first what could still hurt it (Steam overlay and Steamworks, gamepads,
  WebXR, several windows); the work is under Platforms, "Desktop with Electron".
- **Accounts: email, Google and Steam** (2026-12-15): players may sign in with email, or with
  Google or Steam (OAuth on the web; Steam's own sign-in is OpenID and session tickets, not
  OAuth). Backend as planned: better-auth on Workers + D1, offline-first game, and signing in
  is never required to play. The work is under Accounts and online, "Accounts"; the choices
  still open are in Open above.
- **Accounts: email sign-in = one-time code first, optional password** (2026-12-15): players sign
  in with a 6-digit email one-time code (works everywhere including Electron, Capacitor and
  controllers) and may optionally set a password on their account (plus reset it via email code).
  Email delivery provider stays open in Open above.
- **Accounts: deterministic profile merger** (2026-12-15): offline edits across two devices and
  first-time guest sign-in both use a core merger (`packages/core/src/profileMerge.ts`) with
  per-category rules: monotonic `mergeProgress` for lessons, achievements and race bests; key-wise
  union / 3-way merge for `controllers` and `setups`; 3-way field-wise merge (newer `updatedAt`
  wins on same-field conflict) for preferences; `showWelcome` stays dismissed once dismissed
  anywhere. The scope and opt-out rules below take precedence over timestamps.
- **Accounts: unique `@handle` + free display name** (2026-12-15): like Steam, players have a
  free editable display name (never defaulting to their email) plus an optional unique `@handle`
  for leaderboards, multiplayer and shared tracks.
- **Account identity and linking** (2026-12-15). Only signed-in players can explicitly link
  another method. Never link by matching email. After verifying control of a matching email,
  tell the player "this email has an account, sign in to it and link from there."
  Keep one canonical `@handle` and `displayName`. Linking never overwrites either. Offer
  "Use Steam / Play Games name" when available and suggest an available sanitized handle
  during onboarding. Show both fields on cross-platform leaderboards, shared tracks and
  rooms. Use platform personas in store-native overlays.
- **Name moderation** (2026-12-15). Normalize look-alikes before checking both names against
  an open-source profanity list and reserving admin, official, support, staff, mod and f-light
  variants. Allow one handle change every 30 days. Hold the previous handle for 30 days.
- **Profile scope** (2026-12-15). Keep graphics and flight settings on each device. Sync touch
  and OSD separately for phone, tablet, desktop and XR. Key controller calibrations by
  controller, platform and transport. Telemetry opt-out wins. On sign-out clear account
  data from the device and retain device-local preferences.
- **Platform sign-in** (2026-12-15). Use the Steam session silently in the Steam build.
  Offer "Link email or Google" for cross-play in Settings only. Add Sign in with Apple
  before iOS launch. Play Games and Game Center initially provide achievements only.
- **Account lifecycle** (2026-12-15). Guests can play without registering. Target US 13+
  and country-specific EU thresholds (13-16), pending review. Provide JSON profile export
  and in-app deletion with a short grace period.
- **OSD per aircraft category** (2026-12-13): airplanes, helicopters and drones each have their
  own elements and layout (core `OsdSettings.layouts`, `OSD_ITEM_CATEGORIES`). The drone OSD is
  drawn on a canvas so WebXR can reuse it. Open: are shown elements and flight data fields per
  kind too (now the same for every aircraft)?
- **Performance budget.** A 2019 budget phone stays playable. Follow ARCHITECTURE.md
  "Performance"; anything that trades looks for speed joins the graphics presets.
- **Vegetation by distance, one forest for all.** Presets only move the detail rings and thin
  the far forest; every tree is solid, and near trees are drawn on every device (TREES.md).
- **Engine-neutral content.** glTF models, JSON maps, places and tracks; no Babylon-only formats.
- **Physics tests as data.** JSON cases (`packages/core/test/cases/`) that a port can rerun.
- **Core language: TypeScript.** Revisit (Rust or C++ to WebAssembly) only for a real
  console port or physics too slow in JS. Keep core small, pure and covered by the cases.
  Flight models are our own; JSBSim is a maybe for full-size aircraft (FLIGHT_MODEL.md).
- **Controller-first menus.** Every screen works with a gamepad alone (consoles, TVs, Steam
  Deck); touch and mouse are extras.

## Bugs and checks
Known issues, to deal with later:
- [ ] Quest 3 (2D browser, tested on main 2026-12-09): its own controllers are not gamepads
      outside WebXR; a RadioMaster Pocket (ExpressELRS) works. High: 44-45 fps, RC view 27.
      Medium: 72 fps (the display's cap), RC view 53. Probably mostly the radio screen's
      video, fixed on 2026-12-15 (DONE.md). See TREES.md, Steps 1 and 2.
      RC view measured again on 2026-12-15: Quest 3 High 64, Medium 90 (its cap). Budget phone
      (PowerVR, 7 to 14 before) Low 24, Medium 17.
- [ ] Dev server, dev only:
      - [ ] Right after Vite re-optimises the Babylon dependencies, the first load can fail a
        shader (served HTML). A reload fixes it. Restart `pnpm dev` after a new Babylon import.
- [ ] Performance, found with `pnpm bench` (PERFORMANCE.md):
      - [ ] **Loading** (PERFORMANCE.md, Loading). The aircraft come first since 2026-12-15; the
        scenery still holds the script for seconds, and Fly waits for it on slow phones:
            - [ ] Look at `pnpm stats --remote` after a release: are the aircraft quicker on phones?
            - [ ] A first visit builds the scenery behind the welcome screen, so on a slow phone the
              first aircraft may still wait for it.
            - [x] Say that it is loading after Fly is tapped (2026-12-16): "Loading…" over the menu
              until the flight is up (`inGame.starting`).
            - [ ] Scenery in pieces, so the script is never held for seconds: the tree file and
              tiles in a worker (TREES.md, Step 4).
            - [ ] Smaller tree pictures: `billboards.png` is 2.7 MB; KTX2, below.
      - [ ] The woods on Medium and High, slow on nearly every device (Quest 3 46 fps, HP Pavilion
        30, S21 Ultra on High 10-15): on Medium, most of it is the near trees' leaf clusters.
        The most important one for VR.
      - [ ] The first preset on slow phones: the browser tells the memory only over HTTPS, and
        Firefox never, so an 8-core budget phone starts on Medium (4 to 18 fps) and takes about
        25 s to go down to Low (`guessPreset`, `checkFrameRate`):
            - [x] Down sooner when far too slow (2026-12-16): under 20 fps for 10 s steps the
              preset down without waiting the 20 s (`VERY_SLOW_SECONDS`), so about 15 s with the
              settling.
            - [x] A better first guess when the browser does not tell the memory (2026-12-16):
              phones with a budget graphics chip start on Low (core `gpu.ts`).
      - [ ] S21 Ultra, Firefox, High: slower since 2026-12-15 (chase 55, then 46 fps), not from
        heat. The trees drawn near to far? Try without `setRenderingOrder` (`scene.ts`).
      - [ ] Draw calls: a tile of houses is three meshes (walls, gables, slopes). As one it would
        be a third of the calls, in the view and in the shadow maps.
      - [ ] Texture memory: 150 MB on Low, 280 on High. The ground photos, the world's base
        picture and the trees' are over 100 of them; as KTX2 about a quarter or less.
      - [ ] Garbage: about 160 KB a frame on High, most of it Babylon binding materials and
        checking the aircraft's shadow. Every collection is a stutter in VR.
      - [ ] A VR scene in the benchmark: two eyes, perhaps with an emulated headset (Meta's
        Immersive Web Emulator) in headless Chromium.
      - [x] A CI job for what does not need a GPU: tests, type checks, the smoke test
        (2026-12-16, `.github/workflows/check.yml`: `pnpm check --full` on pull requests and
        by hand, not on every push to main).
- [x] Window bands and roofs show through the boundary wall from outside the flying area
      (depth bias); only free cameras get there. 2026-12-16: the wall has twice their bias
      (`boundary.ts`); check it from outside with a free camera.
- [ ] Boundary haze wall: check it up close on a phone and on a computer.
- [ ] Stall warning: tune the 0.85 on / 0.80 off thresholds in flight (it now beeps, and the
      wing buffets from 0.9: heard, and shaking the views on board).

## Flight and controls
- [ ] Component flight model (docs/FLIGHT_MODEL.md; steps 1–4 and 6 done):
      - [ ] Step 5, wind: steady wind and gusts in `World.air`, a setting for it; slope lift
        later.
- [ ] *(maybe)* JSBSim adapter as a `FlightModel`, only for full-size aircraft, as a separate
      WebAssembly module loaded on demand (LGPL-2.1: library source offered, replaceable
      module, no ban on reverse engineering in our terms; not on consoles).
- [ ] Controllers (setup, guided calibration for every type, dead zone, switches, built-in
      setups, rigs and suggestions): the known-controller database and maker-name labels are
      built (DONE.md); see docs/CONTROLLERS.md, Gaps for remaining work.
      - [ ] Xbox and other standard gamepads fly at once, with nothing to set up: a default setup
        from the browser's standard layout (docs/CONTROLLERS.md, "Type template").
      - [ ] Power nudged by a stick that springs back: up adds, down takes away, let go it stays.
      - [ ] Flaps and other switches on two sides of a d-pad in the guided calibration's extra
        actions (the controls list does it, under Edit).
      - [ ] The controller setup tested with a pretend gamepad, as `pnpm shot` runs the game: the
        guided calibration and the controls list, with the d-pad as buttons and as a hat.
      - [ ] Verify on real hardware, each on its own:
            - [ ] Xbox One controller: the guided calibration again after the fixes of 2026-12-15.
            - [ ] RadioMaster Pocket over USB.
            - [ ] RadioMaster Pocket over Bluetooth.
            - [ ] HOTAS One over USB.
            - [ ] Switch Pro over Bluetooth.
            - [ ] Joy-Cons over Bluetooth.
            - [ ] Emax E8 over USB.
            - [ ] Emax E8 through Betaflight on a Tinyhawk.
            - [ ] Quest 3 remotes in WebXR.
      - [ ] A setup lost once in Firefox (2026-12-15, cause not proven; storage was not cleared and
            no error was reported). Suspect: the whole profile is one localStorage value, so a
            tab left open on older code can save its own over it. If it happens again: take in
            another tab's changes (the `storage` event) before saving.
      - [ ] Ship the generic Xbox-style controller (`xinput-gamepad`, Firefox on Windows): confirm
            its layout in Firefox with a real pad, then `pnpm controllers:export`. Until then the
            game asks to calibrate such a pad.
      - [ ] Upload an image for each controller.
      - [ ] Show known issues to players. The setup already lists the open ones for the
        controller, browser and system (`openIssues`), but only those marked shipped reach the
        game and none is.
            - [ ] Choose which issues to ship (confirmed ones only).
            - [ ] Word each for players, in every language.
            - [ ] Mark them shipped and export (`pnpm controllers:export`).
            - [ ] Show them where they help most: when the controller connects.
      - [ ] Ship the HOTAS One layouts that test well. Its Chromium/Electron layout on Windows
        is tested (all 15 buttons, stick, twist, throttle, rocker, hat).
            - [ ] Test the Edge copy (guessed) with Confirm.
            - [ ] In the owner's copy, before shipping: map the hat twice (its way x and y on
              Axis 10; one channel without a way is left out).
            - [ ] In the owner's copy: place B3 (9), B4 (10), Next (14) and B5 (15) on the
              drawing.
            - [ ] In the owner's copy: fix the short name "Prev (13".
            - [ ] In the owner's copy: make Button 1 a button (trigger means a one-way analog
              axis).
            - [ ] In the owner's copy: check "B2 (4)": its place is on the throttle but it says
              "Stick, thumb".
            - [ ] Axes 4, 5, 7 and 9 moved nothing: check them in the 5/8-axis mode (GUIDE),
              where the rocker separates.
            - [ ] Ship both layouts: `pnpm controllers:export`.
      - [ ] HOTAS One in Firefox: its layout is empty; capture it (Firefox orders the channels
        its own way and names it `044f-b68d-T.Flight Hotas One`).
      - [ ] Rudder from the twist or the rocker (the HOTAS One's 5/8-axis mode separates them):
            - [ ] Let the player pick a pedal-like rocker or the twist.
            - [ ] Suggest the rocker for rudder only when the twist is not mapped.
      - [P] Quest 3 remotes: record what they send and check it against the xr-standard mapping.
      - [ ] Remaining gaps from CONTROLLERS.md, Gaps (check each against the code first):
            - [x] Nudge a lever from two buttons (the collective; 2026-12-15). Not yet the
              throttle stick.
            - [ ] Lever stops on a button.
            - [x] Up/down stepping on a hat (2026-12-15).
            - [x] A radio switch sent as buttons with none for the middle (2026-12-15).
            - [x] Split pairs of buttons ramp like keys and hats (2026-12-15).
            - [ ] Built-in profiles, type templates and community defaults (`PRODUCTS` only
              names models).
            - [ ] Look up a guessed setup by browser and OS (`ControllerProfile.madeOn` is
              already recorded).
            - [ ] Rigs: a setup for controllers used together.
            - [ ] Suggestions from what the controller has, not only per type.
            - [ ] The setup's banner for a guessed setup and the pedals prompt.
- [ ] Functions for HOTAS and flight stick buttons (what the T.Flight HOTAS One's buttons do in
      other simulators; each a game action in core `AUX_CONTROLS`, then a default action in the
      seed):
      - [x] Elevator trim (MSFS puts it on the throttle's rocker): `trim`, a centred lever; held
        off centre it moves the trim, centred it stays. Keys I and K. Shown in the airplane
        controls OSD.
      - [x] Trim on two buttons in the controller setup (2026-12-15): Other way, beside Assign.
      - [x] Flaps up and down on two buttons (MSFS: two buttons on the throttle's back): step the
        flaps lever a notch per press, as a split pair of buttons.
      - [ ] Give the HOTAS One's two buttons flaps in the seed, once the owner says which.
      - [x] Look around with the hat (`lookSide`, `lookUp`, core `look.ts`): held, the view turns,
        and 3 s after it is let go it glides back to the front; in the chase view
        the camera goes round and over the aircraft; the ground view still follows the aircraft.
        Keys Z/X and U/J. Three look modes in Settings > General, Flying: back to the front,
        stays turned, or MSFS-style quick views.
      - [x] Recentre the view (`resetView`, key C; MSFS: Reset Cockpit View); changing view and
        resetting recentre too.
      - [x] In WebXR, recentre the headset on `resetView` (untried on a headset).
      - [x] Parking brake toggle, separate from the held wheel brake (MSFS: button A). Key P.
        Shown in the airplane controls OSD.
      - [x] Spoilers or airbrake toggle, for gliders and jets (MSFS: button Y). Key O.
      - [x] Draw the spoilers on the wing: panels stand up 60° on the inner wing (3D models).
      - [x] The in-game menu or pause on MENU, as on a gamepad's Start (`menu`, a press).
      - [x] A standard gamepad's Start (button 9) as the default for `menu` (2026-12-15).
      - [x] Checklist display for full-size aircraft (the key left of 1, core `checklists.ts`).
      - [x] Checklists as training steps (2026-12-16): before the takeoff (Learn to fly a real
        plane) and the first lift-off (real helicopter), core `lessons/checklist.ts`.
- [ ] The easy and trainer levels' own rates are still fixed.
- [ ] Aircraft setup (core `setup.ts`, `ui/AircraftSetup.vue`, saved per aircraft in the
      profile, opened from the selection screens, before or during a flight). Built: the FPV
      camera angle, and rates (a quad's Betaflight rates per axis, an airplane's dual rates and
      expo). Next:
      - [x] A rate switch: low/high rates on a controller switch (2026-12-15, `rates`).
- [ ] Realism setting, beside the assist level: relaxed (engine running, ready to go, quick
      resets) or realistic. Each realistic part on its own:
      - [ ] Wind and turbulence, once there are any (flight model step 5).
- [ ] Assist follow-ups:
      - [ ] An airplane's easy level could also hold speed (auto throttle).
      - [ ] Tune the levels with real pilots (easy's dive limit near the ground, 15 m to 3 m,
        included).
- [ ] Phone as a controller: a page or app on the same network that controls the PC session
      with touch sticks.
      - [ ] Pairing the phone with the PC session (shares the room mechanism; see Realtime
        networking in Decide early).
      - [ ] The phone page: touch sticks and the main switches, controller-first menus aside.
      - [ ] Controls from the phone into the game as one more controller.
- [ ] Marshfield:
      - [ ] Building heights from lidar (3DEP surface minus ground) instead of guesses.
      - Trees beyond the 2 km square: see Trees and vegetation.

## Trees and vegetation
The plan is TREES.md; steps in its order.
- [ ] Measure trees: fixed camera spots, a baseline per preset, on each device:
      - [ ] A desktop.
      - [x] The budget phone, and other phones and laptops (2026-12-15: PERFORMANCE.md).
      - [ ] Quest 3.
- [ ] Smaller tree tiles *(maybe)*: only if the baseline shows culling is too coarse.
- [x] Check the fade on Low (no antialiasing): trees at the edge of their reach dither as
      dots. If it shows too much, a longer fade, or a smoother 8 × 8 pattern. 2026-12-16: the
      8 × 8 pattern (`distanceFade.ts`), for every preset; look at it on Low with `pnpm bench`.
- [ ] Tree models (apps/tools/asset-pipeline/models/trees.py, our own Blender script): a species family with
      LOD0 leaf cards, LOD1 and hemi-octahedral impostors; KTX2 atlases; alpha to
      coverage. The oak is built end to end (TREES.md Step 3).
      - [ ] Measure the oak on the devices.
      - [ ] Maple.
      - [ ] Birch.
      - [ ] Red maple.
      - [ ] Pine.
      - [ ] Spruce or cedar.
      - [ ] Scrub.
- [ ] Trees as near clusters, billboards and impostors for every tree (branch tree-lab,
      TREES.md "The trees now"):
      - [ ] Try it and measure it on the devices.
      - [ ] Merge it or drop it.
      - [ ] Marked areas (airfields, places of interest) for the near trees.
- [ ] Trees modelled by hand in Blender (the oak first): `trees.py` to take trunk and leaves from
      a .blend, and make every level of detail and the solid parts from that one model, so Low's
      billboards match what is solid too (TREES.md, What is solid).
- [ ] Impostors: blend the three nearest views instead of showing the nearest.
- [ ] `render/vegetation.ts` out of `field.ts`:
      - [x] Move the old shapes and the planting there too (2026-12-16): the old shapes were
        gone already; the planting, leaf colours and tree file loading are in `vegetation.ts`.
      - [ ] Build the buffers in a Web Worker.
- [ ] Wind sway on High.
- [ ] Autumn atlas.
- [ ] Winter (bare branches) *(maybe)*.
- [ ] Tree file v2 (header, species, sorted by tile), made by geodata and named
      with a format in place.json.
- [ ] Trees beyond a map's square:
      - [ ] Short-term stopgap: raise `treeReach` in `apps/tools/geodata/src/place/recipes.ts`
        from `1000` m toward `2000–2500` m (within the 15 MB per-airport budget) to match
        `field.ts` High reach.
      - [ ] On the world tiles (`worldTiles` `z/x/y` grid, per-tile local origins for float32
        precision): impostors only, sparser, driven by land cover.
- [ ] Bushes and hedgerows near POIs *(maybe)*.
- [ ] Grass as ground texture detail only.

## Aircraft and modes
- [ ] More airplanes, including aerobatic ones.
- [ ] Full cockpits for the full-size aircraft, starting with the tourer. Now boxes: frame,
      window frames, seats, door panels, carpet and headliner (`render/cabin.ts`).
      - [x] A modelled panel with switches and levers that move (2026-12-15): throttle and
        mixture knobs, flap lever, master, avionics and magneto switches (switches don't move yet).
- [ ] Tourer follow-ups:
      - [ ] Tune the spiral and phugoid (big pitch swings hands off).
- [ ] Helicopter follow-ups (`heliTrainer`, the 450; `heliPiston`, the piston trainer):
      - [ ] A start-up and spool-up procedure: both start spun up at their governed rpm.
      - [x] A manifold pressure gauge in the helicopter cabin (2026-12-15).
      - [ ] Validate the estimates (docs/aircraft-open-questions.md) with an RC pilot and a
        helicopter instructor; the 450 in acro tops out near 360°/s of its 400 (cyclic
        authority).
      - [ ] 3D models (original, no maker's trade dress).
      - [ ] Mission mode for the piston trainer.
      - [ ] Playtest and tune the helicopter lessons' steps (`rcHeli.ts`, `realHeli.ts`, now
        authored and unit-tested against `SPORT_450` and `PISTON_TRAINER`).
- [ ] Whoop 75 follow-ups: fitted to the user's own 75 mm whoop's blackbox (braking ESC,
      momentum drag; docs/FLIGHT_MODEL.md). Still open:
      - [ ] The flip is about 90 ms to 750°/s, against 65 ms in the log (rate PID, feedforward).
      - [ ] Check the drag at speed: a timed straight run, or a log with a GPS module (the user
        may fit one later).
      - [ ] Tune the prop wash wobble against the real whoop (an estimate).
      - [ ] Tune ground effect against the real whoop (an estimate).
      - [ ] The model (apps/tools/asset-pipeline/models/quad.py): its canopy cheeks are still blocks.
      - [ ] The model: the props are flat blades in a blur disc when spinning, no motion blur.
- [ ] Racer 5 follow-ups: tuning against a real 5" blackbox like the whoop's. Crash speeds are
      per quad now (`QuadSpec.crash`); the racer keeps the defaults (6 m/s landing, 7 m/s frame).
- [ ] Glider:
      - [ ] An airplane without a motor.
      - [ ] Thermals, later.
      - [ ] Slope lift, later (with flight model step 5).
- [ ] Training mode: guided lessons across all five disciplines, from taxiing to landing
      (see [TRAINING.md](TRAINING.md)). Phases 1–5 are built: core runner & spawns, pooled 3D
      markers & pulsing surface callouts, weighted 70% grading & timer, redesigned training
      menu (`Training.dc.html`), and all 5 tracks / 19 lessons (`en`/`es`). Next:
      - [ ] Phase 6: in-world WebXR board (`render/xrBoard.ts`).
      - [ ] Live playtest tuning on the 4 newer tracks.
      - [ ] *(optional)* Leaderboards.
- [P] Race mode: gates against the clock, one-way or circuits with laps (see [RACING.md](RACING.md)).
      Steps 1 and 2 are in: core `gates.ts` (shared with training), `race/` (track format, the
      runner, who fits which track), the first town track, and racing on screen (gates, HUD,
      results, the race menu), and step 3: sounds, the next-gate arrow, forgiving poles and
      bars, solid gates (off on Easy), personal bests, the best-lap ghost, telemetry, guide and
      ghost settings. Step 4, the track builder (`apps/tools/race-track-builder`,
      `pnpm --filter race-track-builder dev`): first slice and test fly in, copy and paste, grid snapping
      and dragging steps in the course list.
      - [ ] Play it on a phone and tune it.
      - [ ] Play it on a desktop and tune it.
      - [x] Track builder: multi-select (2026-12-16): Shift+click, Ctrl+A; move, turn, delete.
      - [ ] Track builder: a Marshfield track.
      - [ ] One gate component for poles, bars and inclined poles, turned sideways.
      - Then the map editor, indoor maps (Maps) and multiplayer races (Accounts and online).
- [ ] Race starts: no collisions between pilots; manage the visibility of other pilots instead
      (RACING.md, "Multiplayer").
- [ ] Mission mode (via `Simulation.on` events):
      - [x] The mission runner and its first trigger events (2026-12-16): core `mission/`, a
        versioned format with takeoff, landing, zone and gate triggers; nothing plays it yet.
      - [ ] Rescues.
      - [ ] Deliveries.
      - [ ] Pursuit.
      - [ ] Air shows.
- [ ] Radio screen follow-ups:
      - [ ] Tune the analog snow's range (250 to 900 m, an estimate).
      - [ ] A tilted 3D radio held in front of the Ground camera (the video as its screen
        texture, no extra display camera).

## Aircraft models
- [ ] 3D models: `pnpm models` builds each airplane in Blender from its flight spec
      (apps/tools/asset-pipeline/models), to apps/web/public/models. Cadet done (high and low detail). Next:
      - [ ] The Kestrel.
      - [ ] Model detail in the graphics presets (low file on low).
      - [ ] The low file far away (distance LOD).
      - [ ] Meshopt compression once the files grow.
      - [ ] Hand detail and paint in Blender on top of the generated base.

## Maps
- [ ] Terrain: Option 2 (pre-built meshes in the file) or a Web Worker, if meshing at load is
      slow on phones (0.35 s for Marshfield on desktop). Measure first.
- [ ] Terrain data: USGS 3DEP 1 m lidar for US maps; Copernicus GLO-30 elsewhere.
- [ ] Terrain: check the Terrain Tiles attribution wording for each source region.
- [ ] Shadows: measure High on phones and the Quest 3 now that the scenery's are kept
      (`sceneryShade.ts`). If they are as cheap there as on desktop, give Medium the scenery's
      shadows too, perhaps without the 4096 map (it takes 80 MB, the three 120).
- [ ] Shadows: the streamed world's trees and buildings cast none. They could join the kept
      map: add them to the casters and change the version when a tile loads.
- [ ] World terrain:
      - [ ] Faint lines at the map terrain's chunk edges over the sea (skirts showing through).
      - [ ] Host the tiles (R2 behind the CDN).
      - [ ] Bake more of the world.
      - [ ] The ground can shift a little when a tile turns into its children (physics stands
        on the shown tile).
      - [ ] A step of up to 2.7 m where Marshfield's own terrain meets the tiles.
- [ ] Plymouth (PYM) and Boston Logan (BOS) as maps: world tiles are baked 10 km around each
      (geodata: `pnpm world-terrain 41.909,-70.729 10` and `42.363,-71.006 10`, not in the bootstrap).
      - [ ] Plymouth map.
      - [ ] Boston Logan map.
      - [ ] Flying between them from Marshfield: a wider worldReach (22 and 41 km away).
      - [ ] For Boston, the physics floating origin.
- [ ] Fantasy map: floating mountains.
- [ ] El Salvador, possibly with my own drone footage as imagery.
- [ ] Global data, not only US:
      - [ ] OurAirports (runways).
      - [ ] ESA WorldCover (land cover and trees).
      - [ ] Copernicus DEM (height).
      - [ ] Overture Maps (buildings).
- [ ] Map workflow: how to build custom maps (Blender, glTF, height maps?), loaded from files
      into the `FieldMap` shape.
- [ ] Map editor (RACING.md, "Map editor"); shares the track builder's selection, gizmos and
      undo:
      - [ ] A prop catalogue (tunnels, playgrounds, furniture, buildings) with collision boxes.
      - [ ] Turned boxes in the physics.
      - [ ] An objects file per map (see Map content boundary in Decide early).
      - [ ] Placing and editing map objects in the editor.
- [ ] Indoor maps (RACING.md, "Indoor maps"): floor, walls and ceiling, own lights, the room
      as the flying area; whoop tracks first.
- [ ] Test field: more reference objects (buildings, hangar; the town airfield has a windsock) once textures and
      models are in; measure each with the `performance` reports.

## Screen and settings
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
      window per monitor; see Multiple simultaneous views in Decide early).
- [ ] VR headsets (e.g. Quest 3), like Assetto Corsa's OpenVR support; WebXR in the browser.
- [ ] FPV goggles: split screen, stereoscopic or duplicated.

## Accounts and online

Follow [Accounts](ACCOUNTS.md) in order. P1 identity protection, P2 profile sync and
shared devices, P3 moderation, P4 lifecycle and privacy, P5 external integrations.

### Account owner and LLC

- [ ] Frank, now: check brand and domain availability, choose the sender domain, confirm
      Cloudflare usage and access, and keep receipts, licenses and ownership records.
- [ ] Frank, before public registration: arrange market and store privacy review, approve
      the grace period, privacy notice and terms.
- [ ] Frank, before public beta, contracts or sales: review liability, state costs and
      taxes with local advisers and decide whether and when to form an LLC.
- [ ] If forming an LLC: register it, arrange tax IDs as applicable, open business banking,
      document IP ownership, and calendar filing and tax deadlines.
- [ ] Before store enrollment: confirm the publisher and payee, prepare entity verification
      and tax details, and put domain, billing and service access under the chosen owner.

### P5 setup for Frank

[Local testing](ACCOUNTS.md#local-development) works without external accounts. For an
email-only staging test, start with Cloudflare and **one** mail provider. Google is optional.

#### Accounts to set up

- [ ] **Cloudflare** — reuse your existing account. Choose the game domain and confirm
      DNS access. Reserve separate web and API hostnames for staging and production.
- [ ] **Mail** — sign up for [Resend](https://resend.com/) (recommended) or
      [Postmark](https://postmarkapp.com/). Add the sending subdomain, copy the provider's
      DNS records into Cloudflare, verify the domain and create a staging sending key.
      [Sender setup and DNS](ACCOUNTS.md#staging-first).
- [ ] **Google sign-in** — in [Google Cloud](https://console.cloud.google.com/), create a
      testing project, configure branding, audience and test users, then create a Web
      application OAuth client for each test environment. [Redirects and keys](ACCOUNTS.md#connection-map).
- [ ] **Later, for native stores** — enroll in Steamworks for the desktop app and ticket
      key, Apple Developer for iOS and Sign in with Apple, and Google Play Console for
      Android publishing and achievements. [Native handoff](ACCOUNTS.md#production-and-native-stores).

#### Connect staging

- [ ] [Create f-light-staging and configure the Worker](ACCOUNTS.md#staging-first).
      Replace staging D1 and origin placeholders in [wrangler.jsonc](../apps/server/wrangler.jsonc).
- [ ] Apply remote staging migrations, deploy the staging Worker, bind its API hostname,
      and enter staging-only secrets. Generate AUTH_SECRET even for email-only testing.
- [ ] Build and host the staging web app with its own VITE_API_URL. Bind the web hostname.
- [ ] Verify health, provider flags, real inbox delivery, recovery, linking, sync and deletion.
      Use test accounts and confirm production data is untouched.

#### Connect production

- [ ] Complete [launch review](#account-owner-and-llc). Confirm the live sender and issue a
      new mail key. For Google, create a production project and web client, configure the
      live callback and complete consent-screen publication and any required verification.
- [ ] [Provision and deploy production](ACCOUNTS.md#production-and-native-stores) with
      f-light-production, new secrets and live origins. Check the target before migrations.
- [ ] Publish the separate production web build. Verify live login and recovery with a
      controlled account, confirm sync isolation and check the scheduled cleanup job.

### Accounts
Decided: email, Google and Steam sign-in (Decide early). Server rule: only
`apps/server/src/index.ts` and `src/d1/` use Cloudflare APIs, plain SQL in `migrations/`, and
never store IP addresses. The game stays playable without an account.
- [x] Server: better-auth in `apps/server`.
      - [x] Add better-auth (`better-auth/minimal`) with a D1 database adapter (`src/d1/authStore.ts`),
        kept behind the `Stores` seam (`src/stores/auth.ts`) so a move to Node/Postgres only swaps
        the adapter.
      - [x] Plain SQL migrations (`0005_auth.sql`, `0007_handles.sql`) for its tables (users +
        unique `handle`, sessions, linked accounts, verification codes), matching better-auth's schema.
      - [x] Mount its routes under `/v1/auth/*` in Hono (updated from `/api/auth/*`: Vite strips
        `/api` in dev so `/api/v1/auth/*` reaches it, matching every other `/v1/*` route and CORS).
      - [x] Make sure no IP address or full user agent reaches the database (`disableIpTracking`,
        session create hook, and D1 adapter sanitization; verified by tests).
      - [x] Rate limits on auth writes and Steam OpenID routes (`AUTH_RATE_LIMITER` in
        `wrangler.jsonc`, `allowAuthRequest` in `AppDeps`).
      - [x] Server tests for auth, email OTP + optional password, unique `@handle`, Google OAuth URL,
        Steam OpenID/linking/ticket, privacy, and rate limits (`apps/server/test/*.test.ts`).
      - [x] Document local setup (secrets, `.dev.vars`, routes, tests) in `apps/server/README.md`.
- [P] Email sign-in (decided: one-time code first, optional password; email delivery service still
      open in Decide early):
      - [x] The flow on the server (`emailOTP` 6-digit hashed codes, optional password via
        `POST /v1/account/password` & `change-password`, non-email default display name, server tests).
      - [ ] Configure mail.<domain> with SPF, DKIM and DMARC (p=none, then quarantine after
        checking alignment reports). Test code delivery and resets through the chosen service.
      - [x] Resend and Postmark adapters with local terminal fallback. Password reset uses
        a single-use code. Remaining live checks are in the P5 staging checklist.
      - [x] Mail wording in every locale (`en`, `es` in `apps/server/src/email.ts`).
      - [P] A sign-in form in Settings > Account (`AccountPanel.vue`: OTP + optional password);
        on-screen keyboard for controller-only text entry still remains.
- [P] Google sign-in (OAuth; server provider config wired in `src/auth.ts` and web button wired in
      `AccountPanel.vue`):
      - [ ] A Google Cloud project with an OAuth client and consent screen (Frank's Google
        account).
      - [ ] Register Google redirects for dev (`http://localhost:5173/v1/auth/callback/google`), staging and production web
        (`/v1/auth/callback/google`), the Electron app and the Capacitor apps.
      - [x] The flow in the web game (`startGoogleAuth` in `platform/account.ts`, redirects back to
        the current URL).
- [x] Steam sign-in on the web: Steam offers OpenID 2.0, not OAuth, and better-auth has no
      Steam provider (`src/steamPlugin.ts` + `AccountPanel.vue`).
      - [x] A small better-auth plugin (`/v1/auth/steam/start` and `/callback`): redirect to
        Steam with CSRF state cookie, verify with `check_authentication`, read the SteamID,
        and support explicit `?link=1` linking while signed in.
      - [x] Fetch the persona name and avatar with the Steam Web API (`GetPlayerSummaries`,
        `STEAM_WEB_API_KEY` secret); fallback placeholder email `steam-<id>@steam.invalid`.
- [P] Steam sign-in in the Steam desktop build (Electron):
      - [ ] Get a session ticket from Steamworks (`GetAuthTicketForWebApi`) through the
        Steamworks binding.
      - [x] Verify it on the server with the Steam Web API (`AuthenticateUserTicket`,
        `POST /v1/auth/steam/ticket`) and sign in to, or create, the account for that SteamID.
      - [ ] Sign in silently via the session ticket. Offer email or Google linking in Settings only.
- [ ] Sign-in in the Electron and Capacitor apps: Google refuses sign-in inside embedded web
      views, so open the system browser and come back to the app (a custom URL scheme or deep
      link, or a loopback address on desktop).
      - [ ] Electron: system browser plus the app's URL scheme.
      - [ ] Capacitor: system browser tab plus a deep link (Android App Links, iOS Universal
        Links).
      - [ ] Keep the session safely: Electron `safeStorage`; secure storage on mobile.
- [P] Account screen in Settings (`AccountPanel.vue`, `en` + `es` locales):
      - [x] Sign in (email OTP, optional password, Google, Steam), sign out, and who is signed in.
      - [x] Linked sign-in methods: link and unlink Google and Steam, optional password (never
        unlink the last one; enforced both in UI and server-side via `allowUnlinkingAll: false`).
      - [x] Display name and unique `@handle` (`@f-light/core/account`, live availability check,
        `PATCH /v1/account/identity`).
      - [x] Schedule or cancel deletion (`POST /v1/account/deletion`), and export my data (`GET /v1/account/export`
        downloading `f-light-account.json`).
      - [ ] A "sign in to keep your progress on all devices" note on the welcome screen and
        after a first result worth keeping (never a wall before playing).
- [P] Finish P1 verification. Test Google cancellation, session expiry and account switching,
      progress preservation and the localized collision flow in a browser. Verify email-only access after unlinking.
- [ ] Implement name suggestions, optional persona import and consistent cross-platform labels.
- [ ] Before deploying P3, apply migration 0008_handle_holds.sql to the target D1 database.
      Review existing names against the [moderation rules](ACCOUNTS.md#public-names) before public launch.
- [ ] Add Sign in with Apple before iOS. Keep mobile achievement bridges separate from auth.
- [ ] Before deploying P4, apply 0009_account_deletion.sql and verify the scheduled purge
      in staging. Test live OAuth redirects, first Steam launch and cancellation on another device.
- [ ] Review [registration and retention](ACCOUNTS.md#registration-and-retention) with a privacy
      reviewer. Check guest telemetry before age is known, existing accounts, age assurance,
      store deletion requirements and additional countries before opening registration.
- [ ] P2 device QA: check phone, tablet, desktop and headset layouts on real hardware.
      Try a controller over USB and Bluetooth, including browsers reporting identical layouts.
      Check sign-out across multiple tabs and confirm the next player starts with clean progress.
- [x] Profile sync: implement `ProfileStore` against the server (core `profile.ts` +
      `profileMerge.ts`; `platform/syncProfileStore.ts`):
      - [x] Server: get and save a profile per account (`GET`/`PUT /v1/profile`, `0006_profiles.sql`,
        `src/stores/profiles.ts`, `src/d1/profileStore.ts`), with `version`, `updatedAt`, and
        optimistic concurrency (`expectedUpdatedAt` → `409 conflict` with server `current`).
      - [x] Web: `syncingProfileStore` keeps the local profile, syncs on start, on sign-in,
        1.5 s after edits, and when returning online (`window.online`).
      - [x] Conflicts and guest first-sign-in merge through `mergeProfile` (`packages/core/src/profileMerge.ts`:
        monotonic `mergeProgress`, 3-way key-wise `controllers`/`setups`, 3-way field-wise preferences;
        see [profile scope](ACCOUNTS.md#profile-sync)).
      - [x] Error reporting for sync (`reportError` with `code: 'profile_sync'`).
- [P] Link the telemetry install id to the account on sign-in (ARCHITECTURE.md, Account sync):
      server endpoint (`POST /v1/account/install`) and client call on sign-in / telemetry opt-in are
      in; privacy policy wording remains.
- [ ] Publish privacy and terms pages covering stored fields, telemetry linking, retention,
      age requirements, export and deletion. Keep IP addresses out of storage.

### Online
- [ ] Multiplayer rooms, public and private:
      - [ ] Host one.
      - [ ] Join a private one.
      - [ ] Join a random one.
- [ ] Multiplayer modes:
      - [ ] Free flight.
      - [ ] Infinite racing.
      - [ ] Co-op missions *(maybe)*.
      - [ ] Races: see RACING.md, "Multiplayer" (server-held start time and results, gate
        crossings checked).
- [ ] In-game feedback.
- [ ] Admin app:
      - [ ] Statistics.
      - [ ] Default controller settings.
      - [ ] Player support.
      - [ ] Frame rate by device and preset (from `performance` events).

## Platforms
- [ ] Android and iOS with Capacitor:
      - [ ] Android build.
      - [ ] iOS build.
      - [ ] The hardware back button acts as Esc there too (the web game's back guard,
        `platform/backButton.ts`; Capacitor's `backButton` event).
      - [ ] Sign-in and deep links (Accounts).

### Desktop with Electron
Decided (Decide early). Prototype the risky parts first; if one fails, note it in Decide early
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
      - [ ] Steam Input and Steam Deck: controller-first menus, the Deck's screen size, and
        the on-screen keyboard for text fields.
      - [ ] Upload builds with SteamPipe (depots per OS); a beta branch for testing.
      - [ ] Store page assets (capsules, screenshots, trailer).
- [ ] Packaging (tool, OSes and distribution as decided in Decide early):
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
      - [P] Capture controls in the 3D scene: the manager's VR check shows the remotes' raw
        channels and expected names, but saving happens on the manager page; naming and choosing
        actions inside VR remain.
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

## Design

- [ ] Airplane and helicopter names and specs are placeholders.
- [ ] Recommended-radios and controller-setup links are placeholders.
- [ ] Guided calibration is a first pass:
      - [ ] Combined controllers are not designed.
      - [ ] Controller-only navigation is not designed.
      - [ ] Where the full range step belongs is still undecided.
- [ ] Controller setup still needs:
      - [ ] A controller-only navigation path.
      - [ ] Copy, Export and Import beyond placeholders.
- [ ] Controller setup: example bindings, devices and the "240 players" figure are
  placeholders. Press steps, up/down, one button per position and Easy too are
  planned features; do not treat their presence here as built.
- [ ] Mode screen could be skipped while only Free flight is available.
- [ ] Disclose paid placement next to the radios link if it applies.
- [ ] Export screenshots or PDFs from the live design if needed.
- [ ] Account screen and sign-in (Accounts): sign-in choices, linked methods, controller-only
      code entry.

## Geodata

### Next
- [P] Airport imagery fetcher: fit additional aerial imagery around airports into the ground
      pipeline (`pnpm build-place`, cached in `data/cache/build`):
      - [P] Fit the extra imagery into the ground pipeline.
      - [ ] Verify each source's licence and attribution.
      - [ ] Use it for Plymouth and Boston (Maps).
- [ ] **POI detail tiers (Hero / High / Medium / Low) & streaming caps:** classify POIs by target
      fidelity so build time, bundle size, and runtime CDN streaming stay predictable:
      - *Hero*: auto-targets the sharpest native zoom available at the centre, custom/polygon
        high-detail footprint, full high-zoom streaming (`z15`–`z16`), rich features.
      - *High* (current default): auto-scaled imagery rings + `z14`/`z15` streaming detail zone.
      - *Medium / Low*: compact baked base with lower streaming zoom cap (`z13`–`z14`) to control
        bandwidth/storage costs (with optional higher-zoom streaming unlocked for supporter/paid
        tiers later).
      - [ ] A `tier` field per POI in `place.json` and the geodata UI.
      - [ ] Build settings per tier (imagery zoom, footprint, features).
      - [ ] Streaming zoom caps per tier at runtime.
      - [ ] Classify the existing POIs.
- [ ] **Non-rectangular & tile-painted high-detail zones (`z15`–`z16+`):** extend `detailZones`
      beyond circles/squares so authors can draw polygons or paint specific `z15`/`z16` tiles in
      geodata (e.g., Logan Airport + downtown Boston skyline + harbor islands, without wasting tiles
      over open ocean or empty desert), stored as `detailPolygons` / `detailTiles` in `place.json`.
      - [ ] `detailPolygons` and `detailTiles` in the `place.json` schema (bump `schema`).
      - [ ] Draw polygons in the geodata UI.
      - [ ] Paint tiles in the geodata UI.
      - [ ] Build and stream from them.
- [ ] **High-detail local terrain (1–3 m LiDAR / regional DEMs) for terrain-critical POIs:** allow
      select mountain strips, canyons, islands, and sloped bush airfields to build `terrain.bin`
      (and high-zoom terrain tiles) from USGS 3DEP 1 m LiDAR or regional high-res DEMs instead of
      only AWS Terrarium (~10–30 m), preserving crisp ridge lines and real runway slope.
- [ ] **Tree exclusion from buildings & streets (auto + manual):** coarse 10 m ESA WorldCover pixels
      can place trees inside buildings or on roads.
      - [x] Automatically exclude streamed/built trees overlapping building footprints (`FLWB` /
        `buildings.json` for built places; OSM buildings for the world's tree tiles).
      - [x] Automatically exclude trees in OSM road corridors (from the `transportation` layer
        already present in cached OpenFreeMap `z14` `.pbf` tiles), for the world's tree tiles.
      - [ ] Roads for built places' trees too, from a source that may ship in place bundles (OSM
        is ODbL; see On-demand world tiles in prod).
      - [ ] Manual tree-exclusion polygon overrides per POI in `apps/tools/geodata` for
        flagship airports.
- [ ] **Airport details Phase 3:**
      - [ ] 3D taxiway designation signs (`A`, `N1`) & hold-short bars from `FLWA` `ref` labels.
      - [ ] Ramp/gate spawn selection from `FLWA` `gates[]`.
      - [ ] Cockpit radio/VOR integration using the published `airportMeta.frequencies` and
        `airportMeta.navaids`.
- [ ] Retire or shrink POI `far.jpg` once world tile imagery covers 1–2.5 km cleanly: keep compact
      `pilot` (300 m) and `near` (1,000 m) stitched rings in `place.json` for 15–30 cm/px offline
      RC/runway detail in one draw call, and let `worldTerrain.ts` seamlessly texture everything
      beyond.
- [ ] Cross-airport tile streaming test: fly 10+ km between nearby POIs (e.g. KGHG ↔ KOWD / KPYM)
      to verify seamless terrain + imagery tile handoff, shared cache hits, and tile eviction.
- [ ] On-demand world tiles in prod (follow-up of the coarse world fallback, in DONE.md):
      - [ ] Replicate the write-through tile cache behind R2/CDN.
      - [ ] Review ODbL compliance, or add a public-domain/CC-BY building source for prod
        bundling.
      - [ ] Host the airport search index.
      - [ ] Sync status could then also compare against the remote prod R2 `index.json`.
- [ ] Imagery coverage per airport: index which sources in `data/index.sqlite` cover each airport
      and at what resolution.
- [ ] Landmarks: populate the `landmarks` table:
      - [ ] Via Wikidata SPARQL (US/world peaks, canyons, bridges, towers, dams, parks, with
        heights and lengths).
      - [ ] USGS GNIS for US place names.
- [ ] Production hosting (when prod is set up): Cloudflare R2 bucket behind CDN for built places
      and remote `places/index.json`, wired via `PLACES_BASE_URL` (which points to local geodata
      in dev so we can work end-to-end before prod exists).
- [ ] *(later)* Racemap generator: store race courses (gates, checkpoints, start/finish) as a
      separate overlay layer referencing `placeId` rather than baking them into place imagery or
      terrain, so one airport can host many race maps and imagery updates don't break them.

### Decisions & constraints
- **Repository boundary & storage.** Code + `src/defaultSources.ts` seed live in Git; `data/` (or
  `F_LIGHT_DATA`) holds `index.sqlite`, caches, downloaded tiles, and local draft places.
  Flagship bundled places live in `apps/web/public/places/`; online places and OTA updates will
  live on Cloudflare R2 behind a CDN (`PLACES_BASE_URL`).
- **POI contract & `schema` versioning.** `place.json` carries a `schema` integer checked on load
  (`PLACE_SCHEMA` in `packages/core/src/place.ts` and `apps/tools/geodata/src/place/manifest.ts`). Expect
  frequent bumps during active development; once mobile/Steam builds ship, bump `schema` only on
  breaking changes so older clients fail gracefully or ignore incompatible remote entries.
- **ODbL Collective Database separation (OpenFreeMap / OSM).** Global streamed `z14` buildings
  (`FLWB`) and airport aeroways (`FLWA`: taxiways, aprons, helipads, gates) are decoded from
  OpenFreeMap MVT tiles (ODbL 1.0) in their own `tiles/{buildings,aeroways}/14/` world layer with
  in-app `© OpenStreetMap contributors (ODbL 1.0)` attribution, kept strictly separate from
  public-domain / CC BY 4.0 `place.json` manifests (FAA NASR, OurAirports, MassGIS, NAIP, EOX,
  ESA WorldCover, Terrarium). We explicitly skipped X-Plane Scenery Gateway `apt.dat` (GPLv2 +
  restrictive Gateway API terms for competing simulators).
- **Licence and attribution gate.** Non-recommended / non-commercial sources are filtered out by
  default in the geodata UI, but kept in `sources` (viewable via toggle) in case we license them
  later or need them for reference. Every built place records `sources[]` and `release.shippable`;
  non-commercial or unverified sources may be used for local testing but are blocked from bundling
  and publishing.
- **Download size & cache eviction.** Target `<= 15 MB` per built airport (WebP/KTX2 textures +
  gzipped terrain). Client-side cache budget: **300 MB** with LRU eviction for downloaded online
  places (bundled and user-pinned airports are exempt).
- **Two-tier ground imagery & vegetation (POI core + Web Mercator world tiles).** Keep compact
  stitched rings (`pilot` 300 m, `near` 1,000 m; `far` 2,500 m until world imagery replaces it) in
  `place.json` for crisp 15–30 cm/px offline airport detail in one draw call, and stream everything
  beyond on the existing Web Mercator `z/x/y` `worldTiles` grid (`tiles/terrain/`, `tiles/imagery/`,
  and future per-tile vegetation). We explicitly rejected expanding per-POI rings to 5–10 km
  (lowers resolution, bloats bundles, duplicates nearby airports) and rejected tile-aligned
  stitched JPEGs (still fixed-box and throwaway once tile streaming lands).
- **Multiple vintages and overlapping POIs.** An airport may have a coarser wide surround (e.g.
  NAIP) plus a sharper inner core (e.g. MassGIS 15 cm or custom drone orthophoto). Model POIs as
  layered/composable footprints rather than unrelated download folders.
- **Beyond XYZ/WMS tile services.** Several high-value sources in `sources` are bulk COG/S3/STAC or
  GeoTIFF/JP2 archives (e.g. NAIP COGs, Colorado, LINZ, USGS 3DEP lidar, Sentinel-2). Keep the POI
  repo format agnostic to how tiles were acquired.

### POI imagery administrator
- [ ] Manage POIs as first-class records instead of raw timestamped download jobs:
      - [ ] Create and rename.
      - [ ] Inspect the footprint on the map.
      - [ ] Update.
      - [x] Archive (2026-12-15): the Places manager's Archive moves a place to
        `data/places-archive/`. Delete is by hand.
- [ ] One-click sync / publish to `f-light-simulator` (or trigger `@f-light/tools ground` / export
      a POI package directly into the simulator's expected path or R2 bucket).
- [ ] Support importing custom imagery (e.g. personal drone orthophotos such as El Salvador) into
      the same POI repository format with proper attribution metadata.

### Bugs and checks
- [ ] Test remaining European/international WMS/WMTS sources to confirm magic-byte sniffing,
      blank-tile detection, and region bounds behave cleanly.
- [ ] *(maybe)* Split `public/index.html` JS/CSS into separate static files if the admin UI grows
      much further.
