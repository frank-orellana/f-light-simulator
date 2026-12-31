// The Golden Gate Bridge: a model of the library from its south pylon to its north one, with the arch over Fort Point. The roads on to it
// are the scan's (scans/golden-gate.json, which leaves this part out), and the model's road is as high as the scan's was, to a dm.
import type { CityPart } from './cityTiles.ts';
import { libraryModel, modelParts } from './libraryModel.ts';
import { tileBounds, type TileKey } from './simCore.ts';

/** Half way between its towers; its front looks along it, to the north. */
const MIDDLE = { lat: 37.819766, lon: -122.478551, elevation: 0 }, HEADING = -0.09255;
/** Where it can be of use to a tile: to those beside it too, which leave out what the scan has of it. */
const REACH = { north: 0.012, east: 0.006 };

let made: CityPart[] | undefined;
export async function* goldenGate(tile: TileKey): AsyncGenerator<CityPart> {
  const b = tileBounds(tile), { lat, lon } = MIDDLE;
  if (lat + REACH.north < b.south || lat - REACH.north > b.north || lon + REACH.east < b.west || lon - REACH.east > b.east) return;
  yield* made ??= modelParts(libraryModel('goldenGateBridge'), { place: MIDDLE, bridge: true, heading: HEADING, lot: 1 });
}
