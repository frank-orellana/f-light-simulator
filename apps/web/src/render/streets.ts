// Streets: asphalt or dirt painted on the ground, nothing to touch. Near the camera the aerial photos are too
// coarse for a street; farther off they show it better, so it fades out into them. The map's own
// (FieldMap.streets) are there from the start; those round it come in tiles (core worldStreets.ts,
// tiles/streets/14/x/y.bin) as far as the map's own terrain goes. Each square is a mesh of its own,
// made a little a frame before it comes near; the nearest one at once, wherever it is, so that the
// shader and the code are ready before the flight needs them. One batch draws them all (batch.ts).
import { Material } from '@babylonjs/core/Materials/material';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { Constants } from '@babylonjs/core/Engines/constants';
import type { FieldMap } from '@f-light/core/map';
import { magnitude } from '@f-light/core/math';
import type { SceneryDetail } from '@f-light/core/settings';
import { STREET_FILE_VERSION, type Street, type StreetKind } from '@f-light/core/streetFile';
import { STREAMED_REACH, STREETS_AHEAD } from '@f-light/core/startTiles';
import { decodeStreetTile, streetBox, WORLD_STREET_ZOOM } from '@f-light/core/worldStreets';
import { tileName, type TileKey } from '@f-light/core/worldTiles';
import { worldTreeTilesAround } from '@f-light/core/worldTrees';
import { reportAsyncError } from '../platform/errors';
import { createBatch } from './batch';
import { detailGround } from './groundDetail';
import { noShine } from './noShine';
import { LIFTS } from './onGround';
import { createGroundPool } from './pool';
import { receiveShade } from './sceneryShade';
import { DIRT, groundUnder, layRibbons, OUT, streetTiles, type StreetStretch } from './streetRibbons';
import type { TerrainPart } from './terrain';
import { fetchTileFile, isDue, later, onPaving, pavingOf, type Asked } from './worldFiles';

/** Side of a tile, m: at 125 the draws alone cost the kPad 1 ms a frame more. */
const SIDE = 250;
/** How far streets are drawn, m: they fade out over the last FADE of it. main: only the larger ones. */
const DETAIL: Record<SceneryDetail, { reach: number; main: boolean }> = {
  low: { reach: STREAMED_REACH.streets.low, main: true },
  medium: { reach: STREAMED_REACH.streets.medium, main: false },
  high: { reach: STREAMED_REACH.streets.high, main: false },
  ultra: { reach: STREAMED_REACH.streets.ultra, main: false },
};
const FADE = 0.5;
/** Squares are made this much before they are near; squares this far past the reach lose their mesh, m. */
const EARLY = 250, FORGET = 1500;
/** The photo below shows through by the rest: its worn lanes and stains, and the light it was taken in. */
const COVER = 0.8;
/** A dirt road takes most of its colour from the photo below, which shows its soil and, where it is sharp, the road itself; it ends softly over this share of its half width. */
const DIRT_COVER = 0.4, SOFT = 0.5;
const ASPHALT = new Color3(0.2, 0.2, 0.205), SOIL = new Color3(0.56, 0.45, 0.34);
const MAIN: ReadonlySet<StreetKind> = new Set<StreetKind>(['motorway', 'trunk', 'primary', 'secondary', 'tertiary']);
/** ms a frame: no further step of a square is made after it, nor so many more lines of a tile cut up. */
const BUDGET = 1, LINES = 20;
/** The same where one is missing already, as at the start. */
const MISSING = 8;
/** The bit of the stencil that says a street is painted here. */
const STENCIL = 1;
const NO_CLEARANCE = { ends: 0, sides: 0, other: 0 };

/** Gone at reach; and which of them are dirt roads, by the length of their normals (streetRibbons.ts). */
class StreetFade extends MaterialPluginBase {
  private readonly reach: number;
  constructor(material: Material, reach: number) {
    super(material, 'StreetFade', 212, { STREET_FADE: false });
    this.reach = reach;
    this._enable(true);
  }
  override getClassName() { return 'StreetFade'; }
  override prepareDefines(defines: Record<string, unknown>) { defines.STREET_FADE = true; }
  override getUniforms() {
    return { ubo: [{ name: 'streetReach', size: 1, type: 'float' }], fragment: '#ifdef STREET_FADE\nuniform float streetReach;\n#endif' };
  }
  override bindForSubMesh(ubo: UniformBuffer) { ubo.updateFloat('streetReach', this.reach); }
  override getCustomCode(shaderType: string): Record<string, string> | null {
    if (shaderType === 'vertex') return {
      CUSTOM_VERTEX_DEFINITIONS: 'varying float vAcross;',
      // -1 to 1 from a dirt road's left edge to its right one; asphalt is far off.
      CUSTOM_VERTEX_MAIN_END: `vAcross = dot(normal, normal) < 0.64 ? (length(normal) - ${DIRT.middle.toFixed(2)}) * ${(1 / DIRT.edge).toFixed(2)} : 9.0;`,
    };
    const ratio = [SOIL.r / ASPHALT.r, SOIL.g / ASPHALT.g, SOIL.b / ASPHALT.b].map((c) => c.toFixed(3)).join(', ');
    // Not UPDATE_ALPHA: only materials with a picture get there.
    // Positions and the eye are both relative to the floating origin: their distance is true.
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: 'varying float vAcross;',
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: `if (vAcross < 2.0) diffuseColor *= vec3(${ratio});`,
      CUSTOM_FRAGMENT_BEFORE_FOG:
        `color.a *= (vAcross < 2.0 ? ${DIRT_COVER.toFixed(2)} * clamp((1.0 - abs(vAcross)) * ${(1 / SOFT).toFixed(2)}, 0.0, 1.0) : ${COVER.toFixed(2)}) * (1.0 - smoothstep(${(1 - FADE).toFixed(2)} * streetReach, streetReach, distance(vPositionW, vEyePosition.xyz)));`,
    };
  }
}

/** A square of SIDE: i, j count them, x, z is its middle, top no lower than its ground. mesh: null, nothing to draw. */
interface Square { i: number; j: number; x: number; z: number; top: number; stretches: StreetStretch[]; mesh?: Mesh | null }

/** The streets on these blocks of a map's ground; undefined: it has none. */
export function createStreets(scene: Scene, map: FieldMap, parts: readonly TerrainPart[], scenery: SceneryDetail) {
  const { reach, main } = DETAIL[scenery], { origin } = map;
  if (!parts.length || !(map.streets?.length || origin)) return undefined;
  const paving = pavingOf(map), have = streetBox(map.streets ?? []);

  const material = new StandardMaterial('streets', scene);
  material.diffuseColor = ASPHALT;
  material.specularColor = Color3.Black();
  material.transparencyMode = Material.MATERIAL_ALPHABLEND;
  // Ahead of the ground (2.5 slopes, 36), behind aprons (30) and all that lies on those; none by its slope, as those (worldAeroways.ts).
  material.zOffsetUnits = 33;
  // Where streets cross, one of them only: two would be darker.
  material.stencil.enabled = true;
  material.stencil.func = Constants.NOTEQUAL;
  material.stencil.funcRef = material.stencil.funcMask = material.stencil.mask = STENCIL;
  material.stencil.opStencilDepthPass = Constants.REPLACE;
  noShine(material);
  new StreetFade(material, reach);
  receiveShade(material, false);
  detailGround(material, scenery, 'paving');
  material.freeze(); // never changed

  const pool = createGroundPool(scene), batch = createBatch('streets', scene, { alphaIndex: 0 }); // before anything else seen through
  let lastSpare = 0;
  const squares = new Map<string, Square>(), meshes = new Set<Mesh>(), wanted: Square[] = [];
  /** The world's tiles asked for, and the streets that have come and wait to be cut up. */
  const asked = new Map<string, Asked>(), arrived: Street[] = [];
  /** The one being made. */
  let begun: { square: Square; steps: Generator<undefined, void> } | undefined;
  /** Files still on their way, and whether the squares near the eye are known. */
  let coming = 0, looked = false;
  let shown = true, gone = false, eyeX = 0, eyeY = 0, eyeZ = 0;

  function add(streets: readonly Street[]) {
    const drawn = main ? streets.filter((s) => MAIN.has(s.kind)) : streets;
    for (const [key, stretches] of streetTiles(drawn, SIDE, (x, z) => onPaving(paving, x, z, NO_CLEARANCE))) {
      const square = squares.get(key);
      if (square) {
        square.stretches.push(...stretches);
        forget(square);
      } else {
        const [i, j] = key.split(',').map(Number);
        const x = (i + 0.5) * SIDE, z = (j + 0.5) * SIDE, half = SIDE / 2 + OUT;
        const top = Math.max(...parts.filter((p) => p.x0 < x + half && p.x1 > x - half && p.z0 < z + half && p.z1 > z - half).map((p) => p.top));
        squares.set(key, { i, j, x, z, top, stretches });
      }
    }
  }
  if (map.streets) add(map.streets);

  function load(tile: TileKey) {
    const name = tileName(tile);
    const known = asked.get(name), entry: Asked = {}, now = () => performance.now() / 1000;
    if (known && !isDue(known, now())) return;
    asked.set(name, entry);
    coming++;
    fetchTileFile('streets', name, STREET_FILE_VERSION).then((file) => {
      if (file && !gone) for (const street of decodeStreetTile(file, tile, origin!, have)) arrived.push(street);
    }, () => { entry.again = later(now()); }).catch(reportAsyncError).finally(() => { coming--; });
  }

  function forget(square: Square) {
    if (begun?.square === square) begun = undefined;
    if (square.mesh) {
      meshes.delete(square.mesh);
      square.mesh.dispose();
    }
    square.mesh = undefined;
  }

  function* make(square: Square): Generator<undefined, void> {
    const ground = yield* groundUnder(parts, square.i, square.j, SIDE);
    const { positions, normals, indices } = yield* layRibbons(square.stretches, square.x, square.z, ground, LIFTS.street);
    square.mesh = null;
    if (!indices.length) return;
    const mesh = square.mesh = pool.mesh(`streets@${square.x},${square.z}`, material, square.x, square.z, { positions, normals, indices });
    mesh.receiveShadows = true;
    mesh.isPickable = false;
    mesh.freezeWorldMatrix();
    batch.add(mesh);
    mesh.setEnabled(shows(square, lastSpare));
    if (!meshes.size) mesh.isReady(true); // asks for the shader, also of one that does not show
    meshes.add(mesh);
  }

  /** From the eye to the streets of a square, m: also down, as they fade, or a high flight draws many that are all gone. */
  const away = ({ x, z, top }: Square) =>
    magnitude(Math.max(0, Math.abs(eyeX - x) - SIDE / 2 - OUT), Math.max(0, eyeY - top), Math.max(0, Math.abs(eyeZ - z) - SIDE / 2 - OUT));

  const shows = (square: Square, spare: number) => shown && away(square) <= reach + spare;

  /** Which squares show, and which are still to be made; spare: how far the eye may go before the next time, m. */
  function look(spare: number) {
    wanted.length = 0;
    let nearest: Square | undefined, least = Infinity;
    for (const square of squares.values()) {
      const far = away(square), on = shown && far <= reach + spare;
      if (shown && far <= reach + spare + EARLY && square.mesh === undefined && square !== begun?.square) wanted.push(square);
      if (far < least && square.mesh !== null) { nearest = square; least = far; }
      if (square.mesh && square.mesh.isEnabled(false) !== on) square.mesh.setEnabled(on);
      if (square.mesh && far > reach + FORGET && meshes.size > 1) forget(square); // the last keeps the shader
    }
    if (!meshes.size && !begun && !wanted.length && nearest) wanted.push(nearest);
    // The nearest is made first: taken from the end.
    if (wanted.length > 1) wanted.sort((a, b) => away(b) - away(a));
  }
  return {
    /** Its squares made so far: disabled past their reach. */
    meshes: meshes as ReadonlySet<Mesh>,
    /** Whether all that shows from where the eye is has been made. */
    get whole() { return !shown || (looked && !coming && !arrived.length && !(begun && shows(begun.square, lastSpare)) && !wanted.some((square) => shows(square, lastSpare))); },
    /** Once the camera has moved; spare: how far it may yet go before the next time, m. */
    look({ x, y, z }: Vector3, spare: number) {
      eyeX = x;
      eyeY = y;
      eyeZ = z;
      lastSpare = spare;
      looked = true;
      if (shown && origin) {
        const ahead = reach + STREETS_AHEAD;
        if (parts.some((p) => p.x0 < x + ahead && p.x1 > x - ahead && p.z0 < z + ahead && p.z1 > z - ahead)) {
          worldTreeTilesAround(origin, x, z, ahead, WORLD_STREET_ZOOM).forEach(load);
        }
      }
      look(spare);
    },
    /** Each frame: cuts up some of the lines that have come, or else makes some of the squares that are near. */
    build() {
      const next = begun?.square ?? wanted.at(-1), missing = next && (!meshes.size || shows(next, lastSpare));
      const until = performance.now() + (missing ? MISSING : BUDGET);
      if (arrived.length) {
        do add(arrived.splice(-LINES)); while (arrived.length && performance.now() < until);
        if (!arrived.length) look(lastSpare);
        return;
      }
      while ((begun || wanted.length) && performance.now() < until) {
        if (!begun) {
          const square = wanted.pop()!;
          begun = { square, steps: make(square) };
        }
        if (begun.steps.next().done) begun = undefined;
      }
    },
    show(on: boolean) { shown = on; },
    dispose() {
      gone = true;
      batch.dispose();
      for (const mesh of meshes) mesh.dispose();
      meshes.clear();
      material.dispose();
    },
  };
}
