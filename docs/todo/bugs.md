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
- [ ] Security check, 2026-12-20 (Duet). Fixed in PR 72: Steam sign-in took an unsigned
      claimed_id, and a tab in callbackURL redirected off-site. Left for later:
      - [ ] Decide how `POST /v1/account/install` should handle shared devices. The same
        telemetry install ID can belong to multiple accounts. Check what a link exposes
        and whether linking needs proof of possession before changing that behavior.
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
              Frank's note of 2026-12-17 (15 s on the kPad, 8 s on the S21 Ultra on the selection
              screen) is this item; changing the map no longer loads the model again (done file).
            - [ ] The map's ground and buildings in pieces too (`buildField`: one task of 2 s with
              the CPU 4× slower; the trees are done). Since 2026-12-23 1.9 s on the Blackview, was 4.3.
            - [ ] Smaller tree pictures: `billboards.png` is 2.7 MB; KTX2, below.
      - [ ] The woods on Medium and High, slow on nearly every device (Quest 3 46 fps, but 90 and 76 on 2026-12-23, not in VR; HP Pavilion
        30, S21 Ultra on High 10-15): on Medium, most of it is the near trees' leaf clusters.
        The most important one for VR.
      - [ ] S21 Ultra, Firefox, High: slower since 2026-12-15 (chase 55, then 46 fps), not from
        heat. The trees drawn near to far? Try without `setRenderingOrder` (`scene.ts`).
      - [ ] Draw calls: a tile of houses is three meshes (walls, gables, slopes). As one it would
        be a third of the calls, in the view and in the shadow maps.
      - [ ] Texture memory: 150 MB on Low, 280 on High. The ground photos, the world's base
        picture and the trees' are over 100 of them; as KTX2 about a quarter or less.
      - [ ] Garbage: about 70-110 KB a frame on High standing still, 170 in flight (2026-12-25, the trees in batches; it was 90-120
        and 215). Every collection is a stutter in VR.
      - [ ] A VR scene in the benchmark: two eyes, perhaps with an emulated headset (Meta's
        Immersive Web Emulator) in headless Chromium.
- [ ] Check with a free camera from outside the flying area that window bands and roofs no
      longer show through the boundary wall (fixed 2026-12-16, DONE.md).
- [ ] Boundary haze wall: check it up close on a phone and on a computer.
- [ ] Stall warning: tune the 0.85 on / 0.80 off thresholds in flight (it now beeps, and the
      wing buffets from 0.9: heard, and shaking the views on board).

## Housekeeping (2026-12-19 audit)

- [ ] **Frame pacing, GC pressure & Vue churn:**
      - [ ] Eliminate per-frame `Vector3`/`Quaternion`/object allocations in
        `apps/web/src/render/cameras.ts`, and cache `sun`/`sky` lights in `vegetation.ts`
        `TreeLook.bindForSubMesh` (scene, sun, scenery shade and cabin: done 2026-12-23).
      - [ ] Freeze static `StandardMaterial`s in `vegetation.ts` and `xrPanels.ts`. In
        `worldTerrain.ts` the photo tiles at the local ground's edge are still decoded twice: an
        image for its canvas and a texture for their own mesh (the rest: done 2026-12-23).
      - [ ] Avoid eager GPU costs in production: lazy-init `race.ts` visuals (`GlowLayer`) when a
        race starts (the preview markers and HUD are dev-only since 2026-12-23).
      - [ ] Split live `raw.value` reads out of `<select>` templates in
        `ControllerDialog.vue`/`LiveControls.vue`/`AuxControls.vue`, gate `OsdDrone.vue` RAF on
        pause/`fpsLimit`. (`xrPanels.ts` and `training.ts`: done 2026-12-24.)
- [ ] **Server validation, auth & database hygiene (`apps/server`):**
      - [ ] Expand server tests for handle/identity/password/OTP/cron. (The N+1 joins in
        `d1/authStore.ts`: see "The N+1 joins" in the 2026-12-20 audit below.)
- [ ] **Checks, dev tools, single-format rule & docs hygiene:**
      - [ ] Left of the config and docs drift (the rest: done file, 2026-12-23): dead code in
        `field.ts` (`FADE` and the `fadeWithDistance` import are unused; the trees fade in
        `vegetation.ts`, with `BAND`).
      - [ ] Decide & clean up pre-launch legacy profile/settings/rates shims
        (`packages/core/src/profile.ts`, `settings.ts`, `rates.ts`,
        `apps/web/src/App.vue:786-799`) per `DECISIONS.md` ("One version of each file format
        until launch").
      - [ ] Maintainability refactors (gradual): break up `apps/web/src/App.vue` (1,996 lines)
        into composables, and deduplicate the building and leaf helpers between `field.ts`
        (Codex's lane) and the `world*.ts` files (those share `worldFiles.ts` since 2026-12-23).

## Repository (Frank, on GitHub)

- [ ] Delete the 27 merged branches; GitHub refuses branch deletes from cloud tasks (2026-12-19,
      list checked again 2026-12-21). Every one has a merged PR and no commits that main lacks:
      chore/pin-pnpm, ci/actions-node24, ci/check-on-main, deps/updates-2026-12-19,
      docs/branch-cleanup-todo, maps/marshfield-one-copy, race/two-way-gates, asset-pipeline-and-tool-tests,
      core-wind-boxes-trees, docs/beta-decisions, docs/platform-differences, docs/todo-reorg,
      easy-todos-5, easy-todos-6, feat/telemetry-offline, feat/telemetry-runtime,
      firefox-controller-notice, fix/fps-overlay-can-be-turned-off, fix/openfreemap-empty-tiles,
      fix/profile-other-tab, geodata-trees-v2-landmarks-coverage, joystick-mouse-and-todos-4,
      medium-todos-1, sdl-controller-names, seed-joycon-elrs, sim-todos-batch-3,
      test/smoke-firefox-webkit. Keep perf/mesh-evaluation (13 commits never merged) until decided.

## Security audit, 2026-12-25 (Duet)

Read: the server's routes, sign-in (email codes, passwords, Google, Steam), sessions, SQL, rate
limits and secrets; the desktop shell and its updater; the game's and the tools' dev servers and
their file writes; the hosted headers; the Android manifest; CI, Dependabot and `pnpm audit`.
Checked and sound: SQL is bound or checked identifiers; Steam's OpenID needs every field signed
and a one-time state; the tools' servers need this PC or a paired device and refuse other sites
and DNS rebinding; file writes take only listed names; the desktop shell is sandboxed with a
tight policy and no Node in the page; no secrets in the repository (secret scanning and push
protection are on). Tried: someone who signs up with another person's email and a password loses
the password and the session once the owner signs in with a code (Better Auth does it). Left:

- [ ] Accounts agent (`apps/server`), and the tools' dev servers: in dev, a token for controller changes,
      as on a deployed server, in place of trusting local and private addresses (Frank, 2026-12-25).
      Today `DEV_WRITES` lets any device on the Wi-Fi change the controller database by its address;
      the game's dev server filters those calls (`apps/web/devApi.ts`) as a stopgap.
      - [ ] `apps/server/scripts/dev.ts`: make a random token on start, write it to a local file
            that git ignores, and pass it to wrangler as `ADMIN_TOKEN`.
      - [ ] `ownerOnly` (`routes/controllers.ts`): the token only, with no `devWrites` bypass.
            Dev mode keeps its other parts (the dev sign-in secret, codes in the terminal).
      - [ ] The controllers app and the track builder: their dev servers read the file and add
            `Authorization: Bearer` to the calls they pass on, including `/game-file`. Their device
            guard (`allowDevice`) still decides which devices may use them.
      - [ ] Then take out `apps/web/devApi.ts` and its plugin: the game sends no token, so it
            cannot change controllers.
      - [ ] Tests: a change without the token is refused from a local or private address; with
            it, accepted.
- [ ] Auto-update runs whatever the feed folder holds. Until the installers are signed (and the
      updater checks the publisher, todo/platforms.md, Packaging), keep the R2 key that can write
      `desktop/windows/` on Frank's PC only, separate from the places' keys if the stores share a
      bucket.
- [ ] `pnpm audit`: 27 advisories (21 high), all in electron-builder's build-time packages (`tar`
      below 8, `minimatch`, `semver`); nothing in what the game, the server or the installed app
      runs. Take electron-builder's update when Dependabot offers it, or a pnpm override of `tar`
      (8.0.2 or later) if `pnpm desktop:installer` still passes.
- [ ] Steam tickets (when the Steam build signs in): send an identity with each ticket
      (`AuthenticateUserTicket`'s `identity`, as Valve advises) and require it on the server, so a
      ticket made for another service cannot sign in here.
- [ ] *(small)* The hosted game sends no `Strict-Transport-Security` or `Permissions-Policy`:
      HSTS can be set on the Cloudflare zone; the policy can turn off what the game never uses.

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
      - [ ] Frank decides: should other sites embed the game in a frame (itch.io?)? If not, add
        `frame-ancestors 'none'` to the hosted game's policy (`apps/web/securityHeaders.ts`,
        `hostedHeaders`; X-Frame-Options for old browsers).
      - [ ] `POST /v1/events` counts an install's recent events, then inserts: batches sent at
        the same moment can pass the 300 per 10 minutes cap. Low risk behind the per-IP limit;
        an insert that counts in the same statement, or a D1 batch, would close it.
- [ ] **Good practices:**
      - [ ] `pnpm alloc` (2026-12-23, Node 22) finds 2.4 to 6.7 KB allocated per flight step on
        every aircraft, not the 20 bytes of the 2026-12-20 audit: about 0.6 to 1.6 MB a second at
        240 Hz. Found (cloud, 2026-12-23, V8's sampling heap profiler with collected objects kept):
        `Math.hypot`, which V8 does not inline, boxed its answer and the numbers round it, about
        0.7 KB a step on its own. Core's `magnitude()` (math.ts) now stands in for it in the step's
        files (not `length`, whose last digit the model files depend on), and `turnBy` reads the
        quaternion without destructuring: one aircraft at a time, 3 runs each, cadet 3.0 to 3.4 KB
        down to 1.2 to 1.7, heliPiston 2.9 to 3.1 down to 1.0 to 1.2, whoop 2.1 to 2.8 down to 0.6
        to 1.2, and the step 10 to 30 % faster. What is left is boxed numbers in the big `step` functions (airplane, helicopter)
        and in helpers they call without inlining them (`dot`, `restHeight`); runs of the same
        build differ by up to 3 times, because V8's inlining choices change from run to run.
        Measured on the Blackview (2026-12-23, Chrome 159, `pnpm prof flight --preset low --aircraft
        cadet --android`, before and after in turns): the step 45 to 39.5 KB a frame, about 12 % less
        (not the 42 % of Node on the PC); the whole frame the same (142 to 146 KB) and so is the frame
        rate (16.3 to 16.5 fps, two flights each). So this is not what holds that phone back:
        drawing is. Of the step's garbage most is in the contacts: `touchAt` (world.ts),
        `insideStructure` (world.ts) and `contactForces` (contacts.ts), 32 of 45 KB before.
        For a desktop agent, on the PC and a phone:
        1. In Chrome (desktop, then the Blackview by remote debugging), fly the cadet for a minute,
           DevTools Memory, "Allocation sampling", and rank what is allocated under the flight
           step; the browser's V8 may inline differently from Node.
        2. If it is still above about 0.5 KB a step there: split each aircraft's `step` into smaller
           functions TurboFan inlines whole, or keep the busiest temporaries in a Float64Array, and
           compare `pnpm alloc` before and after over 5 runs (medians); the behaviour tests
           (`pnpm check`) must stay green, since nothing the game shows may change.
        3. Then `pnpm alloc --max` at what is reached, and close this item.

- [ ] Left by the audit of 2026-12-22 (done file):
      - [ ] The track builder's test "saveModel: refuses a wrong model" failed once, when two test runs
        went at the same time: a `ModelError` of another copy of the module. Not seen again; cause unknown.
      - [ ] The geodata tool's pages are opened by no test (`pnpm playthrough tool` opens the track
        builder and the model editor): it needs a server on a database of its own.
