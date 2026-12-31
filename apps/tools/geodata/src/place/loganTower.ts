// Logan's control tower: a model of the library, where the scan of scans/logan.json has it. Its shape from above is
// measured there; its faces are after public-domain photos of 2009 on Wikimedia Commons.
import { libraryModel, modelParts } from './libraryModel.ts';
import type { ScannedBuilding } from './scanned.ts';

/** Its middle, on the ground, and how far east of north the line through its two shafts points. */
const AT = { lat: 42.36294444 + 312.6 / 111_080, lon: -71.00638888 - 992.8 / 82_330 }, TURN = 32.3 * Math.PI / 180;

/** As the scan's own buildings are, in cm: the city's models make way for those. */
export function loganTower(): ScannedBuilding[] {
  return modelParts(libraryModel('loganTower'), {
    place: { ...AT, elevation: 0 }, heading: TURN, lot: 1, roofs: { gable: [232, 232, 228] }, facades: { offices: 'strips', glass: 'glass' },
  }).map(({ solid, look }) => {
    const { facade, wall, roof } = look(0, 0, 0);
    return { name: 'Control tower', facade, wall: [...wall!], roof: [...roof!], ...AT, foot: 2, points: solid.points.flatMap((p) => p.map((k) => Math.round(k * 100))), triangles: solid.triangles.flat() } as ScannedBuilding;
  });
}
