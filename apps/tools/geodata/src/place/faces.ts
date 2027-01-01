// The faces of bridges to look at from a point: what is over and under it, and whether it stands in the open.
// For decks.ts, which gives undersides to what has none, and deckCheck.ts.

/** Faces nearer to upright than this are walls. */
const LEVEL = 0.05;
/** An underside that looks down by at least this is about level: the foot of something, not the side of a leg that leans. */
const FLAT = 0.9;
/** Two level faces nearer than this in height are one sheet, seen from both its sides, m (core citySolids.ts). */
const SHEET = 0.002;
/** Side of the cells that faces are looked up in, m. */
const CELL = 4;
/** So many ways are looked, level and all round, this far, m. */
const WAYS = 12, SIGHT = 60;
/** A leg beside a beam is no thinner than this, m. */
const BESIDE = 2;
/** Something solid this tall that ends in the air is a leg, m, if it ends within this of its middle, m: a truss's bars are thinner, a deep deck or an arch longer, and a cross beam has legs on both sides. */
const LEG = { tall: 10, wide: 35 };
/** x east, y up, z north, triangles wound as the game's (their cross product points in). */
export class Faces {
  private readonly cells = new Map<number, number[]>();
  /** Of each: its corners, its way out, its lowest and highest point. */
  private readonly all: number[] = [];

  /** Triangles by the numbers of their corners in p, moved by x, foot, z. */
  add(p: ArrayLike<number>, corners: ArrayLike<number>, x = 0, foot = 0, z = 0) {
    for (let j = 0; j < corners.length; j += 3) {
      const [a, b, c] = [3 * corners[j], 3 * corners[j + 1], 3 * corners[j + 2]];
      const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
      const nx = uz * vy - uy * vz, ny = ux * vz - uz * vx, nz = uy * vx - ux * vy, size = Math.hypot(nx, ny, nz);
      if (size < 1e-9) continue;
      const f = this.all.length, ya = p[a + 1] + foot, yb = p[b + 1] + foot, yc = p[c + 1] + foot, xs = [p[a], p[b], p[c]].map((v) => v + x), zs = [p[a + 2], p[b + 2], p[c + 2]].map((v) => v + z);
      this.all.push(xs[0], ya, zs[0], xs[1], yb, zs[1], xs[2], yc, zs[2], nx / size, ny / size, nz / size, Math.min(ya, yb, yc), Math.max(ya, yb, yc));
      for (let iz = cellOf(Math.min(...zs)); iz <= cellOf(Math.max(...zs)); iz++) for (let ix = cellOf(Math.min(...xs)); ix <= cellOf(Math.max(...xs)); ix++) {
        const cell = this.cells.get(key(ix, iz));
        if (cell) cell.push(f); else this.cells.set(key(ix, iz), [f]);
      }
    }
  }

  /** The level faces at x, z, from the lowest: their heights, and which way they face (over 0: up); level: and those more upright than usual, down to this. Of a sheet's two sides its underside comes first. */
  over(x: number, z: number, level = LEVEL): { y: number; up: number }[] {
    const t = this.all, found: { y: number; up: number }[] = [];
    for (const f of this.cells.get(key(cellOf(x), cellOf(z))) ?? []) {
      if (Math.abs(t[f + 10]) <= level) continue;
      const ax = t[f] - x, az = t[f + 2] - z, bx = t[f + 3] - x, bz = t[f + 5] - z, cx = t[f + 6] - x, cz = t[f + 8] - z;
      const a = bx * cz - bz * cx, b = cx * az - cz * ax, c = ax * bz - az * bx, all = a + b + c;
      if (!all || Math.min(a, b, c) * Math.sign(all) < 0 || Math.max(a, b, c) * Math.sign(all) < 0) continue;
      found.push({ y: (a * t[f + 1] + b * t[f + 4] + c * t[f + 7]) / all, up: t[f + 10] });
    }
    found.sort((p, q) => p.y - q.y);
    for (let i = 1; i < found.length; i++) if (found[i].up < 0 && found[i - 1].up > 0 && found[i].y - found[i - 1].y < SHEET) [found[i - 1], found[i]] = [found[i], found[i - 1]];
    return found;
  }

  /** Of a place on a level face, what is bare of a face that ought to be there: under a top, the room down to the next thing, if that is no underside; an underside with nothing over it, itself. */
  bare(x: number, y: number, z: number, up: number, ground = () => 0): { from: number; to: number } | undefined {
    // A side that leans in by a hair is the top of what is under it: along a road that climbs, a strip of its edge as wide as that.
    const over = this.over(x, z, up < 0 ? 0 : LEVEL), at = (o: { y: number }) => Math.abs(o.y - y) < SHEET;
    if (up < 0) return over.some((o) => o.y > y + SHEET || (o.up > 0 && at(o))) ? undefined : { from: y, to: y };
    if (over.some((o) => o.up < 0 && at(o))) return undefined;
    const below = over.findLast((o) => o.y < y && !at(o));
    if (below && below.up < 0) return undefined;
    // What ends inside it, a brace in a tower's strut, has its own top there: the underside that closes both is farther down.
    let within = 1;
    for (let i = over.length - 1; i >= 0 && within; i--) if (over[i].y < y && !at(over[i])) within += Math.sign(over[i].up);
    return within ? { from: Math.max(0, ground(), below?.y ?? 0), to: y } : undefined;
  }

  /** Of a place on an underside that is about level: the air under it, down to the next thing, and how much solid is over it, m. Nothing for one that is inside something. */
  under(x: number, y: number, z: number, ground = () => 0): { from: number; to: number; solid: number } | undefined {
    const over = this.over(x, z), own = over.findIndex((o) => o.up < -FLAT && Math.abs(o.y - y) < SHEET), below = over[own - 1];
    if (own < 0 || (below && below.up < 0)) return undefined;
    // What stands in a deck may have no top of its own: then it ends with that deck.
    let within = 1, end: number | undefined;
    for (const o of over.slice(own + 1)) {
      within -= Math.sign(o.up);
      if (o.up > 0) end ??= o.y;
      if (within <= 0) { end = o.y; break; }
    }
    return { from: Math.max(0, ground(), below?.y ?? 0), to: y, solid: (end ?? y) - y };
  }

  /** Whether something solid is at a point: between a roof and an underside. */
  private solid(x: number, y: number, z: number): boolean {
    const over = this.over(x, z);
    return (over.find((o) => o.y > y)?.up ?? 0) > 0 || (over.findLast((o) => o.y < y)?.up ?? 0) < 0;
  }

  /** Whether it is solid this far from a point, level, on any side: a deck goes on so far, a pier does not. */
  reaches(x: number, y: number, z: number, far: number): boolean {
    return Array.from({ length: 2 * WAYS }, (_, w) => Math.PI * w / WAYS).some((angle) => this.solid(x + far * Math.cos(angle), y, z + far * Math.sin(angle)));
  }

  /** Whether an underside goes on so far on any side, no steeper than 45 degrees: an arch does, over a pier that stands on it too; a pier's foot does not. */
  goesOn(x: number, y: number, z: number, far: number): boolean {
    return Array.from({ length: 4 * WAYS }, (_, w) => Math.PI * w / (2 * WAYS)).some((angle) => {
      let at: number | undefined = y;
      for (let d = BESIDE; d <= far && at !== undefined; d += BESIDE) { const last: number = at; at = this.over(x + d * Math.cos(angle), z + d * Math.sin(angle)).find((o) => o.up < 0 && Math.abs(o.y - last) <= BESIDE)?.y; }
      return at !== undefined;
    });
  }

  /** Of a place on an underside: the air under it, as `under`, if it is the foot of a leg. */
  leg(x: number, y: number, z: number, ground = () => 0): ReturnType<Faces['under']> {
    const foot = this.under(x, y, z, ground);
    return foot && foot.solid >= LEG.tall && !this.reaches(x, y + LEG.tall / 2, z, LEG.wide) && !this.between(x, y - 1, z, LEG.wide) && !this.goesOn(x, y, z, LEG.wide) ? foot : undefined;
  }

  /** Whether something solid stands on both sides of a point, level, no farther than this: a beam's legs. */
  between(x: number, y: number, z: number, far: number): boolean {
    const meets = (angle: number) => { for (let d = BESIDE; d <= far; d += BESIDE) if (this.solid(x + d * Math.cos(angle), y, z + d * Math.sin(angle))) return true; return false; };
    return Array.from({ length: WAYS }, (_, w) => Math.PI * w / WAYS).some((angle) => meets(angle) && meets(angle + Math.PI));
  }

  /**
   * Whether a point stands in the open: looked round from it, on less than half of the ways it comes out of
   * more things than it goes into. What it looks at first is not enough: a truss's foot stands inside a deck.
   */
  open(x: number, y: number, z: number): boolean {
    let within = 0;
    for (let w = 0; w < WAYS; w++) {
      const angle = 2 * Math.PI * (w + 0.37) / WAYS;
      if (this.leaves(x, y, z, Math.cos(angle), Math.sin(angle)) > 0 && ++within * 2 >= WAYS) return false;
      if ((w + 1 - within) * 2 > WAYS) return true;
    }
    return true;
  }

  /** How many more backs of faces than fronts there are, level from a point. */
  private leaves(x: number, y: number, z: number, dx: number, dz: number): number {
    const t = this.all;
    let ix = cellOf(x), iz = cellOf(z), from = 0, sum = 0;
    // From cell to cell along the way; a face counts in the cell where it is met.
    while (from < SIGHT) {
      const outX = ((dx > 0 ? ix + 1 : ix) * CELL - x) / dx, outZ = ((dz > 0 ? iz + 1 : iz) * CELL - z) / dz, end = Math.min(outX, outZ);
      for (const f of this.cells.get(key(ix, iz)) ?? []) {
        if (t[f + 12] > y || t[f + 13] < y) continue;
        const facing = t[f + 9] * dx + t[f + 11] * dz;
        if (Math.abs(facing) < 1e-6) continue;
        const far = (t[f + 9] * (t[f] - x) + t[f + 10] * (t[f + 1] - y) + t[f + 11] * (t[f + 2] - z)) / facing;
        if (far > from && far <= end && this.holds(f, x + dx * far, y, z + dz * far)) sum += Math.sign(facing);
      }
      from = end;
      if (outX < outZ) ix += Math.sign(dx); else iz += Math.sign(dz);
    }
    return sum;
  }

  /** Whether a point of its plane is on a face: looked at along the axis it faces most. */
  private holds(f: number, x: number, y: number, z: number): boolean {
    const t = this.all, nx = Math.abs(t[f + 9]), ny = Math.abs(t[f + 10]), nz = Math.abs(t[f + 11]);
    const i = nx >= ny && nx >= nz ? 1 : 0, j = i === 0 && ny < nz ? 1 : 2, at = [x, y, z];
    const ax = t[f + i] - at[i], az = t[f + j] - at[j], bx = t[f + 3 + i] - at[i], bz = t[f + 3 + j] - at[j], cx = t[f + 6 + i] - at[i], cz = t[f + 6 + j] - at[j];
    const a = bx * cz - bz * cx, b = cx * az - cz * ax, c = ax * bz - az * bx, e = 1e-9;
    return (a >= -e && b >= -e && c >= -e) || (a <= e && b <= e && c <= e);
  }
}

/**
 * Places all over a face's level triangles, no farther than a step from each other, each with its share of them
 * seen from above, m², its height, and which way it faces (over 0: up). They lie in rows, from the sharpest corner
 * to the side opposite, so that a long narrow triangle has few.
 */
export function* spread(p: ArrayLike<number>, corners: ArrayLike<number>, step: number): Generator<[x: number, z: number, area: number, y: number, up: number]> {
  for (let j = 0; j < corners.length; j += 3) {
    let [a, b, c] = [3 * corners[j], 3 * corners[j + 1], 3 * corners[j + 2]];
    const wide = (i: number, k: number) => Math.hypot(p[i] - p[k], p[i + 2] - p[k + 2]), ab = wide(a, b), bc = wide(b, c), ca = wide(c, a);
    if (ab <= bc && ab <= ca) [a, b, c] = [c, a, b]; else if (ca <= bc) [a, b, c] = [b, c, a];
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const up = ux * vz - uz * vx, twice = Math.abs(up), size = Math.hypot(uz * vy - uy * vz, twice, uy * vx - ux * vy);
    if (twice <= LEVEL * size) continue;
    const rows = Math.max(1, Math.ceil(Math.max(ab, bc, ca) / step)), side = Math.min(ab, bc, ca);
    for (let i = 0; i < rows; i++) {
      const far = (i + 0.5) / rows, n = Math.max(1, Math.ceil(far * side / step)), share = twice / 2 * (2 * i + 1) / (rows * rows * n);
      for (let k = 0; k < n; k++) {
        const t = far * (k + 0.5) / n, s = far - t;
        yield [p[a] + s * ux + t * vx, p[a + 2] + s * uz + t * vz, share, p[a + 1] + s * uy + t * vy, up];
      }
    }
  }
}

const key = (ix: number, iz: number) => (ix + 32768) * 65536 + (iz + 32768);
const cellOf = (v: number) => Math.floor(v / CELL);
