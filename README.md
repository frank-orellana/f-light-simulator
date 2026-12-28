# f-light simulator (prototype 0.2)

RC and cockpit flight simulator: RC airplanes, helicopters and drones, flown with a keyboard,
touch sticks, a gamepad or a real RC radio over USB. Web first, then Android and iOS
(Capacitor) and desktop (Steam).

pnpm workspace: `apps/web` (the game: Vite, Vue 3, Babylon.js), `apps/server` (API on
Cloudflare Workers and D1, see its README), `apps/desktop` (Electron), `packages/core` (simulation, rules and shared
types, no DOM). Map, track and controller tools, and the asset pipeline (models, brand
check), live in `apps/tools/`.

    pnpm bootstrap   # a new computer: packages, local database, world terrain, tests
    pnpm test
    pnpm dev         # web http://localhost:5173 (phone: the "Network" URL) + API on :8787
    pnpm preview     # build and play on http://localhost:4173 + local API on :8787
    pnpm android     # offline debug APK (JDK 21 and Android SDK, see docs/TOOLS.md)
    pnpm desktop:build  # build the Windows Electron prototype (repeat after web changes)
    pnpm desktop        # launch it, using the local API if running
    pnpm desktop:windows  # build and test a standalone offline Windows folder
    pnpm check       # lint, types and tests of what changed (--full: of every project)
    pnpm build       # type-check and production build

All the commands, by what you want to do: [docs/TOOLS.md](docs/TOOLS.md).

Needs Node 24 or newer and pnpm. `pnpm bootstrap` bakes the world terrain with
`apps/tools/geodata`. Each tool keeps its own translations under its `src/i18n/locales`;
the game's translations remain under `apps/web/src/i18n`.

Touch sticks appear on touch devices (Settings > Controls > On-screen sticks to force them on
or off). A phone may need HTTPS for a USB radio.

## Docs
- [ARCHITECTURE.md](docs/ARCHITECTURE.md): layout, rules, seams for later features
- [TODO.md](docs/TODO.md): open items, one file per area in `docs/todo/`
- [DECISIONS.md](docs/DECISIONS.md): decisions to keep to, by area
- [TOOLS.md](docs/TOOLS.md): every command; [PERFORMANCE.md](docs/PERFORMANCE.md): measuring speed
- [CONTROLLERS.md](docs/CONTROLLERS.md): controllers, setup and guided calibration
- [FLIGHT_MODEL.md](docs/FLIGHT_MODEL.md): the component flight model
- [TRAINING.md](docs/TRAINING.md), [TERRAIN.md](docs/TERRAIN.md), [TREES.md](docs/TREES.md)
- [design/](docs/design/README.md): screen designs and the decisions behind them

## License
Proprietary. Copyright (c) 2026 Franklin Orellana. All rights reserved. See [LICENSE](LICENSE).
