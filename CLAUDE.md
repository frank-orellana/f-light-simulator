# f-light simulator

RC and cockpit flight simulator. Web first, then Android/iOS (Capacitor) and desktop/Steam.
Stack: Vite, Vue 3, TypeScript, Babylon.js. See docs/ARCHITECTURE.md.

## Rules
- Use pnpm only.
- Make the smallest change that solves the task. If asked a question, answer; don't edit.
- No user-facing string in code: add it to every file in `src/i18n/locales`.
- `src/core` stays free of DOM, Vue and Babylon, and is covered by `pnpm test`.
- Axes: x right, y up, z forward. SI units. Fixed 240 Hz step.
- Never hard-code a gamepad layout.

## Open
- Reported in 0.1: plane only turned right (rudder and ailerons). Root cause NOT confirmed.
  Core physics passes left-direction tests. 0.2 rejects off-centre calibration. Verify.
- Next: JSBSim adapter (check LGPL-2.1 obligations), rates/expo/dead zone, switches.
