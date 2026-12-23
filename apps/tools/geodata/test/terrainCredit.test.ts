import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TERRAIN_TILES_ATTRIBUTION, terrainTilesAttribution, terrainTilesCredit } from '../src/place/terrainCredit.ts';

test('Terrain Tiles: 3DEP is credited only in the United States; every region is in ATTRIBUTION.txt', () => {
  assert.match(terrainTilesCredit(true), /3DEP/);
  assert.doesNotMatch(terrainTilesCredit(false), /3DEP/);
  for (const credit of [terrainTilesCredit(true), terrainTilesCredit(false)]) assert.match(credit, /GMTED2010 and SRTM.*U\.S\. Geological Survey.*ETOPO1/);
  const text = terrainTilesAttribution();
  assert.equal(TERRAIN_TILES_ATTRIBUTION.length, 11);
  for (const line of TERRAIN_TILES_ATTRIBUTION) assert.ok(text.includes(`* ${line}`), line);
  for (const region of ['ArcticDEM', 'Australia', 'Austria', 'Canada', 'Europe', 'ETOPO1', 'Mexico', 'New Zealand', 'Norway', 'United Kingdom', 'United States']) {
    assert.ok(TERRAIN_TILES_ATTRIBUTION.some((line) => line.includes(region)), region);
  }
});
