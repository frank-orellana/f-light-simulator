// The tunnels through the world's ground (core tunnels.ts), a mesh each: the road, the walls and vault, and
// the walls round its mouths and cuttings. The ground's own triangles are cut for them in worldTerrain.ts.
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { heightAt, type FieldMap } from '@f-light/core/map';
import { LINING, placeIn, roadAt, tunnelWalls, vaultAt, type Bore } from '@f-light/core/tunnels';
import { Footing, type BuildQueue } from './buildQueue';
import { noShine } from './noShine';
import { Decks } from './worldPiers';

/** How far they are drawn, seconds between looks, and the ground's change that has one built again, m. */
const REACH = 8000, EVERY = 1, MOVED = 0.3;
const CONCRETE = [0.6, 0.57, 0.51], VAULT = [1.1, 1.05, 0.95], TILES = [0.95, 0.92, 0.82], ROAD = [0.2, 0.2, 0.205], PAINT = [0.75, 0.75, 0.72];
/** Brighter than white: they shine. */
const LAMP = [6, 5.2, 3.8];
/** Faces across the vault; the lanes' lines: their width, and a stroke and the gap after it, m. */
const ARC = 14, LINE = 0.15, STROKE = 3, GAP = 9;

function build(b: Bore, { mouths, cuttings }: ReturnType<typeof tunnelWalls>, scene: Scene): Mesh {
  const { tunnel: { width, crown, cutting, lanes }, length } = b, half = width / 2, [mx, mz] = placeIn(b, length / 2, 0), out = new Decks(mx, mz);
  /** A place along and across, over the road; from the mesh's middle. */
  const at = (along: number, across: number, over: number) => {
    const [x, z] = placeIn(b, along, across);
    return [x - mx, roadAt(b, along) + over, z - mz];
  };
  const across = (t: number, up: number) => { const long = Math.hypot(t, up) || 1; return [-b.uz * t / long, up / long, b.ux * t / long]; };
  /** Of the road; a new piece where its slope changes. */
  const strip = (from: number, to: number, a: number, c: number, colour: readonly number[]): void => {
    const bend = [0, length].find((k) => from < k && to > k);
    if (bend !== undefined) { strip(from, bend, a, c, colour); strip(bend, to, a, c, colour); return; }
    out.face([at(from, a, 0), at(to, a, 0), at(to, c, 0), at(from, c, 0)], [0, 1, 0], colour);
  };
  // The road, in strips between its lines, which lie in it rather than on it.
  const first = -cutting[0], last = length + cutting[1], lane = 3.3, edge = lane * lanes / 2;
  let done = -half;
  for (let i = 0; i <= lanes; i++) {
    const line = -edge + i * lane - LINE / 2;
    strip(first, last, done, line, ROAD);
    done = line + LINE;
    if (i === 0 || i === lanes) { strip(first, last, line, done, PAINT); continue; }
    for (let k = first; k < last; k += STROKE + GAP) {
      strip(k, Math.min(last, k + STROKE), line, done, PAINT);
      if (k + STROKE < last) strip(k + STROKE, Math.min(last, k + STROKE + GAP), line, done, ROAD);
    }
  }
  strip(first, last, done, half, ROAD);
  // Its walls and vault, seen from inside, a little before the solid walls at the mouths.
  const inner = half - 0.02, points: [number, number][] = [[-inner, 0]];
  for (let i = 0; i <= ARC; i++) { const t = -Math.cos(i / ARC * Math.PI) * inner; points.push([t, vaultAt(b, t)]); }
  points.push([inner, 0]);
  points.slice(1).forEach(([t, h], i) => {
    const [s, g] = points[i], wall = i === 0 || i === points.length - 2;
    out.face([at(0, s, g), at(length, s, g), at(length, t, h), at(0, t, h)], wall ? across(-s, 0) : across(h - g, s - t), wall ? TILES : VAULT);
    // The mouths' walls, over the vault as far as the one across them.
    if (wall) return;
    for (const [along, way] of [[0, -1], [length, 1]]) out.face([at(along, s, g), at(along, s, crown), at(along, t, crown), at(along, t, h)], [b.ux * way, 0, b.uz * way], CONCRETE);
  });
  for (const side of [-1, 1]) {
    const low = side * (inner - 0.05), high = side * (inner * 0.93);
    for (let k = 4; k + 2 < length; k += 8) out.face([at(k, low, vaultAt(b, low)), at(k + 2, low, vaultAt(b, low)), at(k + 2, high, vaultAt(b, high) - 0.1), at(k, high, vaultAt(b, high) - 0.1)], across(-side, -1), LAMP);
  }
  for (const { from, to, side, tops } of cuttings) {
    const [near, far] = [side * half, side * (half + LINING)], top = (along: number, t: number, k: number) => at(along, t, tops[k] - roadAt(b, along));
    out.face([at(from, near, -2), top(from, near, 0), top(to, near, 1), at(to, near, -2)], across(-side, 0), CONCRETE);
    out.face([at(from, far, -2), top(from, far, 0), top(to, far, 1), at(to, far, -2)], across(side, 0), CONCRETE);
    out.face([top(from, near, 0), top(from, far, 0), top(to, far, 1), top(to, near, 1)], [0, 1, 0], CONCRETE);
  }
  // The ends of the road and its walls, over lower ground.
  for (const [along, way] of [[first, -1], [last, 1]]) {
    const away = [b.ux * way, 0, b.uz * way];
    out.face([at(along, -half, -2), at(along, -half, 0), at(along, half, 0), at(along, half, -2)], away, CONCRETE);
    for (const { from, to, side, tops } of cuttings) if (Math.abs(to - along) < 0.01) {
      const [near, far] = [side * half, side * (half + LINING)], up = tops[1] - roadAt(b, along);
      out.face([at(along, near, -2), at(along, near, up), at(along, far, up), at(along, far, -2)], away, CONCRETE);
    }
  }
  for (const w of mouths) out.box(w.x, w.z, w.heading!, w.width / 2, w.length / 2, w.bottom!, w.top, CONCRETE, { top: true });
  return out.mesh(`tunnel ${b.tunnel.name}`, scene);
}

export function createWorldTunnels(scene: Scene, builds: BuildQueue) {
  const material = new StandardMaterial('worldTunnels', scene);
  material.diffuseColor = Color3.White();
  material.specularColor = Color3.Black();
  noShine(material);
  const made = new Map<Bore, { mesh: Mesh; footing: Footing }>();
  let map: FieldMap | undefined, enabled = true, wait = 0;

  const name = (b: Bore) => `tunnel/${b.tunnel.name}`;
  /** The ground round it: a square, with room for its walls. */
  const round = (b: Bore) => {
    const [x, z] = placeIn(b, b.length / 2, 0), reach = b.length / 2 + Math.max(...b.tunnel.cutting) + b.tunnel.width;
    return map!.world!.chunksIn({ x0: x - reach, z0: z - reach, x1: x + reach, z1: z + reach });
  };
  const drop = (b: Bore) => {
    made.get(b)?.mesh.dispose(false, false); // the material is shared
    made.delete(b);
    map?.world?.setSolids(name(b), []);
  };
  function make(b: Bore) {
    drop(b);
    const forMap = map!, footing = new Footing(round(b), (x, z) => heightAt(forMap, x, z)), walls = tunnelWalls(b, footing.heightAt), mesh = build(b, walls, scene);
    mesh.material = material;
    mesh.isPickable = false;
    mesh.freezeWorldMatrix();
    mesh.setEnabled(enabled);
    forMap.world!.setSolids(name(b), walls.solids);
    made.set(b, { mesh, footing });
  }

  return {
    setMap(next: FieldMap | undefined) {
      if (next === map) return;
      for (const b of [...made.keys()]) drop(b);
      map = next?.origin ? next : undefined;
      wait = 0;
    },
    setEnabled(on: boolean) {
      enabled = on;
      for (const { mesh } of made.values()) mesh.setEnabled(on);
    },
    update(dt: number, x: number, z: number) {
      if (!map?.world?.bores.length || (wait -= dt) > 0) return;
      wait = EVERY;
      const forMap = map;
      for (const b of map.world.bores) {
        const near = Math.hypot(b.x - x, b.z - z) < REACH, one = made.get(b);
        if (!near) { if (one) drop(b); continue; }
        const ground = round(b);
        if (ground.length && (!one || one.footing.isLeft(ground, (u, v) => heightAt(forMap, u, v), MOVED))) builds.add(b, () => { if (map === forMap) make(b); });
      }
    },
    dispose() {
      for (const b of [...made.keys()]) drop(b);
      material.dispose();
    },
  };
}
