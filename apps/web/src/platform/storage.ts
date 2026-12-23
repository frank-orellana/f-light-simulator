// Saves (the profile, settings, the OSD layout) are in localStorage, which a browser may clear:
// Safari does after 7 days without a visit for a site not on the Home Screen, and any browser
// can when the device runs short of space. Persistent storage asks it not to. Chromium and
// Safari decide by themselves, with no question (a site used often, on the Home Screen,
// installed); Firefox asks the player, so it is asked once, after a flight, in the menu.
let asked = false;

/** Asks once a visit for the saves to be kept; nothing where the browser can't. */
export function keepSaves() {
  const storage = navigator.storage as StorageManager | undefined;
  if (asked || !storage?.persist) return;
  asked = true;
  storage.persisted().then((kept) => (kept ? true : storage.persist())).catch(() => { /* not kept: as before */ });
}
