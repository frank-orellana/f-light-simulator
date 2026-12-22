// Formatting, place-frame geometry and the hash route, shared by the pages.
import { reactive } from 'vue';
import { i18n } from '../i18n/index.ts';

const locale = () => i18n.realCurrentLang;

export function bytes(b: number): string {
  if (b >= 1e9) return `${(b / 1e9).toFixed(1)} GB`;
  if (b >= 1e6) return `${(b / 1e6).toFixed(1)} MB`;
  return `${Math.max(0, Math.round(b / 1e3))} KB`;
}
export const mb = (b: number) => (b / 1e6).toFixed(1);
export const num = (n: number) => n.toLocaleString(locale());

/** A stored (UTC) time as a short date in this computer's zone; today shows the time. */
export function day(t: string | null | undefined): string {
  if (!t) return '—';
  const d = new Date(t);
  if (Number.isNaN(+d)) return '—';
  const today = new Date().toDateString() === d.toDateString();
  return today ? d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString(locale(), { month: 'short', day: 'numeric' });
}
export function when(t: string | null | undefined): string {
  if (!t) return '—';
  const d = new Date(t);
  return Number.isNaN(+d) ? '—' : d.toLocaleString(locale(), { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
}

/** Ground size of a pixel of a 256 px web tile at zoom z and latitude lat, m. */
export const metresPerPixel = (z: number, lat: number) => (156543.03 * Math.cos((lat * Math.PI) / 180)) / 2 ** z;
export function pixelText(m: number): string {
  if (m >= 1) return `${m >= 10 ? Math.round(m) : m.toFixed(1)} m`;
  return `${Math.round(m * 100)} cm`;
}
export const ftToM = (ft: number | null | undefined) => (ft == null ? null : Math.round(ft * 0.3048));
export const heading = (deg: number) => `${String(Math.round(((deg % 360) + 360) % 360)).padStart(3, '0')}°`;

/** [lat, lon] of metres east (x) and north (z) of a place's origin (core geoToLocal, reversed). */
export function toLatLon(o: { lat: number; lon: number }, x: number, z: number): [number, number] {
  const phi = (o.lat * Math.PI) / 180;
  const perLat = 111132.92 - 559.82 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi);
  const perLon = 111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi);
  return [o.lat + z / perLat, o.lon + x / perLon];
}
export function toLocal(o: { lat: number; lon: number }, lat: number, lon: number): [number, number] {
  const [lat1, lon1] = toLatLon(o, 1, 1);
  return [(lon - o.lon) / (lon1 - o.lon), (lat - o.lat) / (lat1 - o.lat)];
}

// ---------- route: #/places, #/place/<slug>/<step>, #/releases[/<content key>], #/sources, #/storage ----------

export const STEPS = ['overview', 'photos', 'areas', 'spots', 'scenery', 'build', 'release'] as const;
export type Step = (typeof STEPS)[number];
export type Route = { page: 'places' } | { page: 'sources' } | { page: 'storage' } | { page: 'releases'; focus: string } | { page: 'place'; slug: string; step: Step };

/** A hash typed by hand may not decode: it then means nothing. */
function decoded(part = ''): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return '';
  }
}
function parse(hash: string): Route {
  const [, page, slug, step] = hash.replace(/^#/, '').split('/');
  if (page === 'sources' || page === 'storage') return { page };
  if (page === 'releases') return { page, focus: decoded(slug) };
  if (page === 'place' && slug) return { page: 'place', slug, step: (STEPS as readonly string[]).includes(step) ? (step as Step) : 'overview' };
  return { page: 'places' };
}
export const route = reactive<{ r: Route }>({ r: parse(location.hash) });
window.addEventListener('hashchange', () => { route.r = parse(location.hash); });
export function go(r: Route): void {
  location.hash = r.page === 'place' ? `#/place/${r.slug}/${r.step}`
    : r.page === 'releases' && r.focus ? `#/releases/${encodeURIComponent(r.focus)}` : `#/${r.page}`;
}
