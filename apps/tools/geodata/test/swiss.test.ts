import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strToU8, zipSync } from 'fflate';
import { gmlBuildings } from '../src/place/cityGml.ts';
import { fromLv95 } from '../src/place/swissCoordinates.ts';

test('Swiss map coordinates come out as swisstopo\'s own service has them', () => {
  for (const [east, north, lat, lon] of [[2600000, 1200000, 46.951082876677, 7.438632495275], [2684800, 1256100, 47.450223226066, 8.563059155212], [2683400, 1247300, 47.371261459821, 8.542855960492]]) {
    const at = fromLv95(east, north);
    assert.ok(Math.abs(at.lat - lat) < 5e-7 && Math.abs(at.lon - lon) < 7e-7, `${at.lat}, ${at.lon}, not ${lat}, ${lon}`); // 5 cm
  }
});

test('buildings are read out of zipped CityGML: the solid where there is one, else the surfaces', () => {
  const face = (y: number) => `<gml:Polygon gml:id="p"><gml:exterior><gml:LinearRing><gml:posList>0 0 ${y} 1 0 ${y} 0 1 ${y} 0 0 ${y}</gml:posList></gml:LinearRing></gml:exterior></gml:Polygon>`;
  const kind = (k: string) => `<gen:stringAttribute name="OBJEKTART">\n<gen:value>${k}</gen:value></gen:stringAttribute>`;
  const roof = (y: number, k: string) => `<bldg:boundedBy><bldg:RoofSurface>${kind(k)}<bldg:lod2MultiSurface><gml:MultiSurface>${face(y)}</gml:MultiSurface></bldg:lod2MultiSurface></bldg:RoofSurface></bldg:boundedBy>`;
  const gml = `<core:CityModel><bldg:Building gml:id="A">${roof(5, 'Haus')}<bldg:lod2Solid><gml:Solid srsName="x"><gml:exterior>${face(5)}${face(0)}</gml:exterior></gml:Solid></bldg:lod2Solid></bldg:Building>
    <bldg:Building gml:id="B">${roof(7, 'Flugdach')}</bldg:Building></core:CityModel>`;
  const [a, b, ...more] = gmlBuildings(zipSync({ 'a.gml': strToU8(gml) }));
  assert.equal(more.length, 0);
  assert.deepEqual([a.id, a.values.OBJEKTART, a.triangles.length], ['A', 'Haus', 2]);
  assert.deepEqual([b.id, b.values.OBJEKTART, b.triangles], ['B', 'Flugdach', [[0, 0, 7, 1, 0, 7, 0, 1, 7]]]);
});

test('a larger face is cut into triangles that turn as it does, round its hole', () => {
  const ring = (kind: string, corners: number[][]) => `<gml:${kind}><gml:LinearRing><gml:posList>${[...corners, corners[0]].flat().join(' ')}</gml:posList></gml:LinearRing></gml:${kind}>`;
  const wall = [[0, 0, 0], [4, 0, 0], [4, 0, 3], [0, 0, 3]], door = [[1, 0, 1], [1, 0, 2], [2, 0, 2], [2, 0, 1]]; // looks south: -y
  for (const [corners, hole, way] of [[wall, door, -1], [[...wall].reverse(), [...door].reverse(), 1]] as const) {
    const [b] = gmlBuildings(zipSync({ 'a.gml': strToU8(`<bldg:Building gml:id="A"><gml:Polygon>${ring('exterior', corners)}${ring('interior', hole)}</gml:Polygon></bldg:Building>`) }));
    const areas = b.triangles.map((t) => ((t[5] - t[2]) * (t[6] - t[0]) - (t[3] - t[0]) * (t[8] - t[2])) / 2);
    assert.ok(areas.every((a) => a * way > 0), `${areas}`);
    assert.ok(Math.abs(areas.reduce((s, a) => s + a, 0) * way - 11) < 1e-9);
  }
});
