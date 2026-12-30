// Latitude and longitude to UTM (the northern half), metres: the maps that the United States' finest heights and
// photos come in. By Krüger's series to the third order: right to a millimetre in a zone and its neighbours' edges.
const A = 6378137, F = 1 / 298.257222101, N = F / (2 - F), R = A / (1 + N) * (1 + N ** 2 / 4 + N ** 4 / 64), K = 0.9996, EAST = 500000;
const SERIES = [N / 2 - 2 * N ** 2 / 3 + 5 * N ** 3 / 16, 13 * N ** 2 / 48 - 3 * N ** 3 / 5, 61 * N ** 3 / 240];
const E = 2 * Math.sqrt(N) / (1 + N);

/** Metres east (500,000 on the zone's middle) and north of the equator. */
export function toUtm(lat: number, lon: number, zone: number): [east: number, north: number] {
  const s = Math.sin(lat * Math.PI / 180), l = (lon - (zone * 6 - 183)) * Math.PI / 180, t = Math.sinh(Math.atanh(s) - E * Math.atanh(E * s));
  const xi = Math.atan2(t, Math.cos(l)), eta = Math.asinh(Math.sin(l) / Math.hypot(t, Math.cos(l)));
  let x = eta, y = xi;
  SERIES.forEach((a, k) => { const m = 2 * (k + 1); x += a * Math.cos(m * xi) * Math.sinh(m * eta); y += a * Math.sin(m * xi) * Math.cosh(m * eta); });
  return [EAST + K * R * x, K * R * y];
}
