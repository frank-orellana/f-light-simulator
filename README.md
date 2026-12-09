# f-light simulator (prototype 0.2)

`simple-i18n-ts` comes from npm. If `../simple-i18n-ts` exists, `pnpm dev` uses its source instead.

pnpm workspace: `apps/web` (the game), `apps/server` (Cloudflare Worker, see its README),
`packages/core` (shared simulation and types).

    pnpm bootstrap   # a new computer: packages, local database, world terrain, tests
    pnpm test
    pnpm dev      # web http://localhost:5173 (phone: the "Network" URL) + API on :8787
    pnpm build    # type-check and production build

Touch controls appear on touch devices (Menu > Touch controls to force on or off).
A phone may need HTTPS for a USB radio. Flight physics is still a placeholder.
