// Massachusetts State Plane, mainland (EPSG:2249, US survey feet): the Lambert conformal conic
// that Boston's own models are in, to and from degrees.
const FOOT = 1200 / 3937, A = 6378137, F = 1 / 298.257222101, E = Math.sqrt(2 * F - F * F), RAD = Math.PI / 180;
const EAST0 = 200000, NORTH0 = 750000, LON0 = -71.5 * RAD;
const m = (phi: number) => Math.cos(phi) / Math.sqrt(1 - (E * Math.sin(phi)) ** 2);
const t = (phi: number) => Math.tan(Math.PI / 4 - phi / 2) / ((1 - E * Math.sin(phi)) / (1 + E * Math.sin(phi))) ** (E / 2);
const P1 = (41 + 43 / 60) * RAD, P2 = (42 + 41 / 60) * RAD;
const N = Math.log(m(P1) / m(P2)) / Math.log(t(P1) / t(P2)), C = A * m(P1) / (N * t(P1) ** N), RHO0 = C * t(41 * RAD) ** N;

export function toStatePlane(lat: number, lon: number): [number, number] {
  const rho = C * t(lat * RAD) ** N, theta = N * (lon * RAD - LON0);
  return [(EAST0 + rho * Math.sin(theta)) / FOOT, (NORTH0 + RHO0 - rho * Math.cos(theta)) / FOOT];
}

export function fromStatePlane(x: number, y: number): { lat: number; lon: number } {
  const e = x * FOOT - EAST0, n = RHO0 - (y * FOOT - NORTH0);
  const at = (Math.hypot(e, n) / C) ** (1 / N);
  let phi = Math.PI / 2 - 2 * Math.atan(at);
  for (let i = 0; i < 6; i++) phi = Math.PI / 2 - 2 * Math.atan(at * ((1 - E * Math.sin(phi)) / (1 + E * Math.sin(phi))) ** (E / 2));
  return { lat: phi / RAD, lon: (Math.atan2(e, n) / N + LON0) / RAD };
}
