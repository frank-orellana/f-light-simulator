# Cadet Flight Simulator

RC and cockpit flight simulator. Web first, then WebXR, then Android/iOS (Capacitor) and desktop/Steam.
Stack: Vite, Vue 3, TypeScript, Babylon.js; backend on Cloudflare Workers + D1 (Hono).
pnpm workspace: `apps/web` (the game), `apps/server` (API), `packages/core` (shared), `apps/tools/*`.

## Read first, and only what your task needs
- This week's plan, docs/todo/WEEK-2026-12-28.md: read your own section first (your lane, the folders
  you own, and the "Now" lines of the others).
- docs/TODO.md: a short index. Open only your area's file in `docs/todo/` (bugs, flight,
  controllers, trees, aircraft, maps, screen, accounts, online, platforms, design, geodata).
- docs/DECISIONS.md: decisions to keep to; read your area's section before building nearby code.
- Working in `apps/server`, `packages/core` or `apps/tools/geodata`: read its own AGENTS.md.
- Long design docs (TRAINING, CONTROLLERS, CONTROLLER_SETUP, CONTROLLER_DB, CONTROLLER_LAYOUTS, RACING, MODELS, TREES,
  PERFORMANCE, FLIGHT_MODEL, ACCOUNTS, PLATFORMS, VOICE_COMMANDS) open with a "For agents" block: read it, then only
  the section named. Editing, releasing and packaging content: docs/CONTENT_RELEASES.md. The
  ground's shape: docs/TERRAIN.md.
- Before you build a bridge, landmark, building or new area, or want data for one: docs/SOURCES.md (the shared
  Tiltshift library on D:, the public data behind it, licences and the record to keep).
- docs/ORCHESTRATOR.md: only for the session that runs the other agents on Frank's PC.
- docs/ARCHITECTURE.md: layout and seams, when a change crosses packages.
- Don't read docs/others/ (the done log, and `history/`: old text moved out of the docs) unless
  asked about history.

## Tools
Use these rather than one-off scripts (all: docs/TOOLS.md; options: `--help`). `pnpm check`: lint, types and
tests of what you changed and what uses it (`--full`: of everything). `pnpm ship`: pull, check, push. `pnpm shot`: a picture of the game. `pnpm map-previews`: the maps' pictures in the menu. `pnpm storyboard`: pictures of
a lesson or VR step by step, for Frank. `pnpm lessons <id>`: a lesson's steps in plain words. `pnpm bench`, `pnpm prof`: performance (`pnpm bench --history`:
every copy's and device's results, by commit). `pnpm stats`: telemetry.
`pnpm bug-reports`: what Frank reported from inside the game, with pictures, logs and flights; he names one
by its number (`pnpm bug-reports K7FQ2`), and once it is fixed: `pnpm bug-reports done K7FQ2 --note "..."`.
- Before you commit code: `pnpm tidy` (seconds) removes unused imports and exports and fixes lint errors in
  the files you changed, and lists only what is left; don't look for those by reading. `pnpm check` fails on unused
  files, exports and dependencies (`pnpm knip`; one that only a script or Electron loads goes in knip.json's `entry`).
- Outline a `.ts`, `.vue`, or `.md` file before reading slices: `pnpm outline <file>` (or `pnpm outline <file.md> --section "<heading>"`).
- Find code by its shape, not by reading whole files: `pnpm exec ast-grep run -l ts -p 'PATTERN' DIR`
  (`$X` one node, `$$$` any number; e.g. `-p 'new Vector3($$$)'`). It reads `.ts`, not `.vue`.
- Edit or check translations without opening full locale files: `pnpm i18n` (`find`, `get`, `set`, `check`).
  Locales are split by domain under each app's `src/i18n/locales/{en,es}/`.
- A new command goes into a group where it fits (`scripts/group.ts`: `pnpm places build`, `pnpm smoke android`), not into the root
  `package.json`. Adding or changing a root script, a group or its options: update `dev-dashboard.json` (the
  developer dashboard's descriptions and parameters).
- Before starting a dev, preview, API or tool server, ping `http://127.0.0.1:5190/dashboard-api/health`
  (`curl -skL`: it may be on https); if the developer dashboard runs, start, restart and stop services
  through its HTTP API (`node_modules/web-dev-dashboard/API.md`), never a duplicate server.
- The computer is shared by several agents: open the game in a script of your own only with `launch()` from
  `apps/web/e2e/game.ts` (plain `chromium.launch()` draws it with the processor, 9 cores), and not during a
  `pnpm check --full`. `pnpm load`: what slows the computer (docs/TOOLS.md, "Several agents on one computer").
- Before driving a shared USB phone or headset, follow `docs/TOOLS.md` ("Devices"): lock/unlock, `phoneView`, and close leftover tabs before each round and after the last.

## Rules
- Use pnpm only.
- Make the smallest change that solves the task. If asked a question, answer; don't edit.
- No user-facing string in code: game strings go in every file in `apps/web/src/i18n/locales`;
  tool strings go in every locale under that tool's `src/i18n/locales`.
- `packages/core` stays free of DOM, Vue, Babylon and Cloudflare, and is covered by `pnpm test`.
- Server: only `apps/server/src/index.ts` and `src/d1/` may use Cloudflare APIs, so
  the server can move to Node. Plain SQL in `migrations/`. Never store IP addresses.
- Axes: x right, y up, z forward. SI units. Fixed 240 Hz step.
- Never hard-code a gamepad layout.
- Until launch, keep one version of each file format: change it everywhere and rebuild the files,
  with no old version or fallback beside it (docs/DECISIONS.md, Maps and content).
- Performance is key. When something is slow, look for bugs and for better architecture or code
  first; make the game look worse only as a last resort (docs/DECISIONS.md, Rendering and performance).
- Trees: only work that serves any tree we may ever have; nothing for one set, today's or Blender's
  (docs/DECISIONS.md, Rendering and performance).
- New objects to draw: few materials, copies as thin instances, many tiles as a batch
  (docs/ARCHITECTURE.md, Performance, has the table).
- Before a big change to what is drawn or to the scenery, take a baseline, above all where nobody
  measures regularly, such as Boston (docs/PERFORMANCE.md, "A baseline before a big change").
- After changing what is drawn (`apps/web/src/render`, maps, models, Babylon): `pnpm bench`, and
  look at its pictures (docs/PERFORMANCE.md).

## Git workflow
- Other agents work at the same time in other copies of the repo, on the same branch.
- **Hold the copy you work in** (Claude, Codex, Gemini, any agent): `pnpm copies` shows who has each and which are free;
  before you change anything, `pnpm copies lock COPY --by "Codex: what you do" --why "..."` (8 h; `--for 2d`), and
  `pnpm copies unlock COPY --by ...` when your work is pushed. If another holds it, work in a free copy or ask; a worker's copy is
  held by whoever gave it the task. More: docs/TOOLS.md, "Several agents on one computer".
- Before starting any task, run `git status` and `git pull --rebase` so you work on the latest
  pushed copy.
- Commit each requested change in small, separate commits (one concern each), for review.
- Each commit carries Git trailers for the agent's interface and model, on separate lines, e.g.
  `Agent-Interface: Codex desktop` and `Agent-Model: GPT-6` (`unknown` where not exposed).
- Review corrections go in their own commits with `Review-Of: <commit>`; for a confirmed defect add
  `Fixes: <commit>` (the commit that introduced it, even a review correction). No `Fixes` for
  improvements or when the cause is uncertain.
- **Check as much as the change can break, no more** (Frank, 2026-12-31):
  - Always, before each push or merge, review corrections too: `pnpm check` (what changed and what uses it; `pnpm ship` runs it).
    A review edit once broke the core type check (`16cd817`), which this finds.
  - GitHub checks every push to main in full, so don't run `pnpm check --github` on a small branch first. Whoever pushed looks
    at that result, and fixes or reverts a red one before anything else.
  - `pnpm check --github` before the merge only for what breaks much or in other places: shaders and how things are drawn,
    loading and streaming, file formats, the server, dependencies, a change across packages, a big branch. Once, on the final revision.
  - Before a checkpoint, a test build for Frank or a release: the exact commit must be green in full.
  - `pnpm bench`: once, when the work is finished, on the preset and device it concerns most; several devices only when that
    shows a loss, for a change to how all is drawn, or before a release. None for text, menus, docs or tests.
- Push after each finished task with `pnpm ship` (pull with rebase, `pnpm check`, push). If the pull
  conflicts, fix it and run it again.
- When you finish a to-do item, move it in the same commit with `pnpm done move` from its `docs/todo/` file
  to the current week's file (`docs/others/done/YYYY-MM-DD.md`).
- Document what you work out: how to set up a device, use a tool or measure something goes into the docs in the same
  task, as one command where it can be, so the next agent does it at once (Frank, 2026-12-28).
- Keep docs current, not a diary: say how things work now; dated investigations and old plans go to
  `docs/others/history/<doc>.md`.
