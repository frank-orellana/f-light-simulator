# f-light simulator

RC and cockpit flight simulator. Web first, then Android/iOS (Capacitor) and desktop/Steam.
Stack: Vite, Vue 3, TypeScript, Babylon.js; backend on Cloudflare Workers + D1 (Hono).
pnpm workspace: `apps/web` (the game), `apps/server` (API), `packages/core` (shared).
See docs/ARCHITECTURE.md.

## Tools
Use these rather than one-off scripts (all: docs/TOOLS.md; options: `--help`). `pnpm check`: types and
tests. `pnpm ship`: pull, check, push. `pnpm shot`: a picture of the game. `pnpm bench`, `pnpm prof`:
performance. `pnpm stats`: telemetry.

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

## Git workflow
- Other agents work at the same time in other copies of the repo, on the same branch.
- Before starting any task, run `git status` and `git pull --rebase` so you are always working on the latest pushed copy.
- Commit each requested change in small, separate commits (one concern each), for review.
- Push after each finished task, with `pnpm ship`: it pulls with rebase, runs `pnpm check` and
  pushes. If the pull conflicts, fix that, then run it again.

## Open
See docs/TODO.md for open items and next steps.
