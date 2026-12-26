# History: docs/PLATFORMS.md

Moved out of docs/PLATFORMS.md on 2026-12-26. Not default reading.

An example of what this list is for: full screen and pausing the sound worked in the browser but
not in Electron at first. Electron needed a permission handler for full screen, and since the app
turns background throttling off (so controllers keep working behind other windows), the page
never learns it is hidden, so `apps/desktop/main.cjs` mutes the window on hide and minimise. Both
are now covered by `pnpm desktop:smoke`.
