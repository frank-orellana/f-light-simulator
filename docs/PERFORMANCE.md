# Measuring performance

The rules for fast code are in ARCHITECTURE.md, "Performance". This is how to measure, and how
to keep a change from making the game slower without anyone noticing.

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
| `pnpm bench --results` | Shows what those devices measured, and the stutters noted while playing |
| `pnpm prof flight` | When a scene costs more: which functions, garbage, textures and meshes |

Options: `--preset high`, `--only flight,ground`, `--aircraft tourer`, `--season winter` (a lower
sun, so longer shadows), `--throttle 4` (the CPU slowed this many times), `--runs 3` (of each
build, with `--against`), `--size 360x594`. `--software` draws with the processor: `work` then
shows what pixels cost, as on a phone with a slow GPU (with `--throttle 1`).

**What fails it** is only what comes out the same on every computer: draw calls (median, and the
most in one frame), triangles, shadow maps redrawn and texture memory. **Times** depend on the
computer and on what else it is doing, so they are shown, not checked; to compare them, use
`--against`. There a `*` marks a difference larger than the runs of one build have among
themselves. Commits from before the benchmark can't be compared.

The scenes are in `apps/web/src/dev/bench.ts`: the game's views with the aircraft parked, the
densest houses and woods of Marshfield, and a flight over both by the same steps each time.
The world's tiles are left out, as not every copy of the repo has them. The cameras are placed
by the sun: **looking into the sun, shadows fall towards the camera; with the sun behind it
they hide behind what casts them.** To check shadows, look at the pictures of `houses`,
`housesInWoods` and `overview` (into the sun), not only at `sunBehind`.

Pictures and the last numbers are in `apps/web/.perf` (not in git).

Columns: `cpu` is script for a whole frame, of which `sim` the simulation, `scenery` choosing
and loading what is near, `culling` Babylon finding what the last camera sees. `KB/frame` is
new objects: the browser stops the game now and then to clear them, which shows as a stutter,
most of all in VR.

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
  went off anyway. Each preset is saved as soon as it is done; if the browser closed the page,
  open it again and tap Continue. The player's own settings are not touched.
  `/b?presets=low&runs=window&scenes=woods,ground` does less, and `?bench=1` works with `pnpm dev`.

  | Column | What it says |
  |---|---|
  | `fps`, `ms p95`, `ms max` | What the player sees; never faster than the screen |
  | `work` | ms a frame, script and GPU one after the other, without waiting for the screen: what is to spare when `fps` is at the screen's cap |
  | `script` | Of `work`, handing the frame over: the processor |
  | `pixels` | Of `work`, what is saved drawing an eighth of the width and height: the GPU filling pixels |
  | `trees`, `buildings`, `ground` | ms less without them (full screen only); `?`: too little to tell from the device's own ups and downs |

  The files in `apps/web/.perf` have more: every frame's times, the browser and GPU's details,
  texture formats, memory. Small differences (1 ms or so) are noise.
- **Stutters while playing** (`pnpm dev` only): frames of over 20 ms that also took twice the
  usual time go to `apps/web/.perf/hitches.jsonl` (`pnpm bench --results` sums them up), with the view, the place, what the script did
  and whether shaders, meshes or textures were made just then. A long frame with a low `cpu` and
  nothing made was the GPU, the garbage collector or the device itself.
- **On screen** (`pnpm dev` only): under the frame rate, the script's and GPU's time, draw calls
  and triangles.

### Measured so far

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
- The Quest 3 has not run since the first round.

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
1. The start menu's aircraft, alone.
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
waits less. Before, the menu closed sooner, onto a view that then stood still. Left to do: the
scenery in pieces (TODO.md).

The preview (`preview.ts`) and the flight (`scene.ts`) are two engines with a WebGL context each, so
a model is still parsed and compiled twice.

On players' devices: `pnpm stats`, "Aircraft models by device", from the `model_load` events (which
`?debug=1` also writes to the console). Before this, the budget phone's median was 8 s in the
menu and 24 s in flight, 69 at worst. Since, a flight model's time is mostly spent while
the player is in the menu. The scenery: `pnpm bench --results --details`.

## From players

`pnpm stats`: frame rates by device and preset, from the `performance` telemetry events (README
of `apps/server`).
