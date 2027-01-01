// The page's small view of the desktop app (window.fLightDesktop, read by the web game's
// platform/desktop.ts). Sandboxed: no Node in the page. What it asks for is checked in signIn.ts.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('fLightDesktop', Object.freeze({
  version: 1,
  /** The Steam build: main.cjs passes this when Steam started the app. */
  steam: process.argv.includes('--f-light-steam'),
  session: Object.freeze({
    load: () => ipcRenderer.invoke('session:load'),
    save: (/** @type {unknown} */ token) => ipcRenderer.invoke('session:save', token),
    clear: () => ipcRenderer.invoke('session:clear'),
  }),
  signIn: Object.freeze({
    open: (/** @type {unknown} */ start) => ipcRenderer.invoke('sign-in:open', start),
    onReturn: (/** @type {(url: string) => void} */ heard) => {
      const take = async () => { const url = await ipcRenderer.invoke('sign-in:take'); if (url) heard(url); };
      ipcRenderer.on('sign-in:returned', take);
      void take();
    },
  }),
  window: Object.freeze({
    /** Hears each time the window is minimised or hidden (true), and is back (false). */
    onHidden: (/** @type {(hidden: boolean) => void} */ heard) => { ipcRenderer.on('window:hidden', (_, hidden) => { heard(hidden === true); }); },
  }),
}));
