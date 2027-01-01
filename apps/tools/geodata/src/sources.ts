// Data-source types, SQLite query loader, region bounding-box geofencing, and automation policies.
// The single source of truth at runtime is the `sources` table in data/index.sqlite.
import type { DatabaseSync } from 'node:sqlite';

/** WGS84 [west, south, east, north] bounding box. */
export type BBox = [number, number, number, number];

export interface SourceRecord {
  id: string;
  name: string;
  /** The layer it serves: airports | imagery | dem | landcover | buildings | bridges | roads | walls | lights | landmarks | aeroways. */
  kind: string;
  /** In the list in code only, not in the index: used by a map; tried (a sample fetched and looked at); candidate (only read about); rejected (terms or quality). */
  state?: 'used' | 'tried' | 'candidate' | 'rejected';
  /** Its record in provenance.json, where that has the same data: the details are there. */
  provenance?: string;
  coverage: string;
  licence: string;
  credit?: string | null;
  endpoint?: string | null;
  resolution_m?: number | string | null;
  notes?: string | null;
  provider?: string | null;
  region?: string | null;
  commercial_redistribution?: string | null;
  attribution_required?: string | null;
  download_method?: string | null;
  access_url?: string | null;
  alt_access?: string | null;
  auth?: string | null;
  cost?: string | null;
  automated_download?: string | null;
  automation_notes?: string | null;
  format?: string | null;
  pipeline_role?: string | null;
  verification?: string | null;
  verified_on?: string | null;
  terms_url?: string | null;
  sample_type?: string | null;
  sample_url?: string | null;
  sample_layers?: string | null;
  sample_format?: string | null;
  sample_lat?: number | null;
  sample_lon?: number | null;
  sample_zoom?: number | null;
  sample_max_native_zoom?: number | null;
  sample_note?: string | null;
  sample_status?: string | null;
  sample_bbox?: string | null;
  project_impact?: string | null;
}

export interface SourcePolicy {
  level: 'ok' | 'caution' | 'blocked';
  conc: number;
  delay: number;
  cap: number;
  msg: string;
}

export interface TileSource {
  id: string;
  name: string;
  provider: string;
  region: string;
  coverage: string;
  resolution_m: string;
  licence: string;
  commercial_redistribution: string;
  attribution_required: string;
  attribution_text: string;
  automated_download: string;
  automation_notes: string;
  pipeline_role: string;
  project_impact: string;
  recommended: boolean;
  terms_url: string;
  type: 'wms' | 'xyz';
  kind: 'xyz' | 'wms' | 'terrarium';
  /** Semantic dataset category from sources.kind ('imagery' | 'dem' | 'landcover' | ...). */
  sourceKind: string;
  url: string;
  layers: string;
  format: string;
  maxZoom: number;
  bboxes: BBox[] | null;
  policy: SourcePolicy;
}

// Generous WGS84 [west, south, east, north] bounds per ISO region code (null = global/unbounded).
export const REGION_BBOXES: Record<string, BBox[] | null> = {
  WORLD: null,
  US: [
    [-125.5, 24.0, -66.5, 49.8],
    [-179.9, 51.0, -129.5, 71.8],
    [172.0, 51.0, 180.0, 56.0],
    [-161.0, 18.5, -154.5, 22.8],
    [-68.2, 17.5, -64.4, 18.8],
  ],
  'US-MA': [[-73.7, 41.1, -69.8, 43.0]],
  'US-CO': [[-109.3, 36.8, -101.8, 41.2]],
  'US-IN': [[-88.3, 37.6, -84.6, 41.9]],
  'US-KY': [[-89.8, 36.3, -81.8, 39.3]],
  NL: [[3.1, 50.6, 7.4, 53.7]],
  CH: [[5.8, 45.7, 10.7, 47.9]],
  FR: [
    [-5.5, 41.2, 9.8, 51.3],
    [-54.8, 2.0, -51.4, 6.0],
    [-63.3, 14.3, -60.7, 18.2],
    [55.1, -21.5, 55.9, -20.8],
    [44.9, -13.1, 45.4, -12.6],
    [-56.5, 46.7, -56.0, 47.2],
  ],
  ES: [
    [-9.5, 35.1, 4.6, 44.0],
    [-18.4, 27.5, -13.2, 29.6],
  ],
  JP: [[122.5, 20.0, 154.5, 45.8]],
  AT: [[9.4, 46.2, 17.3, 49.2]],
  PL: [[14.0, 48.9, 24.3, 55.0]],
  LU: [[5.6, 49.3, 6.7, 50.3]],
  'BE-VLG': [[2.4, 50.6, 6.0, 51.6]],
  'DE-BY': [[8.8, 47.1, 14.0, 50.7]],
  'DE-BE': [[13.0, 52.3, 13.9, 52.8]],
  'DE-NW': [[5.8, 50.2, 9.6, 52.7]],
  DE: [[5.8, 47.1, 15.2, 55.2]],
  FI: [[19.0, 59.4, 31.8, 70.2]],
  DK: [[7.9, 54.4, 15.4, 57.9]],
  NO: [[4.3, 57.8, 31.5, 71.4]],
  SE: [[10.8, 55.2, 24.3, 69.2]],
  EE: [[21.6, 57.4, 28.4, 59.9]],
  LV: [[20.8, 55.6, 28.4, 58.2]],
  'GB-ENG': [[-6.5, 49.8, 2.0, 56.0]],
  NZ: [[166.0, -47.5, 179.0, -34.0]],
  'CA-ON': [[-95.4, 41.5, -74.2, 57.0]],
  'CA-QC': [[-79.9, 44.9, -56.9, 62.7]],
  CA: [[-141.5, 41.5, -52.0, 83.5]],
  'AU-NSW': [[140.8, -37.7, 153.8, -28.0]],
};

export function parseBBoxes(str?: string | null): BBox[] | null {
  if (!str) return null;
  const boxes = String(str)
    .split(';')
    .map((p) => p.trim().split(/[\s,]+/).map(Number))
    .filter((b): b is BBox => b.length === 4 && b.every(Number.isFinite));
  return boxes.length ? boxes : null;
}

export function regionBBoxes(region?: string | null): BBox[] | null {
  if (!region) return null;
  if (Object.prototype.hasOwnProperty.call(REGION_BBOXES, region)) return REGION_BBOXES[region];
  const base = region.split('-')[0];
  return Object.prototype.hasOwnProperty.call(REGION_BBOXES, base) ? REGION_BBOXES[base] : null;
}

export function pointInBBoxes(bboxes: BBox[] | null, lat: number, lon: number): boolean {
  return !bboxes || bboxes.some(([w, s, e, n]) => lon >= w && lon <= e && lat >= s && lat <= n);
}

export function boxesIntersect(bboxes: BBox[] | null, [w2, s2, e2, n2]: BBox): boolean {
  return !bboxes || bboxes.some(([w, s, e, n]) => w <= e2 && e >= w2 && s <= n2 && n >= s2);
}

export function policyFor(automatedDownload: string | null | undefined): SourcePolicy {
  const a = automatedDownload || 'unknown';
  if (a === 'no' || a === 'tool_only') {
    return {
      level: 'blocked',
      conc: 1,
      delay: 1000,
      cap: 0,
      msg: "Automated download is not allowed or only possible with the provider's own tool. Get permission first.",
    };
  }
  if (a === 'yes') return { level: 'ok', conc: 6, delay: 0, cap: 250000, msg: '' };
  if (a === 'yes_fair_use') {
    return {
      level: 'ok',
      conc: 2,
      delay: 200,
      cap: 25000,
      msg: 'Commercial use permitted; keep automated tile requests modest (provider fair-use rate limit).',
    };
  }
  if (a === 'limited_fair_use') {
    return {
      level: 'caution',
      conc: 1,
      delay: 500,
      cap: 5000,
      msg: "Fair-use only: keep it small and slow. Prefer the provider's bulk copy for larger areas.",
    };
  }
  if (a === 'unknown') {
    return {
      level: 'caution',
      conc: 2,
      delay: 300,
      cap: 10000,
      msg: 'Automation policy not verified. Keep it small and check the terms.',
    };
  }
  return {
    level: 'caution',
    conc: 2,
    delay: 250,
    cap: 20000,
    msg: 'Fair use / key / non-commercial conditions apply. Check the licence before using the result in the app.',
  };
}

export function isRecommended(r: {
  commercial_redistribution?: string | null;
  pipeline_role?: string | null;
  automated_download?: string | null;
}): boolean {
  const policy = policyFor(r.automated_download);
  return (
    (r.commercial_redistribution ?? 'check') === 'yes' &&
    policy.level !== 'blocked' &&
    r.pipeline_role !== 'avoid' &&
    r.pipeline_role !== 'check_legal'
  );
}

/** Parses the finest ground resolution (m/px) from strings like '0.15', '0.3-1.0', or '10'. */
export function parseResolutionM(res?: string | number | null): number {
  if (typeof res === 'number' && Number.isFinite(res) && res > 0) return res;
  const m = /(\d+(?:\.\d+)?)/.exec(String(res ?? ''));
  return m ? Number(m[1]) : 9999;
}

/** Specificity rank: 0 = state/province (US-MA), 1 = country (US, FR), 2 = global (WORLD). */
export function regionSpecificity(region?: string | null): number {
  const r = (region ?? '').trim().toUpperCase();
  if (!r || r === 'WORLD' || r === 'GLOBAL') return 2;
  return r.includes('-') ? 0 : 1;
}

/**
 * Sorts tile sources so the sharpest, most local, recommended imagery appears first:
 * recommended → imagery before DEM → regional before global → finest m/px → highest maxZoom.
 */
export function compareTileSources(
  a: Pick<TileSource, 'recommended' | 'sourceKind' | 'region' | 'resolution_m' | 'maxZoom' | 'name'>,
  b: Pick<TileSource, 'recommended' | 'sourceKind' | 'region' | 'resolution_m' | 'maxZoom' | 'name'>,
): number {
  if (a.recommended !== b.recommended) return a.recommended ? -1 : 1;
  const aImg = a.sourceKind === 'imagery' ? 0 : 1;
  const bImg = b.sourceKind === 'imagery' ? 0 : 1;
  if (aImg !== bImg) return aImg - bImg;
  const specDiff = regionSpecificity(a.region) - regionSpecificity(b.region);
  if (specDiff !== 0) return specDiff;
  const resDiff = parseResolutionM(a.resolution_m) - parseResolutionM(b.resolution_m);
  if (Math.abs(resDiff) > 1e-6) return resDiff;
  if (a.maxZoom !== b.maxZoom) return b.maxZoom - a.maxZoom;
  return a.name.localeCompare(b.name);
}

export function toTileSources(rows: SourceRecord[]): TileSource[] {
  return rows
    .filter(
      (r) =>
        (r.sample_type === 'xyz' || r.sample_type === 'wms' || r.sample_type === 'terrarium') &&
        Boolean(r.sample_url),
    )
    .map((r) => {
      const kind = r.sample_type as 'xyz' | 'wms' | 'terrarium';
      const policy = policyFor(r.automated_download);
      return {
        id: r.id,
        name: r.name,
        provider: r.provider ?? '',
        region: r.region ?? '',
        coverage: r.coverage ?? '',
        resolution_m: r.resolution_m != null ? String(r.resolution_m) : '',
        licence: r.licence ?? '',
        commercial_redistribution: r.commercial_redistribution ?? 'check',
        attribution_required: r.attribution_required ?? '',
        attribution_text: r.credit ?? '',
        automated_download: r.automated_download ?? 'unknown',
        automation_notes: r.automation_notes ?? '',
        pipeline_role: r.pipeline_role ?? '',
        project_impact: r.project_impact ?? '',
        recommended: isRecommended(r),
        terms_url: r.terms_url ?? '',
        type: (kind === 'wms' ? 'wms' : 'xyz') as 'wms' | 'xyz',
        kind,
        sourceKind: r.kind || (kind === 'terrarium' ? 'dem' : 'imagery'),
        url: r.sample_url as string,
        layers: r.sample_layers ?? '',
        format: r.sample_format ?? '',
        maxZoom: Number(r.sample_max_native_zoom) || (kind === 'terrarium' ? 15 : kind === 'wms' ? 17 : 19),
        bboxes: parseBBoxes(r.sample_bbox) || regionBBoxes(r.region),
        policy,
      };
    })
    .sort(compareTileSources);
}

export function loadTileSourcesFromDb(db: DatabaseSync): TileSource[] {
  const rows = db
    .prepare(
      `SELECT * FROM sources
       WHERE sample_type IN ('xyz', 'wms', 'terrarium')
         AND sample_url IS NOT NULL AND sample_url != ''
       ORDER BY name`,
    )
    .all() as unknown as SourceRecord[];
  return toTileSources(rows);
}

export function publicSource(s: TileSource): Omit<TileSource, 'url'> {
  const { url: _url, ...rest } = s;
  return rest;
}
