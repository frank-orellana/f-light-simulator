// Where the player moved the boards in VR (render/xrPanels.ts), kept on this device and not in
// the synced profile: it goes with the headset and how its player sits.
const KEY = 'f-light.vrBoards';

const NAMES = ['readouts', 'card', 'radio', 'menu'] as const;
export type VrBoardName = (typeof NAMES)[number];
/**
 * m at full size; turned tilt then yaw, rad. From the seat; the radio's as if the player faced ahead, since it turns with
 * them, and the menu's from the head as it faced when the menu opened.
 */
export interface VrBoardPlace { at: [number, number, number]; tilt: number; yaw: number }
export type VrBoardPlaces = Partial<Record<VrBoardName, VrBoardPlace>>;

const isPlace = (p: Partial<VrBoardPlace> | null | undefined): p is VrBoardPlace =>
  Array.isArray(p?.at) && p.at.length === 3 && [...p.at, p.tilt, p.yaw].every(Number.isFinite);

/** The boards moved; one never moved, or damaged in storage, is left out. */
export function loadVrBoards(): VrBoardPlaces {
  const places: VrBoardPlaces = {};
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as VrBoardPlaces | null;
    for (const name of NAMES) {
      const place = saved?.[name];
      if (isPlace(place)) places[name] = place;
    }
  } catch { /* storage blocked or damaged: the boards' own places */ }
  return places;
}

/** None moved: nothing kept. */
export function saveVrBoards(places: VrBoardPlaces) {
  try {
    if (Object.keys(places).length) localStorage.setItem(KEY, JSON.stringify(places));
    else localStorage.removeItem(KEY);
  } catch { /* storage blocked: kept for this visit to VR only */ }
}
