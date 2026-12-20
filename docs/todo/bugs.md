# To do: Bugs and checks

Part of the to-do list: legend and the other areas in [TODO.md](../TODO.md). Decisions to keep to: [DECISIONS.md](../DECISIONS.md), section Rendering and performance. Finished items go to [DONE.md](../others/DONE.md).

Known issues, to deal with later:
- [ ] WebKit build 2413 (Playwright 1.66.1) fails the smoke test with a fatal `shader_compile`
      before the first frame; 2405 (1.66.0) passes. Does Safari show it too? Then raise the
      Playwright pin (DECISIONS.md, Tooling) (2026-12-19).
- [ ] Quest 3 (2D browser, tested on main 2026-12-09): its own controllers are not gamepads
      outside WebXR; a RadioMaster Pocket (ExpressELRS) works. High: 44-45 fps, RC view 27.
      Medium: 72 fps (the display's cap), RC view 53. Probably mostly the radio screen's
      video, fixed on 2026-12-15 (DONE.md). See TREES.md, Steps 1 and 2.
      RC view measured again on 2026-12-15: Quest 3 High 64, Medium 90 (its cap). Budget phone
      (PowerVR, 7 to 14 before) Low 24, Medium 17.
- [ ] Selection screen: the model takes 15 s to show on the kPad phone, 8 s on the S21
      Ultra, before a map is even chosen; and changing the map loads the model again
      (2026-12-17, Frank).
- [ ] Security check, 2026-12-20 (Duet). Fixed in PR 72: Steam sign-in took an unsigned
      claimed_id, and a tab in callbackURL redirected off-site. Left for later:
      - [ ] Verify the controller, track builder and geodata servers enforce the dashboard
        guard on every write. The installed guard already rejects cross-host browser origins
        and checks Host before granting local access. Cover paired-device requests too,
        and preserve same-host calls between the dev server and API on different ports.
      - [ ] Check the hosted game response for a content security policy and add one
        where missing. Cover Capacitor in `apps/web/index.html` too. Use desktop policy.cjs
        as a reference and verify loading with the smoke test and `pnpm shot`.
      - [ ] Restrict `DEV_WRITES=1` to local development. It opens controller writes and
        falls back to a public signing secret when `AUTH_SECRET` is absent. Test that a
        deployed Worker refuses dev mode even with an unset `AUTH_BASE_URL`.
      - [ ] Decide how `POST /v1/account/install` should handle shared devices. The same
        telemetry install ID can belong to multiple accounts. Check what a link exposes
        and whether linking needs proof of possession before changing that behavior.
      - [ ] API responses without `X-Content-Type-Options: nosniff` (controller model images
        above all); `hono/secure-headers` on /v1/* with a server test.
      - [ ] CI: pin `pnpm/action-setup` (and the actions/* ones) to commit SHAs, and add
        Dependabot for GitHub Actions and npm so the pins get updated.
      - [ ] Enable Dependabot alerts in GitHub repository security settings.
- [ ] Dev server, dev only:
      - [ ] Right after Vite re-optimises the Babylon dependencies, the first load can fail a
        shader (served HTML). A reload fixes it. Restart `pnpm dev` after a new Babylon import.
- [ ] Performance, found with `pnpm bench` (PERFORMANCE.md):
      - [ ] A cross-country flight in `pnpm bench` with the streamed world, from tiles kept on disk: it
        leaves that world out, so it missed the stutter of December 2026 (PERFORMANCE.md). Count the
        frames over 50 and 100 ms and the tiles asked for while standing still (should be 0).
      - [ ] **Loading** (PERFORMANCE.md, Loading). The aircraft come first since 2026-12-15; the
        scenery still holds the script for seconds, and Fly waits for it on slow phones:
            - [ ] Look at `pnpm stats --remote` after a release: are the aircraft quicker on phones?
            - [ ] Phones, 2026-12-17, dev server, first load (`?debug=1`): kPad, the aircraft
              shows 5.8 s after opening (was about 15), S21 Ultra 5.8 s (preview model 0.4 s).
            - [ ] The map's ground and buildings in pieces too (`buildField`: one task of 2 s with
              the CPU 4× slower; the trees are done): `terrainMeshes` first.
            - [ ] Smaller tree pictures: `billboards.png` is 2.7 MB; KTX2, below.
      - [ ] The woods on Medium and High, slow on nearly every device (Quest 3 46 fps, HP Pavilion
        30, S21 Ultra on High 10-15): on Medium, most of it is the near trees' leaf clusters.
        The most important one for VR.
      - [ ] The first preset on slow phones: the browser tells the memory only over HTTPS, and
        Firefox never, so an 8-core budget phone starts on Medium (4 to 18 fps) and takes about
        25 s to go down to Low (`guessPreset`, `checkFrameRate`).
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
- [ ] Check with a free camera from outside the flying area that window bands and roofs no
      longer show through the boundary wall (fixed 2026-12-16, DONE.md).
- [ ] Boundary haze wall: check it up close on a phone and on a computer.
- [ ] Stall warning: tune the 0.85 on / 0.80 off thresholds in flight (it now beeps, and the
      wing buffets from 0.9: heard, and shaking the views on board).

## Housekeeping (2026-12-19 audit)

- [ ] **Web runtime reliability & leaks:**
      - [ ] Fix stale GLB `loadModel` race in `apps/web/src/render/scene.ts` (`loads++` for
        non-GLB aircraft such as helicopters/Kestrel; check `scene.isDisposed` after `await` in
        `scene.ts` and `modelLoad.ts`) and call `field?.dispose()` + cancel `ahead` in
        `scene.stop()`.
      - [ ] Add timeout / context-loss exit to `while (lookup && !lookup.isReady())` in
        `apps/web/src/render/preview.ts` `dispose()`.
      - [ ] Guard concurrent async flows in `apps/web/src/App.vue`: request token for
        `fly()`/`startFlight()`/`useMap()`, serialize `applyGraphics()`, re-entrancy guard on
        `startVr()`, and avoid destroying the active XR canvas on `vrGraphics` antialias mismatch.
      - [ ] Fix `apps/web/src/render/worldTrees.ts` scenery-detail switch disposing
        `template.material` while tiles without ground still reference it, queue
        `worldTrees`/`worldBuildings` rebuilds through `buildQueue.ts`, and add
        `buildQueue.clear()` on map switch / `stop()`.
      - [ ] Fix resource leaks & missing cleanup: `trim` material leak on quad switch (`scene.ts`),
        `wing` material leak on drone/heli preview (`preview.ts`), tree textures leaked when
        `field.dispose()` fires mid-`loadTrees()` or on 0-tree maps (`field.ts`/`vegetation.ts`),
        and `WebXRDefaultExperience` leak if `enterXRAsync` rejects (`xr.ts`).
      - [ ] Fix `apps/web/src/render/cabin.ts` turn coordinator using wall clock and updating
        while paused, and skip building/updating hidden airplane controls in heli cabin.
      - [ ] Add `reportError` on silent load/VR failures (`places.ts`, `scene.ts`, `preview.ts`,
        `field.ts`, `worldTrees.ts`, `App.vue` `startVr`).
- [ ] **Frame pacing, GC pressure & Vue churn:**
      - [ ] Short-circuit `canvas.getBoundingClientRect()` in `apps/web/src/render/radioScreen.ts`
        when `screen` is null, and freeze `screenMaterial`.
      - [ ] Eliminate per-frame `Vector3`/`Quaternion`/object allocations in
        `apps/web/src/render/cameras.ts`, `scene.ts` (`screenPoint` `Vector3.Forward()`/`Up()`,
        VR `toEulerAngles()`), `sun.ts` (`direction.scale`), `sceneryShade.ts` (`this.sent`),
        `cabin.ts`, and cache `sun`/`sky` lights in `vegetation.ts` `TreeLook.bindForSubMesh`.
      - [ ] Freeze static `StandardMaterial`s in `worldTerrain.ts` (`worldGround`, per-tile
        `worldImg`), `vegetation.ts`, `cabin.ts`, `movingParts.ts`, `xrPanels.ts`, and
        `previewMarkers.ts`; avoid double-decoding and retaining non-overlapping
        `HTMLImageElement`s in `worldTerrain.ts`.
      - [ ] Avoid eager GPU/bundle costs in production: gate `previewMarkers` and
        `PoiPreviewHud.vue` behind `DEV`, and lazy-init `race.ts` visuals (`GlowLayer`) when a
        race starts.
      - [ ] Split live `raw.value` reads out of `<select>` templates in
        `ControllerDialog.vue`/`LiveControls.vue`/`AuxControls.vue`, gate `OsdDrone.vue` RAF on
        pause/`fpsLimit`, skip `JSON.stringify` in `xrPanels.ts` when throttled/hidden, and avoid
        per-frame `plane.getDescendants()` rescans in `training.ts` when a callout has no matching
        mesh.
- [ ] **Server validation, auth & database hygiene (`apps/server`):**
      - [ ] Fix `d1/authStore.ts` N+1 joins and expand server tests for
        handle/identity/password/OTP/cron.
- [ ] **Checks, dev tools, single-format rule & docs hygiene:**
      - [ ] Include `@f-light/desktop` (with `tsconfig.json` & `build`) and
        `apps/web/e2e/profileSync.test.ts` (avoiding full Babylon dep re-optimization in Vite SSR)
        in `pnpm check`, and expand `tsconfig` coverage to scripts and test folders.
      - [ ] Harden dev servers: `apps/tools/geodata`
        child-process cleanup in `shutdown()`/`dev.ts`, `start.bat` away from `node --watch`,
        non-airport rebuild/sync handling, `App.vue` SSE/interval unmount cleanup,
        `asset-pipeline/models/build.ts` temp dir cleanup + `brand/check.ts` covering
        desktop/android.
      - [ ] Align config/i18n/docs drift: `dev-dashboard.json` CLI args (`bench`, `prof`,
        `db:pull`, `models`, `controllers:sdl-names`, `desktop:smoke`, `bootstrap`),
        `docs/TOOLS.md` missing scripts, `geodata/package.json` Node engine `>=22.18` vs `>=24`,
        `vue-tsc`/`@types/node` manifest versions, `es.ts` `: typeof en` typing + wording fixes
        (`apps/web/src/i18n/locales/es.ts:455,1272`), hardcoded `'Pilot'` fallback
        (`platform/account.ts:79`), dead imports in `field.ts`, stale `schema 1` comments
        (`place.ts`, `POI_MANIFEST.md`).
      - [ ] Decide & clean up pre-launch legacy profile/settings/rates shims
        (`packages/core/src/profile.ts`, `settings.ts`, `rates.ts`,
        `apps/web/src/App.vue:786-799`) per `DECISIONS.md` ("One version of each file format
        until launch").
      - [ ] Maintainability refactors (gradual): break up `apps/web/src/App.vue` (1,996 lines)
        into composables and deduplicate `fetchRemoteCached`/`hasGroundFor`/building & leaf
        helpers across `world*.ts` and `field.ts`.

## Repository (Frank, on GitHub)

- [ ] Delete the 20 merged branches; GitHub refuses branch deletes from cloud tasks (2026-12-19).
      Every one has a merged PR and no commits that main lacks: asset-pipeline-and-tool-tests,
      core-wind-boxes-trees, docs/beta-decisions, docs/platform-differences, docs/todo-reorg,
      easy-todos-5, easy-todos-6, feat/telemetry-offline, feat/telemetry-runtime,
      firefox-controller-notice, fix/fps-overlay-can-be-turned-off, fix/openfreemap-empty-tiles,
      fix/profile-other-tab, geodata-trees-v2-landmarks-coverage, joystick-mouse-and-todos-4,
      medium-todos-1, sdl-controller-names, seed-joycon-elrs, sim-todos-batch-3,
      test/smoke-firefox-webkit. Keep perf/mesh-evaluation (13 commits never merged) until decided.
- [ ] Settings > General > "Automatically delete head branches", so merged PR branches go by
      themselves.

## Audit, 2026-12-20 (Duet): performance, security and good practices

Fixed in PR 76 (server only): `PUT /v1/profile` refuses another site's Origin like the
account writes; `GET /v1/account/export` and `/deletion` rate limited. Already listed above and not repeated here:
the 2026-12-19 housekeeping (leaks, per-frame garbage, App.vue races) and today's security check.
Left for later:

- [ ] **The N+1 joins** (server item above): `attachJoins` in `d1/authStore.ts` never runs.
      Better Auth hands joins to the adapter only with `advanced: { database: { joins: true } }`
      (off by default, and here); otherwise its own adapter factory fetches the joined rows,
      one query per row (better-auth 1.7.31, `handleFallbackJoin`). So today a session lookup
      costs two queries either way, and a list of N rows with a join costs N + 1. Turning the
      option on would need `attachJoins` batched first (one `IN` query per joined model, with
      `ROW_NUMBER()` for the per-parent limit: written and reverted in PR 76) and the server
      tests run with it. Small gain: few Better Auth calls list rows with a join. Decide.
- [ ] **Security:**
      - [ ] The hosted game's `_headers` (written by `apps/web/vite.config.ts`) sends only
        `Reporting-Endpoints`. With the CSP item above, add `X-Content-Type-Options: nosniff`,
        `Referrer-Policy: strict-origin-when-cross-origin` and `frame-ancestors` (or
        `X-Frame-Options`), unless the game is to be embedded elsewhere (itch.io?): Frank decides.
      - [ ] `POST /v1/events` counts an install's recent events, then inserts: batches sent at
        the same moment can pass the 300 per 10 minutes cap. Low risk behind the per-IP limit;
        an insert that counts in the same statement, or a D1 batch, would close it.
      - [ ] `GET /v1/health` is public and reads `skipped_events` from D1 on every call: a
        health probe hits the database and lists event types the server doesn't know. Answer
        `{ ok: true }` there and move the list to the admin reports (`app.ts`, after PR 74).
      - [ ] `GET /v1/controllers/shipped` reads the whole controller database on every public
        request, with no `Cache-Control`. A short public cache (a few minutes) or the Workers
        cache would spare D1; check `pnpm controllers:export` still gets fresh data.
      - [ ] The geodata server checks the dashboard guard on every request (`server.ts`, read
        2026-12-20), but has no test like the controller and track builder ones: `server.ts`
        starts on import, so the handler needs to move out of `main()` first.
      - [ ] `pnpm audit` (all workspaces, dev too) found nothing on 2026-12-20. The root
        `web-dev-dashboard` dependency is a GitHub tarball: the lockfile pins the commit, but
        `package.json` says `#main`, so a `pnpm update` takes whatever main is then.
- [ ] **Performance** (no GPU in the cloud task, so nothing drawn was measured):
      - [ ] Measured in Node on the cloud machine: one flight step takes 2.5 to 4 µs for every
        aircraft (0.010 to 0.016 ms of a 60 fps frame) and allocates at most about 20 bytes
        (about 5 KB a second, against about 160 KB a frame from Babylon, above). The physics
        is not where frames go; the drawing items above are. Nothing to do unless `pnpm prof`
        on a phone says otherwise.
      - [ ] `apps/web/src/render/field.ts`: `FADE` and the `fadeWithDistance` import are unused
        (the trees fade in `vegetation.ts`, with `BAND`). Dead code only, no effect on frames:
        remove both, or use `FADE` there (the "dead imports in field.ts" item above).
- [ ] **Good practices:**
      - [ ] No linter: only types and tests check the code. typescript-eslint with a few rules
        (`no-floating-promises`, `no-misused-promises`) would catch the kind of async races
        the 2026-12-19 housekeeping found in `App.vue` and the render code. Frank decides
        whether to add it, and whether CI fails on it.
      - [ ] The flight step's "allocates nothing" goal (FLIGHT_MODEL.md, Goals) has no check;
        heap counts are too noisy for CI. An opt-in script beside `pnpm bench` could report
        bytes per step per aircraft, as measured above.
