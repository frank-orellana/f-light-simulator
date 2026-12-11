# Menu and welcome design

Live design (source of truth): https://claude.ai/artifact/W4BriBrXiS4UVtzbdSXTFp

`source/` is a snapshot taken 2026-12-11. It is a reference for building the Vue
screens, not code to import: the files need the design viewer to run.

- `source/Main.dc.html`: mode select, aircraft and map selection, map picker
- `source/Welcome.dc.html`: first-run welcome message
- Other `.dc.html` files: the same two screens at other sizes
- `source/canvas.json`: view sizes and titles

## Decisions
- Flow: mode first, then aircraft and map.
- Landscape: aircraft left, map and assists right. Portrait: stacked, Fly pinned.
- Model turns on its own and by drag. Previous/next previews sit on its sides.
- Compact bars on phones. Small-screen baseline: Blackview BV4900 Pro.
- Fullscreen button from the first screen, hidden where unsupported.
- Welcome: continues after 10 s; stops on touch or when a controller is connected.
- Controller wheel on all sizes; aircraft fly-bys only on large screens, lower corners.

## Open items
- Airplane and helicopter names and specs are placeholders.
- Recommended-radios and controller-setup links are placeholders.
- Settings and calibration screens are not designed.
- "Don't show this again" is not saved.
- iPhone and Quest need their own welcome wording.
- Mode screen could be skipped while only Free flight is available.
- Disclose paid placement next to the radios link if it applies.
- Export screenshots or PDFs from the live design if needed.
