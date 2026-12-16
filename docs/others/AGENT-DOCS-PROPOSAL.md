# Proposal: docs that agents read less of

Carried out on 2026-12-16. Sizes below are from before (about 4 bytes a token). Where it was done
differently from this text:
- `docs/TODO.md` stays as the short index (code comments and data point to it), and the area
  files are `docs/todo/<area>.md`. Online has its own file, apart from accounts.
- `docs/others/DONE.md` stays as the index of the monthly files in `docs/others/done/`.
- DECISIONS.md groups the decisions by area with their wording unchanged; none was shortened.
- The server and core rules stay in the root AGENTS.md too (they are short); the per-app
  AGENTS.md files add each app's own context.

## Why
An agent working from `AGENTS.md` is told to read `docs/TODO.md` (57 KB, about 14,000 tokens),
and a task often adds a design doc of 25–45 KB (TRAINING, CONTROLLERS, RACING, CONTROLLER_DB,
TREES). Most of it is other areas, finished work or long reasoning behind decisions already
made. `AGENTS.md` and `GEMINI.md` have also drifted apart (each has rules the other lacks).

## Layout
1. **One entry file.** `AGENTS.md` stays short (under 2 KB) and becomes the index: the rules,
   then one line per doc saying when to open it. `GEMINI.md` and any `CLAUDE.md` hold one line,
   "Read AGENTS.md", so there is one copy of the rules.
2. **TODO by area.** `docs/todo/README.md` (under 3 KB): the legend, the "Again and again"
   chores and a list of area files with their open counts. One file per area, matching today's
   sections: `bugs.md`, `flight-controls.md`, `controllers.md`, `trees.md`, `aircraft.md`,
   `maps.md`, `screen.md`, `accounts.md`, `platforms.md`, `design.md`, `geodata.md`. An agent
   opens only its area's file (typically 3–8 KB instead of 57).
3. **Decisions apart.** "Decide early" moves to `docs/DECISIONS.md`: one or two lines per
   ruling, tagged by area, with the long reasoning linked from the area's design doc. Agents
   read only the lines tagged for their area.
4. **DONE out of the way.** `docs/others/DONE.md` (48 KB) is never default reading;
   `AGENTS.md` says to open it only to check history. Split it by month
   (`docs/others/done/2026-12.md`) so it stops growing. A finished item moves out in the same
   commit that finishes it, so area files never carry `[x]` lines.
5. **Summaries on long docs and per-app context.** Each design doc over 15 KB opens with a
   "For agents" block of 10–15 lines (current state, key files, rules), so an agent reads the
   top and jumps to the section it needs. `apps/server`, `apps/tools/geodata` and
   `packages/core` each get a short `AGENTS.md` with only their own rules (the server and core
   rules move out of the root file); Claude Code and Codex load these when working there.

## What changes for the other two agents
- **Controllers agent:** reads `docs/todo/controllers.md` and the "For agents" block of
  CONTROLLERS.md and CONTROLLER_DB.md, instead of all of TODO.md.
- **Accounts agent:** reads `docs/todo/accounts.md` (which keeps the P5 checklist for Frank) and
  ACCOUNTS.md.
- Their instructions that name `docs/TODO.md` would point to their area file instead. With each
  agent editing its own file, pushes to main stop conflicting in one shared TODO.md.

## Doing it
One docs-only commit with no code changes: split the files, keep the existing anchors that
other docs link to (`#p5-setup-for-frank`, `#account-owner-and-llc`), and update links in
README.md and the design docs. Best done when the other two agents are idle.
