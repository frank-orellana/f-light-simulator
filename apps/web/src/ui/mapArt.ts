// A map's picture in the start menu where none was taken of it (MapPicture.vue), as of the airports without a
// map of ours: a simple drawing of its skyline, ground and runways on a 160 x 90 view box.
import type { MapId } from '@f-light/core/maps';

export interface MapArt { far: string; farColour: string; near: string; nearColour: string; feature: string; featureColour: string }

export const SKY = '#8cc8f0';

export const MAP_ART: Record<MapId, MapArt> = {
  marshfield: {
    far: 'M0 52 Q40 47 80 51 T160 49 V90 H0Z', farColour: '#4d7a55', // trees along the marsh
    near: 'M0 60 H160 V90 H0Z', nearColour: '#8a9a52',
    feature: 'M8 90 L72 60 H88 L120 90Z', featureColour: '#8d969c', // the runway
  },
  town: {
    far: 'M0 56 H18 V46 H34 V56 H44 V42 H66 V56 H160 V90 H0Z', farColour: '#7d8894', // hangars and roofs
    near: 'M0 58 H160 V90 H0Z', nearColour: '#5f9448',
    feature: 'M0 72 H160 V80 H0Z M60 90 L78 58 H86 L96 90Z', featureColour: '#9aa3a8', // two strips
  },
};
