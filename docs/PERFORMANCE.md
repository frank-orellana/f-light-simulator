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
build, with `--against`).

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
  2. On the device, on the same Wi-Fi: open it (`http://<the computer>:4318/b`) and keep it on
     screen, about 2 minutes for each of Low, Medium and High. It says when it is done.
  3. On the computer: `pnpm bench --results`.

  The player's own settings are not touched. `?bench=1&preset=high` instead of `/b` runs one
  preset, and it works with `pnpm dev` too. Frame times are only as fine as the browser's clock,
  and `gpu` is a dash where the browser can't tell.
- **Stutters while playing** (`pnpm dev` only): frames of over 20 ms that also took twice the
  usual time go to `apps/web/.perf/hitches.jsonl` (`pnpm bench --results` sums them up), with the view, the place, what the script did
  and whether shaders, meshes or textures were made just then. A long frame with a low `cpu` and
  nothing made was the GPU, the garbage collector or the device itself.
- **On screen** (`pnpm dev` only): under the frame rate, the script's and GPU's time, draw calls
  and triangles.

## From players

`pnpm stats`: frame rates by device and preset, from the `performance` telemetry events (README
of `apps/server`).
