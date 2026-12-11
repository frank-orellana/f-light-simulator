# f-light simulator (prototype 0.2)

RC and cockpit flight simulator: RC airplanes, helicopters and drones, flown with a keyboard,
touch sticks, a gamepad or a real RC radio over USB. Web first, then Android and iOS
(Capacitor) and desktop (Steam).

pnpm workspace: `apps/web` (the game: Vite, Vue 3, Babylon.js), `apps/server` (API on
Cloudflare Workers and D1, see its README), `packages/core` (simulation, rules and shared
types, no DOM). Map and terrain tools live in the sibling repo `f-light-geodata`.

    pnpm bootstrap   # a new computer: packages, local database, world terrain, tests
    pnpm test
    pnpm dev         # web http://localhost:5173 (phone: the "Network" URL) + API on :8787
    pnpm build       # type-check and production build

Needs Node 22.18 or newer and pnpm. `pnpm bootstrap` bakes the world terrain when
`f-light-geodata` is checked out beside this repo. `simple-i18n-ts` comes from npm; if
`../simple-i18n-ts` exists, `pnpm dev` uses its source instead.

Touch sticks appear on touch devices (Settings > Controls > On-screen sticks to force them on
or off). A phone may need HTTPS for a USB radio.

## Docs
- [ARCHITECTURE.md](docs/ARCHITECTURE.md): layout, rules, seams for later features
- [TODO.md](docs/TODO.md): open items and next steps
- [CONTROLLERS.md](docs/CONTROLLERS.md): controllers, setup and guided calibration
- [FLIGHT_MODEL.md](docs/FLIGHT_MODEL.md): the component flight model
- [TRAINING.md](docs/TRAINING.md), [TERRAIN.md](docs/TERRAIN.md), [TREES.md](docs/TREES.md)
- [design/](docs/design/README.md): screen designs and the decisions behind them

## License
Proprietary. Copyright (c) 2026 Franklin Orellana. All rights reserved. See [LICENSE](LICENSE).
