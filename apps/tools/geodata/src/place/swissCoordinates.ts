// Swiss map coordinates (LV95: east, north, m) to WGS84 degrees, by swisstopo's own exact formulas: an oblique
// Mercator map on Bessel's ellipsoid, then three shifts to the GPS one. Good to a few cm.
const RAD = Math.PI / 180, A = 6377397.155, E2 = 0.006674372230614, E = Math.sqrt(E2);
const LAT0 = (46 + 57 / 60 + 8.66 / 3600) * RAD, LON0 = (7 + 26 / 60 + 22.5 / 3600) * RAD;
const SHIFT = [674.374, 15.056, 405.346] as const, A_GPS = 6378137, E2_GPS = 0.00669437999014;

const R = A * Math.sqrt(1 - E2) / (1 - E2 * Math.sin(LAT0) ** 2), ALPHA = Math.sqrt(1 + E2 / (1 - E2) * Math.cos(LAT0) ** 4), B0 = Math.asin(Math.sin(LAT0) / ALPHA);
const lnTan = (a: number) => Math.log(Math.tan(Math.PI / 4 + a / 2));
const K = lnTan(B0) - ALPHA * lnTan(LAT0) + ALPHA * E / 2 * Math.log((1 + E * Math.sin(LAT0)) / (1 - E * Math.sin(LAT0)));

export function fromLv95(east: number, north: number): { lat: number; lon: number } {
  const l = (east - 2600000) / R, b = 2 * (Math.atan(Math.exp((north - 1200000) / R)) - Math.PI / 4);
  const ball = Math.asin(Math.cos(B0) * Math.sin(b) + Math.sin(B0) * Math.cos(b) * Math.cos(l));
  const lon = LON0 + Math.atan2(Math.sin(l), Math.cos(B0) * Math.cos(l) - Math.sin(B0) * Math.tan(b)) / ALPHA;
  let lat = ball;
  for (let i = 0; i < 6; i++) lat = 2 * Math.atan(Math.exp((lnTan(ball) - K) / ALPHA + E * lnTan(Math.asin(E * Math.sin(lat))))) - Math.PI / 2;
  const n = A / Math.sqrt(1 - E2 * Math.sin(lat) ** 2);
  const x = n * Math.cos(lat) * Math.cos(lon) + SHIFT[0], y = n * Math.cos(lat) * Math.sin(lon) + SHIFT[1], z = n * (1 - E2) * Math.sin(lat) + SHIFT[2], out = Math.hypot(x, y);
  let gps = Math.atan2(z, out * (1 - E2_GPS));
  for (let i = 0; i < 4; i++) gps = Math.atan2(z + E2_GPS * A_GPS / Math.sqrt(1 - E2_GPS * Math.sin(gps) ** 2) * Math.sin(gps), out);
  return { lat: gps / RAD, lon: Math.atan2(y, x) / RAD };
}

/** The other way, by swisstopo's short formulas: good to about a metre. */
export function toLv95(lat: number, lon: number): [east: number, north: number] {
  const p = (lat * 3600 - 169028.66) / 10000, l = (lon * 3600 - 26782.5) / 10000;
  return [
    2600072.37 + 211455.93 * l - 10938.51 * l * p - 0.36 * l * p ** 2 - 44.54 * l ** 3,
    1200147.07 + 308807.95 * p + 3745.25 * l ** 2 + 76.63 * p ** 2 - 194.56 * l ** 2 * p + 119.79 * p ** 3,
  ];
}
