# Measuring performance

> **For agents.** How to measure speed. After changing what is drawn, "`pnpm bench`: the regression
> test" is all you need; devices: "On a phone or a headset", latest numbers: "Measured so far".
> "What we learned" holds the findings still in force, one heading a cost: read one only when
> working on that cost.

The rules for fast code are in ARCHITECTURE.md, "Performance". This is how to measure, and how
to keep a change from making the game slower without anyone noticing.

## Comparable desktop and Android profiles

Use the same scene, preset, aircraft and season. Start Chrome on an unlocked phone with
USB debugging authorized. Use the serial from `adb devices`. Keep Chrome in front until
the tool closes its tab. No LAN server or URL entry is needed.
After each run close the tabs you opened on the device, and any old ones you find (Frank, 2026-12-24): a
tab left open skews every later run.

```sh
pnpm prof flight --preset low --capture
pnpm prof flight --preset low --android SERIAL
pnpm prof bostonDowntown --map kbos --preset medium
pnpm prof chase --preset low --seconds 8 --capture --filter mesh.pure,bindForSubMesh,field.ts
```

Android implies capture. Both targets use the development server for readable symbols,
as many pixels as 1600 × 900 at 1× and the same offline map policy. Lock the phone first
(`pnpm devices lock SERIAL`), which turns it to landscape. Its page then has its screen's shape, so
that all of it is painted: 2126 × 677 on a Galaxy S21. Captures before 2026-12-23 were 1600 × 900: don't
compare the two. Check actual render dimensions in the report. Chrome on Android uses a temporary tab in the existing context. Normal exit
removes the tool's ADB forwarding. Keep other workloads quiet and repeat after cooling
before attributing small differences to code. Use production `pnpm bench` for validation.
1600 × 900 is far more than a phone draws on Low (the Blackview: 720 × 360), so capture rates are for
comparing captures, not what a player sees.

`pnpm prof --list` shows the captures of every copy of the repo, with their commit; say what you
tried with `--note`. Each, in `~/.f-light-sim/perf/profiles/<timestamp>-<target>/`, has three passes
(and `source.json`: the commit, the copy, the scene).

1. `frames.json` contains the bench report with per-frame intervals, CPU times, long
   frames, layer probes and GPU time when available. Check settled, interrupted, errors
   and frame counts. This pass runs before enabling either sampler.
2. `cpu.cpuprofile` is the raw Chrome CPU profile. `Script.json` ranks sampled ms/frame.
3. `allocations.heapprofile` is the sampled allocation profile. `Garbage.json` ranks
   KB/frame allocated, including collected objects. This is neither retained heap nor GC time.

`--loading` samples the script from opening the page until no mesh has been added for 6 s, in
`loading.json` and `Script.json` (ms in all, not a frame). It uses the dev server with the profiler on,
so use the shares, not the totals.

Moving scenes replay the entire path separately for each sampler after loading settles.
Static sampling uses `--seconds`
per sampler. `--filter` accepts comma-separated case-insensitive substrings and `--top`
limits printed rows. JSON retains the full ranking. Use self for individual costs and
inclusive for whole call chains. Nested inclusive times overlap. Sampling changes frame
pacing, so compare shares within a profile and use the first pass for actual timings.
`pnpm prof SCENE` also lists the meshes the main camera draws (not the radio screen's), sorted by
count: the way to find the next draws to save.

Layer probes and the synchronized columns (a fixed view drawn again and again, waiting for readback)
test sensitivity, not frame time: they overlap, so compare them, never add them to each other or to CPU.

Other modes, one at a time per device:

- `--submissions`: two passes in a disposable tab, instead of sampling. `submissions.json` groups WebGL calls
  by material during SubMesh.render (switches, `useProgram`, matrix and other uniform writes, repeats of the
  same mat4 at the same location; `uniforms` names them through the Babylon effect), with a row for calls
  outside it. `fences.json` checks the last frame's fence at the next frame start: a pending fence can be
  buffering, scheduling or GPU work, so it does not give GPU time. Check for 699 samples on flight.
- `--schedule FRAME` (Android, atrace): a five-second scheduler sample from that frame of the 700-frame flight
  (leave route after it for ADB to start); `--half` halves both dimensions. `schedule.json` and `summary.json`
  in the profile; the busiest `CrRendererMain` is the game. Missing clock sync or buffer overflow invalidates a
  run. `CrGpuMain` times are CPU on that thread, not GPU work. No other system trace may run.

## A baseline before a big change

`pnpm bench` guards Marshfield only. Elsewhere, such as Boston, a slowdown shows only if somebody
measured before. So before a big change to the code or the scenery there (Frank, 2026-12-24):

1. Run its scenes on this PC (`pnpm bench --map kbos`), and with `--serve` on a weak device, with
   `--note "before ..."`.
2. Keep a copy of the scenery's tiles (`apps/tools/geodata/data/places/tiles`): they are not in Git,
   and a new format makes them again over the old ones.
   For the model library's objects: `pnpm bench --map town`, the kart circuit, where most of them stand (no places server needed).
3. Afterwards run the same scenes, presets, browser and screen, and write both down here.

Forgotten: build the old commit in a worktree, with a data folder of its own that has only the tiles
from before (by date). Its own geodata server makes the missing ones (`PORT=8799`, and
`GEODATA_PORT=8799` for the bench). That is how Boston's (Measured so far) was taken.
If one tile server gives each side its own tiles (`--against`), it must not tell the sides by port: the bench
takes other ports when 4318 or 4319 is busy. Compare the page the port serves with `.perf/builds/*/index.html`
(`here-*` is after), and trust the run only if `k tris` differs where the tiles do.
Two reasons why it may not: a geodata server whose port is taken goes on at another (its first line says which), and a
device keeps the tiles it fetched for 10 minutes (`max-age=600`), so wait that long between before and after.

To bake the tiles of two versions beside each other: apps/tools/geodata/README.md, "Tiles of two versions". To compare two builds of a place, serve each from a folder of its own (`F_LIGHT_PLACES`) with the same world tiles in it and
`GEODATA_ON_DEMAND_TILES=0`. Else the server makes missing photos meanwhile, and where their source does not answer each waits 25 s
and holds up the others: the bench gives up after 90 s and measures a scene still being built (`settled: false` in its result). What the folder lacks stays missing:
tree tiles of other rules than today's (core `WORLD_TREE_RULES`) leave no forest beyond the place's own, and photo tiles not made yet leave grey, blurred patches.

On a phone, check that the page drew the whole screen: rows with `!` in `--history` did not. `pnpm bench --on` sees to
it (Chrome's bars, below); a script of your own must too.

## `pnpm bench`: the regression test

Run it after changing what is drawn (`apps/web/src/render`), the maps' scenery, the models or
Babylon's version. It needs a computer with a GPU and Playwright's Chromium
(`pnpm --filter @f-light/web exec playwright install chromium`); about 2 minutes a preset.

| Command | What it does |
|---|---|
| `pnpm bench` | Builds the game, runs the scenes on Low, Medium and High, checks them against the baseline and fails if one got worse; then some with the scenery streamed, not checked (below) |
| `pnpm bench --save` | Keeps these numbers as the baseline (`apps/web/e2e/bench-baseline.json`, in git). Say why in the commit. The one in git is still of the old trees: until it is saved again, `pnpm bench` says how the new ones differ from them |
| `pnpm bench --against main~3` | Builds that commit too, runs both in turns (4 runs of each, each build first every second time) and compares times and pictures (High unless `--preset`) |
| `pnpm bench --on SERIAL` | Measures on a phone, a tablet or a Quest on USB, untouched (On a phone or a headset), with `--vr` in VR; a laptop's name: at the station (below) |
| `pnpm bench --serve` | Serves the build on the LAN, for a device that is not on USB, to measure, or to play with streamed scenery and bug reports (below) |
| `pnpm bench --results` | Shows what each device measured last, in any copy of the repo, and the stutters noted while playing |
| `pnpm bench --history` | A line for each run kept, with its commit and copy, to compare a change with earlier ones: `--device s21 --preset high --only woods`, `--commit 6b492e5f` |
| `pnpm bench --servers` | The benchmark servers running now in any copy, and the commit each serves |
| `pnpm bench --menu` | Times the start menu: first aircraft, another picked, Fly until the menu closes and the model shows (Loading) |
| `pnpm bench --first` | How smooth the menu until Fly (10 s; `--fly 1.5`) and a flight's first 30 s are, as a player opens the game (below) |
| `pnpm bench --cross` | Flies 12 km away from the map over a made-up world that streams in as it goes: frames and tasks over 50 and 100 ms. Fails when tiles are asked for while the camera stands still (below) |
| `pnpm prof flight` | When a scene costs more: which functions, garbage, textures and meshes |

Options: `--preset high`, `--only flight,ground` (a scene of another map, such as `crissyField`, brings its `--map` along), `--aircraft tourer`, `--season autumn` (a lower
sun, so longer shadows), `--throttle 4` (the CPU slowed this many times), `--runs 3` (of each
build, with `--against`; with `--on` once if not asked), `--size 360x594`, `--no-streamed`, `--tree-set` and `--tree-near` (other trees: "Tree sets on trial"). `--software` draws with the processor: `work` then
shows what pixels cost, as on a phone with a slow GPU (with `--throttle 1`).

**The first seconds** (`--first`, `e2e/benchFirst.ts`): the game as `pnpm preview --dev` serves it, scenery streamed, in a new
browser with nothing kept (cold) and then again (warm; `--cold`: not that), Fly pressed 10 s after the menu's aircraft shows. It counts frames over
17, 25, 33 and 50 ms, the longest, and the time lost in them; `whole s`: the flight's until all the world stands, the far city too. `--map kbos`, `--preset ultra`, `--runs 3`, `--against main`.
Firefox by default: it fills the main screen, so leave the computer alone, and it stops if its window would lie over two screens.
`--browser chromium` draws without a window, 3440 × 1440 or `--size`. `--url http://127.0.0.1:4173`: a game already served, or two
with a comma between, in turns. `--on SERIAL`: in the Chrome of a phone on USB (it holds the phone's lock; its shaders stay kept
when cold). **`--why`** also says what ran in each long frame, by functions, WebGL calls and the browser's own
threads; slower, so its times are not for comparing.

**A flight across country** (`--cross`, `e2e/benchCross.ts`): from Marshfield 12 km north at 200 m/s, 160 m up, by the clock, so that a slow
computer has as much to load in a second as a fast one. The world is made up as it is asked for (`e2e/madeTiles.ts`: hills, photos, 4000 trees and 900
houses on each tile, streets), the same on every computer, and each tile takes 30 ms to come. No water, piers or other airports, and no packs: each tile
alone, as from Geodata. `held` counts the script's own tasks; where the processor draws, they say more than the frames. Before it leaves and once it has
arrived the camera stands still for 20 s, and any tile asked for then fails the run.

**Regression checks** cover draw calls (median, and the
most in one frame), triangles, shadow maps redrawn, texture memory and GPU buffers. **Times** depend on the
computer and on what else it is doing, so they are shown, not checked; to compare them, use
`--against`. There a `*` marks a difference larger than the runs of one build have among
themselves. Commits from before the benchmark can't be compared.

`shades` is how often shadow maps were drawn in the scene: the scenery's kept ones + the aircraft's own; `in them`, the draw calls of all
of those together. `0+240` is right where the camera stands still: the kept maps are drawn anew only after 60 m or more, and what they cost there is
looking them up in every pixel, which no count shows (compare `work` with the shadows off). Low has no shadows: `0+0`. Results from 116f25da
(2026-12-31) until 2027-01-01 say 0 in flights too: the bench looked for the maps among the scene's lights, where theirs no longer are.

A build against itself (`--against HEAD`, High, 8 runs each, 2026-12-30) still differed by up to 0.55 ms in `cpu`, 1 ms in
`work` and 1.3 ms in `cpu p95`: a smaller difference shows nothing. Its pictures of `woods` differed by 0.83 %, as they
come out in one of two ways on any build, and a parked airplane may have rolled a little between two pictures.

The scenes are in `apps/web/src/dev/bench.ts`: the game's views with the aircraft parked, the
densest houses and woods of Marshfield (`inWoods`: from among the trunks), and a flight over both by the same steps each time.
Desktop flight runs all 700 frames, even when throttled. Phone and headset scenes still stop
after 15 seconds. Check the frame counts before comparing routes with an older build: draws,
triangles and shadow redraws match only over the same distance.
The cameras are placed
by the sun: **looking into the sun, shadows fall towards the camera; with the sun behind it
they hide behind what casts them.** To check shadows, look at the pictures of `houses`,
`housesInWoods` and `overview` (into the sun), not only at `sunBehind`.

Pictures and the last numbers are in `apps/web/.perf` (not in git).

**The checked run has the bundled scenery only**, as not every copy of the repo has the world's tiles. It draws
less than a player sees: at the home field on Medium, with the scenery around it streamed, 7-36 % more draw
calls, 202-209 MB of textures instead of 108 (Low: 180-186 instead of 85), and about as many triangles, 15 %
more in flight (December 2026). So after each preset's table a second one has `chase`, `ground`, `woods` and
`flight` once more on Marshfield with its scenery streamed from the geodata server
(`pnpm --filter geodata dev`). It is not compared with the baseline and never fails the run; what is kept of
it, as of every `--map` run, is listed apart (`map marshfield`). `--on` measures it too, as a second job.
It is left out with `--no-streamed`, `--map`, `--against`, `--software` or an `--only` that names none of
those scenes, and, with a line that says so, when the geodata server does not answer or lacks Marshfield.

### The station: a laptop that measures by itself

A laptop left with the station's page open needs nobody to start it, and no one controls the rest of it.

- **Once:** `pnpm bench --station` (or the "Benchmark Station" service of the dashboard) on this computer: one
  for every copy of the repo. On the laptop, open `http://<this computer>:4310/`, press the button and leave it
  plugged in. The page waits in full screen and keeps the screen on; Esc stops it.
- **Each time, from any copy:** `pnpm bench --on satellite`. It builds the copy, waits until the laptop is free,
  and shows the results when it is done. The usual options choose what: `--preset high`, `--only flight`,
  `--map kbos`, `--note "what is new"`. `--on satellite,pavilion` measures on both at once, and `--against main~3`
  measures that commit first and then this one. `--layers` adds what each layer costs, and takes longer.
- A name is the device's in `devices.json`, or part of it. The run says which pages are open, and waits for one
  that is not. The page takes each new build by itself, and never loads again while it is in full screen.
- Ctrl+C on a run stops it on the laptop too, within a minute. A page lost halfway (closed, crashed, no Wi-Fi;
  silent for a minute) gives its job back once. Lost again, the job fails, and the run and the station's output
  say the browser and the last scene heard of.
- **"stuck":** the game's page said nothing for 4 minutes. The result and the terminal say what it was at and for how long, what it waited for
  (tiles, builds, meshes not ready), whether frames still came, and the errors. `lacked` in a scene's result is what was not there yet after
  90 s, when it is measured anyway (`settled: false`). Until 2027-01-01 the limit was 3 minutes, just what a slow scene may take (90 s of loading
  before its work is measured, 90 s after), so a "stuck" of before says nothing about the game.
- **"Graphics off":** after a few crashes of its GPU process, close together, Chromium gives no page WebGL any more, and
  loading the page again does not help. The page says so and gets no jobs: close all of that browser's windows, open it
  again and press the button. So stop at the first lost context, and leave minutes between two tries.
- A Firefox crash report: open `about:crashes` there and press Submit. A submitted id starts with `bp-`; one
  without it was not sent.

Code: `apps/web/e2e/station.ts` (server), `apps/web/src/dev/benchStation.ts` (page).

### Where results are kept

What devices measure, the usual `pnpm bench` here and the stutters noted while playing go to
`~/.f-light-sim/perf` (`FLIGHT_PERF_DIR` changes it): one folder for the user, so every copy of the
repo on this computer sees the same results. Another computer has its own; copy the folder's
`results` to take them along. Code: `apps/web/e2e/perfStore.ts`.

- **Which code was measured.** Each result has the version with its commit (`.dirty` with changes
  not committed) and the copy and branch that served it. `--results` and `--history` say how far
  that commit is behind yours, or that it is not in your branch. Check it before you use a number.
- **Several servers at once.** Each has its own port, and says which commit it serves; so does the
  page it opens. `pnpm bench --servers` lists them all. Give a device the address of yours.
- **To compare a change on a device:** commit it, `pnpm bench --serve --note "what is new"`, run the device, then
  `pnpm bench --history --device NAME`, which shows the note. Give the device the same name as before. Compare the same
  scenes at the same size: a `!` marks a full screen run whose browser kept its bars, which draws
  less and looks faster. For a close call measure both commits one after the other: heat and
  other programs change the times between days.
- **Experiments of before 2026-12-23** are in `~/.f-light-sim/perf/archive/<copy>/`: logs, patches,
  pictures and scripts that this document named as local files or under `.perf`. Their profiles are in `profiles/`.
- **What is deleted.** The newest 10 runs of each device, browser, screen, preset and `map` stay, 1,000
  files at most, and the last thousand or two of stutter reports, and 100 profiler captures. Builds stay in each copy's
  `apps/web/.perf/builds` while in use; one whose run was stopped goes when the next one starts.
- **Chrome's bars stay while Playwright is attached**, though the page says it is in full screen, also after a tap: for each page
  Playwright turns on focus emulation, and no other session can turn it off. So let go of the browser, tap with `adb shell input tap`,
  then attach again: full screen stays (`press` in `e2e/usb.ts`). Plain DevTools commands do no harm.

Columns: `cpu` is script for a whole frame, of which `sim` the simulation, `scenery` choosing
and loading what is near, `culling` Babylon evaluating active meshes across cameras. `KB/frame` is
new objects: the browser stops the game now and then to clear them, which shows as a stutter,
most of all in VR.

## USB debugging from a PC

Android Chrome needs Android SDK Platform Tools (`adb` on PATH), Playwright Chromium
for desktop and a data cable. Enable developer options on the device (tap Build number
seven times if hidden), then USB debugging. Unlock it, connect it, authorize the trusted
PC fingerprint and open Chrome. Keep it awake and in front. Revoke debugging access
afterwards on a shared PC. No root, Wi-Fi, network listener or published build is needed
for `prof`. Firefox uses a different debugging protocol and is outside this Chrome tool.

With several devices attached, select the exact serial for every command. In PowerShell:

```powershell
adb devices -l
$serial = Read-Host 'Serial of the device marked device'
adb -s $serial shell wm size
adb -s $serial shell wm density
pnpm prof flight --android $serial --preset medium
pnpm prof flight --android $serial --preset medium --submissions
pnpm prof flight --android $serial --preset medium --schedule 315
```

Use one mode at a time per device. For unauthorized, unlock and accept the prompt.
For offline, reconnect and check the cable. For a connection refusal, check Chrome is
running and `adb -s $serial shell cat /proc/net/unix | Select-String chrome_devtools_remote`.
An empty result can mean a different browser or Chrome channel.

How it works in `apps/web/e2e/prof.ts`:

1. Start a loopback Vite server. `adb -s $serial reverse --no-rebind tcp:PORT tcp:PORT`
   maps the device's loopback port to the PC server. This carries the game files.
2. `adb -s $serial forward tcp:0 localabstract:chrome_devtools_remote` returns a free PC
   port. Playwright connects to that port over Chrome DevTools Protocol, opens a new
   tab, sets its viewport, loads the manual benchmark and collects results. The game
   uses a temporary benchmark profile. Leave other tabs alone during capture.
3. On normal exit the tool closes its tab, disconnects and removes both mappings.
   After a forced stop inspect `adb forward --list` and `adb -s $serial reverse --list`.
   Remove only the identified test mappings with `adb -s $serial forward --remove tcp:HOSTPORT`
   and `adb -s $serial reverse --remove tcp:PORT`. Never clear another session's tunnels.
   If a reverse port is occupied, identify its owner or use a different server port.

`pnpm prof --android` needs Chrome: it can't profile the dev app, so on the S21 Ultra it shows a page at 60 fps.

For actual fullscreen preset results use `pnpm bench --on SERIAL` (On a phone or a headset). By hand:
`pnpm bench --serve`. It also listens
on the LAN, so use a trusted network. Substitute the printed port below. This route
works over USB even with Wi-Fi off. Tap Start and let the browser enter fullscreen.

```powershell
$port = 4318
adb -s $serial reverse --no-rebind tcp:$port tcp:$port
adb -s $serial shell "am start -a android.intent.action.VIEW -d 'http://127.0.0.1:$port/b?presets=low,medium,high&runs=full&scenes=chase,woods,flight' -p com.android.chrome"
# After the results have arrived, remove only the mapping just created.
pnpm bench --results
adb -s $serial reverse --remove tcp:$port
```

Stop that server with Ctrl+C. If other builds are running, check the served bundle
from the actual device URL. A loopback-only listener can shadow a wildcard listener
on the same port. Use the verified LAN address or a free port in that case. Low and Medium auto render one pixel per CSS pixel.
High uses device pixel ratio. The standard profiler forces 1600 × 900 at 1×, so
it can overshoot Low and undershoot High. Always record actual canvas dimensions,
browser, preset, scene, frame count, interruptions and thermal or battery constraints.

CDP viewport emulation does not rotate the physical screen. A landscape game may
occupy just the upper part of a portrait tab during profiling. Use the full-screen
runner below to validate real orientation. Verify the physical screen as well as
the report. Chrome can return landscape metrics while the device stays portrait.
A blank canvas or a stopped frame counter is a failed trial. Record it separately,
retry in a fresh tab and check thermal state and console errors before comparing.
Navigating between builds in a reused tab can leave a blank canvas: use a fresh tab.

## A fast monitor that stops at 60 fps

On Windows with two monitors of different rates (Frank's PC: 60 Hz main, the O34's 165 Hz second), browsers stayed at 60 fps on
the fast one, on a blank page too: not the game, which has no limit of its own. Windows composes at 165, but browsers pace by the
main screen (2027-01-02: Playwright's Chromium 161, Chrome 159, Edge 159; Firefox not tried there). With
`--enable-features=UseCompositorClockVSyncInterval` Chromium gets the screen's own (164.8, median 6.1 ms, p99 6.4);
`--disable-frame-rate-limit` gives 2800, which is no use. While Windows has the screens off (10 min without input) every browser
gives a false 56 fps.

**The desktop app does not switch it on** (Electron 45.8.2, Chromium 156, 2027-01-02, empty page, two runs): on the 165 Hz
screen 60 becomes 165, but on the 60 Hz main one frames then come unevenly: median 18.1 ms, p99 18.7, longest 24.5, without it
16.7, 17.2 and 17.7.

**To measure there, one command:** `pnpm bench --screen --preset high,ultra --aircraft cadet` (`--map kbos`, `--only woods,flight`):
a full-screen window (with that switch, if the screen is faster than the main one) on the screen named in `~/.f-light/test-screen`, woken and kept on; frames a second,
median, p99 and longest of each scene, standing still. It fails when an empty page there does not get the screen's rate. Not
while a `pnpm job` runs.

The game on that screen at 3440x1440, RTX 2060, Cadet, summer, dev server (2027-01-02), frames a second:

| Marshfield | chase | ground | cockpit | houses | housesInWoods | woods | inWoods | flight |
|---|---|---|---|---|---|---|---|---|
| High | 164.8 | 163.5 | 163 | 165 | 164.8 | 92.3 | 83.7 | 164 |
| Ultra (drawn 4096x1714) | 83.6 | - | - | - | - | 67.9 | 55.1 | 139 |

Boston: High downtown 164.3, Back Bay 165, Avenue 163.8; Ultra downtown 158.3, Avenue 134.8.

In a player's own browser, what lifted the limit in all three browsers tried (Frank, 2026-12-30):
1. **Settings > System > Display > Graphics**, the browser (Add desktop app if it is not listed): **GPU preference: High
   Performance** and **Optimizations for windowed games: On**. For each browser; restart it after.
2. **The fast monitor is the main display** (Settings > System > Display > Multiple displays). Without this it stayed at 60;
   perhaps because a browser's window opens on the main display first: not known.

For the frame rate without any limit use `pnpm bench` alone, which measures the work of a frame: 120 fps leaves 8.3 ms, 165 fps 6.1 ms.

## On a phone or a headset

- **On USB, one command, untouched:** `pnpm bench --on SERIAL --map national-mall --preset high` (serials: `adb devices`; several with commas, laptops
  of the station among them). `--against REF` measures that commit first, then this copy; `--only`, `--note` as usual; what each layer costs is always included.
  It takes the device's lock, opens a tab of its own, starts the benchmark, waits, shows the results, then closes the tab and puts back what it changed.
  A Quest need not be worn. The S21 Ultra: add `--app`, which measures in the dev app at 120 fps. A phone at its lock screen is refused: Frank unlocks it.
  One run is one round: it frees the device after it, so don't lock it by hand for hours around several (TOOLS.md, Devices).
  Don't start two `--against` the same commit while either still builds: they share its copy. Code: `apps/web/e2e/usb.ts`.
- **The benchmark by hand**, on a device that is not on USB:
  1. On the computer: `pnpm bench --serve`. It builds, then prints a short address.
  2. On the device, on the same Wi-Fi: open it, type the device's name (browsers don't tell the
     model, and Firefox gives several GPUs the same name) and tap Start. Charge it and leave it
     alone: about 10 minutes, 20 on a slow phone. It says when it is done.
  3. On the computer: `pnpm bench --results`; `--device s21` for one device, `--details` for what
     was loaded and the long frames.

  It runs every preset in full screen, turned to landscape, then in the browser's window, whose
  bars change the size drawn. It keeps the screen on, and a scene is done again if the screen
  went off anyway. The name is filled in: the computer knows a device by its hardware, in any browser
  (`devices.json` in the results' folder; edit it to rename one). Each copy of the repo serves on its own
  port, 4320 and its number, so the address stays. Each preset is saved as soon as it is done; if the browser closed the page,
  open it again and tap Continue. The player's own settings are not touched.
  `/boston` instead of `/b` does downtown Boston, the most buildings there are; it needs the geodata
  server running on the computer (`pnpm bench --map kbos` does the same on the computer itself, unchecked).
  Any browser on the network gets the scenery from the bench server, not paired in the dashboard; if the
  geodata server is off, the page says so, as bare ground does 60 fps on anything.
  `/b?presets=low&runs=window&scenes=woods,ground` does less, and `?bench=1` works with `pnpm dev`.
- **To play that same build on the device:** the address `--serve` prints, without `/b`. It is as `pnpm preview --dev`:
  every developer feature (drafts, the flight log, the frame rate, VR), the scenery streamed from this computer's
  geodata server, and "Report a bug" with the log and the flight log, and telemetry, to this computer's API, both through
  its own server (`/places-dev`, `/api`): `pnpm bug-reports` and `pnpm stats` read them, with the build's commit. With
  `?bench` in the address, and in every other `pnpm bench` run, the page has no API (`src/platform/api.ts`) and none of
  those features (`devFeatures.ts`), so it loads and sends nothing more; it streams scenery only when the address names
  a map (`placesBase.ts`). Signing in needs `pnpm dev`.

  | Column | What it says |
  |---|---|
  | `fps`, `ms p95`, `ms max` | What the player sees; never faster than the screen |
  | `work` | ms a frame, script and GPU one after the other, without waiting for the screen: what is to spare when `fps` is at the screen's cap |
  | `script` | Of `work`, handing the frame over: the processor |
  | `pixels` | Of `work`, what is saved drawing an eighth of the width and height: the GPU filling pixels |
  | `trees`, `buildings`, `ground` | ms less without them (full screen only); `?`: too little to tell from the device's own ups and downs |

  The files in `~/.f-light-sim/perf/results` have more: every frame's times, the browser and GPU's details,
  texture formats, memory. Small differences (1 ms or so) are noise.
- **Stutters while playing** (`pnpm dev` only): frames of over 20 ms that also took twice the
  usual time go to `~/.f-light-sim/perf/hitches.jsonl` (`pnpm bench --results` sums them up), with the view, the place, how dark a lesson's scene change was (`fade`), what the script did
  and whether shaders, meshes or textures were made just then. A long frame with a low `cpu` and
  nothing made was the GPU, the garbage collector or the device itself.
- **On screen** (`pnpm dev` only): under the frame rate, the script's and GPU's time, draw calls
  and triangles.

How to compare on a device:
- **From the same temperature:** `--against` with `--on` always runs the older build first, so the newer one gets a warmer phone. On the S21 Ultra that
  alone cost 6 of 88 fps (Logan, High, started at 29.5 C and at about 33). Before believing a small loss, run each build by itself once
  `adb -s SERIAL shell dumpsys battery` says the same `temperature` (tenths of a degree),
  or run the pair a second time the other way round (the newer build checked out, `--against` the older; then the older, `--against` the newer)
  and average each build. 30 December 2026, S21 Ultra, High, `--app`, b15a929a and 03f8422a (haze and aircraft shadow fixes): whichever ran second was
  slower in most scenes, by up to 7 % (chase once by 15 %); averaged, woods 39.0 and 38.9 fps, overview 47.5 and 47.5, flight 56.0 and 55.9: no cost.
- **One thing left out at a time inside one run**, each between two whole frames that wait for the GPU, or
  shader versions swapped in shuffled turns within one loaded page: two builds page by page are too coarse
  (on the Blackview two sets of runs disagreed by 7 ms in the same scene). The kPad repeats to 0.3 ms.
- **Two builds in turns** (before, after, after, before), the same scene order, presets and screen mode, each
  from the same temperature. Count in how many turns one was faster.
- The game sets its resolution anew each frame (`scene.ts`): a test that lowers it once measures nothing.
- A shader can be changed in the page itself (`gl.shaderSource`), one part at a time, with no build between.
- **`#if 1` is false in a Babylon shader:** its processor takes the 1 for a define's name. Look at a picture
  of each version before measuring.
- A phone keeps the world's tiles between runs (Cache `f-light-world-tiles-v1`): a run "without" must delete
  them first. A page screenshot resets the size `phoneView` set.
- A script stopped half-way leaves its tab flying on the phone: close it (five open took the Blackview to 12 fps,
  and adb stopped answering).
- The Quest's browser holds a page at 90 Hz: a result of 11.1 ms is that limit, and hides a difference. Draw the scene six
  times for each wait for the GPU and divide. Page loads of the same build differ by about 0.2 ms.
- **A Quest nobody wears does draw**, at its full 90 fps in a page and 72 in VR, once told it is worn: `pnpm bench --on` does it. If a page then gets
  no frames, its tracking has put it to rest: someone must move it.
- **In VR on a Quest:** `pnpm bench --on SERIAL --vr --preset high --only woods,inWoods,flight --runs 2`, nobody wearing it (by hand: TOOLS.md, "VR with
  nobody wearing it"). With `--against REF` both builds run in turns (REF must have `--vr` itself: from 30 December 2026). The scenes are the flat ones, seen from the same places
  with the head level, but VR shows a wider view than a screen, has no `chase`, and in `ground` no radio with a video. Its columns:

  | Column | What it says |
  |---|---|
  | `fps`, `stale/s` | The headset's own: frames shown a second, of 72, and those that came too late, so the one before was shown again |
  | `app ms`, `GPU MHz`, `GPU %` | The GPU's time for a frame, and the clock it chose for it: the same `app ms` at a lower clock is less work |
  | `script` | ms a frame of the page's own code |
  | `draws`, `k tris` | As sent, once for both eyes (`render/multiview.ts`): the GPU draws each twice |

- **Measure the S21 Ultra at 120 fps, in the dev app.** At 60 every build that manages 60 looks the same, and a loss from 110
  to 70 goes unseen: a result of 60 there says nothing, nor do the ones marked "(cap)" or near 60 below. Its Chrome gives a
  page 60 even with the screen at 120 Hz (Chrome 159, 2026-12-28); our app asks for the screen's fastest mode and
  gets 120. One command does it all, in 5 seconds: `pnpm devices lock R5CR92XQR4B --why "..."`, then `pnpm devices fast
  R5CR92XQR4B PORT` with your build served on this PC at PORT. It turns power saving off and the smooth screen on, counts
  the frames of an empty page (and fails under 110), opens your build in the dev app (and fails if it opened elsewhere)
  and prints the address for Playwright's `connectOverCDP`. In place of PORT it takes a whole address: for the benchmark
  `"http://127.0.0.1:PORT/b?map=national-mall&presets=high&runs=full"`. Don't send the app to a redirect such as `/b`
  yourself: it hands one to the phone's browser, and the benchmark then runs in Firefox, at 60. `pnpm devices unlock R5CR92XQR4B` closes the app and puts the phone's settings back.
  The phone must be past its lock screen. The benchmark leaves no picture: to see a scene, open
  `"http://127.0.0.1:PORT/?bench=manual&preset=high&map=national-mall"` the same way, call `__bench.show('mallFromAir')` in the
  page over `connectOverCDP`, then `adb exec-out screencap -p`. Compare builds with the same picture on the screen: a fix that moves the camera changes the
  cost by itself, so the older build needs that fix too.
- **`work` is not a frame.** The benchmark's `work` adds script and GPU one after the other and waits for the GPU, which also makes the script look slower than
  it is. It compares builds; to say what a part costs a player, compare the game's own frames with the part shown and hidden, at 120 Hz.
- **On the kPad (Mali) `work`, and the layers of `--layers`, leave out most of the pixels**: the one pixel they read comes back before the rest is drawn.
  Over the Mall the ground is 1.5 ms of `work` and 24 of the game's own frame, and pixels saved by the changes of 1 January 2027 left `work` as it was.
  Compare its `fps` there, in scenes under 60, and know that it goes in steps: a frame waits for the screen, 33 or 50 ms. What stands below of this tablet by
  `work` (corners against pixels above all) may be wrong.
- **To test the resolution**, set the hardware scaling and then hold it: `engine.setHardwareScalingLevel(n); engine.setHardwareScalingLevel = () => {}`.
  `scene.ts` sets it back every frame, so without that the test changes nothing. Move the camera with `__bench.show({ eye, look })`: the world's origin follows it.
- On the S21 Ultra, GPU cycles a frame (`/sys/class/kgsl/kgsl-3d0/gpu_clock_stats`: time busy at each clock)
  repeat within 1-2 %, where milliseconds move with the clock.
- Battery saver on the Blackview over USB: `adb shell "dumpsys battery unplug; cmd power set-mode 1"`, and back:
  `"cmd power set-mode 0; dumpsys battery reset"`.

### Measured so far

Every run is in `pnpm bench --history`, by device and commit. These are the latest to compare against.
Targets: DECISIONS.md, Rendering and performance, Target device.

**Every built map on the Blackview**, Low, full screen (720 × 360), 31 December 2026, on e4d38634. Work: ms to draw a frame, over the map's scenes;
loaded: until the first scene is whole, a busy computer serving it.

| | fps, middle scene | Slowest scene, fps (19 of 20 frames within, ms) | Work, ms | Triangles, k | Textures, MB | Loaded, s |
|---|---|---|---|---|---|---|
| San Francisco `ksfo` | 61 | `sanFranciscoTerminals` 54 (24) | 20-39 | 48-122 | 221-394 | 100 |
| Boston `kbos` | 60 | `bostonFlight` 47 (37) | 32-54 | 79-191 | 265-340 | 93 |
| National Mall | 60 | `mallFlight` 50 (31) | 30-45 | 66-128 | 110-220 | 64 |
| Grand Canyon | 56 | `canyonFlight` 46 (41) | 31-44 | 255-393 | 304-370 | 80 |
| Monument Valley | 61 | `valleyFlight` 49 (38) | 20-27 | 50-81 | 284-302 | 51 |
| Hoover Dam | 61 | `damFlight` 45 (42) | 32-47 | 158-199 | 278-386 | 73 |
| Zurich `lszh` | 60 | `zurichFlight` 55 (25) | 23-36 | 34-80 | 228-233 | 93 |
| Marshfield | 56 | `woods` 36 (42), `ground` 41 (38) | 25-64 | 29-84 | 179-186 | 53 |

Nothing is under 30 fps. But for Marshfield's woods, whose trees take 35 of 64 ms ("Trees sent for nothing"), and San Francisco's terminals, a map's slowest scene is the flight, as scenery streams in.

**Boston** (`/boston`, with Logan, the bridges and the skyline), full screen, fps in the harbour / downtown /
on the flight, 24 December 2026. S21 Ultra: 9cccaa7d, Low b64fc893; kPad and Blackview: c8ed36ca, High 9cccaa7d; S25
Ultra and the Pavilion in Firefox: 5dd22866; the Pavilion in Edge and the Satellite: 35f7734e.

| | Low | Medium | High | Ultra |
|---|---|---|---|---|
| S21 Ultra | 59 / 60 / 59 | 60 / 60 / 60 | 59 / 58 / 59 | not run |
| kPad | 59 / 52 / 54 | 41 / 35 / 36 | 14 / 12 / 13 | not run |
| Blackview BV4900 Pro | 27 / 40 / 31 | 24 / 23 / 20 | 10 / 7 / 7 | not run |
| S25 Ultra, Edge | 60 / 60 / 60 | 60 / 60 / 60 | 60 / 58 / 60 | 58 / 59 / 59 |
| S25 Ultra, Firefox | 59 / 60 / 59 | 51 / 53 / 59 | 47 / 60 / 58 | 60 / 59 / 58 |
| HP Pavilion, Edge (1920×1080; Ultra 2880×1620) | 60 / 39 / 41 | 41 / 28 / 29 | 39 / 26 / 24 | 20 / 13 / 13 |
| HP Pavilion, Firefox | 46 / 33 / 33 | 42 / 26 / 24 | 37 / 24 / 23 | 13 / 11 / 12 |
| Satellite, Firefox on Linux (1366×768; Ultra 2049×1152) | 59 / 60 / 58 | 46 / 45 / 55 | 39 / 44 / 40 | 17 / 19 / 20 |

- The S21's Medium and High and the High of the kPad and the Blackview are from before the bench waited for
  tiles (b79f36c1): some buildings may have been missing. The Blackview's harbour was still being built.
- Since (25 December, What Boston drew for nothing): Medium downtown kPad 46 fps (21.9 ms a frame), Blackview
  41 fps by the median frame (38.9 mean; 27 downtown and 25 on the flight before the batches). Satellite High
  48.7 -> 57.9, Medium 58.4 -> 60.1. HP Pavilion in Edge 59-60 on Medium and High. High flight: Satellite 50-52,
  HP Pavilion 59.7.

**Boston before 24 December 2026** (superseded baseline `4924ad61`): moved to `docs/others/history/PERFORMANCE.md` (all five scenes: `pnpm bench --history --commit 4924ad61`).

**National Mall**, full screen, fps, 28 December, on 4185dd8a (the kPad: b38433e3, before the scene over the pool was added):

| Device, preset | From the air | Lincoln Memorial | Monument | Capitol | Low over the pool |
|---|---|---|---|---|---|
| S21 Ultra, High, 3198x1440, dev app at 120 Hz | 62.9 | 78.1 | 78.0 | 92.1 | 52.0 |
| Quest 3, a flat page, not worn, High, 1280x800 | 90 | 90 | 90 | 90 | 90 |
| kPad, Medium | 58.0 | 57.6 | 46.9 | 59.0 | |
| Blackview, Low, 674x280, Chrome | 59.0 | 59.0 | 53.7 | 56.1 | 56.9 |
| Pavilion, High, 1920x1080 | 60 | 60 | 60 | 60 | 60 |
| Satellite, High, 1366x768 | 45.8 | 38.2 | 43.5 | 55.4 | 27.9 |

- Boston on the same S21 and app (06a9c2b7): harbour 119.9, downtown 93.6, street 120.2, Back Bay 89.6, terminals 119.8, flight 85.0.
  So the Mall is dearer there than downtown Boston.
- **On the S21 it is the pixels.** The game's own frames, High, all pixels -> half as many across and down: from the air 22.8 -> 15 ms, Lincoln 19.2 -> 12.2,
  Monument 18.9 -> 13, downtown Boston 17.5 -> 11.4. What a frame gets shorter by from the air with a part hidden: trees 8 ms (nearly all of it the far impostors),
  ground 6.5, buildings 1.
- **In flight along the Mall phones are slower than in most still views:** `mallFlight` 56.8 fps on the S21 (Boston's flight 82), 33 on the Blackview (5 % of frames over
  61 ms). Why is not known. On the PC (1600x900, High) it is not so: 60 fps, 95 % of frames under 22 ms; the 76 to 79 redraws of the shadow maps
  cost 0.1 to 0.5 ms of script each, no more than in Boston. Garbage is 460 to 910 KB a frame, from streaming, against 40 to 100 KB standing still.
- Repeated and hidden faces are not worth work: 15 triangles of 620,000 at most are exact repeats; walls inside other buildings are 1.3 to 5 % near by, as in Boston.
- **Tried, no gain: the streamed forest in squares of 500 m** instead of a tile's 1.8 km (`worldTrees.ts`), so that those out of range are left out. Together with leaving
  out whole tiles out of range (kept, `treeBatch.ts`), a third fewer trees went to the GPU at Lincoln (25,560 -> 17,216), but with 20 to 35 more draws
  the frame rate on the S21, Quest, Blackview, Pavilion and Satellite stayed the same.
  That was with a forest's few trees a tile. Where a city lists its trees, five times as many, a cut by their number does gain: next line.
- **A streamed tile's trees are drawn by cells** (`treeCells.ts`, 2026-12-31): a tile of over 1,000 trees is halved until none has more, at most 16 cells; its buffers
  stay one, in the cells' order, and cells side by side go in one draw, so there are no more draws. A camera or a shadow map draws the cells it can see. Measured with the cities'
  listed trees, before and after: kPad Medium, Georgetown 40.0 to 41.9 fps (work 47.1 to 43.7 ms), San Francisco's Mission 50.4 to 54.7 (35.2 to 34.0); S21 High, Georgetown
  about 13.3 to 12.8 million GPU cycles a frame; Marshfield's woods the same within the noise. The longest frames while loading stay the same.
- **The S21's fps move by up to 10 between runs of the same code** (`mallMonument` 67.5 to 77.6, `lincolnMemorial` 67.4 to 77.8, five
  runs each, 28 December): one run proves no change of that size, and compare `work` too (±1.5 ms, now and then more).
  **`--against` always measures the older commit first, on the cooler phone.** A commit against itself, three pairs, Boston: the second
  run lost 2.5 to 6.8 fps in Back Bay and 7 to 24 downtown. So before calling a drop a regression, run `--against HEAD` as well: that is
  what the order alone costs. Or compare first runs only, each after 2 minutes of rest.
  A scene the older commit lacks (`mallPool`, before 28 December) makes its half fail: leave it out with `--only`. To measure it all the same, compare with a local branch: the older commit with only the scene's commit on it (`git cherry-pick`).
- The S21 loads the Mall in 15.7 s (672 files, 106.5 MB), Boston in 13.2 s.

**Marshfield**, full screen, script ms / fps, on e908de82 (25 December, trees and city batched):

| Device, preset | Woods | Houses in woods | Flight |
|---|---|---|---|
| S21 Ultra, High | 11.8 / 35.0 (37 since 26 December) | 8.7 / 60 | 8.2 / 57.2 |
| Quest 3, a flat page, High | 6.3 / 71.9 | 4.9 / 90 | 5.1 / 89.0 |
| Blackview, Medium | 51.9 / 10.3 | 24.9 / 24.4 | 24.6 / 23.3 |
| Blackview, Low | 16.9 / 39.8 | 13.3 / 60.0 | 12.8 / 59.2 |
| kPad, Low (1cedbabb) | 6.5 / 42.7-44.2 | 4.5 / 60 | |
| Pavilion, Medium | 9.0 / 37.3 | 6.2 / 60 | |
| Satellite, Chromium, Low (7ccb0ef2) | 3.3 / 59.9 | 1.5 / 59.7 | 2.5 / 60 |
| Satellite, Chromium, Medium (7ccb0ef2) | 6.9 / 15.9 | 3.8 / 34.5 | 4.9 / 37.9 |
| Satellite, Chromium, High (7ccb0ef2) | 8.6 / 13.3 | 5.0 / 31.3 | 6.2 / 32.5 |
| PC, CPU 4x slower, High | 14.8 / 54.8 | 12.3 / 58.7 | 14.2 / 54.8 |

- The woods are the slow scene on nearly every device on Medium or High.
- The Satellite's woods wait for the graphics card: 52 ms of pixels a frame on Medium, 64 on High. Its other scenes: 59-60 fps, but `sunBehind` 47 on Medium
  and 46 on High, `overview` 46 on High (one run each).
- Quest 3 browser window 1280×670 (cap 90), not VR, 2026-12-23 (099f4932): woods 89 / 90 / 76 / 52 on
  Low / Medium / High / Ultra, the RC view (`ground`) 90 / 90 / 90 / 38, the rest 90 (Ultra 41-90).
- **Quest 3 in VR**, 72 Hz, both eyes in one pass, 2016 × 2112 an eye, summer, benchmark build (main at 09b09808 with the clear of "VR: both eyes in one pass" fixed, 2026-12-31), 2 runs each, fps and the
  GPU's ms a frame (at 640 MHz, its most, where it is not at 72 fps). Marshfield streamed, as a player has it (`--map marshfield`); the old trees are those before the set (gone since 2026-12-31):

  | | Woods from the air | Inside the woods | Flight |
  |---|---|---|---|
  | Medium | 70-71 fps, 10.2 ms | 71-72 fps, 9.3-9.9 ms | 71-72 fps, 8.3-8.8 ms |
  | Medium, old trees * | 65 fps, 13.7 ms | 71-72 fps, 11.2 ms | 72-73 fps, 9.6 ms |
  | Medium, main at fe5cd040, no hidden leaf cards | 71-72 fps, 9.4-9.5 ms | 72 fps, 9.6-9.7 ms | |
  | High | 56-57 fps, 15.7-15.8 ms | 62 fps, 14.4-14.5 ms | 68-69 fps, 10.3-10.7 ms |
  | High, main at fe5cd040 | 61 fps, 14.6-14.7 ms | 62-63 fps, 14.3 ms | |
  | High, the same, no hidden leaf cards | 62-63 fps, 14.2 ms | 65 fps, 13.7 ms | |
  | High before PRs 146-172 * | 59-60 fps, 14.9 ms | 64 fps, 13.8-13.9 ms | 69-70 fps, 10.4-10.5 ms |
  | High, old trees * | 44-45 fps, 20.0 ms | 50 fps, 18.0 ms | 66-68 fps, 11.5-11.9 ms |
  | Ultra * | 34 fps, 26.8 ms | 36 fps, 25.6 ms | 60-62 fps, 13.9 ms |
  | Ultra, old trees * | 28 fps, 32.4 ms | 30 fps, 30.1 ms | 52-53 fps, 16.6-18.4 ms |

  \* On main at 8cd29b2a, before PRs 146 and 168-172, with the same fix. Those cost High 2-3 fps and 0.6-0.9 ms in and over the woods, nothing in
  flight (both builds in turns, 2 runs each). All of it is the leaf cards of 146's near models; its bark and far pictures, and 169-172, cost nothing
  that shows. Same triangles, but the cards are 8 % larger and 46 % full, not 56 %, so the graphics card works out 8 % more pixels (47.9 against 44.3 million a frame).
  Three quarters of its time in the woods goes to pixels, most of them leaf cards one behind another: **what helps is fewer layers of them**, so
  the set maker leaves out those that others hide (TREES.md, "What the command makes"): 0.5-0.6 ms and 2-3 fps on High, nothing on Medium.
  No gain, measured the same way: cards cut to 6 or 8 sides (1 ms worse), leaf light and tint worked out in the corners, packed
  normals and colours, leaf pictures in two channels, less anisotropy, cards drawn from the outside in.

  | Boston | Harbour | Downtown | Street | Back Bay | Terminals | Flight |
  |---|---|---|---|---|---|---|
  | Medium | 72-73 fps, 7.4-7.5 ms | 72-73, 7.8-7.9 | 72-73, 5.7 | 72-73, 7.9-8.1 | 72-73, 5.5-5.6 | 70, 7.2 |
  | High | 72-73 fps, 10.0 ms | 72-73, 9.9-10.0 | 71, 8.8 | 72, 10.4 | 67-68, 8.8-8.9 | 68-69, 9.7 |
  | Ultra * | 71-72 fps, 11.5 ms | 69, 12.7 | 69-71, 9.8 | 61-62, 14.6 | 67, 10.1 | 63, 12.9 |

  At the runway on High 72 fps; the RC view on Medium and High 70, cockpit 72; lessons 72 (measured before that build).

## What we learned

The findings still in force, by cost. Device numbers from before 17 December 2026 include the two
costs of "What slowed the phones".

### What slowed the phones

Found by taking one thing away at a time from a running scene, timing whole frames in landscape. Not the number of trees.

1. **Never put `backdrop-filter`, or a `filter` or `mix-blend-mode` that takes in the canvas, over the flying
   view**: the browser copies and blurs the live picture for each every frame (8-17 ms on the kPad and Blackview).
   Use a plain darker background. `scene.render()` timings can't show it, only whole frames.
   `apps/web/test/osdRendering.test.ts` (in `pnpm check`) fails on any `backdrop-filter`, a new
   `mix-blend-mode`, or a filter on the canvas or the page around it.
2. **Leaves overlap many deep**, so their pixel program is what the woods cost: `TreeLook` ends the standard
   material's program early with the same light. The ground has `SPECULARTERM` off.

Both together: kPad Low woods 22 -> 50 fps, Blackview Low 21 -> 36-43, S21 Ultra High 34 -> 49.

**The HUD is not a cost** once nothing blurs the view behind it: hiding all of it saves 0-1.5 ms of a 50 ms
frame on the kPad, and Vue's updates take under 1 ms. Plain transparency over the view is fine. The FPS
counter is published at most every 250 ms, for fewer DOM writes (no frame rate gained).

### The stutter every few seconds

Frames of 100-400 ms every 3-10 s in flight, from the streamed world, which `pnpm bench`'s checked run leaves out
(`hitches.jsonl` showed it). Now:

- A tile wanted in this pass is never dropped (`worldTerrain.ts` keeps 160).
- A tile is rebuilt only when the ground under it changed (`WorldGround.chunksIn`).
- **Build anything that streams in through `render/buildQueue.ts`**, over several frames.
- `Effect.PersistentMode` keeps a shader when its last mesh goes (the next tile waited 100 ms for it).

kPad over Boston, Medium: 31 -> 58 fps, frames over 100 ms 35 -> 0.

### Long frames while scenery streams in

- A job in the build queue may not be as long as what it builds: any job may be a generator that goes on in
  the next frame (city models, buildings, trees, ground, decoding a city's tiles). OpenStreetMap buildings are
  built in 25 cells on High and Ultra too.
- The shadow maps are drawn anew once a second at most, not for each piece built.
- **The queue runs last in the frame, in the time left of it** (`createFrameRoom` in `render/buildQueue.ts`): at most 8 ms, more
  the more jobs wait; at least 1 ms, or a busy frame after another would build nothing. A device that has under 1 ms free on average
  is late whatever is built: it takes 2-8 ms as before, and so does any device with more than 120 jobs waiting.
- **What arrives together is work too**: ten ground photos of 512 px came at once, 2-3 ms each on the page. Photos are read in a
  worker (`render/photoWorker.ts`) and sent to the GPU as jobs of the queue; the water's pictures are painted a part at a time.
- **Short jobs that show at once go before the ground's tiles** (`addQuick`): photos, painting them on the map's own ground, and asking the
  server for the next ones. On the Blackview a tile takes 30 to 75 ms, so the 8 ms a frame build about 4 tiles a second, and a photo takes 2.6 ms:
  behind 86 tiles, 196 photos that were all in waited 20 s ("The ground's photos after the loading screen", below).
- **Look whether the scenery keeps up**: with a fixed 2 ms, long frames fell but 287 jobs waited at the end of the flight. Compare how long
  each kind of job waits for its start, not how many wait: new kinds of job raise that number by themselves.
- **Loops belong in functions of their own, not right in the generator**: there the same loop takes 2x as long
  in Chrome and 3-5x in Firefox.
- **Nothing is built twice** (`Footing` in `render/buildQueue.ts`): each finer ground tile used to rebuild all
  houses, trees and taxiways on it. All of Boston stands about 9 s sooner on the Blackview.
- Single frames of 100-180 ms while a tile is built are what is left. The Satellite freezes for 1 to 1.5 s now
  and then with the script idle, in older builds too: look at a run's longest frames before its average.

The last three changes to this (main 90f0f82f to 84af45be), Quest 3, VR, High, `pnpm bench --vr --against`, in turns; three runs each at the Mall, two at Boston:

| | fps | Late frames/s | Script, median | Script p95 | Frame to frame p95 |
|---|---|---|---|---|---|
| `mallFlight`, before | 62-63 | 16-21 | 8.3-8.5 ms | 16.0-16.3 ms | 29-30 ms |
| `mallFlight`, after | 62-63 | 15-17 | 9.8-9.9 ms | 13.6-13.9 ms | 23-25 ms |
| `bostonFlight`, before | 64-66 | 11-12 | 7.9-8.3 ms | 14.6-14.9 ms | 24-25 ms |
| `bostonFlight`, after | 66-67 | 10 | 9.0-9.1 ms | 11.4-11.5 ms | 22 ms |

- The median rises because more frames build, each less: 520 of 900 at the Mall, 270 before. Without the queue's time a frame's script
  is the same within 0.3 ms. Most late frames are not the streaming's: with all loaded, the same flight still has 85 to 120 of 900 over 20 ms.
- The price is a later start. S21 on High, one run each: city parts 48 -> 105 ms, building cells 129 -> 387 ms (medians), ground the same.
  Blackview on Low, one run each: city parts 687 -> 572, building cells 1297 -> 1607, none left at the end.
  `mallFlight` moves 3 m a frame, 200 m/s in VR, and at its end all is there in the headset's picture, before and after alike.

### Draws and batches

Babylon spends more script on a mesh than the GPU on drawing it: half the script or more is `Mesh.render`
on every device, about half of that binding materials; culling is 1.0-1.5 ms on fast devices, 4-8 on the
Blackview; garbage collection hardly shows. In VR each draw used to be sent once per eye. So:

- Billboards of all kinds are one mesh per tile (TREES.md, Draw calls).
- The aircraft's still parts are merged at load into one mesh per material and layer (`render/stillParts.ts`);
  moving parts, parts a lesson highlights and the FPV camera stay separate. A merged part is drawn whole when
  any of it is on screen.
- A tile of houses (walls, gables, roofs) is one mesh (`houses.ts`), the streamed world's too. A map's own are a batch in shared buffers as
  those are (since 2027-01-01): before, they were half of what the cameras looked through at Marshfield and Norwood ("What the script spends
  in the woods").
- **Batches** (`render/batch.ts`, `render/pool.ts`): the city's meshes and the ground bind their material once,
  and pieces that share buffers go in one call. Batches look through all their meshes in one loop.
- **A batch is two draws, and the few that show the aircraft's shadow go first** (1 January 2027): each draw goes near to far, but not the two
  between them. With the rest first, the Grand Canyon's far side was shaded and then painted over by the rim (`canyonFromAir`, Ultra, Satellite:
  22.2 fps with one draw for all, 20.8 with the rest first, 22.2 to 22.5 with the shadow's first; the GPU 39.1, 42.1 and 38.2 to 39.1 ms). So when a
  lighter shader makes a scene slower, look at the order of its draws.
- **By the box, not the ball**: tell Babylon (`cullingStrategy`); the box leaves out up to a third of the triangles.
- An airport's approach lights are two draws for all (Logan's chase view 127 -> 65 active meshes).
- `FlightEngine` (`scene.ts` `setMatrices`) skips a mat4 write equal to the last one at the same location (Babylon's
  cache compares an update flag, not values): billboards 15,476 -> 651 uploads in a flight. It assumes mat4 writes go
  through `Engine.setMatrices`: revisit if adding raw WebGL writes to Babylon programs or relinking them in place.
- Tile uploads refresh bounds once (f7c7337); recheck if enabling `doNotSyncBoundingInfo` or changing Babylon's
  buffer code. Trees write no instance buffers per frame.
- Training meshes (paths, zones, gates) are made at the first marker or part callout and kept after a lesson until
  a quality change: start a fresh session for comparisons.

### What the script spends in the woods

Marshfield, High, Satellite, 2026-12-31, before and after the three changes below: two pairs, one run each side, first pair / second pair:

| | script in `work` | work | cpu, middle | culling | draws | k tris | fps |
|---|---|---|---|---|---|---|---|
| woods | 6.11 -> 4.55 / 6.12 -> 5.32 ms | 21.9 -> 20.3 / 21.8 -> 21.2 | 12.9 -> 11.6 / 13.4 -> 12.1 | 2.6 -> 1.9 / 2.7 -> 2.0 | 125 -> 95 | 258.2 -> 258.2 | 52.8 -> 52.1 / 51.6 -> 51.9 |
| flight | 5.23 -> 4.50 / 5.11 -> 5.65 ms | 16.2 -> 15.3 / 16.3 -> 17.2 | 7.1 -> 6.8 / 7.1 -> 6.9 | 1.1 -> 0.9 / 1.2 -> 0.9 | 89 -> 79 | 222.9 -> 221.8 | 60 -> 60 / 60 -> 59.8 |

- **In flight no gain in script is shown**: the first pair's did not repeat. Only culling and draws went down both times.
- **The frame rate in the woods did not move**: the GPU alone takes 15 ms there, so what is left to win is pixels, not script.
- The picture stayed: of 1.44 million pixels in 18 pictures, at most 43 differ both times, scattered (the stats panel and build number left out).
- **The map's own houses were in no batch**: 33 draws that bound one material again and again, 78 of 151 meshes looked through (Norwood: 21
  draws, 151 -> 74 looked through). Look at `pnpm prof SCENE`'s list of meshes first: a name with a large count is such a case.
- **The list of what cameras look through** was made anew every 10 m of flight, through all 2,700 meshes of the scene. Now only when a mesh
  that no batch draws showed, hid, came or went, or one in the list was given to a batch (`watchMeshes`, `meshLists.ts`).
- **Vue**: setting a reactive value to what it is already costs about 1 us, and some 25 readouts are written each frame (`updateStatus`, `ui/live.ts`).
- What is left on the Pavilion, of 2.9 ms: the main view's draws 1.3 (38 meshes, none over 0.14), culling 0.4, the aircraft's own shadow map 0.37, the
  game's frame 0.27, garbage collection 0.2. All materials there are frozen but the boundary's and the far mountains' shaders.
- Left alone: the airfield's aprons, taxiways, lines, signs and lights (0.2 ms; each has a material of its own, so a batch would save three binds); the aircraft's shadow map when its
  shadow is out of sight (the test has to allow 40 m round the sunlight's line, and from on board the eye is inside that).

### Trees sent for nothing

Tried on 1 January 2027 and **not landed: a gain on the Blackview only**. The code is on the branch `perf/phone-woods` (6bc2a0fa, treeGather.ts).

Over Marshfield's woods on Low two in three trees sent to the GPU cannot show: 1,170 billboards sent and 355 in the picture and their range,
3,303 impostors and 1,191. A tile goes whole, and the vertex shader drops the trees one by one. The branch copies those that can show, near to far, into
buffers of their own, again once the eye has moved 8 m or turned 0.05 rad. The picture is the same (0.002 % of the pixels differ on Low).

Ms of `work`, main then branch, one value a run (the Blackview: 8ab02cde and c0eed7d6, before the gathering was spread over frames; the others 624f899e and 6bc2a0fa):

| | woods | flight | fps, woods |
|---|---|---|---|
| Blackview, Low | 62.5, 61.3 -> 52.1, 55.8 | 39.3, 38.9 -> 35.1, 31.9 | 36.1, 36.3 -> 40.7, 40.5 |
| kPad, Low | 32.1, 34.2 -> 31.1, 30.5 | 18.9, 19.3 -> 18.2, 17.2 | 53.5, 53.8 -> 53.6, 52.9 |
| kPad, Medium | 44.2, 44.3 -> 42.8, 44.3 | 27.7, 26.9 -> 26.6, 26.5 | 41.1, 41.4 -> 39.5, 39.5 |
| S21 Ultra, High, `--app` | 33.5, 24.2, 24.1 -> 35.2, 35.7, 35.8, 35.5 | 21.9, 26.2, 26.0 -> 22.4, 22.8, 23.8, 21.5 | 85, 78.4, 87.1 -> 83.2, 84.4, 72.9, 84.7 |

- On the kPad it saves 0 to 2 ms, about what equal runs differ by, and no frames a second. On the S21 the woods' work went up; why is not known.
  The longest frames (p99) are within the runs' spread on both.
- On High the far trees are not gathered at all: 16,000 to 27,000 in the tiles in sight, over the 8,000 past which going through them costs too much script.
- Gathering costs the Blackview 5 to 10 ms of script in the frame it falls in, of which sending the buffers is 0.5 (1.3 at most): the GPU is not waited for.
- No single part of the trees' pixel program stands out there: without the cover picture, the light or the dithers the woods take as long, within 2 of 62 ms.

### Trees: batched, or by WebGL of our own

Frank asked whether an engine of our own, or plain WebGL, would be faster than Babylon. Tried on the trees:
batching (`render/treeBatch.ts`, kept) has most of the gain. WebGL of our own added 0.1-0.4 ms on the devices,
within the turns' spread, and has to keep Babylon's GPU state right by hand (one slip turned the ground dark),
both eyes, and every change to a tree's look twice. High woods, script: S21 Ultra 15.7 -> 11.8 ms, Quest flat page
8.1 -> 6.3, PC 4x slower 20.6 -> 14.8. On Low there are few tiles, so little to gain.

- To keep new trees in it: one mesh and one material a tile, cut out rather than see-through (blended leaves need
  sorting between tiles), what differs between trees in the instances (`matrix`, `tint`). Each further material
  or shape is another batch, so few of them.
- A batch's meshes are not among what cameras look through (`c2bdef08`): they have to be told, by their box.
- Looping over a Map's pairs for every tile made 20 KB of garbage a frame: an array of objects makes none.
- Pixels differ only in ties between overlapping trees at the same depth, won by whichever is drawn later.
- The trial's code was not kept.

### Tree sets on trial

The method (TREES.md, "Tree sets"): a set made from any models draws its nearest few trees as those models and the
rest as pictures. Measure a set against today's trees, and with `--tree-near 0`, which shows what the models cost apart
from the pictures: `pnpm bench --on satellite --tree-set library-models --tree-near 0`.

Measured 2026-12-29, `library-models` (build f1f5c28d, the library's trees as of 532c4c32), three runs each in turn,
Marshfield's summer woods. Middle values; runs differed by 1 to 3 %, on Low, where the chips slow their clocks, by up to 30 % of the work. Frames a second (cap: S21 120, others 60),
today's trees -> the set -> the set's pictures only:

| | Low | Medium | High |
|---|---|---|---|
| S21 Ultra, over the woods | 120 -> 120 -> 120 | 120 -> 120 -> 120 | 41 -> 67 -> 77 |
| S21 Ultra, inside a wood | 120 -> 120 -> 120 | 120 -> 120 -> 120 | 57 -> 71 -> 90 |
| kPad, over the woods | 60 -> 58 -> 60 | 24 -> 47 -> 51 | 6 -> 13 -> 15 |
| kPad, inside a wood | 60 -> 60 -> 60 | 28 -> 43 -> 56 | 6 -> 11 -> 15 |
| satellite, over the woods | 60 -> 60 -> 60 | 14 -> 28 -> 29 | 12 -> 24 -> 27 |
| satellite, inside a wood | 60 -> 58 -> 57 | 16 -> 18 -> 27 | 11 -> 15 -> 25 |

The graphics card's ms, the same order:

| | Low | Medium | High |
|---|---|---|---|
| S21 Ultra, over the woods | 7.0 -> 6.6 -> 6.3 | 10.9 -> 8.3 -> 8.4 | 28.6 -> 19.4 -> 17.8 |
| S21 Ultra, inside a wood | 5.7 -> 6.6 -> 5.3 | 10.7 -> 8.4 -> 7.9 | 22.5 -> 18.6 -> 15.7 |
| kPad, over the woods | 22.5 -> 26.3 -> 24.5 | 55.8 -> 34.5 -> 31.9 | 40.9 -> 28.8 -> 25.9 |
| kPad, inside a wood | 20.5 -> 22.1 -> 19.7 | 52.4 -> 38.3 -> 30.2 | 37.0 -> 29.6 -> 27.9 |
| satellite, over the woods | 10.3 -> 11.3 -> 10.7 | 66.1 -> 32.4 -> 31.1 | 80.6 -> 38.1 -> 32.8 |
| satellite, inside a wood | 12.3 -> 14.2 -> 10.7 | 60.1 -> 52.1 -> 32.2 | 85.7 -> 62.5 -> 34.2 |

- **Medium and High gain a lot, Low nothing**: on the kPad and satellite the set is a little dearer there.
- **The near models are what is left to gain** inside a wood, by the pixels they fill (their layers of leaves):
  on satellite's Low, 3,000 triangles of them take 3.5 ms.
- Textures and buffers: +27 MB on Low, +14 on Medium, +4 on High. 64 px a view in the impostors in place of 96 would give 17 back.
- **A ring of low models past the near ones** (8 -> 40 -> 80 low models, Low, two runs): the kPad's graphics card 22.3 -> 25.4 -> 28.3 ms
  inside a wood, 60 -> 60 -> 55 frames; over the woods 58 -> 56 -> 53 frames. The S21's (one run): 6.2 -> 6.3 -> 7.1 ms, still 120 frames.
  So the pictures follow the near models at once: the S21 could afford the ring, the kPad cannot.
- **The same on changed trees**: the set built again (cd426f7c) from the library as of 19cc0528, whose maple has less than half the leaf layers
  it had, one run on the S21: High 40 -> 69 over the woods and 57 -> 74 inside; Low and Medium 120.

**Stopped** (Frank, 2026-12-29): no more work on this set (DECISIONS.md, Rendering and performance). Kept for its numbers.
What follows is of one set of pictures only, `?tree_set=blender`, with no models near: every preset draws three
crossed pictures a tree from the camera out, with no leaf clusters, bark or core near. A picture seen edge-on is
not drawn, and from above the crown seen from the top lies over them as a roof (`treePlane`, `vegetation.ts`);
without it the crossed pictures make stars from above.

| Frames a second, the game's trees -> Blender's (17 December) | Low woods | Medium woods | High woods |
|---|---:|---:|---:|
| kPad | 50 -> 48 | 19 -> 41 | 5 -> 12 |
| Blackview | 36 -> 35 | 11 -> 20 | 3 -> 7 |
| S21 Ultra | 60 (cap) | 60 (cap) | 50 -> 60 (cap) |

In chase nothing got slower. Near meshes were far slower; two pictures in place of three, impostors from nearer and
front to back drawing gained little. The kPad pays about 20 % for antialiasing on Medium. Batching gains it less (no
near models): PC 4x slower, High woods 13.0 -> 11.9 ms.

### What the near trees cost

Pavilion (Firefox, 1920 x 1080, High), 128 models of `game-models`, 2026-12-29. Work per frame in ms, all layers and then the trees
alone. One run a row, and rows of the same code differed by up to 5 ms over the woods and 1 ms inside, so read steps smaller than that as unproven:

| | Over the woods | Inside a wood |
|---|---:|---:|
| Before | 24.8, trees 13.8 | 18.8, trees 9.1 |
| Far pictures after the near trees | 23.2, trees 12.7 | 16.3, trees 7.2 |
| Near wood after the near leaves too | 19.0 to 24.2, trees 8.8 to 9.7 | 14.8 to 15.8, trees 5.9 to 6.4 |
| No models at all, for comparison | 15.9, trees 6.4 | 14.1, trees 5.7 |

- **The cost is pixels drawn over one another, not triangles**: at 1/64 of the pixels, 128 models take as long as none (7.1 and 6.9 ms).
- **Near to far from the eye** (`nearestTrees.ts`, `sortFrom`): they were drawn in the order the pilot's shape chose them, so some behind came before
  what hides them. Four runs each, in turn, trees alone: 9.15 to 8.47 ms over the woods, all four lower; 6.17 to 6.02 inside a wood, within the noise.
- **A far picture's view under a 15 % share isn't read** (25 % since where edges are hard, next line) (`vegetation.ts`, `TREE_BLEND`; the shares fade to nothing first, so no view comes or goes at
  once). Four runs each, in turn, trees alone: 8.91 to 8.38 ms over the woods, three of the four lower (8.57 to 7.66 in a trial of three);
  6.04 to 6.30 inside a wood and, in the default game, 20.2 to 20.1 and 14.1 to 14.5: no change beyond the noise. In the pictures,
  0.4 % of the pixels of the overview differ by more than 24 of 255, and steps of 2 m change as much as before.
  Dropped: the normal from one view only (7.78 ms, no better than the trial's 7.66, and the light can jump), and one view for all (6.72 ms, trees switch view).
- **An empty pixel of a far picture reads one view, not three** (`vegetation.ts`, `TREE_EMPTY`, 2026-12-31): the view of the largest share comes first, and where it shows that
  the others can't fill the pixel, nothing more is read; a view under 25 % (15 % with soft edges) isn't read, nor does it widen the quad. S21 High, million GPU cycles a frame, three runs each, in turn:
  Georgetown with its listed trees 12.8 to 12.15, Mission 8.1 to 7.9, Back Bay 9.95 to 9.5, Marshfield's woods 11.7 to 11.3, inside them no change. The picture is the same to
  the eye; none jumps: a turn of 30 steps of 1 degree round a tree 45 m off, and 60 m over the woods in steps of 2 m, change each picture as much as before.
  With soft edges (a headset) only a pixel with no cover at all stops there (0.01): at 0.3, 2 % of the far trees' pixels over the woods lost part of their fringe, 0.3 % clearly;
  at 0.01, 0.01 % change (Quest 3's GPU, 4 samples, exact pixels). It wins nothing there.
  With soft edges the share stays 15 %: at 25 % the far trees change 1.6 to 1.9 % more from one step of 0.02 degrees to the next, and their shimmer is what is seen in VR. That gives up
  some 5 % over the woods in VR (6.5 to 6.2 million cycles a frame, a run or two each, so rough).
  Tried on it, little or nothing: trees sorted by distance, fewer varyings, flat ones, a coarser mip level, and a 30 % limit.
- **With the slimmed oaks and pines** (684ed65e and the sets built on 2026-12-30), mean of four runs each, in turn, whole frame and trees alone:

  | | Over the woods | Inside a wood |
  |---|---:|---:|
  | `game-models` | 60 fps, 18.9 ms, trees 8.0 | 60 fps, 15.6 ms, trees 6.4 |
  | `library-models` | 60 fps, 19.9 ms, trees 8.7 | 60 fps, 12.5 ms, trees 3.8 |
  | The old trees, then the game's | 40.5 fps, 31.4 ms, trees 19.0 | 55.1 fps, 24.7 ms, trees 13.9 |

  Not run in turn with the fuller models, so what the slimming alone gives isn't proven.
- **The game with its old trees was no slower for this work**: 0789e6cd (main) and 556b0faa (the trees' branch), two runs each: 34.8 and 36.9 against
  38.9 and 36.2 fps over the woods, 60 and 60 against 59.7 and 60 in the overview, 54.4 and 55.8 against 55.8 and 54.3 in flight.
- Near wood was 3.7 to 4.2 ms over the woods and is 0.4 at most: it was drawn first, then covered by leaves.
- Tried and dropped, no gain that could be measured: lighter models for trees small on the screen (under 150 or 250 px), a
  shorter program for the wood, and the outer leaves of each tree first.
- Twice the models on Low and Medium (16 to 32, 32 to 64) cost slow devices at most 2.2 ms a frame, 2026-12-30, two runs each, `game-models`; whole
  frame's work, then frames shown a second. The far pictures are what weighs there: about 26 of the Satellite's 40 ms on Medium are trees.

  | | Over the woods | Inside a wood |
  |---|---:|---:|
  | kPad, Low, 16 → 32 | 33.7 → 35.3 ms, 55.9 → 54.9 fps | 28.8 → 29.1 ms, 60 fps both |
  | kPad, Medium, 32 → 64 | 42.9 → 42.8 ms, 45.2 → 45.1 fps | 41.5 → 43.7 ms, 51.6 → 48.4 fps |
  | Satellite, Low, 16 → 32 | 14.1 → 14.9 ms, 60 fps both | |
  | Satellite, Medium, 32 → 64 | 40.0 → 40.9 ms, 26.6 → 25.9 fps | |
- **Only the models in view are drawn, and none in the radio's video** (2026-12-30; TREES.md). All chosen models were drawn, also those beside and
  behind the camera, and the ground view's video drew them once more. Triangles of the whole picture, Marshfield, 1600 x 900, desktop
  Chromium; as many models are in view as before, and the ground view looks the same:

  | | Old trees | Set, all models | Set, in view, video of pictures |
  |---|---:|---:|---:|
  | Ultra: chase / ground | 329k / 461k | 505k / 790k | 375k / 462k |
  | Ultra: cockpit / woods | 439k / 837k | 559k / 648k | 496k / 617k |
  | High: chase / ground | 157k / 223k | 319k / 336k | 158k / 249k |
  | High: cockpit / woods | 194k / 560k | 352k / 391k | 221k / 370k |
- **Choosing the near trees** (2026-12-30): once a frame instead of twice, and only the kinds that changed are sent. The script alone (Node, no
  graphics card, 256 models, 60 frames a second): chase 0.34 to 0.18 ms a frame and 240 to 29 KB sent, ground 0.12 to 0.11 ms, with the cull included.
  In `pnpm bench` (High, processor 4x slower) `scenery` is 1.1 ms in chase, 1.3 in the cockpit and 0.7 on the ground; chase was 1.4 to 1.8 before.
- **Each material of the near models is bound once** (2026-12-30, `ModelHost`), for whichever kinds use it; before, each kind's wood and leaves were a
  mesh to Babylon, which did all its work for each: with five kinds in view, 10 meshes, now 3, on every preset. The draws stay 10, and
  the pictures the same. Low's old trees had no near models, so there it all came on top. Marshfield's woods, Low, PC with the processor 4x slower,
  while other work ran, 2 to 5 runs each, middle: script 7.1 ms with the old trees, 7.9 before, 7.0 after. Searching and sending is
  not the cause: 0.04 ms a frame in flight (Node, 32 models), under one kind sent a frame, and none with nothing moving.
  On the Blackview (Low, Marshfield, 3 to 4 runs each; frames a second) binding once gained 0.2 to 0.6 ms of script; the rest came from
  the rule for near models below and from cheaper pictures ("What the trees' pictures cost on Low"). The hashes are those in `pnpm bench --history`:

  | | Over the woods | Overview | In flight |
  |---|---:|---:|---:|
  | The old trees | 45.7 | 59.2 | 54.9 |
  | A mesh a kind (6b46f140) | 39.4 | 54.3 | 48.1 |
  | Bound once (cfc054d4), two sessions | 39.6, 40.3 | 55.5, 58.6 | 48.7, 50.3 |
  | And the rule and cheaper pictures (9fe17a4e), two sets | 44.5, 45.1 | 60.6 | 49.5, 52.3 |
  | No near models (`--tree-near 0`) | 37.7 | 59.4 | 52.8 |

  So over the woods and in the overview Low is as fast as with the old trees; in flight it is still some 3 frames slower (below). Inside a wood nothing changed
  (51.3 to 50.0 and 51.2 to 50.6 frames, the work a frame 59.4 to 55.9 and 59.3 to 58.0 ms); over the woods the work went from 66.8 to 59.9 ms.

  From the air the 32 near models cost 1.7 to 2.7 ms of script for 6 to 10 draws, and show nothing there: since then a tree is a model on Low only where
  its picture has too few pixels (TREES.md, "In the game"). In `flight` that is 2 or 3 tall trees in 4 of 7 frames.
  **Those frames took 2 ms more**: Babylon's work for each material drawn, 0.85 ms each on the Blackview, for the wood's and the leaves' one or two; choosing
  and sending is 0.3 ms of it. So the trees' materials are frozen (`softEdges.ts`, `freezeSoft`): the near models' draws went from 1.2 to
  0.8 ms a frame. Low, `flight`, the Blackview, 2026-12-31, frames a second; the new trees in turns, main (013666d2) and 85c304c7. f0e3593d has all but the frozen materials:

  | | Before | After |
  |---|---:|---:|
  | The new trees | 49.0, 49.3, 48.1 | 51.2, 51.1, 51.9 |
  | The old trees | 52.8, 52.0 (f0e3593d) | 54.1, 55.2 |
  | No near models | 54.6, 53.3 (f0e3593d) | 54.4, 54.0 |

  On High on the PC (processor 4x slower, other work running) no change is proven: `work` 18.7 to 14.5 and 20.2 to 14.0 ms in flight, but `cpu` 18.7 to
  18.9 and 14.1 to 16.3; in a profile what was changed is under 0.2 ms there.
  On the stronger devices it neither gains nor costs (1ddd408f and 3fd467a4, High): S21 Ultra with `--app`, the pair in both orders and averaged, woods 69.6
  and 70.3 fps, flight 84.9 and 84.9; Quest 3 in VR at Marshfield, two runs each, inWoods 65 and 66, flight 70 and 70 of 72, the GPU's time the same, Medium too.
  Choosing alone, 40 m up over a dense wood (Node, PC): 0.029 to
  0.007 ms a frame on Low, and with `?tree_sharp=1` on High at 1,080 lines 0.145 to 0.128, 0.027 there from 150 m up. Over the woods they pay for themselves:
  1.4 ms a frame less with them (25.2 against 26.6), as each hides the pictures behind it.
- **On maps with a streamed world** (2026-12-30, desktop, processor at full speed): only the map's own trees become models, never those of
  `worldTrees.ts`, so the count holds however many forests are loaded. Models drawn, `scenery` ms, and streamed trees loaded:

  | | Low | High | Ultra |
  |---|---|---|---|
  | Marshfield, chase | 0, 0.1 ms, 502 | 26, 0.3 ms, 23,945 | 134, 0.3 ms, 88,457 |
  | Marshfield, ground | 0, 0.1 ms, 502 | 84, 0.1 ms, 23,945 | 204, 0.3 ms, 88,457 |
  | Marshfield, `woods` | 30, 0.1 ms, 502 | 166, 0.1 ms, 23,946 | 166, 0.1 ms, 88,457 |
  | MSLP, ground | 0, 0.1 ms, 8,059 | 214, 0.3 ms, 35,409 | |
  | KBOS, terminals | | 1, 0 ms, 12,964 | 12, 0 ms, 43,498 |
  | KBOS, `bostonFlight` | | 0, 0.2 ms, 19,073 | 0, 0.2 ms, 60,999 |
- Tried and dropped (Frank, 2026-12-30): simpler models for the trees deep in a forest, told by the forest's edge. The most it could give is every
  model at a lower level: on High, Medium's models save 0.9 ms of 18.8 over the woods and 0.8 of 15.4 inside, Low's 2.2 and 1.5 (four runs
  each, `game-models`). Only the trees inside would change, so the real gain is a part of that. Ultra not measured.
- What is left over the woods: near leaves 3 to 5 ms, the far pictures 2.6 to 3.8 (two to six textures read a pixel on High and Ultra; measured before the skip), slanted
  filtering of the trees' textures 0.6 to 1.5.

### Cheaper far trees, and no trunks: tried

2026-12-30, `game-models`, two runs each, in ms a frame for the trees alone (woods: 30 m up; from high: 350 m up). Not built in.

| | Pavilion High, woods | from high | Satellite Medium, woods | from high | kPad Medium, woods | from high |
|---|---|---|---|---|---|---|
| Now | 8.3 | 6.6 | 26.2 | 6.3 | 27.7 | 18.3 |
| No trees at all past 800 m (High) or 600 m (Medium) | 6.5 | 3.7 | 25.1 | 3.3 | 24.6 | 10.8 |
| There, one plain picture, no normals | 7.7 | 5.1 | 27.5 | 6.3 | 28.5 | 17.0 |
| There, a flat colour | 7.2 | 4.7 | 26.6 | 5.5 | 27.7 | 15.0 |
| Near models without their wood | 8.1 | 6.6 | 26.2 | 6.9 | 26.5 | 17.9 |
| That, and pictures without their lowest part | 8.2 | 5.5 | 23.1 | 5.1 | 24.9 | 17.4 |

- **The far pictures are not what costs over the woods**: with none at all the slow devices save 1 to 3 ms of 26 to 28. From high they save 3 to 7.5,
  but a cheaper picture wins little of it: Medium's already reads one view. On High a plain picture past 800 m wins 0.6 to 1.5 ms and hardly shows
  (0.8 % of the pixels change clearly); a flat colour shows as blobs (6.5 %).
- **Near trunks cost nothing that can be measured.** The pictures' lowest part (below 0.36 of the picture, about the lowest 30 % of the tree, so some
  leaves too: the most there is to win) costs the Satellite 3 ms over the woods (26.4 to 28.8 fps), the kPad 2.8, and about 1 from high.
- Without it lone trees float, from 350 m up too (1.7 % of the pixels on Medium); in closed forest it hardly shows. So it would need to be
  told which trees stand in forest.
- The billboards between the near models and the impostors are not where the rest of the woods' cost is either: next section.

### Impostors sooner on Medium

2026-12-30, `game-models`, two runs each, in ms a frame for the trees alone (frames a second in brackets). The crossed billboards end, and
the impostors start, at the distance on the left. **Medium has 300 m** in a tree set since then (`LEVELS`), Frank's choice by eye;
200 m wins little more. Low keeps 200 m. No tree is a model past where the billboards start to fade, so Medium's models end at 255 m (425 before).

| Medium | kPad, woods | in the woods | chase, 40 m up | from high | Satellite, woods | in the woods | chase | from high |
|---|---|---|---|---|---|---|---|---|
| 500 m (before) | 27.7 (45) | 28.7 (49) | 12.5 (54) | 18.3 (55) | 26.8 (26) | 28.3 (26) | 2.7 (52) | 4.5 (58) |
| 300 m | 27.3 (46) | 28.3 (49) | 7.9 (55) | 12.0 (60) | 26.5 (26) | 28.1 (26) | 0.8 (52) | 3.6 (60) |
| 200 m | 26.0 (46) | 27.4 (49) | 6.0 (58) | 12.3 (60) | 26.8 (26) | 27.8 (26) | 0.7 (53) | 2.9 (60) |
| 120 m | 27.6 (43) | 29.1 (47) | 5.9 (58) | 12.1 (60) | 28.8 (24) | 29.6 (25) | 0.4 (52) | 2.0 (60) |

- **Medium wins from 300 or 200 m** in chase and from high (kPad 5 to 6 ms), nothing over or in the woods; 120 m is worse there.
- **Low wins nothing** from 120 or 60 m in place of 200 (kPad and Satellite, all four scenes): it stays.
- Pictures against 500 m, share of pixels that change clearly: from 300 m 0.4 % over the woods and in chase, 1.4 % from high; from 200 m 0.5,
  0.4 and 1.4 %. From 350 m up the dots of the crossfade are gone, as no billboard is in view.
- **The woods' cost is elsewhere**: the Satellite's trees take 4.8 ms on Low and 26.8 on Medium, and neither the number of near models nor
  this distance explains it. The ground grows too (1.0 to 3.3 ms). It is Medium's antialiasing: next section.

### Impostors sooner on High

2026-12-30, `game-models`, two runs each. High had 600 m (400 since: "High's trees and FXAA"); the shadows kept today's distance in the trial, as the billboards cast them. Pavilion: ms a
frame for the trees alone (60 frames a second throughout, but for one run at 300 m: 53 over the woods). S21 Ultra, in the app: frames a second.

| High | Pavilion, woods | in the woods | chase, 40 m up | from high | S21, woods | in the woods | chase | from high |
|---|---|---|---|---|---|---|---|---|
| 600 m (before) | 8.3 | 6.8 | 3.4 | 6.9 | 66 | 91 | 81 | 48 |
| 400 m | 8.8 | 6.7 | 3.7 | 6.1 | 66 | 93 | 76 | 53 |
| 300 m | 8.3 | 6.7 | 3.4 | 5.8 | 64 | 93 | 77 | 54 |

- **It wins from high only**: about 1 ms on the Pavilion and 5 frames a second on the S21, nearly all of it by 400 m. The rest is within what two
  runs differ by: the S21 warmed to 40 °C and its second runs were up to 17 frames a second slower.
- Pictures against 600 m, share of pixels that change clearly: 3.0 % from high (the same at 400 and 300 m), 0.4 % in chase, under 0.2 % in the woods
  and by the houses. Over the woods 1.8 to 2.0 %, but two identical runs differ by 1.5 % there. From high the nearest woods turn from light models into impostors.

### High's trees and FXAA

2026-12-30, `game-models`, three runs each in turn: High as it was (MSAA, 128 near trees, billboards to 600 m), and with 256 near trees and
billboards to 400 m, with either antialiasing. Frames a second; for the Pavilion (60 at most) also ms of work a frame.

| | | Woods | In the woods | Chase, 40 m up | From high | Houses |
|---|---|---|---|---|---|---|
| Pavilion | before | 60, 20.0 ms | 60, 15.8 ms | 59, 12.9 ms | 60, 18.2 ms | 60, 9.9 ms |
| | new trees, MSAA | 59, 21.2 ms | 60, 16.7 ms | 59, 13.3 ms | 59, 16.6 ms | 60, 9.6 ms |
| | new trees, FXAA (**now**) | 59, 13.7 ms | 60, 11.2 ms | 59, 11.2 ms | 60, 13.7 ms | 60, 8.0 ms |
| S21 Ultra (app) | before | 64 | 91 | 71 | 47 | 111 |
| | new trees, MSAA (**now**) | 65 | 84 | 69 | 50 | 112 |
| | new trees, FXAA | 59 | 71 | 66 | 50 | 95 |

- **High has the new trees since then** (`NEAREST`, `LEVELS`), Frank's choice by eye on the S25 Ultra: they cost the S21 at most 7 frames
  a second. **FXAA on computers only**: phones and tablets keep MSAA (`onPhone` in `packages/core/src/settings.ts`), as FXAA costs the S21 up to
  16 more. Ultra has 256 near trees as well, not measured.
- The S21 warmed from 27 to 40 °C: its third runs were up to 40 frames a second slower than its first, the variants being taken in turn.
- Shadows reach as far as before: the billboards that cast them still go to 600 m.
- Pictures (1920 x 1080) against before, share of pixels that change clearly: 4.7 % from high, 2.4 % over the woods (two identical runs: 1.3 %), 1.0 %
  in chase, 0.4 % by the houses, 0.1 % in the woods. From high it is the better picture: no trees dissolve in dots near the camera any more.

### Antialiasing over the woods

**The presets** (Frank, 2026-12-30): Low off, Medium and High FXAA, Ultra MSAA (4 samples a pixel); phones and tablets have MSAA in place of FXAA.

2026-12-30, two runs each, only the canvas's antialiasing (4 samples a pixel) switched (`&antialias=msaa`, `fxaa` or `off`). Frames a second (60 is the cap),
and in brackets ms a frame for the trees alone.

| | Woods, on | off | In the woods, on | off | Chase, 40 m up, on | off | From high, on | off |
|---|---|---|---|---|---|---|---|---|
| Satellite Medium, `game-models` | 26 (26.7) | 60 (5.9) | 26 (28.3) | 60 (8.0) | 52 (3.4) | 60 (3.0) | 58 (5.2) | 60 (3.8) |
| Satellite Medium, today's trees | 16 (53.8) | 41 (14.5) | 17 (51.5) | 51 (11.6) | | | | |
| Satellite Low, `game-models` | 29 (23.4) | 60 (6.1) | 30 (23.1) | 60 (4.9) | 55 | 60 (1.7) | 60 (1.4) | 60 (1.4) |
| kPad Medium, `game-models` | 45 (27.8) | 48 (25.0) | 49 (29.0) | 55 (22.8) | 55 (12.5) | 57 (11.3) | 57 (18.4) | 59 (16.5) |
| kPad Low, `game-models` | 52 (23.3) | 53 (21.5) | 60 (21.2) | 60 (15.4) | 60 (4.5) | 60 (5.1) | 60 (8.2) | 60 (7.7) |

- **On the Satellite (Intel HD 5500, Chrome on Linux) it is nearly all of the woods' cost**, whichever trees are drawn: 3.5 to 5 times the trees' time.
  Without it Medium runs as fast as Low there. The kPad loses 2 to 6 frames a second on Medium.
- Not our shader: alpha to coverage is off on a screen (`steadyTrees` is `vr`). Why this GPU pays so much was not looked into, nor
  whether newer Intel ones do; the leaves, cut out and many deep, are where it shows.
- Low has it off already.

**FXAA in its place** (one pass over the finished picture; Babylon's `FxaaPostProcess`), a trial of the same day, `game-models`, two runs each:
ms of work a frame, all of it, and frames a second in brackets.

| | | Woods | In the woods | Chase, 40 m up | From high |
|---|---|---|---|---|---|
| Satellite, Medium | 4 samples (before) | 40.5 (26) | 41.1 (26) | 15.5 (52) | 16.6 (60) |
| | FXAA | 19.7 (60) | 19.6 (60) | 14.3 (60) | 15.1 (60) |
| | none | 17.9 (60) | 17.6 (60) | 14.2 (60) | 14.6 (60) |
| Pavilion, High | 4 samples (before) | 20.5 (60) | 16.2 (60) | 14.0 (60) | 18.3 (60) |
| | FXAA | 13.3 (60) | 10.8 (60) | 10.9 (60) | 14.0 (60) |
| | none | 12.2 (59) | 10.9 (59) | 10.2 (60) | 14.4 (59) |
| kPad, Medium | 4 samples (now) | 42.2 (46) | 42.5 (49) | 30.7 (57) | 31.6 (60) |
| | FXAA | 43.2 (44) | 40.6 (51) | 31.7 (56) | 31.6 (60) |
| | none | 40.1 (49) | 38.2 (57) | 28.2 (58) | 29.4 (59) |
| S21 Ultra, High (app) | 4 samples (now) | 35.0 (66) | 25.3 (91) | 24.5 (81) | 34.2 (48) |
| | FXAA | 31.2 (63) | 27.0 (78) | 25.9 (72) | 33.1 (45) |
| | none | 30.8 (65) | 24.0 (87) | 22.4 (88) | 30.4 (56) |

- **Laptops win, phones and tablets don't**: FXAA more than doubles the Satellite's frame rate in the woods and saves the Pavilion 3 to 7 ms, for
  at most 2 ms more than no smoothing. The kPad is even, and the S21 loses 3 to 13 frames a second.
- **Looks** (stills, Medium): it also softens the edges of the leaves, which the 4 samples leave jagged, and breaks very thin lines up a little
  (the runway's edge line). Clearly changed pixels: 3.4 % from high, 0.3 to 0.8 % elsewhere. How it looks in motion was not judged.
- A canvas takes its samples when it is made, so a switch needs a new canvas or a reload.

### Distant trees that flicker

As the view turns, by less than a pixel even, distant trees flicker; in a headset it made Frank dizzy. Two causes:
the dots the farthest trees fade out through (`distanceFade.ts`, fixed to the screen, so each eye has others), and
leaves cut out at half their alpha. Depth precision hardly matters.

**What is done** (`render/softEdges.ts`): both go into the picture's antialiasing (alpha to coverage). About 25-40 %
fewer pixels jump between frames (measured with every tree soft). The player's choice, "Steady distant trees" (`steadyTrees`): in VR only unless
changed; `?bench=manual&steady=always` (or `off`, `vr`) measures it, and `&antialias=msaa`, `fxaa` or `off` antialiasing alone. On the Quest in VR some 1 ms of the GPU's time at most, now that near trees go without ("VR: both eyes in one pass"); kPad Medium 1-2 fps,
S21 High woods about 2.

**In a headset only trees beyond 400 m have them** (Frank, 2026-12-31; `SOFT_FROM`): the near ones cost the most and gain the least ("VR: both eyes
in one pass"). It goes by material, so by level of detail, with no draw call or test in a shader more: the models are hard, the impostors soft, and the
billboards soft only where they reach past 400 m. So it changes where the impostors take over: 400 m on High, but 300 m on Medium and 200 m on Low; on Ultra
(billboards to 1,200 m) only the models are hard. The streamed world's trees are all impostors, so all soft. Between two levels the dots stay each other's
complement, whichever is soft. On a screen "Always" still means every tree.

**If it is needed elsewhere**: `softEdges()` says in which pictures, for something far or near. Only an antialiased one: with a single sample a
leaf is drawn whole and grows, so "Always" does nothing with anti-aliasing off (Low), nor on the radio's screen.
Other scenery cut out or faded by dots (houses through `fadeWithDistance`, fences) can have it too:
`coverByAlpha(material, soft)`, a shader that writes its edge as alpha, and `fadeWithDistance(..., soft)` for a last level
only (between two levels the dots are each other's complement; soft, both would be half there).

### What the GPU worked out and nobody saw

On High the S21 Ultra's GPU is what is held back once it is warm, so less GPU work is speed kept. Same picture in all:

- The scenery's shadow is not looked up where the sun does not fall (`sceneryShade.ts`): Boston 8 % fewer cycles.
  It is looked up by `shadeAt`, half precision but for the places: 3 % more.
- The ground is drawn after the trees (`batch.ts`): Babylon draws all that is solid before anything cut out, so the
  woods' ground was worked out over the whole screen, then 96 % covered. A frame draws the solid first, buildings
  included, then the trees, then the ground.
- A tile's trees are drawn from near to far (`treeOrder.ts`), sorted as the camera moves.
- A map's own ground knows its skirts by their corners, as the world's does (`skirtsPlain` in `groundDetail.ts`), not by each pixel's slope, and reads
  no close-up pattern under water (`groundMaterial.ts`). GPU cycles a frame, 1 January 2027: Hoover Dam's flight 11 % fewer, Key Bridge and Longfellow
  Bridge 8, the dam from the air 7, Boston's harbour 6, the dam's face 4, the Mall 3, Back Bay none (scatter 2).

What is left at those places is no one thing: of 7.2 million cycles in the dam's flight, the ground's close-up pattern is 0.8, water 0.5, photos 0.5; of
8.1 in Back Bay, the maths of the windows is 1.2 (not their picture) and the scenery's shadow 1.

The windows' maths, rewritten piece by piece in the running page (S21, Back Bay, scatter 0.05 of 7.9): only the height of the reflected view, without the rest
of it, gained: 0.27 there; built, 3 % fewer cycles downtown, 2 in Back Bay, none shown at the harbour. What is the same all over a wall handed on by the corners (`flat`) instead of worked out in each pixel cost 0.6 more: on this
chip a value from the corners is dearer than a little maths. No road lanes, no lot for each window, no courses: 0.1 at most each.

Woods, all together: S21 High 27 -> 37 fps, Blackview Low 32 -> 35. Warm, 12 Boston flights in a row on the S21:
58-59 fps through the 9th, then 52, 48, 46 (was 43-44 from the 5th or 6th).

The ground's share, S21 High: the map's own ground against one plain colour 8 % (Boston downtown) to 22 % (Marshfield
flight); no one part of its shader stands out (slant filtering 10 %, the scenery's shadow 8 %, the rest 2-5 %). In the
woods 86 % is the trees' pixels. Downtown Boston: walls a third, the scenery's shadow 12-14 %, the ground 16 %, passes 13 %.

Tried and left out: the walls' depth first (14 % more, the chip skips hidden walls itself), half precision for walls,
trees and ground (2 % at most).

**Walls, shadows and passes, part by part** (26 December), S21 Ultra, High, downtown, of 9.9 million GPU cycles a frame (scatter 1 %):
walls 34 %, of which windows, brick and glass only 8 % (the panes 5 %, the picture they are read from 2 %, the sky in the glass 2 %) and the
rest their light and shadow; the scenery's shadow 14 % over walls and ground together; the aircraft's 2 %.

Kept, the picture the same:
- The canvas is opaque (`alpha: false`): the browser blended it over the page each frame. 0.07 million cycles a frame: 5 % on Low in
  flight, under 1 % on High.
- The scenery's shadow maps have 2 bytes of depth a pixel, not 4: some 50 MB less of the GPU's memory. No faster.

Tried, nothing to gain:
- One matrix for the three shadow maps instead of three: adding three more costs nothing either (the kPad gains: "What cities cost the kPad on High").
- The canvas is cleared, left for the aircraft's shadow map and come back to, which on a phone's GPU can mean storing and loading it whole. A second
  such trip a frame costs nothing on the kPad and at most 2 % (within the scatter) on the S21. Babylon's `lazyCanvasClear` does not
  help: the browser clears the canvas itself at a frame's first draw, so Babylon does it first, whatever the setting.

A page left open on the phone by a run that was stopped makes the next runs scatter by 10 % instead of 1 %: close them.

### Trees by their outline

Two in three pixels of a tree's flat pictures were empty, and an empty pixel is worked out too. Far and middle trees
are now cut to eight sides round what each picture shows, worked out from the pictures, so it goes with any trees:
Blackview Low woods 3 to 4.6 of 53-55 ms less (4.2 with the Blender set), Quest 0.3 to 0.8 of 23, S21 2 %.
**Leaf cards stay whole**: small on the screen, three times their triangles costs more than their empty pixels
(Quest 0.2 to 0.3 ms more; again in VR on High, 6 or 8 sides, 2026-12-31).

### Far trees of a city

2026-12-31, with the cities' listed trees, High, in Chrome at 3198x1440, autumn. S21 Ultra: million GPU cycles a frame (`gpu_clock_stats`, by each clock's
MHz), which heat moves less than frames a second; median of 3 rounds in turns, and they differ by up to 0.7. Compare within a table only.

| | Georgetown | Mission |
|---|---|---|
| as it was | 12.5 | 7.8 |
| no trees | 7.2 | 6.5 |
| no far pictures (impostors) | 8.2 | 6.5 |
| no near models, pictures in their place | 11.6 | 8.0 |
| no billboards | 12.2 | 7.7 |

So the far pictures are most of it, not the 194 near models (129,602 triangles; none at Mission). Medium's near models instead of High's win 0.3 to 0.5 in
Georgetown and nothing at Mission, so mixing the two wins less. What wins, each alone and then together:

| | Georgetown | Mission |
|---|---|---|
| as it was (second time) | 11.9 (12.1) | 7.8 (7.8) |
| far quads whole, 4 corners for 8 (`drawFrom`'s `plain`, past 300 m) | 11.4 | 7.6 |
| one view for three under 106 to 85 px | 11.0 | 7.5 |
| and a ball's light under 71 to 57 px, no normals read | 10.3 | 7.3 |
| all three, as built | 10.0 | 7.2 |
| and the pictures packed | 9.6 | 7.1 |

- **Why:** a pixel of a far tree read three colours and three normals, for a tree of a few dozen pixels; it reads one colour now. Not drawing those
  pixels at all would win only 0.5 more. The cut corners save empty pixels, which so small are fewer than the corners cost.
- **Both limits are 71 to 57 px now** (`SMALL`), and a trunk is told from leaves and lit upright, after this table: at 106 px a tree seen from above lost
  its trunk. Not measured again on the S21; it should win a little less than the table says.
- **Quest 3** (`App` time): Georgetown 15.6 -> 12.4 ms at 640 MHz, 58 -> 70 fps; Mission 5.9 -> 5.0 M cycles, 73 fps both. Packing is 0.1 of it, within the
  scatter. It keeps its blend of views, which holds back shimmer. Turning the head by 0.02° at a time, a pixel
  flickers by 2.1 of 255 for 1.8 in Georgetown and 2.6 for 2.3 in Mission (mean of 3 and 4 rounds; one build's rounds differ by as much: 1.5 to 2.1, 2.1 to 2.5).
  So perhaps a little more; nobody has looked at it with the headset on.
- **kPad** (Mali, Medium, ms a frame, median of 3): Georgetown 23.5 -> 21.6, Mission 17.9 -> 16.9. There too whole quads win: with the cut corners back, 23.1 and
  17.4. Packing wins 0.6 and 0.8.
- **Other sets**, Georgetown: `library-models` 12.3 -> 10.1, `old-trees` 11.1 -> 9.7 (S21, before the lower limit).
- **How it looks:** 1.4 % of Georgetown's pixels change by more than 24 of 255 in autumn and 0.3 % in summer, 0.4 % in Mission and Back Bay (0.1 and 0 between two
  pictures of one build), PC, 2560x1440. The undersides of small crowns are a little lighter. Flying past in steps of 2 m, or turning by half a degree, no tree jumps.
- **What it asks of a set's pictures:** leaves are pure grey (they are tinted), wood has some colour: a birch's 10 % is enough down at the trunk. Where a
  small tree's leaves had a colour of their own, they would be taken for wood and stay untinted.
- **Packed**, both pictures are ASTC 4x4 on the S21's Adreno, 48 -> 12 MB. The normals stay as they are.
- Comparing pictures step by step: a phone's own message ("Copied from ...") and a tile of the city coming in finer each change a whole step. Look at the
  two frames before blaming the trees.
- Not measured: the computers' frame time.

### What the trees' pictures cost on Low

With no near models the woods still take the Blackview 4.5 ms a frame more than the old trees did (26.6 against 22.1), with the same draws and script: the
graphics card. Counted by drawing Marshfield's woods in software, four directions (screens' worth of pixels; near models off):

| | Old trees | Today's |
|---|---:|---:|
| Covered by trees, one behind another | 13 to 14 | 16 to 17 |
| Worked out (the rest is behind a nearer tree) | 2.61 | 2.82 |
| Of these, then thrown away as empty | not counted | about 1.4 |

The quads (3) and the texture reads a pixel (2) are the same, no views are blended on Low, and trees go nearest first, so hidden pixels are
turned away early. The 8 % more is the crown from above. The rest should be a dearer pixel, the wood's own light above all (read from the shaders, not measured). Changed for it, the look kept;
together they gave the Blackview 39.5 to 45.1 frames over the woods, the trees' part of the frame 33 to 25 ms, and no change inside a wood (not measured one by one):

- The wood's light and the fade between levels are worked out at the corners. Risk: maths moved to the corners once made the Blackview slower (What Boston drew for nothing).
- A tree out of a level's range leaves the vertex shader first: 20 to 30 % of the billboards' corners and 30 to 50 % of the impostors' in the woods.
- The leaves' colours and light are in `mediump`.
- Streamed far trees are drawn after the near ones that hide them, as the map's own.

In the same count, models only where the picture has too few pixels are 7 to 12 of the 32 over these woods, which hide little (2.80 worked out; 2.48
with all 32), and 31 of them down in the woods (1.81; 3.86 with none). So over the woods Low may have lost some of the 1.4 ms that 32 models gave; the frames measured there before and after that rule were as many (40.3 and 39.5, in two sessions).

No gain in the same count: the quad that faces the camera first, or the crown first or last. Not done, as they change the look (pixels worked out; woods, in the
woods, in flight): two quads a tree for three, -17, -32 and -14 %; the crown from above only at steeper angles, -5 % in the woods and in flight.

### What Boston drew for nothing

Found by leaving one thing out at a time, Medium, downtown. Same picture:

- The aircraft's shadow only where it can fall and where the place it falls on is in sight (`render/aircraftShade.ts`).
- The haze's distance handed from corner to pixel once (`render/haze.ts`); only the linear kind in the shader.
- Streets: from 200 m up they were drawn quite transparent; now height counts.
- **Walls that face away** are left out before the GPU sees their corners (`render/awayWalls.ts`): upright walls lie in
  a mesh's indices by the way they face, so what can be seen is one run, still one draw. About 17 % fewer corners.
- Walls' windows from small repeating pictures (`render/facades.ts`).
- Batches and boxes: Draws and batches.

Left out: **nearest first** (opaque meshes by distance) saved the kPad 1 to 3 ms and cost the Blackview 16. Sharing
more corners in the city's far shapes saves only 8 %. City tiles version 3 (raised roads with an underside) cost nothing.

**What is left** on the Blackview: script about 16 ms, and pixels (at half the resolution a frame takes 19.5 ms, not
26). Walls' plain lighting about 4 ms, windows under 1, the ground about 2. Maths moved from the pixels to the corners
made it 5 ms slower: corners are not free there.

### What the landmarks from outside cost, and what won it back

27 models of the Tiltshift library (SOURCES.md, "A landmark into a city") took the kPad on Medium from 56 to 48 fps over the museums of
Washington's Mall and from 59 to 54 over downtown Boston. All of it was triangles of the main pass, about 0.1 fps for each 1,000 drawn;
draws and shadows were the same. On 31 December 2026, by what each gave:

- **Small parts** (geodata `place/outsideMesh.ts`, `SLIGHT`): the models had been marked `whole`, so every window frame showed as far as the walls do. Pieces
  up to 4 m now show within 400 m only on Medium: 40,000 triangles fewer over the museums, 2.5 fps.
- **By the middle** (`cityModels.ts`, all cities): a part of a tile, 230 m wide, counted as near by its nearest edge, so buildings up to
  325 m past the limit were drawn in full. It goes by the part's middle now.
- **Fewer faces** (`fewer`): pieces longer than 4 m are simplified by at most 20 cm, half a pixel at 400 m on a phone.

| kPad, Medium, fps (middle of the runs) | Without them | With them, first | With them now |
| --- | --- | --- | --- |
| The Mall's museums | 56 | 48 | 56 |
| Downtown Boston | 59 | 54 | 59 |
| Fenway Park | 60 | 60 | 60 |
| Flights over the Mall, and over Boston | 43, 49 | not measured | 43, 49 |

"Now" is on a later main, whose trees cost less; "without them" was 57 and 59 there. Simplified pieces keep their open edges (`LockBorder`):
without it a roof draws back from its walls by up to 20 cm all round, 50 m² of gaps at the Supreme Court, for 0.1 fps.

**Far away** (`farShape.ts`) a model had one limit of error for all its pieces, raised until it had 400 triangles: domes became tents, walls leant. Now a
triangle goes where it makes most pixels right in pictures from eight sides: of the outline, the colour, and of what stands metres before the rest, or
a dome lost its drum before a roof of the same stone. For 9 % more triangles the outline is wrong by 0.9 % of the picture instead of 4.1 %, the colours
by 2.8 % instead of 4.3 %. It takes 0.1 to 12 s a model. `WORTH.pixels` sets how many triangles there are: 22 gives 9,260 for the 27 (8,466 before), 20 gives 9,500.
Rows of large dark openings (`PANE`) add 540 to that, 364 of them Harvard Stadium's arches, which were a plain wall from 950 m: 0.05 fps if all were in sight at once.

**Near by, on High** (the Satellite, a quiet laptop) the landmarks' own triangles cost 0.9 ms of work at the museums and 1.1 ms in downtown Boston, the flights
nothing: triangles, as all in sight stands within 1400 m, where its far shape takes over. They are in a few parts of a tile (an eighth of it each way), so **a part with over
11,000 triangles goes over to its far shape at 950 m on High too**, as on Medium (`DENSE` in `cityModels.ts`, `dense` in `worldBuildings.ts`), in any city: 6 parts
in Washington, 13 in Boston, San Francisco's airport, none in Zurich. With 10,000 the Capitol, Lincoln and Reagan National's terminal would be plain blocks from there,
for nothing won in those views. Small parts stay until 600 m everywhere: without them the State House has no windows.

### What windows cost over Boston

The windows still cost the kPad some 5 fps on Medium. Less work in each pixel by more at each corner
halved the Blackview's rate: its corners are what it waits for. The windows are lighter in each pixel since.

### OpenStreetMap buildings and taxiways

Boston with OpenStreetMap's buildings only (no 3D model) roughly doubles the triangles. A tile's buildings are 3 x 3
cells, each culled and built on its own (`CELLS` in `render/worldBuildings.ts`); 4 x 4 drew no fewer triangles worth
having, for 10 to 16 more draws. **Only Low thins far cells** (far keep the large buildings, the farthest only towers);
Medium draws every house (Frank, 2026-12-24: looks go last). Over a dense city without a 3D model Medium's thinning had
been worth 234 k -> 156 k triangles and 48-50 -> 56-57 fps on the kPad. Around Marshfield they cost nothing.

### Streets and invisible shine

- `render/streets.ts` lays `map.streets` on the ground, one mesh a 250 m tile (125 m tiles cost the kPad 1 ms more, all draws).
  Low draws the larger roads only, to 250 m; Medium, High and Ultra all, to 350, 500 and 700 m. They cost the phones about 2 ms
  where a view holds the most street.
- Ribbons are cut along the drawn ground's triangles (`render/onGround.ts`): laid on core `heightAt` the ground showed through.
  Taxiways, aprons and their lines (`render/worldAeroways.ts`) are laid by the same code, a tile a build job of steps of about 1 ms (a large apron's outline 3). They are
  laid once, on the exact ground, and again only where its height has moved over 1 cm: not for its coarser far versions.
- Where streets cross, the stencil lets one of them paint each pixel. What is on a deck or a bank is laid first, so that it wins over the ground's. It is looked up in the kept shadow maps as its deck is (`receiveShade`), or it takes the deck's own shadow in stripes.
- Roads over bridges ([AIRPORTS.md](AIRPORTS.md), "Where a bridge meets the land") are in the same squares: no draw and no material more, about 100 to 130 triangles a square that has
  any (at most 5,000, in Boston). A square whose bridges come or go is made again while the old one stays. On the PC a step of it takes 0.3 ms as a rule, 2 ms in one of 20, 16 ms at worst. Not measured on a phone.
- A tile is made in steps (a part of the ground, or 16 stretches of street), 1 ms a frame, from 250 m before it shows; one that should show
  already, 8 ms a frame. The nearest one is made while the map loads, wherever it is, which also builds the shader, and the last one is kept. Before,
  the first tile and its shader came in flight: on the Blackview two frames of 63 to 128 ms, 92 and 96 frames into `flight`, with any trees. They are gone.
- **Shine**: ground, paving and walls have a black specular colour, but every pixel worked it out; `render/noShine.ts`
  leaves it out (3 to 5 of 52 ms on the kPad downtown).
- `CUSTOM_FRAGMENT_UPDATE_ALPHA` is only reached by a StandardMaterial with a diffuse texture; without one, change
  `color.a` in `CUSTOM_FRAGMENT_BEFORE_FOG`.
- The squares are one batch in shared buffers (`streets.ts`, `batch.ts`, since 2027-01-01): over the Mall 10.7 draws became 1.6, and a square that shows or
  hides no longer has the cameras' mesh lists made anew. What it won in VR: "VR: both eyes in one pass". Taxiways, aprons and their lines are still a mesh a tile:
  as batches they gained no phone anything.

### Painted lines thinner than a pixel

Taxiway lines (0.28 m) are thinner than a pixel from some 300 m on; seen flat across the view, far sooner. As plain geometry a pixel had the line or not: rows of dots
that moved with the camera, in Low's picture and in FXAA's. `render/thinLines.ts` draws them now, and any painted line should be drawn so:

- Each corner knows the line's middle beside it (`Shapes.sides` in `onGround.ts`, kept as the ground's triangles cut the line) and goes out to the side until the line
  and half a pixel beside it fit. Each pixel takes as much paint as the line covers of it, so it grows fainter with the distance and never wider, smooth at any
  antialiasing. Seen through like the streets, right after them: no triangle, draw or material more.
- The made-up airfields' own taxiways (`field.ts`, where no photo shows them) have their lines so too: one flat mesh instead of boxes, still one draw.
- **Lines on a road that is drawn anyway** are cheaper yet in the road's own pixels (`facades.ts`, material `lanes`): the Golden Gate Bridge's. Not for taxiways: where two
  cross, one's paving would hide the other's line.
- Cost: none to measure (`pnpm bench` at Logan on Low, before and after: the same draws and triangles, times within the runs' spread).
- Measured at Logan, 1,720 x 720, the camera moving 3 cm a frame for 16 frames: at places all along the lines, what the line adds to the 5 x 5 pixels round each (the picture
  with and without the line's meshes: `isVisible`, as the game itself sets `setEnabled` twice a second). How often a place had under a quarter of its own mean, and how much it varied:

| | Low, before | after | High (FXAA), before | after |
|---|---|---|---|---|
| 300 m up, lines at 0.7 to 1.5 km | 28 %, 84 % | 0 %, 5 % | 29 %, 92 % | 0 %, 7 % |
| 300 m up, 1.5 to 4 km | 51 %, 136 % | 0 %, 7 % | 43 %, 115 % | 0 %, 9 % |
| 50 m up, 0.7 to 1.5 km | 54 %, 140 % | 0 %, 8 % | 45 %, 123 % | 0 %, 15 % |

- **No offset by slope for what is laid on the ground** (`zOffset`; `zOffsetUnits` is fine). Cut along the ground's triangles it has slivers, for which the GPU works out far too steep a
  slope: they went behind the ground, as single light pixels in a slanting row that blinked (4.3 a frame 8 m over the south apron, now none). The ground has its own 2.5 slopes back,
  which is enough. Streets (`streets.ts`) had one too until 2027-01-01: with it, on slopes round Logan, 3 to 49 pixels a frame differed (1280 x 720, 60 to 200 m away,
  part of them moving leaves, and single ones that came and went) and 380 seen flat from 600 m on Ultra; without it none was found hidden by the ground. Streets end at 500 m (700 on Ultra), so from
  1 km on there are none to hide.

### Ground photos

Over Boston the Blackview's picture stopped for up to a second as ground photos came in, its script idle. Babylon gives a
texture the photo's room first and more as the mipmaps are made, which stopped this phone (MediaTek MT6765).
`render/photoTexture.ts` asks for the room of the photo and all its copies at once (`texStorage2D`): time lost in long frames
1900-2540 -> 225-240 ms. Copies made by the browser and sent one by one were worse. Over Boston on Low the pictures take
about 390 MB (Logan's two 4096 px photos 171); half-size airport photos save 128 MB and changed no frame rate.

**A map's own photos are packed by the GPU as they load** (`render/packPhoto.ts`): BC7 on computers, ASTC on phones and headsets, a quarter of
the memory; elsewhere they stay as they were. The files stay JPEG. A piece of 256 px a frame, the plain photo drawn until its packed one is whole.
Where the card's time can be asked, pieces grow to 1024 px while one costs under 2 ms (RTX 2060: 0.25 ms at 256 px, 1.4 at 1024, both photos in
0.8-2 s). After a lost graphics context the 3D view is built anew (below, "A lost graphics context") and they are packed again. Logan, High, without the world's tiles (29 December 2026): colour textures
442 -> 298 MB, Logan's photos 192 -> 48. Against the photo: 47-54 dB at full size, 40-50 in the smaller copies; two screenshots differed by 0.3
of 255 on average, 27 at most.

Over Logan on Medium, before and after (`bench --map kbos`; the S21 on High in the dev app):

| | Texture memory downtown, MB | fps, the slowest scene | Frames over 50 ms while loading | Longest, ms | Both photos packed in |
|---|---|---|---|---|---|
| Quest 3 | 482 -> 334 | 83 -> 86 | 41, 37 -> 41, 40 | 644, 685 -> 660, 658 | 13 s |
| kPad | 482 -> 334 | 48 -> 47 | 65, 63, 71, 64 -> 70, 64, 69 | 961, 936, 967, 927 -> 943, 932, 947 | 22 s |
| S21 Ultra | 624 -> 484 | 88 -> 88 | 37, 30 -> 32, 29 | 382, 414 -> 417, 412 | 15 s |
| HP Pavilion | 478 -> 334 | 59 -> 60 | not measured | | |

The S21's frame rates are medians of runs that each started with the phone at 29.5 C or less: 88.7 and 86.9 before, 87.9 and 87.5 after. Run
straight after another, on the warm phone, the packed build made 81-86. The other devices' are one run each. The long frames are of the first 30 s in
the browser on Medium, one number a run.
None of the four has `KHR_parallel_shader_compile` or the timer: the shader stops one
frame, 48-67 ms on the S21, 16 on the kPad, under 8 on the Quest, among longer ones of the loading itself; their pieces stay at 256 px.
`loaded` in the benchmark's results waits for the packing (Quest 16 -> 19 s, Pavilion 15 -> 21); the player does not.

- **A packed picture ends at 8 px where its sides are powers of two, earlier otherwise** (`packedLevels`; one whose shorter side would end above 64 px stays unpacked). Mesa
  25.2.8's driver for Intel's 8th generation (the Satellite's HD 5500) crashes, and the WebGL context is lost, when a compressed copy that does not
  begin at a multiple of 4 blocks in the texture's memory is uploaded from a buffer: of a 4096 px photo that of 4 px, of a 4112 px one that of 1028.
  From the page's memory it takes them all, but reading the blocks back there costs the RTX 2060 up to 36 ms in one frame. Keep to this
  wherever `compressedTexSubImage2D` reads from a `PIXEL_UNPACK_BUFFER`.
- **Why not KTX2 files:** Logan's `near.jpg` is 1.6 MB; as KTX2 about 19 MB in UASTC, 14 with rate-distortion optimisation, 3.5 in ETC1S,
  which keeps less detail (reckoned from a 1024 px square of it, `ktx2-encoder` 0.6.0). It also needs a transcoder on the device.
- **What it is for:** pictures that are loaded once and stay, opaque or cut out ("Far trees of a city"). Not the world's tiles, which are painted
  again as the aircraft moves.
- **The models' pictures are not worth it now:** all of them together are 7 pictures, 8.7 MB.

`groundMaterial.ts` checks the top photo's coverage before sampling lower layers, and skips a lower one only under a fully
opaque higher one. Lower anisotropy or detail on trees and ground gained nothing on the older devices: keep visible detail.

#### The ground's photos after the loading screen

Blackview, Low, tourer, from map to map in one tab, first and second time, 31 December 2026; seconds after the loading screen went (below 0: before), photos behind
the ground's tiles in the queue -> before them, nearest first, their painter's shader asked for with the map:

| | Near ground has a photo | 9 of 10 photos in | All tiles built | Frames over 50 ms in 40 s |
|---|---|---|---|---|
| Grand Canyon | 29.0, 2.5 -> 1.0, -5.2 | 31.6, 18.6 -> 15.1, 13.9 | 30.4, 18.0 -> 31.7, 22.0 | 139, 100 -> 105, 84 |
| Boston | 10.3, 5.5 -> 5.1, 4.4 | 24.5, 21.1 -> 12.6, 11.6 | 23.1, 19.7 -> 20.7, 20.0 | 115, 84 -> 107, 89 |
| San Francisco | 6.1, 2.7 -> 4.8, 0.4 | 19.8, 15.7 -> 11.1, 6.7 | 18.6, 14.4 -> 19.7, 15.2 | 109, 82 -> 96, 83 |
| Marshfield | -0.2, -1.9 -> -1.8, -2.1 | 11.2, 8.8 -> 2.8, 4.1 | 10.2, 7.8 -> 10.1, 9.0 | 74, 54 -> 64, 44 |

Near: within 3 km, the streamed photos, not the map's own, which Boston's and San Francisco's airports have from the start. What is left there is not the
queue's: the page waits for the GPU for 1 to 7 s at a time (the two 4096 px photos, shaders) and asks for no tile meanwhile.

A limit of two photos a frame, however long the frame, had 9 of 10 photos there after 28.1 s at the Grand Canyon and 18.0 in Boston, not 14.7 and 8.8.

### Ultra's ambient occlusion from the depth drawn (26 December 2026)

Babylon's SSAO2 draws the scene a second time for its depth and normals, then works at full size. `render/ambientOcclusion.ts` reads the depth the
scene was drawn with instead, and works at half the width and height. Marshfield, Ultra, S21 Ultra (4096x1305 px), old and new in turns, both orders:

| | fps | ms a frame, drawn alone | Script, ms | Draws |
|---|---|---|---|---|
| `housesInWoods` | 7.1, 8.0 -> 33.7, 33.7 | 135, 156 -> 45, 46 | 18-19 -> 12 | 220 -> 142 |
| `sunBehind` | 8.3, 8.8 -> 38.7, 39.5 | 129, 139 -> 40, 41 | 18-19 -> 11 | 227 -> 143 |

- It also mends a fault: the second drawing could not place our leaves and left them out, so trunks and walls behind a crown darkened it, as through glass.
- The benchmark's free camera had no occlusion before, so older Ultra numbers of scenes with a place of their own are without it.

### Scenery in packs, and photos painted by the GPU (26 December 2026)

**Packs against single tiles**, `bostonFlight`, in turns, nothing kept from before; packs from the Test store, tiles from this computer's Geodata:

| | Single tiles, fps | Packs, fps | Files on the way |
|---|---|---|---|
| S21 Ultra, High (3 rounds) | 59.3-59.5 | 58.5-59.4 | 145 -> 53 |
| kPad, Low (2) | 48.1-48.6 | 49.1-49.6 | 111 -> 39 |
| Blackview, Low (2) | 32.9-33.4 | 35.0-35.5 | 84 -> 32 |

- No slower anywhere, and the long frames are the same ones. `readPack` takes 0.2 ms at most: 186 packs, 91 MB, 10 ms in all on the S21.
- A tile the app does not have (404) costs 4 ms, 150 at once 110 ms, none of it on the main thread: the longest frame meanwhile was 8.4 ms at 120 fps.
- Keeping a flight's report (`keepReport`) takes 0.2 ms, 0.6 at most.

**The long frames were the ground's photos.** On the S21 the longest of the flight (37 and 48 ms of script) were `worldTerrain.ts` painting photos on a
2D canvas: the browser unpacks each photo as it is drawn (10 to 21 ms), then the whole canvas goes to the graphics card (14 to 17 ms).
`render/photoPainter.ts` has the GPU paint them instead: photos are unpacked off the main thread into textures and drawn as rectangles,
only where a new one came, and not those that finer ones cover. The same picture (over Boston 0.2 % of the pixels differ by more than 2).

| `bostonFlight`, canvas -> GPU, in turns | Longest script, ms | Longest frame, ms | fps |
|---|---|---|---|
| S21 Ultra, High (5 rounds) | 45-57 -> 21-33 | 54-66 -> 34-61 | 58-60 -> 53-60 (the 53 on a hot phone) |
| kPad, Low (2) | 61, 65 -> 44, 50 | 74, 76 -> 55, 71 | 55.9, 54.5 -> 54.1, 54.1 |
| Blackview, Low (2) | 116, 123 -> 81, 84 | 132, 156 -> 114, 127 | 33.6, 33.4 -> 33.5, 33.5 |

- Fewer stutters, not more frames a second. What is left on the Blackview, from a trace, are steps of a build that do not stop half-way:
  the city's buildings put in their cells (`adding`, 46 ms), and its landmarks picked out of all buildings (`buildSky` in `cityModels.ts`, 29 ms).
- Photos over the map's own ground are only painted, so their textures are let go after, but those in the windows that go with the camera.
  Kept all, they took 165 MB more; so, 50 MB more, less the canvases' own memory (24 to 36 MB, which the bench does not count).

### San Francisco: skirts and far shapes (26 December 2026)

- **The ground's skirts** stand only where two chunks do not fit, seen from one side: the map's ground has 24% fewer triangles at KSFO,
  23% at Boston, 24% at Washington, 17% at Zurich, 29% at Marshfield. The same picture.
- **A city building's far shape** is made again from its roofs' heights, level and only the large ones, where that takes fewer triangles than
  thinning it out (`place/solid.ts`). A shape that loses over 8 m of a building's height is not taken: the first try cut a
  pyramid's point off and left 4 m of a 195 m tower. All far shapes together: San Francisco 27% fewer triangles, Washington 37%, Boston 11%, Zurich 8%.
- Medium on the PC, all that is drawn, the same code with old and new tiles: airport 252 k -> 220 k, terminals 248 k -> 224 k, downtown 162 k -> 145 k,
  the Bay Bridge 168 k -> 125 k.
- The kPad gained nothing measurable from the far shapes: at the airport it draws the near ones. What helped it is the next section.
- Every piece of a bridge counts for the skyline, however short or low (31 December): a bridge comes in pieces, and with only those over 110 m long on High
  it had holes past 2.6 km. The skyline's triangles, whole city, High: San Francisco 193 k -> 199 k, Washington 164 k -> 171 k, Boston 141 k -> 150 k;
  Low, where only pieces over 250 m counted: 73 k -> 85 k, 39 k -> 50 k, 70 k -> 91 k. Decks are drawn at least 4 m deep from afar, cables 2.5 m
  (`deepDecks` in `cityModels.ts`): the 1.6 m of a scanned deck are under a pixel at 3.4 km, 1080 lines high, and drew a row of dashes. It is done while
  a tile's far mesh is built, up to 5 ms for a tile full of bridges on the PC, in steps under one (12 ms once in a run over all tiles); no more triangles, no tile made again.

### What cities cost the kPad on High: pixels, not corners (1 January 2027)

One page, each variant between two frames of the scene as it is, the game's own loop, 2000x864 (the browser kept its bars), ms a frame saved; the scatter is 0.5 over
Boston and the Mall, 1.5 downtown San Francisco, where a frame is mostly two refreshes of the screen (33 ms).

| Left out | San Francisco, downtown | Back Bay | Boston, downtown | Mall from the air | Monument |
|---|---|---|---|---|---|
| a whole frame, the first change below in | 32 | 46 | 48 | 47 | 48 |
| the ground | 5 | 15 | 13 | 24 | 21 |
| the kept shadows | 6 | 12 | 14 | 13 | 10 |
| the trees | 3 | 7 | 4 | 9 | 15 |
| the buildings (what is behind them is drawn instead) | 12 | 0 | -6 | 1 | 0 |

- **A building's faces that share their corners: 1 to 2 ms at best, not built.** All the city's corners worked out twice cost 1.4 ms downtown San Francisco (0.7 to 3.3), and to share
  them would leave 36 to 44 % of them (counted from the tiles of four cities): under 1 ms. A trial with wrong colours had given 28.5 -> 30.0 fps, two runs each (31 December).
  It would need more worked out in each pixel, which is what the tablet waits for.
- Tried there on 31 December: far shapes from 600 m, not 1,400 m, 27.2 -> 30.4 fps, but it looks worse; near or far by the middle of a tile's part, 27.4 -> 27.6. Photo tiles are one
  batch already: nothing to win from a texture array.
- Downtown San Francisco's walls: windows 7 ms, kept shadows 6, both in the pixels. No gain from the walls' shader written otherwise: colour and normal `flat`, the windows' picture read
  only where there are windows, no slant filtering (it looks worse too). Walls' depth first: 5 ms slower; far to near: 3 slower.
- The Mall's ground: kept shadows 10, close-up pattern 7, water 6.5, photos 5 (they overlap).

**Now**, the same picture:
- What is far from the aircraft is drawn without the aircraft's shadow map on High and Ultra too (`showsShade` in `aircraftShade.ts`): 2 to 4 ms in Boston and San Francisco, under 1 over the Mall.
- The corners hand on where a pixel is in the kept maps (`relate` in `sceneryShade.ts`), and a map's ground without photos of its own reads its sharpest photo first and no more if that
  covers the rest (`windowUnder` in `groundMaterial.ts`): 1.5 ms at the Monument, 0.6 over the Mall, one scene each.
- **Reading the kept maps is what they cost, not drawing them**: with every look gone and the maps still drawn, as much was saved as with them off. Of some 10 ms over the Mall and 14 downtown Boston, 5 and
  7 to 8 were the choosing among the maps and the blend between them, the rest the looks with their weights; the maps' memory nothing (all looks at one spot cost the same). A weak GPU now looks four times
  without weights in the nearest map and twice in the wider ones (`SCENERY_QUICK` in `sceneryShade.ts`); every other GPU as before. Shadows' edges differ by a few steps of 255 in 1 to 2 %
  of the pixels (15 % right above one, from 2 m), which nobody sees side by side. kPad, High, 2000x1200, two runs each in turns: Boston 19.2 and 19.3 -> 21.4 and 21.6 fps, Mall 19.1 and 19.1 -> 20.3 and 20.3, its flight 16.3 -> 17.1.
- Tried for the same, and no gain or a loss: a loop over the maps, the nearest tested first, the blend only in its band, a straight blend. The map chosen first and looked in alone, without a blend: 1 to 2 ms, not taken.
  One map for a whole draw: the ground's pieces are 1 km wide and almost never in one.
- **An end to the close-up pattern on a map's own ground, as the world's tiles have: tried, and not worth it.** It averages out late: the fine layer still has 1 to 2 % of the light at 0.65 m a pixel, the broad one at
  3 m. Ended at 100 m from the eye it saves 4 to 5 ms and the grass is plainly gone; at 300 m still seen from 150 m up. Ended by a pixel's size (0.5 m), which shows in no picture from 40, 80 and 150 m, it
  wins next to nothing since the skirts are told by the corners: Mall 20.9 and 21.0 -> 21.2 and 21.2 fps, its flight 17.8 and 17.9 -> 17.8; Boston 22.3 -> 21.7, one run each (branch `perf/ground-pattern`).
- Medium (1000x600), before all of this and after: Mall 58.8 and 59.1 -> 59.0 and 58.2 fps, its flight 40.6 and 46.0 -> 46.2 and 47.4; Boston 55.9 and 56.5 -> 53.9 and 55.8, its flight 51.8 and 51.8 -> 52.5 and 53.3.
  No gain beyond the scatter: it has no kept shadows.
- Ground beyond every kept map drawn without them: not built. All the ground but the two pieces under the aircraft's shadow without them, more than that could
  ever leave out, won 0.3 ms of 44.5 at most (`canyonFromAir`, Ultra, Satellite, two runs each, 22.3 and 22.5 -> 22.6 and 22.7 fps).

**What the kept shadows cost** before that, with the other changes, and a pattern on the ground that ended at 100 m:

| kPad, High, 2000x864, 1 January | on | off |
|---|---|---|
| Mall from the air | 40.6 ms, 24.6 fps | 30.7 ms, 32.6 fps |
| Monument | 42.2, 23.7 | 34.2, 29.3 |
| Back Bay | 44.0, 22.7 | 32.6, 30.6 |
| San Francisco, downtown | 34.1, 29.3 | 26.3, 38.0 |
| flight over Boston, two runs | 25.1 and 23.3 fps | 33.3 and 33.6 |
| flight over the Mall, two runs | 20.2 and 20.3 | 25.4 and 25.0 |

Left, and not done: the windows (7 ms; fewer looks worse), the water (6.5 over the Potomac), the trees' pixels, and the rest of the kept shadows.

### What held the kPad back at San Francisco's airport: the ground's triangles (26 December 2026)

- Medium, the game's own loop: 51 fps, one frame in six late. Half and an eighth of the pixels: 51 too. Every draw cut to one triangle: 60. So neither
  pixels nor script, but the triangles; and by little, as leaving out only the aircraft's shadow, the buildings or the map's ground gave 60 each.
- Of some 268 k triangles 137 k were ground: the map's own was exact however far away, and so were the world's tiles beside the map.
- **Now the map's blocks have versions off by 1, 3 and 6 m** (core `farBlock`), and the world's tiles two, those beside the map too. The coarsest that is off
  by less than one and a half pixels is drawn (`render/farGround.ts`). Ground 137 k -> 77 k; **51 -> 59-60 fps**, downtown 60. On a screen of more pixels the exact one is
  drawn farther out, so a PC gains less.
- For the map's own blocks "off" is square to the ground (core `squareTo`), so cliffs get coarser far away too; the world's tiles still measure up and down,
  and keep theirs exact (`worldTerrain.ts`).
- Nothing in them is off by more than half its height over the lowest ground, or flat shores would sink into the sea, which is painted by height.
- The versions take longer to work out than the exact ground. So a block or tile gets its own only once a camera is far enough away to use them, after
  everything else and halted while anything else is to be built (`pickFar`, `buildQueue.ts` `addLast`). First the tiles got theirs with the exact ground, and
  a version already begun held up new tiles: that doubled the time to build the ground. From Fly to all scenery there, Medium, without versions / then / now:
  kPad 5.8 / 7.4 / 5.6 s at Marshfield, 11 / 16-26 / 11 at San Francisco; Blackview 32 / 37 / 29 and 48 / 60 / 48. The menu, the longest freezes and the
  first 10 s are alike. While the versions are built (kPad 4 s at Marshfield, 9-14 at San Francisco) the kPad draws 53-56 fps there where it drew 58-60.
- **Two traps when measuring on a device.** Waiting for the GPU after each frame (`readPixels`) adds up what otherwise overlaps: 37 ms a frame where the
  game ran at 51 fps. And a loop of one's own draws beside the game's, so everything twice: count the frames of the game's own loop, one thing left out at a time.

### Smaller blocks of ground, in shared buffers (27 December 2026)

- A block draws one version of itself, chosen by its nearest corner: with blocks of 2 km all of one was exact as soon as any of it was near. Now 1 km.
- Four times the blocks would be four times the draws, so they share buffers as the city's walls do (`createGroundPool`), the coarser versions too.
- Medium on the PC, counted on the GPU, ground of the map: downtown Boston 14.1 k triangles in 6 draws -> 10.2 k in 2. The National Mall, together with finer
  ground only along it (`closeGround`, SIGHTS.md): at the Monument 101 k in 18 -> 62 k in 4, at the Lincoln Memorial 76 k in 11 -> 47 k in 2.
  S21 Ultra, Medium, 27 December: Marshfield's chase and downtown Boston hold 60 fps, script 7.3 and 6.3 ms a frame.

### A place's own forest, seen from the air (31 December 2026)

A place plants its own trees in a square round the RC start, about three times as dense as the world's beyond it. Of the usual
2,500 m each way, an RC pilot sees the near part from the ground. From the air, with a wooded rim, all of it is in view, in every
level of detail at once.

- **Compare scenes with the same things in view.** When the Grand Canyon's walls got finer (TERRAIN.md), its start moved too, and its forest came
  into the view of `canyonFromAir`: that looked like the walls' price. The build before, looking the same way over its own forest, draws more than the one now:

  | Ultra, 2400x1350 | draws | thousand triangles | work, ms on the PC |
  |---|---|---|---|
  | before, no forest of its own in view | 56 | 470 | 3.3 |
  | before, the same view over its own forest | 137 | 823 | 4.8 |
  | now, finer walls, own trees within 800 m | 90 | 803 | 4.5 |

  One run each, and the same build differed by 1.2 ms between two: go by the draws and triangles.
- **`treeReach_m`** (in `place-settings/<place>.json`) makes the square smaller; no tree within it moves. At 500 m the canyon draws 72 calls and 615,000
  triangles, but from the air the forest is plainly thinner, with roads and houses between the trees: so 800.
- **The ground's far versions** are off by up to 6 m instead of 4, and by a pixel and a half instead of 0.8 (`farGround.ts`), on every map. Three
  versions, not four: each is worked out for every block beside the game (the canyon, on the PC: 1.0 s with 1, 3 and 6 m; 1.2 with 1, 2 and 4; 1.8 with 1, 2, 4 and 6).
  Of the canyon's ground in view from the air, 488,000 triangles at one pixel, 400,000 are left. Pictures of Boston, San Francisco, Lake Tahoe,
  Zurich and Monument Valley differ in under 0.3% of their pixels.
- **What finer walls cost:** the rest of the ground's gain from the air, about 85,000 triangles, most of them within 1 km. For that the worst
  hundredth of the walls 1.5-4 km from the river is off by 4.5 m instead of 8.1.

### Distant mountains (28 December 2026)

One draw and about 5,000 triangles on High and Ultra, only where a place has them (TERRAIN.md, Distant mountains). High, frames a
second over Zurich, two runs without and two with them, in the order without, with, with, without:

| Device | zurichSouth: without; with | zurichHigh | zurichFlight |
| --- | --- | --- | --- |
| S21 Ultra, app, 120 Hz | 70.6, 70.5; 68.6, 67.8 | - | 61.7, 61.1; 59.8, 59.3 |
| Quest 3, its browser's page, not VR | 90.1, 90; 90, 90 | 90, 90; 90, 90 | 86.8, 87.6; 85.3, 86.1 |
| HP Pavilion, 1920x1080 | 60, 60; 60, 60 | 60, 60; 60, 60 | 58.7, 59.2; 57.6, 59.4 |
| Satellite, 1366x768 | 47.9, 48.8; 42.1, 42.2 | 60, 59.9; 54.4, 52.9 | 43.1, 44.4; 39.2, 35.5 |
| kPad, one uncooled run each | 17.1; 16.7 | 28.2; 27.6 | 16.3; 16.0 |

- About 3% on the S21 (work 25.7 -> 26.6 ms a frame), 420 -> 425 thousand triangles. Its battery was at 28.7-30 °C before each run
  and 33-34.5 after; a phone not cooled lost up to 6% to warmth alone.
- **The Satellite loses 12% of its frame rate for about 2% more work.** Drawn with and without them by turns in one page, waiting
  for the GPU each time (32 half-second samples), they cost it 0.55 ± 0.2 ms of 24.4, and the Pavilion 0.24 ± 0.04 of 13.9.
  Probably its 60 Hz screen makes it look worse: a frame a little too late waits for the next refresh, so 16.7 becomes 33 ms.
- No single part is to blame: a flat colour, no blending, no fade, no update on the processor, or skipping the pixels that have faded
  away changed nothing measurable. What costs is that many small triangles write pixels at all. Fewer of them would need a
  coarser file, or the range drawn now and then into a picture.
- "Without" is the commit before they were drawn, with the scenes in it. An older build has no Zurich scenes and draws another place's.
- At Boston, which has none, the Satellite's `bostonFlight` gave 42.6, 42.8 before this work and 41.2, 41.1 after, but one build alone
  gave 33.7 and 41.8 there: too unsteady to show a few percent.

### Ground detail

The close-up pattern on photo ground (`groundDetail.ts`) costs 0.6-3 ms a frame on the S21 Ultra and kPad at slant
filtering 2×, the setting on every preset (8× cost the S21 3.7 ms); Ultra raises it to 16×. Under 0.3 ms in VR. What its parts cost is below.

The world's tiles, past a map's own ground, have it too (`detailWorld`): whole to 500 m, gone at 1 km, and a tile wholly past that skips it by one
answer for the tile. On weak phone and tablet chips (core `isWeakMobileGpu`) it is whole to 50 m and gone at 100 m. S21 Ultra, High, 31 December, one run
each: `work` at `crissyField` and `goldenGate` 17.7 ms before, 17.6 with it, both at the screen's 120 fps.

What the world's tiles' detail costs the kPad (Mali-G52) on High at `crissyField`, ms a frame more than without it (31 December). One page drew it in turns
with each version of the shader, so a run repeats to about 0.3 ms; at 1.7 times the pixels the screen's 60 fps hides nothing:

| | 1.7 times its pixels | its own pixels |
|---|---|---|
| as first made | +3.9 to +4.1 | |
| skirts marked in their corners (`groundBuilder.ts`), straight ramps for `smoothstep`, no root | +2.9 | +1.0 |
| that, blades on green ground only, to 1 km | +3.1 | +0.8 |
| to 150 m | +2.7 | +0.4 |
| to 100 m (now, on such chips) | +2.2 | +0.0, +0.2 |
| the fine pattern to 50 m, the broad one to 1 km | | +0.6 |

- The benchmark itself, in turns: 59.0-59.6 fps without the detail, 52.4-53.4 with it as first made, 58.1-59.1 now.
- The tablet has under a millisecond to spare there. Each read of the picture over all the ground takes 0.7-0.9 at 1.7 times its pixels, the sums about as much as one.
- Telling the skirts apart in each pixel by the triangle's slope (`dFdx`, `dFdy`) took about 1.4 ms at 1.7 times its pixels.
- No gain: `mediump`, slant filtering 1× rather than 2×, the pattern's coordinates worked out per corner.
- Past 100 m the ground is its photo only: near the ground it does not show, from 40 m up it is smoother than on other devices.
- Blackview, Low, at 16 times its pixels: +1.9 ms for the detail as first made, so about 0.1 at its own.

On a slope steeper than 46° both read the same two pictures from the side and by height instead of from above (`patternedGround`): as many reads, no streaks down the rock, on every preset.
Concrete close up (`concrete.ts`: walls that a city's tile says are of concrete, High and Ultra, to 800 m) reads that picture twice more; none on weak phone and tablet chips.
Both together at the Hoover Dam, this PC's RTX 2060, High, 2560x1440, ms of the graphics card a frame (timer queries, 31 December; two runs agree to 0.01):

| | damFromAir | damFace | the dam from the river | only concrete in view | Boston, downtown and street |
|---|---|---|---|---|---|
| before -> after | 1.11 -> 1.17 | 1.28 -> 1.41 | 1.33 -> 1.52 | 0.99 -> 1.34 | 1.67 -> 1.69, 1.57 -> 1.59 |

Concrete with sparse streaks (1 January, the same PC and size) costs the same: dam from the river 1.53 before and after, by the Nevada edge 1.45 and 1.46. Its streaks are sums, not a read: two hashes as `wallChance` for them took 0.06 more.
Not measured on phones, tablets, headsets or the laptops.

On a wall on Ultra (`steepness` in `groundMaterial.ts`: from 41° on, wholly from 57°) the pattern is blended softly round its corners and finer
(`STEEP_ROCK`, set in `field.ts`). The wall's colour costs nothing to draw: it is in the photo's tiles (geodata `place/photoWalls.ts`), for every preset.
What the pattern costs where walls fill the screen (29 December, S21 Ultra at 120 Hz, High, each run from 28.5 °C), in fps:

| | canyonRim | canyonRiver | canyonFlight |
|---|---|---|---|
| without (now) | 99.7 | 101.8 | 87.2 |
| with | 90.6 | 84.3 | 73.7 |

- On Ultra (pattern on, S21): 30.1 / 38.6 / 41 with the colour worked out in the shader -> 30.6 / 42.7 / 44.1 with it in the tiles, over the finer ground.
- Skipping the pattern's layers where distance has blurred them away: 2-5 fps slower on the kPad.
- This PC's GPU shows no difference.

The finer ground on steep parts (TERRAIN.md) and the painted tiles together, in fps before -> after:

| | canyonRim | canyonRiver | canyonFlight |
|---|---|---|---|
| S21 Ultra, High | 101.9, 101.2 -> 99.7 | 99.7, 98.8 -> 101.8 | 89, 89.4 -> 87.2 |
| kPad, Medium | 47.1 -> 47.3 | 60 -> 60 | 51.1 -> 50.8 |

Monument Valley: no loss (S21 High 112-120 -> 116-120, kPad Medium 57-60 in both).

### Water

- **A texture of one's own is read with Babylon's anisotropy of 4** unless told otherwise (`anisotropicFilteringLevel`): on
  water at a slant that was 3.6 of 6.3 ms on the kPad (Mali-G52). Mipmaps alone gained nothing.
- Water costs a view full of lake (ms waiting for the GPU) kPad 12.0 -> 14.7, S21 15.7 -> 17.5, Blackview about 24.4 -> 26.5.
  The glint is free.
- **Its colour** (`worldWater.ts`): green and brown where little of the ground within 16 km is water (rivers, lakes, pools), blue at the open sea,
  worked out from the water tiles and not for each pixel. A pixel adds four sines, for wide patches of browner and bluer water, and reads no texture for it.
  Together with the new colour that is about 0.05 ms per million pixels on the Quest 3's browser (15.7 -> 16.6 ms at 20 million pixels,
  all water: 12 turns, ±0.08), so about 0.3 ms of a headset's frame. The patches read from a texture instead of the sines cost
  more there, not less (+1.2 against +0.7 ms). Its cost on the phones was not measured by itself; the frame rates with it: "National Mall", above.

### The scenery's shadow maps, drawn by groups

High and Ultra only. The three maps (`render/sceneryShade.ts`) are kept, and each is drawn anew in one frame as the camera
moves on, the nearest every 60 m. Babylon now does its per-mesh work for the first of each group alike (`SceneryShadow`), and
the rest follow with all still bound: the frame that draws the 3000 m map over Boston 19.7 -> 6.6 ms longer than others
(PC, CPU 4x slower). Same picture. Satellite, Boston flight on High: 44-45 -> 46-47 fps.
In VR the largest is drawn in strips over four frames ("In flight", under "Why standing still was not 72").

### Text over the picture, on a phone whose GPU is late

Every change of a number on screen is a repaint by the same GPU. Where that is already late (Ultra on the S21 Ultra, 50 ms a
frame) it holds frames up by 80 ms or more: with the dev app's frame rate box 54 frames over 90 ms in 15 s, none with it
hidden, the average alike. So the box changes once a second (some 40). At 100 % resolution instead of 150 % 1-4 were left, and
17 -> 27-29 fps (26 December), so Ultra is 100 % on phones and tablets (`withPreset`). The dev and test apps are equally fast on the same airport with the box hidden. Compare them
on the same airport: each keeps its own.

### Memory from map to map

`pnpm bench --serve` in one window, `pnpm smoke maps SERIAL http://127.0.0.1:PORT` in another: a USB phone goes from map to
map in one tab through the game's menu, and each start gives the memory of the page and of Chrome's GPU process as Android
counts them, the page's objects and arrays after a collection, and what the scene and WebGL hold (`e2e/mapMemory.ts`).
`--shots FOLDER` keeps a picture of each start, `--fly 30` flies on each map. `pc` for the serial: here, in headless Chromium, without the two processes' memory.
`--repeat preset` (or `season`, `aircraft`, `menu`, `reset`, `away`) does that again and again on one map instead, a row for each round, and
`--snapshots FOLDER` keeps the page's heap after the fourth row and after the last. It has no limits: compare a map with itself a lap later. Maps differ, and the last ones are kept (two to five by the device's memory).

The Blackview (4 GB), Low, San Francisco, Boston, the Mall and the Grand Canyon in turns, 12 starts, MB, 31 December 2026:

| | Page | GPU process | Objects | Arrays, lap by lap |
|---|---|---|---|---|
| San Francisco | 500-580 | 550-590 | 54-184 | 75, 135, 138 |
| Boston | 400-680 | 590-730 | 87-114 | 92, 138, 138 |
| National Mall | 580-840 | 590-600 | 172-272 | 161, 203, 205 |
| Grand Canyon | 510-710 | 400-650 | 58-63 | 128, 131, 133 |

- The first lap is lower because the last maps are kept (`platform/keptMaps.ts`, two on such a phone). After it, it stays level.
- **Look at the arrays first.** The page's total goes up and down by 200 MB with when Chrome collects, and hid a growth of 30 MB a lap: the
  ground of every map left, held by a list of trees waiting to be put in order that was no longer emptied. A scene's own lists and
  listeners (`test/leftBehind.test.ts`) do not show what a closure holds.
- **The built game can keep what the source lets go of** (1 January 2027): the build puts a function that is called once into its caller, and functions made in
  one place keep what any of them uses. `buildField` went into `setMap`, which had a function that used the old field: every field kept the one before it.
  On the PC, Medium, MB, the three laps of the same four maps before and after, and WebGL's textures, which never grew:

  | | Objects before | after | Arrays before | after | Textures |
  |---|---|---|---|---|---|
  | San Francisco | 218, 283, 331 | 218, 244, 245 | 106, 186, 210 | 106, 165, 165 | 237 |
  | Boston | 252, 309, 357 | 248, 259, 260 | 134, 201, 225 | 134, 178, 178 | 308 |
  | National Mall | 461, 512, 559 | 446, 450, 451 | 247, 300, 324 | 242, 274, 274 | 260-265 |
  | Grand Canyon | 108, 156, 204 | 73, 74, 74 | 182, 207, 232 | 166, 166, 167 | 268 |

  So look for a growth in a build, not in the dev server or a test of the source.
- **The same of other things done again and again** (`--repeat`, a build, PC, 1 January 2027): nothing else grows. MB, the second start or round and the last one:

  | | Map, preset | Rounds | Objects | Arrays | WebGL textures | buffers |
  |---|---|---|---|---|---|---|
  | `preset`: Low, Medium, High | Boston | 7 | 315, 326 | 144, 148 | 382, 382 | 85, 85 |
  | the same before `de453e59` | Boston | 4 | 328, 446 | 147, 182 | 382, 382 | 85, 85 |
  | `preset`: Low, Medium, High | Grand Canyon | 8 | 76, 83 | 187, 194 | 340, 338 | 111, 111 |
  | `preset`: Medium, Ultra (another renderer each time) | Boston | 6 | 382, 387 | 187, 187 | 470, 470 | 92, 91 |
  | `season` | Boston, Medium | 7 | 234, 237 | 117, 117 | 307, 307 | 43, 43 |
  | `aircraft` | Boston, Medium | 7 | 243, 246 | 116, 116 | 303, 303 | 41, 41 |
  | `menu` | Boston, Medium | 7 | 234, 236 | 117, 117 | 307, 307 | 40, 40 |
  | `reset`, 20 times a round | Boston, Medium | 7 | 234, 235 | 117, 117 | 307, 307 | 41, 41 |
  | `away` | Boston, Medium | 7 | 297, 295 | 172, 172 | 300, 299 | 128, 124 |
  | `away` | Grand Canyon, Medium | 7 | 51, 52 | 200, 200 | 256, 256 | 163, 165 |

  The objects' last 1 MB is the flight log of the developer features, which keeps 3 minutes. Streamed tiles stay up to a number: 160 of ground,
  200 photos, 64 of trees, 40 of buildings (`KEEP` in `render/world*.ts`; fewer trees and buildings with little memory). Till then a flight that goes on
  adds to them: at the Grand Canyon, where a flight starts in the air, 7 MB a round looked like a leak until each round began at the start again.
- **A heap snapshot finds the holder:** two of them a lap apart, then the ArrayBuffers that only the second has, and who holds them. Follow a
  WeakMap's entry from its key only, or the path shown leads the wrong way.
- **A whole game in a frame** (the bench and the station, `dev/benchRunner.ts`) lets go of all it had when the frame is removed: no document,
  worker, context or listener stays, 1 MB of objects, no arrays (16 games in turns, Marshfield without streamed scenery, Chromium on the PC).
  Chrome keeps some 190 MB for itself after 7 or 8 games, and no more after.

### Phones that slow down as they get warm

- **The S21 heats up**: whichever version runs second is some 10 fps slower, so one pair says nothing; run a pair the other way
  round too. On High it slows in one step after about 3 minutes (battery some 35-36 °C), and the same frame takes more cycles
  as it warms (its memory slows too). Nothing adb can set changes that (power saving, `cmd thermalservice override-status 0`,
  fixed performance mode): only less work keeps it fast. Compare runs before the step only, or after it only.
- The Blackview does not slow down in these runs; battery saver costs it nothing.

### VR remotes

The two hand remotes' models (12 meshes, 8,940 triangles) cost a Quest 3 2-5 % of the script's time and no frame rate beyond
the noise (22 December). So only Low leaves them out, and only in flight: lessons, menus, the guide and a held grip still show
them. Moving their buttons and sticks each frame was not counted.

### VR: both eyes in one pass

Multiview (`render/multiview.ts`): each mesh is sent once for both eyes, about 1.5 ms less script a frame on the Quest 3.
Babylon does not support it with a floating origin (the right eye saw another place): the fix is in that file; look at both
eyes after updating Babylon. A shader of our own needs `viewProjectionR` for the right eye (`boundary.ts`). Used only where
the browser offers `OCULUS_multiview`; elsewhere each eye is drawn as before.

**On High the GPU limits it in the woods (97 % busy).** What its time goes to on a Quest 3, High, Marshfield, summer, 2016 × 2112 an eye
(benchmark build of main at 8cd29b2a with the clear fixed and switches, 2026-12-30, before PRs 146-172, which cost 2-3 fps in the woods; GPU at 640 MHz unless given; 2 runs each):

| | Woods from the air | Inside the woods | Flight |
|---|---|---|---|
| **One pass, 4 samples (as the game does)** | 59 fps, 13.9-14.9 ms | 64 fps, 13.9 ms | 69-70 fps, 10.4-10.6 ms |
| the same, no leaves with soft edges (`steady=off`) | 67 fps, 13.1 ms | 68 fps, 13.0 ms | 70 fps, 9.7 ms |
| soft edges only within 400 m (models and nearer pictures) | 61 fps, 14.6 ms | 64 fps, 13.8-14.8 ms | 69-70 fps, 10.1 ms |
| soft edges only beyond 400 m (the farthest pictures) | 65-66 fps, 13.5 ms | 67 fps, 13.1 ms | 69-70 fps, 9.8-10.1 ms |
| 2 samples | 66 fps, 13.3 ms | 68 fps, 11.7-12.0 ms | 70 fps, 9.7-10.0 ms |
| no antialiasing | 68-69 fps, 12.6 ms | 67-68 fps, 11.3 ms | 69-70 fps, 9.6-9.8 ms |
| 4 samples, 1680 × 1760 an eye | 68-69 fps, 12.3 ms | 68 fps, 11.1 ms | 70-71 fps, 9.6-9.9 ms |
| Two passes, which have no antialiasing | 64-65 fps, 11.6 ms | 67 fps, 10.8 ms (545 MHz) | 67 fps, 9.6-9.9 ms |

- **Draw past Babylon only after its clear.** It holds back the clear of a headset's picture until its own first draw (`lazyClear`: any camera
  with a render target). A direct call to WebGL before that is wiped by it: from 25 to 30 December all of Boston's buildings were missing in VR
  (`drawRuns` in `render/pool.ts`; a flat page had them). And a clear in the middle of the picture costs the GPU, even with nothing to be seen
  missing: woods 45 -> 59 fps (19.8 -> 14.9 ms), inside them 49 -> 64, flight 67 -> 70. Call `engine._lazyClearBeforeDraw()` first, as there.
- **Nothing but draws in a headset's picture.** Whatever makes the graphics chip end the picture's pass before all is drawn loses its depth: in one
  pass the depth is not kept over that. What is drawn afterwards is tested against rubbish, so for that picture the ground, trees and sky are missing, or a far
  building stands before a near tree. A forced `gl.flush()` does it each time. So did each shader first asked for among the draws, from 26 December 2026 to 1 January 2027: making it there, its
  fence or its flush (`render/shaderFences.ts`; the Quest's browser cannot say whether a shader is ready). On the Mall, cold, three starts, all 8 such pictures were lost, one of
  them shown for 0.2 s; the flush alone taken out, still 3 of 3. Now a shader asked for in a frame is made once it is done.
- **A drawn picture goes to the graphics chip at once**, not with what the script does next: `render/headStart.ts` ends each picture with a `gl.flush()`. Left to wait while the script went on for
  110 ms and more (tiles built under the loading screen's 100 ms a frame), it often lost its depth too, with no shader in it. The Mall, cold, ten starts each in turns: 9 pictures lost, in 8 of 10
  starts, against 2, in 2 of 10.
- **One picture can still lose its depth some 2 s after VR begins**, and no change of ours has ended that. Boston, High, cold, on main 52de308e, not filmed: 7 of 18 starts,
  one picture each. Of the 27 such pictures on main and in the tries below, 21 came 1.5-2.8 s after VR's first frame; the draws and the script were the same just before and
  after. Lost all the same: the picture in one piece, with a flush before and after it (2 of 8 starts), without packing photos (2 of 7), with the page hidden, so that the browser
  draws nothing of its own (1 of 2). A guess, for its time only: the headset's own change from its home to the game, which its log puts there (`WORLD_CHANGE`, 2.0 s).
  The board "Loading the map…" covers that time: none lost in 32 starts with the scene first shown after 2.2-4.4 s, but only 4 of those were in Boston. Should it still be
  seen there, keep the board up until 3 s after VR's first frame.
- To count such pictures: with the first draw, a hidden point that writes its depth; before the depth is cleared for the boards, an occlusion query with the same point (`EQUAL`):
  0 samples is a lost picture. Make the point's shader between two frames, or it costs the first picture its depth itself. Take ten starts a side: after 4 without a loss it looked gone.
- **Antialiasing costs 1-3 ms**; the soft edges of the leaves 1-2 ms, nearly all of it on the near trees' models: since 2026-12-31 only trees beyond
  400 m have them ("Distant trees that flicker"), the table's fourth row. Before (f1411ae2, soft on all) and after on the Quest 3, `--map marshfield`,
  two runs each in the order before, after, after, before. By now the game is near the headset's 72 fps, so it is the GPU that gains, not the frame rate:

  | | High, before | High, after | Medium, before | Medium, after |
  |---|---|---|---|---|
  | Woods from the air | 68, 67 fps; 11.4, 11.2 ms at 640 MHz | 69, 68 fps; 10.2, 10.7 ms at 599 | 72, 71 fps; 10.1, 9.6 ms | 72, 71 fps; 9.1, 9.1 ms |
  | Inside the woods | 69, 69 fps; 12.0, 12.2 ms at 640 MHz | 69, 70 fps; 11.4, 11.4 ms at 640 | 71, 72 fps; 9.7, 9.8 ms | 73, 73 fps; 9.1, 9.2 ms |
  | Flight | 70, 70 fps; 9.6, 9.5 ms | 70, 71 fps; 9.3, 9.6 ms | 72, 72 fps; 7.1, 7.5 ms | 72, 72 fps; 6.7, 6.8 ms |

  In the stills only the outlines of trees nearer than that are a little harder; no line shows where soft begins. In motion nobody has looked yet.
- **Two passes only look faster**: the headset's own buffer (`XRWebGLLayer`) says `antialias: true`, but its edges are stairs
  and its `SAMPLES` is 0. Compare edges in the pictures before comparing times.
- **Foveation does nothing in one pass**: the GPU's counters are the same at 0 and 1. Chromium keeps the value of a projection
  layer without using it, and copies the picture into the headset's buffer itself (one more full screen of pixels). In two
  passes it saves up to 0.7 ms and at 0.5 the edges away from the middle are visibly coarser. `Fov` in the headset's log stays 0 in both.
- Tried without gain: telling the GPU to drop depth and colour (`invalidateFramebuffer`) before or after the picture.
- The GPU's counters, with nothing to install or restart: `adb shell ovrgpuprofiler -m` lists them, `-r"33,14"` prints fragments
  and texture bytes a second.

**The other maps in VR on High** hold 72 fps, standing and in flight (Quest 3, 2026-12-31 to 2027-01-01, one run on ea71a8ce and one on c8050817; the Mall and Boston: "In flight"). Two numbers are the two
runs; draws and triangles are of the second, GPU ms at the clock the headset chose (456-640 MHz).

| Map | fps | Late frames a second | GPU, ms | Draws | k triangles |
|---|---|---|---|---|---|
| `ksfo`: terminals, airport, downtown, Mission, Golden Gate, toll plaza, Crissy Field, Bay Bridge | 71-73 | toll plaza 2, 2; terminals 1, 0; the rest 0 | 4.8-10.3 | 48-144 | 141-351 |
| its flight, downtown (`sanFranciscoFlight`) | 72, 72 | 2, 1 | 8.8, 9.0 | 92 | 215 |
| `hoover-dam`: from the air, face, car park | 72-73 | 0 | 7.7-8.8 | 93-95 | 257-329 |
| its flight | 72, 72 | 2, 1 | 9.4, 8.8 | 84 | 314 |
| `grand-canyon`: rim, from the air, river | 72-73 | 0 | 8.0-10.3 | 39-98 | 368-718 |
| its flight | 73, 72 | 1, 4 | 9.6, 9.6 | 44 | 454 |
| `monument-valley`: Mittens, from the air, West Mitten | 72-73 | 0 | 6.2-7.7 | 62-86 | 128-186 |
| its flight | 72, 73 | 2, 0 | 6.4, 5.9 | 48 | 114 |
| `marshfield`: houses, houses in the woods, woods, in the woods, overview | 72-73 | 0 | 9.9-11.3 | 108-132 | 286-355 |
| its flight | 72, 72 | 3, 2 | 9.5, 9.1 | 73 | 274 |

The least to spare has the view from inside Marshfield's woods: the GPU 89 % busy.

**An ordinary frame over the Mall** (`mallFlight` flown again with all loaded, Quest 3, High, main 885c67d8, 2026-12-31): 8.7 ms of script on average
and 10.3 ms of GPU at 545-640 MHz. Marshfield's woods: 8.0 ms and 10.3-11.3 ms.

- **Script over 12 ms makes the next frame late.** Under 10 ms 4-7 % of the frames are followed by one over 20 ms, at 12-13 ms 36 %, from 14 ms on 83 % and
  more. So what comes now and then counts more than what each frame costs.
- Script, ms (profiler on, frames that build nothing; the parts overlap): drawing 4.3, choosing meshes 1.6, render targets 0.7, `field.update` 0.5, `App.vue` 0.6.
  The browser's native work comes on top: 3.6.
- Drawing, by kind: buildings 0.9 (one batch), streets 0.44 (10.7 meshes then, one batch now), ground photos 0.37, aprons, lines and taxiways 0.41 (4.9 meshes), ground 0.29.
- Making the mesh lists anew (`field.ts`, `getActiveMeshCandidates`) takes 1.7 ms. In that flight it no longer happens: 273 of 902 frames did it at first, 109 once only a
  listed mesh counted (`watchMeshes`), and none since the streets are a batch.
- GPU: 1.3 ms with nothing drawn. No kind of mesh is worth more than about 1 ms: what is left out uncovers what was behind it, and the headset lowers the clock
  to stay near 77 % busy. Read the time with its clock.

**Why standing still was not 72, and now is** (Mall, High, Quest 3, 2026-12-31). In VR everything of a frame came one after the other, which a trace shows:
the script (8 ms); then the page waits in `GetGpuFenceHandle` until Chromium's GPU process has worked through the frame's WebGL calls (3 ms), which it got only then, as
16 KB never fill their list; then handing the picture over and the next frame's start (about 2 ms). That is 13.5 ms of the 13.9 there are, and each frame with a little more
script ran late, until one was missed: 4 a second. It was not the GPU (shrinking the picture to 8 × 8 pixels changed nothing), nor the headset (with nothing drawn 72, and again under 72
once an empty loop made the script as long).
- **The cure**: `render/headStart.ts` has the list handed over twice on the way, after 15 and 85 % of the picture's own draws (shadow maps do not count), so the GPU process works beside
  the script. While that process is still busy, Chromium hands over only a list that is half full, so the second place has to fill it that far. The picture is the same.
- Not in the middle of the picture: `gl.flush()` every 20 draws cost the GPU 3 ms and one fence 2 ms, as each makes it begin the picture's pass again. A flush before
  the picture, after the shadow maps, costs nothing and wins about half. A query wins nothing.
- It rests on Chromium's list being 1 MB and handed over by itself at a sixteenth. Should frames of 14 ms come back after an update of the headset's browser, look there first.
- So a draw costs twice in VR: its script, and about 0.02 ms in the GPU process.

| Quest 3, one map each, before -> after both | fps (of 72) | late frames a second | script, ms |
|---|---|---|---|
| Mall, High: Monument, Capitol, flight | 68 -> 72, 69 -> 72, 65 -> 68 | 10 -> 0, 3 -> 0, 13 -> 11 | 7.7 -> 7.2, 7.6 -> 7.2, 8.3 -> 7.8 |
| Mall, Medium: the same | 68 -> 72, 72 -> 73, 68 -> 68 | 8 -> 0, 0 -> 0, 9 -> 10 | 7.7 -> 7.1, 6.6 -> 6.1, 6.9 -> 6.4 |
| Boston, High: street, avenue, Zakim, Longfellow, flight | 71 -> 73, 67 -> 72, 67 -> 70, 68 -> 72, 68 -> 69 | 6 -> 0, 10 -> 2, 11 -> 5, 10 -> 2, 9 -> 7 | 7.1 -> 6.9, 8.4 -> 7.7, 8.5 -> 7.9, 7.9 -> 7.5, 7.5 -> 7.0 |
| Marshfield, High, two runs: woods, inside them, flight | 70, 69 -> 72, 72; 70, 71 -> 73, 72; 71, 69 -> 71, 72 | 5, 4 -> 2, 2; 6, 2 -> 0, 0; 4, 6 -> 4, 3 | 7.5 -> 7.2; 7.3 -> 7.2; 6.9 -> 6.5 |

  Both: the head start and the streets as one batch. The head start alone, Mall, High, two runs each: from the air 69, 72 -> 72, 73 fps, Monument 68, 69 -> 73, 72, flight 62, 63 -> 65, 65.
  The batch on top of it, in the flight with all loaded: drawing and choosing 0.4 ms less, choosing meshes 3.0 -> 1.8 ms in the slowest twentieth of the frames; no frame rate of its own shown.

- To see it again: trace the browser over devtools (`Tracing.start` on the browser's own session, categories `toplevel`, `gpu`, `xr`) and look at
  `OnFrame`, `ExecuteRAFCallbacks` and `GetGpuFenceHandle` on `CrRendererMain`, and `CommandBuffer::Flush` on `CrGpuMain`.
#### In flight

A flight's frame has about 2 ms to spare, and the graphics chip (10 ms) is not what it lacks. So 1 to 3 ms more in any one place costs a frame. What the late ones had in common (Mall):

| What | Cost in VR | Now |
|---|---|---|
| Ground photos decoded | 364 a flight, most twice, several at once on all cores: 25-35 % of the frames around them late | A window takes none finer than it shows (`WINDOWS` in `worldTerrain.ts`), decoded once it is near; one at a time, four while more than 8 wait |
| Files fetched by the page | 170 a flight, eight turns of 0.3-1 ms each between frames | A worker fetches, keeps and reads them (`platform/fileWorker.ts`): one message each. The desktop app's `flight://` stays on the page |
| Builds | The frame's room did not know what comes after the script; 8 ms in every frame with over 120 jobs waiting | `SPARE`, `FLOOR` and `BEHIND` for a headset in `buildQueue.ts` |
| The 4096 px shadow map | 300 draws more in one frame: 24-48 % of those late, now 5 % | In four strips over four frames, into a second map shown once it is whole (48 MB, VR only); what it draws is looked up the frame before |
| Looking up which tiles and buildings are wanted | 0.6-0.9 ms 120 times a flight; 1.4-4.7 ms twice a second | Only when a photo changes the choice; a few tiles a frame |

| Quest 3, High, before -> after, in turns (1 January 2027) | fps (of 72) | late frames a second | slowest twentieth of frames, ms |
|---|---|---|---|
| Mall, flight, six runs each | 67, 67, 66, 66, 65, 65 -> 70, 70, 71, 70, 70, 70 | 11, 10, 12, 12, 12, 13 -> 7, 5, 6, 5, 9, 7 | 23 -> 19 |
| Boston, flight, two runs each | 69, 70 -> 72, 71 | 8, 7 -> 3, 4 | 21 -> 17 |
| Boston: avenue, Zakim, Longfellow | 71, 70, 72 -> 73, 73, 72 | 4, 5, 2 -> 0, 1, 0 | 18, 19, 18 -> 17, 17, 17 |
| Mall: Monument, Capitol; Boston: street | 72 -> 72 | 0 to 1 -> 0 to 1 | 17 -> 17 |

- **The method**: trace a flight and take the frames whose start comes over 20 ms after the last. For each kind of event (a build, a decode, a fetch, a shadow map)
  compare the share of late frames around it with the share of all; what lies far above is a cause. Then look at the main thread between one `ExecuteRAFCallbacks` and the
  next: work there is in no script time. Fly the same flight again with all loaded: what is then gone was streaming.
- Two equal flights differ by up to 1 % of their frames, and one second of some flights loses 30 for no cause in the page: two runs at least.
- What is left: frames in which everything takes longer at once (other threads, garbage collection of 4 ms about twice a second), and builds the first time over a place.
- The aircraft's own shadow map less often: no gain shown.
- The file worker was seen at work under the test site's security policy, without a connection (all from what was kept) and in the Android app, whose own addresses it gets too.
  Where there can be no worker, the page reads the files as before.

### Tried and left out

- A worker for the ground's mesh: on the Blackview it starts slowly and shares the processor; the game was up no sooner.
- Early frustum checks on frozen scenery before Babylon's own: High got slower. Avoid another per-frame scan.
- A batch's meshes looked through by squares of 1 km first (`Members.look`, `batch.ts`): all batches together 0.53 ms a frame before and 0.59 after in the Quest 3's Mall flight.
  The 1,600 buildings gained 0.05 ms and the small batches lost more; the time goes to the 330 in sight, not to those out of it.
- The leaves' alpha test before tint, shadow and lights: no gain.
- Impostors from 50 m on Low (200 m kept): 15 % slower in the Blackview's woods. Shortening Medium's near range: worse p95.
- Fitted (six-triangle) billboard cards: mixed. Tint on the whole card: little.
- On the Blackview CPU scheduling explains little: pixels are its limit (a quarter of them doubled its rate).

### Remaining experiments

1. Filtering invisible trees alone has limited potential in woods (Low: 7 enabled but invisible tree meshes of 309
   candidates, Medium 19 of 584). `field.ts` already caches the list and excludes disabled distant tiles. Before adding a
   spatial index, measure candidate rebuilds during movement. Preserve both aircraft and camera ranges.
2. `distanceFade.ts` already rejects out-of-range trees in the vertex shader. Test skipping whole tiles inside the inner
   cutoff only when every tree is safely outside the fade band. Check the radio viewpoint, shadows and transition
   boundaries. Count saved vertices and additional CPU work. Smaller tiles can also add draws.
3. Fewer kinds of shader: slow devices compile them one at a time, holding the script.
4. For any tree's pictures: keep colour, cutout alpha and leaf mask separate in source (alpha controls coverage); test
   variants in a shared atlas with a per-instance UV index (tile counts, mip bleed, shadows), and KTX2 by itself; wind
   and seasonal animation once the static trees have a baseline.

Keep resolution, density, draw distance, shadows and assets fixed. Compare pictures and
frame times against the parent with the same timers. Check moving flight and the woods,
then all presets. The benchmark omits world tiles.

## Loading

Slow on every phone, and worst when the game starts. Time until the first scene is whole (2026-12-15), s:

| | Low | Medium | High |
|---|---|---|---|
| S25 Ultra | 3-4 | 4-6 | 4-6 |
| S21 Ultra | 6-8 | 13-17 | 13-18 |
| HP laptops | 5-6 | 8 | 9 |
| Budget phone, Chrome | 34-35 | 55-58 | |

- **It is the device, not the network.** The trees' picture (`billboards.png`, 2.7 MB) takes 3 s on
  Low and 17 s on Medium on the same phone and Wi-Fi: its answer waits for a busy script.
- **The script can do one thing at a time.** Building the scenery holds it, and everything else waits: the menu, the
  aircraft, the taps.

So the order matters (`startScene` and `menuLoading` in `App.vue`):
1. The start menu's aircraft, alone. It loads under the welcome and the mode screen, and the menu
   keeps every aircraft it has loaded (`turntable.ts`): choosing a map does not load it again.
2. Once it turns, the files of the map that is chosen: what the flight will ask for first, one behind the other at low priority
   (`mapAhead.ts`, `aheadFiles.ts`), into the places' own store or the browser's cache. None is unpacked, read or drawn, and there is no second 3D view:
   the menu is a canvas with a turning aircraft. Another map chosen drops what is left of the last one's. On a connection that saves data it does not happen.
   A file that the menu gave up on is asked for again by the flight.
   At the same time, whatever the connection, the code that only a flight asks for (`flightCode.ts`: Babylon's shaders, the workers; 18 kB): after Fly
   no code is downloaded, so neither a bad line nor a deploy meanwhile keeps a flight from starting. Playthrough's `screen flight code` fails on
   a file asked for later: add it there.
3. At Fly the menu's aircraft stops, and the flight's view is made (`startFlight`, App.vue), once; the next flights have it already, and the map
   stays built, not drawn, while the menu is up. A map's own ground and every tile of ground are worked out in a worker (`groundMaker.ts`),
   during which the page makes the view and asks for shaders.
   **A material of the streamed world needs a stand-in** (`standInFor`, `standIns.ts`), which asks for its shader at the start; without one Firefox
   holds the flight while it is made.
4. A free flight then starts under a loading screen, held, until nothing round the start is missing (`sceneryWaits` in `scene.ts`:
   tiles and photos on their way, builds; then `sceneryReady`, shaders, and two whole pictures drawn), 12 s at most (`settleScenery` in `App.vue`). Meanwhile nothing is drawn, the
   build queue works between the frames for 60 ms at a time (`buildUnseen`), and twice a second what there is asks for its shaders, one mesh of each sort
   (`shadersReady`). Ground comes first, then the rest, then the photos, and the trees' pictures last (`pictureTurn`): Firefox has the page wait with a
   large upload until the shaders asked for before are made. Far parts of a city whose skyline already stands there are not waited for (`addFar`), and take their turn with the rest
   once one flies: as the last of all a headset had Boston's only after 28 s.
   **The graphics card has to be done too** (`lastPicture.ts`, a fence after each picture, one picture at a time): a hidden canvas does not hold the page up, so six
   pictures were given in 0.1 s, the loading screen went, and the first frame in sight stood still until the card had drawn them all. Norwood, Chromium on GitHub drawing with
   the processor, 6 starts each, the longest frame begun in the first 0.1 s in sight, before -> after: Medium 300 to 750 -> 67 to 183 ms, High 217 to 383 -> 183 to 267 ms (a frame
   there takes 100 to 200); Fly to the flight 4.7 -> 3.2 s and 4.9 -> 3.5 s. Not in VR, where a board is drawn meanwhile.
   Who goes into VR meanwhile sees a board of ours that says so (`createVrLoading` in `xrPanels.ts`) until the first picture, which waits until all
   of it is there: drawn before, the Mall had black trees (their pictures wait in `pictureTurn`, taken for there) and no city for 7 s. With nothing
   drawn a headset shows black, not its own loading view (Quest 3, 2027-01-01). For the board to stand still the build queue's turns are short there
   (`COVERED` in `buildQueue.ts`): on the Quest 3 some 22 pictures of it a second, with turns of 60 ms 6, for
   no more waiting (the headset turns the last one with the head); its longest gap 0.4 s.
   Jobs of one kind are done oldest first: Babylon draws solid meshes in the order they came into
   the scene, so an order of building stays for the whole flight (newest first loaded no sooner and made the Quest 3 miss
   3 to 4.5 % of its frames instead of 1 %). So a map's own ground and houses come in as empty meshes, in that order, and the build queue
   fills them, a block of ground or 50 houses at a time (`field.ts`); the loading screen waits for them, and a map left halfway drops them.
   Chromium on GitHub, the CPU 4x slower, High, the median of 8 loads, before -> after: `setMap` 813 -> 259 ms at Norwood and 532 -> 477 ms in Boston,
   and the task it is in, the longest of most loads, 1247 -> 777 ms and 1199 -> 1100 ms. What is left at once is mostly the streets. A map set with nothing
   over the view, and another graphics preset, still build at once: there is no screen to wait behind. Once a z9 tile or photo has come, all finer ones on the way down are asked
   for at once (`worldTerrain.ts`): level by level the Mall's photos took 5.3 s, now 2.4 s. The loading screen, High,
   1920 × 947, before -> after: National Mall 6.1 -> 5.4 s, Boston 4.5 -> 4.1 s, Marshfield 2.6 -> 2.5 s.
   A tile that is answered, with a 404 or an error too, is done; one not answered yet is waited for. Players are never asked to wait for
   one that does not exist: the list of packs says what there is. Geodata on a developer's computer looks for seconds for each photo it
   has not made yet, a few at a time, so after a place is built anew its first flight waits for them: 11.7 s at the Grand Canyon, 5.5 s
   and less once they are made. Fine photos (past zoom 15) alone are therefore waited for only while something comes, 3 s at most
   without (`tilesAwaited` in `worldFiles.ts`), and Geodata is asked for four of them at a time, so that the ground and the trees get
   past them. A photo or tile whose server did not answer is asked for again after 15 s, or as soon as a server that was gone is back (`isDue` in `render/worldFiles.ts`), but not one it said it does not have.
   A map's own photo too, by itself; until it is in, the ground has the colour it has without one (`groundMaterial.ts`).

Another graphics preset in a flight builds the map's own scenery anew, with new shaders, and what has no shader yet is
not drawn. So that the ground does not go for a moment (0.1 to 0.4 s on a PC):
- the scenery as it was stays until the new one has its shaders and trees, 5 s at most (`before` in `scene.ts`);
- the world's trees and houses stay too, tile by tile: trees until the new ones' shader has drawn any (`before` in `worldTrees.ts`), 5 s at most, houses until all
  cells of their tile are built (`before` in `worldBuildings.ts`). `test/leftBehindGraphics.test.ts` looks for both in every frame, and for what would stay behind;
- a pass over the whole picture (`fxaa.ts`) goes on the camera only once its shader is made: until then it shows nothing at all;
- a light is turned off only once it is off the scene's list (`sceneryShade.ts`): Babylon draws with the shader it had while
  the next is made, but not for a mesh that lost a light.

What it hides was no one thing: builds, shaders got ready, photos handed to the GPU, all in the first 4 to 5 s of a flight.
The 20 s from the first moment the player sees it, Fly pressed 1.5 s after the menu, 1920 × 1009, RTX 2060 (2026-12-28), before -> after:

| | Frames over 50 ms | Longest, ms | Loading screen, s |
|---|---|---|---|
| National Mall, High | 19 -> 0 | 400 -> 17 | 0 -> 5.7 |
| Marshfield, High | 18 -> 0 | 450 -> 33 | 0 -> 2.9 |
| National Mall, Medium, CPU 4× slower | 79 -> 22 | 1250 -> 150 | 0 -> 11.6 |
| Marshfield, Medium, CPU 4× slower | 79 -> 7 | 1883 -> 183 | 0 -> 11.0 |

- **Thin instances are frozen with `freezeStill` (`tiles.ts`)**, not `freezeWorldMatrix`: Babylon goes through every copy again for
  bounds it has. A map's trees at once: 433-717 ms in one frame with the CPU 4× slower, gone.

From Fly to flying, and the frames over 50 ms in the menu before it. High, cold, 1 January 2027; main (1e21721d) / with the map built behind the menu (perf/first-seconds-8) / now.
The laptop: 2 runs, Radeon integrated, Chromium at 3440 × 1440, Firefox at 1920 × 1080; the phones one run each.

| | Fly after 1.5 s in the menu, s | Fly after 10 s, s | Menu, over 50 ms |
|---|---|---|---|
| Boston, laptop, Firefox | 12.8 / 6.7 / 8.5 | 7.1 / 1.3 / 7.9 | 21 / 25 / 0 |
| Boston, laptop, Chromium | 8.3 / 5.0 / 6.4 | 3.3 / 1.5 / 6.3 | 23 / 10 / 0 |
| Marshfield, laptop, Firefox | 8.8 / 4.8 / 7.2 | 4.3 / 1.4 / 6.7 | 16 / 27 / 0 |
| Marshfield, laptop, Chromium | 5.6 / 3.2 / 4.8 | 2.3 / 1.5 / 4.8 | 19 / 10 / 0 |
| Boston, S21 Ultra | 7.9 / 12.1 / 6.0 | 2.9 / 1.5 / 6.2 | 25 / 15 / 0 |
| Marshfield, kPad, Low | 9.8 / 7.6 / 7.6 | 2.9 / 1.8 / 8.6 | 27 / 35 / 0 |

So no device needs a still aircraft in the menu. Who stays there long waits longer after Fly than when the map was built meanwhile: the price of a menu that is only a menu.
The menu downloads 64 MB for Boston and 18 MB for Marshfield (the map's own 56 and 9), all in after some 4 s here.
With the map's files kept from a visit before (one run, Boston, main 70e106ad / now): Firefox 4.9 / 7.9 s after 10 s, 10.5 / 8.0 after 1.5; Chromium 3.5 / 6.2 and 6.5 / 5.3.
A map looked at for less than 0.5 s downloads nothing; for 0.9 s on a fast line 5 to 11 MB, and no file more is begun once it is left. On a line of 4 Mbit/s, Fly after 2 s, main / now:
Marshfield 23.9 / 19.0 s, Boston 29.7 / 27.6 (one run each, the server on the same PC).

**What makes the first seconds stutter** (`pnpm bench --first --why`, RTX 2060, 3440 × 1440, 2026-12-30), and so what to keep to:

- **A shader costs 30 to 250 ms, in Firefox of every frame.** Firefox links them all on one thread, which also hands over each
  canvas's picture, so the menu's aircraft stops for each, whichever view it is for; it keeps none for the next visit either.
  Chrome makes them beside the game. So make few, and none twice. Count the `linkProgram` calls and compare their texts:
    - A light that is one of the scene's makes room in every shader: at the end of each model Babylon's glTF loader sets
      every material's `maxSimultaneousLights` to the scene's count of lights, and all were linked again. Those that only cast the scenery's
      shadows are not the scene's now (`sceneryShade.ts`): 8 shaders fewer.
    - Babylon leaves shadows out of a shader while nothing casts, so with no aircraft yet each was made without and then with them: a mesh that
      is never drawn is always in the list (`sun.ts`). It writes the index buffer's width into each too, for WebGPU only (`sameShaders.ts`).
    - Direct3D's compiler is slow over loops and lists indexed by what is not known: the photos' packing shader (`packPhoto.ts`) works on four pixels at
      a time, 1.2 -> 0.7 s. Its two rounds of refining take 0.45 s of that; without them photos have 3 % more error, trees' alpha 12 %.
    - Two material plugins with the same priority go in by which was made first, and each order is a shader of its own.
      No two on one material may have the same number.
- **A picture given to WebGL as an image is decoded there and then**, on the page's own thread: 200 ms for each of a map's two photos.
  A new photo goes through `readPhoto()` and `photoTexture()` (`photoTexture.ts`), not `new Texture(url)`: a worker asks for it, and Chrome decodes it there. Firefox
  decodes a worker's `createImageBitmap` on the page: there it is an `ImageDecoder`'s `VideoFrame`, whose upload costs the page nothing but the
  graphics process 5 ms, so two a frame while something is seen, more after a long one (`PICTURE`, `buildQueue.ts`). A picture with alpha goes through `pngTexture()`
  (`pngTexture.ts`), read in a worker and handed over 128 rows at a time: a `VideoFrame`'s colours are multiplied by its alpha, and
  other ways decode it on the page (27-59 ms each of the trees' -> 5-20). Not with `img.decode()`: Firefox keeps such a picture for half a minute, and letting
  go of a map's two then held one frame for 50-117 ms, in flight.
- **A hidden view that is drawn costs what a seen one does**: up to 100 ms a frame, most of it `scene.isReady()`, which asks every mesh.
- **Firefox waits for its graphics process wherever WebGL has an answer to give**, and that is behind all shaders asked for: how a shader went, a
  large upload (`SyncPing` in a profile), and the canvas's own size, which Babylon asks several times a frame (kept in `shaderFences.ts`, 0.5 s).
- **What is never drawn is not brought up to date**: the aircraft's shadow map is fitted to where its parts are, once, and one not drawn yet was still at
  the map's middle: no shadow until the aircraft moved (`sun.ts`).
- Chrome opens the computer's sound device at the first click, which holds the page for 0.5 s of the Fly wait. Asking for the devices before did not help.

`pnpm bench --menu`, CPU 4× slower (2026-12-15), Low / Medium, s: the first aircraft shows 1.9 / 1.9, another picked
0.6 / 0.6, Fly until the menu closes 4.6 / 13.7, until the model shows 3.8 / 11.9.

- **Never clone a mesh by the hundred**: `Mesh.clone` walks every property for each of thousands of tiles (9 s of a 12 s
  task). Make a new one on a copy of the geometry (`tiles.ts`).
- Trees are built in slices of half what the page last took between frames, 8 to 40 ms (`inSlices`, `slices.ts`), placing them too.
- The ground's mesh (`rtin.ts` `errors(heights, enough)`): a triangle's error is at most its halves' plus how far its middle
  is off, so most samples are looked at once: 3.3 -> 1.05 s on the Blackview, the streamed world's ground too.
- The ground's blocks are made in a worker before `buildField` (`readTerrain`) and kept for the next change of detail. The
  trees' solids are made a 16 m cell at a time, when something first comes near (`treeGrid`: 164 -> 6 ms on the PC). Equal
  vertices of a model are found by their numbers, not text keys (core `rows.ts`: 484 models 4.5 -> 1.8 s, the same meshes).
  S21 Ultra, High, the menu's first 11 s, both orders (26 December): time blocked past 16 ms a task 3130-3320 -> 1960-2030 ms,
  the longest tasks 490-570, 385-425, 380-410 -> 390-410, 220-280, 170 ms.
- Shaders are made beside the game (`shaderFences.ts`). Chrome on Android has no `KHR_parallel_shader_compile`, so Babylon asked each shader at once
  how it went and the page stood still until it was made: 8.9 s in all of the Blackview's start. Now it is asked once a GPU fence set after it has passed;
  what waits is not drawn yet, as on computers. Medium, Marshfield, same build with and without, in turns (26 December), shaders in the browser's cache:
  the menu's longest freeze S21 390-419 -> 188-195 ms, Blackview 5.6-5.7 -> 1.9-2.0 s; all built S21 5.7 -> 5.5 s, Blackview 26.5 -> 22 s;
  the longest after Fly S21 336-362 -> 207-210 ms, Blackview the same (0.7 s). Compiling them in turns, waiting for each, had lengthened the whole.
- Left on the Blackview: opening the first WebGL context (4.2 s with the profiler on), preparing the shaders' text (some 3 s), the ground's arithmetic (1.3 s: no
  reason for a worker); then `buildStructures`.

`pnpm prof --loading --preset low`, 2026-12-23, after these: the game up 37.1 s on the Blackview, 13.4 on the kPad;
trees whole 10.1 and 2.2 s after that. Script shares on the Blackview: drawing frames meanwhile the most, then shaders,
the first WebGL context (the menu's aircraft), `isReady` checks, garbage collection, `treeGrid`.

**A lost graphics context** (a phone that slept, a driver that restarted): the game stops its renderer and, once the browser
gives the context back, makes a new one on a new canvas (App.vue, `drawAgain`); the flight's state is not the renderer's,
stands still meanwhile and goes on once the scenery is there. Babylon's own restore needs a copy in memory of all that is on the GPU, and what we
draw most of has none: the shared buffers (`pool.ts`), the photos (`photoTexture.ts`). So new GPU-only data needs nothing for
this, and the game's engine keeps no copies (`doNotHandleContextLost`). The menu's turntable and the track builder still use Babylon's
restore: the builder's ground stays gone until its page is reloaded.
Meanwhile the sound is as in pause; after 10 s without it the player is told to reload. Telemetry has each loss at once as an `error`
(`webgl_context_lost`), and those 10 s as a `fatal` one too, which also asks for a bug report. A headset that does not end its VR
session is waited for 2 s. Chrome (PC) gives the context back after a first crash of its GPU process, and not after a second one
soon after: then only a reload helps, and it does. Checks: `pnpm playthrough "lost context"` (also in VR), `pnpm lost-context`
(`--crash`: a real loss; `--on SERIAL`: in a flight on a phone, with `--sleep` its screen off for a minute).

**A frame that throws** (`render/frames.ts`; draw every scene with its `drawFrames` and `renderScene`, not with `engine.runRenderLoop`): Babylon
asks for the next frame only after this one returned, so an error used to stop the picture for good. Now it goes to the browser's `reportError`,
as if nobody had caught it (telemetry's `uncaught`, the console, the tests' page errors), once for each place it comes from (the last four calls), and the next frame comes;
in VR too, and when what threw was a listener round the drawing. Cut off in the middle of a shadow map, the scene gets its camera, matrices
and render target back. A step of the flight that threw is skipped, not flown again, and what was left of its frame is flown with the next one (0.4 s at most).
After 3 s in which every frame failed the view is made anew, as after a lost context (out of VR as well); the second time the flight stands still, the player is told
to reload, and telemetry has a `fatal` `frames_failed`. The guard costs less than can be measured (under 0.1 µs a frame).
Check: `pnpm playthrough "frames throw"`.

The preview (`preview.ts`) and the flight (`scene.ts`) are two engines with a WebGL context each, so
a model is parsed and compiled twice; the flight's only at Fly.

On players' devices: `pnpm stats`, "Aircraft models by device", from the `model_load` events (which
`?debug=1` also writes to the console). A flight model's time is mostly spent while the player is in the
menu. The scenery: `pnpm bench --results --details`.

## From players

`pnpm stats`: frame rates by device and preset, from the `performance` telemetry events (README
of `apps/server`).
