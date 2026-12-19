# To do: Bugs and checks

Part of the to-do list: legend and the other areas in [TODO.md](../TODO.md). Decisions to keep to: [DECISIONS.md](../DECISIONS.md), section Rendering and performance. Finished items go to [DONE.md](../others/DONE.md).

Known issues, to deal with later:
- [ ] Quest 3 (2D browser, tested on main 2026-12-09): its own controllers are not gamepads
      outside WebXR; a RadioMaster Pocket (ExpressELRS) works. High: 44-45 fps, RC view 27.
      Medium: 72 fps (the display's cap), RC view 53. Probably mostly the radio screen's
      video, fixed on 2026-12-15 (DONE.md). See TREES.md, Steps 1 and 2.
      RC view measured again on 2026-12-15: Quest 3 High 64, Medium 90 (its cap). Budget phone
      (PowerVR, 7 to 14 before) Low 24, Medium 17.
- [ ] Selection screen: the model takes 15 s to show on the BV and kPad phones, 8 s on the S21
      Ultra, before a map is even chosen; and changing the map loads the model again
      (2026-12-17, Frank).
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
              BV4900 Pro: the menu came only after 16 s, its preview model loaded at 16.2 s
              (4.2 s, 2.6 of it compiling), but the aircraft never showed in the next 90 s
              (`.stage .drag` absent). Look at it first: the shared 3D view (`ui/turntable.ts`)
              may not come back onto the page after the off-page preload on that phone.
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
      - [ ] Fix `resolveUrlPath` (`apps/web/src/platform/places.ts`) corrupting `https://` URLs
        (stripping `//` to `/`) and root-relative bases (stripping leading `/`), with unit tests.
      - [ ] Fix Windows `renderReload` HMR plugin (`apps/web/vite.config.ts`) path comparison
        (`fileURLToPath` backslashes vs Vite forward slashes).
      - [ ] Handle `Error: WebGL not supported` gracefully in `apps/web/src/ui/AircraftPreview.vue`
        (stop re-throwing and stop 30 s `load_stuck` timer when WebGL is unavailable) and
        `apps/web/src/App.vue` (`startRendering()`).
      - [ ] Fix stale GLB `loadModel` race in `apps/web/src/render/scene.ts` (`loads++` for
        non-GLB aircraft such as helicopters/Kestrel; check `scene.isDisposed` after `await` in
        `scene.ts` and `modelLoad.ts`) and call `field?.dispose()` + cancel `ahead` in
        `scene.stop()`.
      - [ ] Add timeout / context-loss exit to `while (lookup && !lookup.isReady())` in
        `apps/web/src/render/preview.ts` `dispose()`.
      - [ ] Guard concurrent async flows in `apps/web/src/App.vue`: request token for
        `fly()`/`startFlight()`/`useMap()`, serialize `applyGraphics()`, re-entrancy guard on
        `startVr()`, and avoid destroying the active XR canvas on `vrGraphics` antialias mismatch.
      - [ ] Catch `new AudioContext()` failures and `ctx.resume()`/`suspend()` rejections in
        `apps/web/src/audio/sound.ts`, and add `dispose()`.
      - [ ] Fix `apps/web/src/render/worldTrees.ts` scenery-detail switch disposing
        `template.material` while tiles without ground still reference it, queue
        `worldTrees`/`worldBuildings` rebuilds through `buildQueue.ts`, and add
        `buildQueue.clear()` on map switch / `stop()`.
      - [ ] Fix resource leaks & missing cleanup: `trim` material leak on quad switch (`scene.ts`),
        `wing` material leak on drone/heli preview (`preview.ts`), tree textures leaked when
        `field.dispose()` fires mid-`loadTrees()` or on 0-tree maps (`field.ts`/`vegetation.ts`),
        `WebXRDefaultExperience` leak if `enterXRAsync` rejects (`xr.ts`), `telemetry.ts`
        `clearInterval` when disabled, `App.vue` unmount cleanup
        (`click`/`visibilitychange`/`keydown` listeners and timers), `StartMenu.vue`
        `searchTimer` cleanup, and `AccountPanel.vue` stale async checks + deferred
        `URL.revokeObjectURL`.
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
      - [ ] Avoid idle per-frame `raw.value = []` Vue reactivity churn in
        `apps/web/src/input/gamepad.ts` (and trim per-frame array/Set allocations in
        `gamepad.ts`/`sources.ts`).
      - [ ] Fix `apps/web/src/ui/osd/OsdRadioScreen.vue` live-string `:key` churn (`:key="i"`),
        split live `raw.value` reads out of `<select>` templates in
        `ControllerDialog.vue`/`LiveControls.vue`/`AuxControls.vue`, gate `OsdDrone.vue` RAF on
        pause/`fpsLimit`, skip `JSON.stringify` in `xrPanels.ts` when throttled/hidden, and avoid
        per-frame `plane.getDescendants()` rescans in `training.ts` when a callout has no matching
        mesh.
- [ ] **Core physics & runners (`packages/core`):**
      - [ ] Fix `FlightSession.restart()` (`packages/core/src/session.ts`) ignoring
        `state.inWater` and `worldSea` when `restartInPlace` is enabled on streamed maps.
      - [ ] Eliminate 240 Hz hot-path allocations in `ComponentAirplane.step()`
        (`this.spec.mixer ?? {}`) and `fieldWorld().touchAt()` (`normalize([-dx, 1, -dz])`).
      - [ ] Eliminate remaining 240 Hz allocations in `Quadcopter.step()`
        (`packages/core/src/quadcopter.ts`) and `Helicopter.step()`
        (`packages/core/src/helicopter.ts`).
      - [ ] Clear stale state on `FlightModel.reset()`: quad turtle-mode flags/timers & airborne
        `power.rpm` (`quadcopter.ts`), heli `loads`/`tailLoads` (`helicopter.ts`), and
        `this.touch.known`/`force` (`contacts.ts` across all three models).
      - [ ] Guard `Helicopter.step()` NaN/sign-flip edge cases (`blowback` near `mu = sqrt(2)` and
        `maxDrive() <= 0` at high altitude/overspeed).
      - [ ] Fix `RaceRunner` clobbering `p.next = 0` with `1` on circuit finish
        (`packages/core/src/race/runner.ts`) and `TrainingRunner` double-counting progress on
        sequential `all` goal transitions (`packages/core/src/training.ts`).
      - [ ] Add minor edge-case guards & clean dead code in `packages/core` (`normalizeQuat`
        zero-length guard in `math.ts`, `Number.isFinite(r.age)` in `telemetry.ts`, `kind` bounds
        in `worldTrees.ts`, `InputArbiter.reset()` clearing `moved`/`active`, unused `clip` in
        `telemetry.ts` and `browserMatches` in `controllers/match.ts`).
- [ ] **Server validation, auth & database hygiene (`apps/server`):**
      - [ ] Tighten `PUT /v1/profile` (`apps/server/src/routes/profile.ts`,
        `packages/core/src/profile.ts`): drop unknown fields, guard `null` entries in
        `controllers`/`mappings`, bound `updatedAt` to safe integers / clock skew, and fix
        `d1ProfileStore.save()` `INSERT OR IGNORE` FK handling
        (`apps/server/src/d1/profileStore.ts`).
      - [ ] Harden Steam OpenID (`apps/server/src/steamPlugin.ts`): bind `openid.return_to` to
        exact callback + `state`, reject `/\` in `safeCallbackUrl`, and add fetch timeouts +
        error handling.
      - [ ] Prune expired `session` and `verification` rows in the daily cron
        (`apps/server/src/index.ts`), add missing D1 indexes (`events(type, id)`, `LOWER(email)`,
        `session(expiresAt)`, `verification(expiresAt)`), and cap per-user `user_installs`.
      - [ ] Fix remaining route/store edge cases & test gaps (`account.ts` 413 JSON `onError` /
        malformed JSON 400 / `Origin` checks, `events.ts` rate-limit before `countSkipped`,
        `controllers.ts` atomic deletes, `d1/authStore.ts` N+1 joins, tests for
        handle/identity/password/OTP/cron).
- [ ] **Checks, dev tools, single-format rule & docs hygiene:**
      - [ ] Include `@f-light/desktop` (with `tsconfig.json` & `build`) and
        `apps/web/e2e/profileSync.test.ts` (avoiding full Babylon dep re-optimization in Vite SSR)
        in `pnpm check`, and expand `tsconfig` coverage to scripts and test folders.
      - [ ] Harden dev servers: `apps/tools/console/server/standalone.ts` (`distDir + sep`,
        `decodeURIComponent` try/catch, stream `error` handler, await `server.close()` in
        `restartSelf`), `devices.ts`/`guard.ts` try/catch on malformed `Cookie`/`Host`,
        `processManager.ts` overlapping `refreshHealth()` + `readBody` destroy/encoding,
        `apps/tools/controller/vite.config.ts` `allowDevice` on `/api`, `apps/tools/geodata`
        child-process cleanup in `shutdown()`/`dev.ts`, `start.bat` away from `node --watch`,
        non-airport rebuild/sync handling, `App.vue` SSE/interval unmount cleanup,
        `asset-pipeline/models/build.ts` temp dir cleanup + `brand/check.ts` covering
        desktop/android.
      - [ ] Align config/i18n/docs drift: `dev-console.json` CLI args (`bench`, `prof`,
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
