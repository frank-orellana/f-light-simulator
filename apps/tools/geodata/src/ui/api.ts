// The geodata server's API (src/server.ts), as the UI uses it.
import type { ContentRow } from '../contentCatalogue.ts';
import type { PlayerState } from '../place/playerRelease.ts';
import type { StoreId } from '../place/stores.ts';
import type {
  BuildJob, BatchJob, PlaceDetail, PlaceRow, PlaceSettings, ProbeResult, Source, SourceRow, StorageReport, TileJob,
} from './types.ts';

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(path, init);
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((body as { error?: string }).error || r.statusText);
  return body as T;
}
/** What Geodata can do with a place in a store of maps for players. */
export type PlayersChange = 'release' | 'undo' | 'withdraw' | 'draft' | 'withdraw-draft';
const json = (method: string, body?: unknown): RequestInit => ({
  method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body),
});
const at = (slug: string, rest = '') => `/api/places/${encodeURIComponent(slug)}${rest}`;

export const api = {
  places: () => call<{ currentBuilderVersion: number; places: PlaceRow[]; batch: BatchJob | null; builds: BuildJob[] }>('/api/places'),
  place: (slug: string) => call<PlaceDetail>(at(slug)),
  createPlace: (p: Pick<PlaceSettings, 'kind' | 'name' | 'lat' | 'lon'> & { code?: string }) =>
    call<{ slug: string; existed: boolean }>('/api/places', json('POST', p)),
  saveSettings: (slug: string, patch: Record<string, unknown>) => call<PlaceSettings>(at(slug, '/settings'), json('PATCH', patch)),
  build: (slug: string, run: { world: boolean; noCache: boolean; clean: boolean }) => call<BuildJob>(at(slug, '/build'), json('POST', run)),
  buildJob: (id: string) => call<BuildJob>(`/api/build-place/${encodeURIComponent(id)}`),
  buildJobs: () => call<BuildJob[]>('/api/build-place'),
  cancelBuild: (id: string) => call<BuildJob>(`/api/build-place/${encodeURIComponent(id)}/cancel`, json('POST', {})),
  bundle: (slug: string) => call<{ version: number; bytes: number }>(at(slug, '/bundle'), json('POST', {})),
  unbundle: (slug: string) => call<{ slug: string }>(at(slug, '/bundle'), json('DELETE')),
  /** settings: the file to fill in before this store can be used. */
  players: (slug: string, store: StoreId) => call<{ address: string; takesDrafts: boolean; state: PlayerState; settings?: undefined } | { settings: string }>(at(slug, `/players?store=${store}`)),
  changePlayers: (slug: string, store: StoreId, change: PlayersChange) =>
    call<{ version: number | null; unchanged?: boolean; missing?: number }>(at(slug, '/players'), json('POST', { store, change })),
  deleteBuild: (slug: string) => call<{ archivedTo: string | null }>(at(slug, '/archive'), json('POST', {})),
  deleteEverything: (slug: string) => call<{ archivedTo: string | null }>(at(slug), json('DELETE')),
  openFolder: (slug: string) => call<{ dir: string }>(at(slug, '/open-folder'), json('POST', {})),
  /** A new name, or the builds that bundle it: into its settings and its built place.json (place/edits.ts). */
  rename: (slug: string, name: string) => call<{ settings: PlaceSettings; version: number | null }>(at(slug, '/name'), json('PUT', { name })),
  setBundleIn: (slug: string, bundleIn: string[]) => call<{ settings: PlaceSettings; version: number | null }>(at(slug, '/bundle-in'), json('PUT', { bundleIn })),
  saveFlyingArea: (slug: string, area: { x: number; z: number; half_m: number } | null) =>
    call<{ version: number }>(at(slug, '/flying-area'), json('PUT', { area })),
  batch: (body: { mode: 'outdated' | 'all' | 'slugs'; slugs?: string[]; autoSync: boolean }) => call<BatchJob>('/api/batch-build', json('POST', body)),
  batchStatus: () => call<BatchJob | null>('/api/batch-build'),
  cancelBatch: () => call<BatchJob | null>('/api/batch-build/cancel', json('POST', {})),
  game: () => call<{ up: boolean; builderUp: boolean }>('/api/game'),
  setTargets: (key: string, targets: string[], revision: string) =>
    call<{ ok: boolean }>('/api/content/targets', json('PUT', { key, targets, revision })),
  content: () => call<ContentRow[]>('/api/content'),
  airports: (q: string) => call<{ code: string; ident: string; name: string; city?: string; country: string; type: string; lat: number; lon: number; elevation_ft?: number | null; faa?: { runways?: unknown[] } | null }[]>(`/api/airports?q=${encodeURIComponent(q)}`),
  geocode: (q: string) => call<{ name: string; lat: number; lon: number }[]>(`/api/geocode?q=${encodeURIComponent(q)}`),
  probe: (lat: number, lon: number) => call<ProbeResult[]>(`/api/probe?lat=${lat}&lon=${lon}`),
  sources: () => call<Source[]>('/api/sources'),
  sourceRows: () => call<SourceRow[]>('/api/source-rows'),
  source: (id: string) => call<SourceRow>(`/api/sources/${encodeURIComponent(id)}`),
  saveSource: (id: string | null, body: Record<string, unknown>) =>
    call<SourceRow>(id ? `/api/sources/${encodeURIComponent(id)}` : '/api/sources', json(id ? 'PATCH' : 'POST', body)),
  testSource: (id: string) => call<{ status: string; z: number; x: number; y: number; lat: number; lon: number; ms: number; bytes: number; type?: string; blank?: boolean; error?: string }>(
    `/api/sources/${encodeURIComponent(id)}/test`, json('POST', {})),
  storage: (refresh = false) => call<StorageReport>(`/api/storage${refresh ? '?refresh=1' : ''}`),
  deleteCache: (source: string) => call<{ deleted: string }>(`/api/storage/cache/${encodeURIComponent(source)}`, json('DELETE')),
  jobs: () => call<TileJob[]>('/api/jobs'),
  jobAction: (id: string, action: 'cancel' | 'resume') => call<TileJob>(`/api/jobs/${encodeURIComponent(id)}/${action}`, json('POST', {})),
  estimate: (body: unknown) => call<{ levels: Record<string, number>; total: number; est_bytes: number; est_bytes_full: number; coverage_fraction: number; out_of_area: boolean; errors: string[]; policy: { level: string; msg: string; over_cap?: boolean; cap: number } }>('/api/estimate', json('POST', body)),
  startJob: (body: unknown) => call<TileJob>('/api/jobs', json('POST', body)),
};
