// Where the ground is water, and how that looks: the map's own ground (groundMaterial.ts) and the world's
// beyond it (worldTerrain.ts) both read it here, so no edge shows between them. Two pictures go with the
// camera, a fine one near it and a coarse one out to the haze, painted from the world's tiles of water (core
// worldWater.ts) and, over them, the map's own grid. Where neither says, ground at the sea's height is sea.
import type { Material } from '@babylonjs/core/Materials/material';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import type { SubMesh } from '@babylonjs/core/Meshes/subMesh';
import type { Scene } from '@babylonjs/core/scene';
import type { FieldMap } from '@f-light/core/map';
import { sunOver } from '@f-light/core/sun';
import type { Season } from '@f-light/core/settings';
import { tileName, tileOf, tileRect, type TileKey } from '@f-light/core/worldTiles';
import { localToGeo, outlineSpans, random } from '@f-light/core/map';
import { decodeWorldWater, WATER_SIDE, wetShare, WORLD_WATER_VERSION, WORLD_WATER_ZOOM, type WaterTile } from '@f-light/core/worldWater';
import type { BuildQueue } from './buildQueue';
import { fetchTileFile, isDue, later, type Asked } from './worldFiles';

/** Pixels a side of each picture; half its side, m (6 and 27 m a pixel): the far one goes past the haze (scene.ts). */
const PX = 1024, NEAR = 3200, FAR = 14_000;
/** Painted again when the camera is this share of its half off its middle, and as tiles come in at most this often, s. */
const OFF = 1 / 7, EVERY = 0.4;
/**
 * What a picture holds: how much of a pixel is water, 0 to 255, where outlines say so, and the shore is where it
 * is half, to EDGE of a pixel each side of it. Cells are wet or dry, coarser than a pixel's edge: closer to half, they
 * give a shore some metres wide with no steps.
 */
const EDGE = 0.06, DRY = Math.round(255 * (0.5 - 2 * EDGE)), WET = 255 - DRY;
/** Lines of an outline's water in each row of a picture. */
const LINES = 4;
/** Rows painted at a time (buildQueue.ts, Job). */
const ROWS = 128;
/** Tiles kept at most; the farthest go first. */
const KEEP = 64;

/** The water's own colour, and how much of it hides the photo's: a river's or a lake's, green and brown, and the open sea's. */
const INLAND = [0.12, 0.15, 0.09, 0.5], OPEN = [0.10, 0.22, 0.29, 0.35];
/** Water is inland where no more than the first share of the ground around is wet, the open sea from the second; how fast it turns, s. */
const SHARES = [0.12, 0.35], TURN = 8;

/** The ripples' pattern: how many waves a side before it comes again (246 m of the wider ones), and its pixels a side. */
const RIPPLES = 32, RIPPLE_PX = 256;
/**
 * How much the water slopes along x and z (red, green; half: level), of a smooth noise. Worked out once: done
 * for each pixel of water each frame, it was most of what a lake cost a phone.
 */
function ripples(scene: Scene): RawTexture {
  const bumps = new Float32Array(RIPPLES * RIPPLES), data = new Uint8Array(RIPPLE_PX ** 2 * 4), next = random(7);
  for (let i = 0; i < bumps.length; i++) bumps[i] = next();
  const at = (x: number, y: number) => bumps[(y % RIPPLES) * RIPPLES + x % RIPPLES];
  const noise = (x: number, y: number) => {
    const i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, u = a * a * (3 - 2 * a), v = b * b * (3 - 2 * b);
    return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
  };
  for (let j = 0; j < RIPPLE_PX; j++) for (let i = 0; i < RIPPLE_PX; i++) {
    const x = (i + 0.5) * RIPPLES / RIPPLE_PX, y = (j + 0.5) * RIPPLES / RIPPLE_PX, here = noise(x, y);
    data.set([128 + (here - noise(x + 0.18, y)) * 255, 128 + (here - noise(x, y + 0.18)) * 255, 0, 255], (j * RIPPLE_PX + i) * 4);
  }
  const texture = RawTexture.CreateRGBATexture(data, RIPPLE_PX, RIPPLE_PX, scene, true, false, Texture.BILINEAR_SAMPLINGMODE);
  texture.name = 'waterRipples';
  texture.wrapU = texture.wrapV = Texture.WRAP_ADDRESSMODE; // a raw texture's own is to stop at its edge
  texture.anisotropicFilteringLevel = 1; // Babylon's 4 reads it up to four times a pixel, seen this flat
  return texture;
}

const definitions = /* glsl */ `
#ifdef WATER_SHADE
#define RIPPLES ${RIPPLES.toFixed(1)}
uniform sampler2D waterNear;
uniform sampler2D waterFar;
uniform sampler2D waterRipples;
// Each picture's middle, half its side (m) and whether it is there.
uniform vec4 waterNearAt;
uniform vec4 waterFarAt;
uniform vec3 waterSun;
uniform vec3 waterOrigin;
// The water's own colour, and how much of it hides the photo's.
uniform vec4 waterBody;
// The sea's height in the map's frame.
uniform float waterSea;
uniform float waterTime;

float waterShore(float share) { return smoothstep(${0.5 - EDGE}, ${0.5 + EDGE}, share); }

float waterMask(vec3 world) {
  vec2 n = abs(world.xz - waterNearAt.xy), f = abs(world.xz - waterFarAt.xy);
  if (waterNearAt.w * waterNearAt.z > max(n.x, n.y))
    return waterShore(texture2D(waterNear, (world.xz - waterNearAt.xy) / (2.0 * waterNearAt.z) + 0.5).r);
  if (waterFarAt.w * waterFarAt.z > max(f.x, f.y))
    return waterShore(texture2D(waterFar, (world.xz - waterFarAt.xy) / (2.0 * waterFarAt.z) + 0.5).r);
  return 1.0 - smoothstep(0.02, 0.05, abs(world.y - waterSea));
}

vec3 shadeWater(vec3 base, vec3 world, vec3 eye, float wet) {
  vec3 V = eye - world;
  float away = length(V), detail = 1.0 - smoothstep(250.0, 1600.0, away);
  V /= away;
  // Subtle animated two-octave ripples, faded out in the distance to avoid shimmer, and not worked out there.
  vec3 N = vec3(0.0, 1.0, 0.0);
  if (detail > 0.0) {
    vec2 p1 = world.xz * 0.13 + vec2(waterTime * 0.28, waterTime * 0.17);
    vec2 p2 = world.xz * 0.37 + vec2(-waterTime * 0.42, waterTime * 0.31);
    vec2 slope = (texture2D(waterRipples, p1 / RIPPLES).rg - 0.5) * 0.65 + (texture2D(waterRipples, p2 / RIPPLES).rg - 0.5) * 0.35;
    slope *= 0.32 * detail;
    N = normalize(vec3(slope.x, 1.0, slope.y));
  }
  float ndv = clamp(dot(N, V), 0.0, 1.0);
  // Fresnel sky reflection: grazing angles mirror the sky, looking straight down shows shoals/photo.
  float fresnel = (1.0 - ndv) * (1.0 - ndv);
  fresnel *= fresnel;
  float up = 2.0 * ndv * N.y - V.y; // of the sky's ray, off the water
  vec3 sky = mix(vec3(0.42, 0.66, 0.88), vec3(0.76, 0.87, 0.96), clamp(1.0 - max(up, 0.0) * 1.4, 0.0, 1.0));
  vec3 deep = mix(base * vec3(0.60, 0.72, 0.76), waterBody.rgb, waterBody.a);
  // Wide, uneven patches, some hundred metres across, browner and lighter or bluer and darker: less at sea, and
  // far away, where they would show as stripes.
  float drift = sin(world.x * 0.007 + 2.0 * sin(world.z * 0.0043)) * sin(world.z * 0.009 + 1.7 * sin(world.x * 0.0051));
  deep *= 1.0 + drift * waterBody.a * waterBody.a / (1.0 + away * 0.0006) * vec3(0.96, 0.64, 0.32);
  vec3 col = mix(deep, sky, mix(0.14, 0.76, fresnel));
  // Sun specular glint on the ripples.
  vec3 H = normalize(waterSun + V);
  float ndh = max(dot(N, H), 0.0);
  ndh *= ndh; ndh *= ndh; ndh *= ndh; ndh *= ndh; // to the 16th
  float sharp = ndh * ndh;
  float glint = (sharp * sharp * sharp * 0.85 + ndh * 0.12) * max(waterSun.y, 0.0);
  col += vec3(1.0, 0.96, 0.88) * glint;
  return mix(base, col, wet);
}
#endif
`;

/** A picture's middle, and half its side, m. */
interface WaterEntry extends Asked { tile: TileKey; water?: WaterTile; wet?: number }
interface Place { x: number; z: number; half: number }
/** One of the two pictures. */
interface Picture extends Place { texture: RawTexture; data: Uint8Array; there: boolean; stale: boolean; painted: number }

/** Gives a material waterMask() and shadeWater(); own: it shades its water itself, else what its texture or corners give is. */
class WaterShade extends MaterialPluginBase {
  private readonly water: WorldWater;
  private readonly own: boolean;
  constructor(material: Material, water: WorldWater, own: boolean) {
    super(material, 'WaterShade', 190, { WATER_SHADE: false });
    this.water = water;
    this.own = own;
    this.registerForExtraEvents = true; // hardBindForSubMesh: a frozen material's too
    this._enable(true);
  }
  override getClassName() { return 'WaterShade'; }
  override prepareDefines(defines: Record<string, unknown>) { defines.WATER_SHADE = true; }
  override getSamplers(samplers: string[]) { samplers.push('waterNear', 'waterFar', 'waterRipples'); }
  override getUniforms() { return { externalUniforms: ['waterNearAt', 'waterFarAt', 'waterSun', 'waterOrigin', 'waterBody', 'waterSea', 'waterTime'] }; }
  override hardBindForSubMesh(_ubo: UniformBuffer, scene: Scene, _engine: AbstractEngine, subMesh: SubMesh) {
    const { effect } = subMesh, { near, far, sun, sea, body } = this.water;
    if (!effect) return;
    effect.setTexture('waterNear', near.texture);
    effect.setTexture('waterFar', far.texture);
    effect.setTexture('waterRipples', this.water.ripples);
    effect.setFloat4('waterNearAt', near.x, near.z, near.half, near.there ? 1 : 0);
    effect.setFloat4('waterFarAt', far.x, far.z, far.half, far.there ? 1 : 0);
    effect.setFloat3('waterSun', sun[0], sun[1], sun[2]);
    effect.setVector3('waterOrigin', scene.floatingOriginOffset);
    effect.setFloat4('waterBody', body[0], body[1], body[2], body[3]);
    effect.setFloat('waterSea', sea);
    effect.setFloat('waterTime', (performance.now() * 0.001) % 3600);
  }
  override getCustomCode(shaderType: string): Record<string, string> | null {
    return shaderType !== 'fragment' ? null : {
      CUSTOM_FRAGMENT_DEFINITIONS: definitions,
      ...(!this.own && {
        CUSTOM_FRAGMENT_UPDATE_DIFFUSE: `
#ifdef WATER_SHADE
  vec3 waterAt = vPositionW + waterOrigin;
  float groundWet = waterMask(waterAt); // also for the ground's detail (groundDetail.ts)
  if (groundWet > 0.01) baseColor.rgb = shadeWater(baseColor.rgb, waterAt, vEyePosition.xyz + waterOrigin, groundWet);
#endif`,
      }),
    };
  }
}

export type WorldWater = ReturnType<typeof createWorldWater>;
export function createWorldWater(scene: Scene, builds: BuildQueue) {
  const picture = (name: string, half: number): Picture => {
    const data = new Uint8Array(PX * PX), texture = RawTexture.CreateLuminanceTexture(data, PX, PX, scene, false, false, Texture.BILINEAR_SAMPLINGMODE);
    texture.name = name;
    texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE;
    texture.anisotropicFilteringLevel = 1;
    return { texture, data, x: 0, z: 0, half, there: false, stale: false, painted: -Infinity };
  };
  const waves = ripples(scene), near = picture('waterNear', NEAR), far = picture('waterFar', FAR);
  /** The tiles asked for; none in it yet, or not to be had. */
  const tiles = new Map<string, WaterEntry>();
  let map: FieldMap | undefined, clock = 0, sun: readonly [number, number, number] = [0, 1, 0], sea = -1e9;
  /** How much the water here is the open sea's, 0 to 1 (undefined: no tile yet), and its colour so. */
  let open: number | undefined, body = INLAND;

  /** Fills a picture's rows from z0 to z1 with stretches: of(z) has row's, as places along x, m. */
  function fill(data: Uint8Array, p: Place, x0: number, z0: number, z1: number, cell: number, rowOf: (z: number) => ArrayLike<number> | undefined, from: (z: number) => [number, number]) {
    const m = 2 * p.half / PX, left = p.x - p.half, low = p.z - p.half;
    const px = (x: number) => Math.min(PX, Math.max(0, Math.ceil((x - left) / m - 0.5)));
    for (let y = Math.max(0, Math.ceil((z0 - low) / m - 0.5)), end = Math.min(PX, Math.ceil((z1 - low) / m - 0.5)); y < end; y++) {
      const z = low + (y + 0.5) * m, runs = rowOf(z);
      if (!runs) continue;
      const [a, b] = from(z);
      for (let k = a; k < b; k += 2) data.fill(WET, y * PX + px(x0 + runs[k] * cell), y * PX + px(x0 + runs[k + 1] * cell));
    }
  }

  /** Fills ROWS of a picture, from start on, with outlines' water, by how much of each pixel it takes. */
  function fillOutlines(data: Uint8Array, p: Place, outlines: readonly number[][], start: number) {
    const m = 2 * p.half / PX, left = p.x - p.half, full = 255 / LINES, sum = new Float32Array(PX);
    let row = start;
    const write = () => {
      for (let i = 0; i < PX; i++) if (sum[i]) data[row * PX + i] = Math.min(255, sum[i] + 0.5);
      sum.fill(0);
    };
    outlineSpans(outlines, p.z - p.half + start * m + m / LINES / 2, m / LINES, ROWS * LINES, (line, from, to) => {
      const y = start + Math.floor(line / LINES);
      if (y !== row) { write(); row = y; }
      const a = Math.max(0, (from - left) / m), b = Math.min(PX, (to - left) / m);
      if (b <= a) return;
      const i = Math.floor(a), j = Math.floor(b);
      if (i === j) { sum[i] += (b - a) * full; return; }
      sum[i] += (i + 1 - a) * full;
      for (let k = i + 1; k < j; k++) sum[k] += full;
      if (j < PX) sum[j] += (b - j) * full;
    });
    write();
  }

  /** Paints a picture of another place, or of the same one again; shown once it is whole. */
  function* paint(p: Picture, at: Place) {
    const forMap = map, { data } = p;
    p.stale = false; // a tile that comes meanwhile makes it so again
    data.fill(DRY);
    if (map?.origin) for (const { tile, water } of [...tiles.values()]) {
      if (!water) continue;
      const r = tileRect(map.origin, tile);
      if (r.x1 < at.x - at.half || r.x0 > at.x + at.half || r.z1 < at.z - at.half || r.z0 > at.z + at.half) continue;
      const row = (z: number) => Math.min(WATER_SIDE - 1, Math.max(0, Math.floor((z - r.z0) / (r.z1 - r.z0) * WATER_SIDE)));
      fill(data, at, r.x0, r.z0, r.z1, (r.x1 - r.x0) / WATER_SIDE, () => water.runs, (z) => [water.rows[row(z)], water.rows[row(z) + 1]]);
      yield;
      if (map !== forMap) return;
    }
    const own = map?.water;
    if (own?.rows.length) {
      // The map's own says it all where it is: also what is dry.
      const m = 2 * at.half / PX, px = (v: number) => Math.min(PX, Math.max(0, Math.round((v + at.half) / m)));
      const a = px(-own.reach - at.x), b = px(own.reach - at.x);
      for (let y = px(-own.reach - at.z); y < px(own.reach - at.z); y++) data.fill(own.outlines ? 0 : DRY, y * PX + a, y * PX + b);
      const row = (z: number) => own.rows[Math.floor((z + own.reach) / own.cell)];
      if (own.outlines) for (let y = 0; y < PX; y += ROWS) {
        fillOutlines(data, at, own.outlines, y);
        yield;
        if (map !== forMap) return;
      }
      else fill(data, at, -own.reach, -own.reach, own.reach, own.cell, row, (z) => [0, row(z).length]);
    }
    p.texture.update(data);
    ({ x: p.x, z: p.z, half: p.half } = at);
    p.there = true;
    p.painted = clock;
  }

  function load(tile: TileKey) {
    const name = tileName(tile), entry: WaterEntry = { tile };
    tiles.set(name, entry);
    fetchTileFile('water', name, WORLD_WATER_VERSION).then((file) => {
      if (file) builds.addGround(entry, () => {
        if (tiles.get(name) !== entry) return;
        entry.water = decodeWorldWater(file);
        entry.wet = wetShare(entry.water);
        map!.world?.setWater(tile, entry.water);
        near.stale = far.stale = true;
      });
    }).catch(() => { entry.again = later(clock); }); // till then the ground's height tells the sea
    return entry;
  }

  /** Turns the colour towards that of water where this share of the ground is wet; slowly, as tiles come and go in flight. */
  function colour(share: number, dt: number) {
    const aim = Math.min(1, Math.max(0, (share - SHARES[0]) / (SHARES[1] - SHARES[0])));
    open = open === undefined ? aim : open + (aim - open) * Math.min(1, dt / TURN);
    body = INLAND.map((v, i) => v + (OPEN[i] - v) * open!);
  }

  return {
    near, far,
    ripples: waves,
    get sun() { return sun; },
    get sea() { return sea; },
    get body() { return body; },
    /** For a material of the ground's; own: it asks waterMask() and shadeWater() itself. */
    shade(material: Material, own = false) { new WaterShade(material, this, own); },
    setMap(next: FieldMap | undefined, season: Season) {
      sun = sunOver(next, season);
      if (next === map) return;
      for (const { tile } of tiles.values()) map?.world?.setWater(tile, undefined);
      tiles.clear();
      map = next;
      sea = map?.origin ? -map.origin.elevation : -1e9;
      near.there = far.there = false;
      open = undefined;
      body = INLAND;
      // Till tiles come, and where there are none (an invented map): the map's own, whole.
      if (map?.water?.rows.length) {
        for (const _ of paint(near, { x: 0, z: 0, half: map.water.reach })); // to the end
      }
    },
    /** Every now and then: the camera at x, z in the map's frame; dt: seconds since the last time. */
    update(dt: number, x: number, z: number) {
      clock += dt;
      if (!map?.origin) return;
      const corner = (dx: number, dz: number) => tileOf(...localToGeo(map!.origin!, x + dx, z + dz), WORLD_WATER_ZOOM);
      const reach = FAR * (1 + OFF), a = corner(-reach, reach), b = corner(reach, -reach), n = 2 ** WORLD_WATER_ZOOM;
      let known = 0, share = 0;
      for (let ty = a.y; ty <= b.y; ty++) for (let tx = a.x; tx <= b.x; tx++) {
        const tile = { z: WORLD_WATER_ZOOM, x: (tx + n) % n, y: ty };
        const was = tiles.get(tileName(tile)), { wet } = was && !isDue(was, clock) ? was : load(tile);
        if (wet !== undefined) { known++; share += wet; }
      }
      if (known) colour(share / known, dt);
      if (tiles.size > KEEP) {
        const away = ({ tile }: { tile: TileKey }) => { const r = tileRect(map!.origin!, tile); return Math.hypot((r.x0 + r.x1) / 2 - x, (r.z0 + r.z1) / 2 - z); };
        const old = [...tiles].sort(([, p], [, q]) => away(q) - away(p)).slice(0, tiles.size - KEEP);
        for (const [name, { tile }] of old) { tiles.delete(name); map.world?.setWater(tile, undefined); }
      }
      if (![...tiles.values()].some((t) => t.water)) return;
      // One a call: each is some milliseconds, and a megabyte to the graphics card.
      for (const [p, half] of [[near, NEAR], [far, FAR]] as const) {
        const off = p.half !== half || !p.there || Math.max(Math.abs(x - p.x), Math.abs(z - p.z)) > half * OFF;
        if (!off && !(p.stale && clock - p.painted > EVERY)) continue;
        const at = off ? { x, z, half } : { x: p.x, z: p.z, half };
        builds.addGround(p, () => paint(p, at));
        return;
      }
    },
    dispose() {
      near.texture.dispose();
      far.texture.dispose();
      waves.dispose();
      tiles.clear();
    },
  };
}
