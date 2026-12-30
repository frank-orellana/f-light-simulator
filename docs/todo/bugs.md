# To do: Bugs and checks

Part of the to-do list: legend and the other areas in [TODO.md](../TODO.md). Decisions to keep to: [DECISIONS.md](../DECISIONS.md), section Rendering and performance. Finished items go to [DONE.md](../others/DONE.md).

Known issues, to deal with later:
- [ ] The Android app with Android System WebView 160 or later (Android's Settings > Apps shows its version; it updates apart from
      Chrome): does it start on Medium and High, with the aircraft's shadow? Chrome itself passed on the kPad, in Beta 161 (2026-12-29);
      the S21 was not checked.
- [ ] **A connected controller ignored at the start, now and then** (Frank, report 1231-STTWZ, the Android app on the S25; not in that
      flight, so its log says nothing). A new report from a flight where it happens names the controller. Flying in Chromium as a phone (`playthrough`
      way, 2026-12-31): a gamepad there from the start, one that shows up in flight, one gone and back under another number,
      one after a touch on the sticks, and a radio the game knows. Left: a controller the game does not know
      flies nothing until it is calibrated (it asks); the browser lists none before its first button; the app's own WebView.
- [ ] Quest 3 (2D browser): its own controllers are not gamepads outside WebXR; a RadioMaster
      Pocket works. RC view, 2026-12-15: High 64 fps, Medium 90 (its cap). Budget phone (PowerVR):
      Low 24, Medium 17. TREES.md, Steps 1 and 2.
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
              What is in it (Node on a fast PC, High, eight builds each, 2026-12-30; the runways' drawings and the photos not counted). No one part stands
              out, so it needs cutting up, and the game to check it:
              | ms | Norwood (`kowd`) | Boston (`kbos`) |
              |---|---|---|
              | All of `buildField` | 264 (152 to 538) | 129 (100 to 246) |
              | Houses (`buildStructures`): gathered 64, their meshes 35, the walls' pictures 14 | 135 | 19 (the city's own tiles have the rest) |
              | The ground's blocks copied into their shared buffers (`terrainMeshes`, `pool.ts`) | 56 | 46 |
              | Streets cut up by square (`createStreets`, `add`, `streetTiles`) | 53 | 40 |
                  - Where to cut: streets first, as `build()` already cuts up the ones that arrive in flight within a budget, and the map's own could go the
                    same way. Then the ground, a block at a time, and the houses, a tile at a time (`Houses` is per tile already).
                  - What to keep: solid meshes are drawn in the order they came into the scene (PERFORMANCE.md, Loading, 4), so the order must stay the same; the
                    loading screen must wait for the pieces (`sceneryWaits`); a map left halfway must take its pieces with it.
            - [ ] Behind the menu, Boston still holds single frames for 100-150 ms, 3 to 6 s after opening (`pnpm bench --first --why --map kbos
              --preset ultra`, 2026-12-30). The aircraft stands still meanwhile (PERFORMANCE.md, Loading), the menu answers late: several
              `inSlices` begin in one frame with up to 40 ms each, and a city tile decoded is one piece.
            - [ ] Pictures still decoded on the page as WebGL takes them (PERFORMANCE.md, "What makes the first seconds stutter"; Firefox, ms):
              the trees' (`billboards.png` 47, the impostors' 34 and 26) and the far mountains' photo (`farMountains.ts`). Through `photoTexture.ts`.
              In Chrome a worker would decode a photo with 42 ms of the page's time instead of 91.
            - [ ] Smaller tree pictures: `billboards.png` is 1.7 MB; KTX2, below.
      - [ ] The woods on Medium and High, slow on nearly every device (HP Pavilion 30 fps, S21 Ultra
        on High 10-15; Quest 3 flat 90 and 76 on 2026-12-23): on Medium, mostly the near trees' leaf
        clusters. The most important one for VR.
      - [ ] S21 Ultra, Firefox, High: slower since 2026-12-15 (chase 55, then 46 fps), not from
        heat. The trees drawn near to far? Try without `setRenderingOrder` (`scene.ts`).
      - [ ] Texture memory: 150 MB on Low, 280 on High. A map's own photos are packed as they load
        (PERFORMANCE.md, Ground photos). Left: the world's windows and base picture, painted as one flies, and the trees' pictures.
      - [ ] Does memory grow with each map loaded in one tab? On the kPad (4 GB, Chrome, 2026-12-31) a tab that had loaded map after map for some 50 minutes
        loaded slower and slower (frames of 1.5 to 2.3 s), then Android killed its page, at 1.3 GB; a fresh tab has 750 to 1,100 MB. Not the scene: ten maps
        in turns leave no mesh, material, texture, buffer or listener behind (`apps/web/test/leftBehind.test.ts`; the real places too, in Node, 2027-01-01).
        The last maps are kept on purpose, by the device's memory (`platform/keptMaps.ts`). Left, on the kPad: load the same few maps in turns, 10 times in
        one tab, and note after each the page's memory (`adb shell ps -A -o NAME,RSS`) and the heap. If the first grows and not the second, it is the
        browser's own: pictures it has decoded, or the graphics driver.
      - [ ] Garbage on High, `pnpm prof --capture` on the PC, 2026-12-29: 53 KB a frame standing still (`ground`), about 71 in
        flight. Every collection is a stutter in VR. Left in flight: new mesh copies for the trees that come near (`make` and
        `copyOf` in `tiles.ts`, 15), Babylon's own drawing, the frame in App.vue (10, with the flight step's 3.5), `worldTerrain.ts` (3).
      - [ ] One pause of about 240 ms on the way out from Lake Tahoe (`ktvl`; PC, High, 12 km out, 2026-12-30), before
        and after the trees were planted with less garbage (PR #141), so that is not its cause. Find which task it is.
      - [ ] `pnpm bench` and `pnpm prof --android` in our Android app instead of Chrome, which holds a page at 60 fps on the
        S21 Ultra (PERFORMANCE.md, "Measure the S21 Ultra at 120 fps"): until then their results there are capped.
      - [ ] A VR scene in the benchmark: two eyes, perhaps with an emulated headset (Meta's
        Immersive Web Emulator) in headless Chromium.
- [ ] Check with a free camera from outside the flying area that window bands and roofs no
      longer show through the boundary wall (fixed 2026-12-16).
- [ ] Boundary haze wall: check it up close on a phone and on a computer.
- [ ] Stall warning: tune the 0.85 on / 0.80 off thresholds in flight (it now beeps, and the
      wing buffets from 0.9: heard, and shaking the views on board).

## Housekeeping (2026-12-19 audit)

- [ ] **Frame pacing, GC pressure & Vue churn:**
      - [ ] Freeze static `StandardMaterial`s in `vegetation.ts` (the VR boards': done 2027-01-01). In
        `worldTerrain.ts` the photo tiles at the local ground's edge are still decoded twice: an
        image for its canvas and a texture for their own mesh (the rest: done 2026-12-23).
- [ ] **Checks, dev tools, single-format rule & docs hygiene:**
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

- [ ] Auto-update runs whatever the feed folder holds. Until the installers are signed (and the
      updater checks the publisher, todo/platforms.md, Packaging), keep the R2 key that can write
      `desktop/windows/` on Frank's PC only, separate from the places' keys if the stores share a
      bucket.
## Audit, 2026-12-20 (Duet): performance, security and good practices

Fixed in PR 76 (server only): `PUT /v1/profile` refuses another site's Origin like the
account writes; `GET /v1/account/export` and `/deletion` rate limited. Already listed above and not repeated here:
the 2026-12-19 housekeeping (leaks, per-frame garbage, App.vue races) and today's security check.
Left for later:

- [ ] **The same dots with a whoop on pavement, a drone on its back and in a headset** (left of 1228-NEARD): there FPV on
      the ground keeps its near plane at 1 cm (`cameras.ts`). A nearer part in a depth range of its own (`ownDepth.ts`)
      would allow 5 cm.
- [ ] **Bug reports from inside the game** (ARCHITECTURE.md, Bug reports; in dev since 2026-12-26):
      - [ ] In VR: an entry on the VR menu, with the headset's picture. The tab is not seen there.
      - [ ] Safari: it may refuse the picture of the page; then the report has the 3D view alone. Untried.
      - [ ] Before players: decide whether players' builds record flights.
- [ ] **Good practices:**
      - [ ] Garbage in the flight step (`pnpm alloc`): a number that is passed to a call V8 does not inline, or returned from it, or kept in a
        variable of a module or a closure, is an object of 16 bytes. So what runs several times a step leaves its numbers in a typed array instead
        (`heightUnder` in `map.ts`, `drive` in `propulsion.ts`, `turning` in `helicopter.ts`). Node, 2027-01-01, an aircraft at a time: 0.15 to 0.5 KB a
        step over flat ground, 0.25 to 0.8 over the town (`--field`), 0.35 to 1.2 with gusts; at 4 steps a frame, 1 to 5 KB of a frame's 50 or so. Not worth
        more work unless a device says so. Left, the largest first: in wind `windyWorld`'s three looks at the ground (160 bytes), an airplane's nine panels
        (`panelForces`, 130), a quad's `rateAt` (100), the floats.
        1. In desktop Chrome (`pnpm prof flight --capture`, High, tourer) the step made 3.7 KB a frame before this, most in `touchAt`. Measure it again, and the
           Blackview (`--preset low --aircraft cadet --android`: about 40 KB a frame before any of this work, though drawing holds that phone back).
        2. Then `pnpm alloc --max` at what is reached, and close this item.
