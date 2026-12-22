<script setup lang="ts">
// A place's map: what its current build has, what the next one will, the airport, and the
// RC pilot range editor. One Layers panel for every step; the step only picks what starts on.
import type { FixKind, Point, SceneryFix } from '../../place/sceneryFixes.ts';
import type { SharpArea } from '../../place/sharpAreas.ts';
import L from 'leaflet';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { t } from '../../i18n/index.ts';
import { api } from '../api.ts';
import { store } from '../store.ts';
import { SPOT_KINDS, type PlaceDetail, type Runway, type SpotKind } from '../types.ts';
import { ftToM, go, heading, toLatLon, toLocal } from '../util.ts';
import { LAYERS, useView, type LayerGroup, type LayerKey } from '../view.ts';

const props = defineProps<{ detail: PlaceDetail; scenery: boolean }>();
const view = useView();
const el = ref<HTMLDivElement>();
const narrow = window.matchMedia('(max-width: 860px)');
const folded = ref(narrow.matches);
const resetLegend = () => { folded.value = narrow.matches; };
/** Race tracks shown on the map, by id (any step). */
const shownTracks = ref<string[]>([]);
let sharpGroup: L.LayerGroup;
let fixesGroup: L.LayerGroup;
let trackGroup: L.LayerGroup;
const compareX = ref(0.5);
const status = ref('');
let map: L.Map;
let base: L.TileLayer;
let photo: L.TileLayer | null = null;
let left: L.TileLayer | null = null;
let renderer: L.Canvas;
const groups: Partial<Record<LayerKey | 'handles', L.LayerGroup>> = {};
const cache: { aeroways?: Awaited<ReturnType<typeof fetchAeroways>> | null; built?: string; buildings?: number[][]; trees?: { species: { name: string; xz: number[] }[] }; water?: { cell: number; reach: number; rows: number[][] } } = {};

const poi = computed(() => props.detail.poi);
const origin = computed(() => poi.value.place?.origin ?? poi.value.recommendedBuild?.origin ?? { lat: props.detail.settings.lat, lon: props.detail.settings.lon });
/** Each kind's spot as the next build makes it from the settings, else as built. */
const spots = computed(() => poi.value.recommendedBuild?.spots ?? poi.value.place?.spots ?? null);
const COLOURS = { far: '#1d4ed8', near: '#7c3aed', pilot: '#db2777', zone: '#0891b2', world: '#94a3b8', range: '#e11d48', next: '#ea580c', start: '#6366f1', pilotSpot: '#22c55e' };
const SW: Record<LayerKey, string> = {
  labels: '#cbd5e1', photos: '#a3a37a', rings: COLOURS.near, zone: COLOURS.zone, world: COLOURS.world, range: COLOURS.range, next: COLOURS.next,
  start: COLOURS.start, pilot: COLOURS.pilotSpot, runways: '#00d4ff', taxiways: '#facc15', buildings: '#a855f7', trees: '#166534', water: '#22d3ee', places: '#fff',
};
const tip = (layer: L.Layer & { bindTooltip: L.Layer['bindTooltip'] }, text: string) => layer.bindTooltip(text, { sticky: true, className: 'gtt' });
const square = (x: number, z: number, half: number) => L.latLngBounds(toLatLon(origin.value, x - half, z - half), toLatLon(origin.value, x + half, z + half));

onMounted(() => {
  narrow.addEventListener('change', resetLegend);
  map = L.map(el.value!, { zoomControl: true, attributionControl: true }).setView([origin.value.lat, origin.value.lon], 14);
  map.createPane('compare').style.zIndex = '240';
  map.createPane('photo').style.zIndex = '250';
  base = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 20, maxNativeZoom: 19, attribution: '© OpenStreetMap contributors' }).addTo(map);
  renderer = L.canvas({ padding: 0.3, tolerance: 5 });
  for (const k of [...Object.values(LAYERS).flat(), 'handles'] as (LayerKey | 'handles')[]) groups[k] = L.layerGroup().addTo(map);
  sharpGroup = L.layerGroup().addTo(map);
  fixesGroup = L.layerGroup().addTo(map);
  trackGroup = L.layerGroup().addTo(map);
  map.on('move zoom resize', clipCompare);
  map.on('zoomend', sizeTaxiways);
  map.on('click', placeClick);
  fit();
  redraw();
});
onBeforeUnmount(() => {
  narrow.removeEventListener('change', resetLegend);
  map?.remove();
});

function fit(): void {
  const b = poi.value.place?.bounds;
  if (b) map.fitBounds([[b.south, b.west], [b.north, b.east]], { padding: [30, 30] });
  else map.setView([origin.value.lat, origin.value.lon], 14);
}
watch(() => view.fit, fit);

// ---------- photos and compare ----------
function tileLayer(id: string, pane: string): L.TileLayer {
  const s = store.sources.find((x) => x.id === id);
  return L.tileLayer(`/api/tile/${encodeURIComponent(id)}/{z}/{x}/{y}`, {
    pane, maxZoom: 22, maxNativeZoom: s?.maxZoom ?? 19, errorTileUrl: 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==',
  });
}
function drawPhotos(): void {
  photo?.remove(); left?.remove();
  photo = left = null;
  const on = view.layers.photos && view.photoSource;
  if (on) photo = tileLayer(view.photoSource!, 'photo').addTo(map);
  if (on && view.mode === 'compare' && view.inUseSource && view.inUseSource !== view.photoSource) left = tileLayer(view.inUseSource, 'compare').addTo(map);
  const showBase = view.layers.labels && view.mode !== 'photos';
  if (showBase && !map.hasLayer(base)) base.addTo(map);
  if (!showBase && map.hasLayer(base)) base.remove();
  clipCompare();
}
/** Compare: the selected photos only right of the slider, the ones in use left of it. */
function clipCompare(): void {
  const pane = map?.getPane('photo');
  if (!pane) return;
  if (!left) return void (pane.style.clipPath = '');
  const size = map.getSize(), offset = map.containerPointToLayerPoint([0, 0]);
  const x = size.x * compareX.value;
  pane.style.clipPath = `inset(${offset.y}px ${-offset.x - size.x}px ${-offset.y - size.y}px ${offset.x + x}px)`;
}
function dragCompare(e: PointerEvent): void {
  const box = el.value!.getBoundingClientRect();
  const move = (ev: PointerEvent) => { compareX.value = Math.min(0.95, Math.max(0.05, (ev.clientX - box.left) / box.width)); clipCompare(); };
  const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); };
  addEventListener('pointermove', move);
  addEventListener('pointerup', up);
  move(e);
}

// ---------- areas ----------
function drawAreas(): void {
  const pl = poi.value.place;
  groups.rings!.clearLayers();
  const trial = !!(props.detail.settings.sharpAreas?.length || view.sharp);
  if (view.layers.rings && pl?.imagery && !trial) {
    for (const r of [...pl.imagery.rings].sort((a, b) => b.half_m - a.half_m)) {
      tip(L.rectangle(square(r.centre?.[0] ?? 0, r.centre?.[1] ?? 0, r.half_m), { renderer, color: COLOURS[r.name as 'far'] ?? COLOURS.far, weight: 2, fillOpacity: 0.04 }),
        t.map.ring(t.areas.ringNames[r.name as 'far'] ?? r.name, r.half_m, (2 * r.half_m) / r.pixels)).addTo(groups.rings!);
    }
  }
  groups.zone!.clearLayers();
  if (view.layers.zone && !trial) {
    for (const z of pl?.detailZones ?? []) {
      tip(L.circle(toLatLon(origin.value, z.x ?? 0, z.z ?? 0), { renderer, radius: z.radius_m, color: COLOURS.zone, weight: 2.5, dashArray: '8 5', fill: false }),
        t.map.zone(z.radius_m, z.maxZoom)).addTo(groups.zone!);
    }
  }
  groups.world!.clearLayers();
  const reach = pl?.worldReach_m ?? (props.detail.settings.worldReach_km != null ? props.detail.settings.worldReach_km * 1000 : props.detail.defaultWorld_km * 1000);
  if (view.layers.world) tip(L.circle([origin.value.lat, origin.value.lon], { renderer, radius: reach, color: COLOURS.world, weight: 2, dashArray: '2 6', fill: false }), t.map.world(reach)).addTo(groups.world!);
  drawRange();
  groups.next!.clearLayers();
  const n = view.next;
  if (view.layers.next && n) {
    const style = { renderer, color: COLOURS.next, weight: 3, dashArray: '10 6', fill: false };
    for (const r of n.rings) tip(L.rectangle(square(r.centre[0], r.centre[1], r.half), style), t.map.nextRing(t.areas.ringNames[r.name as 'far'] ?? r.name, r.half)).addTo(groups.next!);
    if (n.zone) tip(L.circle(toLatLon(origin.value, n.zone.x ?? 0, n.zone.z ?? 0), { ...style, radius: n.zone.radius_m }), t.map.zone(n.zone.radius_m, n.zone.maxZoom)).addTo(groups.next!);
  }
}

/** The RC pilot range: a square around the pilot; with handles while it is edited. */
function drawRange(): void {
  groups.range!.clearLayers();
  groups.handles!.clearLayers();
  const a = view.area ?? poi.value.place?.flyingArea ?? poi.value.recommendedBuild?.flyingArea;
  if (!view.layers.range || !a) return;
  tip(L.rectangle(square(a.x, a.z, a.half_m), { renderer, color: COLOURS.range, weight: 3, fill: false, ...(view.area ? { dashArray: '10 6' } : {}) }), t.map.range(a.half_m)).addTo(groups.range!);
  if (!view.editArea) return;
  const lim = poi.value.recommendedBuild?.flyingAreaHalf ?? { min: 200, max: 2500 };
  const handle = (x: number, z: number, cls: string) =>
    L.marker(toLatLon(origin.value, x, z), { draggable: true, icon: L.divIcon({ className: `area-handle ${cls}`, iconSize: [18, 18] }), zIndexOffset: 1000 }).addTo(groups.handles!);
  const middle = handle(a.x, a.z, 'move'), corner = handle(a.x + a.half_m, a.z + a.half_m, 'size');
  middle.on('drag', () => {
    const ll = middle.getLatLng(), [x, z] = toLocal(origin.value, ll.lat, ll.lng);
    const now = view.area ?? a;
    view.area = { ...now, x: Math.round(x), z: Math.round(z) };
    corner.setLatLng(toLatLon(origin.value, view.area.x + now.half_m, view.area.z + now.half_m));
  });
  corner.on('drag', () => {
    const ll = corner.getLatLng(), [x, z] = toLocal(origin.value, ll.lat, ll.lng);
    const now = view.area ?? a;
    view.area = { ...now, half_m: Math.round(Math.min(lim.max, Math.max(lim.min, x - now.x, z - now.z))) };
  });
}

// ---------- spots ----------
/** Starts and pilots that sit on the same spot share one marker, naming every kind there. */
function byPlace(points: { at: number[]; heading?: number; kind: SpotKind }[]) {
  const out = new Map<string, { at: number[]; heading?: number; kinds: SpotKind[] }>();
  for (const p of points) {
    const key = `${p.at[0]},${p.at[2]},${p.heading ?? ''}`;
    const was = out.get(key);
    if (was) was.kinds.push(p.kind);
    else out.set(key, { at: p.at, heading: p.heading, kinds: [p.kind] });
  }
  return [...out.values()];
}
function drawSpots(): void {
  groups.start!.clearLayers();
  groups.pilot!.clearLayers();
  const all = spots.value;
  const names = (kinds: SpotKind[]) => kinds.map((k) => t.spots.kinds[k]).join(', ');
  const startMark = (x: number, z: number, h: number, colour: string, text: string) => {
    const r = (h * Math.PI) / 180;
    L.polyline([toLatLon(origin.value, x, z), toLatLon(origin.value, x + Math.sin(r) * 60, z + Math.cos(r) * 60)],
      { renderer, color: colour, weight: 3 }).addTo(groups.start!);
    tip(L.circleMarker(toLatLon(origin.value, x, z), { renderer, radius: 8, color: '#fff', weight: 3, fillColor: colour, fillOpacity: 1 }), text).addTo(groups.start!);
  };
  const pilotMark = (x: number, z: number, colour: string, text: string) =>
    tip(L.circleMarker(toLatLon(origin.value, x, z), { renderer, radius: 7, color: '#fff', weight: 3, fillColor: colour, fillOpacity: 1 }), text).addTo(groups.pilot!);
  if (all && view.layers.start) {
    for (const g of byPlace(SPOT_KINDS.map((k) => ({ at: all[k].start, heading: all[k].startHeading_deg, kind: k })))) {
      startMark(g.at[0], g.at[2], g.heading ?? 0, COLOURS.start, t.map.start(names(g.kinds), heading(g.heading ?? 0)));
    }
  }
  if (all && view.layers.pilot) {
    for (const g of byPlace(SPOT_KINDS.flatMap((k) => (all[k].pilot ? [{ at: all[k].pilot!, kind: k }] : [])))) {
      pilotMark(g.at[0], g.at[2], COLOURS.pilotSpot, t.map.pilot(names(g.kinds)));
    }
  }
  const p = view.placing;
  if (p?.start) {
    const [x, z] = p.start;
    if (p.heading_deg !== undefined) startMark(x, z, p.heading_deg, COLOURS.next, t.spots.kinds[p.kind]);
    else tip(L.circleMarker(toLatLon(origin.value, x, z), { renderer, radius: 8, color: '#fff', weight: 3, fillColor: COLOURS.next, fillOpacity: 1 }), t.spots.kinds[p.kind]).addTo(groups.start!);
    if (p.pilot) pilotMark(p.pilot[0], p.pilot[1], COLOURS.next, t.spots.kinds[p.kind]);
  }
}
/** Route a click to the editor active on this step. */
function placeClick(e: L.LeafletMouseEvent): void {
  if (view.sharp) {
    const a = view.sharp, p = toLocal(origin.value, e.latlng.lat, e.latlng.lng);
    if (a.shape === 'paint') {
      const tile = tileAt(p, a.zoom);
      const found = a.points.findIndex(q => tileAt(q, a.zoom).equals(tile));
      if (found >= 0) { a.points.splice(found, 1); return; }
    }
    if (a.shape === 'circle' && a.points.length === 2) a.points.pop();
    if (a.points.length < 512) a.points.push(p);
    return;
  }
  if (view.drawing) {
    addPoint(view.drawing, e.latlng);
    return;
  }
  const p = view.placing;
  if (!p) return;
  const [x, z] = toLocal(origin.value, e.latlng.lat, e.latlng.lng).map(Math.round) as [number, number];
  if (!p.start) p.start = [x, z];
  else if (p.heading_deg === undefined) p.heading_deg = Math.round((Math.atan2(x - p.start[0], z - p.start[1]) * 180) / Math.PI);
  else if (p.rc && !p.pilot) p.pilot = [x, z];
}

// Use Leaflet's Web Mercator grid. A painted tile is highlighted only once.
function tileAt(p: Point, zoom: number) {
  return map.project(fixPoint(p), zoom).divideBy(256).floor();
}
function drawSharp() {
  sharpGroup.clearLayers();
  function outline(a: SharpArea, draft: boolean) {
    const bundled = a.bundled && !!props.detail.native;
    const zoom = Math.min(a.zoom, props.detail.tierCap, bundled ? props.detail.native! : 19);
    const style = { color: bundled ? '#7c3aed' : '#0891b2', weight: draft ? 3 : 2,
      dashArray: bundled ? undefined : '7 5', fillOpacity: 0.12, interactive: false };
    const pts = a.points.map(fixPoint);
    if (a.shape === 'paint') {
      for (const p of a.points) {
        const t = tileAt(p, zoom);
        L.rectangle(L.latLngBounds(map.unproject(t.multiplyBy(256), zoom), map.unproject(t.add([1, 1]).multiplyBy(256), zoom)), style).addTo(sharpGroup);
      }
    } else if (a.shape === 'circle' && pts.length === 2) {
      const [[x, z], [u, v]] = a.points;
      L.circle(pts[0], { ...style, radius: Math.hypot(u - x, v - z) }).addTo(sharpGroup);
    } else if (pts.length > 1) L.polygon(pts, style).addTo(sharpGroup);
    if (draft && a.shape !== 'paint') for (const p of pts) L.circleMarker(p, { ...style, radius: 4 }).addTo(sharpGroup);
  }
  if (view.layers.zone || view.layers.next) for (const [i, a] of (props.detail.settings.sharpAreas ?? []).entries()) {
    if (!view.sharp || i !== view.sharpIndex) outline(a, false);
  }
  if (view.sharp) outline(view.sharp, true);
}
watch(() => view.sharp, drawSharp, { deep: true });
watch(() => !!view.sharp, drawAreas);

// ---------- scenery corrections ----------
const fixColours: Record<FixKind, string> = {
  water: '#0369a1', dry: '#b45309', treesHere: '#15803d', noTrees: '#be123c', noBuildings: '#7e22ce', hideOne: '#7e22ce',
};
function extent(kind: FixKind) {
  const key = kind === 'treesHere' || kind === 'noTrees' ? 'trees'
    : kind === 'water' || kind === 'dry' ? 'water' : 'buildings';
  const pilot = key === 'trees' && spots.value?.rcAirplane.pilot;
  return { x: pilot ? pilot[0] : 0, z: pilot ? pilot[2] : 0, half: poi.value.regionalFeatures?.reach?.[key] ?? 0 };
}
function addPoint(f: SceneryFix, at: L.LatLng) {
  const [x, z] = toLocal(origin.value, at.lat, at.lng);
  const box = extent(f.kind);
  view.fixWarning = null;
  if (Math.max(Math.abs(x - box.x), Math.abs(z - box.z)) > box.half) {
    view.fixWarning = 'outside';
    return;
  }
  if (f.kind === 'hideOne') {
    const hit = cache.buildings?.find(([bx, bz, width, length, heading]) => {
      const dx = x - bx, dz = z - bz, sin = Math.sin(heading), cos = Math.cos(heading);
      return Math.abs(dx * sin + dz * cos) <= length / 2 && Math.abs(dx * cos - dz * sin) <= width / 2;
    });
    if (hit) f.points = [[hit[0], hit[1]]];
    else view.fixWarning = 'miss';
  } else if (f.points.length < 256) f.points.push([Math.round(x * 10) / 10, Math.round(z * 10) / 10]);
  else view.fixWarning = 'limit';
}
const fixPoint = ([x, z]: Point) => toLatLon(origin.value, x, z);
function drawFixes() {
  fixesGroup.clearLayers();
  if (!props.scenery) return;
  const draft = view.drawing;
  if (draft) {
    const { x, z, half } = extent(draft.kind);
    L.rectangle(square(x, z, half), { interactive: false, color: '#475569', weight: 2, fill: false, dashArray: '6 5' }).addTo(fixesGroup);
  }
  function draw(f: SceneryFix, editing: boolean) {
    const pts = f.points.map(fixPoint);
    const opt = { color: fixColours[f.kind], weight: editing || view.focusFix === f ? 4 : 2, interactive: false };
    if (pts.length >= 3) L.polygon(pts, opt).addTo(fixesGroup);
    else if (pts.length === 2) L.polyline(pts, opt).addTo(fixesGroup);
    if (editing || pts.length === 1) for (const p of pts) L.circleMarker(p, { ...opt, radius: 5, fillOpacity: 0.7 }).addTo(fixesGroup);
  }
  if (props.detail.settings.features !== false) for (const f of props.detail.settings.sceneryFixes ?? []) draw(f, false);
  if (draft) draw(draft, true);
}
watch(() => [view.drawing, view.focusFix, props.scenery], drawFixes, { deep: true });
watch(() => view.focusFix, f => {
  if (f) map.fitBounds(L.latLngBounds(f.points.map(fixPoint)), { maxZoom: 18, padding: [45, 45] });
});

// ---------- airport and scenery ----------
function runwayCorners(r: Runway): [number, number][] | null {
  const e = r.ends.filter((x) => x.lat != null && x.lon != null);
  if (e.length < 2) return null;
  const [a, b] = e as { lat: number; lon: number }[];
  const mLat = 111320, mLon = 111320 * Math.cos((a.lat * Math.PI) / 180);
  const dx = (b.lon - a.lon) * mLon, dy = (b.lat - a.lat) * mLat, len = Math.hypot(dx, dy);
  if (len < 1) return null;
  const half = ((r.width_ft || 50) * 0.3048) / 2, px = (dy / len) * half, py = (-dx / len) * half;
  const off = (p: { lat: number; lon: number }, sx: number, sy: number): [number, number] => [p.lat + sy / mLat, p.lon + sx / mLon];
  return [off(a, -px, -py), off(a, px, py), off(b, px, py), off(b, -px, -py)];
}
function drawRunways(): void {
  groups.runways!.clearLayers();
  if (!view.layers.runways) return;
  for (const r of poi.value.faa?.runways ?? []) {
    const c = runwayCorners(r);
    if (!c) continue;
    tip(L.polygon(c, { renderer, color: '#00d4ff', weight: 2, fillOpacity: 0.22 }), t.map.runway(r.id, ftToM(r.length_ft) ?? 0, ftToM(r.width_ft) ?? 0, r.surface ?? '')).addTo(groups.runways!);
    for (const e of r.ends) {
      if (e.lat == null || e.lon == null) continue;
      L.marker([e.lat, e.lon], { icon: L.divIcon({ className: 'rwy-lbl', html: e.id, iconSize: undefined }), interactive: false }).addTo(groups.runways!);
    }
  }
}
async function fetchAeroways() {
  const widest = Math.max(0, ...(poi.value.faa?.runways ?? []).map((r) => (r.width_ft ?? 0) * 0.3048));
  const radius = (poi.value.recommendedBuild?.airportRadius_m ?? 1500) + 1000;
  const r = await fetch(`/api/aeroways?lat=${origin.value.lat}&lon=${origin.value.lon}&radius=${radius}&runway=${widest}`);
  if (!r.ok) throw new Error(String(r.status));
  return (await r.json()) as {
    taxiways: { points: [number, number][]; width: number; ref?: string }[]; aprons: [number, number][][];
    helipads: { at: [number, number]; radius: number }[]; gates: { at: [number, number]; ref?: string }[];
  };
}
function sizeTaxiways(): void {
  const perPx = (156543.03 * Math.cos((map.getCenter().lat * Math.PI) / 180)) / 2 ** map.getZoom();
  groups.taxiways?.eachLayer((l) => {
    const w = (l as L.Polyline & { taxiWidth?: number }).taxiWidth;
    if (w) (l as L.Polyline).setStyle({ weight: Math.max(2, w / perPx) });
  });
}
async function drawTaxiways(): Promise<void> {
  groups.taxiways!.clearLayers();
  if (!view.layers.taxiways || props.detail.settings.kind !== 'airport') return;
  if (cache.aeroways === undefined) {
    cache.aeroways = null;
    status.value = t.map.loadingTaxiways;
    try {
      cache.aeroways = await fetchAeroways();
      status.value = '';
    } catch (e) {
      status.value = t.map.taxiwaysFailed(e instanceof Error ? e.message : String(e));
    }
  }
  const a = cache.aeroways;
  if (!a || !view.layers.taxiways) return;
  groups.taxiways!.clearLayers();
  for (const ring of a.aprons) L.polygon(ring, { renderer, color: '#94a3b8', weight: 1, fillOpacity: 0.45 }).addTo(groups.taxiways!);
  for (const tw of a.taxiways) {
    const line = L.polyline(tw.points, { renderer, color: '#facc15', opacity: 0.65, lineCap: 'round' }) as L.Polyline & { taxiWidth?: number };
    line.taxiWidth = tw.width;
    tip(line, t.map.taxiway(tw.ref ?? '', tw.width)).addTo(groups.taxiways!);
  }
  for (const h of a.helipads) L.circle(h.at, { renderer, radius: h.radius, color: '#f472b6', weight: 2, fillOpacity: 0.3 }).addTo(groups.taxiways!);
  for (const g of a.gates) L.circleMarker(g.at, { renderer, radius: 3, color: '#fff', weight: 1, fillColor: '#475569', fillOpacity: 1 }).addTo(groups.taxiways!);
  sizeTaxiways();
}

/** A tree file (core treeFile.ts, 'FLTE'): species and x, z of each tree, m. */
function readTrees(buffer: ArrayBuffer) {
  const v = new DataView(buffer), text = (at: number, n: number) => String.fromCharCode(...new Uint8Array(buffer, at, n));
  if (buffer.byteLength < 36 || text(0, 4) !== 'FLTE' || v.getUint16(4, true) !== 1) throw new Error('trees.bin: old format');
  const ox = v.getFloat64(8, true), oz = v.getFloat64(16, true), tiles = v.getUint32(28, true), count = v.getUint32(32, true);
  const species: { name: string; xz: number[] }[] = [];
  let at = 36;
  for (let i = v.getUint16(6, true); i > 0; i--) { const n = v.getUint8(at); species.push({ name: text(at + 1, n), xz: [] }); at += 1 + n; }
  at = Math.ceil(at / 4) * 4 + tiles * 12;
  for (let i = 0; i < count; i++, at += 8) species[v.getUint8(at + 6)].xz.push(ox + v.getInt16(at, true) / 10, oz + v.getInt16(at + 2, true) / 10);
  return { species };
}
async function drawScenery(): Promise<void> {
  for (const k of ['buildings', 'trees', 'water'] as const) groups[k]!.clearLayers();
  const pl = poi.value.place;
  if (!pl?.features || !(view.layers.buildings || view.layers.trees || view.layers.water)) return;
  const key = `${pl.slug}@${pl.version}`;
  if (cache.built !== key) {
    cache.built = key;
    delete cache.water;
    delete cache.trees;
    delete cache.buildings;
    const read = async (kind: 'buildings' | 'trees' | 'water') => {
      const f = pl.features?.[kind];
      if (!f) return;
      const r = await fetch(`/places/${encodeURIComponent(pl.slug)}/${encodeURIComponent(f.file)}?v=${pl.version}`);
      if (!r.ok || cache.built !== key) return;
      if (kind === 'trees') cache.trees = readTrees(await r.arrayBuffer());
      else if (kind === 'buildings') cache.buildings = await r.json();
      else cache.water = await r.json();
    };
    await Promise.all([read('buildings'), read('trees'), read('water')]).catch((e) => { status.value = String(e); });
  }
  const o = origin.value;
  if (view.layers.buildings) {
    for (const [x, z, w, l, h] of cache.buildings ?? []) {
      const s = Math.sin(h), c = Math.cos(h), corner = (a: number, r: number) => toLatLon(o, x + a * s + r * c, z + a * c - r * s);
      L.polygon([corner(-l / 2, -w / 2), corner(-l / 2, w / 2), corner(l / 2, w / 2), corner(l / 2, -w / 2)], { renderer, color: '#a855f7', weight: 1, fillOpacity: 0.5, interactive: false }).addTo(groups.buildings!);
    }
  }
  if (view.layers.trees) {
    for (const sp of cache.trees?.species ?? []) {
      for (let i = 0; i < sp.xz.length; i += 2 * Math.max(1, Math.floor(sp.xz.length / 30000))) {
        L.circleMarker(toLatLon(o, sp.xz[i], sp.xz[i + 1]), { renderer, radius: 1.5, stroke: false, fillColor: sp.name.includes('conifer') ? '#14532d' : '#4d7c0f', fillOpacity: 0.8, interactive: false }).addTo(groups.trees!);
      }
    }
  }
  const wtr = cache.water;
  if (view.layers.water && wtr) {
    wtr.rows.forEach((runs, j) => {
      for (let i = 0; i < runs.length; i += 2) {
        const x0 = -wtr.reach + runs[i] * wtr.cell, x1 = -wtr.reach + runs[i + 1] * wtr.cell, z0 = -wtr.reach + j * wtr.cell;
        L.rectangle([toLatLon(o, x0, z0), toLatLon(o, x1, z0 + wtr.cell)], { renderer, stroke: false, fillColor: '#0e74d6', fillOpacity: 0.45, interactive: false }).addTo(groups.water!);
      }
    });
  }
}

function drawPlaces(): void {
  groups.places!.clearLayers();
  if (!view.layers.places) return;
  for (const p of store.places) {
    if (p.slug === props.detail.settings.slug) continue;
    tip(L.circleMarker([p.lat, p.lon], { radius: 7, color: '#0f172a', weight: 2, fillColor: '#fff', fillOpacity: 0.95 }), p.name)
      .on('click', () => go({ page: 'place', slug: p.slug, step: 'overview' })).addTo(groups.places!);
  }
}

// ---------- race tracks ----------
/** Each shown track: its gates joined in race order (closed when it loops), gate numbers on them. */
function drawTracks(): void {
  trackGroup.clearLayers();
  for (const tr of props.detail.tracks) {
    if (!shownTracks.value.includes(tr.id) || !tr.path.length) continue;
    const pts = tr.path.map(([x, z]) => toLatLon(origin.value, x, z));
    tip(L.polyline(pts, { renderer, color: '#f97316', weight: 3, dashArray: '6 4' }), t.overview.track(tr.gates, tr.length_m, tr.format ?? '')).addTo(trackGroup);
    pts.forEach((p, i) => {
      L.marker(p, { interactive: false, icon: L.divIcon({ className: 'gate-no', html: String(i + 1), iconSize: [18, 18] }) }).addTo(trackGroup);
    });
  }
}
watch(shownTracks, drawTracks, { deep: true });

function redraw(): void {
  if (!map) return;
  drawSharp();
  drawFixes();
  drawTracks();
  drawPhotos();
  drawAreas();
  drawSpots();
  drawRunways();
  drawTaxiways().catch(console.error);
  drawScenery().catch(console.error);
  drawPlaces();
}
watch(() => [view.layers, view.photoSource, view.inUseSource, view.mode, view.next, view.editArea, view.placing, props.detail], redraw, { deep: true });
watch(() => view.area, drawRange, { deep: true });

const count = (g: LayerGroup) => LAYERS[g].filter((k) => view.layers[k]).length;
const disabled = (k: LayerKey) => (k === 'photos' && !view.photoSource) || (['buildings', 'trees', 'water'].includes(k) && !poi.value.place?.features?.[k]);
</script>

<template>
  <div class="mapwrap" :class="{ placing: view.placing || view.drawing || view.sharp }">
    <div ref="el" class="map"></div>
    <div class="mapbar"><slot name="bar" /></div>
    <template v-if="view.mode === 'compare' && view.photoSource && view.inUseSource && view.inUseSource !== view.photoSource">
      <div class="compare" :style="{ left: `${compareX * 100}%` }" @pointerdown.prevent="dragCompare"></div>
      <div class="cmp-lbl" :style="{ left: `calc(${compareX * 100}% - 12px)`, transform: 'translateX(-100%)' }">{{ t.photos.inUse(view.inUseSource) }}</div>
      <div class="cmp-lbl" :style="{ left: `calc(${compareX * 100}% + 12px)` }">{{ t.photos.selectedLbl(view.photoSource) }}</div>
    </template>
    <div v-if="status" class="maphint">{{ status }}</div>
    <slot name="hint" />
    <div class="legend" :class="{ min: folded }">
      <button type="button" class="lh" :aria-expanded="!folded" :data-tip="t.map.layersTip" @click="folded = !folded"><span>{{ t.map.layers }}</span><span aria-hidden="true">{{ folded ? '▸' : '▾' }}</span></button>
      <div class="lgbody">
        <details v-for="(keys, g) in LAYERS" :key="g" :open="count(g) > 0">
          <summary><span>{{ t.map.groups[g] }}</span><i>{{ count(g) }}/{{ keys.length }}</i></summary>
          <label v-for="k in keys" :key="k" :class="{ dis: disabled(k) }" :data-tip="t.map.tips[k]">
            <input v-model="view.layers[k]" type="checkbox" :disabled="disabled(k)">
            <span class="sw" :style="{ background: SW[k] }"></span>{{ t.map.names[k] }}
          </label>
        </details>
        <details>
          <summary><span>{{ t.map.tracks }}</span><i>{{ detail.tracks.length }}</i></summary>
          <div v-if="!detail.tracks.length" class="small muted" style="padding-left:14px">{{ t.map.noTracks }}</div>
          <label v-for="tr in detail.tracks" :key="tr.id" :data-tip="t.map.trackTip"><input v-model="shownTracks" type="checkbox" :value="tr.id">
            <span class="sw" style="background:#f97316"></span>{{ tr.id }} <small v-if="tr.draft" class="chip" :data-tip="t.overview.draftTip">{{ t.overview.trackDraft }}</small></label>
        </details>
      </div>
    </div>
  </div>
</template>
