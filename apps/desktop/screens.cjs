// Run by Electron for `pnpm bench --screen` (apps/web/e2e/benchScreen.ts): prints the screen for tests (policy.cjs,
// testScreen) as one line of JSON, with its name, place, refresh rate and the main screen's; nothing when there is none.
// Opens no window.
const { app, screen } = require('electron');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { testScreen } = require('./policy.cjs');

app.whenReady().then(() => {
  let named = '';
  try { named = readFileSync(join(app.getPath('home'), '.f-light', 'test-screen'), 'utf8'); } catch { /* none chosen */ }
  const found = testScreen(screen.getAllDisplays(), screen.getPrimaryDisplay().id, named);
  if (found) process.stdout.write(JSON.stringify({ label: found.label, bounds: found.bounds, hz: found.displayFrequency, mainHz: screen.getPrimaryDisplay().displayFrequency }) + '\n');
  app.quit();
});
