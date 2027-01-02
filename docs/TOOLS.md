# Tools

> **For agents.** Search the table below before writing a script. Jump to [Devices](#devices) for USB phones/headsets,
> [Pictures](#pictures), [Storyboards](#storyboards), [Lessons](#lessons), [Virtual controller](#virtual-controller), or [Render guard](#render-guard).

Run from the repo root. **Use these before writing a script or doing steps by hand**; if something
will be wanted again, add an option rather than a throwaway. `--help` after `pnpm check`, `ship`,
`bench`, `shot`, `prof` and `stats` lists the options.

**Commands with a first word:** `pnpm smoke`, `places`, `controllers`, `test-site`, `assets` and `desktop` each hold several (`scripts/group.ts`).
Alone, all but `desktop` list what they can do and change nothing. A new command goes into one of these where it fits, not
into the root `package.json`. `pnpm check` fails on a root command that the dashboard or this page lacks.

| I want to | Run |
|---|---|
| Set up a new computer | `pnpm bootstrap` |
| Play it while developing | `pnpm dev` |
| Play the bundled game against the local API | `pnpm preview` (rebuilds on each start, no hot reload; `--dev`: a developer snapshot, below). Open the printed URL, normally http://localhost:4173; the Network URL on a trusted LAN. |
| Check that bundle and API together | In another terminal, `pnpm smoke preview` (append the printed port if different). Needs Playwright Chromium (below). |
| Open the local servers on a USB phone or headset | `pnpm devices` (again after replugging), then `localhost:5173` on the device; VR needs localhost, not the LAN IP |
| Measure the S21 Ultra at 120 fps (never at 60) | `pnpm devices lock R5CR92XQR4B --why "..."`, `pnpm devices fast R5CR92XQR4B PORT` (your build's port on this PC), measure, `pnpm devices unlock R5CR92XQR4B` |
| Measure real frames a second on a fast second screen | `pnpm bench --screen --preset high` (full screen on the screen of `~/.f-light/test-screen`, which it wakes; [PERFORMANCE.md](PERFORMANCE.md), "A fast monitor that stops at 60 fps") |
| Take a copy of the repo no other agent is using | `pnpm copies`, then `pnpm copies lock COPY --by NAME --why "..."`, `pnpm copies unlock COPY --by NAME` after ("Several agents on one computer") |
| Use a USB device another agent may be using | `pnpm devices status`, then `pnpm devices lock SERIAL --why "..."` before driving it, `pnpm devices unlock SERIAL` after. Locks: `C:\dev\flight-simulator\data\misc\device-locks.json`; they run out (30 min, `--for 2h`). A lock turns a phone to landscape (`--portrait`: not), unlocking puts its rotation back. A device listed twice, by cable and over Wi-Fi, is held under both names |
| Enter VR on a Quest 3 nobody is wearing, measure it and see both eyes | `pnpm bench --on SERIAL --vr --preset high` (`--only woods,flight`, `--runs 2`, `--against REF`, `--tree-set`): it keeps the headset awake, enters and leaves VR and closes its tab ([more](#vr-with-nobody-wearing-it), also by hand) |
| Build and test on an Android device | `pnpm android`, install with adb, then `pnpm smoke android SERIAL` ([instructions](#android-debug-build)) |
| See if a phone's memory grows from map to map in one tab | `pnpm bench --serve`, then `pnpm smoke maps SERIAL http://127.0.0.1:PORT`, or here in Chromium `pnpm smoke maps pc http://127.0.0.1:PORT --preset medium`; of a thing done again and again on one map: `--repeat preset`, `season`, `aircraft`, `menu`, `reset` or `away` ([what to look at](PERFORMANCE.md#memory-from-map-to-map)) |
| Try the desktop app | `pnpm desktop`: builds the game and opens it in Electron ([details](#desktop-app)); `--no-build` opens the last one; `--controllers` opens the controller manager in it instead (CONTROLLER_DB.md, "To check") |
| Make the Windows downloads, or on Linux the AppImage | `pnpm desktop build` (as players get it), on Windows with `--test` or `--dev` the other two apps: an installer and a portable exe in `apps/desktop/out`, then the smoke test (`--no-smoke`: without) ([details](#windows-downloads)) |
| Get the dev and test apps on a phone or another computer | App updates in the dashboard, or `pnpm --filter app-updates dev`; then `http://<this computer>:4320` there, or on the phone the dev app's Settings, General ([how](#updating-from-the-phone)) |
| Check the combined size of places, race courses and scenery | `pnpm places bundle --target android` (`web`, `android`, `ios`, `desktop`, `steam`, `quest`), from place settings and `content/targets.json` (Geodata Releases), dependencies included. `pnpm android` and the desktop builds run it with `--dist`, which verifies content files and removes the other places from the build |
| Test maps without a connection, in the Windows test or dev app | `pnpm smoke desktop apps/desktop/out/test/win-unpacked/cadet-flight-test.exe --test --offline=kdca,lszh` (`--shots=<folder>`; CONTENT_RELEASES.md, Downloads and offline maps) |
| See what the game can do in another site's page | `pnpm --filter @f-light/web build`, then `pnpm smoke framed` (`--browser firefox --headed`, `--browser webkit`): the copy and the page are both on this computer. By hand on GitHub too (Actions > In a frame; PLATFORMS.md, Inside other sites' pages) |
| Test the desktop bundle | `pnpm smoke desktop` with the local API running: a temporary profile, checks the API and sandbox, that the 3D view shows a picture and the aircraft moves, and closes |
| Know which files, exports and dependencies nothing uses | `pnpm knip` (knip.json lists the entries it can't find itself: Electron's preload, the Node API server, dev pages, Blender's scripts). Part of `pnpm check` |
| Tidy what you changed before a commit | `pnpm tidy`: takes `export` off what nothing else uses, drops unused imports, fixes what ESLint can in the files that differ from origin/main, and lists what is left |
| Find code by its structure (every call of a function, every `new Vector3`) without reading whole files | `pnpm exec ast-grep run -l ts -p 'new Vector3($$$)' apps/web/src`: `$X` matches one node, `$$$` any number; `--json` for scripts. TypeScript only, not `.vue` files |
| Outline a `.ts`, `.vue`, or `.md` file (blocks, symbols, headings, line numbers), or extract one Markdown section | `pnpm outline <file> [file...]` or `pnpm outline <file.md> --section "<heading>"` |
| Find, read, update, or verify `en`/`es` locale strings without opening full locale files | `pnpm i18n find|get|set|check ... [--app web|builder|controllers|geodata|all]` |
| Move a finished item from `docs/todo/*.md` to the current week's done file (or append one) | `pnpm done move <todo-file> "<substring>"` or `pnpm done add --section "<Heading>" "<text>"` |
| Check promise handling and Vue correctness in application sources | `pnpm lint`; also runs in `pnpm check` and CI |
| Type-check every package and build the game, or run every package's tests | `pnpm build`, `pnpm test` (`pnpm check` runs the types and tests, with lint) |
| Know if everything still holds (lint, types and tests) | `pnpm check`: what differs from origin/main and all that uses it ([more](#what-pnpm-check-runs)); `--full` runs everything and adds the build, a smoke test, `pnpm playthrough screen tool` and `pnpm renders` (not on GitHub, which draws too slowly for it); `--browser` runs only what `--full` adds. GitHub runs all of it on pull requests and every push to main, side by side, with every mission, race and lesson (`pnpm playthrough "mission " "race " "lesson "`), the screens shared among machines (`--part 2/3`: `apps/web/e2e/parts.ts`, which has how long each takes) |
| Push what I committed | `pnpm ship`: pulls, checks the two together, pushes |
| Put a reviewed branch on main, and hear whether main is green | `pnpm ship BRANCH --watch`, in the background ("Pushing") |
| See how something looks | `pnpm shot cockpit`, `pnpm shot --at 950,700`: a picture from anywhere, without the menus |
| Know what a change did to the picture, without loading pictures | `pnpm shot --views views.json --after 8791 [--same] [--ask "..."]` ("Pictures", below) |
| Ask something about a picture that exists | `pnpm shot a.png --ask "Do any trees float?"`: the answer in words |
| Take the pictures of the maps in the menu anew, or one map's | `pnpm map-previews`, `pnpm map-previews kbos`: no place is built or released for it ([more](CONTENT_RELEASES.md#pictures-of-the-maps)) |
| Know if the game survives a lost graphics context (a phone that slept) | `pnpm playthrough "lost context"`: in the menu, loading, in flight, paused, in VR; `pnpm lost-context --map kbos`: pictures, and what the scene holds before and after; `--crash`: Chrome's GPU process crashes, a real loss; `--on SERIAL`: in a flight on a USB phone, and `--sleep`: its screen off for a minute (last: a phone with a PIN stays locked; `--home` instead puts the game behind the home screen) |
| Know if the game goes on after an error in a frame | `pnpm playthrough "frames throw"`: one frame, all of a view, all for good; on the screen and in VR (PERFORMANCE.md, "A frame that throws") |
| Know if the game works in the next Chrome, before players get it | `pnpm chrome-next`; on a phone or tablet: `--on SERIAL` ("Check the next Chrome (Beta)", below) |
| See a lesson or VR step by step without playing it | `pnpm storyboard --open`: a picture of each moment, in a page ([more](#storyboards)) |
| Read a lesson's steps in plain words, without playing it | `pnpm lessons rc-plane-controller`: its steps in order (`pnpm lessons` lists the lessons; `--open` a page with the pictures) ([more](#lessons)) |
| Know if everything still plays, start to pause, before testing by hand | `pnpm playthrough` (every aircraft, mission, race and lesson, every setting, the controller setup, the track builder, model editor and Geodata tool; `pnpm playthrough lesson` for some; `pnpm playthrough screen --browser firefox` for the screens in Firefox, all but VR; on CI a run whose page lost a file is played once more, and right the second time it passes with a warning) |
| Know if a screen's text is cut, its buttons lie over one another or are too small, or a keyboard or gamepad can't reach one | `node apps/web/e2e/layouts.ts` (`--lang es`, the words of a screen's name; `--pictures DIR --marks`: pictures with each fault framed): every screen at 360 × 640, 844 × 390 and 1280 × 720, in both languages. Only faults not in `apps/web/e2e/layoutFaults.json` fail; fixed one there? `--update` takes it off |
| Know if a screen renders every frame when it should rest (flickering dropdowns, a busy computer) | `pnpm renders`; dev builds also say so in the console ([more](#render-guard)) |
| Know if a change made drawing slower | `pnpm bench` |
| Compare speed and pictures with another commit | `pnpm bench --against main~3` |
| Measure another set of trees | `pnpm bench --tree-set library-models`, here or with `--on`; `--tree-near 0`: its pictures only (TREES.md, "Tree sets") |
| Know how long the start menu and the start of a flight take | `pnpm bench --menu`; `--against main~3` compares |
| Know whether the menu and a flight's first seconds stutter, and why | `pnpm bench --first --preset ultra --map kbos`, in Firefox or `--browser chromium`; `--against main`; `--why`: what ran in each long frame; `--on SERIAL`: on a phone (PERFORMANCE.md, "The first seconds") |
| Start the game a few times on a phone, the tablet or the Quest (VR too) and compare two builds | `pnpm devices starts s21 --build main --build here` ("Starts on a device" below) |
| Know whether a long flight stutters as the world streams in | `pnpm bench --cross`; `--against main~3` compares (PERFORMANCE.md, "A flight across country") |
| Find what makes it slow | `pnpm prof flight`: the functions, garbage, textures and meshes of one scene |
| Know what the flight step allocates, per aircraft | `pnpm alloc` (`--aircraft whoop`, `--wind gusty`, `--field`, `--max 64` to fail above it; with `--field`, a run in which the aircraft crashes or lands, as heliPiston and tourer may, reads low): bytes and µs per step in Node; opt-in, too noisy for CI |
| Measure on a phone, a tablet or a Quest on USB without touching it | `pnpm bench --on SERIAL --map national-mall --preset high` (`--against REF`: that commit first; the S21 Ultra: with `--app`); a Quest need not be worn, nor for VR (`--vr`) (PERFORMANCE.md, "On a phone or a headset") |
| Measure on a device that is not on USB, or another computer | `pnpm bench --serve`, then `pnpm bench --results`. The same address without `/b` is the game to play, as `pnpm preview --dev`: streamed scenery, bug reports |
| Measure on a laptop without touching it | It keeps the station's page open (`pnpm bench --station`, port 4310); then `pnpm bench --on satellite` from any copy (PERFORMANCE.md, "The station") |
| Compare with what any copy measured before, by commit | `pnpm bench --history --device s21` (PERFORMANCE.md, "Where results are kept") |
| See which benchmark servers run, and what commit they serve | `pnpm bench --servers` |
| See what players and testers get: frame rates, aircraft loading, downloads (MB and seconds until the menu and each map, and in flight), errors, controllers | `pnpm stats`; `--remote` for production |
| See the bugs reported from inside the game, with picture, log and flight | `pnpm bug-reports` (`pnpm bug-reports K7FQ2`: one in full; `done K7FQ2 --note "..."`; `--from test`: another server), and whether you may write back, to which address. Its `flight.json` opens with "Play a saved flight" in the menu |
| Open owner reports | `pnpm --filter game-controllers dev` → Telemetry. Token blank for local dev; a remote API needs HTTPS and the server's admin token, kept in the tab's form until you leave the page |
| Delete a player's account, as when a parent says that the player is under 13 | `pnpm accounts delete <email or handle>` shows it; again with `--yes` deletes it for good (`--from test`: another server) |
| Copy the production database here | `pnpm db:pull` (`--local`: the local `wrangler dev` one) |
| Put the world's airports where the API searches them | `pnpm places load` (`--env staging`: a deployed one, `--folder DIR`: files; apps/server/README.md) |
| A checkpoint for testers: API, game, drafts of the maps, flights on the site, four apps | `pnpm test-site checkpoint` says what it would do, `--yes` does it ([ORCHESTRATOR.md](ORCHESTRATOR.md), Checkpoint) |
| Fly maps on the test site, with pictures | `pnpm test-site fly kbos hoover-dam` |
| Give test builds the maps as built here (drafts) | `pnpm places drafts [SLUG ...]` |
| Put the API on our test server | `pnpm test-site deploy-api` (`--fresh`: with an empty database; `--places`: the airports too; apps/server/README.md) |
| Copy the test server's database here, or put a copy back | `pnpm test-site backup`; `pnpm test-site restore FILE` (apps/server/README.md, Backups of the test server's database) |
| Publish our test site: the landing page, and the web game at `/play/` | `pnpm test-site deploy-web`, after the API (`--dry-run`: all but publishing; apps/server/README.md, The test site) |
| Test controllers with one the computer really sees, unplugged too | `pnpm controllers virtual`, with the Pico plugged in (Virtual controller, below) |
| See what the owner still has to check on real controllers | `pnpm controllers checks` (`--system firefox-windows`, `--json`; CONTROLLER_DB.md, To check) |
| Ship the controller database | `pnpm controllers export` (CONTROLLER_DB.md) |
| Rebuild the aircraft with their menu pictures | `pnpm models` (needs Blender) |
| Try other trees in the whole game, from library models or `.glb` files | `pnpm tree-set <set>`, then `?tree_set=<set>` (TREES.md, "Tree sets") |
| List what every controller input starts as, and where that is disputed | `pnpm controllers defaults` writes it into CONTROLLER_DB.md, Default actions |
| Name controllers from SDL's database | `pnpm controllers sdl-names` (CONTROLLER_DB.md, Names from SDL) |
| Update what free lists say of controllers (type, maker, remapped by a browser) | `pnpm controllers facts` (CONTROLLER_DB.md, Facts from free lists) |
| Redraw the ground's close-up detail (grass, dirt, paving) | `pnpm assets ground` |
| Make, change, look at or delete a 3D model as an agent | The `f-light-models` MCP tools, while the track builder runs (MODELS.md, "Working with an agent"); after changing them, `pnpm --filter race-track-builder agent-trial` |
| Rebuild the props' models from their model files | `pnpm models --files` (no Blender; the model editor does it when it saves) |
| Clean a leaf picture (specks, border, colour under the clear pixels), or pack four into one, and print the `crops` | `pnpm --filter asset-pipeline leaf-atlas OUT.png IN.png` or `OUT.png A.png B.png C.png D.png` (MODELS.md, "Polishing a forest tree") |
| Rebuild the broadleaf leaf pictures (`leafClumps.png`, `oakSpray.png`) and neutral `256 × 256` `oakBark.jpg`, and print the `crops` | `pnpm --filter asset-pipeline broadleaf-atlas [OUT_DIR]`; then the `crops` into each tree and rebuild it (MODELS.md, "Polishing a forest tree") |
| Redraw the conifers' needle branches (`coniferNeedles.png`), and print the `crops` | `pnpm --filter asset-pipeline needle-atlas [OUT.png]`; then the `crops` into each conifer and rebuild it (MODELS.md, "Polishing a forest tree") |
| Redraw the weeping willow's hanging curtain strips (`willowCurtains.png`), and print the `crops` | `pnpm --filter asset-pipeline willow-atlas [OUT.png]`; then the `crops` into `weepingWillow.json` and rebuild it (MODELS.md, "Polishing a forest tree") |
| Build a real place, terrain or world tiles | `pnpm places build <ICAO>` and others (TERRAIN.md) |
| Look under every bridge of the built city tiles for air that the game crashes in, decks without a top, and piers that end in the air | `pnpm places check-bridges` (all), `pnpm places check-bridges KBOS [km]`; `build-place` and `city-tiles` run it when they are done (AIRPORTS.md, "Under bridges") |
| How well the bridges of a city join the land: the gap in the road and the step in height at each end, worst first | `pnpm places check-bridges ends boston [--top 20] [--places NAME\|DIR]` (AIRPORTS.md, "Where a bridge meets the land") |
| Measure the steps between the chunks of a built map's own ground | `pnpm places check-seams [slug ...]` (TERRAIN.md, "Seams") |
| What stands at a place by the laser scan and by our tiles: ground, tops, what differs, two sections, in words and one picture | `pnpm places scan at LAT,LON [--radius 60] [--along DEGREES]` (apps/tools/geodata/README.md, "Scans") |
| The worst faults of a city's built tiles against the laser scan: buildings missing, too many or off their height, holes and steps in bridges, what hangs in the air | `pnpm job run NAME --heavy -- pnpm places scan rank CITY [--top 40] [--box south,west,north,east] [--kind hole,hangs]`; each line with its `pnpm shot` |
| Change maps or world tiles: build them on a copy of the live ones, look, compare, swap them in, or back | `pnpm places trial [NAME start, build, tiles, serve, compare, swap, undo, drop]` (apps/tools/geodata/README.md, "A trial beside the live maps") |
| Measure a landmark of the Tiltshift library against the laser scan and the city's own model, and take it into the city's tiles | `pnpm --filter geodata measure-landmark <city>/<name> ... [--library DIR] [--take] [--pictures DIR]` (SOURCES.md, "A landmark into a city") |
| Two flights' photos beside each other, one bluer: the numbers that give the second the first's colours | `pnpm places match-photos FIRST SECOND --box south,north,west,east` (SIGHTS.md, "Choosing a photo's year") |
| Make the streets of all built maps and world tiles again, and nothing else of them (after a change of what a street file holds) | `pnpm places streets` (20 s; `--check`: only lists what it would change; `--offline`; `F_LIGHT_PLACES`: another folder of places) |
| Count the trees on streets and buildings, and what the places weigh | `pnpm places trees`, `[slug ...] [--reach=km]` |
| Try the online store for maps (key, bucket, address) | `pnpm --filter geodata check-store` (CONTENT_RELEASES.md, Maps for players) |
| See and change the models placed on maps | `pnpm --filter race-track-builder dev`, then "Models" (MODELS.md, The editor) |
| Edit race tracks, or controllers | `pnpm --filter race-track-builder dev`, `pnpm --filter game-controllers dev` |
| Open the developer dashboard (manage dev, preview, tools, health, scripts and other local repos) | `pnpm console` (web-dev-dashboard reads `dev-dashboard.json`) |

## What pnpm check runs

- **Only what the change reaches** (`scripts/scope.ts`): the projects with a file that differs from origin/main, committed or not, and
  those that use that very file. It reads this from the sources, their imports and the paths written in them as text, because
  package.json does not tell all: the tools use files of the web app (`@web/`), and tests read other projects' files. A path put
  together from pieces (`join(web, 'src')`) is not seen: write it whole, as `'../../web/src/x'` or `'apps/web/src/x'`.
- **Everything** when core's sources, the lockfile, the root package.json, a tsconfig, the lint rules, ambient types or the check itself changed; and always
  with `--full` and on GitHub.
- **Lint:** the changed files and all whose types come from them, so a function made async is still caught where it is called.
- **The documents:** in AGENTS.md and docs/ (not docs/others) every link, heading, file and `pnpm` command has to be there (`scripts/docs.ts`, 0.2 s). Write
  a file by the end of its path, and a command of one package with it: `pnpm --filter geodata world-terrain`.
- **Not twice:** a step that passed here on the same files is not run again (`node_modules/.cache/f-light/check.json`; `--full` ignores
  it). So `pnpm ship` right after `pnpm check` has little left to do, unless the pull brought something in.
- **Quick the second time:** tsc keeps what it found beside each tsconfig (`*.tsbuildinfo`, not in git), and Node what it made of each source
  (`node_modules/.cache/f-light/compiled`). GitHub starts with neither, so there every type is worked out anew.
- **The full check on GitHub:** `pnpm check --github` (`scripts/checkOnGitHub.ts`) checks the commit you are on there, in some 6 minutes, and runs here only what needs
  a graphics card (`pnpm renders`, 1 minute). It is the usual way (Frank, 2026-12-31): the computer stays cool and free for maps, pictures and
  benchmarks. Several branches may be checked at once. `pnpm check --full` does it all here. One that would check everything here goes there by itself when another heavy run (a bake, a benchmark) keeps it waiting for 2 minutes and nothing is uncommitted.
- **The computer stays usable:** it runs at a lower priority than other programs, and each test run has at most four processes.
  A check of everything (its lint alone takes 3 GB) and the flights of `--full` go one at a time on the computer: a second, from any copy of
  the repo, says whose turn it is and waits (`scripts/turn.ts`).

## Browser preview

Wait for `Web preview ready` and open the Local or Network URL printed below it (the API can be
ready earlier). `pnpm preview` is a production build with release content; `/api` goes to the same
local Worker as dev (`API_PORT` overrides 8787), remote places and world layers (taxiways,
buildings) to the local geodata server (`GEODATA_PORT`, 8790). Output: `apps/web/.perf/preview`,
apart from the distributable `apps/web/dist`. For repeatable measurements use `pnpm bench` or
`pnpm bench --serve`. The smoke test uses software rendering; it fails on a blank 3D view and on an aircraft that does not move.

With no options it is the game as players get it. `pnpm preview --dev` builds a developer snapshot: the
latest, with the developer features, and no reload as code changes; Settings, General shows its build number and whether main
has a newer one. One by one: `--drafts` (places not
published yet, unreleased modes, aircraft and maps), `--flight-log` (save, open and play flights),
`--frame-rate` (shown from the start; its box then also has what a frame costs and where the aircraft is, which a tap selects
to copy), `--vr` (a headset's browser may enter VR). The tag at the top of the screen then says `snapshot`. Other builds in
preview mode (`pnpm desktop`) take the same names from `F_LIGHT_DEV_FEATURES=drafts,flight-log`.

A USB Quest with debugging on: `adb reverse tcp:4173 tcp:4173`, then
`http://localhost:4173` in the headset browser (the printed port throughout; VR is there with `--dev` or
`--vr`, or in any build with `?debug=1&xr=1`). Plain
HTTP on a LAN IP lacks the secure context WebXR needs. Leave debug off for performance tests.

VR on the computer, with no headset: open `http://localhost:5173/?xr=1` in the dev server
(`pnpm dev`), start a flight and choose "Enter immersive mode" (or Enter VR later). An emulated Quest 3 (Meta's Immersive Web Emulation
Runtime, `iwer`, dev only: `apps/web/src/render/xrEmulator.ts`) runs the game's own WebXR
code, so the boards, the remotes and the menus are the headset's, seen in the window with
one eye. Drag to look around; the right remote points at the cursor; a click pulls its
trigger (choose, close the guide); the right button held is its grip (carry a board). The
keyboard flies, and Esc opens the pause menu. A computer with a headset of its own uses it instead.

**Page titles** say which version a tab or bookmark is. The game's title is set in the HTML at
build time by `appTitle` (`apps/web/appTitle.ts`, from the build's mode and channel): `Cadet Flight dev`
(`pnpm dev`), `Cadet Flight preview` (`pnpm preview` and the bench build), `Cadet Flight dev` and `Cadet Flight test`
(the apps of those names; the hosted test site is `Cadet Flight test` too), `Cadet Flight Simulator` (the hosted site and the players' apps). Each tool's
title is in its `index.html`: `Cadet Flight controllers`, `Cadet Flight tracks` (the model editor adds its
own name after a colon), `Cadet Flight geodata`, `Cadet Flight apps`. The dashboard matches the game's dev and
preview pages by these titles (`titleHint` in `dev-dashboard.json`). The name itself is in `packages/core/src/gameName.ts`;
`scripts/gameName.test.ts` fails where a title, a label, a mail or a screen's text has one from before.

## Android debug build

| App on the phone | Made by | ID ends in | Maps come from | Tag at the top |
|---|---|---|---|---|
| Cadet Flight dev | `pnpm android --dev` | `.dev` | this computer's Geodata, over Wi-Fi: every airport in the world with its scenery, places not published yet | `android-app-dev` |
| Cadet Flight test | `pnpm android --test` | `.test` | the Test store, `maps-test.frank-orellana.com`, and the test server's API, `api-test.frank-orellana.com`; Boston's scenery is packed | `android-app-test` |
| Cadet Flight | `pnpm android` | `.debug` until it is in a store | the players' store alone; there is none yet, so only what is packed | none |

They install side by side with separate saved data. To try a change at once, open the dev server in the phone's
browser instead (tag `...-dev`).

Which build is it?

- **While building:** the first and last lines name the app, its version and where its maps come from.
- **Build number:** how many commits `main` has up to that one, the same for the web and every app: the higher is the newer.
  Commits not pushed yet can share a number with another copy's; the whole version (`0.2.0+2036.752fa451`: the tag's tooltip, reports,
  the build's output) has the commit too. A copy without the full history has no number.
- **In the game:** the tag at the top, with the build number under it (`2036`; `2036*` had changes not committed). Previews
  show it too; the dev server's is as of the page's last load.
- **On the phone:** the app's name under its icon, and Android's App info, such as `0.2.0-test+2036`; it is Android's version code too, so an older build does not install over
  a newer one (`adb install -r -d` does).

The dev app is a snapshot: it does not follow the code, but what it asks for comes from the servers as they are now. It needs
the dev server and Geodata of the dashboard running, and the phone on the same Wi-Fi; no cable, no pairing. Without them it has the
places packed in it. The computer's addresses are built in
([below](#this-computers-addresses)): when the router gives it others, build again, or keep them the same in the router. The same goes for a browser: `http://<this computer>:5173` (dev) or `:4173` (preview), scenery included. VR alone
needs a secure page, so a cable and `pnpm devices`. The dev and preview servers let any device on the network read the scenery (Frank,
2026-12-25; `placesProxy.ts`); the map tool itself, and all that changes something, is for paired devices.

The test app shows all the Test store has, released or not. The search for any airport in the world is the API's
(`GET /v1/places?q=`, apps/server/README.md): our test server's in the test app; the players' own has none yet. Scenery is made as
someone flies there, which only Geodata does so far, so away from the store's own maps there is a runway on bare ground.

The test app takes Boston from this copy's Geodata, and builds there every tile in reach that is missing or in a format of
before: some 10 minutes the first time, seconds after that. To save it, set `F_LIGHT_PLACES` to the
`apps/tools/geodata/data/places` of a copy that has them (what is missing is then built in that copy).
Sizes on 2026-12-25: test 137.2 MB, of which Boston's scenery is 142 MB (its 3D model 94 MB); the players' own 46.6 MB.
The test app is saved as `.cache/android/cadet-flight-test.apk`; `pnpm smoke android SERIAL --test` tests it.

The APK requires Android 11 (API 30) or newer. Use the kPad for minimum-version tests.
Use the BV4900Pro only with the browser (`pnpm bench --on BV4900ProUS0007641 --preset low`), for stress and regression tests, not as a target (DECISIONS.md, Target device).

Run `pnpm android` with JDK 21, Android SDK platform 37 (`sdkmanager
"platforms;android-37.0"`), build-tools 36.0.0 and platform-tools. Set `JAVA_HOME` and `ANDROID_HOME` and put adb on PATH.
Without `JAVA_HOME` it looks for JDK 21 under `.cache/android/` of this copy or one beside it; on Windows also for the SDK
under `%LOCALAPPDATA%\Android\Sdk`. The checked-in Gradle wrapper downloads Gradle.
Capacitor sync generates the local Gradle project paths after pnpm installs packages.

Each builds `apps/web/dist-android` in Android mode with no remote API (but the dev and test apps', and no remote places in the players' own),
checks branding, syncs Capacitor and assembles a debug APK. A preview being served stays as it is. From Android 17 the dev app
asks to reach the home network: refused, it has only what is packed. The debug ID is `com.cadetflight.simulator.debug`; the base ID is
provisional until Play registration; the debug key belongs to the build machine.

### This computer's addresses

The dev apps, Android's and Windows', know this computer by all its addresses: by cable, and by Wi-Fi for when the cable fails.
Write them in `~/.f-light/addresses.json`, the best first; not in the repo, which is public:

```json
["192.168.0.10", "192.168.0.11"]
```

Without that file a build takes those the computer has then, by cable before Wi-Fi. `--server=http://...` wins, and is then the
only one. The players' and test apps have none of them.

The app asks all at once whether our server is there (the API's `/v1/health`; Android also App updates' `/apps.json`), and takes the first in the
list that answers within 1.5 s, else whichever answers within 4 s. When it stops answering, it looks again and goes on at another, with no restart; what
is on its way for more than 3 s counts as that. When none answers, the app has what is packed, and looks again when it next needs something, 5 s later
at the earliest (`packages/core/src/serverChoice.ts`). What is downloaded and saved is the same at every address.

### Updating from the phone

No cable, no adb: `apps/tools/app-updates` (port 4320; App updates in the dashboard) gives the phones and computers of the home network the newest dev and test app, for Android and Windows.

- **What it gives:** `pnpm android --dev`, `android --test`, `desktop build --dev` and `desktop build --test`, in any copy of the repo, keep their build in `~/.f-light/apps` when nothing in it is uncommitted
  and no newer one is there.
- **In the dev app:** Settings, General, App updates: what is on the phone, what is newer, Update. It updates the test app too, or installs it. Android asks
  before each; the first time it also asks to allow the dev app to install apps. Settings and flights stay. The dev app closes when
  it updates itself: open it again. Google Play Protect may offer to scan the app: that sends it to Google; More details, Install
  without scanning does not, but asks for the phone's PIN or pattern.
- **The first time, from a browser, or for Windows:** `http://<this computer>:4320`. For Windows, the installer or the portable exe; a newer one is
  downloaded there again and put over the old.
- **Build the newest `main`:** a button on that page (Build it… in the app opens it), for devices paired with the dashboard only. It builds in a checkout of
  its own, `.cache/android/main`, so nobody's edits are in it; the test app's Boston is copied from the copy of the repo here
  whose Geodata has the newest build of it (the log says which).
- **Safety:** other networks get no answer. The dev app installs only those two apps, signed with its own key: the download is not encrypted.
  The code and the permission are in `android/app/src/dev`, which no other app is built with.

With an unlocked device and USB debugging authorized:

```sh
adb devices -l
adb -s SERIAL install -r apps/web/android/app/build/outputs/apk/debug/app-debug.apk
pnpm smoke android SERIAL
```

The test stops and starts only the debug app, keeps its saved data and connects
Playwright to its WebView through a temporary adb forward. Start with a fresh profile
or the free flight selection, on-screen sticks on and in-game sound above zero; leave the
device unlocked and untouched. It taps Fly, checks WebGL, moves both sticks at once and checks
horizontal recentering, then Web Audio suspension after Home in flight, resumption on return and
native Back opening the menu (audio context state, not speaker output).

Release builds are shrunk by R8, which debug builds are not: after changing native code or
plugins, try a release build too (`gradlew assembleRelease`, signed with the debug key).

## Desktop app

`pnpm desktop` builds the preview configuration into `apps/desktop/dist` and opens it through
`flight://game/` with no web server (not packaged, its own saved profile; Electron downloads on
first use). For local API features and the smoke test, leave `pnpm preview` or `pnpm dev` running,
or `pnpm --filter @f-light/server dev` in another terminal (a custom `API_PORT` in both).

### Windows downloads

Three apps, which install side by side, as Android's: each has its own name, Start menu entry and saved profile.

| | Maps and servers | Folder in `apps/desktop/out` |
|---|---|---|
| `pnpm desktop build`: Cadet Flight Simulator | only what is packed; no servers (the app answers 404) | `players` |
| `pnpm desktop build --test`: Cadet Flight test | the Test store's, Boston's scenery packed; our test server's API, which has no sign-in yet | `test` |
| `pnpm desktop build --dev`: Cadet Flight dev | this computer's dev server, API and Geodata, over the home network ([its addresses](#this-computers-addresses)) | `dev` |

Run them on Windows. Each builds the game, checks branding and every packed place, and has electron-builder
(`apps/desktop/build.ts`, DECISIONS.md, Desktop) replace its folder's files. For the players':

- `cadet-flight-setup-<version>.exe`, the installer: one click, no administrator, for the current Windows
  user, with a Start menu entry.
- `cadet-flight-portable-<version>.exe`, the game in one file. A build's first start unpacks it into
  `%LOCALAPPDATA%\Cadet Flight Simulator portable` (410 MB) and shows a progress bar for some 6 s; later
  starts take under a second. A newer build replaces the older one there; delete the folder
  with the exe when done with it.
- `win-unpacked/`, the app in both, whose `cadet-flight.exe` the smoke test flies.

**On Linux** the same `pnpm desktop build` makes the players' app alone, `cadet-flight-<version>.AppImage`: the game in one file,
for a player to mark as executable and open. It needs no libfuse2, which today's Ubuntu leaves out. Its page is kept in a sandbox as on Windows
where the system lets a program make one; where it does not, as Ubuntu since 24.04, the app starts without it rather than not at
all (electron-builder's start script decides). It does not update itself yet. The **Linux app** workflow builds and flies it when
`apps/desktop` changes, and by hand.

The last lines printed are the two files with their sizes. An app installed and portable share one
profile, a folder of its name in the user's app data. The build number is the last part of the files'
version in Windows' Properties, and in the tag at the top of the game. CI builds the players' on every pull
request, and flies the app installed, and unpacked by the portable exe. They are unsigned (Windows
SmartScreen warns; todo/platforms.md, Packaging).

**The servers.** The page of the dev and test apps asks its own address (`/api/v1/...`, `/places-dev/...`), and the main process
sends that on to the servers written into the build (`servers.json`), nowhere else (`apps/desktop/servers.ts`; the rule and its tests:
`policy.cjs`, forwardTarget). So the content security policy and the servers stay as they are. Which of this
computer's addresses the dev app uses is decided there too. Sign-in cookies stay in the main process, and go along to another address.

**Auto-update.** Build with `FLIGHT_UPDATE_URL` set to the https folder the update files will be
served from, for example a `desktop/windows/` folder beside the places on R2:
`$env:FLIGHT_UPDATE_URL = "https://<your host>/desktop/windows/"; pnpm desktop build` in
PowerShell. The address goes into the app, and the build prints the three files to upload to that
folder: `latest.yml`, `cadet-flight-setup-<version>.exe` and its `.blockmap`. Upload each new version's
three (the new `latest.yml` replaces the old one; older installers can stay). An installed copy
checks the folder's `latest.yml` at each launch, downloads a newer version in the background and
installs it when the game is closed, showing nothing (`apps/desktop/update.cjs`). It never checks
when Steam starts it, and a build without the variable never checks. A new version needs a higher
`version` in `apps/web/package.json`, or it is not seen as newer: `pnpm version:bump` (or `minor`, `major`,
`0.4.0`) raises it there and in the desktop app and core together. Without the variable, the build
says so and the installed app does not update itself. The portable exe never does.
Windows tells apps apart by their id: an installer of another id adds a second app and leaves the first as it is, which would then find the same update at
every launch. So no build with another id or name may ever have been given this folder; the apps called f-light, until 2027-01-02, had none.

The shell's rules are in `apps/desktop/policy.cjs`, tested by `pnpm --filter @f-light/desktop test`
(part of `pnpm check`): the content security policy (the game's origin plus `origins.json`, which
both desktop builds write from the mode's `VITE_API_URL` and `VITE_PLACES_BASE_URL`), https links
to the system browser, the Steam build (`SteamAppId`), and F11 full screen kept in `window.json`.
The packaged game has no menu and no developer tools. The page sees only `window.fLightDesktop`
(`preload.cjs`). The session and the sign-in through the browser: `signIn.ts` (docs/ACCOUNTS.md).

Both desktop tests use temporary profiles. They check launch mode, sandbox, bundled
catalog, the preload API, API availability or isolation, fullscreen on and off, free flight, mute on hide
and minimize, and audio restoration, and relaunch to verify the saved welcome choice.
The Windows job runs, with software rendering, on pull requests, pushes to main and manual Check runs.
To retest an existing folder: `node apps/desktop/smoke.ts "<full path to cadet-flight.exe>"`.

Before packaging, check which generated tiles are present (a clean checkout has none). Every
listed place must be shippable and match the manifest's sizes and SHA-256 hashes; unlisted place
files fail the build. The command prints uncompressed sizes by folder. On 2026-12-17 one copy's
Windows build was 408.00 MiB: 357.60 MiB Electron and the shell, 26.50 MiB five places, 3.98 MiB
generated tiles.

## Several agents on one computer

The PC ran out of memory about 20 times from 2026-12-19 to 26, with several heavy runs at once. So:
- **One agent or person to a copy:** two at work in one overwrite each other. `pnpm copies` lists the copies beside this one with
  their holder, branch, and uncommitted and unpushed work. `pnpm copies lock 2 --by "Codex: controllers" --why "..."` takes one for 8 hours
  (`--for 2d` for longer; the same name again extends it), `pnpm copies unlock 2 --by "Codex: controllers"` gives it back once your work is
  pushed. A copy that nobody holds but that has work in it is refused too, as the lock may just have run out: ask whose it is, and
  use `--force` only if it is yours. The lock is an agreement, not a barrier: nothing stops an edit in a copy you don't hold. A copy whose `pnpm` does not
  know the command is behind: run it from another copy, or pull. Ports, devices and heavy runs are shared by all copies.
- **The copy on the Pavilion**, for heavy work away from this PC (Frank, 2026-12-31): `pavilion` in `pnpm copies` is
  `C:\dev\flight-simulator\cadet-env-offload` on that laptop (8 cores, 31 GB; Node, pnpm and Playwright's Chromium are there).
  - Take and give it back **from this PC**, with the same lock file as the others: `pnpm copies lock pavilion --by "..." --why "..." --for 30m`,
    `pnpm copies unlock pavilion --by "..."` as soon as the job ends.
  - Run in it: `ssh pavilion-lan "cd C:\dev\flight-simulator\cadet-env-offload; git pull --rebase; pnpm tree-set"`. Its shell is PowerShell 5.1:
    `;` between commands, no `&&`. Away from home the host is `pavilion`. Files: `\\192.168.1.249\dev\flight-simulator\cadet-env-offload`.
  - **Gemini goes first**, for trees and models (`pnpm tree-set`, `pnpm models`, `pnpm check --full`, `pnpm shot`). The orchestrator's workers
    take it when it is free, for short jobs.
  - It has no built maps. For a picture of a real one, lend it this PC's places server for the length of the command:
    `ssh -R 8790:127.0.0.1:8790 pavilion-lan "cd C:\dev\flight-simulator\cadet-env-offload; pnpm shot woods --out C:/dev/flight-simulator/woods.png"`
    (Geodata must run here), then fetch it with `scp pavilion-lan:C:/dev/flight-simulator/woods.png .`. `--map town` needs no server.
  - One heavy job at a time there: with a picture and a tree set beside it, `pnpm check --full` (7 min) failed a screen on a 15 s wait that takes
    10 s alone. A tree set takes under 2 min.
  - To try a tree set without touching the shared trees there, set `$env:F_LIGHT_DATA` to a folder of your own first.
  - Leave it clean, on `main`, when you unlock it. No `pnpm bench --on pavilion` while someone holds it: look with `pnpm copies` first.
- **A script of your own that opens the game** starts its browser with `launch()` from `apps/web/e2e/game.ts`, never with
  Playwright's own `chromium.launch()`: without its options Chromium draws the game with the processor (9 of 16 cores). One page at a
  time, none during a `pnpm check --full`; close it, and delete the script when done.
  Its profile is in `f-light-browsers` in the temporary folder; what a stopped browser left there goes a day later.
- **A trial of other versions or a second install** (a compiler, a bundler) goes by itself, with nothing heavy beside it: one took 19 GB.
- **Windows opened by tests** do not take the keyboard and go to the screen named in `~/.f-light/test-screen` (part of its
  name: `O34` on Frank's PC), or without that file to one that is not the main display. The desktop app does so with `--aside`
  (`pnpm smoke desktop` passes it; an app built before 2026-12-31 does not read the file).
- **A new copy** beside the others: `git clone git@github.com:frank-orellana/f-light-simulator.git cadet-env-3`, then `pnpm bootstrap` in it.
  Not in Git: for work on scenery, copy `apps/tools/geodata/data` from another copy too (1 to 5 GB; copy 0
  has the newest), or the new copy builds what is missing. The servers on 5173, 8787, 8790 and 5190 belong to one copy: use them, or other ports.
- **What is slowing it:** `pnpm load` lists the busiest programs and the copy each belongs to. The dashboard's "Load watch"
  (`pnpm load --watch`) writes the same to `~/.f-light/load.log` when the computer struggles; `pnpm load --log` shows it.
- **When it is hot:** the first line of `pnpm load` also gives the processor's and the graphics card's temperature. When
  it says HOT, start nothing heavy on it (checks, builds, bakes, benchmarks) until it is cool again (Frank, 2027-01-01). Light work, and
  benchmarks on the phones, the tablet, the Quest and the laptops, go on meanwhile. The dashboard's "Heat watch" (`pnpm load --heat`)
  decides: it reads both every 2 s and calls it hot when the average of 3 min reaches 95 °C, of 10 min 92 °C or of 20 min 85 °C,
  until the average of 10 s is back at 75 °C. `pnpm job --heavy` waits by it before it starts; what runs is not paused, its next steps neither (Frank, 2027-01-01).
  Light work of more than some ten minutes goes through `pnpm job run NAME --long`: it starts after the heavy jobs that wait for the computer to cool, which it would keep warm.
  Without the watch one reading decides, hot from 85 °C. In `~/.f-light/heat/`:
  - `~/.f-light/heat/settings.json`: the times, limits, 75 °C and days kept; a change counts at once, but for `everySeconds` (restart it).
  - `~/.f-light/heat/events.log`: a line at each event, `… HOT processor: 3 min average 95.3 °C, limit 95; …` or `… COOL …`. To listen: `tail -n 0 -F` on it.
  - `~/.f-light/heat/now.json`: the last reading and averages. A file for each day, such as `2027-01-01.csv`, has every reading, to plot.

  The processor's figure
  is the board's own sensor, the only one Windows gives without administrator rights; the processor's limit is 95 °C.
- **What each worker does:** `pnpm workers` (`--watch`), and in which copies of the repo, from the logs of the agents the orchestrator started (ORCHESTRATOR.md).
- **What each conversation cost:** `pnpm workers --usage --hours 400`: steps, summaries, size and cost a step, sessions and workers.
- **Long commands, without a waiting loop of your own:** `pnpm job run NAME [--heavy | --long] -- COMMAND...` runs one command (several:
  repeated `--step "..."`, which end at the first that fails), all output in `~/.f-light/jobs/NAME.log`. It runs in the
  foreground: put that call in the background with your own tool. Then `pnpm job wait NAME` (give the call 240 s): it returns
  when the job ends or after 230 s at most, in up to six lines: state, how long it ran and waited and why, the failed tests
  or errors of `pnpm check` and `pnpm check --github`, the WORSE lines of `pnpm bench`, the result of a place build, otherwise
  the last lines. Exit code: 0 done, 1 failed or lost, 3 still running, 2 no such job. `pnpm job` lists the jobs of all copies.
  `--heavy` (checks, builds, bakes, benchmarks on this PC): before each step it waits until the PC is cool (above), 6 GB are free and no other heavy job or `pnpm check` runs; a job that ended without tidying up holds nobody back. After 6 h in which the PC did not cool, it fails with "not started".
  `--long` (light work of more than some ten minutes: many pictures, a long test run, a download that is unpacked): it starts once no heavy job waits for the PC to cool, at the latest after 2 h.
  A half-hour light job once kept the PC too warm for a heavy one, which waited over an hour (1 January 2027). Short light work needs neither.
  ```
  > pnpm job wait hot-try --max 20
  hot-try: still waiting to start · ran 3 s · waited 20 s (cooling 20 s)
  step 1 of 1: echo cooled
  cooling: processor 84 °C, graphics card 29 °C (processor: 20 min average 85.2 °C, limit 85; waits for 75)
  log: C:/Users/<you>/.f-light/jobs/hot-try.log
  ```
- **What the work cost, by kind, and whether a change made it cheaper:** `pnpm workers --cost --since 05:00 [--until 09:00]`
  (or `--hours 4`; times are this computer's, or UTC with a `Z`) adds up every conversation's answers: waiting and reading logs,
  devices, pictures, bakes, checks and so on, and the caches that expired. `--save NAME` keeps the report in `~/.f-light/cost/`;
  `--compare NAME` sets this period beside it, first in figures that do not grow with the amount of work (shares of all tokens,
  weighted tokens per worker step, per worker hour and per merged commit, expired caches per worker hour, looks per job).
  `pnpm job` and `pnpm devices starts` are kinds of their own and count as waiting and as devices there. The baseline before
  these two: `before-2027-01-01` (2027-01-01, 05:00 to 09:00 ET): `pnpm workers --cost --hours 4 --compare before-2027-01-01`.
  A kind is guessed from a step's calls, and a worker's hours leave out pauses of over an hour.

## Browser test tools

`bench`, `shot`, `prof` and `smoke preview` need Playwright's Chromium, once:
`pnpm --filter @f-light/web exec playwright install chromium` (`pnpm bootstrap` does it). Their
pictures and numbers go to `apps/web/.perf` (not in git); what devices measured, to
`~/.f-light-sim/perf`, shared by the repo's copies. More on them: PERFORMANCE.md.
The smoke test also takes `--browser firefox` or `--browser webkit` after a
`playwright install firefox` or `webkit`, as GitHub does on pull requests and pushes to main.

## Pictures
`pnpm shot` takes a view (`chase`, `cockpit`, `ground`), a scene of the benchmark
(`houses`, `woods`, `overview`…), a place on the map (`--at x,z --away 60 --up 35`) or a camera
(`--eye=x,y,z --look=x,y,z`; the `=` is needed when the first number is negative). `--aircraft`, `--preset`, `--season`, `--map`, `--size`,
`--tree-set` and `--tree-near` (TREES.md, "Tree sets") change the rest; `--ui` keeps the buttons. With `--at`, the camera looks into the sun, so shadows fall
towards it and show; `--sun behind` hides most of them behind what casts them.

### Pictures compared, and questions about them
A picture that an agent opens stays in its context and is paid for again at every later step: about 30k tokens in a worker's life, 14 to 22 % of
all that workers cost (30 December to 1 January). So let numbers decide first, then words, and open one yourself only when neither settles it.

1. **Numbers:** `pnpm shot --views views.json --before SIDE --after SIDE` takes every view twice and compares. A side is a places server's port (a trial of
   maps), a copy of the repo beside this one (`cadet-env-2`), or both (`cadet-env-2:8791`). It prints each view's share of changed pixels, its largest single change and where
   that is, and which way the colours went. The same version twice gives up to 0.05 %, far from the start too. Without `--after` it keeps the pictures of now; later `--after` with the same `--out` compares with them.
2. **What is allowed** depends on the change, and the command fails (exit 1) when it isn't so:

   | Change | Say | Rule |
   | --- | --- | --- |
   | Faster, or the code put differently | `--same` | no view differs |
   | A fix in one place | `"changes": true` at its views, and some views elsewhere without it | those differ, the others don't |
   | The look of everything (light, lawns) | nothing | no limit: read the numbers, then ask |

   The same is: up to 0.1 % of the pixels, and no single change over 0.03 % (some 16 x 16 pixels of 1280 x 720: 6 m at 300 m). The share alone would let a whole house go missing.
3. **Words:** `--ask "Is anything new a fault?"` shows each view that changed (the six that changed most) to a short-lived reader of its own, whole and its largest change from near, and prints
   its answer: 5k to 10k tokens, none of them a picture's in your context. `pnpm shot a.png b.png --ask "..."` asks about files, `pnpm shot woods --ask "..."` about a view taken now.
   Ask one plain question, about a close view: three planted faults were all found from near, but on a whole sheet a floating building was missed by every model tried.
   A reader says what is there, not whether it is beautiful: for that, look at one sheet. What it cost is kept in `~/.f-light/picture-questions.jsonl`.

`--map` (also of `pnpm bench` and `pnpm prof`) takes its places from the geodata server on 8790, and stops when that has no such
map. For a place built only in another copy, start that copy's server (`PORT=8791 node src/server.ts` in its `apps/tools/geodata`)
and run the tool with `GEODATA_PORT=8791`. `--map town`, the made-up airfield with the kart circuit, is whole inside the game and needs no server.

## Storyboards
`pnpm storyboard` plays "How to fly" on a screen and in VR (the emulated Quest), every other training lesson on a screen, the VR menus and the radio in VR,
and keeps a picture of each step. Name boards to play only those (`pnpm storyboard drone-hover`; `--list`: all). The page it prints (`index.html`, no server
needed) steps through them: arrows, Space to play, C to compare with the run before. `--note "..."`
names a run, `--view` opens the page only, `--aircraft kestrel` flies the Kestrel. `--plain`: the scene without texts and instruments.
Runs go to `STORYBOARD_DIR`, else `D:\dev\flight-simulator\storyboards` on a computer with that
folder (shared by the repo's copies), else `apps/web/.perf/storyboards`; about 6 MB each. `--keep 5`
deletes all but the newest five, `--clear` all. After changing a lesson or VR, run it with a note so Frank
can look. New ones: an entry in `apps/web/e2e/storyboards.ts`. It skips steps, so lessons end at 0%.
Not shown: both eyes and the frame rate (`pnpm bench --on SERIAL --vr`, nobody wearing the headset), nor blur and comfort, which need someone in it.

## Lessons
`pnpm lessons` reads the lessons in plain words, from their data and the game's texts, without playing them. Alone it
lists the tracks, each lesson's id and its number of steps. `pnpm lessons rc-plane-controller` prints the lesson's steps
in order: the big message, the card, the labels on the aircraft, what is held neutral and what the autopilot flies,
the stick cue, the goal with its units, each fail and where it goes back to, the message after, and whether the scene
is new or fades. `--all` prints every lesson; `--lang es` gives the words in Spanish. `--open` writes
`lessons-en.html` (or `lessons-es.html`) beside the storyboard runs, each step a row with its storyboard picture where a
run has one (matched by its lesson and step id; flat and VR both, each from its newest run), and opens it. `pnpm check` tests that every lesson reads
in both languages with no missing text (`scripts/lessons.test.ts`).

## Virtual controller
`pnpm controllers virtual` tests with a controller the computer really sees: a Raspberry Pi Pico 2 W on
USB that poses as a RadioMaster Pocket (EdgeTX's ids, name, 8 axes and 24 buttons), moved by the test
(`apps/tools/virtual-controller`). Most tests belong in `pnpm playthrough` (a controller made inside
the page, quicker, runs anywhere); this is for what that skips: each browser's own ids and axis
order, the shipped mappings matched to them, and a cable pulled out.
It plays `inputs` (every axis and button), `known` (the built-in setup), `guided` (the guided
calibration, saved and reloaded), `unplug` (in flight, Chromium only), `capture` (an input
added in the controller manager) and `record` (its Record, over a mapping with pitch the wrong way
round), in Chromium and Firefox, hidden. Windows only so far, and one test at a time.
It says nothing about a real radio: which channel a stick is on, and which way, is what we made it send.
While plugged in, the game sees it as a radio at rest.
If Firefox alone stops listing it ("the browser never lists the controller"), replug it, or run `unplug`,
which reconnects it: seen once, 2026-12-24, cause not known.
A new Pico: hold BOOTSEL while plugging it in, copy CircuitPython 11 for the Pico 2 W
(circuitpython.org) onto its drive (or `picotool load -x FILE.uf2`), run
`pnpm --filter virtual-controller firmware F:` with its new drive's letter, and replug it.

## Render guard
A Vue template that reads a value changing every frame renders its whole component every frame: it
loads the computer, and open dropdowns flicker. In dev builds of the game, the controller app, the
geodata UI and the track builder, and in the game's preview builds (as a warning in Telemetry, for
phones and headsets), `apps/web/src/dev/renderGuard.ts` names any component that renders
over 15 times a second for 2 s, once, in the console. Fix it with `<Live>` (`ui/Live.vue`) around what
changes. A small component that only shows such values says so with `defineOptions({ live: true })`;
it may not hold a plain `<select>`. `pnpm renders` visits the game's menus, setup, flights, a lesson and
a race, and the controller app, with pretend controllers, in under a minute; `--shots` keeps pictures.
A new screen with live values: add it to `apps/web/e2e/renders.ts`.

## Devices
USB phones and headsets are shared: `pnpm devices lock SERIAL --why "..."` before driving one,
`pnpm devices unlock SERIAL` after; respect others' locks (`pnpm devices status`). The lock turns a
phone to landscape; size its page with `phoneView` (`apps/web/e2e/game.ts`), never a fixed wide
size, which leaves the screen half painted. **Lock for a round, not for hours**: two workers' runs on one device at once spoil both, and a long lock keeps the others waiting.
`pnpm bench --on` locks and unlocks by itself; a lock is the copy's, so two workers in one copy are not kept apart. **Before each round, and after the last one, close the tabs and
pages that runs left on the device**, also when a run failed: one left open skews the next run. Look, don't
assume: a device that drops off USB takes the connection with it, so its run cannot close its tab, and each new
try opened one more (four on the kPad, 2026-12-29). `pnpm bench --on SERIAL` closes the benchmark's leftover
tabs before it starts; a script of your own lists them first:
`adb -s SERIAL forward tcp:9333 localabstract:chrome_devtools_remote`, then `curl 127.0.0.1:9333/json/list` and
`curl 127.0.0.1:9333/json/close/ID`, and `adb -s SERIAL forward --remove tcp:9333`. On the Blackview, the kPad
and the S21 you may close old tabs too. Measure the S21 at 120 fps, never at 60, which hides what got slower: its
Chrome is held at 60, our app is not (docs/PERFORMANCE.md, "Measure the S21 Ultra at 120 fps"). A phone that `adb devices`
misses though it is plugged in: `adb kill-server`, then `adb start-server`. It drops devices joined over the network (the
Quest: `adb connect` again) and stops what others run on a phone, so ask first; a phone may want its prompt accepted again.

**Over Wi-Fi, with USB only to bring Wi-Fi back** (Frank, 2026-12-30; the kPad has both on, and drops off USB now and then). Work through the
Wi-Fi address, and plug in or use the USB one only when that is lost:
```
adb connect 192.168.1.237:5555                            # the kPad; then: pnpm bench --on 192.168.1.237:5555
adb -s T102664GB21394591939 tcpip 5555                    # refused, as after a restart of the tablet: over USB, then connect again
adb -s T102664GB21394591939 shell ip -f inet addr show wlan0   # no answer: its address may have changed
```
- On USB too, `adb devices` shows it twice, and a lock holds only the name it was taken with: **always lock and check the USB serial**, whichever you use.
- `adb reverse` and `forward` work over Wi-Fi as over the cable, so pages still open at `127.0.0.1`; each name has its own list of them.
- `adb kill-server` drops every Wi-Fi device: connect again.
- The kPad: measure memory and loading over Wi-Fi. During a start its USB link can reset (5 of 8 starts of one build, none of another with as little memory
  left: 0.1 to 0.3 of 3.7 GB, in both). Neither adbd nor the tablet restarts, and lmkd kills only background apps; the cause is not known, `dmesg` may not be read.
- "disallowed connect to tcp:5300" from the Quest can take the adb server down for every device, those of other workers too. If `adb devices` then
  shows none or does not answer: `adb start-server`, and `adb connect IP:5555` for each device on Wi-Fi.

### Starts on a device
`pnpm devices starts DEVICE` (`s21`, `kpad`, `quest`, `blackview` or a serial) starts the game a few times on one device and prints a line a
start and a table; no start loop of your own, and no reading of its logs. It locks the device and unlocks it after, also when a start fails,
joins it over Wi-Fi where it was there before, closes the tabs of ours before each start and after the last, and puts the browser's profile
and `adb reverse tcp:5173` back. The starts themselves: `apps/web/e2e/starts.ts`; it builds with the bench's code (`builds.ts`). For the
fps of each scene use `pnpm bench --on`; for why a frame was long, `pnpm bench --first --why`.

- `--build` (several: in turns, A B B A, 4 starts each unless `--runs` says): `here` (the default, built now), a commit or branch, another
  copy's folder, a built folder or an address. A build is heavy: `pnpm job run NAME --heavy -- pnpm devices starts ...`, in the background.
- `--map`, `--aircraft`, `--preset`, `--runs 3`, `--seconds 20` (of the flight), `--menu 10`, `--warm` (keeps the caches), `--app` (the S21 at 120 fps).
- `--vr menu|flight` on the Quest (its browser is started anew before each start), and `--lost`: the pictures that lose their depth.
- Never wrap it in `timeout`: a stopped run puts nothing back. Run it again, which does, then `pnpm devices unlock SERIAL`.

Columns: medians of the starts that worked (least to most for the two times); `Fly→scene` until the headset shows the world, `Fly→flight`
until the loading screen is gone; `late`: frames missed at the screen's usual rate; `stale`: VrApi's, from Fly to the end. Errors of the
console and the graphics are printed below, and everything is kept in `~/.f-light/starts/`. Exit code 1 if a start failed.
```
> pnpm devices starts quest --vr menu --lost --build <mainT> --build <mainU> --runs 1 --seconds 15
1/2 mainT: scene 3.99 s, flight 4.46 s, 70.2 fps, 1 over 50 ms, 0 lost
2/2 mainU: scene 3.65 s, flight 2.63 s, 70.4 fps, 1 over 50 ms, 0 lost

quest (192.168.1.243:5555), the usual map, high, cold, VR from the menu, first 15 s of the flight
build  starts  Fly→scene s  Fly→flight s   fps  >50 ms  late  longest ms  stale  lost pictures  errors
mainT     1/1          4.0           4.5  70.2       1    26         114     96              0       0
mainU     1/1          3.6           2.6  70.4       1    24         167    119              0       1
error: [.WebGL-0x...]GL ERROR :GL_INVALID_OPERATION : glDrawElements: Texture bound to texture unit 4 ...
All of it: C:\Users\<you>\.f-light\starts\2027-01-01T14-53-55-quest.json
```

### VR with nobody wearing it
Starts into VR, timed: `pnpm devices starts quest --vr menu` ("Starts on a device" above).
`pnpm bench --on SERIAL --vr --preset high --only woods,flight` does all of this (`apps/web/e2e/vr.ts`): the numbers come in
the terminal and in `pnpm bench --history --device quest` under "VR", both eyes at each scene in `apps/web/.perf/shots/vr`: look at them, as
a scene with half of it missing can be the faster one. `--map marshfield` streams the scenery as a player has it, `--map kbos` is Boston. A tree set in a copy inside
`f-light-wt` needs `F_LIGHT_DATA=C:/dev/flight-simulator/data`, for this command only (apps/tools/geodata/README.md, Env vars). By hand, or in a script
(`browserTab` in `apps/web/e2e/usb.ts` does the first two steps):
1. **Awake and "worn":** `adb -s SERIAL shell am broadcast -a com.oculus.vrpowermanager.prox_close`, again each minute: a headset lying still is
   put to rest, and pages then get no frames. `prox_open` undoes it. On USB also `svc power stayon true`; asleep, `input keyevent KEYCODE_WAKEUP`.
   A dialog about travel mode or the position in the room is answered in the headset, by Frank.
2. **The page:** at `http://localhost:5173` through `adb reverse`, to the dev server or to any build
   (`adb reverse tcp:5173 tcp:PORT`): its browser asks the wearer once for each address before it allows VR, and has for this one. Any other needs Frank.
3. **Into VR:** a click on "Enter immersive mode" that counts as a person's: Playwright's `page.click`, or devtools' `Runtime.evaluate` with
   `userGesture: true`. With `?bench=manual`: `await __bench.enterVr()`, then `run(NAME)` or `show(NAME)`, and `await __bench.leaveVr()`.
   Entered again soon after leaving, it starts only 5.5 s after the leaving. No frames and `session.visibilityState` `hidden`: the headset's home is in
   front (`input keyevent KEYCODE_HOME` does it); end the session and enter again.
4. **The head** is where the headset lies. To look straight ahead set the VR camera's `position` to 0 and its `rotationQuaternion` to none
   (0, 0, 0, 1), once: nothing moves it while the headset lies still. `__bench` does it at each scene.
5. **Both eyes:** `adb -s SERIAL exec-out screencap -p`. Each half is turned by 21°, the left one to the left and the right one to the right, as the
   panels are in the headset: a slanted horizon there is no fault. The bench turns them upright.
6. **How it goes:** `adb -s SERIAL logcat -s VrApi`, a line a second: `FPS=` shown of the target, `Stale=` frames that came too late,
   `App=` the GPU's time for a frame, to read with the clock beside it (`/599MHz`: it changes with the load), `GPU%`, `Temp=`.

**When a page in VR gets no frames or is not reached** (Quest, 2027-01-01): `pnpm devices browser SERIAL`, and before each run that enters VR
its own way (about 6 of 20 such runs, each straight after another one, had their page left in the background; with this before each, hardly any). What it cures:
- A dead page (empty address in `/json/list`) lets no one connect over devtools, for every map alike; `/json/close` does not remove it, a restart does.
- Each start of the browser with `monkey` adds a window, and the headset's shell opens the old ones again after a `force-stop`. Only one of them has the focus. Closing a window's last tab closes it.
- After a crash of the headset's shell (`vrshell`, seen once) the browser may run with no window: "Could not find TabModelList".

**A film of what the headset shows**, for what comes and goes in one picture: `adb -s SERIAL shell screenrecord --time-limit 25 --bit-rate 20000000 --size 2048x1096 /data/local/tmp/a.mp4`,
then `adb pull`: about 80 pictures a second, with their times. `screencap` takes 4-5 s each over Wi-Fi.

A person is still needed for comfort, blur, how the remotes feel, and any question the headset asks.

### Check the next Chrome (Beta)
Chrome can refuse shaders that the Chrome before it took: from 160 on, it did so to every one of ours with shadows. So run
the whole game in the next one, each time Chrome Beta gets a new major version (about every four weeks) and before each release:
1. **On the PC:** `pnpm chrome-next`. Playwright's Chromium is newer than Chrome Beta or close to it (after
   `pnpm up playwright`), and with OpenGL it checks shaders as Chrome on Android does; with Direct3D, Chrome's
   default on Windows, it does not. The second half, with Direct3D, is there to compare the pictures.
2. **On a device:** lock it, close its old tabs, then `pnpm chrome-next --on SERIAL --presets medium,high --flights runway,houses,lesson,race`,
   close what is left and unlock. It opens Chrome Beta, which has to be installed and past its first-run screen: a person does
   that once; agents never sign in or accept terms. To compare the fps: the same with `--package com.android.chrome`, today's Chrome.
   After "Target page, context or browser has been closed", look at `adb devices`: the kPad drops off USB now and then. Run what is missing again.

It passes when the command ends with "Nothing wrong", the version it prints is the new one, and the pictures show the ground, the houses and,
from Medium up, the aircraft's shadow on the ground, alike with both backends. "A shader function with textures and an array: refused" is
expected: it shows that this Chrome checks. A failure becomes an item in [todo/bugs.md](todo/bugs.md), with the version, the
backend or device, the preset and the exact message.

## Pushing
`pnpm ship` wants everything committed. It stops without pushing if the pull conflicts or a check
fails, and starts again if someone else pushed meanwhile; after a `--full`, then with the ordinary check of what our change reaches.

`pnpm ship BRANCH` puts a reviewed branch on main as it is, the very commit that was checked, deletes it on GitHub and takes it in
here. If main has moved since the branch began, it first puts the branch's commits on top of main and runs `pnpm check` on the two together (`--full`:
of everything), in a folder of its own (`~/.f-light/ship/`, packages too, gone at the end): this copy may be at work meanwhile, and two such
ships may run at once. If someone pushes during that check, it does so again, three times at most. It never pushes with force. A conflict or a failed check
stops it with nothing pushed and nothing changed, here or on GitHub: rebase and fix the branch in its copy, push it, and ship it again. Commits that went on top of a main that had moved have new
numbers there, so GitHub shows their pull request as closed, not as merged.

`--watch`, with either or alone, waits for main's full check and says how it ended; give it as a background command, then one answer replaces all looking.
