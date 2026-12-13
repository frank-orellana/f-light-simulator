# Done

Finished items, moved here from [TODO.md](../TODO.md) and kept in its section order.

## Flight simulator
- [x] Whoop 75 fitted to the user's own whoop's blackbox; Blender model like theirs (4 mm ducts);
      FPV camera angle per aircraft, with the front ducts in view as on the real one.
- [x] Translations
- [x] Touch controls
- [x] Screen on screen: the radio screen shows the onboard camera in the Ground view.
- [x] On-screen sticks show the controls from any source; stick mode per pilot.
- [x] Graphics presets (low, medium, high) with a first-visit guess and automatic step-down.
- [x] Frame-rate telemetry (`performance` events).
- [x] Test field: 1 km perimeter, trees, hills beyond, distance from the start in the OSD.
- [x] Perimeter: 60 s countdown to fly back inside (30 s out of sight from the ground view),
      then the aircraft is reset. Chase and cockpit views fly as far as the world terrain is
      baked.
- [x] Stall warning on the OSD.
- [x] Saved controllers: copy as text, paste, use for another controller, delete.
- [x] Tourer: cabin with live instruments, 160 hp piston engine, flaps (F/G keys).
- [x] Assist levels (easy, trainer, sport, acro) for quads and airplanes, picked on the start
      screen or by a flight mode switch once moved; shown on the OSD.
- [x] Whoop 75: the first drone, flown through its FPV camera.
- [x] Controller icon (top right): set up, not set up, none.
- [x] Fast forward 1×, 2×, 4×; telemetry per view with the version each device ran.
- [x] Trees are solid (the share drawn at the scenery detail); controllers named by model,
      setup copied from another controller in the controller dialog.
- [x] Drones stuck in walls or the ground (2026-12-13). Reproduced headless, flying drones
      into gates and the town's structures: thin gate parts trapped 5" racers (a post between
      their contact points, points pushed out of opposite sides, a post's top under its beam),
      and a drone on its side sank into the ground. Fixed in core: a point leaves by the face
      it came in by, never into another solid; hard points ten times stiffer; a centre point
      on quads (FLIGHT_MODEL.md, Contacts).

## Trees and vegetation
- [x] Tree draw-call readout: `?debug=1` shows draw calls, instances and triangles per pass
      (`render/treeStats.ts`).
- [x] Cheap wins: a tree view distance on High too, with a fade; trunks to 800 m; shadows
      from near trees only; the radio screen draws near trees only. See TREES.md, Step 2.
- [x] Fair trees: every tree solid on every device; full density near the camera and the
      aircraft, thinning only far away.
- [x] Tree models in tiles × levels of detail, with floating-origin safe shaders (for the
      models; `render/vegetation.ts`).
- [x] First tree model, an oak, end to end (TREES.md Step 3).

## Aircraft and modes
- [x] Racer 5 (five-inch, 4S): a second QuadSpec on the same model; open props, built by
      tools/models/racer.py.
- [x] Training pursuit: moving 3D orb along a Catmull-Rom spline with adaptive pacing, halo
      progress ring, and ribbon trail (`packages/core/src/training.ts`, `render/training.ts`),
      integrated into `rc-plane-turns`, `fpv-drone-forward`, and `rc-heli-forward`.

## Decide early
- [x] **Input sources as a list.** `input/sources.ts`.
- [x] **More than four controls.** `Controls.aux` (collective, flaps, gear, flight mode, arm).
- [x] **Assist modes as a layer.** Core `assist.ts` (easy, trainer, sport, acro), flown by a
      quad's flight controller (`quadcopter.ts`) and an airplane's stabiliser (`stabiliser.ts`).
- [x] **Terrain in parts (streaming), part done.** Floating origin for the renderer, world
      tiles on a global grid streamed around the camera, physics on them (TERRAIN.md).
- [x] **Game rules outside the UI.** Core `session.ts` (`FlightSession`) owns the clock, the
      field and the crash and perimeter resets. New rules (missions, races) go there or beside
      it, never in Vue. Each UI only shows state and sends commands.

## Geodata
- [x] Made `data/index.sqlite` (`sources` table + `usable_imagery`/`needs_work` views) the single
      runtime source of truth, removed duplicate `catalog/imagery_sources*` CSV/schema files,
      verified licences for FAA NASR, MassGIS 2023/2025, Colorado, AWS Terrain Tiles, Poland GUGiK,
      NRW DOP, Ontario OGL, and NSW Spatial Services, verified MassGIS 2025 live up to z20, and
      renamed `data/tiles/README_FOR_CLAUDE_CODE.md` to `data/tiles/README.md`.
- [x] Merged `data/tile-fetcher` and `geodata` into one TypeScript project: unified
      `data/index.sqlite` syncing tile download jobs into `assets`, OurAirports global search
      enriched with FAA NASR runways in the Web UI, and no-op `index.json` diff avoidance.
- [x] FAA NASR 28-day cycle indexer (`pnpm airports`) and R*Tree CLI search (`pnpm places`).
- [x] Zero-extra-dependency local Node server + Leaflet UI for airport search, source coverage
      probing, tile-grid footprint selection, size estimation, and resumable tile downloads with
      `manifest.json`, `tiles.jsonl`, `missing.jsonl`, and `ATTRIBUTION.txt`.
- [x] Dynamic port fallback when `8787` is already in use, plus `start.bat` (`--open`) opening the
      actual bound port.
- [x] Image magic-byte sniffing (`sniffImageType`) so sources returning `application/octet-stream`
      (like MassGIS ArcGIS tiles) preview, probe, estimate, and download properly.
- [x] Blank solid-color JPEG detection (`isBlankTile` via scan-data entropy) so out-of-coverage
      WMS white tiles aren't misreported as imagery.
- [x] Region bounding-box geofencing across probes, tile previews (with Leaflet `bounds`),
      estimates, and downloads, plus optional `sample_bbox` override support.
- [x] Hover tooltips across controls, labels, policy/coverage badges, and job stats.
- [x] Automatic live reload (`node --watch` + `/api/live` SSE) for `src/server.ts`,
      `public/index.html`, and `data/index.sqlite` without opening duplicate browser tabs.
