// Dev-only 3D POI Preview mode (?preview=<slug>) and place catalog loading (extracted from App.vue).
import { computed, reactive, ref, type Ref } from 'vue';
import { findMap } from '@f-light/core/maps';
import { defaultProfile, type Profile } from '@f-light/core/profile';
import { raceMap } from '@f-light/core/race/scenery';
import type { MapObjects } from '@f-light/core/props';
import type { FlightSession } from '@f-light/core/session';
import { presetOf, withPreset, type GraphicsPreset, type GraphicsSettings, type Season } from '@f-light/core/settings';
import { prefersTouch } from '../platform/device';
import type { PreviewStats } from '../dev/PoiPreviewHud.vue';
import { findTrack, isTestTrack, mapScenery } from '../platform/courseContent';
import { reportAsyncError } from '../platform/errors';
import { finishPlace } from '../platform/placeFiles';
import { keptMaps } from '../platform/keptMaps';
import { catalogFor, clearPlaceCache, loadPlaceCatalog, placesAway, resolveMap, setTilesFor, type PlaceCatalog, type ResolvedPlaceEntry } from '../platform/places';
import { setTelemetryEnabled } from '../platform/telemetry';
import { loadTerrain } from '../render/field';
import type { DebugLayers, Renderer } from '../render/scene';
import { tilesOnTheWay } from '../render/worldFiles';

/** How long a server that gave no answer is asked again, when a map is wanted that is not here, ms. */
const AGAIN_MS = 4000;

export interface PoiPreviewDeps {
  session: FlightSession;
  profile: Ref<Profile>;
  flying: Ref<boolean>;
  getRenderer: () => Renderer | undefined;
  getTestMap: () => MapObjects | undefined;
  setMapLoaded: (loaded: boolean) => void;
  solidTrees: () => Promise<void>;
}

export function usePoiPreview(deps: PoiPreviewDeps) {
  /** Dev-only 3D POI Preview mode (?preview=<slug>): opens straight into the 3D scene with dev HUD; &fly starts flying, not on the free camera. */
  const previewSlug = ref(import.meta.env.DEV ? (new URLSearchParams(location.search).get('preview')?.trim() || '') : '');
  const previewFreeCamera = ref(!new URLSearchParams(location.search).has('fly'));
  const previewTelemetry = ref(false);
  const previewLayers = reactive<DebugLayers>({
    trees: true, streets: true, buildings: true, runways: true, worldTerrain: true, markers: true, wireframe: false, fog: true,
  });
  const previewGraphics = ref<GraphicsSettings>(defaultProfile().graphics);
  const previewPreset = computed(() => presetOf(previewGraphics.value));
  const previewStats = reactive<PreviewStats>({
    slug: previewSlug.value,
    name: previewSlug.value,
    targets: {},
    manifestMs: 0,
    terrainMs: 0,
    totalMs: 0,
    runways: 0,
    buildings: 0,
    trees: 0,
    imageryRings: 0,
    worldReachKm: 0,
    loading: !!previewSlug.value,
  });

  /** Built places discovered from bundled (and later remote) places/index.json. */
  const placeCatalog = ref<ResolvedPlaceEntry[]>([]);
  let places: PlaceCatalog | undefined;

  function findPlaces(ms?: number) {
    const asked = places = loadPlaceCatalog(ms);
    const show = (list: ResolvedPlaceEntry[]) => { if (places === asked) placeCatalog.value = list; };
    // Those that are here show without waiting for the server.
    asked.here.then(async (list) => { if (!placeCatalog.value.length) show(list); show(await asked.all); }).catch(reportAsyncError);
  }

  /** Puts the session and the scenery on this map (the default one if unknown), on its terrain. */
  const useMap = (id: string | undefined, courseId?: string, meanwhile?: () => void) => keptMaps.whileLoading(id ?? findMap(undefined).id, loadMap(id, courseId, meanwhile));
  async function loadMap(id: string | undefined, courseId?: string, meanwhile?: () => void) {
    const t0 = performance.now();
    if (previewSlug.value) {
      previewStats.loading = true;
      previewStats.error = undefined;
    }
    if (id && placesAway() && !placeCatalog.value.some((p) => p.slug === id)) findPlaces(AGAIN_MS); // the connection may be back
    const catalog = places ? await catalogFor(id, places) : placeCatalog.value;
    const resolved = await resolveMap(id, catalog);
    const tManifest = performance.now();
    const terrain = await loadTerrain(resolved, meanwhile);
    const testMap = deps.getTestMap();
    const base = import.meta.env.DEV && courseId && isTestTrack(courseId) && testMap?.map === terrain.id
      ? { ...terrain, objects: testMap } : terrain;
    const map = raceMap(base, courseId ? findTrack(courseId) : undefined);
    const tDone = performance.now();
    const want = previewSlug.value || (deps.profile.value.flight.map ?? findMap(undefined).id);
    if (map.id !== want && map.id !== findMap(want).id) return; // another was chosen meanwhile
    deps.setMapLoaded(true);
    const renderer = deps.getRenderer();
    setTilesFor(catalog.find((p) => p.slug === map.id));
    renderer?.setMap(map);
    if (deps.session.map !== map) deps.session.setMap(map);
    keptMaps.fly(map.id);
    if (previewSlug.value) {
      const entry = catalog.find((p) => p.slug === map.id);
      previewStats.slug = map.id;
      previewStats.name = entry?.name ?? map.id;
      previewStats.version = entry?.version;
      previewStats.origin = entry?.origin;
      previewStats.shippable = entry?.shippable;
      previewStats.manifestMs = Math.round(tManifest - t0);
      previewStats.terrainMs = Math.round(tDone - tManifest);
      previewStats.totalMs = Math.round(tDone - t0);
      previewStats.runways = map.structures.filter((s) => s.kind === 'runway').length;
      previewStats.buildings = map.structures.filter((s) => s.kind !== 'runway' && s.kind !== 'taxiway' && s.kind !== 'apron').length;
      previewStats.trees = map.trees.length;
      previewStats.imageryRings = map.imagery?.length ?? 0;
      previewStats.worldReachKm = Math.round(((map.worldReach ?? 0) / 1000) * 10) / 10;
      previewStats.startPos = [...map.start];
      previewStats.startHeadingDeg = ((Math.round((map.startHeading * 180) / Math.PI) % 360) + 360) % 360;
      previewStats.pilotPos = [...map.pilot];
      previewStats.loading = false;
      renderer?.setDebugLayers(previewLayers);
      if (previewFreeCamera.value) renderer?.setFreeCamera(true, [0, 0, 0]);
    }
    deps.solidTrees().catch(reportAsyncError);
    // Its objects first, which are a download of their own.
    if (import.meta.env.MODE !== 'bench') mapScenery(map.id).then(() => finishPlace(map.id, () => tilesOnTheWay() > 0)).catch(() => undefined);
  }

  function setPreviewFreeCamera(on: boolean) {
    previewFreeCamera.value = on;
    deps.getRenderer()?.setFreeCamera(on, on ? [0, 0, 0] : undefined);
  }

  function setPreviewTelemetry(on: boolean) {
    previewTelemetry.value = on;
    setTelemetryEnabled(on);
  }

  function setPreviewLayer(key: keyof DebugLayers, value: boolean) {
    previewLayers[key] = value;
    deps.getRenderer()?.setDebugLayers({ [key]: value });
  }

  function setPreviewPreset(p: GraphicsPreset) {
    previewGraphics.value = withPreset(previewGraphics.value, p, false, prefersTouch());
  }

  function refreshPreviewTrees() {
    deps.getRenderer()?.setMap(deps.session.map, true);
  }

  function focusPreviewTrees(kind: 'oak' | 'pine') {
    const target = previewStats.targets[kind];
    if (!target) return;
    const renderer = deps.getRenderer();
    previewFreeCamera.value = true;
    renderer?.setFreeCamera(true);
    renderer?.resetFreeCamera(target, 24);
  }

  function setPreviewShadows(on: boolean) {
    previewGraphics.value = { ...previewGraphics.value, shadows: on ? 'aircraft' : 'off' };
  }

  function setPreviewSeason(season: Season) {
    previewGraphics.value = { ...previewGraphics.value, season };
  }

  function readPreviewMetrics() {
    const renderer = deps.getRenderer();
    if (!renderer) return undefined;
    return { cost: renderer.cost(), cam: renderer.cameraPosition() };
  }

  async function reloadPreview() {
    if (!previewSlug.value) return;
    clearPlaceCache(previewSlug.value);
    findPlaces();
    await useMap(previewSlug.value);
  }

  function focusPreviewPoint(target: [number, number, number]) {
    const renderer = deps.getRenderer();
    previewFreeCamera.value = true;
    renderer?.setFreeCamera(true, target);
  }

  function exitPreview() {
    const renderer = deps.getRenderer();
    previewSlug.value = '';
    previewFreeCamera.value = false;
    renderer?.setFreeCamera(false);
    renderer?.setDebugLayers({ trees: true, streets: true, buildings: true, runways: true, worldTerrain: true, markers: false, wireframe: false, fog: true });
    setTelemetryEnabled(deps.profile.value.telemetry);
    const url = new URL(location.href);
    url.searchParams.delete('preview');
    history.replaceState(null, '', url.toString());
    deps.flying.value = false;
  }

  return {
    previewSlug,
    previewFreeCamera,
    previewTelemetry,
    previewLayers,
    previewGraphics,
    previewPreset,
    previewStats,
    placeCatalog,
    getPlaces: () => places,
    findPlaces,
    useMap,
    setPreviewFreeCamera,
    setPreviewTelemetry,
    setPreviewLayer,
    setPreviewPreset,
    refreshPreviewTrees,
    focusPreviewTrees,
    setPreviewShadows,
    setPreviewSeason,
    readPreviewMetrics,
    reloadPreview,
    focusPreviewPoint,
    exitPreview,
  };
}
