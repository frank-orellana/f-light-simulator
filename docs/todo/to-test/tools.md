# To test: tools, geodata and config (PR 85)

Branch `cloud/batch-tools`. First, in the repo root: `git fetch && git checkout cloud/batch-tools`,
`pnpm install`, `pnpm check` (it must pass, with a new line "types: web tests"). The geodata tool:
`pnpm --filter geodata dev`, then http://127.0.0.1:8790. The game: `pnpm dev` (http://localhost:5173).
Only items 2 (a Quest 3) and 4 (a second device on the LAN) need a device; skip those steps without one.

## 1. The developer dashboard and TOOLS.md (docs/todo/bugs.md, config drift)
1. `pnpm console`, open the dashboard (http://127.0.0.1:5190), Scripts.
2. Open `bench`: its options list `--device <name>` and `--details`. `prof`: `--schedule <frame>`
   and `--half`. `db:pull`: `--local`. `models`: `[ids ...]`, `--files`, `--previews <dir>`.
   `controllers:sdl-names`: `[commit]`, `--file <path>`, `--commit <sha>`. `desktop:smoke`:
   `[executable]`. `bootstrap`: the summary names packages, the local database, world terrain,
   Chromium and the tests.
3. Run `models` from the dashboard with `--files`: it builds the model files and asks for no Blender.
4. Open docs/TOOLS.md: rows for `pnpm build` / `pnpm test`, `pnpm controllers:sdl-names`, and
   `db:pull` with `--local`.
Fails if: the dashboard refuses dev-dashboard.json, an option is missing, or `models --files` errors.

## 2. Spanish wording (docs/todo/bugs.md, config drift)
1. `pnpm dev`, Settings, Language: Español.
2. On the Quest 3 (a real device: `pnpm devices`, then localhost:5173 in its browser), with no
   gamepad, start a free flight outside VR: the tip at the top says "…apunta a los sticks de la
   pantalla y mantén el gatillo, o pulsa Prueba de RV para volar con ellos en RV", and the button
   it names reads "Prueba de RV". Needs the headset; skip without one.
3. Settings → Account: no change to check by hand; the "account already there" message shows only
   after a Google sign-in with an email that has an account (ignore if you can't set that up).
Fails if: the message still says "Prueba VR" or "palancas".

## 3. The web app's tests' type check (docs/todo/bugs.md, tsconfig coverage)
1. `pnpm --filter @f-light/web exec tsc --noEmit -p tsconfig.test.json`: no errors.
2. `pnpm --filter @f-light/web exec vue-tsc --noEmit`: still no errors (src/ has no Node types).
Fails if: either reports an error.

## 4. The geodata server's guard test (docs/todo/bugs.md, Security)
1. `pnpm --filter geodata test`: `pairedOnly.test.ts` passes (3 tests).
2. `pnpm --filter geodata dev` still starts and serves http://127.0.0.1:8790 (the server now starts
   only when run as a program).
3. From a phone on the LAN that is not paired: http://<this PC>:8790 sends you to the dashboard to
   pair (on a second device; skip if none).
Fails if: the test fails, or `pnpm --filter geodata dev` / `serve` prints nothing and serves nothing.

## 5. Dev servers (docs/todo/bugs.md, Harden dev servers)
1. `pnpm --filter geodata dev`. Open a place that is built (Marshfield), Build step, start a build.
2. While it runs, save any file in `apps/tools/geodata/src` (not `src/ui`), e.g. add and remove a
   space in `src/paths.ts`. The console says "restarting the server", once.
3. In Task Manager (Windows) or `ps` (Linux/macOS), no `buildPlace.ts` node process is left
   running after the restart. The new server says nothing of the old build (it was stopped).
4. Start a build again and press Ctrl+C in the terminal: the build's node process ends too.
5. Double-click `apps/tools/geodata/start.bat`: the UI opens once in the browser; saving a server
   file restarts it (step 2), opening no second tab; opening a file without saving restarts nothing.
6. A place that is not an airport: Places, New place, kind Field, pick a point, Build. Once built,
   Overview: "Rebuild" is enabled and works. Places page: tick it and an airport, "Rebuild 2":
   both rebuild; the batch log names the field by its slug.
7. `pnpm --filter geodata rebuild-places --outdated --sync`: it rebuilds the field too (by slug), and
   syncs only the places already in the app (a draft is not copied into apps/web/public/places).
Fails if: a build process outlives its server, two servers run at once, the field can't be
rebuilt, or a draft lands in apps/web/public/places.

## 6. Trees 2.5 km round the pilot (docs/todo/trees.md, stopgap)
Frank, 2026-12-23: rebuilt every place, and they seem fine so far; steps 2 to 5 not checked one by one.
1. Every place shows "old builder" (builder 10). Rebuild them: `pnpm --filter geodata rebuild-places
   --outdated --world --sync` (or Places, "Rebuild outdated").
2. Check the sizes: each place's Overview, Size, stays under its budget (15 MB). The build log line
   "<slug>: N trees, K KB": expect about 4 to 7 times the trees before (KTVL about 200,000 trees,
   under 2 MB). Note the numbers in the PR.
3. Massachusetts places (Marshfield, KOWD, KBOS): the build log shows no land-cover error (the land
   cover is asked at 4,000 px a side).
4. `pnpm dev`, fly Lake Tahoe (KTVL) and Marshfield on High: forests reach about 2.5 km from the pilot,
   with no gap or doubled band where the world's tree tiles begin.
5. `pnpm bench` and look at its pictures (docs/PERFORMANCE.md); on Saturday, the phone and Quest runs.
Fails if: a place goes over budget, a build fails on land cover, trees stop at 1 km, or bench
regresses badly on Medium or Low.

## 7. Rename a place (docs/todo/geodata.md, POI imagery administrator)
After step 6: until a place is rebuilt by builder 10, its Release step asks for a rebuild and shows
no choices (steps 7, 8 and 10 need the rebuilt places).
1. Geodata UI, open a built place in the app (e.g. KOWD), Overview, Name: type "Norwood, MA",
   press Rename.
2. The header shows the new name, and the message says to release it again. The version under
   Current build went up by one. Release step: "App: v14 → v15" (numbers will differ); Apply.
3. `pnpm dev`, start menu, places: the place is listed as "Norwood, MA".
4. Rename it back to its old name. An empty name, or spaces only, can't be saved (button greyed).
Fails if: the name doesn't change in the game after Apply, the slug or tracks change, or a rebuild
is asked for.

## 8. The bundleIn picker (docs/todo/geodata.md, Next)
1. Geodata UI, a place in the app (KOWD), Release step: "Bundled in these builds" with six boxes
   (Web, Android, iOS, Desktop, Steam, Quest), all ticked for the places of PR 80.
2. Untick Quest: "What will happen" lists "Bundled in: Web, Android, iOS, Desktop, Steam". Apply.
3. The Releases page shows the place bundled in those five. `pnpm places:bundle --target quest`
   leaves it out; `--target web` keeps it.
4. Tick Quest again and Apply. A place whose licences can't ship (red "Can't ship"): its boxes can't
   be ticked.
Fails if: Apply errors, the choice is lost on reload, or places:bundle ignores it.

## 9. Fly a place from a link (docs/todo/geodata.md, game link)
1. `pnpm dev` and `pnpm --filter geodata dev`. In the geodata UI, a place that is Online or in the
   app: "Fly in the game" opens http://localhost:5173/?place=<slug> and a free flight starts there,
   on the aircraft flown last, with no welcome screen. The address loses `?place=` once it starts.
2. A built place that is a draft (not Online): "Fly in the game" still opens the dev preview
   (`?preview=<slug>&fly`); its tooltip says why.
3. http://localhost:5173/?place=nowhere: the start menu, and a message that the game has no place
   "nowhere".
4. `pnpm preview` (production build): http://localhost:4173/?place=marshfield flies Marshfield.
Fails if: the link opens the menu for a known place, flies somewhere else, or errors.

## 10. Terrain Tiles credits (docs/todo/maps.md)
1. After the rebuild of step 6: `apps/tools/geodata/data/places/marshfield/ATTRIBUTION.txt` lists
   under Terrain Tiles a "Required attribution" with 11 lines (ArcticDEM to United States).
2. The place.json of a US place credits "United States 3DEP (formerly NED) and global GMTED2010 and
   SRTM terrain data courtesy of the U.S. Geological Survey; ETOPO1: U.S. NOAA; via Terrain Tiles on
   AWS"; MSLP (El Salvador) credits the global sets, without 3DEP.
3. `pnpm dev`, start menu, a real place: the terrain credit line shows the same.
Fails if: a US place lacks 3DEP, a place outside the US names it, or a line is missing.

## 11. An account with no name (docs/todo/bugs.md, config drift)
1. `pnpm dev`, sign in with an account whose display name is empty (or set it empty in Settings >
   Account and save), then open Settings > Account in English and in Spanish.
2. The account card shows "Pilot" in English and "Piloto" in Spanish; the name box is empty, with
   that word as its grey placeholder.
Fails if: the box holds the word "Pilot" as text, or the card shows nothing or English in Spanish.

## 12. The health check and the shipped controllers (docs/todo/bugs.md, Security)
1. `pnpm --filter @f-light/server test` passes (the new controllers test and the changed health test).
2. With `pnpm dev` running: `curl -s http://127.0.0.1:8787/v1/health` (the server's port from
   `pnpm dev`'s output) prints exactly `{"ok":true}`.
3. `curl -s http://127.0.0.1:8787/v1/controllers/reports/skipped` from the same machine (local dev
   may write) prints a JSON list, `[]` on a fresh database.
4. `curl -sI http://127.0.0.1:8787/v1/controllers/shipped` shows `cache-control: public, max-age=300`.
5. `pnpm controllers:export` against the local server still writes shipped.json with no change.
6. In the game, Settings > Controls still names a known controller (the shipped list loads).
Fails if: health shows skippedEvents, the report is reachable without owner access in production, or
the export or the game's controller names break.
