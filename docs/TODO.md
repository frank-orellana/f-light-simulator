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
- [ ] In-game menu and Settings (docs/design/README.md): quick buttons with toasts, lessons
      using them, the selection screens' Back to flight / Resume / New flight
      (`ui/InGameMenu.vue`) and the redesigned Settings are in. The design no longer has a
      Paused panel: the Menu button (and Esc / B) opens the selection screens, which pause the
      sim and are also the way to the main menu: Free flight opens the aircraft/map screen, a
      lesson the lesson list, races and missions their own screens. Left: remove the Paused
      panel with its Leave flight / Exit lesson confirmation and Restart race / Exit race
      (Reset restarts; New with the same settings restarts too); give every selection screen
      Back to <flight|lesson|race|mission>
      (top right, cancels changes) and a bottom bar with Resume (primary when allowed) and
      New <flight|lesson|race|mission>, using the rules in the design README ("In flight and the
      selection screens"); flight mode stays reachable in the assists; the controller chip
      needs an "active input"; the choices listed in the design README under "Built
      differently from the mocks".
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
- [ ] Brakes for airplanes: today the wheels brake by themselves at idle in Easy and Trainer, and
      in Sport and Acro with full down elevator at idle (`airplane.ts`). Add a brake control
      (key, controller button, auxiliary channel) and/or auto-braking after landing in every level.
- [x] Turtle mode for drones (flip back over after a crash, as Betaflight does): easy and trainer
      flip a quad lying on its back or side on their own; a `turtle` switch does it with the
      sticks in any level (`quadcopter.ts` turtle). A hard crash still waits for the reset.

## Decide early
Cheap to allow for now, expensive to retrofit. Check these before building nearby code.
- **Renderer with any number of views.** Multiple monitors, VR and split-screen goggles all
  need several cameras or viewports. Started: camera rigs are separate (`render/cameras.ts`)
  and the radio screen is a second view.
- **OSD per aircraft category.** Elements and layouts may differ for airplanes and drones.
- **Accounts with linked logins.** One account, many logins (Google, Steam, Google Play…),
  so linking is built in, not bolted on.
- **Maps as data.** Terrain, spawn points, gates and mission triggers in a format that
  doesn't depend on the renderer, so maps can be made outside the code. Started: the test
  field is data in core `map.ts` (size, start, hills as a height function, trees). Race
  tracks and map objects are versioned JSON beside the map (RACING.md).
- **Terrain in parts (streaming).** Large maps load tiles near the aircraft and every
  camera, at lower detail far away. Started: real terrain per map in 512 m chunks of their
  own detail (TERRAIN.md). Next: POI packages (shipped or downloaded), a floating origin for
  the physics once flights pass about 50 km. See TERRAIN.md "Plan: fly anywhere".
- **Performance budget.** Old phones must stay playable. Follow ARCHITECTURE.md
  "Performance"; anything that trades looks for speed joins the graphics presets.
- **Vegetation by distance, one forest for all.** Trees get their level of detail from
  distance (models, impostors, nothing); presets only move the rings and thin the far
  forest. Every tree is solid on every device, and every tree near the camera or the
  aircraft is drawn, so the game is fair across devices. See TREES.md.
- **Engine-neutral content.** Models in glTF, maps and aircraft in JSON. No Babylon-only
  formats, so another renderer or engine can load the same content.
- **Physics tests as data.** Inputs and expected outputs in JSON files, so a port to
  another language (or to WebAssembly) can be checked against the same cases.
- **Core language.** Stay in TypeScript for now. Revisit (Rust or C++ to WebAssembly)
  when one is true: a console port is real, JSBSim becomes the main flight model, or the
  physics is too slow in JS. Until then, keep core small, pure and covered by the test data.
- **Controller-first menus.** Every screen usable with a gamepad alone (focus moves through
  buttons), as consoles, TVs and Steam Deck need; touch and mouse stay as extras.
- **Networking once.** Multiplayer rooms and the phone-as-controller both need pairing and
  a live connection; build one mechanism for both. Choose the room server with portability
  in mind (Durable Objects are Cloudflare-only).
- **Scaling.** Will the architecture scale? The sim runs on each device, so the load is
  rooms and sync, not physics. Measure before choosing.

## Bugs and checks
Known issues, to deal with later:
- [ ] Switch Pro controller (Windows 11, Bluetooth, 2026-12-11): in Firefox its sticks are not
      seen, only its buttons; Edge works. Find out what Firefox reports (axes count, mapping)
      and whether it needs its own layout. Over a USB cable Windows does not show it at all
      (not even in joy.cpl): it needs Steam's driver or Bluetooth; say so in the help.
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
- [ ] First-visit guess is High on every computer: weak laptops with sharp screens start slow
      until the step-down (20 s).
- [ ] Runway and taxiway paving: the 5 cm photo texture shimmers in the distance (mipmaps,
      or a coarser texture far away).
- [ ] Boundary haze wall: check it up close on a phone and on a computer.
- [ ] SB switch shows nothing in the raw channels over Bluetooth: Bluetooth HID may carry
      only 8 channels. Check over USB.
- [ ] Stall warning: tune the 0.85 on / 0.80 off thresholds in flight (it now beeps too);
      later a buffet before the stall.

## Flight and controls
- [ ] Component flight model: docs/FLIGHT_MODEL.md, steps 5–6 (1–4 done).
- [ ] OSD: rpm, battery volts, current and charge (`AircraftState.power`). Then battery
      capacity per aircraft and a flight-time setting (unlimited by default).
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
- [ ] Tree collision follow-up: wing panels between the tip and the fuselage have no
      contact point, so a trunk there passes through.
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
- [ ] Tourer follow-ups: dedicated wheel brake control (automatic idle braking in easy/trainer
      and down-elevator braking in sport/acro are now in `contacts.ts`/`airplane.ts`); a yoke and
      rudder pedals in the cabin, moving with the controls; turn coordinator, compass and
      a fuel gauge (fuel burn); flaps and surfaces moving on the 3D model; flaps for touch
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
      - prop wash wobble, ground effect, battery drain (with the realism setting), turtle mode;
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
      training telemetry events, and optional leaderboards / account sync.
- [P] Race mode: gates against the clock, one-way or circuits with laps (see [RACING.md](RACING.md)).
      Steps 1 and 2 are in: core `gates.ts` (shared with training), `race/` (track format, the
      runner, who fits which track), the first town track, and racing on screen (gates, HUD,
      results, the race menu), and step 3: sounds, the next-gate arrow, forgiving poles and
      bars, solid gates (off on Easy), personal bests, the best-lap ghost, telemetry, guide and
      ghost settings. Play it on a phone and a desktop and tune it. Step 4, the track builder
      (`apps/builder`, `pnpm --filter builder dev`): first slice and test fly in; next copy
      and paste, multi-select, grid snapping, a Marshfield track. Then the map editor, indoor maps
      and multiplayer races below.
- [ ] Race starts: one start slot by default, so a track needs only one grid place. A track
      may list several, set by its map designer; each pilot then gets one at random (the
      runner assigns by index now, `race/runner.ts`). No collisions between pilots: manage
      the visibility of other pilots instead (RACING.md, "Multiplayer").
- [x] Tips for first-time racers (race menu, loading screen or the results): tilt the drone
      camera up in the settings to fly faster (lower it to fly slower), acro is faster than
      angle or horizon, look at the next gate and not the aircraft, take wide turns into
      poles. Show one at a time; no string in code (all locales).
      Done: on the race results, one per race (`race.tips` in the locales, `ui/raceTips.ts`).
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
- [ ] Hide unreleased features (modes, aircraft, maps) in release builds; show them in dev.
- [ ] Welcome screen: a "recommended radio controllers" link (affiliate, with its "we may earn a
      commission" note) once there is a page to link to; "how to set up your controller" opens
      Settings > Controls until there is a guide page.
- [ ] Fine-tune camera views per aircraft; check portrait and landscape.
- [ ] Graphics presets: add shadows, view distance, vegetation rings (TREES.md) and texture
      quality as they arrive.
- [ ] OSD for airplanes: throttle lever, pedals, yoke, stick or wheel.
- [ ] OSD for drones: Betaflight-like, with horizon and crosshair.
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
- [ ] Android and iOS with Capacitor.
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
- [ ] "Don't show this again" is not saved.
- [ ] iPhone and Quest need their own welcome wording.
- [ ] Mode screen could be skipped while only Free flight is available.
- [ ] Disclose paid placement next to the radios link if it applies.
- [ ] Export screenshots or PDFs from the live design if needed.

## Geodata

### Next
- [x] Make `apps/web` load `place.json` (starting with KGHG) so the sim and geodata share one real
      format (`packages/core/src/place.ts`), replacing hard-coded map definitions over time.
- [x] Add Vite dev proxy from `apps/web` (`/places-dev/*` / `/places/*`) to `apps/geodata` + an
      intuitive **Build Place** workflow and button in geodata's UI (draft → live test in sim
      without hand-copying files, plus Sync to app for bundled airports).
- [x] Add procedural runway overlays in `apps/web` driven by `place.json`'s `runways` array
      (crisp asphalt/concrete texture, markings, numbers, thresholds) rendered over the flattened
      terrain rather than baked into aerial imagery.
- [x] Add `places/index.json` catalog merge in `apps/web` (bundled + remote override when
      `remote.version > bundled.version`, cached locally with LRU eviction) and enforce the
      licence gate in `apps/geodata` (filter out non-recommended sources by default, keeping them
      available via toggle for reference/future licensing; block non-commercial/unverified sources
      from bundling or publishing).
- [x] Stream imagery on world terrain tiles (two-tier ground, Web Mercator `z/x/y` tiles): add
      UVs and `tiles/imagery/<z>/<x>/<y>.jpg` streaming (with parent-tile fallback and Cache API /
      LRU reuse) to `apps/web/src/render/worldTerrain.ts` (plus `worldBase` blending beneath
      `groundMaterial.ts` so the 2.5–7.2 km band is textured seamlessly), and bake matching
      `z9–z13` (512 px from `z+1`) imagery tiles in `apps/geodata` from open regional orthophotos
      (MassGIS, US NAIP, etc.) with global EOX Sentinel-2 cloudless 2016 (CC BY 4.0) fallback.
- [ ] Retire or shrink POI `far.jpg` once world tile imagery covers 1–2.5 km cleanly: keep compact
      `pilot` (300 m) and `near` (1,000 m) stitched rings in `place.json` for 15–30 cm/px offline
      RC/runway detail in one draw call, and let `worldTerrain.ts` seamlessly texture everything
      beyond.
- [ ] Cross-airport tile streaming test: fly 10+ km between nearby POIs (e.g. KGHG ↔ KOWD / KPYM)
      to verify seamless terrain + imagery tile handoff, shared cache hits, and tile eviction.
- [x] Distant trees on the shared `worldTiles` `z/x/y` grid (`packages/core/src/worldTrees.ts`
      `FLWT` v1 `z14` tiles with normalized tile coordinates and per-tile local origins for
      float32 precision under floating origin; baked in `apps/geodata` via `world-trees` /
      `build-place --world`, streamed in `apps/web/src/render/worldTrees.ts` as single-draw-call
      impostors per tile). Global 10 m trees & water now work everywhere via ESA WorldCover 2021
      AWS S3 COG Range reader (`apps/geodata/src/place/esaWorldCover.ts`, CC BY 4.0) alongside
      Massachusetts 1 m C-CAP.
- [x] Shipped / sync status tracking in geodata: compares each built place in `data/places/`
      against the bundled copy in `apps/web/public/places/` (version, builder version, file
      hashes, and `index.json`), surfacing `Bundled ✓`, `Needs sync`, or `Draft only` on map
      tooltips and the POI detail panel. *(Later: also compare against remote prod R2 `index.json`
      once prod hosting exists.)*
- [x] Batch rebuild & sync-all in geodata: **Built Places** panel (`Rebuild outdated (N)`,
      `Rebuild all`, `Sync needed / Sync all`, Stop button, auto-sync shippable toggle, live
      progress bar + log) and CLI `pnpm --filter geodata rebuild-places [--outdated] [--world]
      [--sync]` (`apps/geodata/src/rebuildPlaces.ts`).
- [x] Airport lookup for all airports (Phase 1): `StartMenu.vue` searches supported/bundled/online
      POIs (`filterPlaces`) and worldwide OurAirports + FAA NASR airports (`PLACES_BASE_URL/airports`),
      spawning immediately on procedural runways via `fieldMapFromAirport()` + streamed world tiles
      when no built POI package exists; geodata also supports building worldwide airports via
      OurAirports `runways.csv` + US NAIP / EOX Sentinel-2 defaults.
- [x] Global coarse world fallback (`z3` bundled + `z6` server) & dynamic on-demand tile baking:
      `worldTerrain.ts` keeps `WORLD_TILES.minZoom = 9` and synthesizes missing `z9` terrain chunks
      (`sampleSubChunk`) and cropped imagery UVs from `COARSE_ZOOMS = [6, 3]`; `pnpm --filter geodata
      world-global` bakes global `z3` (~1.2 MB bundled in `apps/web/public/tiles/`) and `z6` (4,096
      tiles for server/R2). On cache miss in dev (`apps/geodata/src/place/onDemandTiles.ts`),
      `/places/tiles/{terrain,imagery,trees,buildings}/` dynamically bakes and caches `z9–z13`
      terrain (AWS Terrarium), `z9–z13` imagery (MassGIS / US NAIP / EOX Sentinel-2), `z14` trees
      (ESA WorldCover 10 m), and `z14` 3D buildings (`FLWB` v1 from OpenFreeMap MVT with real
      heights, streamed in `apps/web/src/render/worldBuildings.ts`) on the fly for any airport on
      Earth. *(Next: replicate this write-through tile cache in prod behind R2/CDN, review ODbL
      compliance or add a public-domain/CC-BY building source for prod bundling, and host the
      airport search index.)*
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
