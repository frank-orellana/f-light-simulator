import assert from 'node:assert/strict';
import { test } from 'node:test';
import { arrange, runFor, wayOf } from '../src/render/awayWalls.ts';

test('From anywhere, a run of the indices has every wall that faces the eye, the roofs, and nothing twice', () => {
  // One triangle a face, named by its number: walls every 5 degrees, at places in the box, and a few roofs.
  const box = { x0: -100, z0: -50, x1: 100, z1: 150 };
  const faces = Array.from({ length: 144 }, (_, i) => {
    const way = i * 5 * Math.PI / 180;
    return { nx: Math.sin(way), ny: 0, nz: Math.cos(way), x: [-100, 100, 0, 37][i % 4], z: [-50, 150, 20][i % 3] };
  });
  faces.splice(40, 0, ...[0, 1, 2].map(() => ({ nx: 0, ny: 1, nz: 0, x: 0, z: 0 })));
  const ways = faces.map((f) => wayOf(f.nx, f.ny, f.nz)), ends = faces.map((_, i) => 3 * i + 3);
  const arranged = arrange(new Uint16Array(faces.flatMap((_, i) => [i, i, i])), ways, ends), out = { start: 0, count: 0 };
  assert.equal(arranged.total, 3 * faces.length);
  let most = 0, drawn = 0, looks = 0;
  for (const away of [90, 160, 400, 3000]) for (let a = 0; a < 360; a += 3) {
    const x = away * Math.sin(a * Math.PI / 180), z = 50 + away * Math.cos(a * Math.PI / 180);
    runFor(arranged, box, x, z, out);
    assert.ok(out.start >= 0 && out.start + out.count <= arranged.indices.length);
    const list = [...arranged.indices.subarray(out.start, out.start + out.count)].filter((_, i) => i % 3 === 0), seen = new Set(list);
    assert.equal(seen.size, list.length, `twice, from ${a} degrees, ${away} m`);
    faces.forEach((f, i) => {
      if (f.ny || f.nx * (x - f.x) + f.nz * (z - f.z) > 0) assert.ok(seen.has(i), `face ${i} missing from ${a} degrees, ${away} m`);
    });
    most = Math.max(most, list.length);
    if (away === 3000) { drawn += list.length; looks++; }
  }
  assert.equal(most, faces.length, 'from inside its box, all');
  assert.ok(drawn / looks < 0.68 * faces.length, `far away not much more than half: ${drawn / looks} of ${faces.length}`);
});
