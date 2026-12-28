# Done

Finished items, one file per week (named by the week's Monday, matching `docs/todo/WEEK-YYYY-MM-DD.md`).
Not default reading: open these only to check history.

- [Week of 2026-12-28](done/2026-12-28.md)
- [Week of 2026-12-21](done/2026-12-21.md) (2026-12-21 to 2026-12-27)
- [Week of 2026-12-14](done/2026-12-14.md) (2026-12-14 to 2026-12-20)
- [Up to 2026-12-13](done/2026-12-earlier.md) (2026-12-13 and earlier undated items)
- `history/`: old text moved out of the docs (dated investigations, old plans, earlier versions of
  the to-do files), one file per doc, verbatim.

When an item in `docs/todo/` is finished, move it in the same commit with
`pnpm done move docs/todo/<area>.md "<unique substring>"` (or `pnpm done add --section "<Heading>" "<text>"`).
It writes to the current week's file `done/YYYY-MM-DD.md`, creating it and adding a link here when needed.
