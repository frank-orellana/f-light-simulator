# Sharp area trial, Marshfield, 2026-12-19

**In progress.** Rings remain the default. The tile trial has an editor, size estimate,
builder and game loader. Quest, phone frame pacing and the migration to a single
manifest area list are still open. See [the geodata checklist](../../../../docs/todo/geodata.md).

## Selected zooms and optional intermediate photos

The default packs only selected photo levels; **Include intermediate zoom levels** (Areas or Build)
adds all parents through z9 for distant offline views. Same three Marshfield squares and offline
source cache for each build:

| Rebuild | Unique photos | Place bytes |
|---|---:|---:|
| Selected zooms, manual full resolution | 98 | 6,141,678 |
| All zooms, manual full resolution | 143 | 7,851,913 |
| Selected zooms at the High starter resolution targets | 98 | 4,964,271 |

Dropping four z15 tiles fully covered by finer photos and 41 unselected parents saved 1.71 MB.
The last row uses targets of 5000/2048, 2000/2048 and 600/2048 m per pixel (tiles 373, 466 and
388 px wide); real starter shapes depend on runways and spots. A Medium ground and flight trace
without shared imagery requested 97 unique bundled photos with the option off, 142 with it on.
Without the intermediate photos an offline view of distant terrain can lose detail. The Medium
benchmark matched its baseline; phone and Quest checks are open for this revision.

## Why the package grew

These are file bytes in the place index, including the manifest. Actual network traffic
depends on camera position, client caching and which shared files are already present.
The two modes cover the same squares, but encode different amounts of imagery.

| Marshfield files | Rings | First tile build | After local terrain reuse |
|---|---:|---:|---:|
| Photos | 1,930,450 | 5,478,290 | 5,478,290 |
| Local terrain, trees, buildings and water | 2,161,569 | 2,161,569 | 2,161,569 |
| World terrain tiles | 0 | 1,809,219 | 177,256 |
| Manifest and credits | 11,270 | 46,112 | 37,289 |
| **Total** | **4,103,289** | **9,495,190** | **7,854,404** |

- Three cropped 2048 × 2048 JPEGs hold 12.6 million pixels; the tile build stored 143 whole
  512 × 512 JPEGs, 37.5 million: tiles straddle each square's edges, and each zoom encodes the
  same ground again. The 41 tiles beyond the requested z15, z16 and z18 (z9–14, z17) added
  1.52 MB (now opt-in, above).
- The game and the builder skip world terrain tiles wholly inside the local `terrain.bin`
  (±7,168 m): 53 of 61, 1.63 MB. The eight edge tiles remain.
- Keep the airport metadata identical when comparing sizes (an offline build omits frequencies
  and navaids).

## How to compare

Use the same Marshfield build for both packages. Work in a separate output directory
with a copy of the place and an isolated `F_LIGHT_PLACE_SETTINGS` folder. Keep the
MassGIS 2025 source and High tier. The reference uses ring half sides 2,500, 1,000
and 300 m. For the tile build set `sharpAreas` to these three bundled squares in
metres east and north and rebuild with `--only=ground`. Leave the local terrain intact.

| Zoom | Centre | Half side |
|---|---|---:|
| 15 | (0, 0) | 2,500 m |
| 16 | (0, 0) | 1,000 m |
| 18 | (−168, −114) | 300 m |

Use the same bench build and replace only its served `places/marshfield/` package
between runs. Verify the manifest and the requested tile paths. The desktop runner
blocks `/tiles/`, `/places-dev/` and `/api/` in `e2e/game.ts`. It allows
`/places/marshfield/tiles/`. An earlier control copied terrain to the blocked
shared path, so it could not isolate the draw cost.

For hardware, check `pnpm devices status`, lock one free serial before driving it,
and unlock it afterwards. Follow [the device benchmark](../../../../docs/PERFORMANCE.md#on-a-phone-or-a-headset).
Record viewport, preset, interruptions and settled state. Verify screenshots. Compare
the same scene on the same device and alternate run order before drawing timing conclusions.

## Measurements

### Matched runs after local terrain reuse

Desktop: RTX 2060, Medium, 1600 × 900, 4× CPU throttling, Tourer, summer. Phone: BV4900 Pro, Chrome
in a 360 × 594 tab on Low, Tourer, summer (the result holds only for that window and preset). Each
pair ran 240 ground and 700 flight frames per package. Textures drop with tiles because of the three
1024² camera windows and selective tile loading.

| Scene | Draws, rings → tiles | Triangles, thousands | Estimated textures, MB |
|---|---:|---:|---:|
| Desktop ground | 281 → 285 | 204.4 → 208.4 | 146.6 → 109.3 |
| Desktop flight | 167 → 169 | 163.7 → 165.7 | 146.6 → 109.3 |
| Phone ground | 63 → 65 | 68.8 → 70.8 | 128.7 → 91.4 |
| Phone flight | 51 → 53 | 73.3 → 75.3 | 128.7 → 91.4 |

Timing in ms. Each cell lists rings → tiles regardless of run order.

| Scene | First package tested | Median CPU | Median frame interval | p95 frame interval |
|---|---|---:|---:|---:|
| Desktop ground | Rings | 22.5 → 22.6 | 25.1 → 24.8 | 38.9 → 32.4 |
| Desktop flight | Rings | 18.4 → 19.1 | 20.6 → 21.7 | 31.2 → 33.6 |
| Desktop ground | Tiles | 22.6 → 23.4 | 24.8 → 25.9 | 34.7 → 40.4 |
| Desktop flight | Tiles | 19.0 → 19.6 | 21.4 → 22.0 | 31.8 → 33.9 |
| Phone ground | Tiles | 20.6 → 21.1 | 24.0 → 24.5 | 40.7 → 41.9 |
| Phone flight | Tiles | 14.6 → 14.9 | 17.7 → 18.3 | 22.8 → 27.0 |
| Phone ground | Rings | 20.0 → 21.7 | 23.5 → 25.7 | 38.5 → 41.2 |
| Phone flight | Rings | 14.2 → 15.1 | 17.6 → 18.3 | 22.0 → 27.0 |

Desktop median flight intervals rose 0.6–1.1 ms; the ground difference changed sign with the
run order. The phone saved 37.3 MB of textures; its median flight interval rose 0.6–0.7 ms and its
p95 4.2–5.0 ms. Profile those slow frames before widening the rollout.

### What adds draws

The eight edge terrain tiles: with the `tiles/terrain/` entries filtered out of the served
manifest's `files` (in memory; `terrain.bin` and every photo kept), draws and triangles returned
to the rings' numbers. Removing them also changes distant ground coverage, so the builder keeps
them.

## In progress

- Repeat on Quest, separately from phone and desktop.
- Profile phone flight with the same control to separate geometry cost from photo
  decoding and camera window updates. Check full-screen landscape separately.
- Compare the High starter resolution targets and manual zooms on device, including
  distant views with shared world photos available and offline.
