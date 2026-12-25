// Extracts global airport taxiways, aprons, helipads, and gates from the OpenFreeMap z14
// MVT `aeroway` layer (reusing the same cached .pbf tiles as openFreeMapBuildings.ts, ODbL 1.0)
// and encodes them into our compact FLWA binary format (packages/core/src/worldAeroways.ts).
import {
  decodeMvtGeometryRings, decodeMvtValue, fetchCachedOpenFreeMapPbf, PbReader,
} from './openFreeMapBuildings.ts';
import { scannedBridges } from './scanned.ts';
import { gateStands } from './stands.ts';
import { tileClearings } from './treeClearings.ts';
import {
  encodeWorldAeroways, tileBounds, type TileKey, type WorldAeroways, type WorldApron,
  type WorldGate, type WorldHelipad, type WorldTaxiway,
} from './simCore.ts';

type Pt = [number, number];

interface RawAerowayFeature {
  type: number; // 1 = POINT, 2 = LINESTRING, 3 = POLYGON
  cls: string;
  ref: string;
  rings: Pt[][];
  extent: number;
}

function decodeAerowayLayer(buf: Buffer): RawAerowayFeature[] {
  const r = new PbReader(buf);
  let name = '';
  let extent = 4096;
  const keys: string[] = [];
  const values: (string | number | boolean | undefined)[] = [];
  const rawFeatures: Buffer[] = [];

  while (r.pos < r.end) {
    const tag = r.varint();
    const field = tag >>> 3, wire = tag & 7;
    if (field === 1 && wire === 2) name = r.bytes().toString('utf8');
    else if (field === 2 && wire === 2) rawFeatures.push(r.bytes());
    else if (field === 3 && wire === 2) keys.push(r.bytes().toString('utf8'));
    else if (field === 4 && wire === 2) values.push(decodeMvtValue(r.bytes()));
    else if (field === 5 && wire === 0) extent = r.varint();
    else r.skip(wire);
  }
  if (name !== 'aeroway') return [];

  const clsKey = keys.indexOf('class');
  const refKey = keys.indexOf('ref');
  const out: RawAerowayFeature[] = [];

  for (const raw of rawFeatures) {
    const fr = new PbReader(raw);
    let type = 0;
    const tags: number[] = [];
    const geom: number[] = [];
    while (fr.pos < fr.end) {
      const tag = fr.varint();
      const field = tag >>> 3, wire = tag & 7;
      if (field === 2 && wire === 2) {
        const sub = new PbReader(fr.bytes());
        while (sub.pos < sub.end) tags.push(sub.varint());
      } else if (field === 3 && wire === 0) {
        type = fr.varint();
      } else if (field === 4 && wire === 2) {
        const sub = new PbReader(fr.bytes());
        while (sub.pos < sub.end) geom.push(sub.varint());
      } else {
        fr.skip(wire);
      }
    }
    if (!type || !geom.length) continue;
    let cls = '';
    let ref = '';
    for (let t = 0; t + 1 < tags.length; t += 2) {
      if (tags[t] === clsKey && typeof values[tags[t + 1]] === 'string') cls = values[tags[t + 1]] as string;
      if (tags[t] === refKey && typeof values[tags[t + 1]] === 'string') ref = values[tags[t + 1]] as string;
    }
    if (cls !== 'taxiway' && cls !== 'apron' && cls !== 'helipad' && cls !== 'gate') continue;
    const rings = decodeMvtGeometryRings(geom);
    if (rings.length) out.push({ type, cls, ref, rings, extent });
  }
  return out;
}

function decodeMvtAeroways(pbf: Buffer): RawAerowayFeature[] {
  const r = new PbReader(pbf);
  while (r.pos < r.end) {
    const tag = r.varint();
    const field = tag >>> 3, wire = tag & 7;
    if (field === 3 && wire === 2) {
      const feats = decodeAerowayLayer(r.bytes());
      if (feats.length) return feats;
    } else {
      r.skip(wire);
    }
  }
  return [];
}

/** Signed area in MVT screen space (y down): > 0 means outer polygon ring. */
function ringArea(pts: readonly Pt[]): number {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    a += pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
  }
  return a / 2;
}

/** Sutherland-Hodgman polygon clip against the unit square [0, 1] x [0, 1] so adjacent tiles never overlap. */
function clipPolygonToUnit(ring: readonly Pt[]): Pt[] {
  const clipEdge = (
    pts: readonly Pt[],
    inside: (p: Pt) => boolean,
    intersect: (a: Pt, b: Pt) => Pt,
  ): Pt[] => {
    const out: Pt[] = [];
    if (!pts.length) return out;
    let prev = pts[pts.length - 1];
    let prevIn = inside(prev);
    for (const cur of pts) {
      const curIn = inside(cur);
      if (curIn) {
        if (!prevIn) out.push(intersect(prev, cur));
        out.push(cur);
      } else if (prevIn) {
        out.push(intersect(prev, cur));
      }
      prev = cur;
      prevIn = curIn;
    }
    return out;
  };
  const lerp = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  let pts: Pt[] = [...ring];
  pts = clipEdge(pts, (p) => p[0] >= 0, (a, b) => lerp(a, b, (0 - a[0]) / (b[0] - a[0])));
  pts = clipEdge(pts, (p) => p[0] <= 1, (a, b) => lerp(a, b, (1 - a[0]) / (b[0] - a[0])));
  pts = clipEdge(pts, (p) => p[1] >= 0, (a, b) => lerp(a, b, (0 - a[1]) / (b[1] - a[1])));
  pts = clipEdge(pts, (p) => p[1] <= 1, (a, b) => lerp(a, b, (1 - a[1]) / (b[1] - a[1])));
  return dedupePoints(pts, 1e-4, true);
}

/** Liang-Barsky segment clip to [min, max] x [min, max]. */
function clipSegment(a: Pt, b: Pt, min: number, max: number): [Pt, Pt] | null {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  let t0 = 0, t1 = 1;
  const checks: [number, number][] = [
    [-dx, a[0] - min],
    [dx, max - a[0]],
    [-dy, a[1] - min],
    [dy, max - a[1]],
  ];
  for (const [p, q] of checks) {
    if (Math.abs(p) < 1e-12) {
      if (q < 0) return null;
    } else {
      const t = q / p;
      if (p < 0) {
        if (t > t1) return null;
        if (t > t0) t0 = t;
      } else {
        if (t < t0) return null;
        if (t < t1) t1 = t;
      }
    }
  }
  return [
    [a[0] + dx * t0, a[1] + dy * t0],
    [a[0] + dx * t1, a[1] + dy * t1],
  ];
}

/** Clips a polyline into sub-polylines inside [-pad, 1 + pad] so MVT tile buffers aren't double-drawn. */
function clipPolyline(pts: readonly Pt[], pad = 0.002): Pt[][] {
  const min = -pad, max = 1 + pad;
  const chains: Pt[][] = [];
  let cur: Pt[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const seg = clipSegment(pts[i], pts[i + 1], min, max);
    if (!seg) {
      if (cur.length >= 2) chains.push(dedupePoints(cur, 1e-4, false));
      cur = [];
      continue;
    }
    if (!cur.length) {
      cur.push(seg[0], seg[1]);
    } else {
      const last = cur[cur.length - 1];
      if (Math.hypot(last[0] - seg[0][0], last[1] - seg[0][1]) < 1e-4) {
        cur.push(seg[1]);
      } else {
        if (cur.length >= 2) chains.push(dedupePoints(cur, 1e-4, false));
        cur = [seg[0], seg[1]];
      }
    }
  }
  if (cur.length >= 2) chains.push(dedupePoints(cur, 1e-4, false));
  return chains.filter((c) => c.length >= 2);
}

function dedupePoints(pts: readonly Pt[], eps: number, closed: boolean): Pt[] {
  const out: Pt[] = [];
  for (const p of pts) {
    const prev = out[out.length - 1];
    if (!prev || Math.hypot(p[0] - prev[0], p[1] - prev[1]) > eps) out.push(p);
  }
  if (closed && out.length > 2) {
    const first = out[0], last = out[out.length - 1];
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) <= eps) out.pop();
  }
  return out;
}

/** Bakes a single z14 OpenFreeMap MVT tile's aeroway layer into an FLWA binary buffer. */
export async function bakeSingleOpenFreeMapAerowayTile(tile: TileKey): Promise<Uint8Array> {
  const empty: WorldAeroways = { taxiways: [], aprons: [], helipads: [], gates: [] };
  const pbf = await fetchCachedOpenFreeMapPbf(tile);
  if (!pbf) return encodeWorldAeroways(empty);
  const raw = decodeMvtAeroways(pbf);
  if (!raw.length) return encodeWorldAeroways(empty);

  const { west, east, south, north } = tileBounds(tile);
  const midLat = ((south + north) / 2) * Math.PI / 180;
  const tileW = Math.max(1, (east - west) * 111320 * Math.cos(midLat));
  const tileH = Math.max(1, (north - south) * 111320);

  const taxiways: WorldTaxiway[] = [];
  const aprons: WorldApron[] = [];
  const helipads: WorldHelipad[] = [];
  const gates: WorldGate[] = [];

  for (const feat of raw) {
    const ext = feat.extent || 4096;
    if (feat.cls === 'taxiway' && feat.type === 2) {
      for (const line of feat.rings) {
        if (line.length < 2) continue;
        const uv: Pt[] = line.map(([mx, my]) => [mx / ext, 1 - my / ext]);
        for (const clipped of clipPolyline(uv)) {
          taxiways.push({
            surface: 'asphalt',
            width: 0, // inherit airport-appropriate default width
            ref: feat.ref.slice(0, 12),
            points: clipped,
          });
        }
      }
    } else if (feat.cls === 'apron' && feat.type === 3) {
      for (const ring of feat.rings) {
        if (ring.length < 3) continue;
        if (ringArea(ring) <= 0) continue; // skip holes
        const uv: Pt[] = ring.map(([mx, my]) => [mx / ext, 1 - my / ext]);
        const clipped = clipPolygonToUnit(uv);
        if (clipped.length < 3) continue;
        const areaM2 = Math.abs(ringArea(clipped)) * tileW * tileH;
        if (areaM2 < 25) continue;
        aprons.push({ surface: 'concrete', ring: clipped });
      }
    } else if (feat.cls === 'helipad') {
      if (feat.type === 1) {
        for (const grp of feat.rings) {
          for (const [mx, my] of grp) {
            const u = mx / ext, v = 1 - my / ext;
            if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
            helipads.push({ u, v, radius: 10, ref: feat.ref.slice(0, 12) });
          }
        }
      } else if (feat.type === 3) {
        for (const ring of feat.rings) {
          if (ring.length < 3 || ringArea(ring) <= 0) continue;
          let sx = 0, sy = 0, minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
          for (const [mx, my] of ring) {
            sx += mx; sy += my;
            if (mx < minX) minX = mx; if (mx > maxX) maxX = mx;
            if (my < minY) minY = my; if (my > maxY) maxY = my;
          }
          const u = (sx / ring.length) / ext;
          const v = 1 - (sy / ring.length) / ext;
          if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
          const rx = ((maxX - minX) / ext) * tileW / 2;
          const ry = ((maxY - minY) / ext) * tileH / 2;
          const radius = Math.max(5, Math.min(35, (rx + ry) / 2));
          helipads.push({ u, v, radius, ref: feat.ref.slice(0, 12) });
        }
      }
    } else if (feat.cls === 'gate' && feat.type === 1) {
      for (const grp of feat.rings) {
        for (const [mx, my] of grp) {
          const u = mx / ext, v = 1 - my / ext;
          if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
          gates.push({ u, v, ref: feat.ref.slice(0, 12) });
        }
      }
    }
  }

  if (gates.length) {
    const { extent, buildings, roads } = await tileClearings(tile);
    const place = ([u, v]: Pt): Pt => [u * tileW, v * tileH], line = (pts: readonly (readonly [number, number])[]) => pts.map(([mx, my]) => place([mx / extent, 1 - my / extent]));
    gateStands({
      gates: gates.map((g) => place([g.u, g.v])), buildings: buildings.flat().map(line),
      bridges: scannedBridges().filter((r) => r.some(([lon, lat]) => lon > west && lon < east && lat > south && lat < north))
        .map((r) => r.map(([lon, lat]) => place([(lon - west) / (east - west), (lat - south) / (north - south)]))),
      taxiways: taxiways.map((t) => t.points.map(place)), aprons: aprons.map((a) => a.ring.map(place)),
      streets: roads.filter((r) => r.kind !== 'service' && r.kind !== 'rail' && !r.bridge).map((r) => line(r.line)),
      within: { x0: 0, z0: 0, x1: tileW, z1: tileH },
    }).forEach((s, i) => { if (s) gates[i].stand = { u: s.x / tileW, v: s.z / tileH, heading: s.heading, size: s.size }; });
  }
  return encodeWorldAeroways({ taxiways, aprons, helipads, gates });
}
