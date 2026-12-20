# Sharp area trial, Marshfield, 2026-12-19

**In progress.** Rings remain the default. The tile trial has an editor, size estimate,
builder and game loader. Quest, phone frame pacing and the migration to a single
manifest area list are still open. See [the geodata checklist](../../../../docs/todo/geodata.md).

## Selected zooms and optional intermediate photos

The default now packs only selected photo levels. Enable **Include intermediate zoom levels**
in Areas or Build to add all parents through z9 for distant offline views. The comparisons
below used the same three Marshfield squares and offline source cache for each build. Offline
airport metadata differs slightly from the original online run.

| Rebuild | Unique photos | Place bytes |
|---|---:|---:|
| Selected zooms, manual full resolution | 98 | 6,141,678 |
| All zooms, manual full resolution | 143 | 7,851,913 |
| Selected zooms at the High starter resolution targets | 98 | 4,964,271 |

Four z15 tiles were fully covered by finer photos. Removing them and 41 unselected
parents saved 1,710,235 bytes. All retained manual photos and all eight terrain tiles
matched the original file hashes. The last row uses the same shapes with targets of
5000/2048, 2000/2048 and 600/2048 m per pixel, giving tile widths of 373, 466 and
388 pixels. The actual starter shapes depend on runways and spots.

A fresh Medium ground and flight trace without shared imagery requested 97 unique bundled
photos by the end of flight with the option off and 142 with it on. Each URL was requested
once. The earlier 143 requests in the full trial included one repeated z18 URL. Missing
shared tiles now have a separate eviction budget. An offline view of distant terrain can
lose detail without the intermediate photos. The regular Medium ground and flight benchmark
matched its baseline. The phone and Quest performance checks remain open for this revision.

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

- Three tightly cropped 2048 × 2048 JPEGs contain 12.6 million pixels. The tile build
  stores 143 complete 512 × 512 JPEGs, 37.5 million pixels. Tiles straddle the edges
  of each square. Different zooms also encode the same ground at different resolutions.
- Requested levels z15, z16 and z18 account for 102 photos and 3,960,272 bytes.
  The other 41 tiles (z9–14 and z17) add 1,518,018 bytes. They let the camera see a
  coarser image from far away without downloading the fine level. Overlapping areas
  share a tile at the same zoom.
- The first build added 61 terrain tiles alongside the existing 1,733,700-byte
  `terrain.bin`. The game skips tiles wholly inside that local mesh (±7,168 m).
  The builder and estimate now skip the same 53 tiles, saving 1,631,963 bytes of
  elevation and 8,823 bytes of manifest. All 156 retained payload files, including
  every photo, matched the original SHA-256 values. The eight edge tiles remain.
- Keep the airport metadata identical when comparing sizes. A separate offline build
  omitted frequencies and navaids. It measured 7,851,912 bytes and is excluded here.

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

The initial RTX 2060 desktop run used Medium, 1600 × 900, 4× CPU throttling, Tourer,
summer. Rings → first tile build changed ground draws 281 → 285, triangles 204.4k →
208.4k and median CPU 21.0 → 21.8 ms. Flight changed 167 → 169, 163.7k → 165.7k
and 17.9 → 18.8 ms. Texture estimates dropped from 146.6 to 109.3 MB in both scenes.
The smaller texture footprint reflects the three 1024² camera windows and selective
tile loading. Package bytes measure all coverage, including distant levels.

### Matched runs after local terrain reuse

The desktop setup stayed the same. The BV4900 Pro ran Chrome in a 360 × 594 tab on Low,
also Tourer in summer. Each pair ran 240 ground frames and 700 flight frames per package.
The runs settled without interruptions. We inspected screenshots and excluded an earlier
phone run with repeated horizontal images and a viewport change after forcing landscape.
The phone result applies only to this window size and preset.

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

Desktop median flight intervals increased by 0.6–1.1 ms. The ground timing difference
changed sign when the test order changed. Both devices repeated the same draw counts.
The phone used 37.3 MB less estimated texture memory in both orders. Its median flight
interval rose by 0.6–0.7 ms and its p95 rose by 4.2–5.0 ms. Profile the slow frames
before widening the rollout. These two pairs cannot identify their cause.

### What adds draws

The original repeat runs made 140 bundled photo requests and requested all eight terrain
tiles by the end of ground. By the end of flight they had made 143 photo requests.
For a desktop control, filter just the `tiles/terrain/` entries out of the
served manifest's `files` array in memory. Keep `terrain.bin`, all photo tiles and
the same detail areas. The control made 143 photo requests and zero terrain requests.
Ground returned to 281 draws and 204.4k triangles, flight to 167 and 163.7k. Texture
estimates stayed at 109.3 MB. The extra geometry in this comparison comes from the
edge terrain. Removing it also changes distant ground coverage, so the builder keeps it.

## In progress

- Repeat on Quest when available. Another agent held the headset for VR testing during
  this run. Test the headset separately from phone and desktop.
- Profile phone flight with the same control to separate geometry cost from photo
  decoding and camera window updates. Check full-screen landscape separately.
- Compare the High starter resolution targets and manual zooms on device, including
  distant views with shared world photos available and offline.
