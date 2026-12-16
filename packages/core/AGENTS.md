# packages/core

Simulation, game rules and shared types, used by the game, the server and the tools.

- No DOM, Vue, Babylon or Cloudflare here. Everything is covered by `pnpm test`.
- Axes: x right, y up, z forward. SI units. Fixed 240 Hz step; the flight step allocates
  nothing (FLIGHT_MODEL.md, Goals).
- Physics checks are data: JSON cases in `test/cases/` that a port can rerun.
- Game rules (missions, races, resets) live here, never in Vue (`session.ts`, `race/`,
  `mission/`).
- Flight model: ../../docs/FLIGHT_MODEL.md ("For agents" first). Controllers:
  ../../docs/CONTROLLERS.md and ../../docs/CONTROLLER_DB.md.
