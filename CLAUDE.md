# f-light simulator

RC and cockpit flight simulator. Web first, then WebXR, then Android/iOS (Capacitor) and desktop/Steam.
Stack: Vite, Vue 3, TypeScript, Babylon.js; backend on Cloudflare Workers + D1 (Hono).
pnpm workspace: `apps/web` (the game), `apps/server` (API), `packages/core` (shared).
See docs/ARCHITECTURE.md.

## Rules
- Use pnpm only.
- Make the smallest change that solves the task. If asked a question, answer; don't edit.
- No user-facing string in code: game strings go in every file in `apps/web/src/i18n/locales`;
  tool strings go in every locale under that tool's `src/i18n/locales`.
- `packages/core` stays free of DOM, Vue, Babylon and Cloudflare, and is covered by `pnpm test`.
- Server: only `apps/server/src/index.ts` and `src/d1/` may use Cloudflare APIs, so
  the server can move to Node. Plain SQL in `migrations/`. Never store IP addresses.
- After changing what is drawn (`apps/web/src/render`, maps, models, Babylon): `pnpm bench`, and
  look at its pictures (docs/PERFORMANCE.md).

## Git workflow
- Other agents work at the same time in other copies of the repo, on the same branch.
- Commit each requested change in small, separate commits (one concern each), for review.
- Before every push: `git pull --rebase`, fix any conflicts (re-run tests and type checks if
  code was merged), then push. Push after each finished task.

## Open
See docs/TODO.md for open items and next steps.
