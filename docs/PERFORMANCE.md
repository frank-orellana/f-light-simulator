# Measuring performance

> **For agents.** How to measure speed. After changing what is drawn, "`pnpm bench`: the regression
> test" is all you need; devices: "On a phone or a headset". The dated sections under "Measured
> so far" are a log: read one only when working on that cost.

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
that all of it is painted: 2126 × 677 on a Galaxy S21, a wider view than the 1600 × 900 of captures
before 2026-12-23, so don't compare the two. Check actual render dimensions in the report. Chrome on Android uses a temporary tab in the existing context. Normal exit
removes the tool's ADB forwarding. Keep other workloads quiet and repeat after cooling
before attributing small differences to code. Use production `pnpm bench` for validation.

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
`loading.json` and `Script.json` (ms in all, not a frame).

Moving scenes replay the entire path separately for each sampler after loading settles.
Previously `prof flight` stayed at the starting position. Static sampling uses `--seconds`
per sampler. `--filter` accepts comma-separated case-insensitive substrings and `--top`
limits printed rows. JSON retains the full ranking. Use self for individual costs and
inclusive for whole call chains. Nested inclusive times overlap. Sampling changes frame
pacing, so compare shares within a profile and use the first pass for actual timings.

## A baseline before a big change

`pnpm bench` guards Marshfield only. Elsewhere, such as Boston, a slowdown shows only if somebody
measured before. So before a big change to the code or the scenery there (Frank, 2026-12-24):

1. Run its scenes on this PC (`pnpm bench --map kbos`), and with `--serve` on a weak device, with
   `--note "before ..."`.
2. Keep a copy of the scenery's tiles (`apps/tools/geodata/data/places/tiles`): they are not in Git,
   and a new format makes them again over the old ones.
3. Afterwards run the same scenes, presets, browser and screen, and write both down here.

Forgotten: build the old commit in a worktree, with a data folder of its own that has only the tiles
from before (by date). Its own geodata server makes the missing ones (`PORT=8799`, and
`GEODATA_PORT=8799` for the bench). That is how Boston's, below, was taken.

On a phone, check that the page drew the whole screen: rows with `!` in `--history` did not. Playwright's
`connectOverCDP` pins a page to its size before full screen; open it with an Android link
(`am start -a android.intent.action.VIEW -d URL`), use plain DevTools, and start it with a real key press.

## `pnpm bench`: the regression test

Run it after changing what is drawn (`apps/web/src/render`), the maps' scenery, the models or
Babylon's version. It needs a computer with a GPU and Playwright's Chromium
(`pnpm --filter @f-light/web exec playwright install chromium`); about 2 minutes a preset.

| Command | What it does |
|---|---|
| `pnpm bench` | Builds the game, runs the scenes on Low, Medium and High, checks them against the baseline and fails if one got worse |
| `pnpm bench --save` | Keeps these numbers as the baseline (`apps/web/e2e/bench-baseline.json`, in git). Say why in the commit |
| `pnpm bench --against main~3` | Builds that commit too, runs both in turns and compares times and pictures (High unless `--preset`) |
| `pnpm bench --serve` | Serves the build on the LAN, for a phone or a headset (below) |
| `pnpm bench --results` | Shows what each device measured last, in any copy of the repo, and the stutters noted while playing |
| `pnpm bench --history` | A line for each run kept, with its commit and copy, to compare a change with earlier ones: `--device s21 --preset high --only woods`, `--commit 6b492e5f` |
| `pnpm bench --servers` | The benchmark servers running now in any copy, and the commit each serves |
| `pnpm prof flight` | When a scene costs more: which functions, garbage, textures and meshes |

Options: `--preset high`, `--only flight,ground`, `--aircraft tourer`, `--season autumn` (a lower
sun, so longer shadows), `--throttle 4` (the CPU slowed this many times), `--runs 3` (of each
build, with `--against`), `--size 360x594`. `--software` draws with the processor: `work` then
shows what pixels cost, as on a phone with a slow GPU (with `--throttle 1`).

**Regression checks** cover draw calls (median, and the
most in one frame), triangles, shadow maps redrawn, texture memory and GPU buffers. **Times** depend on the
computer and on what else it is doing, so they are shown, not checked; to compare them, use
`--against`. There a `*` marks a difference larger than the runs of one build have among
themselves. Commits from before the benchmark can't be compared.

The scenes are in `apps/web/src/dev/bench.ts`: the game's views with the aircraft parked, the
densest houses and woods of Marshfield, and a flight over both by the same steps each time.
Desktop flight runs all 700 frames, even when throttled. Phone and headset scenes still stop
after 15 seconds. Check the frame counts before comparing routes with an older build.
The world's tiles are left out, as not every copy of the repo has them. The cameras are placed
by the sun: **looking into the sun, shadows fall towards the camera; with the sun behind it
they hide behind what casts them.** To check shadows, look at the pictures of `houses`,
`housesInWoods` and `overview` (into the sun), not only at `sunBehind`.

Pictures and the last numbers are in `apps/web/.perf` (not in git).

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
- Ctrl+C on a run stops it on the laptop too, within a minute. A page closed halfway gives its job back.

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
  pictures and scripts that this document names as local files or under `.perf`. Their profiles are in `profiles/`.
- **What is deleted.** The newest 10 runs of each device, browser, screen and preset stay, 1,000
  files at most, and the last thousand or two of stutter reports, and 100 profiler captures. Builds stay in each copy's
  `apps/web/.perf/builds` while in use; one whose run was stopped goes when the next one starts.
- **Do not start a device by script through the browser's debugger** and trust its full screen: the
  bars stayed on three devices on 2026-12-23. Tap Start by hand or with `adb shell input tap`.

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

For actual fullscreen preset results use `pnpm bench --serve` instead. It also listens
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

## On a phone or a headset

- **The benchmark**, every couple of weeks or after a large visual change:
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
  usual time go to `~/.f-light-sim/perf/hitches.jsonl` (`pnpm bench --results` sums them up), with the view, the place, what the script did
  and whether shaders, meshes or textures were made just then. A long frame with a low `cpu` and
  nothing made was the GPU, the garbage collector or the device itself.
- **On screen** (`pnpm dev` only): under the frame rate, the script's and GPU's time, draw calls
  and triangles.

### What slowed the phones (17 December 2026)

**Read this one first.** Two causes, found by taking one thing away at a time from a running scene
and timing frames as the player gets them, in physical landscape. Neither was the number of trees.

1. **`backdrop-filter: blur` over the canvas.** Five small quick-menu buttons had it. The browser then
   copies and blurs the live picture for each, every frame: 8 ms or more on the kPad, 12-17 ms on the
   Blackview, in every scene. **Never put `backdrop-filter`, or a `filter` or `mix-blend-mode` that takes
   in the canvas, over the flying view**: use a plain darker background.
   `scene.render()` timings can't show this: only whole frames do.
   `apps/web/test/osdRendering.test.ts` (in `pnpm check`) fails on any `backdrop-filter`, a new
   `mix-blend-mode`, or a filter on the canvas or the page around it.
2. **The standard material's pixel program on leaves.** Leaves overlap many deep, and each layer ran
   Babylon's general lighting, with two `pow` for a shine then multiplied by black. `TreeLook` now ends
   the program early with the same light in a few lines. The ground's black shine is gone too
   (`SPECULARTERM` off). Pictures differ by 0.00-0.04 %.

| Frames a second, before → after both | Chase | Woods |
|---|---:|---:|
| kPad Low 1000 × 432 | 40 → 60 (cap) | 22 → 50 |
| kPad Medium | 41 → 60 (cap) | 12 → 19 |
| Blackview Low 674 × 280 | 27 → 52-57 | 21 → 36-43 |
| S21 Ultra High 2921 × 930 | 60 (cap) | 34 → 49 |

Every earlier device number in this file includes both costs, so experiments judged on them may be
worth another look.

### The stutter every few seconds (17 December 2026)

Frames of 100-400 ms every 3-10 s in flight, when the sim also falls behind real time (a frame may
advance it by 0.1 s at most). `hitches.jsonl` showed it: most long frames had their time in `scenery`.
All of it was the streamed world, which `pnpm bench` leaves out, so no benchmark saw it:

1. **Tiles in use were thrown away.** `worldTerrain.ts` keeps 160 tiles; Boston's detail area wants more, so
   each pass dropped some it needed and loaded them again: 150 a second, even standing still. A tile wanted
   in this pass is never dropped now.
2. **One change of ground rebuilt everything on it.** Any terrain tile shown or hidden, however far, rebuilt
   every streamed tile of trees, buildings and taxiways in one frame. Now a tile is rebuilt only when the
   ground under it changed (`WorldGround.chunksIn`). Tiles left with nothing to draw were rebuilt twice a second.
3. **All in one frame.** What arrives together is now built over the next frames (`buildQueue.ts`). **Build
   anything that streams in through that queue.**
4. **The same shader compiled again.** Babylon drops a shader when the last mesh using it goes, and the next
   ground tile waited 100 ms for it: `Effect.PersistentMode` keeps them.

| 40 s cross-country, Medium, before → after | FPS | Frames over 100 ms | Worst, ms |
|---|---:|---:|---:|
| kPad, Boston | 31 → 58 | 35 → 0 | 234 → 84 |
| kPad, Norwood | 55 → 59 | 12 → 0 | 217 → 67 |
| S21 Ultra, Boston | 58 → 60 | 0 → 0 | 67 → 17 |
| S21 Ultra, Norwood | 59 → 60 | 0 → 0 | 100 → 33 |

**The HUD is not a cost** once nothing blurs the view behind it: hiding all of it saves 0-1.5 ms of a 50 ms
frame on the kPad, and Vue's updates take under 1 ms a frame. Plain transparency over the view is fine.

### The Blender tree set (17 December 2026)

A trial, not the default yet (`?tree_set=blender`, apps/tools/asset-pipeline/tree-review/README.md): every
preset draws three crossed pictures a tree from the camera out, with no leaf clusters, bark or core near.
Two things make three pictures enough (`treePlane`, `vegetation.ts`): a picture seen edge-on is not drawn,
and from above one more picture, the crown seen from the top, lies over them as a roof. Without the roof the
crossed pictures make stars from above.

| Frames a second, the game's trees → Blender's | Low woods | Medium woods | High woods |
|---|---:|---:|---:|
| kPad | 50 → 48 | 19 → 41 | 5 → 12 |
| Blackview | 36 → 35 | 11 → 20 | 3 → 7 |
| S21 Ultra | 60 (cap) | 60 (cap) | 50 → 60 (cap) |

In chase nothing got slower. Meshes near the camera were tried first and were far slower. No worthwhile
gain: two pictures in place of three (Low), impostors from nearer, drawing front to back (3-8 %). The kPad
pays about 20 % for antialiasing on Medium.

### Fewer draws: the billboards of all kinds in one mesh (19 December 2026)

On the Quest 3 in VR, Babylon's drawing took 61% of the CPU: each draw is sent once per eye,
and the CPU was the limit (TODO platforms, Quest frame rate). Each 250 m tile of billboards
was one mesh per tree kind, so a tile cost up to five draws; now one (TREES.md, Draw calls).
`pnpm bench --against 8945ccb --preset low,medium,high --runs 2`, CPU 4× slowed, before → after:

| Preset | Scene | CPU ms | Draws | KB/frame |
| --- | --- | ---: | ---: | ---: |
| Low | woods | 10.9 → 10.6 | 131 → 107 | 80 → 68.5 |
| Low | flight | 8.8 → 7.3 | 71 → 55 | 62.9 → 57.6 |
| Medium | ground | 20.7 → 15.7 | 281 → 217 | 145.4 → 126.6 |
| Medium | housesInWoods | 15.3 → 11.9 | 179 → 137 | 123.2 → 109.5 |
| High | overview | 22.2 → 16.6 | 246 → 219 | 142.2 → 127.9 |
| High | flight | 19.6 → 15.4 | 168 → 149 | 135.6 → 128.2 |

Pictures 0.00–0.56% different: single pixels along the far tree line, where the shader's
float maths rounds a quad's edge differently from the processor's. Every scene drew fewer
draws and less garbage. `pnpm prof SCENE` now lists the meshes the main camera draws (not
the radio screen's display camera), sorted by count: the way to find the next ones.

### Fewer draws: the aircraft's still parts in one mesh per material (19 December 2026)

The next most drawn were the aircraft model's parts, one mesh each (a cadet has 26, a whoop
33). Those that never move against the aircraft are now merged at load into one mesh per
material and layer (render/stillParts.ts). These parts stay separate: the moving parts,
the parts a lesson highlights and the FPV camera. The cockpit's cabin already did the same.
`pnpm bench --against 16a5ca8 --preset low,medium,high --runs 2`, CPU 4× slowed, before → after:

| Preset | Scene | CPU ms | Draws | KB/frame |
| --- | --- | ---: | ---: | ---: |
| Low | ground | 10.6 → 10.2 | 78 → 62 | 88 → 84.3 |
| Medium | chase | 12.9 → 12 | 155 → 123 | 115.2 → 98 |
| Medium | ground | 14.7 → 16.1 | 217 → 169 | 122.6 → 108.2 |
| Medium | cockpit | 16.5 → 15.2 | 172 → 154 | 123.7 → 99.6 |
| High | ground | 22 → 19.9 | 234 → 186 | 154.7 → 134.1 |
| High | woods | 23.8 → 21.8 | 320 → 290 | 178.9 → 159.6 |

Draws fell by 2 to 48 wherever they changed, and rose nowhere. CPU time was lower in every
scene but Medium ground, where it was higher by more than the runs differ. The aircraft's pixels are
unchanged. The 0.01–0.65% that differs is one-pixel edges along the far tree line and the
runway. The cockpit
draws 1.5k more triangles: a merged part is drawn whole when any of it is on screen.

### VR remotes (22 December 2026)

What the two hand remotes' models cost on a Quest 3 (browser 158, 72 Hz), in VR, parked in the
Ground view: 12 meshes, 8,940 triangles. The headset was not worn and its controllers asleep, so
the same models were loaded in front of the head, on and off in turn, 4 stretches of 3 s each:

| Preset | CPU ms, on → off | GPU ms, on → off | fps, on → off |
| --- | ---: | ---: | ---: |
| Low | 7.77 → 7.41 | 2.94 → 2.70 | 70.9 → 71.6 |
| Medium | 8.56 → 8.39 | 5.13 → 4.83 | 68.7 → 67.7 |

Small: 2-5 % of the script's time, no frame rate beyond the noise. So only Low leaves them out,
and only in flight: lessons, menus, the guide and a held grip still show them. Not counted: moving
their buttons and sticks each frame, which the loaded copies did not do.

### Trees: batched, or by WebGL of our own (25 December 2026)

Frank asked whether an engine of our own, or plain WebGL, would be faster than Babylon. Tried on the trees
(on 29465766), all with the same shader and the same picture, changed in turns in one page:
**batched**: Babylon binds the material once, then each tile (`render/treeBatch.ts`, kept); **own**: a program and
vertex arrays of ours; **one call**: every tree's place in a texture, all tiles of a picture in one
`multiDrawElementsInstancedWEBGL`; **none**: no trees, the most that any of them can save. Median script, ms a frame:

| Device, preset, scene | Babylon | Batched | Own | One call | None |
| --- | ---: | ---: | ---: | ---: | ---: |
| PC, CPU 4x slower, High woods | 23.5 | 14.4 | 13.7 | 12.9 | 11.4 |
| PC, CPU 4x slower, High houses in woods | 22.5 | 13.3 | 12.2 | 11.5 | 9.5 |
| PC, CPU 4x slower, Medium woods | 17.5 | 13.0 | 11.4 | 11.2 | 10.5 |
| Quest 3, a flat page, High woods | 7.9 | 5.7 | 5.4 | 5.5 | 4.2 |
| S21 Ultra, High woods | 11.0 | 7.7 | 8.0 | 6.3 | 7.1 |
| S21 Ultra, Medium flight | 8.2 | 6.9 | 6.5 | 6.6 | 5.6 |
| kPad, Low woods | 6.6 | 5.7 | 5.6 | 5.8 | 5.2 |
| kPad, Medium chase | 8.2 | 6.7 | 6.6 | 6.8 | 6.6 |

Batching has most of the gain. WebGL of our own adds 0.1-0.4 ms on the devices, within what the turns differ,
and has to keep Babylon's idea of the GPU's state right by hand (one slip turned the ground dark), and both eyes, and every
change to a tree's look twice. The frame rate moves only where the script is the limit: the kPad's woods stay at 44 fps
(60 without trees), the leaves' pixels. Speed in VR is not measured: see below.

**The version kept, against main without it** (`e908de82`, with the ground, city and house batches): two builds in turns
(before, after, after, before), 5 or 6 turns each, medians; "faster" is in how many turns the script was lower:

| Device, preset | Scene | Script, ms | Faster | fps |
| --- | --- | ---: | ---: | ---: |
| S21 Ultra, High | woods | 15.7 to 11.8 | 6/6 | 32.5 to 35.0 |
| | houses in woods | 10.4 to 8.7 | 6/6 | 60 |
| | flight | 10.1 to 8.2 | 6/6 | 56.6 to 57.2 |
| Quest 3, a flat page, High | woods | 8.1 to 6.3 | 6/6 | 68.6 to 71.9 |
| | houses in woods | 6.7 to 4.9 | 6/6 | 90 |
| | flight | 6.9 to 5.1 | 6/6 | 88.7 to 89.0 |
| Blackview, Medium | woods | 56.1 to 51.9 | 5/5 | 10.3 |
| | houses in woods | 27.5 to 24.9 | 5/5 | 24.6 to 24.4 |
| | flight | 27.5 to 24.6 | 5/5 | 23.5 to 23.3 |
| Blackview, Low | woods | 17.0 to 16.9 | 4/5 | 38.8 to 39.8 |
| | houses in woods | 13.1 to 13.3 | 1/5 | 59.2 to 60.0 |
| | flight | 13.0 to 12.8 | 5/5 | 59.1 to 59.2 |
| Pavilion, Medium | woods | 11.1 to 9.0 | 5/5 | 36.0 to 37.3 |
| | houses in woods | 8.9 to 6.2 | 5/5 | 60 |
| Satellite, Medium | woods | 18.0 to 15.0 | 4/5 | 13.0 to 13.8 |
| | houses in woods | 14.0 to 10.0 | 5/5 | 31.6 to 31.9 |
| PC, CPU 4x slower, High | woods | 20.6 to 14.8 | 5/5 | 42.2 to 54.8 |
| | houses in woods | 19.0 to 12.3 | 5/5 | 47.3 to 58.7 |
| | flight | 19.0 to 14.2 | 5/5 | 45.3 to 54.8 |

On Low there are few tiles, so little to gain. Where the frame rate stays, the GPU is the limit. The S21 was hot (38 °C) and its woods'
fps varied more between turns than between builds. On the commit before (`c46783d4`): S21 Medium 0.7-1.2 ms less (6/6), Quest Medium
0.6-1.0 (8/8), kPad Low 0.4-0.6 (6/6, on a page of 1826x789; it then dropped off its cable and has no turns on the final code).

**Beside the other batches of that day**: main before them (`3a1610dd`), main with them (`0759545e`: ground, city, houses) and that with the
trees' batches (`1cedbabb`), in turns, 3 or 4 each. Median script, ms; in brackets in how many turns each step was faster than the one before:

| Device, preset | Scene | Before | With the others (faster) | And the trees (faster) | fps |
| --- | --- | ---: | ---: | ---: | ---: |
| S21 Ultra, High | woods | 16.5 | 16.6 (2/4) | 11.9 (4/4) | 31.9, 32.7, 35.2 |
| | houses in woods | 10.9 | 9.1 (4/4) | 7.8 (4/4) | 60 |
| | flight | 10.4 | 9.9 (4/4) | 8.4 (4/4) | 55.8, 57.0, 57.4 |
| Quest 3, **in VR**, High | the runway | 6.8 | 6.2 (4/4) | 5.6 (4/4) | 72 |
| Pavilion, Medium | woods | 9.9 | 10.2 (0/4) | 8.4 (4/4) | 36.6, 36.9, 37.8 |
| | houses in woods | 9.2 | 6.8 (4/4) | 4.8 (4/4) | 60 |
| Satellite, Medium | woods | 18.5 | 19.0 (0/3) | 15.0 (3/3) | 13.8 |
| | houses in woods | 15.0 | 12.0 (3/3) | 9.0 (3/3) | 30.3, 32.2, 32.8 |
| kPad, Low | woods | 7.7 | 7.1 (4/4) | 6.5 (4/4) | 42.7, 43.5, 44.2 |
| | houses in woods | 6.0 | 4.8 (4/4) | 4.5 (4/4) | 60 |
| Blackview, Low | woods | 17.9 | 17.0 (4/4) | 16.8 (3/4) | 37.6, 38.8, 39.7 |
| | houses in woods | 14.8 | 10.9 (4/4) | 10.4 (4/4) | 55.4, 61.0, 61.5 |
| S21 Ultra, Medium | Boston, downtown | 8.4 | 7.0 (4/4) | 7.0 (2/4) | 60 |
| kPad, Low | Boston, downtown | 10.8 | 5.7 (4/4) | 5.7 (3/4) | 55.0, 60.0, 60.0 |
| Blackview, Low | Boston, downtown | 18.9 | 14.7 (3/4) | 14.5 (2/4) | 43.0, 54.6, 56.0 |

Each helps by itself: the others among buildings, the trees' among trees. Boston has three tiles of trees in sight, so nothing to gain there;
what they cost there is 1 µs a frame. The tiles are held against the camera by their box, as `c2bdef08` has it for what cameras look
through: a batch's meshes are not among those, and have to be told. It leaves out a tenth of them, and at most 24 of 810,000 pixels differ (3 of 60 views
on High, none on Low).

**The pictures**: the clock held still and the aircraft, cameras and sun put in the same place, so two builds can be compared pixel by
pixel, beside the old build against itself. 230 views of the final code (every preset, autumn, Boston; 24 spots at random in each summer preset):
113 are the same to the last bit. In the rest of those without the aircraft near, at most 213 pixels of 3.2 million differ (Ultra), 164 of
1.4 million in the others; Boston's differ as much between two loads of the old build (1691 against 2389). All of it is ties between
overlapping trees at the same depth, won by whichever is drawn later: the old build drawing in the opposite order changes the same pixels
(Low: 46 and 46 of flight4, 157 and 157 of spot15). Triangles are the same but for the radio's picture, drawn every second frame on Medium.

**VR**: with the emulated headset (which shows one eye), four ways the head turned, the pictures differ less than, or about as much as, two loads of the old build. The benchmark's scenes
(`show`, `run`) put the flat camera back even in a VR session, so what is measured after choosing one is not VR; a figure given here first was
that, and is withdrawn. On the Quest itself, both eyes in one pass (2016x2112 each): the table above, and Frank saw the trees right in both eyes. Its browser asks
the wearer once to allow an address; other builds can then be served at the same one (`adb reverse`), with nobody wearing it.

**Other trees**: a batch is a material and a shape, whatever they look like. The Blender set (`?tree_set=blender`) gives the same pictures too
(on `c46783d4`, 33 views, at most 87 pixels) and gains less, as it has no near models and so fewer batches to save: PC, CPU 4x slower, High woods
13.0 to 11.9 ms, houses in woods 10.7 to 10.1 (3/3). To keep it with new trees: one mesh and one material a tile, cut out rather than see-through (blended leaves need sorting between tiles), what differs between trees in the instances (`matrix`,
`tint`). Each further material or shape is another batch, so few of them; the tiles' draws stay as many.

Looping over a Map's pairs for every tile made 20 KB of garbage a frame: an array of objects makes none.
The trial, and the scripts that measured and compared all this (`apps/web/e2e/_*.ts`), are on the local branch `scenery-webgl`, not for the game.

### Distant trees that flicker (25 December 2026)

As the view turns, by less than a pixel even, distant trees flicker; in a headset it made Frank dizzy. Older than the batches, which add none
(17,931 pixels jump between frames before them, 17,906 after). Two causes, both a pixel shown or not with nothing between:

- the dots the farthest trees fade out through (`distanceFade.ts`), most of it. They are fixed to the screen, so each eye has others;
- leaves cut out at half their alpha. The depth's precision hardly matters (near plane at 0.15 or 0.5 m: 357 and 348).

**What is done** (`render/softEdges.ts`): both go into the picture's antialiasing instead (alpha to coverage: a leaf's edge fills 1 to 4 of a pixel's
4 samples). Models, pictures and draws stay. High, 1200x675, pixels off by more than 16 of 255 from an ideal picture (9 times the pixels)
and jumping between frames: runway 10,660 to 7,881, from above 12,189 to 7,408.

| Cost | Without | With |
| --- | ---: | ---: |
| Quest 3 in VR, High: script; GPU time of a frame | 5.6 ms; 7.6 ms | 5.6 ms; 7.6 ms |
| Blackview, Low, woods | 39.4 fps | 38.9 fps |
| kPad, Low, woods | 44.0 fps | 41.0 fps |
| kPad, Medium, woods / flight | 18.8 / 39.8 fps | 17.9 / 37.4 fps |
| S21 Ultra, High, woods (one turn, hot) | 35.0 fps | 32.9 fps |

4 turns each, but for the S21. The Low rows were measured with Low's antialiasing off, where the version kept does nothing.
So it is the player's choice, "Steady distant trees" (`steadyTrees`): in VR only unless changed. `?bench=manual&steady=always` (or `off`, `vr`) measures it.

**If it is needed elsewhere**: `softEdges()` says in which pictures. Only an antialiased one: with a single sample a leaf is drawn whole and grows, so
"Always" does nothing with anti-aliasing off (Low), nor on the radio's screen, a texture of its own. Other scenery cut out or faded by dots (houses through
`fadeWithDistance`, fences) can have it too: `coverByAlpha(material)`, a shader that writes its edge as alpha, and `fadeWithDistance(..., soft)` for a last level only
(between two levels the dots are each other's complement; soft, both would be half there).

### VR: both eyes in one pass (23 December 2026)

Multiview (`render/multiview.ts`): each mesh is sent once for both eyes. Quest 3 at 72 Hz, not worn,
RC trainer parked on the bench's map, dev server; 7 s each, one run, twice → once:

| Preset | View | fps | Script ms, median | p95 |
| --- | --- | ---: | ---: | ---: |
| Medium | ground | 68.5 → 70.3 | 8.0 → 6.5 | 11.4 → 9.1 |
| Medium | cockpit | 71.8 → 72.0 | 7.1 → 5.8 | 10.1 → 7.3 |
| High | ground | 67.3 → 70.4 | 8.8 → 7.2 | 11.7 → 10.0 |
| High | cockpit | 67.9 → 72.0 | 7.8 → 6.3 | 11.9 → 7.9 |

In flight in "How to fly", Medium: 72 with the airplane and the drone (4.8-5.0 ms). In the cockpit
1.5% of pixels differ from before, as many in each eye: edges.
Babylon does not support it with a floating origin (the right eye saw another place): the fix is in
that file; look at both eyes after updating Babylon (`adb exec-out screencap -p`). A shader of our
own needs `viewProjectionR` for the right eye (`boundary.ts`). Used only where the browser offers
`OCULUS_multiview` (smooth edges); elsewhere each eye is drawn as before.

### VR frame rate (23 December 2026)

Before the above:


Quest 3 at 72 Hz, not worn (its head still), RC trainer parked on the bench's map, from the dev
server (68025006); 8 s in each view, in one run:

| Preset | fps | Script ms, median / p95 | Meshes in view |
| --- | ---: | ---: | ---: |
| Low | 71.5-72 | 6.7-7.5 / 8.7-9.7 | 59-81 |
| Medium | 67.3-69.8 | 7.4-8.3 / 10.9-11.7 | 82-106 |
| High | 67.7-69.2 | 7.8-8.9 / 11.5-11.6 | 88-127 |

High is no slower than Medium, so the CPU limits it, not the pixels. In a 10 s profile of Medium the
slowest twentieth of the frames (12.7 ms against 8.5) had no cause of their own: every part of the
drawing took about 45% longer. Drawing is 5.9 ms of the 8.8 mean, choosing what is in view 1.3 (both
eyes together).

### Ground detail (23 December 2026)

What the close-up pattern on photo ground (`groundDetail.ts`) costs: ms a frame more than none, the
shader versions swapped in shuffled turns within one loaded page (30 to 40 rounds), so the phone's
drift falls on all of them. Filling: 1.7 m over the ground, looking across it.

| Device, preset, pixels | Old noise grain | Slant filtering 8× | 4× | 2× | 1× |
| --- | ---: | ---: | ---: | ---: | ---: |
| S21 Ultra High 3198×1440, chase | 1.2 ± 1.1 | 3.7 ± 1.1 | 1.9 ± 1.0 | 1.4 ± 1.4 | 1.0 ± 1.4 |
| S21 Ultra High, filling | 2.4 ± 0.7 | 4.9 ± 0.7 | 3.1 ± 0.8 | 3.0 ± 0.9 | 2.8 ± 0.7 |
| KPad Low 1000×600, chase | 0.7 ± 0.3 | | | 0.6 ± 0.2 | |
| KPad Low, filling | 2.4 ± 0.8 | | | 2.1 ± 0.4 | |

So 2× on every preset; Ultra still raises it to 16×. Blackview Low (no slant filtering at all): 0.5 ± 2.9
in chase, 2.0 ± 1.8 filling. The Quest 3's browser window stayed at its 90 Hz cap with all of them. In VR
(High, Ground view, 72 Hz, dev server, 8 turns of 3 s; the GPU's time from the headset's log, `VrApi`, `App=`):
none 9.5 ms and 68.6 fps, old grain +0.3 ± 0.3, 2× +0.2 ± 0.1 and 67.9 fps, 8× +0.2 ± 0.4 and 67.3 fps, with
the headset at a higher GPU clock in more of 8×'s turns. No gain from skipping the pattern far away (`textureGrad` in a branch) or simpler sums.
Comparing two builds page by page was too coarse for this: on the Blackview two sets of runs
disagreed by 7 ms in the same scene.

### OpenStreetMap buildings and taxiways (24 December 2026)

Boston with only OpenStreetMap's buildings (its own 3D model left out), the heaviest case, against the
same view without buildings and taxiways. In turns, twice each, on USB phones at 775 x 335 or so.

| | Triangles | Draws | fps | `work`, ms |
|---|---|---|---|---|
| kPad, Medium, downtown | 122 k -> 235 k | 48 -> 58 | 60 -> 55 | 22 -> 30 |
| kPad, Medium, flight | 125 k -> 239 k | 47 -> 54 | 58 -> 44-49 | 23 -> 30 |
| Blackview, Low, downtown | 122 k -> 224 k | 34 -> 44 | 32-36 -> 22 | 36 -> 53 |
| Blackview, Low, flight | 108 k -> 183 k | 31 -> 43 | 26-37 -> 20-21 | 35 -> 39 |

- The Blackview's downtown was measured while its city was still being built, so its 22 fps is no steady
  figure: once whole it holds 57-59 fps (below).
- The longest frame of the kPad's flight went from 76 to 180-240 ms: a tile's buildings being made.
- Around Marshfield's runway they cost nothing: the map's own buildings stand there, and the draws and
  triangles were the same. Downloads: 527 KB more for the Boston scenes.
- A phone keeps the world's tiles between runs (Cache `f-light-world-tiles-v1`): a comparison "without"
  must delete them first. A page screenshot also resets the size `phoneView` set.

**Lighter on Low and Medium** (the thinning since taken back on Medium: below). A tile's buildings are now 3 x 3 cells, each culled, built and thinned by
distance on its own (`CELLS` in `render/worldBuildings.ts`): far cells keep the large buildings, the
farthest only towers. Same scenes, the builds in turns, two or three runs each; "no windows" is the build
before with the wall shader off.

| fps (triangles) | Before | Before, no windows | Cells |
|---|---|---|---|
| kPad, Medium, downtown | 52-57 (229 k) | 59-60 (229 k) | 60 (156 k) |
| kPad, Medium, flight | 48-50 (234 k) | 53-54 (234 k) | 56-57 (156 k) |
| Blackview, Low, downtown, once built | 58 (182 k) | 59 (182 k) | 58-59 (105 k) |
| Blackview, Low, flight | 38 (188 k) | 38 (188 k) | 38-39 (102 k) |

- The kPad's longest frame in flight went from 300-350 to 63-65 ms.
- The windows cost the kPad about 4 fps in the flight; on the Blackview they cost nothing in fps.
- 4 x 4 cells drew no fewer triangles than 3 x 3 worth having, for 10 to 16 more draws.
- The Blackview's flight stopped for 0.5 to 0.95 s about three times in every build: the ground's photos,
  below.

**Medium draws every house again** (24 December, Frank: looks go last). Only Low thins far cells now;
Medium keeps the cells for culling and for building them one by one. Over Boston, in turns, frames that
wait for the GPU: kPad downtown 47.9 and 50.1 -> 48.6 and 50.9 ms, Back Bay 49.4 and 48.4 -> 49.3 and
49.0; Blackview Back Bay 111 and 99 -> 111. At most 5 k triangles more, as Boston's own 3D model stands in for
most houses there. A dense city without such a model was not measured again: there it was 156 k -> 234 k
triangles, and 56-57 -> 48-50 fps in the kPad's flight.

### Streets and invisible shine (24 December 2026)

`render/streets.ts` lays `map.streets` on the ground as one mesh a 250 m tile. **Shine**: ground, paving and
walls have a black specular colour, but every pixel still worked it out; `render/noShine.ts` leaves it out.

`pnpm bench --against`, Medium, 2 runs each, this PC with its CPU 4x slower, both changes together:

| | Triangles | Draws | `work`, ms | Picture |
|---|---|---|---|---|
| Marshfield, ground | 212 k -> 212 k | 157 -> 158 | 24.2 -> 14.9 | 5.4% different: streets |
| Marshfield, chase | 122 k -> 122 k | 103 -> 104 | 18.7 -> 13.6 | 0.5% |
| Marshfield, flight | 206 k -> 208 k | 105 -> 112 | 18.0 -> 17.3 | 9.0% |
| Marshfield, houses | 157 k -> 159 k | 87 -> 93 | 11.1 -> 14.5 | 4.9% |
| Boston, downtown (no streets there) | 322 k -> 322 k | 105 -> 105 | 13.2 -> 15.7 | the same |
| Boston, flight | 291 k -> 289 k | 96 -> 97 | 25.1 -> 14.2 | 0.4% |

- `work` jumps about by several ms between runs here; the triangles, draws and pictures are the sure part.
- Looking down on the roads beside Logan, the most street a view can hold, frames that wait for the GPU:
  kPad Medium 39.0 -> 41.1 ms; Blackview Low 65.4 -> 66.9 ms. The shine alone had saved the kPad 3 to 5 of 52 ms
  downtown.
- Tiles of 125 m cost the kPad 1 ms more, all of it draws (the same with an eighth of the pixels each way).
- Ribbons are cut along the drawn ground's triangles. Laid on core `heightAt` they were off by more than
  their lift, and the ground showed through. The one or two ground blocks under a square are searched as it is made.
- Low draws the larger roads only, to 250 m; Medium, High and Ultra all, to 350, 500 and 700 m.
- `CUSTOM_FRAGMENT_UPDATE_ALPHA` is only reached by a StandardMaterial with a diffuse texture; without one,
  change `color.a` in `CUSTOM_FRAGMENT_BEFORE_FOG`.

**Downtown too** (the tiles of `tiles/streets/14`, on the map's own terrain, 7 km each way). Before and after,
frames that wait for the GPU, two runs each on the kPad:

| | Triangles | Draws | ms a frame |
|---|---|---|---|
| kPad, Medium, downtown | 341 k -> 344 k | 106 -> 116 | 48.5, 50.6 -> 49.9, 50.5 |
| kPad, Medium, street | 299 k -> 300 k | 87 -> 93 | 36.8, 36.0 -> 37.6, 37.2 |
| Blackview, Low, downtown | 290 k -> 291 k | 94 -> 100 | 75.8, 75.8 -> 80.3 (one run) |
| Blackview, Low, street | 246 k -> 247 k | 80 -> 85 | 64.2, 61.1 -> 63.8 (one run) |

- Where streets cross, the stencil lets one of them paint each pixel: two were darker.
- Cutting up downtown's tile takes 5 to 7 ms on this PC, so it is spread over frames, 1 ms in each.

### Ground photos (24 December 2026)

Flying over Boston on Low, the Blackview's picture stopped for up to a second as photos of the ground came
in, its script idle and Chrome's graphics thread waiting. Time lost in frames over 100 ms (what is over),
over `bostonFlight`, the builds in turns:

| | Lost, ms | Longest, ms | fps |
|---|---|---|---|
| Before | 1900-2540 | 530-1080 | 23-28 |
| No new photos | 70-90 | 155-170 | 40-43 |
| Room for the photo and its smaller copies asked for at once (`texStorage2D`) | 225-240 | 210-255 | 33-34 |

- `render/photoTexture.ts` does it. Babylon's textures get the photo's room first and more as the copies
  (mipmaps) are made, and that is what stopped this phone (MediaTek MT6765).
- Not the cause, each tried alone: painting the ground's canvases, what the photo shows, decoding it,
  houses, the ground's shape, or how much memory is free. Copies made by the browser and sent one by one,
  each asking for its own room, were worse (6000 ms and more).
- A script stopped half-way leaves its tab flying on the phone. Close it before measuring again: with five
  of them open this phone fell to 12 fps, and adb stopped answering.
- Over Boston on Low the pictures take about 390 MB: Logan's two 4096 px photos 171, 86 ground photos 114
  (45 of them on ground that shows). Half-size airport photos save 128 MB, and changed no frame rate here.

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

### Boston before 24 December 2026: the baseline

4924ad61 (23 December, 23:12) with that day's scenery: plain walls, the first building shapes, blurry
streets, and none of the city's own model. Only the bench's Boston scenes and its wait for tiles were
added. Frames a second full screen in the harbour, downtown and on the flight, to compare with the
next section; all five scenes: `pnpm bench --history --commit 4924ad61`.

| | Low | Medium | High |
|---|---|---|---|
| S21 Ultra | 60 / 60 / 60 | 60 / 60 / 60 | 59 / 59 / 60 |
| kPad | 57 / 51 / 53 | 45 / 46 / 46 | 20 / 18 / 20 |
| Blackview BV4900 Pro | 26 / 53 / 54 | 36 / 37 / 37 | 8 / 10 / 13 |
| HP Pavilion, Edge (1920×1080) | 58 / 60 / 60 | 60 / 60 / 60 | 60 / 60 / 60 |
| HP Pavilion, Firefox | 60 / 60 / 60 | 60 / 60 / 60 | 57 / 60 / 60 |
| Satellite, Firefox on Linux (1366×768) | 59 / 60 / 59 | 59 / 60 / 59 | 58 / 55 / 52 |

- The HP Pavilion lost the most: 60 to 33-39 downtown on Low, and to 24-28 on Medium and High. 60 is its
  screen's limit. The buildings' share of a frame downtown on Low went from 0.6-0.7 to 20-21 ms, and is
  nearly gone with fewer pixels: what their walls cost a pixel, not how many there are.
- The day's work cost the kPad and the Blackview a fifth to a half of their frames on Medium and High, and
  the Blackview a quarter to two fifths on Low; the kPad's Low and the S21 kept theirs.
- On Medium the flight went from about 225 to 290-300 thousand triangles, and from 46-48 to 85-99 draws.
- The Blackview had just been restarted and its apps closed; the next section's runs were before that. 29 of
  Boston's building tiles were made again by that commit's own code, some perhaps from map data of the 24th.
- The next section's runs are from before 5d011e32 (houses in cells) and ed436164 (ground photos).

### What windows cost over Boston (24 December 2026, evening)

Medium, full screen, downtown / on the flight, frames a second; e6666291 and after, so with that day's
fixes and before the airliners. Each version was run at least twice in turns, but "none" once.

| Windows | kPad | Blackview BV4900 Pro |
|---|---|---|
| As they were | 30-31 / 30-32 | 21-26 / 21-22 |
| Worked out at the walls' corners | 31 / 31 | **14 / 13** |
| The same, with mediump numbers | 32 / 33 | **14 / 15** |
| Lighter in each pixel (in the game since) | 33-34 / 33 | 23-25 / 22-24 |
| None (only a test) | 39 / 38 | 29 / 25 |

- The picture is the same: pixels differ by 0.03 of 255 on average. The windows still cost the kPad some 5 fps.
- Less work in each pixel by more at each corner halved the Blackview's rate: its corners are what it waits for.
- On the Satellite (Firefox) the two versions can't be told apart. The HP Pavilion has not run the lighter one.
- **`#if 1` is false in a Babylon shader:** its processor takes the 1 for the name of a define. A test switch
  written so left the windows out of every version compared. Look at a picture of each version before measuring.

### What Boston drew for nothing (25 December 2026)

Found by leaving one thing out at a time inside one run, each between two whole frames that wait for the
GPU (kPad about 42 ms, Blackview about 98), Medium, downtown:

| Left out | kPad, ms | Blackview, ms | What was done |
|---|---|---|---|
| The aircraft's shadow, where it can't fall | 4-6 | 10-13 | `render/aircraftShade.ts`: only what is near it down the sunlight |
| The haze's distance, handed from corner to pixel a second time | 2 | 9 | `render/haze.ts` |
| Streets | 2-4 | 7-9 | 350 m is how far they show, but height was not counted: from 200 m up they were drawn quite transparent |
| Far shapes of the city's model | 9-12 | 15-17 | needed; see below |
| The ground | 10 | 18-22 | needed |

- The picture is the same: at most 0.004% of the pixels differ, those of the "Distance" readout.
- An airport's approach lights were a draw for each box and each lens: now two for all. Logan's chase view
  went from 127 to 65 active meshes.
- **Nearest first** (opaque meshes by distance) saved the kPad 1 to 3 ms and cost the Blackview 16: left out.
- Sharing more corners between the far shapes' triangles would save only 8% of them, even with 8 degrees
  and half a metre of tolerance.
- **Walls that face away** are left out before the GPU sees their corners (`render/awayWalls.ts`): a mesh's
  upright walls lie in its indices by the way they face, so what can be seen is one run of them, still one draw.
  About 17% of the city's corners less; 332 k -> 303 k triangles downtown on Medium, 501 k -> 446 k on High.
- All of it together, Medium, downtown / flight, frames a second: Blackview 23.9 / 21.9 -> 26.8 / 24.7 (a frame's
  `work` 98 / 91 -> 79 / 72 ms). The kPad with the shadow and the haze alone: 33.7 / 33.3 -> 35.4 / 32.8.
- The HP Pavilion in Edge holds 59-60 on Medium and High, before and after: the walls of 24 December had mended it (24-29 then).
- The Satellite freezes for up to 1.5 s now and then with the game's script idle, in the version before too: repeat its runs.
- City tiles version 3 (raised roads with an underside) cost no frame rate on either.

**Later the same day**, downtown on Medium, the look unchanged. The two phones: ms a frame as shown; a dash: not measured.

| What | kPad | Blackview |
|---|---|---|
| Before these | 25.8 | 31.2 |
| Walls' windows from small repeating pictures (`render/facades.ts`), not worked out in each pixel | 23.7 | - |
| Haze: only the linear kind in the shader, also on the map's own ground | 22.9 | - |
| The aircraft's shadow only where the place it falls on is in sight | 21.9 (46 fps) | 25.9 |
| Batches look through all their meshes in one loop, by the box around each | - | 24.2 (41 fps by the median frame, 38.9 mean) |

- **Batches** (`render/batch.ts`, `render/pool.ts`): the city's meshes and the ground are drawn with their material
  bound once, and pieces that share buffers in one call. Babylon spends more script on a mesh than the GPU on drawing it.
- **By the box, not the ball**: Babylon holds a mesh against the camera by the ball around it unless told otherwise
  (`cullingStrategy`). The box leaves out up to a third of the triangles on the usual map, with the same picture.
- **Nothing is built twice** (`Footing` in `render/buildQueue.ts`): each finer tile of ground had all houses, trees and
  taxiways on it built again, some 240 parts of the city for 51. On the Blackview all of Boston stands about 9 s sooner, and a
  frame takes 36 ms instead of 43-55 meanwhile.
- Laptops, downtown and flight, fps before (98f442cf) -> after (e908de82): Satellite High 48.7 -> 57.9, Medium 58.4 -> 60.1, its
  work on Medium 21 -> 14 ms; HP Pavilion in Edge 60 on both, before and after.
- **What is left** on the Blackview: script about 16 ms, and pixels: at half the resolution a frame takes 19.5 ms, not 26. The walls' plain
  lighting is about 4 ms of that, their windows under 1, the ground about 2.
- Maths moved from the pixels to the corners made the Blackview 5 ms slower: corners are not free there.
- **How to measure**: the time between frames as shown, one thing left out at a time, each between two whole frames. The kPad
  repeats to 0.3 ms. The game sets its resolution anew each frame (`scene.ts`), so a test that lowers it once measures nothing:
  that is why "fewer pixels save little" was written here before, wrongly.

### The scenery's shadow maps, drawn by groups (25 December 2026)

High and Ultra only. The three maps (`render/sceneryShade.ts`) are kept, and each is drawn anew in one frame as the camera
moves on, the nearest every 60 m. Babylon did all its work for each mesh that casts, so that one frame was long. Now it does it for
the first of each group alike (`SceneryShadow`), and the rest follow with all still bound. How much longer the frame that draws a map
is than the others (median ms, PC, CPU 4x slower, the camera moved by script, High), and the meshes in it:

| Map | Boston downtown | Practice field's woods |
| --- | --- | --- |
| 300 m | 13 meshes, 2 groups: 11.3 -> 9.6 | 62, 2 groups: 15.7 -> 13.8, 17.0 |
| 1250 m | 249, 3 groups: 13.5 -> 6.9 | 400, 7 groups: 24.6 -> 11.2 |
| 3000 m | 526, 1 group: 19.7 -> 6.6 | 79, 5 groups: 7.2 -> 5.0 |

- Moving the camera costs some of that too, map or no map: it is in every number. On Ultra the widest map has 1,394 meshes in the woods: 7 groups.
- The picture is the same: with the clock held at most 1 pixel differs from the same meshes drawn one by one, as between two draws of the old way.
  On the Quest 3 in VR, High, at the runway: 72 fps before and after, by itself.
- Boston's flight on High (these runs had the batches below too): Satellite, 3 pairs: 44.2-45.3 -> 46.4-46.9 fps, script 16 -> 13-14 ms, frames over 25 ms
  163-178 -> 129-142 of some 690. HP Pavilion: no difference (58.7). S21: none either.
- **The S21 heats up**: whichever version runs second is some 10 fps slower (58 -> 48), so one pair before -> after says nothing. Run a pair the other way round too.
- **Tried and left out: streets and taxiways as batches.** With 5 to 10 tiles in sight they cost 1.3-1.5 ms on the PC (CPU 4x slower) and 0.6-0.8 batched, but on the
  kPad script went from 6.0 to 5.5 ms at one scene and from 6.6 to 7.3 at another, and no phone's frame rate moved. A batch needs many tiles in sight.
- What was left of the flight's long frames: single ones of 100-180 ms while a tile is built. See the next section.

### Long frames while scenery streams in (25 December 2026)

Two causes, for every streamed map:

1. **A job in the build queue was as long as what it built.** On High and Ultra a tile's OpenStreetMap buildings were one job, 250-400 ms on a slow CPU.
   Now they are built in 25 cells as on Medium, and any job may be a generator that goes on in the next frame (`render/buildQueue.ts`):
   city models, buildings, trees, ground, decoding a city's tiles.
2. **Each piece built had the shadow maps drawn anew**: 350 times in the flight, where the camera's movement needs some 70. Now once a second at most.

PC, CPU 4x slower, frames over 30 ms and the longest (ms), before -> after:

| Flight | Long frames | Longest |
| --- | --- | --- |
| Boston, High | 151 -> 63 of 970 | 400-423 -> 134-154 |
| Boston, Medium | 58 -> 24 of 988 | 141 -> 138 |
| Boston, Ultra | 367 -> 402 of 960 (slow throughout) | 556 -> 160 |

HP Pavilion, High: 58 -> 59.7 fps, longest 120-148 -> 41-52 ms (once 107), frames over 25 ms 33 -> 16 of 890. Loading Boston on the PC: 8.1 -> 5.7 s.

Satellite, High: 46 -> 50-52 fps, longest 125-280 -> about 80 ms. That leaves out runs with stalls of 1 to 1.5 s with the script idle, one or two in every
other run or so: they come before the change too (three of six repeats), so look at a run's longest frames before believing its average.

- **Look whether the scenery keeps up.** With 2 ms a frame, whatever waited, long frames fell to 40 and the Satellite gained 8 fps, because the
  scenery came late: 287 jobs waited at the end of the flight, 30 before. The time now grows with what waits (up to 8 ms): 29-35 at the end.
- **Loops belong in functions of their own, not right in the generator**: there the same loop takes 2x as long in Chrome and 3-5x in Firefox.
- The still pictures are the same (at most 0.02% of the pixels).

### Phones that slow down as they get warm (25 December 2026)

Boston's flight, 4 runs or more after cooling down, with each setting and without, in turns:

| | Without | With |
| --- | --- | --- |
| Blackview, Medium, battery saver | 29.4, 29.5 fps | 28.9, 28.8 |
| Blackview, Low, battery saver | 35.2, 35.1 | 35.1 |
| S21, High, 4 runs, enhanced processing | 57.8, 57.1 | 55.9, 57.5 |
| S21, High, 12 runs, enhanced processing | 58, then 43 from the 6th run on | 58, then 43 from the 5th on |

- The Blackview does not slow down in these runs, with its battery at 34.7 °C. Battery saver switches itself off while the phone charges;
  over USB: `adb shell "dumpsys battery unplug; cmd power set-mode 1"`, and back: `"cmd power set-mode 0; dumpsys battery reset"`.
- The S21 slows down in one step, with its battery at some 35-36 °C, after about 3 minutes of flying on High, and stays at 43-44. Nothing adb can set
  changes that, 12 runs each: power saving, Android told that it is not warm (`cmd thermalservice override-status 0`), fixed performance mode (44 by
  the third run). So only less work for the phone keeps it fast; and compare runs on it before the step only, or after it only.

### What the GPU worked out and nobody saw (25 December 2026)

On High the S21 Ultra's GPU is what is held back once it is warm, so less work there is speed kept. Measured as
its cycles a frame (`/sys/class/kgsl/kgsl-3d0/gpu_clock_stats`: the time busy at each clock), which repeat within
1-2 %, where milliseconds move with the clock. The picture is the same in all three:

| Change | S21, High | Others |
| --- | --- | --- |
| The scenery's shadow is not looked up where the sun does not fall (`sceneryShade.ts`) | Boston downtown 10.4 -> 9.6 million, 8 % | |
| The ground is drawn after the trees (`batch.ts`). "Last" only meant last of the solid, and Babylon draws all that is solid before anything cut out: the woods' ground was worked out over the whole screen, then 96 % of it covered | woods 28.5 -> 23.9, 16 %; flight 9 %; Boston level | woods: Blackview (Low) 4 ms of 65; kPad (Medium) level |
| A tile's trees are drawn from near to far (`treeOrder.ts`), put in order as the camera moves | woods 13 % more; flight level | woods: Blackview 4.5 ms of 58; kPad level |

Frames a second in the woods, all three together: S21 on High 27 -> 37, Blackview on Low 32 -> 35; `flight` level on both,
Boston at 60 before and after on the S21 and the HP laptop.

Then the scenery's shadow maps are looked up by a function of our own (`shadeAt`): the same four looks and weights as Babylon's, with half
precision for all but the places. 3 % less over downtown (10.8 against 11.2 million, three runs of each in turns).

Warm, 12 runs of Boston's flight one after the other: 58-59 fps through the 9th, then 52, 48, 46. Before: 43-44 from the 5th or 6th. It began
cooler this time (24 °C), so part of the delay is that. The same frame also takes more cycles as the phone warms up (10 -> 11.4 million at 38 °C):
its memory slows down too. So compare versions in turns, each from the same temperature.

Tried and left out:
- The walls' depth first, then their colours: 14 % more work, the chip skips hidden walls by itself.
- Half precision for the walls' colours and light: nothing. A first try gave 7 %, from the shadow look-ups' places, which need the whole.
- The same for trees and ground: 2 % at most.

**What the ground costs, and what is drawn before it** (26 December). A frame draws what is solid first, buildings included, then the
trees, then the ground. S21 Ultra, High, in one page in turns, share of the GPU's cycles:

| | Boston downtown | Boston flight | Marshfield flight | Marshfield woods |
| --- | --- | --- | --- | --- |
| More, were the ground drawn first | 2 % | 5 % | 9 % | 20 % |
| The map's own ground, against one plain colour | 8 % | 18 % | 22 % | nothing |

No one part of the ground's shader stands out: over Marshfield, sharp photos at a slant (anisotropy) 10 %, the scenery's shadow 8 %, the
detail pattern 3 %, the aircraft's shadow 3 %, the water 2 %, of the whole frame. Over Boston, water 5 %, the scenery's shadow 4 %, the
others nothing that can be told from the scatter (some 3 %). In the woods 86 % is the trees' pixels.

**Trees by their outline** (26 December). Two in three pixels of a tree's flat pictures were empty, and an empty pixel is worked out too
before it is thrown away. Now the corners are cut off: eight sides close round what each picture shows. In the woods, in one page in
turns, waiting for the GPU:

| | A frame | Far and middle trees cut | Near trees' leaf cards cut |
| --- | --- | --- | --- |
| Blackview, Low (888 × 369) | 53-55 ms | 3 to 4.6 ms less | not drawn there |
| Quest 3's browser, High (2966 × 1552) | 23 ms | 0.3 to 0.8 ms less | 0.2 to 0.3 ms more |
| S21 Ultra, High | 23.1 million GPU cycles | 0.4 million less (2 %, scatter 0.2) | not tried by itself |

It is worked out from the pictures, so it goes with any trees: with the Blender set (`?tree_set=blender`) 4.2 of 58.7 ms less on the
Blackview, and on the S21 Ultra level (1 % less, within the scatter). Of a rectangle 74-86 % is still drawn for its middle trees and
53-68 % for the far ones; 77-85 % and 49-69 % for the game's.

So leaf cards stay whole: they are small on the screen, and three times their triangles costs more than the empty pixels. The processor's time is the same (two builds side by side), a third to two thirds more
triangles are counted. A Quest nobody wears gives a page no frames: the trial's page got them from timers and timed its own drawing.

Where the rest goes in downtown Boston: walls a third, the scenery's shadow 12-14 %, the ground 16 %, passes 13 %.

**Walls, shadows and passes, part by part** (26 December), S21 Ultra, High, downtown, of 9.9 million GPU cycles a frame (scatter 1 %):
walls 34 %, of which windows, brick and glass only 8 % (the panes 5 %, the picture they are read from 2 %, the sky in the glass 2 %) and the
rest their light and shadow; the scenery's shadow 14 % over walls and ground together; the aircraft's 2 %.

Kept, the picture the same:
- The canvas is opaque (`alpha: false`): the browser blended it over the page each frame. 0.07 million cycles a frame: 5 % on Low in
  flight, under 1 % on High.
- The scenery's shadow maps have 2 bytes of depth a pixel, not 4: some 50 MB less of the GPU's memory. No faster.

Tried, nothing to gain:
- One matrix for the three shadow maps instead of three: adding three more costs nothing either.
- The canvas is cleared, left for the aircraft's shadow map and come back to, which on a phone's GPU can mean storing and loading it whole. A second
  such trip a frame costs nothing on the kPad and at most 2 % (within the scatter) on the S21. Babylon's `lazyCanvasClear` does not
  help: the browser clears the canvas itself at a frame's first draw, so Babylon does it first, whatever the setting.

A page left open on the phone by a run that was stopped makes the next runs scatter by 10 % instead of 1 %: close them.

### Water (25 December 2026)

A view full of Zurich's lake from 150 m, ms a frame waiting for the GPU, before the world had water (the photo alone) and after:

| | Before | Ripples worked out per pixel | From a picture | Without anisotropy, with mipmaps |
|---|---|---|---|---|
| kPad, Medium | 12.0 | 19.0 | 18.3 | 14.7 |
| S21 Ultra, High | 15.7 | 17 to 18.8 | 17.3 | 17.5 |
| Blackview, Medium | 24.4 | 27.2 | 25.6 | 27.0 (one round; it varies by 1.5) |

- **A texture of one's own is read with Babylon's anisotropy of 4** unless told otherwise (`anisotropicFilteringLevel`): on water seen at
  a slant that was 3.6 of the 6.3 ms on the kPad (Mali-G52). Mipmaps alone gained nothing. The Blackview has no anisotropy to turn off.
- The glint is free there: without the glint a frame takes the same.
- Found by changing the shader's text in the page itself (`gl.shaderSource`), one part at a time, with no build between.

### Boston's own 3D model (24 December 2026)

Frames a second full screen in the harbour, downtown and on the flight, with Logan, the bridges and the
skyline (`/boston`). S21 Ultra: 9cccaa7d, Low b64fc893; kPad and Blackview: c8ed36ca, High 9cccaa7d; S25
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

- The skyline was a third of the triangles on Low: only what is tall or 250 m long stands there now. The
  kPad is back at what it did before Logan, the bridges and the skyline.
- The S21's Medium and High and the High of the kPad and the Blackview are from before the bench waited for tiles on their
  way (b79f36c1): some buildings may have been missing.
- The Blackview's harbour comes first and was still being built (p95 72 ms): not a steady figure.
- The HP Pavilion is held back by its pixels: downtown on Low its GPU takes 23 ms, and a frame's work falls
  from 26 to 5 ms with fewer pixels. Edge is a little faster than Firefox, not enough to change the preset.

### Measured so far

**2026-12-23 (099f4932): Quest 3, browser window 1280×670 (cap 90), not VR, with Marshfield's trees out to 2.5 km.**
Frames a second over the nine scenes; in brackets, the first round's (2026-12-15, a sixth of the trees):

| | Low | Medium | High | Ultra (1920×1005) |
|---|---|---|---|---|
| Woods | 89 (73) | 90 (46) | 76 (43) | 52 |
| RC view (`ground`) | 90 | 90 (90) | 90 (64) | 38 |
| The rest | 90 | 90 | 89-90 | 41-90 |

VR draws two eyes and is not in the benchmark: these say nothing of it.

**2026-12-15, evening (60a723c): trees cropped and dropped out of range, scenery built once.**
Frames a second over the nine scenes; every screen but the S25's in Firefox (120 Hz) is 60 Hz.

| Device | Low | Medium | High |
|---|---|---|---|
| S25 Ultra, Edge and Firefox | 58-60 | 60 | 56-60 |
| S21 Ultra, Chrome | 60 | 59-60 | woods 10-15, houses in woods 19-26, flight 22-30, the rest 27-60 |
| S21 Ultra, Firefox | 54-60 | 55-60 | woods 9-12, houses in woods 17-21, flight 19-22, the rest 23-60 |
| HP Omen, Firefox (2560×1440; High 3840×2160) | 57-60 | 60 | woods 25-27, the rest 57-60 |
| HP Pavilion 15-eh1, Firefox (1920×1080) | 58-60 | woods 29-31, the rest 52-60 | woods 24-25, houses in woods 38-50, the rest 48-60 |
| Budget phone, Chrome, window | woods 20, the rest 24-30 | woods 6, the rest 11-23 | not run |
| Budget phone, Chrome, full screen | woods 16, the rest 21-26 | woods 4, the rest 8-18 | not run |
| Budget phone, Firefox | window 11-18, full screen 6-10 | no news for 3 minutes: given up | window 1-11 |

The budget phone in Chrome, window, before and after these changes:

| | Low | Medium |
|---|---|---|
| Woods | 7, now 20 | 3, now 6 |
| Flight | 17, now 27 | 8, now 14 |
| Houses in woods | 15, now 28 | 8, now 11 |
| Chase | 29, now 26 | 23, now 20 |
| First scene whole | 43 s, now 34 | 85 s, now 55 |

What it says:
- The woods are the one scene that is slow on nearly every device, on Medium or High.
- On Low the budget phone is held by the script outside the woods (about 20-25 ms a frame;
  `pixels` is near 0 in `chase`), so simpler graphics would gain little there.
- The S21 Ultra in Firefox on High is slower than in the first round (chase 55, now 46), and not
  from heat: its work was no higher at the end. Not explained.

**2026-12-15, afternoon: the benchmark's first version** (window, portrait, frames a second; scenes where the
screen slept left out), before trees stopped being drawn in the levels they are out of:

| Device | Low | Medium | High |
|---|---|---|---|
| S25 Ultra, Edge (Adreno 830) | not saved | 60, the cap | 60 |
| S21 Ultra, Chrome (Adreno 660) | 60 | 60 | not saved |
| Firefox, 1080 px wide | 60 | 60 | 60 |
| Firefox, 1440 px wide | 52-60 | 52-60 | woods 11, flight 17, the rest 22-59 |
| Quest 3, browser (cap 90) | woods 73, the rest 88-90 | woods 46, the rest 77-90 | woods 43, the rest 64-90 |
| Budget phone, Chrome (PowerVR GE8320) | woods 7, the rest 15-30 | woods 3, the rest 8-25 | woods 0.7, the rest 2-17 |

RC view (`ground`): Quest 3 90 on Medium and 64 on High; budget phone 24, 16 and 5. The budget
phone took 43 s to show the first scene on Low, 93 s on High.

### Render investigation, 2026-12-15

Use the evening run above as the phone reference. The earlier 6.9 fps woods result predates
cropping and vertex rejection. The BV Chrome 158 window run at 21-26-07 (GE8320, Low,
360 x 594, Tourer, 60a723c) measured the following in ms per frame.

| Scene | CPU median | Active meshes, last camera | Synchronized draw | Same at 1/8 width and height |
|---|---:|---:|---:|---:|
| Ground | 24.2 | 0.6 | 52.87 | 43.34 |
| Chase | 23.6 | 7.0 | 36.65 | 37.75 |
| Flight | 19.6 | 7.5 | 31.49 | 28.44 |
| Woods | 28.2 | 8.7 | 100.39 | 52.00 |

- Before 27a309e, Babylon's counter overwrote the previous camera's time. In ground,
  `pnpm prof ground --preset low` showed the last camera had just the radio quad active
  (1 of 42 candidates). The 0.6 ms misses the main camera. New reports sum active mesh
  evaluation passes per frame. The radio video also builds its own render list in
  `radioScreen.ts`, outside that timer. The profiler's mesh inventory still describes the last camera.
- The synchronized columns repeatedly render a fixed view and wait for readback. They exclude
  normal game updates and serialize CPU and GPU work. Their difference tests sensitivity to
  pixel count. It cannot isolate foliage or measure GPU time directly. Never add them to CPU.
- Flight already exceeds 16.67 ms on CPU. Simulation took 3.2 ms of 28.6 ms in the older
  a837b7c flight run. Profile a specific hot loop before considering WASM or changing engines.
  The numbers give no basis for predicting 60 fps from object count alone.

The full-screen Chrome layer tests already narrow the search. In woods, hiding trees saved
62.03 ms on BV Low (720 x 360) and 96.31 ms on S21 Ultra High (3198 x 1440). In the
flight work sample, hiding ground saved more than hiding trees on both (20.49 vs 11.17 ms
and 18.23 vs 10.17 ms respectively). These are separate synchronized comparisons against
adjacent draws. They overlap and cannot be added. Test foliage in woods and terrain in flight.

**Training meshes (86f9ce9).** On desktop Low, `pnpm prof woods --preset low` went from
131 active / 400 candidates / 1026 scene meshes to 131 / 309 / 935. The 91 unused meshes
included paths, zones and gates. They are now created at the first marker or part callout.
The pool stays available after a lesson until a scenery quality change or renderer disposal.
Start a fresh session for comparisons. Check first-marker latency separately from free flight.

Desktop A/B against 27a309e, Low at 1600 x 900, 4x CPU slowdown, two runs per build
(ground, woods, flight). Woods CPU median fell from 11.4 to 10.8 ms and p95 from 17.8 to
13.8 ms with no overlap between runs. Flight went from 10.1 to 9.3 ms but runs overlapped
and p95 went from 13.8 to 14.1 ms. Ground held at 10.5 ms. Draw and triangle counts were
unchanged. No pixels exceeded the comparison threshold in woods or flight. Ground differed
at 0.13% of pixels with no obvious missing objects on inspection. Retest on hardware before
extrapolating these timings to phones.

**High flight baseline mismatch (resolved 2026-12-16).** The full benchmark flagged 34 shadow redraws
against 27 saved. Flight advances one step per frame and used to stop at 700 frames or 15 seconds.
The original local 5efd008 report covered 596 frames (30 redraws), this run 689 (34).
`pnpm bench --against 5efd008 --preset high --only flight --throttle 1 --runs 1` reached
700 frames on both builds. Both had 34 redraws, 176 median draws, 212.9k median triangles
and 0.00% visible image difference. No regression reproduced at equal distance. The old baseline lacked
frame counts. Re-recording Medium and High flight with `pnpm bench --only flight --save`
at 4x CPU slowdown gave 700 frames each, 182 and 176 median draws and 0 and 34 shadow
redraws. A native-speed full route gave 182 and 177 draws and 0 and 35 redraws. Low already
matched a full route. No thresholds or other scenes changed.

### Phone follow-up, 2026-12-16

Chrome, Tourer, 60a723c (Dec 15 evening) to a3c14d4 (Dec 16, 05-51 to 05-52 UTC).
FPS by matching device, screen and preset. All four new reports settled without interruptions
or errors. A quick lesson had no noticeable hitch at the first marker. This was a visual check.

| Device and render size | Ground | Woods | Flight | Chase |
|---|---:|---:|---:|---:|
| BV Low 720 x 360 | 21.4 → 20.9 | 15.8 → 15.2 | 23.2 → 24.4 | 20.8 → 25.8 |
| BV Low 360 x 594 | 23.8 → 23.3 | 20.1 → 18.7 | 27.3 → 27.7 | 25.5 → 29.9 |
| S21 Ultra High 3198 x 1440 | 35.1 → 57.4 | 9.7 → 16.6 | 22.0 → 29.8 | 52.7 → 58.3 |
| S21 Ultra High 1440 x 2497 | 59.4 → 58.4 | 14.6 → 14.8 | 30.0 → 28.6 | 59.8 → 60.0 |

Median active mesh evaluation fell in all 12 comparable samples (woods, flight, chase):
1.3–2.1 ms on BV and 0.7–1.7 ms on S21 Ultra. Exclude ground because the timer changed.
BV window woods illustrates the limit. Evaluation fell from 8.7 to 6.6 ms while FPS fell
from 20.1 to 18.7. In full-screen woods, hiding trees saved about 65 ms of synchronized
work on each device. Prioritize foliage pixel cost there. In flight, hiding terrain saved
18–19 ms on both. These savings are diagnostic estimates, not available frame time.

Keep the deferred training pool for the measured reduction in candidates. This comparison
cannot isolate its FPS effect. Other render changes landed between versions, flight covered
different distances, and the new test ran ground, woods, flight, chase instead of nine scenes
starting with chase. For future phone A/B runs use the same scene order, preset sequence and
screen mode on both builds. The large S21 full-screen gains did not repeat in the window.

### Foliage and tile construction, 2026-12-16

**Early leaf alpha test, dropped.** On 6668155, changed TreeLook.prepareDefines to set
ALPHATEST_AFTERALLALPHACOMPUTATIONS false for all and cover leaves. This moves the same
0.5 cutoff before tint, shadow sampling and lights. Two alternating runs per build on the
RTX 2060, Tourer, 1600 x 900, CPU 1x, Low and High. Synchronized ms per draw:

| Scene | Low | High |
|---|---:|---:|
| Woods | 4.56 → 4.46 | 13.19 → 13.29 |
| Houses in woods | 2.77 → 3.88 | 7.41 → 7.47 |
| Flight | 2.46 → 3.98 | 5.65 → 6.19 |

All six picture comparisons reported 0.00% difference with unchanged draws and triangles.
No consistent gain. Low houses in woods was slower with non-overlapping runs. No phone
test of this variant. Prioritize reducing the area rasterized before changing discard order again.

**Tile bounds, kept (f7c7337).** Babylon 9.40 calls thinInstanceRefreshBoundingInfo when
thinInstanceSetBuffer receives a matrix buffer with bounds synchronization enabled. The
extra refresh transformed the same eight corners per instance again. Field tiles and streamed
world buildings and trees now share one upload path. This saves work during construction
and streaming only. A Babylon NullEngine check on translated tiles with 1, 100 and 10,000
scaled and rotated instances counted one refresh and identical bounds after a second one.
Recheck if enabling doNotSyncBoundingInfo or changing Babylon's buffer implementation.

### Trimming near leaf cards, 2026-12-16

459a953 against f9e6f8b, RTX 2060, 1600 x 900, CPU 1x, Tourer, two alternating runs each.
The four 256 px sprigs have at least 32 transparent texels on each edge. Trimming 24 per
edge leaves 208 x 208, about 34% less area per card. This affects Medium and High near
trees only. Low uses crossed billboards. No changes to triangles, draws or texture memory.

| Synchronized draw, ms | Medium | High |
|---|---:|---:|
| Woods | 11.13 → 10.13 | 13.23 → 13.34 |
| Houses in woods | 7.78 → 7.25 | 7.37 → 8.17 |
| Flight | 4.93 → 5.57 | 8.00 → 5.00 |

Only Medium woods had non-overlapping draw timings. Medium flight CPU p95 rose from
7.3 to 8.0 ms. No overall FPS claim. All six picture comparisons rounded to 0.00% different.
At most 19 of 1,440,000 pixels exceeded the benchmark threshold. Flight matched exactly.
The full suite flagged High flight at 429 frames (200 draws, 261.9k triangles). In the
paired test both builds covered 700 frames with 177 draws, 214.2k triangles and 35 shadow
redraws each. Keep route length equal when checking these counts.

At 3198 x 1440 on the same desktop, three High woods runs per build against bcbeee6
(the same renderer as f9e6f8b) gave 64.05 → 61.79 ms per synchronized draw. The runs
overlapped. CPU held at 5.2 ms, with 378 draws and 530.9k triangles on both. This tests a
larger viewport and does not predict mobile GPU timing.

### Controlled woods runs on phones, 2026-12-16

Chrome, full screen, Tourer, woods only. The test build from 1e39f43 used a fresh frame for
each pass and set the sprig scale to 1, 0.8125, 0.8125, 1 in that order. This tests the
transparent border twice in each direction without changing any other code. Reports in
`apps/web/.perf` contain `sprig-1full` through `sprig-4full` in their names. The temporary
switch was removed after building. All eight scenes settled without interruptions or errors.

| Device | Full fps | Trimmed fps | Trimmed fps | Full fps | Mean synchronized draw, full → trimmed |
|---|---:|---:|---:|---:|---:|
| S21 Ultra High 3198 x 1440 | 18.0 | 20.2 | 19.9 | 15.8 | 80.89 → 70.95 ms |
| BV4900 Pro Medium 720 x 360 | 3.7 | 4.2 | 4.3 | 3.7 | 407.60 → 389.85 ms |

Keep the crop. Both trimmed runs beat both controls in fps and p95 frame interval on each
device, with identical draw and triangle counts. Synchronized work on BV was noisy and
overlapped. Two runs per variant in one scene cannot establish a general speedup. Low has no
near leaf cards. Earlier mixed-scene reports from 97a7965 showed 20.7 and 4.5 fps in woods,
but changed scene order and window orientation make those weaker comparisons.

These runs predate the field tree atlas correction. The tile uploader previously replaced
the fourth tint component with 1, so distant field trees all used the tall silhouette and
its crop. After d6795ec the shader selects the actual kind, including index 0. Recheck
distant views against that version before attributing a change in pixel cost to another fix.

### Rebuilt Marshfield check, 2026-12-16

After rebasing onto 0d44ae3, keep main's updated reference for the rebuilt tree data.
On bd7732d all 27 desktop scenes passed with the original thresholds. The complete Low,
Medium and High routes measured 77, 182 and 178 median draws and 88.5k, 166.8k and
208.7k median triangles. These supersede the earlier flight counts.

Full-screen Chrome checks with the corrected distant tree shapes, in order, fps:

| Device | Overview | Flight | Woods | Chase |
|---|---:|---:|---:|---:|
| BV Low 720 x 360 | 22.5 | 23.7 | 15.1 | 26.4 |
| S21 Ultra High 3198 x 1440 | 47.4 | 39.9 | 19.3 | 59.0 |

All eight settled without interruptions or errors. These are compatibility checks.
Tree placement also changed, so the measurements do not isolate the atlas fix.

### Ground photo sampling, 2026-12-16

In `groundMaterial.ts`, check the top photo's coverage before sampling any lower layers.
Only skip a lower level when a higher level is fully opaque. Keep the original blend order
in the fade bands, the grain, all three images and the same anisotropic filtering.

Two alternating desktop runs per build against 65fc95c at 1600 x 900 and native CPU speed.
High flight synchronized work fell from 4.24 to 3.43 ms with no overlap. Other desktop work
samples overlapped. Both flight pictures matched exactly. In overview no pixels exceeded
the visible difference threshold. Chase differed at 107 pixels on High and 158 on Low.
The full regression suite passed.

Phone test on Chrome 159, full screen, Tourer. Same build with the two shader sources,
original, revised, revised, original. Each pass ran chase, overview, flight and then the
benchmark's repeat of chase (`again.all`). Logs contain `-photo-` and the pass number.
All 24 scene samples ran without interruption. Mean synchronized draw times, ms:

| Device | Initial chase | Overview | Flight work sample | Repeat chase |
|---|---:|---:|---:|---:|
| BV Low 720 x 360 | 59.05 → 59.11 | 64.80 → 69.06 | 50.48 → 50.31 | 51.74 → 45.25 |
| S21 Ultra High 3198 x 1440 | 29.75 → 30.58 | 45.73 → 39.61 | 34.23 → 33.42 | 35.42 → 31.40 |

Repeat chase improved in both pairs on both devices. Initial chase did not. BV overview
was slower on average. No clear live FPS improvement on BV (roughly 23–24 fps throughout).
S21 flight ranged from 39 to 27.5 fps in the two controls, so avoid attributing its FPS
change to the shader. These results support a saving in some views only.

`pnpm prof chase --preset low --seconds 8 --top 55` on desktop found 95 active meshes out
of 296 candidates. The 2.33 ms script sample included 0.62 ms evaluating meshes, 0.90 ms
in the rendering manager and 0.15 ms in App.vue's frame function. Of 49 terrain blocks
16 were active. Check whether inexpensive rejection of groups of static meshes before
Babylon's per-mesh checks pays for itself. Preserve floating origin, radio and shadow views.

### Early frustum checks on frozen scenery (rejected, 2026-12-16)

Tested on 45de2ee. Before Babylon checked readiness and LOD, the candidate provider
skipped invisible field meshes and tested frozen bounding spheres against the camera
planes. Low chase went from 296 to 189 candidates with 95 active in both profiles.
The extra scan and repeated tests on survivors may offset the savings.

Desktop `pnpm bench --against 45de2ee --preset low,high --only chase,ground,flight,woods --runs 2 --throttle 1`
showed Low median CPU dropping from 2.1 to 1.9 ms in ground and flight. High went
the other way in all four scenes (ground 4.6 to 6.3 ms). Pictures looked similar,
with at most 0.17% different pixels. High ground draws varied from 227 to 229.

Samsung S21 Ultra High, 3198x1440, same build with the filter toggled per pass.
All four reports had zero errors. Local files match `~/.f-light-sim/perf/results/*-cull-*.json`.

| FPS | Original | Filter | Filter | Original |
| --- | ---: | ---: | ---: | ---: |
| Chase | 58.8 | 59.2 | 59.0 | 59.3 |
| Ground | 57.8 | 57.5 | 57.7 | 57.8 |
| Flight | 40.1 | 38.1 | 37.7 | 37.4 |

Flight slowed across passes even after reverting. No clear phone gain, and no Low
phone sample. Avoid another per-frame scan. First count how often movement invalidates
the cached list while every tile keeps the same enabled state.

### Profiles on four devices (2026-12-23)

`pnpm prof` at cbbadba6 (the 2026-12-16 table below, repeated, and the woods).
Tourer, summer, dev server, a flat page (not VR), 1600 × 900, all settled and uninterrupted. In brackets,
2026-12-16, with a sixth of today's trees. One capture a row but for the two marked. Times in ms.

| Device | Preset / scene | FPS | p95 interval | CPU median / p95 | Draws | What limits it |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| Blackview | Low chase | 40.2 (24.6) | 34.8 (66.7) | 19.2 / 29.3 (21.9 / 35.0) | 79 (94) | script |
| Blackview | Low flight | 16.7 (11.6) | 119 (160) | 28 / 47.5 (37.3 / 56.9) | 59 (77) | GPU, then script |
| Blackview | Low woods, twice | 7.5, 7.9 | 160, 220 | 51, 57 / 72, 78 | 93 | GPU: the trees' layer ~105 |
| S21 Ultra | Low flight | 60 (60.1) | 20 (19.3) | 6.2 / 8.7 (5.7 / 8.8) | 59 (77) | nothing |
| S21 Ultra | High flight | 59.3 (60.1) | 22.4 (21.3) | 8.5 / 13.5 (8.5 / 13.7) | 155 (178) | nothing |
| S21 Ultra | High woods, twice | 54.6, 54.4 | 40.5, 37.3 | 10.4, 10.5 / 19.1, 17.1 | 300 | GPU: the trees' layer 32-36 |
| kPad | Low flight | 25.2 | 87 | 6.5 / 8.9 | 59 | GPU |
| kPad | Low woods | 18.7 | 111 | 8.3 / 10.7 | 93 | GPU |
| kPad | Medium woods | 7.1 | 269 | 13.4 / 17.1 | 178 | GPU |
| Quest 3 | High woods | 66.8 | 23.6 | 9.4 / 12.6 | 300 | both, near the 11.1 of 90 Hz |
| Quest 3 | Medium woods, at 2000 × 1125 | 70.6 | 25.3 | 6.4 / 9.5 | 178 | GPU |

- 1600 × 900 is far more than a phone draws on Low (the Blackview: 720 × 360), so these rates are for
  comparing captures, not what a player sees. `pnpm bench` says that: the same day (6b492e5f) the
  Blackview on Low averaged 41-48 fps, 30-36 in the woods. The layer probes wait for the GPU:
  compare them, do not add them.
- The Quest's Medium row did not keep the size asked for (56% more pixels than High's): not a fair pair.
- A third S21 woods run, with `pnpm check` busy on the PC, gave 34.5 fps: keep the PC quiet too.
- Half the script or more is still Babylon's `Mesh.render` on every device (Quest High woods 6.5 of
  10.5 ms, S21 8.4 of 12.5, Blackview chase 12.6 of 24.9), about half of that binding materials; culling
  is 1.0-1.5 ms on the fast ones, 4-8 on the Blackview. Garbage collection hardly shows.
- Each tile of houses was three meshes (`walls`, `gables`, `slopes`), 108 of the 287 draws in High woods: one
  since later that day (b70dc4c2), 300 to 228 draws.

**Loading**, `pnpm prof --loading --preset low`: the dev server, with the profiler on and the game opened
straight into flight, so slower than for a player. Use the shares, not the totals.

| Script, ms | Blackview | kPad |
| --- | ---: | ---: |
| The game up / all built | 45,900 / 67,000 | 14,000 / 17,200 |
| Drawing frames meanwhile | 16,300 | 1,900 |
| Shaders (their text, then compiling) | 7,400 | 1,800 |
| The first WebGL context (the menu's aircraft) | 4,500 | 160 |
| The ground's mesh (`terrainMeshes`, `rtin.ts`), in one go | 3,300 | 1,100 |
| `isReady` checks | 2,000 | 650 |
| Garbage collection | 1,700 | 590 |
| `treeGrid` (the trees to hit) | 840 | 380 |

On the Blackview the last 22 s are about 3 s of work: `inSlices` (`vegetation.ts`) builds trees for 8 ms,
then waits for a whole frame. With the menu up the flight view is not drawn, so a player who waits there
should lose less; not measured.

**What to try, the most promising first** (1, 2 and 4 done the same day, below):
1. Slices as long as a share of the last frame instead of 8 ms: most of those 22 s on a slow phone.
2. The ground's mesh: 1-3 s in one go on slow phones.
3. The woods' pixels (VR's worst case too): the trees' layer is the largest there, but on the kPad on Low.
4. The three parts of a house in one mesh: up to 72 draws fewer in High woods.
5. Fewer kinds of shader: both slow devices compile them one at a time, holding the script.

Not measured: VR, GPU time by pass (no device gives it), Firefox.

**Done the same day**, before and after in turn, the average of two runs each (`--loading`, Low; seconds):

| | Blackview | kPad |
| --- | ---: | ---: |
| The game up | 40.0 → 37.1 | 14.5 → 13.4 |
| Trees whole after that | 18.2 → 10.1 | 3.4 → 2.2 |
| The ground's mesh, in one go | 3.3 → 1.05 | 1.1 → 0.37 |

- `inSlices` takes half of what the page last took in between, 8 to 40 ms.
- `rtin.ts` `errors(heights, enough)`: a triangle's error is at most its halves' plus how far its middle
  is off, so most samples are looked at once, not once a level. The same meshes in every place. The
  streamed world's ground gains too.
- **A worker for the ground was tried and left out**: on the Blackview it starts slowly and shares the
  processor with the page drawing. The game was up no sooner (kPad, S21) or later (39 and 46 s, not 37).
- Houses: walls, gables and roofs of a tile in one mesh (`houses.ts`), the streamed world's as well. High
  woods 300 → 228 draws, Low flight 59 → 46. CPU median in High woods: S21 10.2 → 9.7 ms, Quest 9.6 → 9.2;
  the frame rate there is the GPU's, and stayed.

### Ranked profiling targets (2026-12-16)

Eight single captures during development of ffe09e8 on b07aab4. Tourer, summer,
1600 × 900 render size, Chrome 159 Android and Chromium 160 Windows. All settled,
zero interruptions or reported errors. Chase used 240 timing frames and 8 seconds per
sampler. Flight used 700 frames per pass. Median draws matched across devices (94 in
Low chase, 77 in Low flight, 178 in High flight). Times in ms.

| Device | Preset / scene | FPS | p95 interval | CPU median / p95 | Mesh evaluation median |
| --- | --- | ---: | ---: | ---: | ---: |
| RTX 2060 | Low chase | 60.0 | 17.9 | 2.0 / 2.5 | 0.7 |
| S21 Ultra | Low chase | 60.0 | 20.3 | 5.8 / 9.9 | 1.1 |
| Blackview BV4900 Pro | Low chase | 24.6 | 66.7 | 21.9 / 35.0 | 5.1 |
| RTX 2060 | Low flight | 60.0 | 18.1 | 2.0 / 2.9 | 0.7 |
| S21 Ultra | Low flight | 60.1 | 19.3 | 5.7 / 8.8 | 1.1 |
| Blackview BV4900 Pro | Low flight | 11.6 | 160.2 | 37.3 / 56.9 | 8.2 |
| RTX 2060 | High flight | 59.9 | 18.9 | 3.5 / 5.2 | 1.1 |
| S21 Ultra | High flight | 60.1 | 21.3 | 8.5 / 13.7 | 1.4 |

Priorities below reflect measured costs and uncertainty. Recoverable time requires an
A/B test. The Blackview needs 20.6 ms less median CPU time in Low flight just to reach
the 16.67 ms budget. Its worst interval was 283.3 ms at frame 339 with 60.7 ms CPU
and zero new shaders, meshes or textures. The remaining delay needs separate attribution.

1. **Mesh submission and material binding.** Blackview flight sampled 19.86 ms
   inclusive in Babylon Mesh.render out of 40.48 ms script (49%). StandardMaterial
   bindForSubMesh accounted for 9.16 ms inside that. Chase showed 15.98 of 29.90 ms.
   Samsung flight went from 2.92 to 4.40 ms in Mesh.render from Low to High, including
   1.41 to 2.42 ms in binding. Count repeated uniform uploads, material switches and
   readiness checks by material before changing batching. Preserve lighting and shadows.
2. **Pixel cost and stalls.** Neither phone reported GPU timer samples. Desktop GPU
   medians were 1.63 and 3.67 ms in Low and High flight. At the flight start, reducing
   each dimension by 8 in the diagnostic draw loop changed Blackview Low from 85.31 to
   55.18 ms and Samsung High from 23.50 to 15.75 ms. Blackview layer probes attributed
   21.48 ms to ground and 20.78 ms to trees. These synchronized readback tests overlap
   CPU work and cannot be added or extrapolated to the route. Repeat around frames
   329–343 with system tracing to separate GPU waits, scheduling and thermal effects.
3. **Active mesh evaluation.** Blackview flight sampled 7.15 ms inclusive here.
   The field candidate provider took only 0.52 ms including cache rebuilds. Field update
   took 0.69 ms. Prioritize readiness and matrix work over more cache filtering.
4. **Simulation allocations.** Blackview flight sampled 172.5 KB/frame, including
   75.0 KB in airplane step and 50.6 KB within that in contactForces. Step took
   3.36 ms inclusive and GC across the whole app took 1.04 ms. Check allocations per
   physics tick since slow frames require more ticks. These traces give little reason
   to prioritize a WASM port or engine replacement.

### WebGL submissions and frame completion (2026-12-16)

Run `pnpm prof flight --preset low --submissions` and add `--android SERIAL` for USB.
This mode replaces sampling with two independent passes in a disposable tab. Use the
regular capture for timing. See `apps/web/.perf/profiles/` for the local files.

* `submissions.json` groups WebGL calls by material name during SubMesh.render, with
  a separate row for calls outside it. Switches count changes of material object,
  programs count useProgram calls, matrices count uniformMatrix4fv and uniforms count
  other direct uniform setters. Buffer uploads are excluded. Repeated means a single
  mat4 matched all 16 float values last observed at the same WebGLUniformLocation.
  This comparison can span frames. It does not identify a uniform by shader name.
* `fences.json` samples the previous end-of-frame WebGL fence at the next frame start
  with zero timeout. The interval runs between frame starts. No forced flush or wait.
  A pending fence can reflect command buffering, scheduling or GPU work. It cannot
  establish GPU duration. Check for 699 samples on flight (240 frames on static scenes
  give 239). Unsupported contexts return an unsupported flag.

One 700-frame flight per row, Tourer, summer, 1600 × 900. Counts are totals.

| Device / preset | Draws | Matrix uploads | Repeated | useProgram | Pending / 699 | Fence pass p95 interval (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Desktop Low | 50,176 | 50,876 | 36,105 | 5,199 | 4 | 17.9 |
| Samsung Low | 50,176 | 50,876 | 36,105 | 5,199 | 455 | 17.4 |
| Blackview Low | 50,177 | 50,877 | 36,106 | 5,199 | 698 | 154.1 |
| Desktop High | 121,822 | 137,443 | 110,858 | 23,841 | 11 | 18.0 |
| Samsung High | 121,822 | 137,443 | 110,858 | 23,841 | 659 | 18.3 |

**First target.** On Blackview Low, treeBillboards repeated 14,825 of 15,476
uploads, tinted 8,241 of 8,941, treeImpostor 5,936 of 6,632 and tintedRoof all 4,472.
Ground repeated zero of 10,374. Babylon WebGLPipelineContext._cacheMatrix compares
updateFlag, so separate matrices with equal values can bypass its cache. Identify
the uniforms and verify whether frozen tiles can safely share a transform before
changing code. Avoid global value comparisons in the render loop. The earlier
Blackview sample attributed 1.48 ms self to uniformMatrix4fv across all uploads.
A 71% repetition rate does not imply a 71% reduction in rendering time.

**Second target.** On Samsung High, treeCores and treeClusters accounted for
15,560 of 23,841 useProgram calls. Investigate grouping compatible opaque passes
while preserving transparency order and depth. Another 25,753 draws occurred
outside SubMesh.render. Attribute those separately before blaming any material.

**Open question.** Samsung High still had a 16.7 ms median interval with 659
pending fences. Blackview Low had an 87.3 ms median. The latter warrants a system
scheduling trace around the slow section. Fences alone cannot distinguish causes.

### Consecutive matrix writes (2026-12-16, kept for High CPU savings)

The profiler now resolves locations through the active Babylon effect. See the
`uniforms` array in submissions.json. On desktop Low flight the repeated writes on
billboards, impostors, tinted walls and tinted roofs were all `world`. Sharing frozen
source matrices would still let Babylon recalculate the floating-origin offset and
mark its temporary matrix updated on every bind.

FlightEngine remembers just the previous successful single mat4 write, copying the
values because the source is mutable. It skips a consecutive write only at the same
location with equal values, distinguishing signed zeros. Matrix arrays invalidate
the entry. This assumes the game routes mat4 writes through Engine.setMatrices.
Revisit if adding raw WebGL writes to Babylon programs or relinking them in place.

Desktop Low flight before and after (700 frames, 50,176 draws in both): 50,876 to
15,470 matrix uploads, including 15,476 to 651 for treeBillboards. Ground stayed at
10,374. The 699 remaining repeats were boundary viewProjection. Do not expand the
cache for one call per frame without evidence.

The first variant used Object.is and typed array set. Paired desktop tests reported
5–26 KB/frame higher heap growth, although allocation sampling did not isolate it.
With direct comparison and copying, two production runs per side against 7dcf6ff
at 1× showed High woods 5.2 to 4.8 ms median CPU and flight 4.2 to 3.9 ms.
Heap estimates were 175.7 to 174.1 and 166.1 to 163.5 KB/frame respectively.
Both pictures differed by 0.00% as reported. All 27 regression scenes passed.

Phone trials used the same 1600 × 900 dev tab, alternating the inherited engine
method and the override with a cleared entry. First variant ran baseline first
and last. Final variant ran candidate first and last. Final median CPU ms/frame:

| Scene | Samsung High original | Samsung High candidate | Blackview Low original | Blackview Low candidate |
| --- | --- | --- | --- | --- |
| Chase | 8.0 / 8.1 | 8.3 / 8.2 | 19.4 / 19.1 | 22.7 / 19.4 |
| Woods | 10.3 / 10.6 | 9.7 / 9.8 | 61.6 / 61.8 | 65.1 / 59.6 |
| Flight | 8.4 / 8.6 | 7.9 / 8.0 | 38.5 / 36.2 | 36.0 / 36.7 |

First passes were sensitive to warmup. Samsung woods and flight CPU improved in
both orders. Chase was mixed and no consistent FPS improvement emerged. Blackview
flight stayed at 11.6–11.7 FPS, woods at 4.1. Prioritize tracing the long intervals
over further matrix caching. Local logs are matrix*.txt in apps/web/.perf.

### Android scheduling and pixel cost (2026-12-16)

Run on an awake, USB-authorized phone with Chrome in front, other tabs quiet and
no other Android system trace running. This mode uses Android atrace and requires
sched events and its realtime clock marker. The frame argument starts a five-second
sample during the 700-frame flight. Leave enough route after it for ADB startup.

```sh
pnpm prof flight --android SERIAL --preset low --schedule 315
pnpm prof flight --android SERIAL --preset low --schedule 315 --half
```

The second command halves both dimensions in the temporary tab. Repeat in reverse
order. Under .perf/profiles, schedule.json contains frame timestamps, geometry,
device details and filtered Chrome scheduler states. summary.json uses the busiest
CrRendererMain thread as the game renderer. Check its dominance in rows, the actual
viewport, errors and frame overlap. The kernel clock marker gives approximate
millisecond alignment. Missing clock sync or buffer overflow invalidates a run.
CrGpuMain times describe CPU activity on that thread, not GPU execution.

Blackview Low, summer Tourer, four runs in order. FPS uses 699 end-to-end intervals.
All other columns are mean milliseconds for the same 26 frames (335–360). Draw
covers engine begin to end including simulation. The gap from the previous end to
this begin splits into renderer running, runnable waiting for CPU, and sleeping.

| Viewport | FPS | Interval | Draw | Gap | Running | Runnable | Sleeping |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1600 × 900 | 11.58 | 111.35 | 44.54 | 66.81 | 9.37 | 0.06 | 57.38 |
| 800 × 450 | 25.22 | 40.07 | 20.35 | 19.71 | 6.54 | 0.21 | 12.97 |
| 800 × 450 | 24.99 | 40.44 | 21.04 | 19.40 | 6.57 | 0.37 | 12.46 |
| 1600 × 900 | 11.60 | 109.67 | 46.84 | 62.83 | 10.08 | 0.09 | 52.66 |

All four reported zero errors and no scheduler buffer loss. The second pair added
geometry counters. Draws and triangles matched frame by frame across all 700 frames.
On the matched segment the renderer ran on CPU for 46.72 of 46.84 ms inside the
last run's draw window. Faster frames also change the number of fixed physics steps
per frame, so the entire draw difference cannot be attributed to fragment work.

**Priority change.** CPU scheduling contention explains very little of the gap.
Quartering pixel count more than doubled throughput with unchanged geometry.
The renderer sleeping between callbacks is consistent with graphics backpressure
but cannot distinguish browser pacing, compositing, GPU work or driver delays.
Even the smaller viewport missed 60 FPS. Keep game quality unchanged. Next isolate
ground and tree fragment costs at a fixed viewport along this section, measuring
both draw time and the following gap. Check overdraw and redundant shader samples
before revisiting mesh filtering or a physics rewrite.

### OSD trials on four devices (2026-12-16)

KPad target: smooth Medium and playable High. The first fullscreen Chrome 159
baseline (Mali-G52) had chase / woods / flight FPS of 39.8 / 17.1 / 30.2 on Low,
34.4 / 9.0 / 19.7 on Medium, and 16.9 / 2.2 / 10.6 on High. Low and Medium drew
1000 × 600, High 2000 × 1200. Fullscreen mobile runs can stop at 15 seconds
(454, 296 and 160 flight frames respectively). Do not compare these partial routes
directly to the complete paths below.

**OSD isolation.** Production-style bench build based on 259a991. One Chrome tab
per device, matching landscape CSS viewport and device pixel ratio via CDP.
Tourer, summer, chase for 240 frames then the complete 700-frame flight each time.
All 80 scene runs settled without interruption. Run modes A B C D E E D C B A:

- A default flight display, FPS off. Dev mode forces it on and adds extra diagnostics.
- B same with FPS on, published every frame.
- C same with FPS published at most every 250 ms. Frame time still sampled every frame.
- D B with display:none on .osd. Components and status updates still ran.
- E D with the App.vue status copy and instrument updates skipped. Other UI,
  input, simulation and rendering continued. Never ship this bypass.

Complete flight FPS, both passes in time order. Dimensions are render pixels.

| Target | A | B | C | D | E |
| --- | --- | --- | --- | --- | --- |
| PC High 1600 × 900 | 59.8/60 | 60/60 | 60/60 | 60/60 | 60/59.5 |
| Samsung High 3198 × 1440 | 44.9/30.6 | 43.4/35.6 | 42.8/39.8 | 42.4/41.6 | 41.8/41.8 |
| KPad Medium 1000 × 600 | 21.4/21.5 | 20.9/21.0 | 21.1/21.2 | 21.6/21.6 | 21.5/21.6 |
| Blackview Low 720 × 360 | 29.0/30.3 | 29.6/29.9 | 28.7/29.9 | 30.1/30.3 | 30.7/30.5 |

Default OSD overhead was small on KPad flight. Chase with the counter visible
was around 37 FPS versus 38–40 by default. Samsung drift swamps the comparison.
The PC was refresh capped. These parked-aircraft camera tests do not cover a busy
drone HUD, radio video or every touch control. Prioritize vegetation in woods.

**Counter.** A MutationObserver on .osd .perf counted text changes including
settling. B to C over the two flight runs combined: KPad 1443 to 239, Blackview
1278 to 176, Samsung 1124 to 128, PC 681 to 42. Keep the slower publication for
readability and fewer DOM writes. No reliable game FPS boost. This targets changing
digits and cannot establish the cause of any whole-overlay flashing during load.
With the actual change and FPS enabled in a test profile, startup through chase
produced 36 text changes on KPad and 16 on PC. The final readings matched the
steady frame rates. Vue can flush later than publication, so individual DOM updates
can be closer than 250 ms. Screenshots checked on both. Local evidence: apps/web/.perf/osd-{pc,s,k,bv}.txt, profiles/* and osd-trial.patch.
The temporary patch targets 259a991, a bench server on port 4318 and the three
tested device layouts. Apply only in a disposable checkout, start pnpm bench --serve
and use pnpm prof flight --capture --preset PRESET with --android SERIAL for mobile.
The patch replaces normal profiling for that experiment and must stay out of main.

### Per-sprig bounds and map regeneration (2026-12-16)

The KPad Medium woods probes on 976c3fd saved 48.00 and 39.13 ms per synchronized
draw with treeClusters hidden. Removing treeBillboards instead saved 35.72 and
14.43 ms. Blackview Low has no clusters and saved 43.51 and 37.90 ms with
treeBillboards hidden. These are diagnostic layers, not additive or FPS predictions.

Replace the common 208 × 208 crop with the four nonempty alpha rectangles plus
eight texels on each side, in PNG order. The current rectangles were measured
directly from the shipped PNG. The Blender exporter now calculates them for future
builds. No place, texture, glTF or collision data regenerated here. Match the UV
rectangle to each card's rotated corner axes once during load. Projected area falls
by 27.2%, 23.4%, 32.8% and 13.6% respectively. Minimum margin measured across
all nonzero alpha pixels was 7.987 texels after metadata rounding.

**Fixed data comparison.** Preserve both build directories until every phone
finishes. Record the tree file hash, counts and draw statistics before rebasing.
Here both snapshots used Marshfield trees.bin SHA-256 starting F5668EA8AC42,
13,277 trees, sprigs.png Git blob 2645ec52. Desktop command:

```sh
pnpm bench --against 976c3fd --preset medium,high --only woods,housesInWoods,flight --runs 2 --throttle 1
```

All six paired pictures differed by 0.00% as reported. Draws and triangle counts
matched. Desktop timings were mixed. High woods synchronized draw 12.07 to 11.54 ms,
High housesInWoods 7.90 to 8.28. Medium woods 10.41 to 10.43. No desktop speed claim.
Mobile used those two builds on dedicated loopback ports under USB reverse, with
device-sized CDP viewports. KPad Medium 1000 × 600, FPS in execution order:

| Scene | Original | Crop | Crop | Original |
| --- | ---: | ---: | ---: | ---: |
| Woods | 9.2 | 9.9 | 9.9 | 9.2 |
| Houses in woods | 16.7 | 18.0 | 18.0 | 16.8 |
| Flight | 21.5 | 22.0 | 22.0 | 21.3 |

Woods held 282 draws and 378.7k triangles. p95 interval fell from 198–199 to
183–184 ms. Blackview Low woods control 17.2, 17.1, 17.2, 17.0 FPS. Samsung
High had a blank canvas after navigating between builds in a reused tab. Aborted
that pass. Fresh tabs worked, but thermal status rose to 1 and both builds slowed
substantially. No reliable Samsung gain estimate. Local logs fol-*, rect-*,
one-*, sprig-rect.txt and sprigs-full.txt under apps/web/.perf.

**After rebase.** ec993c4 introduced FLTE trees.bin (DC2469CB2F69), still
13,277 records. New seed/placement data changed workload. KPad woods now drew
300 calls and 426.5k triangles. Do not combine the two datasets. Removed the old
scale field and fallback before final validation. All 27 bench cases passed and
pictures were reviewed. Fullscreen Chrome results on this build (local *FullTree*
reports, chase / woods / housesInWoods / flight FPS, time-limited routes):

- KPad Medium 1000 × 600: 35.9 / 9.6 / 17.1 / 19.9.
- Blackview Low 720 × 360: 25.0 / 16.8 / 27.0 / 25.3.
- Samsung High 3198 × 1440: 59.4 / 20.6 / 43.4 / 37.4.

All twelve settled with zero reported errors or interruptions. Verified physical
landscape screens over ADB. Next measure the remaining crossed billboard cost on
Low and Medium before adding geometry.

### Texture cost on older devices (16 December 2026)

On 9778271, a temporary pnpm prof probe ran chase, woods and flight in that order
per column, in one tab per device. These are **woods FPS** with browser bars visible
on Android, even though the page reported fullscreen. Compare within rows only.

| Device and buffer | Original | Tree AF 1x | Ground AF 1x | Half detail | Flat ground | Restored |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Blackview Low 674×280 | 21.2 | — | — | 21.2 | 21.2 | 21.0 |
| KPad Medium 1000×432 | 11.8 | 11.8 | 11.7 | 11.7 | 11.8 | 11.7 |
| S21 Ultra High 3018×930 | 32.3 | 31.1 | 29.7 | 30.6 | 29.2 | 26.4 |
| PC High 1600×900 | 60.0 | 60.0 | 60.0 | 60.0 | 57.6 | 60.0 |

To repeat, change one setting per pass after loading. Restore defaults between passes.
Set Babylon anisotropy to 1 on trees (normally 4) or pilot/near/far.jpg (normally 8).
Blackview exposed no EXT_texture_filter_anisotropic. For half detail set WebGL2
TEXTURE_BASE_LEVEL to 1 on both groups of mipmapped textures. For flat ground set
only those photos to mip 11. Check getTexParameter and getError after each scene.
Local artifacts are .perf/texture-probe.patch and .perf/profiles/17974679* under apps/web.

These probes retain allocations and shader samples. They test the cost of accessing
fine detail, not removing texture reads. No persuasive gain in chase or flight either.
Blackview chase rose from 26.7 to 29.6 even with original settings restored. Samsung
drift exceeded any apparent benefit and desktop was mostly refresh limited. Keep
visible detail. Next isolate overlapping foliage fragments with fixed camera, coverage
and resolution before changing materials.

A separate loading issue showed up in the texture inventory. The planter constructed
every level, then discarded unused meshes and materials while textures stayed cached.
Low now skips trees.glb, bark.jpg, bark-normal.jpg, sprigs.png and crowns.png
(3,322,523 source bytes). Medium skips crowns.png (1,926,685 bytes). High and the
tree viewer keep all levels. These are cold asset sizes before transport compression.

Fullscreen Chrome on d092194, verified by ADB screenshots. Compare with FullTree
above. All 12 scenes settled without interruptions or reported errors. Estimates use
the benchmark's internal texture cache, not an OS measurement of resident GPU memory.

| Device | Estimated MiB before → after | Chase | Woods | Houses in woods | Flight |
| --- | ---: | ---: | ---: | ---: | ---: |
| Blackview Low 720×360 | 150.7 → 128.7 | 25.8 | 16.6 | 27.0 | 25.8 |
| KPad Medium 1000×600 | 156.7 → 146.7 | 36.2 | 9.6 | 17.1 | 19.7 |
| S21 Ultra High 3198×1440 | 279.5 → 279.5 | 59.7 | 21.3 | 44.8 | 40.8 |

Treat this as a memory and asset saving. One pass per device cannot establish a
frame rate or startup time improvement. Local reports are named *TexCheck*.

Desktop pnpm bench passed all 27 scenes. Pictures reviewed. Low and Medium had
unchanged draws and triangles throughout, with texture estimates down to 128.7 and
146.6 MiB. High stayed at 279.3 MiB. Compared with the prior local run, High ground
had one fewer draw and 1.4k fewer triangles. Leave the High baseline unchanged.

After rebasing onto 476fe3a, rerunning woods and housesInWoods on all tiers flagged
Medium woods against the older budget (287 draws, 387.2k triangles). Both 476fe3a
and 8fc3af6 measured 293 draws and 396.5k triangles with 0.00% picture difference.
Leave geometry budgets untouched pending review of the scenery change. A one-run
CPU slowdown did not repeat beyond normal variation. Five alternating runs per build
(woods, Medium, throttle 1, 240 frames) gave median CPU 4.8 → 4.9 ms, p95 6.2 → 6.2,
work 11.62 → 11.79 ms and textures 156.6 → 146.6 MiB. The tool also flagged
152 → 155.3 KB/frame allocated. Cause unverified, recheck before attributing it
to loading. Windows retained temporary worktree files, so the repeat used the
existing builds with the same comparison loop (local .perf/bench-repeat.ts).

### Foliage trials for the Blender work (16 December 2026)

06c1246, regenerated Marshfield, Tourer summer. Temporary production-mode bench
builds, no streamed world. A fresh page per pass, chase for setup, then woods and
housesInWoods in order. Android used USB Chrome in physical landscape with bars
visible. Compare only within a device, tier and run series. These are stationary
views, not transition quality or streaming tests. The unmodified renderer passed all
27 desktop benchmark scenes. Screenshots reviewed.

- **Fit** used the same 30 billboard views as the rectangular control. For each
  256 px colour cell, intersect the existing crop with four diagonal half-planes
  enclosing alpha > 0.3, allowing six units in x ± y for margins. Interpolate UVs
  and normals as before. Across all cells, summed planar area fell 20.8%, while
  triangles rose from 2 to 6 per card. Low takes only alternating views. This is
  neither a measurement of shaded pixels nor a test of the near sprig geometry.
- **Tint** replaced the billboard cover lookup with tint on the whole card. This
  includes branches, an intentional visual compromise to isolate one texture read.
- **50 m** kept the existing 15% fade. On Low the current multi-angle impostors
  take over at 50 instead of 200 m. On Medium the crossed cards take over from 3D
  trees at 50 instead of 100 m. Each changes one boundary, keeping tree placement.
- All variants including controls traced the same atlas at load time. Exclude
  startup timings. Local reproduction files under apps/web/.perf are fol-all.patch
  (temporary vegetation and prof changes), cards-*.txt, ring*.txt and the profile
  folders named in those logs. On the base revision, build with Vite --mode bench,
  preview on loopback port 5385 and run pnpm prof flight --capture --preset low
  with optional --android SERIAL. Set MODES to the comma-separated order below.
  The probe takes over the capture path and uses woods,housesInWoods by default.

KPad Medium 1000×432, FPS in pass order. First series used
`base,fit,tint,tint,fit,base`. Both fitted runs lost FPS among houses while adding
55.2k triangles (193.4k → 248.6k). Both tint runs gained about 3% there. PC Low
1600×900 and Samsung Low 805×248 were essentially capped at 60 in both views.

| View | Base | Fit | Tint | Tint | Fit | Base |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Woods | 11.6 | 11.7 | 11.8 | 11.8 | 11.7 | 11.5 |
| Houses in woods | 39.8 | 38.5 | 40.9 | 41.2 | 37.9 | 39.6 |

Second series on KPad Medium, `base,ring,ring,base`. Woods FPS was 11.6 / 12.2 /
12.1 / 11.6. The p95 frame interval worsened from 92.4 and 92.6 ms to 112.6
and 136 ms. Houses in woods went 40.0 / 41.5 / 41.5 / 39.9. Do not shorten
the near range on that evidence.

KPad Low 1000×432, `base,fit,tint,ring,ring,tint,fit,base`. Each pair below
lists the earlier and later pass. All KPad scenes settled with no errors or
interruptions. The same camera can submit different tiles at other aspect ratios.

| Woods | FPS | p95 interval (ms) | Draws | k triangles |
| --- | --- | --- | ---: | ---: |
| Base | 22.0 / 21.8 | 76.5 / 79.3 | 146 | 149.3 |
| Fit | 22.5 / 22.5 | 75.4 / 72.8 | 146 | 162.2 |
| Tint | 23.0 / 23.0 | 71.9 / 71.4 | 146 | 149.3 |
| 50 m | 22.5 / 22.5 | 73.1 / 73.0 | 145 | 149.3 |

Houses in woods held 40.0–40.1 FPS throughout, even when earlier impostors cut
draws from 89 to 67. Desktop Low pictures showed a different distant canopy at
50 m. Check motion, shadows and transitions before considering any such change.

Blackview Low 674×280, same eight passes as KPad Low after the device was
unlocked. All 16 scenes settled without errors or interruptions (ringbv-low.txt).

| Variant | Woods FPS | Woods p95 interval (ms) | Houses in woods FPS |
| --- | --- | --- | --- |
| Base | 21.0 / 20.7 | 70.7 / 81.6 | 29.0 / 29.2 |
| Fit | 20.5 / 21.6 | 77.4 / 67.9 | 29.7 / 28.9 |
| Tint | 21.3 / 21.4 | 73.8 / 73.8 | 29.2 / 28.5 |
| 50 m | 17.6 / 17.8 | 112.5 / 103.8 | 30.4 / 30.1 |

Keep the Low 200 m transition. The 50 m variant lost about 15% in woods on
Blackview despite one fewer draw. It cut draws from 90 to 68 among houses.
The fitted cards had mixed results. Whole-card tint gained little on this device.

**Instance uploads.** With UPLOADS=1, MODES=base and VIEWS=woods,flight on PC
Low, recorded WebGL bufferData and bufferSubData after chase setup. Matched
ARRAY_BUFFER bindings to world0 on thin-instanced trees. Of 1,437 calls across
240 + 700 frames, zero wrote ARRAY_BUFFER, including all 599 tracked buffers
(local cardmat.txt). This excludes setup and streaming. tiles.ts sets static
matrices per tile. The engine's mat4 uniform cache described above is separate.

**Blender handoff, in priority order.**

1. Preserve separate colour, cutout alpha and leaf mask in source. Try baking
   summer colour into one sample for a diagnostic, retaining the ordinary shader
   for other seasons. Compare against varied per-tree tints before accepting any
   loss of variation. Alpha already controls coverage. Do not overwrite it.
2. Supply the rectangular version plus optional silhouette coordinates per view.
   Compare the same tree at the same placements. Measure sprigs independently.
   Do not impose a triangle ceiling from this atlas or commit to hand tracing.
3. Keep variants in a shared atlas. Test a per-instance UV index with the same
   mesh and material, checking tile counts, mip bleed and shadows. Test KTX2
   separately for transfer, transcode time, GPU format and alpha quality.
4. Defer wind and seasonal animation until static assets have a baseline.
   Repeat in fullscreen on both older devices before changing presets. None of the
   diagnostic variants shipped.

### Remaining experiments

1. Filtering invisible trees alone has limited potential in woods. After deferring training,
   `pnpm prof woods --preset low --top 150` found only 7 enabled but invisible tree meshes
   among 309 candidates, and Medium had 19 of 584. `field.ts` already caches the list and
   excludes disabled distant tiles. Before adding a spatial index, measure candidate rebuilds
   during movement. Preserve both aircraft and camera ranges.
2. `distanceFade.ts` already rejects out-of-range trees in the vertex shader. Test skipping
   whole tiles inside the inner cutoff only when every tree is safely outside the fade band.
   Check the radio viewpoint, shadows and transition boundaries. Count saved vertices and
   additional CPU work. Smaller tiles can also add draws.
3. In woods, compare opaque and foliage draw order. See the foliage trials above
   before repeating silhouette or shader tests on the same atlas.

Keep resolution, density, draw distance, shadows and assets fixed. Compare pictures and
frame times against the parent with the same timers. Check moving flight and the woods,
then all presets. The benchmark omits world tiles.

## Loading

Slow on every phone, and worst when the game starts. What is known (2026-12-15):

| Time until the first scene is whole, s | Low | Medium | High |
|---|---|---|---|
| S25 Ultra | 3-4 | 4-6 | 4-6 |
| S21 Ultra | 6-8 | 13-17 | 13-18 |
| HP laptops | 5-6 | 8 | 9 |
| Budget phone, Chrome | 34-35 | 55-58 | 88-92 before the scenery was built once |

On the budget phone the game itself is up after 20 s; the rest is the scenery.
- **It is the device, not the network.** The trees' picture (`billboards.png`, 2.7 MB) takes 3 s on
  Low and 17 s on Medium on the same phone and Wi-Fi: its answer waits for a busy script.
- **The script can do one thing at a time.** Building the scenery holds it for seconds (9 s in one
  go on Medium, below), and everything else waits: the menu, the aircraft, the taps.

So the order matters (`startScene` and `menuLoading` in `App.vue`):
1. The start menu's aircraft, alone. It loads under the welcome and the mode screen, and the menu
   keeps every aircraft it has loaded (`turntable.ts`): choosing a map does not load it again.
2. Once the player has picked no other for 2 s, or taps Fly: the 3D view, with the model of the
   aircraft in the menu (`prepareModel` in `scene.ts`), then the scenery.
3. Fly on the map already built keeps it. Until 2026-12-15 it was all built again.

`pnpm bench --menu` measures it: seconds on a desktop with the CPU 4× slower, 2026-12-15. The
drone is picked as soon as the first aircraft shows, and Fly tapped 5 s later.

| | Low before | Low | Medium before | Medium |
|---|---|---|---|---|
| The first aircraft shows | 9.7 | 1.9 | 19.1 | 1.9 |
| Another one picked shows | 0.6 | 0.6 | 0.5 | 0.6 |
| From Fly until the menu closes | 3.6 | 4.6 | 4.1 | 13.7 |
| From Fly until the model shows | 5.8 | 3.8 | 15.9 | 11.9 |

From Fly, it now waits for what is left of the scenery, in the menu; a player who looks longer
waits less. Before, the menu closed sooner, onto a view that then stood still.

**The trees held the script longest** (found 2026-12-17 with the CPU 4× slower: one task of 12 s,
which froze the menu while its aircraft loaded). 9 s of it was `Mesh.clone`, which walks every
property there is for each of thousands of tiles: never clone a mesh by the hundred, make a new one
on a copy of the geometry (`tiles.ts`). Now 3 s in all, and in pieces of 8 ms (`plantTrees`). From
the welcome's end to the first aircraft: 14 s before, 2 s now. Left: one task of 2 s, the
map's ground and buildings (`buildField`).

The preview (`preview.ts`) and the flight (`scene.ts`) are two engines with a WebGL context each, so
a model is still parsed and compiled twice.

On players' devices: `pnpm stats`, "Aircraft models by device", from the `model_load` events (which
`?debug=1` also writes to the console). Before this, the budget phone's median was 8 s in the
menu and 24 s in flight, 69 at worst. Since, a flight model's time is mostly spent while
the player is in the menu. The scenery: `pnpm bench --results --details`.

## From players

`pnpm stats`: frame rates by device and preset, from the `performance` telemetry events (README
of `apps/server`).
