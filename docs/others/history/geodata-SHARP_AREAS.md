# History: apps/tools/geodata/docs/SHARP_AREAS.md

Moved out of apps/tools/geodata/docs/SHARP_AREAS.md on 2026-12-26. Not default reading.

## From "Selected zooms and optional intermediate photos"

The default now packs only selected photo levels. Enable **Include intermediate zoom levels**
in Areas or Build to add all parents through z9 for distant offline views. The comparisons
below used the same three Marshfield squares and offline source cache for each build. Offline
airport metadata differs slightly from the original online run.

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

- Repeat on Quest when available. Another agent held the headset for VR testing during
  this run. Test the headset separately from phone and desktop.
