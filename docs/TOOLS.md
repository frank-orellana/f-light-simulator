# Tools

Run from the root of the repo. **Use these before writing a script or doing the steps by hand**;
if something is missing and will be wanted again, add an option here rather than a throwaway.
`--help` after `pnpm check`, `ship`, `bench`, `shot`, `prof` and `stats` lists the options.

| I want to | Run |
|---|---|
| Set up a new computer | `pnpm bootstrap` |
| Play it while developing | `pnpm dev` |
| Play the bundled game against the local API | `pnpm preview` (rebuilds on each start, no hot reload; `--dev` for a developer snapshot, below). Open the printed URL, normally http://localhost:4173. Use the Network URL on a trusted LAN. |
| Check that bundle and API together | In another terminal, `pnpm preview:smoke` (append the printed port if different). Needs Playwright Chromium as below. |
| Open the local servers on a USB phone or headset | `pnpm devices` (again after replugging), then `localhost:5173` on the device; the VR test needs localhost, not the LAN IP |
| Use a USB device another agent may be using | `pnpm devices status`, then `pnpm devices lock SERIAL --why "..."` before driving it, `pnpm devices unlock SERIAL` after. Locks: `C:\dev\flight-simulator\data\misc\device-locks.json`; they run out (30 min, `--for 2h`). A lock turns a phone to landscape (`--portrait`: not), unlocking puts its rotation back |
| Drive a Quest 3 nobody is wearing | `adb -s SERIAL shell svc power stayon true` keeps it awake on USB; `am broadcast -a com.oculus.vrpowermanager.prox_close` makes it count as worn (`prox_open` undoes it), `input keyevent KEYCODE_WAKEUP` wakes it. Not enough by itself: a headset lying still is flagged idle by its tracking ("very close rotation") within minutes, and the browser's pages then get no frames (rAF 0) until someone moves it; that threshold is a locked system setting. Answer its "travel mode" and "position in room" dialogs in the headset |
| Build and test on an Android device | `pnpm android`, install with adb, then `pnpm android:smoke SERIAL` ([instructions](#android-debug-build)) |
| Build and run the Windows Electron prototype | `pnpm desktop:build` then `pnpm desktop`. Repeat the build after web changes. |
| Build and test a standalone Windows folder | `pnpm desktop:windows` ([details](#standalone-windows-test)) |
| Build the Windows installer | `pnpm desktop:installer` ([details](#windows-installer)) |
| Check the combined size of places, race courses and scenery | `pnpm places:bundle --target android` (`web`, `android`, `ios`, `desktop`, `steam`, `quest`); uses place settings and `content/targets.json` from Geodata Releases, including dependencies. `pnpm android` and the desktop builds run it with `--dist`, which verifies content files and removes the other places from the build |
| Test the desktop bundle | `pnpm desktop:smoke` with the local API running. Opens a temporary profile, checks the API and sandbox, flies and closes. |
| Check promise handling and Vue correctness in application sources | `pnpm lint`; also runs in `pnpm check` and CI |
| Type-check every package and build the game, or run every package's tests | `pnpm build`, `pnpm test` (`pnpm check` runs the types and tests, with lint) |
| Know if everything still holds (lint, types and tests) | `pnpm check`; `--full` adds the build, a smoke test, `pnpm playthrough screen tool` and `pnpm renders` (not on GitHub, which draws too slowly for it); GitHub runs `--full` on pull requests and every push to main |
| Push what I committed | `pnpm ship`: pulls, checks the two together, pushes |
| See how something looks | `pnpm shot cockpit`, `pnpm shot --at 950,700`: a picture from anywhere, without the menus |
| See a lesson or VR step by step without playing it | `pnpm storyboard --open`: a picture of each moment, in a page ([more](#storyboards)) |
| Know if everything still plays, start to pause, before testing by hand | `pnpm playthrough` (every aircraft, mission, race and lesson, every setting, the controller setup, the track builder and model editor; `pnpm playthrough lesson` for some; `pnpm playthrough screen --browser firefox` for the screens in Firefox) |
| Know if a screen renders every frame when it should rest (flickering dropdowns, a busy computer) | `pnpm renders`; dev builds also say so in the console ([more](#render-guard)) |
| Know if a change made drawing slower | `pnpm bench` |
| Compare speed and pictures with another commit | `pnpm bench --against main~3` |
| Know how long the start menu and the start of a flight take | `pnpm bench --menu`; `--against main~3` compares |
| Find what makes it slow | `pnpm prof flight`: the functions, garbage, textures and meshes of one scene |
| Know what the flight step allocates, per aircraft | `pnpm alloc` (`--aircraft whoop`, `--wind gusty`, `--field`, `--max 64` to fail above it): bytes and µs per step in Node; opt-in, too noisy for CI |
| Measure on a phone, a headset or another computer | `pnpm bench --serve`, then `pnpm bench --results` |
| Measure on a laptop without touching it | It keeps the station's page open (`pnpm bench --station`, port 4310); then `pnpm bench --on satellite` from any copy (PERFORMANCE.md, "The station") |
| Compare with what any copy measured before, by commit | `pnpm bench --history --device s21` (PERFORMANCE.md, "Where results are kept") |
| See which benchmark servers run, and what commit they serve | `pnpm bench --servers` |
| See what players and testers get: frame rates, aircraft loading, errors, controllers | `pnpm stats`; `--remote` for production |
| Open owner reports | `pnpm --filter game-controllers dev` → Telemetry. Leave the token blank for local dev writes. For a remote API use HTTPS and the server's admin token. The token stays in the tab's form until you leave the report page. |
| Copy the production database here | `pnpm db:pull` (`--local`: the local `wrangler dev` one) |
| Put the world's airports where the API searches them | `pnpm places:load` (`--env staging`: a deployed one, `--folder DIR`: files; apps/server/README.md) |
| Put the API on our test server | `pnpm api-test:deploy` (`--fresh`: with an empty database; `--places`: the airports too; apps/server/README.md) |
| Test controllers with one the computer really sees, unplugged too | `pnpm virtual-controller`, with the Pico plugged in (Virtual controller, below) |
| Ship the controller database | `pnpm controllers:export` (CONTROLLER_DB.md) |
| Rebuild the aircraft with their menu pictures, or the tree models | `pnpm models`, `pnpm trees` (need Blender) |
| Name controllers from SDL's database | `pnpm controllers:sdl-names` (CONTROLLER_DB.md, Names from SDL) |
| Redraw the ground's close-up detail (grass, dirt, paving) | `pnpm ground` |
| Rebuild the props' models from their model files | `pnpm models --files` (no Blender; the model editor does it when it saves) |
| Build a real place, terrain or world tiles | `pnpm --filter geodata build-place <ICAO>` and others (TERRAIN.md) |
| Count the trees on streets and buildings, and what the places weigh | `pnpm --filter geodata measure-trees` (or `pnpm measure-trees`), `[slug ...] [--reach=km]` |
| Try the online store for maps (key, bucket, address) | `pnpm --filter geodata check-store` (CONTENT_RELEASES.md, Maps for players) |
| See and change the models placed on maps | `pnpm --filter race-track-builder dev`, then "Models" (MODELS.md, The editor) |
| Edit race tracks, or controllers | `pnpm --filter race-track-builder dev`, `pnpm --filter game-controllers dev` |
| Open the developer dashboard (manage dev, preview, tools, health, scripts and other local repos) | `pnpm console` (web-dev-dashboard reads `dev-dashboard.json`) |

## Browser preview

Watch the build stage, elapsed time and module count. Wait for `Web preview ready`
and open the Local or Network URL printed below it. The API can be ready earlier.

`pnpm preview` uses Vite's production optimizations and release content with `/api`
proxied to the same local Worker as dev (`API_PORT` overrides 8787), and the remote places and
world layers (taxiways, buildings) from the local geodata server, as in dev (`GEODATA_PORT`, 8790). The output stays
in `apps/web/.perf/preview`, separate from the distributable `apps/web/dist`. Turn on
the frame rate in settings. For repeatable measurements use `pnpm bench` or
`pnpm bench --serve`. The smoke test uses software rendering.

With no options it is the game as players get it. `pnpm preview --dev` builds a developer snapshot: the
latest, with the developer features, and no reload as code changes. One by one: `--drafts` (places not
published yet, unreleased modes, aircraft and maps), `--flight-log` (save, open and play flights),
`--frame-rate` (shown from the start). The tag at the top of the screen then says `snapshot`. Other builds in
preview mode (`desktop:build`) take the same names from `F_LIGHT_DEV_FEATURES=drafts,flight-log`.

For a USB-connected Quest with debugging enabled, run `adb reverse tcp:4173 tcp:4173`
and open `http://localhost:4173/?debug=1&xr=1` in the headset browser for the Ground
VR prototype. Use the printed port throughout. Plain HTTP on a LAN IP lacks the
secure context WebXR needs. Leave debug off for ordinary performance tests.

VR on the computer, with no headset: open `http://localhost:5173/?xr=1` in the dev server
(`pnpm dev`) and press VR test. An emulated Quest 3 (Meta's Immersive Web Emulation
Runtime, `iwer`, dev only: `apps/web/src/render/xrEmulator.ts`) runs the game's own WebXR
code, so the boards, the remotes and the menus are the headset's, seen in the window with
one eye. Drag to look around; the right remote points at the cursor; a click pulls its
trigger (choose, close the guide); the right button held is its grip (carry a board). The
keyboard flies, and Esc opens the pause menu. A computer with a headset of its own uses it instead.

## Android debug build

| App on the phone | Made by | ID ends in | Maps come from | Tag at the top |
|---|---|---|---|---|
| f-light dev | `pnpm android:dev` | `.dev` | this computer's Geodata, over Wi-Fi: every airport in the world with its scenery, places not published yet | `android-app-dev` |
| f-light test | `pnpm android:test` | `.test` | the Test store, `maps-test.frank-orellana.com`, and the test server's API, `api-test.frank-orellana.com`; Boston's scenery is packed | `android-app-test` |
| f-light simulator | `pnpm android` | `.debug` until it is in a store | the players' store alone; there is none yet, so only what is packed | none |

They install side by side and keep separate saved data. For a change to try at once, open the dev server in the phone's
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
places packed in it. The computer's address is built in: when the router gives it another, build again, or keep it the same in
the router. The same goes for a browser: `http://<this computer>:5173` (dev) or `:4173` (preview), scenery included. VR alone
needs a secure page, so a cable and `pnpm devices`. The dev and preview servers let any device on the network read the scenery (Frank,
2026-12-25; `placesProxy.ts`); the map tool itself, and all that changes something, is for paired devices.

The test app shows all the Test store has, released or not. The search for any airport in the world is the API's
(`GET /v1/places?q=`, apps/server/README.md): our test server's in the test app; the players' own has none yet. Scenery is made as
someone flies there, which only Geodata does so far, so away from the store's own maps there is a runway on bare ground.

The test app takes Boston from this copy's Geodata, and builds there every tile in reach that is missing or in a format of
before: some 10 minutes the first time, seconds after that. To save it, set `F_LIGHT_PLACES` to the
`apps/tools/geodata/data/places` of a copy that has them (what is missing is then built in that copy).
Sizes on 2026-12-25: test 137.2 MB, of which Boston's scenery is 142 MB (its 3D model 94 MB); the players' own 46.6 MB.
The test app is saved as `.cache/android/f-light-test.apk`; `pnpm android:smoke SERIAL --test` tests it.

The APK requires Android 11 (API 30) or newer. Use the kPad for minimum-version tests.
Use the BV4900Pro only with the browser and `pnpm bench --serve`.

Run `pnpm android` with JDK 21, Android SDK platform 37 (`sdkmanager
"platforms;android-37.0"`), build-tools 36.0.0 and platform-tools. Set `JAVA_HOME` and `ANDROID_HOME` and put adb on PATH.
On Windows the wrapper also looks for JDK 21 under `.cache/android/` and the SDK
under `%LOCALAPPDATA%\Android\Sdk`. The checked-in Gradle wrapper downloads Gradle.
Capacitor sync generates the local Gradle project paths after pnpm installs packages.

Both rebuild `apps/web/dist` in Android mode with no remote API (but the dev and test apps', and no remote places in the players' own),
checks branding, syncs Capacitor and assembles a debug APK. Rebuild before deploying
the web app. The debug ID is `com.flightsimulator.flight.debug`. The base ID is
provisional until Play registration. The debug key belongs to the build machine.

With an unlocked device and USB debugging authorized, substitute its serial below.

```sh
adb devices -l
adb -s SERIAL install -r apps/web/android/app/build/outputs/apk/debug/app-debug.apk
pnpm android:smoke SERIAL
```

The test stops and starts only the debug app, keeps its saved data and connects
Playwright to its WebView via a temporary adb forward. Start with a fresh profile
or the free flight selection. Enable on-screen sticks and set in-game sound above
zero. Leave the device unlocked and untouched during the test. It taps Fly, checks
WebGL and moves both sticks simultaneously, then checks horizontal recentering.
It checks Web Audio suspension after Home during flight, resumption on return and
native Back opening the menu. This measures audio context state, not speaker output.
Timings include adb and test setup.

Release builds are shrunk by R8, which debug builds are not: after changing native code or
plugins, try a release build too (`gradlew assembleRelease`, signed with the debug key).

### Android device results, 2026-12-17

Debug APK 0.2.0, 46,004,521 bytes. Elapsed seconds below are one repeat run
from process stop through menu detection and flight canvas visibility. The test
also waited five seconds before checking WebGL. First launches can take longer.

| Device | Android / WebView | Menu | Flight | Result |
|---|---|---:|---:|---|
| Samsung SM-G998U1 | 15 / 159 | 1.71 s | 4.57 s | WebGL 2, both sticks, audio suspension, resume and Back passed |
| kPad | 11 / 157 | 2.22 s | 6.94 s | WebGL 2, both sticks, audio suspension, resume and Back passed |

## Desktop prototype

`pnpm desktop:build` builds the preview configuration into `apps/desktop/dist`.
`pnpm desktop` opens that bundle through `flight://game/` without a web server.
The Electron runtime downloads on first use. The game has its own saved profile.
For local API features and the smoke test, leave `pnpm preview` or `pnpm dev` running,
or run `pnpm --filter @f-light/server dev` in another terminal. If using a custom
`API_PORT`, set it in both terminals. This is an unpackaged desktop test build.

### Standalone Windows test

Run `pnpm desktop:windows` on Windows. It builds the offline game into `apps/web/dist`,
runs the brand check, then creates a fresh `apps/desktop/.perf/windows-*/` folder.
Wait for the smoke test to pass. Open the printed `f-light.exe` or copy **the whole
folder** to a test PC. The game needs neither pnpm nor a running Worker. Each build
keeps its own files. Remove old test folders when finished. Run the normal web build
again before deploying web files because it shares the output directory.

The offline build disables API and remote place configuration. Its Electron shell
also blocks the local proxy. It stores the player profile under `f-light-offline`,
independent of the development window. This unsigned test uses Electron's prebuilt
runtime and `resources/app`. Signing, installer tooling and production accounts remain open.

### Windows installer

Run `pnpm desktop:installer` on Windows. It makes the same offline build as `desktop:windows`,
then electron-builder (`apps/desktop/installer.ts`, DECISIONS.md, Desktop) writes a fresh
`apps/desktop/.perf/release-*/out/` with `f-light-setup-<version>.exe` and `win-unpacked/`, the
app it installs, and runs the smoke test on `win-unpacked/f-light.exe`. The installer needs one
click and no administrator: it installs for the current Windows user, with a Start menu entry,
and the player profile lives under `f-light simulator` in the user's app data. CI builds it on
every pull request. It is unsigned (Windows SmartScreen warns; todo/platforms.md, Packaging).

**Auto-update.** Build with `FLIGHT_UPDATE_URL` set to the https folder the update files will be
served from, for example a `desktop/windows/` folder beside the places on R2:
`$env:FLIGHT_UPDATE_URL = "https://<your host>/desktop/windows/"; pnpm desktop:installer` in
PowerShell. The address goes into the app, and the build prints the three files to upload to that
folder: `latest.yml`, `f-light-setup-<version>.exe` and its `.blockmap`. Upload each new version's
three (the new `latest.yml` replaces the old one; older installers can stay). An installed copy
checks the folder's `latest.yml` at each launch, downloads a newer version in the background and
installs it when the game is closed, showing nothing (`apps/desktop/update.cjs`). It never checks
when Steam starts it, and a build without the variable never checks. A new version needs a higher
`version` in `apps/web/package.json`, or it is not seen as newer. Without the variable, the build
says so and the installer does not update itself.

The shell's rules are in `apps/desktop/policy.cjs`, tested by `pnpm --filter @f-light/desktop test`
(part of `pnpm check`): the content security policy (the game's origin plus `origins.json`, which
both desktop builds write from the mode's `VITE_API_URL` and `VITE_PLACES_BASE_URL`), https links
to the system browser, the Steam build (`SteamAppId`), and F11 full screen kept in `window.json`.
The packaged game has no menu and no developer tools. The page sees only `window.fLightDesktop`
(`preload.cjs`).

Both desktop tests use temporary profiles. They check launch mode, sandbox, bundled
catalog, the preload API, API availability or isolation, fullscreen on and off, free flight, mute on hide
and minimize, and audio restoration. They relaunch to verify the saved welcome choice.
The Windows job runs on pull requests, pushes to main and manual Check runs, with software
rendering.
To retest an existing folder, run `node apps/desktop/smoke.ts "<full path to f-light.exe>"`.

Before packaging, check which generated tiles are present. Every listed place must be
shippable and its files must match the manifest sizes and SHA-256 hashes. Unlisted
place files fail the build. The command prints uncompressed sizes by folder. On
2026-12-17 the local Windows build measured 408.00 MiB, including 357.60 MiB for
Electron and the shell, 26.50 MiB for five places and 3.98 MiB for generated tiles.
A clean checkout omits generated tiles. These numbers describe this checkout only.

## Browser test tools

`bench`, `shot`, `prof` and `preview:smoke` need Playwright's Chromium, once:
`pnpm --filter @f-light/web exec playwright install chromium` (`pnpm bootstrap` does it). Their
pictures and numbers go to `apps/web/.perf` (not in git); what devices measured, to
`~/.f-light-sim/perf`, shared by the repo's copies. More on them: PERFORMANCE.md.
The smoke test also takes `--browser firefox` or `--browser webkit` after a
`playwright install firefox` or `webkit`, as GitHub does on pull requests and pushes to main.

## Pictures
`pnpm shot` takes a view (`chase`, `cockpit`, `onboard`, `ground`), a scene of the benchmark
(`houses`, `woods`, `overview`…), a place on the map (`--at x,z --away 60 --up 35`) or a camera
(`--eye x,y,z --look x,y,z`). `--aircraft`, `--preset`, `--season`, `--map` and `--size` change
the rest; `--ui` keeps the buttons. With `--at`, the camera looks into the sun, so shadows fall
towards it and show; `--sun behind` hides most of them behind what casts them.

## Storyboards
`pnpm storyboard` plays "How to fly" on a screen and in VR (the emulated Quest), and the VR menus,
and keeps a picture of each step, in about a minute. The page it prints (`index.html`, no server
needed) steps through them: arrows, Space to play, C to compare with the run before. `--note "..."`
names a run, `--view` opens the page only, `--aircraft kestrel` flies the Kestrel.
Runs go to `STORYBOARD_DIR`, else `D:\dev\flight-simulator\storyboards` on a computer with that
folder (shared by the repo's copies), else `apps/web/.perf/storyboards`; about 6 MB each. `--keep 5`
deletes all but the newest five, `--clear` all. After changing a lesson or VR, run it with a note so Frank
can look. New ones: an entry in `apps/web/e2e/storyboards.ts`. It skips steps, so lessons end at 0%.
Not shown: both eyes, blur, comfort, frame rate; those need the headset.

## Virtual controller
`pnpm virtual-controller` tests with a controller the computer really sees: a Raspberry Pi Pico 2 W on
USB that poses as a RadioMaster Pocket (EdgeTX's ids, name, 8 axes and 24 buttons), moved by the test
(`apps/tools/virtual-controller`). `pnpm playthrough` makes its controller inside the page, which is
quicker and runs anywhere, so most tests belong there. This is for what that skips: each browser's
own ids and axis order, the shipped mappings matched to them, and a cable pulled out.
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

## Pushing
`pnpm ship` wants everything committed. It stops without pushing if the pull conflicts or a check
fails, and starts again if someone else pushed meanwhile.
