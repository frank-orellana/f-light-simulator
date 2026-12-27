# To do: Bugs and checks

Part of the to-do list: legend and the other areas in [TODO.md](../TODO.md). Decisions to keep to: [DECISIONS.md](../DECISIONS.md), section Rendering and performance. Finished items go to [DONE.md](../others/DONE.md).

Known issues, to deal with later:
- [ ] WebKit build 2413 (Playwright 1.66.1) fails the smoke test with a fatal `shader_compile`
      before the first frame; 2405 (1.66.0) passes. Does Safari show it too? Then raise the
      Playwright pin (DECISIONS.md, Tooling) (2026-12-19).
- [ ] Quest 3 (2D browser): its own controllers are not gamepads outside WebXR; a RadioMaster
      Pocket works. RC view, 2026-12-15: High 64 fps, Medium 90 (its cap). Budget phone (PowerVR):
      Low 24, Medium 17. TREES.md, Steps 1 and 2.
- [ ] Security check, 2026-12-20 (Duet): decide how `POST /v1/account/install` should handle
      shared devices. The same telemetry install ID can belong to several accounts. Check what a
      link exposes and whether linking needs proof of possession before changing that behaviour.
- [ ] Android app on Android 11 (kPad, 2026-12-26): the picture beside "Free flight" is missing in the menu;
      not looked into.
- [ ] Through a drone's FPV camera the ground beyond about 4 km has no depth left (near plane 1 cm, `cameras.ts`,
      and the ground's depth offset): a far hill may show through a nearer one. The propellers pass 1 cm from the
      lens, so the near plane cannot just go out: draw the drone's own parts in a depth range of their own
      (found with 1226-J76HH, 2026-12-26; with the near plane at 30 cm it is right).
- [ ] Dev server, dev only:
      - [ ] Right after Vite re-optimises the Babylon dependencies, the first load can fail a
        shader (served HTML). A reload fixes it. Restart `pnpm dev` after a new Babylon import.
- [ ] Performance, found with `pnpm bench` (PERFORMANCE.md):
      - [ ] A cross-country flight in `pnpm bench` with the streamed world, from tiles kept on disk
        (it leaves that world out, so it missed December's stutter). Count the frames over 50 and
        100 ms and the tiles asked for while standing still (should be 0).
      - [ ] **Loading** (PERFORMANCE.md, Loading). The aircraft come first since 2026-12-15; the
        scenery still holds the script for seconds, and Fly waits for it on slow phones:
            - [ ] Look at `pnpm stats --remote` after a release: are the aircraft quicker on phones?
            - [ ] Phones, first load (dev server, 2026-12-17): the aircraft shows 5.8 s after opening
              on the kPad and the S21 Ultra (Frank's note: 15 s and 8 s before).
            - [ ] The map's ground and buildings in pieces too (`buildField`: one task of 2 s with
              the CPU 4× slower; the trees are done). Since 2026-12-23 1.9 s on the Blackview, was 4.3.
            - [ ] Smaller tree pictures: `billboards.png` is 2.7 MB; KTX2, below.
      - [ ] The woods on Medium and High, slow on nearly every device (HP Pavilion 30 fps, S21 Ultra
        on High 10-15; Quest 3 flat 90 and 76 on 2026-12-23): on Medium, mostly the near trees' leaf
        clusters. The most important one for VR.
      - [ ] S21 Ultra, Firefox, High: slower since 2026-12-15 (chase 55, then 46 fps), not from
        heat. The trees drawn near to far? Try without `setRenderingOrder` (`scene.ts`).
      - [ ] Texture memory: 150 MB on Low, 280 on High. The ground photos, the world's base
        picture and the trees' are over 100 of them; as KTX2 about a quarter or less.
      - [ ] Garbage: about 70-110 KB a frame on High standing still, 170 in flight (2026-12-25, the trees in batches; it was 90-120
        and 215). Every collection is a stutter in VR.
      - [ ] A VR scene in the benchmark: two eyes, perhaps with an emulated headset (Meta's
        Immersive Web Emulator) in headless Chromium.
- [ ] Check with a free camera from outside the flying area that window bands and roofs no
      longer show through the boundary wall (fixed 2026-12-16).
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
- [ ] **Bug reports from inside the game** (ARCHITECTURE.md, Bug reports; in dev since 2026-12-26):
      - [ ] In VR: an entry on the VR menu, with the headset's picture. The tab is not seen there.
      - [ ] Safari: it may refuse the picture of the page; then the report has the 3D view alone. Untried.
      - [ ] Before players: say it in the privacy text, delete an account's reports with the account and put them in its
        export (they carry the telemetry install, `install_id`), and decide whether players' builds record flights.
- [ ] **Security:**
      - [ ] Frank decides: should other sites embed the game in a frame (itch.io?)? If not, add
        `frame-ancestors 'none'` to the hosted game's policy (`apps/web/securityHeaders.ts`,
        `hostedHeaders`; X-Frame-Options for old browsers).
      - [ ] `POST /v1/events` counts an install's recent events, then inserts: batches sent at
        the same moment can pass the 300 per 10 minutes cap. Low risk behind the per-IP limit;
        an insert that counts in the same statement, or a D1 batch, would close it.
- [ ] **Good practices:**
      - [ ] Garbage in the flight step (`pnpm alloc`). Node, 2026-12-23: 1.0 to 1.7 KB a step after
        `magnitude()` replaced `Math.hypot` (which V8 boxes) and `turnBy` stopped destructuring; what
        is left is boxed numbers in the big `step` functions (airplane, helicopter) and helpers they
        do not inline (`dot`, `restHeight`); runs differ up to 3 times as V8's inlining changes. On the
        Blackview (Chrome, `pnpm prof flight --preset low --aircraft cadet --android`) the step makes
        about 40 KB a frame, most in the contacts (`touchAt`, `insideStructure` in world.ts,
        `contactForces` in contacts.ts), but the frame rate did not change: drawing holds that phone
        back. For a desktop agent, on the PC and a phone:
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
