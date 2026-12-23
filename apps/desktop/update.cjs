// The direct download's auto-update (docs/DECISIONS.md, Desktop packaging tool): electron-updater
// reads latest.yml from the feed that electron-builder wrote into resources/app-update.yml,
// downloads a newer installer in the background and installs it when the game quits. Nothing is
// shown. installer.ts bundles this file with electron-updater into the packaged app; main.cjs
// loads it only there (policy.cjs, checksForUpdates).
const { autoUpdater } = require('electron-updater');

/** Checks the feed once a launch. Offline, or no feed online yet: nothing happens until the next launch. */
function checkForUpdates() {
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('error', (error) => console.warn('No update:', error?.message ?? error));
  autoUpdater.checkForUpdates().catch(() => {});
}

module.exports = { checkForUpdates };
