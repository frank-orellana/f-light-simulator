/// <reference types="vite/client" />
// Where the released game uses each model (docs/CONTENT_RELEASES.md): the courses and map layers in
// this copy of the repo that place it. A build carries only the models its own ones place.
import { AIRCRAFT } from '@f-light/core/aircraft';
import { usesOf, wordsOfId } from '@f-light/core/model/catalogue';
import type { MapObjects } from '@f-light/core/props';
import { TRACKS } from '@f-light/core/race/tracks';

const layers = import.meta.glob<MapObjects>('../../../../packages/core/src/data/maps/*/objects.json', { eager: true, import: 'default' });
const placeName = (id: string) => wordsOfId(id.replaceAll('-', ' '));

export const MODEL_USES = usesOf([
  ...Object.entries(layers).map(([path, objects]) => ({ name: placeName(path.split('/').at(-2)!), objects })),
  ...TRACKS.map((track) => ({ name: placeName(track.id), objects: track.scenery })),
]);
/** The models flown in the game. */
export const FLOWN = new Set(AIRCRAFT.flatMap((a) => (a.flight?.look.model?.startsWith('aircraft/') ? [a.flight.look.model.slice('aircraft/'.length)] : [])));
