# f-light simulator

RC and cockpit flight simulator. Web first, then WebXR, then Android/iOS (Capacitor) and desktop/Steam.
Stack: Vite, Vue 3, TypeScript, Babylon.js; backend on Cloudflare Workers + D1 (Hono).
pnpm workspace: `apps/web` (the game), `apps/server` (API), `packages/core` (shared), `apps/tools/*`.

## Read first, and only what your task needs
- This week's plan, docs/todo/WEEK-2026-12-21.md: read your own section first (your lane, the folders
  you own, and the "Now" lines of the others).
- docs/TODO.md: a short index. Open only your area's file in `docs/todo/` (bugs, flight,
  controllers, trees, aircraft, maps, screen, accounts, online, platforms, design, geodata).
- docs/DECISIONS.md: decisions to keep to; read your area's section before building nearby code.
- Working in `apps/server`, `packages/core` or `apps/tools/geodata`: read its own AGENTS.md.
- Long design docs (TRAINING, CONTROLLERS, CONTROLLER_DB, CONTROLLER_LAYOUTS, RACING, MODELS, TREES,
  PERFORMANCE, FLIGHT_MODEL, ACCOUNTS, PLATFORMS) open with a "For agents" block: read it, then only
  the section named. Editing, releasing and packaging content: docs/CONTENT_RELEASES.md. The
  ground's shape: docs/TERRAIN.md.
- docs/ARCHITECTURE.md: layout and seams, when a change crosses packages.
- Don't read docs/others/ (DONE.md, the done log) unless asked about history.

## Tools
Use these rather than one-off scripts (all: docs/TOOLS.md; options: `--help`). `pnpm check`: types and
tests. `pnpm ship`: pull, check, push. `pnpm shot`: a picture of the game. `pnpm storyboard`: pictures of
a lesson or VR step by step, kept for Frank to look at. `pnpm bench`, `pnpm prof`:
performance; `pnpm bench --history`: what every copy and device measured, by commit.
`pnpm stats`: telemetry. When adding or changing a root `package.json` script or its
CLI options, update `dev-dashboard.json` so the developer dashboard shows accurate descriptions and parameters.
Before starting a dev, preview, API, or tool server yourself, ping `http://127.0.0.1:5190/dashboard-api/health` (`curl -skL`: it may be on https);
if the developer dashboard is running, inspect and start/restart/stop services through its HTTP API
(`node_modules/web-dev-dashboard/API.md`) instead of launching duplicate servers.
USB phones and headsets are shared by every agent: `pnpm devices lock SERIAL --why "..."` before
driving one (pages, taps, VR, profiling), `pnpm devices unlock SERIAL` when done; respect a lock
held by someone else (`pnpm devices status`). The lock turns a phone to landscape and unlocking puts
it back; to give its page a size, use `phoneView` (`apps/web/e2e/game.ts`), never a fixed wide size,
which leaves the screen half painted.
After each run, close the tabs and pages you opened on a device, also when the run failed: one left
open skews the next run. On the Blackview, the kPad and the S21 you may also close old tabs you find.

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
- New objects to draw: few materials, copies as thin instances, many tiles as a batch
  (docs/ARCHITECTURE.md, Performance, has the table).
- Before a big change to what is drawn or to the scenery, take a baseline, above all where nobody
  measures regularly, such as Boston (docs/PERFORMANCE.md, "A baseline before a big change").
- After changing what is drawn (`apps/web/src/render`, maps, models, Babylon): `pnpm bench`, and
  look at its pictures (docs/PERFORMANCE.md).

## Git workflow
- Other agents work at the same time in other copies of the repo, on the same branch.
- Before starting any task, run `git status` and `git pull --rebase` so you work on the latest
  pushed copy.
- Commit each requested change in small, separate commits (one concern each), for review.
- Every agent adds Git trailers to each commit identifying its interface and model, for example
  `Agent-Interface: Codex desktop` and `Agent-Model: GPT-6` on separate lines. Use `unknown`
  for any detail the interface does not expose.
- Commit review corrections separately from the original work. Add `Review-Of: <commit>`
  to identify the change under review. For a confirmed defect, add `Fixes: <commit>` pointing
  to the commit that introduced it, even when that was a review correction. Omit `Fixes`
  for improvements or when the cause is uncertain.
- After making corrections, reviewers run `pnpm check --full` on the final revision before
  approving or merging, or use `pnpm ship --full` when pushing. A review edit to the OSD
  broke the core type check (`16cd817`) after the original implementation.
- Push after each finished task, with `pnpm ship`: it pulls with rebase, runs `pnpm check` and
  pushes. If the pull conflicts, fix that, then run it again.
- When you finish a to-do item, move it in the same commit from its `docs/todo/` file to the
  current month's file in `docs/others/done/`.
