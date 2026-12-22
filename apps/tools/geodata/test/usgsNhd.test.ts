import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildWater, type FeatureRecipe } from '../src/place/features.ts';
import { regionalDefaultsFor } from '../src/place/recipes.ts';
import { localToGeo, type GeoPoint } from '../src/place/simCore.ts';
import {
  fetchNhdWater, nhdQueryUrl, rasterizeNhdFeatures, USGS_NHD_LAYERS, USGS_NHD_MARSH_FTYPE, USGS_NHD_SOURCE_ID,
  type NhdFeature,
} from '../src/place/usgsNhd.ts';

const ORIGIN: GeoPoint = { lat: 42.0983, lon: -70.6722 };

function rectRing(x0: number, z0: number, x1: number, z1: number): [number, number][] {
  const pts: [number, number][] = [
    [x0, z0], [x1, z0], [x1, z1], [x0, z1], [x0, z0],
  ];
  return pts.map(([x, z]) => {
    const [lat, lon] = localToGeo(ORIGIN, x, z);
    return [lon, lat];
  });
}

test('nhdQueryUrl targets layers 9 and 12 and filters out SwampMarsh (FType 466)', () => {
  const url = nhdQueryUrl(9, { south: 42, west: -71, north: 42.2, east: -70.5 }, 1000);
  assert.match(url, /nhd\/MapServer\/9\/query\?/);
  assert.ok(url.includes('where=FTYPE+%3C%3E+466'));
  assert.ok(url.includes('resultOffset=1000'));
  assert.deepEqual([...USGS_NHD_LAYERS], [9, 12]);
});

test('rasterizeNhdFeatures fills polygons, respects island holes, and skips marshes (FType 466)', () => {
  const features: NhdFeature[] = [
    // Lake with an island hole in the middle
    {
      attributes: { FTYPE: 390 },
      geometry: {
        rings: [
          rectRing(-30, -30, 30, 30),
          rectRing(-10, -10, 10, 10),
        ],
      },
    },
    // SwampMarsh (FType 466) should be ignored even if returned
    {
      attributes: { FTYPE: USGS_NHD_MARSH_FTYPE },
      geometry: { rings: [rectRing(40, -20, 60, 20)] },
    },
  ];
  const reach = 80, cell = 5, n = (2 * reach) / cell;
  const { wet, polygons } = rasterizeNhdFeatures(features, ORIGIN, reach, cell);
  assert.equal(polygons, 1);

  const at = (x: number, z: number) => {
    const i = Math.floor((x + reach) / cell);
    const j = Math.floor((z + reach) / cell);
    return wet[j * n + i];
  };
  assert.equal(at(-20, 0), 1, 'inside lake ring');
  assert.equal(at(20, 0), 1, 'inside lake ring east');
  assert.equal(at(0, 0), 0, 'dry island inside hole');
  assert.equal(at(50, 0), 0, 'marsh excluded');
  assert.equal(at(-60, 0), 0, 'outside lake');
});

test('fetchNhdWater paginates across layers 9 and 12', async () => {
  const seen: string[] = [];
  const { polygons } = await fetchNhdWater('marshfield', ORIGIN, 100, 5, async (key) => {
    seen.push(key);
    if (key === 'marshfield/nhd-l9-0.json') {
      return {
        features: [{ attributes: { FTYPE: 460 }, geometry: { rings: [rectRing(-20, -20, 20, 20)] } }],
        exceededTransferLimit: true,
      };
    }
    if (key === 'marshfield/nhd-l9-1.json') {
      return { features: [], exceededTransferLimit: false };
    }
    return {
      features: [{ attributes: { FTYPE: 390 }, geometry: { rings: [rectRing(30, 30, 50, 50)] } }],
      exceededTransferLimit: false,
    };
  });
  assert.deepEqual(seen, ['marshfield/nhd-l9-0.json', 'marshfield/nhd-l9-1.json', 'marshfield/nhd-l12-0.json']);
  assert.equal(polygons, 2);
});

test('buildWater uses USGS NHD on success and falls back to landCoverSourceId on 502 error', async () => {
  const outDir = mkdtempSync(join(tmpdir(), 'geodata-nhd-'));
  try {
    const recipe: FeatureRecipe = {
      landCoverKind: 'esa-worldcover',
      landCoverSourceId: 'world-esa-worldcover',
      forest: {},
      water: [80],
      waterSource: 'usgs-nhd',
      buildingReach: 0,
      treeReach: 0,
      waterReach: 50,
      airport: () => false,
      treeless: () => false,
    };

    const ok = await buildWater(
      { slug: 'test-ok', origin: ORIGIN, outDir },
      recipe,
      undefined,
      async () => ({ features: [{ attributes: { FTYPE: 390 }, geometry: { rings: [rectRing(-15, -15, 15, 15)] } }] }),
    );
    assert.equal(ok.waterSourceId, USGS_NHD_SOURCE_ID);
    const grid = JSON.parse(readFileSync(join(outDir, 'water.json'), 'utf8')) as { rows: number[][] };
    assert.ok(grid.rows.some((r) => r.length > 0));

    // When NHD fails (e.g. 502), buildWater falls back to the land-cover source.
    const fakeEsa = { preloadBBox: async () => {}, sample: () => 80 };
    const fallback = await buildWater(
      { slug: 'test-502', origin: ORIGIN, outDir },
      recipe,
      fakeEsa as never,
      async () => { throw new Error('502 Bad Gateway'); },
    );
    assert.equal(fallback.waterSourceId, 'world-esa-worldcover');
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
});

test('US regional defaults enable USGS NHD water while non-US places stay on ESA', () => {
  const ma = regionalDefaultsFor('MA', 'US');
  const us = regionalDefaultsFor('CA', 'US');
  const eu = regionalDefaultsFor(null, 'FR');
  assert.equal(ma?.features([]).waterSource, 'usgs-nhd');
  assert.equal(us?.features([]).waterSource, 'usgs-nhd');
  assert.equal(eu?.features([]).waterSource, undefined);
});
