# packages/core

Simulation, game rules and shared types, used by the game, the server and the tools.

- Besides the root rules (no DOM, Vue, Babylon or Cloudflare; axes, units, 240 Hz): the flight
  step allocates nothing (FLIGHT_MODEL.md, Goals).
- Physics checks are data: JSON cases in `test/cases/` that a port can rerun.
- Game rules (missions, races, resets) live here, never in Vue (`session.ts`, `race/`,
  `mission/`).
- Flight model: ../../docs/FLIGHT_MODEL.md ("For agents" first). Controllers:
  ../../docs/CONTROLLERS.md and ../../docs/CONTROLLER_DB.md.
