// Checks edits to the `sources` table made from the admin UI, before they reach SQLite.
import { isTileAddress } from './place/tiles.ts';
import type { SourceRecord } from './sources.ts';

export const VERIFICATION_LEVELS = ['verified_official', 'verified_secondary', 'partial', 'unverified'] as const;
export const SAMPLE_TYPES = ['xyz', 'wms', 'terrarium'] as const;

/** Free-text columns the UI may set. */
const TEXT_FIELDS = [
  'name',
  'kind',
  'coverage',
  'licence',
  'credit',
  'provider',
  'region',
  'notes',
  'automation_notes',
  'terms_url',
  'sample_layers',
  'sample_format',
  'project_impact',
] as const;

export type SourceEdit = Partial<SourceRecord>;
export interface SourceEditResult {
  fields: SourceEdit;
  errors: string[];
}

const ID = /^[a-z0-9][a-z0-9_-]{1,63}$/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function isRealDate(s: string): boolean {
  const m = DATE.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

/** Checks a `sample_bbox` string: boxes "west,south,east,north" separated by ";". */
export function bboxErrors(str: string): string[] {
  const parts = str.split(';').map((p) => p.trim()).filter(Boolean);
  if (!parts.length) return ['Bounding box is empty.'];
  const errors: string[] = [];
  parts.forEach((p, i) => {
    const n = p.split(/[\s,]+/).map(Number);
    const at = parts.length > 1 ? ` (box ${i + 1})` : '';
    if (n.length !== 4 || !n.every(Number.isFinite)) {
      errors.push(`Bounding box needs four numbers: west, south, east, north${at}.`);
      return;
    }
    const [w, s, e, nn] = n;
    if (w < -180 || e > 180 || s < -90 || nn > 90) errors.push(`Bounding box is outside the world${at}.`);
    if (w >= e) errors.push(`West must be less than east${at}.`);
    if (s >= nn) errors.push(`South must be less than north${at}.`);
  });
  return errors;
}

function str(v: unknown): string | null {
  if (v == null) return null;
  const s = String(v).trim();
  return s ? s : null;
}

function num(v: unknown): number | null | undefined {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

/**
 * Turns a body from the admin UI into columns to write. Only keys present in `body` are
 * returned, so a PATCH changes nothing else. With `creating`, `id`, `name` and a tile
 * endpoint are required.
 */
export function checkSourceEdit(body: Record<string, unknown>, creating = false): SourceEditResult {
  const fields: SourceEdit = {};
  const errors: string[] = [];
  const has = (k: string) => Object.prototype.hasOwnProperty.call(body, k);

  if (creating) {
    const id = str(body.id);
    if (!id || !ID.test(id)) errors.push('Id: 2 to 64 lowercase letters, digits, "-" or "_".');
    else fields.id = id;
    if (!str(body.name)) errors.push('Name is required.');
  }
  for (const k of TEXT_FIELDS) if (has(k)) (fields as Record<string, unknown>)[k] = str(body[k]);
  if (has('name') && !fields.name) errors.push('Name is required.');

  if (has('verified_on')) {
    const v = str(body.verified_on);
    if (v && !isRealDate(v)) errors.push('Verified on must be a date like 2026-12-15.');
    else fields.verified_on = v;
  }
  if (has('verification')) {
    const v = str(body.verification);
    if (v && !(VERIFICATION_LEVELS as readonly string[]).includes(v)) errors.push('Unknown verification level.');
    else fields.verification = v;
  }
  if (has('sample_bbox')) {
    const v = str(body.sample_bbox);
    const e = v ? bboxErrors(v) : [];
    if (e.length) errors.push(...e);
    else fields.sample_bbox = v;
  }
  if (has('sample_type')) {
    const v = str(body.sample_type);
    if (v && !(SAMPLE_TYPES as readonly string[]).includes(v)) errors.push('Type must be xyz, wms or terrarium.');
    else fields.sample_type = v;
  }
  if (has('sample_url')) {
    const v = str(body.sample_url);
    if (v && !/^https?:\/\//i.test(v)) errors.push('Tile URL must start with http:// or https://.');
    else fields.sample_url = v;
  }
  const type = fields.sample_type ?? str(body.sample_type);
  if (fields.sample_url && type !== 'wms' && !isTileAddress(fields.sample_url)) {
    errors.push('Tile URL needs {z}, {x} and {y}, or {bbox}.');
  }
  if (creating && (!fields.sample_type || !fields.sample_url)) errors.push('Type and tile URL are required.');

  const ranges: [keyof SourceRecord, string, number, number][] = [
    ['sample_lat', 'Test latitude', -85, 85],
    ['sample_lon', 'Test longitude', -180, 180],
    ['sample_zoom', 'Test zoom', 0, 22],
    ['sample_max_native_zoom', 'Max zoom', 0, 22],
  ];
  for (const [k, label, lo, hi] of ranges) {
    if (!has(k)) continue;
    const n = num(body[k]);
    if (n === undefined || (n !== null && (n < lo || n > hi))) errors.push(`${label} must be between ${lo} and ${hi}.`);
    else (fields as Record<string, unknown>)[k] = n;
  }
  return { fields, errors };
}

/** Where to test a source: its test point, else the middle of its first box, else 0,0. */
export function testPoint(r: SourceRecord, bboxes: [number, number, number, number][] | null): { lat: number; lon: number } {
  if (r.sample_lat != null && r.sample_lon != null) return { lat: Number(r.sample_lat), lon: Number(r.sample_lon) };
  if (bboxes?.length) {
    const [w, s, e, n] = bboxes[0];
    return { lat: (s + n) / 2, lon: (w + e) / 2 };
  }
  return { lat: 0, lon: 0 };
}
