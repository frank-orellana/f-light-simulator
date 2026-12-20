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
      - [ ] Local tool servers (geodata listens on 0.0.0.0; controller and track builder too): a
        web page open on this PC can POST text/plain JSON to them (no CORS preflight), and a
        rebinding domain can pass as same-origin. Check that web-dev-dashboard's `allowDevice`
        refuses a write whose Origin is not the server's own, and a Host that is not localhost,
        an IP or a one-word machine name. The guard is in the web-dev-dashboard repository.
      - [ ] No content security policy on the hosted web game or the Android app (the desktop
        app has one, policy.cjs). Add one as a header where the game is hosted, and in
        `apps/web/index.html` for Capacitor; run the smoke test and `pnpm shot` after.
      - [ ] Server: `DEV_WRITES=1` on a deployed Worker would open controller writes and sign
        sessions with the public dev secret in index.ts. Refuse it when `AUTH_BASE_URL` is
        https (a pure helper with a test, called from index.ts).
      - [ ] `POST /v1/account/install` links any install ID to the signed-in account, so someone
        who learns another player's install ID can attach it to theirs. Decide whether an install
        already linked to another account is refused.
      - [ ] API responses without `X-Content-Type-Options: nosniff` (controller model images
        above all); `hono/secure-headers` on /v1/* with a server test.
      - [ ] CI: pin `pnpm/action-setup` (and the actions/* ones) to commit SHAs, and add
        Dependabot for GitHub Actions and npm so the pins get updated.
      - [ ] Frank, GitHub settings: the repository is public, so turn on secret scanning with
        push protection and Dependabot alerts (Settings > Code security). Secret scanning also
        covers the history, which this check did not read.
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
