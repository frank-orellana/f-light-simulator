// The release catalogue (docs/CONTENT_RELEASES.md): everything that can be released, with what the
// game has now, what is waiting and what stands in the way. Read-only and pure: server.ts gathers
// the inputs, the Releases page (ui/pages/ReleasesPage.vue) shows and filters the rows.
import { BUILD_TARGETS, type BuildTarget, type PlaceIndex } from '../../../../packages/core/src/place.ts';
import type { ContentKey } from '../../../../packages/core/src/contentPlan.ts';

/** Race-only objects travel inside their race for now, so they have no row of their own. */
export type ContentType = 'place' | 'scenery' | 'race';
/** notBuilt: a place with settings only. */
export type ContentState = 'draft' | 'changes' | 'released' | 'notBuilt';
export interface Blocker {
  code: 'licence' | 'oldBuild' | 'incomplete' | 'conflict' | 'placeUnreleased' | 'placeLicence';
  /** What the builder said about the sources (licence). */
  detail?: string;
}

export interface ContentRow {
  key: ContentKey;
  type: ContentType;
  id: string;
  name: string;
  /** The place it is on: its own slug for a place. */
  place: string;
  placeName: string;
  state: ContentState;
  /** Revision numbers, only places have them yet. */
  working: number | null;
  released: number | null;
  bytes: number | null;
  /** The builds that carry it offline; null: not recorded for this type yet. */
  bundleIn: readonly BuildTarget[] | null;
  requires: ContentKey[];
  blockers: Blocker[];
  /** A race: how many race-only objects it has. Map scenery: its objects and roads. */
  objects: number;
  /** Made by hand in the game's code (town): there is no page to open. */
  handMade: boolean;
  paired?: string | null;
  /** Explicit requests vs. effective bundleIn (also pulled in by another item). */
  requested?: readonly BuildTarget[];
  /** The models it places, which go with it; its bytes count them. */
  models?: readonly string[];
  revision?: string;
}

export interface CatalogueInput {
  /** The working places (placesApi.ts, listPlaceRows). */
  places: readonly {
    slug: string; name: string; version: number | null; status: string; shippable: boolean | null; reasons: readonly string[];
    totalBytes: number; bundleIn: readonly BuildTarget[];
  }[];
  /** The places index the game ships with. */
  released: PlaceIndex['places'];
  /** The game's hand-made maps. */
  maps: readonly { id: string; name: string; objects: number }[];
  layers?: readonly { paired?: string | null; id: string; draft: boolean; released: boolean; stale: boolean; objects: number }[];
  /** The builder's working library (trackLibrary.ts); complete: it passes the game's strict parser. */
  tracks: readonly { id: string; map: string; draft: boolean; released: boolean; stale: boolean; complete: boolean; objects: number }[];
}

export function contentCatalogue({ places, released, maps, tracks, layers }: CatalogueInput): ContentRow[] {
  const rows: ContentRow[] = [];
  const live = new Map(released.map((p) => [p.slug, p]));
  const working = new Map(places.map((p) => [p.slug, p]));
  for (const slug of new Set([...working.keys(), ...live.keys()])) {
    const p = working.get(slug), r = live.get(slug);
    const version = p?.version ?? null;
    const shippable = version === null ? r?.shippable : p?.shippable;
    const blockers: Blocker[] = [];
    if (shippable === false) blockers.push({ code: 'licence', ...(p?.reasons.length ? { detail: p.reasons.join('\n') } : {}) });
    if (p?.status === 'oldBuilder' || (r && version !== null && version < r.version)) blockers.push({ code: 'oldBuild' });
    const name = p?.name ?? r!.name;
    rows.push({
      key: `place:${slug}`, type: 'place', id: slug, name, place: slug, placeName: name,
      state: version === null ? (r ? 'released' : 'notBuilt') : !r ? 'draft' : p!.status === 'newer' || version !== r.version ? 'changes' : 'released',
      working: version, released: r?.version ?? null, bytes: version === null ? r?.bytes ?? null : p!.totalBytes,
      bundleIn: p?.bundleIn ?? r!.bundleIn, requires: [], blockers, objects: 0, handMade: false,
    });
  }
  for (const m of maps) {
    if (!rows.some((row) => row.key === `place:${m.id}`)) rows.push({
      key: `place:${m.id}`, type: 'place', id: m.id, name: m.name, place: m.id, placeName: m.name, state: 'released',
      working: null, released: null, bytes: null, bundleIn: BUILD_TARGETS, requires: [], blockers: [], objects: 0, handMade: true,
    });
  }
  // Static registrations are shipped on every target today. Report the effective
  // offline set, intersecting with the base place (which can be download-only).
  const offline = (id: string, place?: ContentRow) => live.get(id)?.bundleIn ?? (place?.handMade ? BUILD_TARGETS : null);
  const overlays = layers ?? maps.filter(m => m.objects).map(m => ({ ...m, draft: false, released: true, stale: false }));
  for (const layer of overlays) {
    const place = rows.find(row => row.key === 'place:' + layer.id);
    const blockers: Blocker[] = [];
    if (layer.stale) blockers.push({ code: 'conflict' });
    if (!place || place.state === 'notBuilt' || place.state === 'draft') blockers.push({ code: 'placeUnreleased' });
    if (place?.blockers.some(b => b.code === 'licence')) blockers.push({ code: 'placeLicence' });
    const name = place?.name ?? layer.id;
    rows.push({
      key: `scenery:${layer.id}`, type: 'scenery', id: layer.id, name, place: layer.id, placeName: name,
      state: !layer.draft ? 'released' : layer.released ? 'changes' : 'draft',
      working: null, released: null, bytes: null, bundleIn: layer.released ? offline(layer.id, place) : null,
      requires: [`place:${layer.id}`], blockers, objects: layer.objects, handMade: false, paired: 'paired' in layer ? layer.paired : null,
    });
  }
  const byKey = new Map(rows.map((row) => [row.key, row]));
  for (const tr of tracks) {
    const place = byKey.get(`place:${tr.map}`);
    const blockers: Blocker[] = [];
    if (!tr.complete) blockers.push({ code: 'incomplete' });
    if (tr.stale) blockers.push({ code: 'conflict' });
    if (!place || place.state === 'draft' || place.state === 'notBuilt') blockers.push({ code: 'placeUnreleased' });
    if (place?.blockers.some((b) => b.code === 'licence')) blockers.push({ code: 'placeLicence' });
    const scenery: ContentKey = `scenery:${tr.map}`;
    rows.push({
      key: `race:${tr.id}`, type: 'race', id: tr.id, name: tr.id, place: tr.map, placeName: place?.name ?? tr.map,
      state: !tr.draft ? 'released' : tr.released ? 'changes' : 'draft',
      working: null, released: null, bytes: null, bundleIn: tr.released ? offline(tr.map, place) : null,
      requires: [`place:${tr.map}`, ...(byKey.has(scenery) ? [scenery] : [])], blockers, objects: tr.objects, handMade: false,
    });
  }
  const order: ContentType[] = ['place', 'scenery', 'race'];
  return rows.sort((a, b) => a.placeName.localeCompare(b.placeName) || order.indexOf(a.type) - order.indexOf(b.type) || a.id.localeCompare(b.id));
}

export interface ContentFilter {
  /** unpublished: drafts and changes. blocked: anything standing in the way of a release. */
  show: 'all' | 'unpublished' | 'released' | 'blocked';
  type: ContentType | '';
  target: BuildTarget | '';
  query: string;
  /** Only this item, what it needs and what needs it (a link from the builder or a place's page). */
  focus: string;
}

/** The rows a filter leaves, in their own order. A focus on something not in the catalogue leaves none. */
export function filterContent(rows: readonly ContentRow[], f: ContentFilter): ContentRow[] {
  const focus = f.focus ? rows.find((row) => row.key === f.focus) : undefined;
  const q = f.query.trim().toLowerCase();
  return rows.filter((row) => {
    if (f.focus && !(focus && (row === focus || focus.requires.includes(row.key) || row.requires.includes(focus.key)))) return false;
    if (f.show === 'unpublished' && row.state !== 'draft' && row.state !== 'changes') return false;
    if (f.show === 'released' && row.state !== 'released') return false;
    if (f.show === 'blocked' && !row.blockers.length) return false;
    if (f.type && row.type !== f.type) return false;
    if (f.target && !row.bundleIn?.includes(f.target)) return false;
    return !q || `${row.id} ${row.name} ${row.place} ${row.placeName}`.toLowerCase().includes(q);
  });
}
