# To do

**This week (2026-12-21 to 27):** [the week plan](todo/WEEK-2026-12-21.md): priorities, and each agent's lane and folders.

**To test:** [docs/todo/to-test/](todo/to-test/README.md): test steps for work not yet tried in a browser or on a device, one file per pull request.

**Frank:** [P5 accounts and deployment checklist](todo/accounts.md#p5-setup-for-frank) · [LLC and launch decisions](todo/accounts.md#account-owner-and-llc)

Features still to build, one file per area: open only the file for your task. Design notes for several of
them are in ARCHITECTURE.md ("Seams for later features"). Ideas marked *(maybe)* may never be
built, but are listed so today's design doesn't rule them out.

Decisions to keep to, and open ones, by area: [DECISIONS.md](DECISIONS.md) ("Decide early").
Finished items: [DONE.md](others/DONE.md); open it only to check history.

Bigger items are split into sub-items that can each be done, reviewed and ticked on their own.
A parent item is done when all its sub-items are. When an item is finished, move it to the
current month's done file in the same commit, so area files hold no `[x]` lines.

### Legend
[ ]: Not started.
[P]: In progress
[X]: Done. Move it to the done file.

## Areas

- [Bugs and checks](todo/bugs.md): known issues, performance findings, device checks
- [Flight](todo/flight.md): flight model, assists, realism, phone as a controller, Marshfield
- [Controllers](todo/controllers.md): controller setup and calibration, real-hardware checks, HOTAS buttons
- [Trees and vegetation](todo/trees.md): the TREES.md steps, tree models, vegetation
- [Aircraft and modes](todo/aircraft.md): aircraft follow-ups, training, race and mission modes, 3D models
- [Maps](todo/maps.md): terrain, shadows, world tiles, new maps, map editor
- [Screen and settings](todo/screen.md): menus, welcome screen, camera views, presets, OSD, sound, VR and goggles
- [Accounts](todo/accounts.md): Frank's LLC and P5 checklists, sign-in, account screen, privacy
- [Online](todo/online.md): multiplayer rooms and modes, feedback, admin app
- [Platforms](todo/platforms.md): features that differ by platform ([PLATFORMS.md](PLATFORMS.md)), Capacitor, Electron desktop, Steam, Quest VR, consoles
- [Design](todo/design.md): open points in the screen designs
- [Geodata](todo/geodata.md): imagery, POI tiers, terrain, airport details, hosting

## Again and again
Not finished once done: write the date of the last time.
- **Benchmark on the real devices** (S25 Ultra, Quest 3, budget phone): every couple of weeks or
  after a large visual change. `pnpm bench --serve`, open the address it prints on each and tap
  Start (10 to 20 minutes), then `pnpm bench --results`; write them in PERFORMANCE.md, Measured so
  far. Last: 2026-12-15 (not the Quest 3).
- **Read the telemetry:** `pnpm stats`, weekly, for new errors and slow devices; `--remote` once
  players are on production. Last: 2026-12-15 (local).
