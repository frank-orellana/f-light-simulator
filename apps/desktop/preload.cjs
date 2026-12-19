// The page's small, read-only view of the desktop app (window.fLightDesktop, read by the web
// game's platform/desktop.ts). Sandboxed: no Node in the page, and nothing here but data.
const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('fLightDesktop', Object.freeze({
  version: 1,
  /** The Steam build: main.cjs passes this when Steam started the app. */
  steam: process.argv.includes('--f-light-steam'),
}));
