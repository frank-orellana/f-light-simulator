// Streets: asphalt or dirt painted on the ground, nothing to touch. Near the camera the aerial photos are too
// coarse for a street; farther off they show it better, so it fades out into them. The map's own
// (FieldMap.streets) are there from the start; those round it come in tiles (core worldStreets.ts,
// tiles/streets/14/x/y.bin) as far as the map's own terrain goes; past that only what is on a
// city's bridges is drawn, on their decks, and on the banks from those to the ground. Each square is a mesh of its own,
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
import type { PlacedBridge } from '@f-light/core/citySolids';
import { DeckTops } from '@f-light/core/deckRoads';
import { heightAt, type FieldMap } from '@f-light/core/map';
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
import { DEPTH_STEP } from './groundOffset';
import { noShine } from './noShine';
import { GroundTriangles, LIFTS } from './onGround';
import { createGroundPool } from './pool';
import { receiveShade } from './sceneryShade';
import { DIRT, groundUnder, layRibbons, layRoads, OUT, RAISED, roadsOnDecks, streetTiles, type StreetStretch } from './streetRibbons';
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
/** A bank hides the bridge's end and the dip behind it: nothing shows through, and it is so much lighter itself, as the street beside it with the photo. */
const BANK_LIGHTER = 'vec3(1.42, 1.43, 1.36)';
const MAIN: ReadonlySet<StreetKind> = new Set<StreetKind>(['motorway', 'trunk', 'primary', 'secondary', 'tertiary']);
/** ms a frame: no further step of a square is made after it, nor so many more lines of a tile cut up. */
const BUDGET = 1, LINES = 20;
/** The same where one is missing already, as at the start. */
const MISSING = 8;
/** Streets and decks this far round a square say what its own streets lie on, m. */
const ROUND = 150;
/** Past the map's own terrain the land comes in tiles, finer ones later: a square is made again where it is no longer within this of what it was, m. */
const MOVED = 0.1;
/** Decks are not set back in depth as the ground is, and come 8 steps forward as roofs do (houses.ts): a road on them comes forward by what the material goes back and so much more, in steps of the buffer. */
const BACK = 33, AHEAD = 16;
/** In the vertex shader: on a deck, or the bank at its end. Those cast shadows, so the road on them is looked up in the shadow maps as they are, or takes the deck's own in stripes. */
const ON_DECK = `(length(normal) > ${(RAISED.deck - 0.02).toFixed(2)} && length(normal) < ${(RAISED.bank + 0.02).toFixed(2)})`;
/** The bit of the stencil that says a street is painted here. */
const STENCIL = 1;
const NO_CLEARANCE = { ends: 0, sides: 0, other: 0 };

/** Gone at reach; and which of them are dirt roads, and which on decks, by the length of their normals (streetRibbons.ts). */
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
      CUSTOM_VERTEX_MAIN_END: `vAcross = dot(normal, normal) < 0.64 ? (length(normal) - ${DIRT.middle.toFixed(2)}) * ${(1 / DIRT.edge).toFixed(2)} : abs(length(normal) - ${RAISED.bank.toFixed(2)}) < 0.02 ? 4.0 : 9.0;
        if (vAcross == 4.0 || abs(length(normal) - ${RAISED.deck.toFixed(2)}) < 0.02) gl_Position.z -= ${((BACK + AHEAD) * DEPTH_STEP).toExponential(8)} * gl_Position.w;`,
    };
    const ratio = [SOIL.r / ASPHALT.r, SOIL.g / ASPHALT.g, SOIL.b / ASPHALT.b].map((c) => c.toFixed(3)).join(', ');
    // Not UPDATE_ALPHA: only materials with a picture get there.
    // Positions and the eye are both relative to the floating origin: their distance is true.
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: 'varying float vAcross;',
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: `if (vAcross < 2.0) diffuseColor *= vec3(${ratio}); else if (vAcross < 5.0) diffuseColor *= ${BANK_LIGHTER};`,
      CUSTOM_FRAGMENT_BEFORE_FOG:
        `color.a *= (vAcross < 2.0 ? ${DIRT_COVER.toFixed(2)} * clamp((1.0 - abs(vAcross)) * ${(1 / SOFT).toFixed(2)}, 0.0, 1.0) : vAcross < 5.0 ? 1.0 : ${COVER.toFixed(2)}) * (1.0 - smoothstep(${(1 - FADE).toFixed(2)} * streetReach, streetReach, distance(vPositionW, vEyePosition.xyz)));`,
    };
  }
}

/** A square of SIDE: i, j count them, x, z is its middle, top no lower than its ground. mesh: null, nothing to draw. */
interface Square { i: number; j: number; x: number; z: number; top: number; stretches: StreetStretch[]; mesh?: Mesh | null; /** The bridges it was made with. */ bridges?: readonly PlacedBridge[]; /** They are others now: made again, and drawn as it is until then. */ stale?: boolean; /** The land's height at some places when it was made. */ lands?: readonly number[]; /** On the map's own terrain. */ own: boolean }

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
  material.zOffsetUnits = BACK;
  // Where streets cross, one of them only: two would be darker.
  material.stencil.enabled = true;
  material.stencil.func = Constants.NOTEQUAL;
  material.stencil.funcRef = material.stencil.funcMask = material.stencil.mask = STENCIL;
  material.stencil.opStencilDepthPass = Constants.REPLACE;
  noShine(material);
  new StreetFade(material, reach);
  receiveShade(material, ON_DECK);
  detailGround(material, scenery, 'paving');
  material.freeze(); // never changed

  const pool = createGroundPool(scene), batch = createBatch('streets', scene, { alphaIndex: 0 }); // before anything else seen through
  let lastSpare = 0;
  const squares = new Map<string, Square>(), meshes = new Set<Mesh>(), wanted: Square[] = [];
  /** The world's tiles asked for, and the streets that have come and wait to be cut up. */
  const asked = new Map<string, Asked>(), arrived: Street[] = [];
  const tops = new GroundTriangles(), sea = -(origin?.elevation ?? 0), land = (x: number, z: number) => heightAt(map, x, z), skip = (x: number, z: number) => onPaving(paving, x, z, NO_CLEARANCE);
  /** How often the city's bridges had changed when the squares were last held against them. */
  let changes = 0;
  /** The one being made. */
  let begun: { square: Square; steps: Generator<undefined, void> } | undefined;
  /** Files still on their way, and whether the squares near the eye are known. */
  let coming = 0, looked = false;
  let shown = true, gone = false, eyeX = 0, eyeY = 0, eyeZ = 0;

  function add(streets: readonly Street[]) {
    const drawn = main ? streets.filter((s) => MAIN.has(s.kind)) : streets;
    for (const [key, stretches] of streetTiles(drawn, SIDE, skip)) {
      const square = squares.get(key);
      if (square) {
        square.stretches.push(...stretches);
        forget(square);
      } else {
        const [i, j] = key.split(',').map(Number);
        const x = (i + 0.5) * SIDE, z = (j + 0.5) * SIDE, half = SIDE / 2 + OUT;
        const under = parts.filter((p) => p.x0 < x + half && p.x1 > x - half && p.z0 < z + half && p.z1 > z - half), own = under.length > 0;
        squares.set(key, { i, j, x, z, top: own ? Math.max(...under.map((p) => p.top)) : land(x, z), stretches, own });
      }
      // What is on decks beside it may be followed from these.
      const { i, j } = squares.get(key)!;
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
        const beside = squares.get(`${i + a},${j + b}`);
        if (beside?.bridges?.length) beside.stale = true;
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
    square.stale = false;
  }

  const bridgesRound = ({ x, z }: Square) => {
    const far = SIDE / 2 + ROUND;
    return map.world?.city?.bridgesIn({ x0: x - far, z0: z - far, x1: x + far, z1: z + far }) ?? [];
  };
  /** The land at nine places of a square. */
  const landsOf = ({ x, z }: Square) => [-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => land(x + i * SIDE / 2, z + j * SIDE / 2)));
  /** Asks for the streets that are near, where they can lie on anything. */
  function ask() {
    if (!shown || !looked || !origin) return;
    const ahead = reach + STREETS_AHEAD, box = { x0: eyeX - ahead, z0: eyeZ - ahead, x1: eyeX + ahead, z1: eyeZ + ahead };
    if (parts.some((p) => p.x0 < box.x1 && p.x1 > box.x0 && p.z0 < box.z1 && p.z1 > box.z0) || map.world?.city?.bridgesIn(box).length) worldTreeTilesAround(origin, eyeX, eyeZ, ahead, WORLD_STREET_ZOOM).forEach(load);
  }
  /** Once a tile of the city has come or gone: which squares are to be made again. */
  function holdAgainstBridges() {
    changes = map.world?.city?.changes ?? 0;
    for (const square of squares.values()) {
      if (!square.bridges) continue;
      const now = bridgesRound(square), { bridges } = square;
      square.stale = now.length !== bridges.length || now.some(({ b }, i) => b !== bridges[i].b);
    }
  }

  function* make(square: Square): Generator<undefined, void> {
    const bridges = bridgesRound(square), half = SIDE / 2 + OUT, far = SIDE / 2 + ROUND, { x, z } = square;
    square.stale = false;
    square.bridges = bridges;
    square.lands = !square.own && bridges.length ? landsOf(square) : undefined;
    let stretches = square.stretches.filter((s) => !s.of.bridge), decks: DeckTops | undefined;
    if (bridges.length) {
      decks = new DeckTops();
      for (const { b, x: bx, z: bz } of bridges) { decks.add(b, bx, bz, sea, { x0: x - far, z0: z - far, x1: x + far, z1: z + far }); yield; }
      if (decks.empty) decks = undefined;
    }
    if (!decks && !square.own) stretches = [];
    if (decks) {
      const near = new Set<Street>();
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const s of squares.get(`${square.i + i},${square.j + j}`)?.stretches ?? []) near.add(s.of);
      const over = yield* roadsOnDecks([...near], decks, land, SIDE, `${square.i},${square.j}`, skip);
      for (const s of over.values()) for (const { deck } of s) if (deck) square.top = Math.max(square.top, ...deck);
      stretches = [...stretches.filter((s) => !over.has(s.of)), ...[...over.values()].flat()];
    }
    const ground = yield* groundUnder(parts, square.i, square.j, SIDE);
    if (decks) {
      tops.begin(x - half, z - half, x + half, z + half);
      tops.add({ x: 0, z: 0, positions: decks.positions, normals: decks.normals, indices: decks.indices, x0: x - half, z0: z - half, x1: x + half, z1: z + half });
      tops.sort();
      yield;
    }
    const { positions, normals, indices } = yield* (decks ? layRoads(stretches, x, z, ground, LIFTS.street, tops, land) : layRibbons(stretches, x, z, ground, LIFTS.street));
    if (square.mesh) { // as it was with other bridges
      meshes.delete(square.mesh);
      square.mesh.dispose();
    }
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
      const far = away(square), { lands } = square;
      if (lands && far <= reach + spare + EARLY && !square.stale && landsOf(square).some((y, i) => Math.abs(y - lands[i]) > MOVED)) square.stale = true;
      const on = shown && far <= reach + spare;
      if (shown && far <= reach + spare + EARLY && (square.mesh === undefined || square.stale) && square !== begun?.square) wanted.push(square);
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
      ask();
      look(spare);
    },
    /** Each frame: cuts up some of the lines that have come, or else makes some of the squares that are near. */
    build() {
      if ((map.world?.city?.changes ?? 0) !== changes) {
        holdAgainstBridges();
        ask();
        look(lastSpare);
      }
      const next = begun?.square ?? wanted.at(-1), missing = next && !next.mesh && (!meshes.size || shows(next, lastSpare));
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
