# To do

Features still to build, roughly in order within each section. Design notes for several of
them are in ARCHITECTURE.md ("Seams for later features"). Ideas marked *(maybe)* may never be
built, but are listed so today's design doesn't rule them out.

Finished items are in [docs/others/DONE.md](others/DONE.md), in the same sections.

### Legend
[ ]: Not started.
[P]: In progress
[X]: Done. Should move to DONE.md

## Next (from 2026-12-10)
The user has started both; bring in their work, then build on it.
- [ ] Aircraft menu redesign (the user's design): the start menu's aircraft choice. The setup
      screen (`ui/AircraftSetup.vue`, opened by "Set up …" under the aircraft cards) should
      find its place in it.
- [P] In-game menu and Settings (docs/design/README.md): quick buttons with toasts, lessons
      using them and the redesigned Settings are in. Done 2026-12-13: no Paused panel. The Menu
      button (and Esc) opens the selection screens over the paused run: free flight the
      aircraft/map screen, a lesson the lesson list, a race the race screen. Each shows Back to
      <flight|lesson|race|mission> (top right, cancels changes) and Resume (primary when
      allowed) / New <flight|lesson|race|mission> by the design README's table (core
      `resumeKind`); Reset restarts a lesson or race. B on a gamepad goes back from the
      selection screens (2026-12-14). Left: B to open the menu in flight, with controller focus
      and A/B hints on the selection screens; a mission
      screen (missions aren't playable yet); the controller chip needs an "active input"; the
      choices listed in the design README under "Built differently from the mocks".
- [ ] Airport imagery fetcher (the user's): more aerial imagery around airports. Fit it to
      the ground pipeline (now in geodata: `pnpm build-place`, cached in
      its `data/cache/build`), check each source's licence and attribution, and use it for the
      Plymouth and Boston maps (Maps, below).

## From the user's notes (2026-12-12)
- [P] In progress. Speed feels slower than the OSD's (e.g. 50 km/h between buildings). Dev builds show a
      "Real" line under the frame rate (`dev/speedCheck.ts`; dev always shows the frame
      rate): ground covered per second of browser time, and sim seconds per real second. Fly through town and compare. Suspect: App.vue cuts
      each frame to 0.1 s, so under 10 fps the sim runs slower than real time (rate below 1×)
      while the OSD still shows the true sim speed. If Real matches Speed at 1×, it is the camera
      (field of view, scale of the buildings). Remove the check once settled.

## From the user's notes (2026-12-13)
Controller and crash notes from testing a RadioMaster Pocket on Windows 11, Edge, USB-C.
- [ ] RadioMaster Pocket over USB-C in Edge: the SA and SB switches are read as axes, and the SI
      dial as Button 2. Maybe a browser quirk (a guess); if so, the known-controller names below
      can fix it. Over Bluetooth, SB showed nothing in the raw channels (Bluetooth HID may carry
      only 8 channels); over USB it does show, as an axis.
- [P] Known controllers: name their inputs as the radio labels them (SE rather than Button 1,
      for buttons and axes), from a list of known layouts (CONTROLLERS.md, Gaps 7). Being built:
      "Controller database" below.

## From the user's notes (2026-12-14)
Third round of testing, on main after the 2026-12-13 fixes. The rest of these notes are done
(DONE.md).
- [ ] Poles above the ground (floating) should count a pass above and below them, like a bar
      past its ends. Inclined poles may come later, so one component that turns sideways to be
      a pole, a bar or an inclined pole, with the same rules for each (Race mode, below).

## Controller database (from 2026-12-14)
The owner's request (2026-12-14): a controller manager and a database of known controllers on
the server, so a new player's controller gets good defaults (check your settings) instead of a
full guided calibration. Design and decisions: docs/CONTROLLER_DB.md. Built on branch
`controller-db`, over several PRs. `[P]` here means built but not yet tested by the owner.

Who fills what: the app captures what the browser reports; the owner picks connection types,
confirms names and actions, uploads images and is the only one who marks a fact "tested" or
"shipped". Looked-up facts carry their source (URL and date) and status "looked up".

### Part 1: data model (packages/core)
- [x] Types: controller model, physical input (maker's label, kind, positions, place on the
      drawing), connection (USB, Bluetooth, other with "via"), layout per connection and
      browser/OS/platform, channel per input, default actions per input, known issue.
- [x] Every fact carries a source (URL and date, "owner test", or "app") and a status: guessed,
      looked up, tested, shipped. "Tested" records who, browser, OS, platform and date.
- [x] Validation of the whole database (shared by server and web), stable ids (slugs for
      seeded entries, the name's slug plus a random part for new ones).
- [x] Platform and browser detection as plain data: platform (web, Quest browser, WebXR,
      Electron later), browser family and version, OS.
- [x] Matching: best layout for a connected controller, by model key first, then browser, OS,
      platform, connection and counts; says how good the match is.
- [x] Mapping from a layout and its default actions (a `Mapping` the game flies with), guessed
      ranges per input kind, actions given in Mode 2 and moved to the pilot's mode.
- [x] SVG drawing of a controller generated from its inputs (no DOM), highlighting inputs.
- [x] Tests for all of the above under `pnpm test`.

### Part 2: server database (apps/server, D1)
- [x] Migration: one table of records (models, inputs, connections, layouts with their channels,
      known issues; JSON checked by core) and one of images. Plain SQL. Ids stable across
      databases for a later sync to production.
- [x] Store interface, memory store and D1 store.
- [x] Routes: read all (dev), read shipped defaults (public), create and edit models, inputs,
      connections, layouts, channels and issues; upload and read an image.
- [x] Writes only in local dev (or with an admin token later); nothing the agent seeds can
      overwrite an owner's edit, "tested" or "shipped".
- [x] Telemetry view: controller keys seen (`controller_seen`) with no entry yet, with install
      counts and the layouts gathered from `controller_saved`.
- [x] Tests (memory stores and D1 SQL on SQLite).

### Part 3: looked-up data (seed)
- [P] RadioMaster Pocket: inputs, USB (EdgeTX joystick) and Bluetooth (ELRS backpack BLE
      joystick) layouts.
- [P] Thrustmaster T.Flight HOTAS One: inputs, USB layout, default actions (Thrustmaster, MSFS).
- [P] Nintendo Switch Pro Controller: inputs, Bluetooth layout (standard mapping).
- [P] Nintendo Switch Joy-Cons (L, R and the combined pair): inputs, Bluetooth layouts.
- [P] Emax E8: inputs, USB layout; through Betaflight on a Tinyhawk 3 (Betaflight's joystick).
- [P] Meta Quest 3 Touch Plus, left and right: inputs, WebXR xr-standard layouts.
- [P] Known issues: seeded from this file's "Bugs and checks" and browser bug reports, with
      links, status "looked up".
- [P] Load the seed into the local database from the dev screen; seeding never overwrites
      owner facts.

### Part 4: controller manager (its own app, apps/controller)
- [P] A dev app of its own (apps/controller, like apps/builder), never shipped to players;
      works on desktop, Android and the flat Quest browser.
- [P] Controller list: every model with status, connections and layouts.
- [P] Controller page: inputs (name, kind, default actions, status, source), connections,
      layouts with their match and channels, known issues; edit any of them.
- [P] Drawing: the generated SVG, lighting up the input that moves.
- [P] Default image: owner uploads one (resized in the browser), shown for reference.
- [P] New controller from a connected one: press a button, it is recognised, give it a name,
      type and connection.
- [P] New controller from telemetry: keys seen with no entry, with install counts and layouts.
- [P] Look up inputs: pick from the looked-up list or build the list by hand.
- [P] Capture flow: move each input, see which raw channel moved and what kind it looks like,
      pick its name and default action; saved as tested with browser, OS, platform and date.
- [P] Ship a layout (owner only): becomes a default for new players.
- [P] Known issues: list, add, edit, mark fixed.
- [P] Controller alone: the screen works with a gamepad (controller-first menus).
- [P] Every string of the screen in every locale file.

### Part 5: defaults at runtime
- [P] Build step: export shipped layouts from the server into packages/core as data
      (`pnpm controllers:export`), so the app works offline.
- [P] When a controller without a setup connects, find the best match; a good match fills in
      the mapping and asks the player to check it (quick sweep); full guided calibration stays.
- [P] A guess is shown as a guess, with where it came from.
- [P] Raw tab and setup show the maker's input names (SA rather than Axis 5) when a layout
      matches (the "Known controllers" item above).
- [P] Known issues for the connected controller, browser and OS shown in the setup.

### Part 6: Quest 3 hand remotes (WebXR)
- [P] A secure page for WebXR on the Quest: steps in docs/CONTROLLER_DB.md (`adb reverse`, or
      the browser flag). An https dev server on the LAN needs a plugin: [ ] the owner's choice.
- [P] WebXR input source in apps/web/src/input/: each hand remote is its own controller, fed
      into the same input path as gamepads.
- [P] The small test: enter VR in Ground view, fly with the remotes, no UI.
- [P] Record what the real remotes send and check it against the xr-standard mapping.
- [P] Capture screen in the 3D scene for immersive VR, same data and flow. So far the
      manager's VR check: a board of the remotes' raw channels with the expected names in VR;
      saving is on the manager page afterwards. Naming and picking actions inside VR: still to do.

### Needs the owner's hardware
- [ ] Capture and test each controller on each connection: Pocket over USB and Bluetooth,
      HOTAS One over USB, Switch Pro over Bluetooth, Joy-Cons over Bluetooth (first time on a
      PC), Emax E8 over USB and through Betaflight on the Tinyhawk, Quest 3 remotes in WebXR.
- [ ] Upload an image for each controller.
- [ ] Ship the layouts that test well.

## Decide early
Cheap to allow for now, expensive to retrofit. Check these before building nearby code.

### Open
- **Sim time on slow devices.** Each frame is cut to 0.1 s, so under 10 fps the sim runs in
  slow motion. Races and lessons are timed in sim time. Is that fair enough for leaderboards,
  or should slow runs be flagged? (See "Speed feels slower" above.)
- **Several views at once.** Radio screen, VR eyes, split-screen goggles and extra monitors:
  one scene with a list of cameras and viewports, or one renderer per window? Started:
  camera rigs (`render/cameras.ts`); the radio screen is a second view.
- **Accounts.** Which sign-in (planned: better-auth on Workers + D1), and how do Google,
  Steam, Google Play… logins link to one account? Nothing is built yet; progress is offline-first.
- **Map content beyond the ground.** Spawn points, gates and mission triggers: inside
  `place.json`, or as versioned overlays that name a `placeId`, as race tracks do
  (RACING.md)? One format for geodata, the track builder and the map editor.
- **Positions across the world.** Once flights pass about 50 km, the physics frame must move
  (floating origin, TERRAIN.md "Plan: fly anywhere"). Do tracks, missions and multiplayer
  store positions as latitude and longitude, or as a map's local metres?
- **Aircraft as data.** Aircraft are TypeScript (core `aircraft.ts`). Move them to JSON
  beside their glTF models, so tools and another engine can load them?
- **Networking.** Multiplayer rooms and phone-as-controller need one shared pairing and
  connection. Which room server (Durable Objects are Cloudflare-only; a Node WebSocket
  server can move), and which link for the phone (WebRTC or a relay)? The load is rooms and
  sync, not physics: measure before choosing.
- **Player content.** Who may publish tracks (later maps), and how are they moderated and
  stored? (RACING.md: undecided.)
- **Business model.** Free, paid, in-app purchases or affiliate links? It shapes accounts,
  store builds and which content is downloadable.
- **Desktop shell.** Electron or another, for Steam and multiple monitors? It must run WebXR
  (SteamVR's OpenXR) and read controllers.

### Decided (keep to these)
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
- [ ] Switch Pro controller (Windows 11, Bluetooth, 2026-12-11): in Firefox its sticks are not
      seen, only its buttons; Edge works. Find out what Firefox reports (axes count, mapping)
      and whether it needs its own layout. (Over a USB cable Windows does not show it at all,
      not even in joy.cpl; the connect screen now says so.)
- [ ] Samsung S21 Ultra: no yaw in the raw channels on Firefox (Chrome shows it). Check what
      Firefox reports for that axis (index, range) and whether the mapping needs it.
- [ ] Quest 3 (2D browser, tested on main 2026-12-09): its own controllers are not gamepads
      outside WebXR; a RadioMaster Pocket (ExpressELRS) works. High: 44-45 fps, RC view 27.
      Medium: 72 fps (the display's cap), RC view 53. Profile why the RC view costs so much
      more (a level look across the whole field: every tree and house in view, long shadow
      cascades). See TREES.md, Steps 1 and 2.
- [ ] Dev server: right after Vite re-optimises the Babylon dependencies, the first load can
      fail a shader (served HTML). A reload fixes it. Restart `pnpm dev` after a new Babylon
      import. A page left open while render code changes can also report "program is null"
      (hot reload swapping modules under a running scene): dev only.
- [ ] Window bands and roofs show through the boundary wall from outside the flying area
      (depth bias); only free cameras get there.
- [ ] Automatic graphics preset: phones in low-power mode cap at 30 fps, which may lower it
      to Low needlessly. Check the `performance` reports.
- [ ] Runway and taxiway paving: the 5 cm photo texture shimmers in the distance (mipmaps,
      or a coarser texture far away).
- [ ] Boundary haze wall: check it up close on a phone and on a computer.
- [ ] Stall warning: tune the 0.85 on / 0.80 off thresholds in flight (it now beeps too);
      later a buffet before the stall.

## Flight and controls
- [ ] Component flight model: docs/FLIGHT_MODEL.md, steps 5–6 (1–4 done).
- [ ] Battery capacity per aircraft and a flight-time setting (unlimited by default). The OSD
      already shows volts, charge, current and rpm (flight data).
- [ ] *(maybe)* JSBSim adapter as a `FlightModel`, only for full-size aircraft, as a separate
      WebAssembly module loaded on demand (LGPL-2.1: library source offered, replaceable
      module, no ban on reverse engineering in our terms; not on consoles).
- [ ] Controllers (setup, guided calibration for every type, dead zone, switches, built-in
      setups, rigs, suggestions, controller database): see docs/CONTROLLERS.md, Gaps.
- [ ] The easy and trainer levels' own rates are still fixed.
- [ ] Aircraft setup (core `setup.ts`, `ui/AircraftSetup.vue`, saved per aircraft in the
      profile, opened from the selection screens, before or during a flight): the FPV camera
      angle, and rates
      (a quad's Betaflight rates per axis, an airplane's dual rates and expo). Next: the FPV
      camera's field of view (now a per-view setting in Settings > Graphics; per camera would
      fit real lenses), and a rate switch (low/high rates on a controller switch).
- [ ] Realism setting, beside the assist level: relaxed (engine running, ready to go, quick
      resets) or realistic (start the engine, taxi with brakes and nose-wheel steering, flap
      limits, battery sag and a flight timer for RC, fuel and checklists for full size; wind
      and turbulence once there are any).
- [ ] Assist follow-ups: an airplane's easy level could also hold speed (auto throttle) and
      pull up near the ground; a rescue switch (level now) for every level; tune the levels
      with real pilots.
- [ ] Mouse: pitch and roll with the mouse.
- [ ] Phone as a controller: a page or app on the same network that controls the PC session
      with touch sticks.
- [ ] Marshfield: building heights from lidar (3DEP surface minus ground) instead of
      guesses; hangar doors facing the taxiway; move the 280 KB building list out of the
      core bundle into a fetched file once the physics can load map data asynchronously.
      Trees beyond the 2 km square: see Trees and vegetation.

## Trees and vegetation
The plan is TREES.md; steps in its order.
- [ ] Measure trees: fixed camera spots, a baseline per preset on a desktop, the budget
      phone and Quest 3.
- [ ] Smaller tree tiles *(maybe)*: only if the baseline shows culling is too coarse.
- [ ] Check the fade on Low (no antialiasing): trees at the edge of their reach dither as
      dots. If it shows too much, a longer fade, or a smoother 8 × 8 pattern.
- [ ] Tree models (tools/models/trees.py, our own Blender script): a species family with
      LOD0 leaf cards, LOD1 and hemi-octahedral impostors; KTX2 atlases; alpha to
      coverage. The oak is built end to end (TREES.md Step 3): measure it on the devices,
      then maple, birch, red maple, pine, spruce or cedar, scrub.
- [ ] Trees as near clusters, billboards and impostors for every tree (branch tree-lab,
      TREES.md "The trees now"): try it, measure it on the devices, then merge or drop;
      marked areas (airfields, places of interest) for the near trees.
- [ ] Impostors: blend the three nearest views instead of showing the nearest.
- [ ] `render/vegetation.ts` out of `field.ts`: the old shapes and the planting move there
      too; buffers built in a Web Worker.
- [ ] Wind sway on High; autumn atlas; winter (bare branches) *(maybe)*.
- [ ] Tree file v2 (header, species, sorted by tile), made by geodata and named
      with a format in place.json.
- [ ] Trees beyond a map's square on the world tiles (`worldTiles` `z/x/y` grid, per-tile local
      origins for float32 precision), impostors only, sparser, driven by land cover. Short-term
      stopgap: raise `treeReach` in `apps/geodata/src/place/recipes.ts` from `1000` m toward
      `2000–2500` m (within the 15 MB per-airport budget) to match `field.ts` High reach.
- [ ] Bushes and hedgerows near POIs *(maybe)*; grass as ground texture detail only.

## Aircraft and modes
- [ ] More airplanes, including aerobatic ones.
- [ ] Tourer follow-ups: a yoke and rudder pedals in the cabin, moving with the controls; turn
      coordinator, compass and a fuel gauge (fuel burn); flaps and surfaces moving on the 3D model; flaps for touch
      players; tune the spiral and phugoid (big pitch swings hands off).
- [ ] Helicopter follow-ups (`heliTrainer`, the 450; `heliPiston`, the piston trainer):
      - a start-up and spool-up procedure: both start spun up at their governed rpm;
      - views per aircraft (RC: ground, chase, onboard; full size: cockpit, chase,
        external): the view list is still the same for every aircraft;
      - a helicopter cabin and instruments (rotor and engine tachometer, manifold pressure)
        in place of the airplane's;
      - a twist-grip throttle for realistic (acro), where the governor is off and only the
        correlator follows the collective;
      - validate the estimates (docs/aircraft-open-questions.md) with an RC pilot and a
        helicopter instructor; the 450's rates overshoot (about 320°/s on 250);
      - 3D models (original, no maker's trade dress); mission mode for the piston trainer;
      - playtest and tune the helicopter lessons' steps (`rcHeli.ts`, `realHeli.ts`, now
        authored and unit-tested against `SPORT_450` and `PISTON_TRAINER`).
- [ ] Whoop 75 follow-ups: fitted to the user's own 75 mm whoop's blackbox (braking ESC,
      momentum drag; docs/FLIGHT_MODEL.md). Still open:
      - the flip is about 90 ms to 750°/s, against 65 ms in the log (rate PID, feedforward);
      - check the drag at speed: a timed straight run, or a log with a GPS module (the user
        may fit one later);
      - prop wash wobble, ground effect, battery drain (with the realism setting);
      - the ground view loses it past about 30 m;
      - the model (tools/models/quad.py): its canopy cheeks are still blocks; the props are
        flat blades in a blur disc when spinning, no motion blur.
- [ ] Keyboard and quads: outside easy, hovering needs fine W/S taps (the throttle stays where
      it is put); maybe a spring-centred keyboard throttle for quads.
- [ ] Racer 5 follow-ups: tuning against a real 5" blackbox like the whoop's. Crash speeds are
      per quad now (`QuadSpec.crash`); the racer keeps the defaults (6 m/s landing, 7 m/s frame).
- [ ] Glider: an airplane without a motor; later thermals and slope lift.
- [ ] Show propellers, ailerons and other moving parts.
- [ ] Training mode: guided lessons across all five disciplines, from taxiing to landing
      (see [TRAINING.md](TRAINING.md)). Phases 1–5 are built: core runner & spawns, pooled 3D
      markers & pulsing surface callouts, weighted 70% grading & timer, redesigned training
      menu (`Training.dc.html`), and all 5 tracks / 19 lessons (`en`/`es`). Next: Phase 6
      in-world WebXR board (`render/xrBoard.ts`), live playtest tuning on the 4 newer tracks,
      and optional leaderboards / account sync.
- [P] Race mode: gates against the clock, one-way or circuits with laps (see [RACING.md](RACING.md)).
      Steps 1 and 2 are in: core `gates.ts` (shared with training), `race/` (track format, the
      runner, who fits which track), the first town track, and racing on screen (gates, HUD,
      results, the race menu), and step 3: sounds, the next-gate arrow, forgiving poles and
      bars, solid gates (off on Easy), personal bests, the best-lap ghost, telemetry, guide and
      ghost settings. Play it on a phone and a desktop and tune it. Step 4, the track builder
      (`apps/builder`, `pnpm --filter builder dev`): first slice and test fly in, copy and
      paste and grid snapping; next multi-select, a Marshfield track. Then one gate component for
      poles, bars and inclined poles, turned sideways (the user's notes of 2026-12-14). Then the map editor, indoor maps
      and multiplayer races below.
- [ ] Race starts: no collisions between pilots; manage the visibility of other pilots instead
      (RACING.md, "Multiplayer").
- [ ] Mission mode: rescues, deliveries, pursuit, air shows (via `Simulation.on` events).
- [ ] Radio screen follow-ups: analog video look (noise, breakup with distance), an
      EdgeTX-style telemetry screen for planes, a tilted 3D radio held in front of the Ground
      camera (the video as its screen texture, no extra display camera), gimbals that move.

## Aircraft models
- [ ] 3D models: `pnpm models` builds each airplane in Blender from its flight spec
      (tools/models), to apps/web/public/models. Cadet done (high and low detail). Next: the
      Kestrel; moving surfaces and prop from the mixer (parts are named, pivots on the hinges);
      a prop disc when spinning; model detail in the graphics presets (low file on low) and
      the low file far away (distance LOD); meshopt compression once the files grow; hand
      detail and paint in Blender on top of the generated base.

## Maps
- [ ] Terrain: Option 2 (pre-built meshes in the file) or a Web Worker, if meshing at load is
      slow on phones (0.35 s for Marshfield on desktop). Measure first.
- [ ] Terrain data: USGS 3DEP 1 m lidar for US maps; Copernicus GLO-30 elsewhere.
- [ ] Terrain: check the Terrain Tiles attribution wording for each source region.
- [ ] Shadows: measure the high preset's cascades on phones; fewer cascades or a shorter
      distance if slow.
- [ ] Shadows: bake the scenery's (trees, buildings) into each ground tile once (per sun
      step), and keep cascades for the aircraft and the nearest ground only. Fits the world
      tiles: a tile's shadow mask is made when it loads.
- [ ] World terrain: faint lines at the map terrain's chunk edges over the sea (skirts showing
      through); hosting the tiles (R2 behind the CDN) and baking more of the world. The ground
      can shift a little when a tile turns into its children (physics stands on the shown
      tile); a step of up to 2.7 m where Marshfield's own terrain meets the tiles.
- [ ] Plymouth (PYM) and Boston Logan (BOS) as maps: world tiles are baked 10 km around each
      (geodata: `pnpm world-terrain 41.909,-70.729 10` and `42.363,-71.006 10`, not in the bootstrap).
      Flying between them from Marshfield needs a wider worldReach (22 and 41 km away) and,
      for Boston, the physics floating origin.
- [ ] Fantasy map: floating mountains.
- [ ] El Salvador, possibly with my own drone footage as imagery.
- [ ] Global data, not only US: OurAirports (runways), ESA WorldCover (land cover and
      trees), Copernicus DEM (height), Overture Maps (buildings).
- [ ] Map workflow: how to build custom maps (Blender, glTF, height maps?), loaded from files
      into the `FieldMap` shape.
- [ ] Map editor (RACING.md, "Map editor"): map objects from a prop catalogue (tunnels,
      playgrounds, furniture, buildings) with collision boxes, turned boxes in the physics,
      an objects file per map; shares the track builder's selection, gizmos and undo.
- [ ] Indoor maps (RACING.md, "Indoor maps"): floor, walls and ceiling, own lights, the room
      as the flying area; whoop tracks first.
- [ ] Test field: more reference objects (buildings, hangar, windsock) once textures and
      models are in; measure each with the `performance` reports.

## Screen and settings
- [ ] Welcome screen: a "recommended radio controllers" link (affiliate, with its "we may earn a
      commission" note) once there is a page to link to. "How to set up your controller" opens
      Settings > Controls until there is a guide page.
- [ ] Fine-tune camera views per aircraft; check portrait and landscape.
- [ ] Graphics presets: add shadows, view distance, vegetation rings (TREES.md) and texture
      quality as they arrive.
- [ ] Drone OSD: check it in flight, on a phone in both orientations and with the sizes in the
      layout editor; compare with a real Betaflight OSD (sidebar marks, warning row, timer).
      Later: RSSI and the craft name, as Betaflight's default shows them, once there is a link
      quality to show; the same canvas in WebXR.
- [ ] Sound: a first version is in (core `sound.ts` levels, `web/src/audio/sound.ts` synthesises
      them; volume in Settings > General): motor tone from its propeller or rotor, wind from
      airspeed, a crash thud, the stall beep. Next: listen and tune on real devices; a piston
      engine's own sound (now the same tone as a motor); recorded samples per aircraft type;
      ground roll, gear and flaps; helicopter blade slap; sounds in menus.
- [ ] Multiple monitors, for professional simulator setups (in the desktop app if the browser
      can't).
- [ ] VR headsets (e.g. Quest 3), like Assetto Corsa's OpenVR support; WebXR in the browser.
- [ ] FPV goggles: split screen, stereoscopic or duplicated.

## Accounts and online
- [ ] Production deployment: Cloudflare Worker, D1 and the remote migrations.
- [ ] Accounts and profile sync across platforms (web, Google Play, Steam…), with OAuth and
      linking further accounts to one profile.
- [ ] Admin dashboards for the telemetry: frame rate and cost per view by device, GPU,
      preset and version; errors by code and version; controllers seen and saved; aircraft
      and assist levels flown. Behind a
      login, reading D1 (or an export of it).
- [ ] Multiplayer rooms, public and private: host one, join a private one, or join a random
      one.
- [ ] Multiplayer modes: free flight, infinite racing, co-op missions *(maybe)*. Races: see
      RACING.md, "Multiplayer" (server-held start time and results, gate crossings checked).
- [ ] In-game feedback.
- [ ] Developer debug screen.
- [ ] Admin app: statistics, default controller settings, player support, frame rate by
      device and preset (from `performance` events).

## Platforms
- [ ] Android and iOS with Capacitor. The hardware back button acts as Esc there too (the
      web game's back guard, `platform/backButton.ts`; Capacitor's `backButton` event).
- [ ] Desktop build (Electron or similar) and Steam. Check that WebXR (PC VR through
      SteamVR's OpenXR) works inside the chosen shell before committing to it.
- [ ] Quest 3 immersive VR (WebXR). First a small test: enter VR in Ground view, fly with a
      gamepad or a real radio (USB or Bluetooth in the Quest browser?), no UI, and measure
      frame rate (72–90 fps, drawn per eye). Then in-world UI (the DOM is not visible in
      immersive VR), headset cameras for Ground and Cockpit, no Chase view (motion sickness).
      Could ship as a web app in the Meta store.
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
- [ ] Guided calibration is a first pass: combined
  controllers and controller-only navigation are not designed. Where the full range
  step belongs is still undecided.
- [ ] Controller setup still needs: a controller-only navigation path, and Copy,
  Export and Import beyond placeholders.
- [ ] Controller setup: example bindings, devices and the "240 players" figure are
  placeholders. Press steps, up/down, one button per position and Easy too are
  planned features; do not treat their presence here as built.
- [ ] iPhone and Quest need their own welcome wording.
- [ ] Mode screen could be skipped while only Free flight is available.
- [ ] Disclose paid placement next to the radios link if it applies.
- [ ] Export screenshots or PDFs from the live design if needed.

## Geodata

### Next
- [ ] **POI detail tiers (Hero / High / Medium / Low) & streaming caps:** classify POIs by target
      fidelity so build time, bundle size, and runtime CDN streaming stay predictable:
      - *Hero*: auto-targets the sharpest native zoom available at the centre, custom/polygon
        high-detail footprint, full high-zoom streaming (`z15`–`z16`), rich features.
      - *High* (current default): auto-scaled imagery rings + `z14`/`z15` streaming detail zone.
      - *Medium / Low*: compact baked base with lower streaming zoom cap (`z13`–`z14`) to control
        bandwidth/storage costs (with optional higher-zoom streaming unlocked for supporter/paid
        tiers later).
- [ ] **Non-rectangular & tile-painted high-detail zones (`z15`–`z16+`):** extend `detailZones`
      beyond circles/squares so authors can draw polygons or paint specific `z15`/`z16` tiles in
      geodata (e.g., Logan Airport + downtown Boston skyline + harbor islands, without wasting tiles
      over open ocean or empty desert), stored as `detailPolygons` / `detailTiles` in `place.json`.
- [ ] **High-detail local terrain (1–3 m LiDAR / regional DEMs) for terrain-critical POIs:** allow
      select mountain strips, canyons, islands, and sloped bush airfields to build `terrain.bin`
      (and high-zoom terrain tiles) from USGS 3DEP 1 m LiDAR or regional high-res DEMs instead of
      only AWS Terrarium (~10–30 m), preserving crisp ridge lines and real runway slope.
- [ ] **Tree exclusion from buildings & streets (auto + manual):** coarse 10 m ESA WorldCover pixels
      can place trees inside buildings or on roads. Automatically exclude streamed/built trees
      overlapping building footprints (`FLWB` / `buildings.json`) and OSM road corridors (from the
      `transportation` layer already present in cached OpenFreeMap `z14` `.pbf` tiles), and add
      manual tree-exclusion polygon overrides per POI in `apps/geodata` for flagship airports.
- [ ] **Airport details Phase 3:** 3D taxiway designation signs (`A`, `N1`) & hold-short bars from
      `FLWA` `ref` labels, ramp/gate spawn selection from `FLWA` `gates[]`, and cockpit radio/VOR
      integration using the published `airportMeta.frequencies` and `airportMeta.navaids`.
- [ ] Retire or shrink POI `far.jpg` once world tile imagery covers 1–2.5 km cleanly: keep compact
      `pilot` (300 m) and `near` (1,000 m) stitched rings in `place.json` for 15–30 cm/px offline
      RC/runway detail in one draw call, and let `worldTerrain.ts` seamlessly texture everything
      beyond.
- [ ] Cross-airport tile streaming test: fly 10+ km between nearby POIs (e.g. KGHG ↔ KOWD / KPYM)
      to verify seamless terrain + imagery tile handoff, shared cache hits, and tile eviction.
- [ ] On-demand world tiles in prod (follow-up of the coarse world fallback, in DONE.md):
      replicate the write-through tile cache behind R2/CDN, review ODbL compliance or add a
      public-domain/CC-BY building source for prod bundling, and host the airport search index.
      Sync status could then also compare against the remote prod R2 `index.json`.
- [ ] Imagery coverage per airport: index which sources in `data/index.sqlite` cover each airport
      and at what resolution.
- [ ] Landmarks: populate the `landmarks` table via Wikidata SPARQL (US/world peaks, canyons,
      bridges, towers, dams, parks, with heights and lengths) and USGS GNIS for US place names.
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
  (`PLACE_SCHEMA` in `packages/core/src/place.ts` and `apps/geodata/src/place/manifest.ts`). Expect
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
- [ ] Manage POIs as first-class records (create, rename, inspect footprint on map, update,
      archive/delete) instead of raw timestamped download jobs.
- [ ] Edit and validate `sources` in `data/index.sqlite` from the admin UI (add sources, test
      endpoints, configure custom bounding boxes, record verification date and licence notes).
- [ ] Visual coverage map: show all existing POIs and their downloaded zoom levels/bboxes on the
      map so it's easy to see what airports already have imagery and at what resolution.
- [ ] One-click sync / publish to `f-light-simulator` (or trigger `@f-light/tools ground` / export
      a POI package directly into the simulator's expected path or R2 bucket).
- [ ] Support importing custom imagery (e.g. personal drone orthophotos such as El Salvador) into
      the same POI repository format with proper attribution metadata.
- [ ] Optional per-source `sample_bbox` overrides in `sources` for sub-regional or local sources
      beyond the built-in ISO region table.

### Bugs and checks
- [ ] Test remaining European/international WMS/WMTS sources to confirm magic-byte sniffing,
      blank-tile detection, and region bounds behave cleanly.
- [ ] *(maybe)* Split `public/index.html` JS/CSS into separate static files if the admin UI grows
      much further.
