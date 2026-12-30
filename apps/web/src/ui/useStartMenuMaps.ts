// Airport search, map catalog, place badges, and map/place display helpers (extracted from StartMenu.vue).
import { computed, onBeforeUnmount, ref, watch, type ComputedRef, type Ref } from 'vue';
import type { FlightMode } from '@f-light/core/aircraft';
import { findMap, MAPS, type MapId } from '@f-light/core/maps';
import type { MenuScreen } from '@f-light/core/menu';
import { filterPlaces } from '@f-light/core/place';
import type { FoundPlace } from '@f-light/core/placeSearch';
import { isShown } from '@f-light/core/release';
import { isHere, isKept } from '../platform/placeFiles';
import { fetchBasicAirport, getBasicAirport, placeNameOf, searchWorldAirports, type ResolvedPlaceEntry } from '../platform/places';
import { MAP_ART } from './mapArt';
import { t } from '../i18n';

export interface StartMenuMapsDeps {
  initialMap: string | undefined;
  mode: Ref<FlightMode>;
  screen: Ref<MenuScreen>;
  places: () => readonly ResolvedPlaceEntry[] | undefined;
  lessonMaps: ComputedRef<readonly { id: string; imageryCredit?: string; terrainCredit?: string }[]>;
  pickMap: (id: string) => void;
}

export function useStartMenuMaps(deps: StartMenuMapsDeps) {
  const releasedMaps = MAPS.filter((m) => isShown('maps', m.id));
  const initialMap = deps.initialMap ?? findMap(undefined).id;
  const map = ref<string>(isShown('maps', initialMap) ? initialMap : (releasedMaps[0] ?? findMap(undefined)).id);
  const mapQuery = ref('');
  const remoteAirports = ref<FoundPlace[]>([]);
  const searchingAirports = ref(false);
  const searchFailed = ref(false);
  /** The airport being fetched to fly to, or the one that could not be. */
  const openingAirport = ref<string>();
  const openFailed = ref<string>();

  let searchTimer: ReturnType<typeof setTimeout> | undefined;
  let searchSeq = 0;

  watch(mapQuery, (q) => {
    clearTimeout(searchTimer);
    const seq = ++searchSeq; // an answer on its way is to the text of before
    const clean = q.trim();
    searchFailed.value = false;
    openingAirport.value = openFailed.value = undefined;
    if (clean.length < 2 || deps.mode.value === 'training') {
      remoteAirports.value = [];
      searchingAirports.value = false;
      return;
    }
    searchingAirports.value = true;
    searchTimer = setTimeout(async () => {
      const hits = await searchWorldAirports(clean);
      if (seq !== searchSeq) return;
      remoteAirports.value = hits ?? [];
      searchFailed.value = !hits;
      searchingAirports.value = false;
    }, 250);
  });

  onBeforeUnmount(() => {
    clearTimeout(searchTimer);
    searchSeq++;
  });

  const place = (id: string) => {
    const known = t.maps[id as MapId];
    if (known) return known;
    const entry = deps.places()?.find((p) => p.slug === id);
    if (entry) {
      const code = entry.id.startsWith('airport:') ? entry.id.slice('airport:'.length) : '';
      return { name: entry.name ?? id, description: code };
    }
    const basic = getBasicAirport(id) ?? remoteAirports.value.find((a) => a.slug === id);
    if (basic) {
      const loc = [basic.code, basic.city, basic.country].filter(Boolean).join(' · ');
      return { name: basic.name, description: loc };
    }
    return { name: placeNameOf(id) ?? id, description: '' };
  };

  const art = (id: string) => MAP_ART[id as MapId] ?? MAP_ART.marshfield;

  const allMaps = computed(() => {
    const known = new Set<string>(MAPS.map((m) => m.id));
    const extra = (deps.places() ?? [])
      .filter((p) => !known.has(p.slug) && isShown('maps', p.slug))
      .map((p) => ({ id: p.slug, imageryCredit: undefined as string | undefined, terrainCredit: undefined as string | undefined }));
    return [...releasedMaps, ...extra];
  });

  const placeEntry = (id: string) => deps.places()?.find((p) => p.slug === id);

  const placeCode = (id: string) => {
    const entry = placeEntry(id);
    return entry?.id.startsWith('airport:') ? entry.id.slice('airport:'.length) : undefined;
  };

  const placeBadge = (id: string) => {
    const entry = placeEntry(id);
    if (!entry) return '';
    if (entry.draft || !entry.shippable) return t.mapOriginDraft;
    if (entry.origin === 'remote') {
      const mb = (entry.bytes / 1e6).toFixed(1);
      if (isKept(entry.slug)) return t.downloads.kept;
      if (isHere(entry.slug)) return t.downloads.here;
      return `${t.mapOriginOnline} · ${mb} MB`;
    }
    return t.mapOriginBundled;
  };

  const shownMaps = computed(() => {
    if (deps.mode.value === 'training') return deps.lessonMaps.value;
    const searchable = allMaps.value.map((m) => ({
      ...m,
      name: place(m.id).name,
      description: place(m.id).description,
      code: placeCode(m.id),
    }));
    return filterPlaces(searchable, mapQuery.value);
  });

  const otherAirports = computed(() => {
    if (deps.mode.value === 'training') return [];
    const knownSlugs = new Set(allMaps.value.map((m) => m.id.toLowerCase()));
    const knownCodes = new Set(
      (deps.places() ?? [])
        .map((p) => (p.id.startsWith('airport:') ? p.id.slice('airport:'.length).toLowerCase() : ''))
        .filter(Boolean),
    );
    return remoteAirports.value.filter(
      (a) => !knownSlugs.has(a.slug.toLowerCase()) && !knownCodes.has(a.code.toLowerCase()),
    );
  });

  async function pickBasicAirport(slug: string) {
    openFailed.value = undefined;
    openingAirport.value = slug;
    const fetched = await fetchBasicAirport(slug);
    if (openingAirport.value !== slug) return; // another was picked meanwhile, or the search changed
    openingAirport.value = undefined;
    if (deps.screen.value !== 'maps') return;
    if (fetched) deps.pickMap(slug);
    else openFailed.value = slug;
  }

  const credits = computed(() => {
    const list = shownMaps.value.flatMap((m) => [
      m.imageryCredit && t.imageryCredit(m.imageryCredit), m.terrainCredit && t.terrainCredit(m.terrainCredit),
    ]).filter((c): c is string => !!c);
    return [...new Set(list)];
  });

  return {
    map,
    mapQuery,
    searchingAirports,
    searchFailed,
    openingAirport,
    openFailed,
    place,
    art,
    placeEntry,
    placeCode,
    placeBadge,
    shownMaps,
    otherAirports,
    pickBasicAirport,
    credits,
  };
}
