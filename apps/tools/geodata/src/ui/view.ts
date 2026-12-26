// What a place's map shows, shared by its page, its steps and the map: each step turns on its
// own layers (design: "The map does what the step needs"); the Layers panel can still change them.
import type { SceneryFix } from '../place/sceneryFixes.ts';
import { inject, reactive, type InjectionKey } from 'vue';
import type { DetailZone, FlyingArea, SpotKind } from './types.ts';
import type { Step } from './util.ts';

export const LAYERS = {
  base: ['labels', 'photos'],
  areas: ['rings', 'zone', 'world', 'range', 'next'],
  spots: ['start', 'pilot'],
  scenery: ['runways', 'taxiways', 'buildings', 'trees', 'water'],
  others: ['places'],
} as const;
export type LayerGroup = keyof typeof LAYERS;
export type LayerKey = (typeof LAYERS)[LayerGroup][number];

const ON: Record<Step, LayerKey[]> = {
  overview: ['labels', 'start', 'pilot', 'runways', 'taxiways', 'rings'],
  photos: ['labels', 'photos'],
  areas: ['labels', 'rings', 'zone', 'world', 'range'],
  spots: ['labels', 'start', 'pilot', 'range', 'runways'],
  scenery: ['labels', 'runways', 'taxiways', 'buildings', 'trees', 'water'],
  build: ['labels', 'rings', 'zone', 'next'],
  release: ['labels', 'rings'],
};

export interface NextBuild { rings: { name: string; half: number; centre: number[] }[]; zone: DetailZone | null; world_m: number }

export interface PlaceView {
  layers: Record<LayerKey, boolean>;
  /** The photo source drawn over the map (Photos step: the selected one). */
  photoSource: string | null;
  /** Photos step: the source the current build uses, on the left of the compare slider. */
  inUseSource: string | null;
  mode: 'map' | 'compare' | 'photos';
  /** The RC pilot range being edited, not saved yet. */
  area: FlyingArea | null;
  editArea: boolean;
  /**
   * Spots step: the kind whose spot is being placed by clicks on the map (the start, then which
   * way it faces, then for the RC airplane the detail centre), and the clicks so far.
   */
  placing: { kind: SpotKind; centre: boolean; start?: [number, number]; heading_deg?: number; pilot?: [number, number] } | null;
  sharpIndex: number;
  sharp: import('../place/sharpAreas.ts').SharpArea | null;
  drawing: SceneryFix | null;
  fixWarning: 'outside' | 'miss' | 'limit' | null;
  focusFix: SceneryFix | null;
  next: NextBuild | null;
  /** Counts up to make the map fit the place again. */
  fit: number;
}

export function newView(): PlaceView {
  return reactive({
    layers: Object.fromEntries(Object.values(LAYERS).flat().map((k) => [k, false])) as Record<LayerKey, boolean>,
    photoSource: null, inUseSource: null, mode: 'map', area: null, editArea: false, placing: null, sharpIndex: -1, sharp: null, drawing: null, fixWarning: null, focusFix: null, next: null, fit: 0,
  });
}

export function layersFor(view: PlaceView, step: Step): void {
  for (const k of Object.keys(view.layers) as LayerKey[]) view.layers[k] = ON[step].includes(k);
  view.mode = 'map';
  view.editArea = false;
  view.placing = null;
  view.sharp = null;
  view.drawing = view.focusFix = view.fixWarning = null;
}

export const VIEW: InjectionKey<PlaceView> = Symbol('view');
export const useView = () => inject(VIEW)!;
