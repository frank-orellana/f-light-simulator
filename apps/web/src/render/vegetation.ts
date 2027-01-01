// The game's trees (docs/TREES.md), of the kinds in trees.json, made by apps/tools/asset-pipeline/models/treeSet.ts,
// each drawn in one of three levels:
// - the nearest few, by count: models (nearestTrees.ts);
// - then crossed billboards: 3 quads through the trunk, each showing the tree from its side, and a roof;
// - far, an impostor: one quad facing the camera that shows the tree as it looks from that
//   direction (hemi-octahedral views, from straight down to level).
// Past the trees' reach, nothing (the aerial photo shows the woods). Each level fades into
// the next with complementary dithers (distanceFade.ts), so no tree pops; each is in tiles of
// its own size (tiles.ts), small near, where trees cost most.
// Per tree: its place, turn and size (the matrix), its leaves' colour (tint rgb, per season)
// and its kind (tint w).
// On High and Ultra the near trees and billboards sway in a breeze (Look.sway), and the
// impostors blend their three nearest views (Look.blend).
// Only the billboards cast shadows: they are drawn in their tiles from the camera out, near
// trees too. The camera sees all kinds' billboards in one mesh a tile (mergedBillboards: one
// draw, not one per kind), the shadows a mesh per kind, made as before and never drawn by a camera. None takes the sun's shadows: the shadow of one level would fall on another in
// the same crown and blacken it; the leaves' normals, pointing out of the crown, shade it.
// Floating origin: shader positions are the camera's offset away (scene.ts); the shaders
// work on those, never on absolute ones.
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { Material } from '@babylonjs/core/Materials/material';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import type { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import type { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import type { Scene } from '@babylonjs/core/scene';
import { heightAt, treeShown, type FieldMap, type FileTree, type Tree } from '@f-light/core/map';
import { decodeTrees } from '@f-light/core/treeFile';
import { keptMaps } from '../platform/keptMaps';
import { placeFetch } from '../platform/placeFiles';
import { levelFor } from '@f-light/core/levels';
import { forestOf, impostorGrid, treeLook, treeRandom, treeShape, type Forest, type SpeciesKinds, type TreeSpecies } from '@f-light/core/trees';
import type { Season, SceneryDetail } from '@f-light/core/settings';
import { setBatched } from './batch';
import { fadeWithDistance } from './distanceFade';
import { coverByAlpha, defineSoft, freezeSoft, SOFT_FROM, softEdges } from './softEdges';
import { treeDissolve, treeFolder, treeMargin, treeReach, treeSharp, treesNear } from '../dev/treeSet';
import { nearestTrees, pixelsOf, type DrawnTree, type NearestTrees } from './nearestTrees';
import { packPhoto } from './packPhoto';
import { pngTexture } from './pngTexture';
import { Copies, tiled } from './tiles';
import { inSlices } from './slices';

type Crop = [number, number, number, number];
/** Each corner's x-intercept along bottom/top, then y-intercept along left/right: left bottom, right bottom, right top, left top. */
type Cuts = [number, number, number, number, number, number, number, number];

/** What a set says of its trees (trees.json), for a tree 1 m tall in the game's axes. */
interface TreesInfo {
  /** The kinds of tree, in the order of the pictures, as many as the set has. */
  kinds: string[];
  /** How tall each is (about 1 m: a bush is lower), and which of them each species is drawn as. */
  heights: number[];
  species: SpeciesKinds;
  /** Views per billboard picture, every 180 / sides degrees. */
  sides: number;
  /** Impostor views per side, and the sphere they frame (the same for every kind). */
  grid: number; centre: [number, number, number]; radius: number;
  /**
   * The part of the pictures that shows anything, per kind (billboards: and view): left, bottom,
   * right, top, 0 to 1. Only that is drawn: trees overlap many deep, and an empty pixel costs a slow GPU as much as a tree's.
   */
  crops: { billboards: Crop[][]; impostor: Crop[] };
  /**
   * What is cut off the corners of those (asset-pipeline's treeOutlines.ts), so that eight sides close
   * round what shows: two in three of a whole quad's pixels were empty. impostor: per kind and view, each its own rectangle and cuts, in 255ths.
   */
  outlines: { billboards: Cuts[][]; impostor: number[][][] };
  /**
   * Per kind, the crown from straight above, one more column of the billboards: the part that shows
   * anything, and how high the roof it is drawn on stands in the middle and at its edge; how high the
   * crown's middle is, and half the crown's height.
   */
  tops: { crop: Crop; middle: number; edge: number; centre: number; half: number }[];
  /** Half of what a billboard's view shows, round (0, 0.5), m. */
  frame: number;
  /** Per kind, the levels its model for the nearest trees comes in (near-<level>.glb). */
  near: Record<string, SceneryDetail[]>;
}

export interface Trees {
  info: TreesInfo;
  forest: Forest;
  /** Per kind, the parts of the models of the nearest trees (nearestTrees.ts): what multiplies their pictures is in their colours. None: no tree is one. */
  models?: { data: VertexData; texture: Texture; leaves: boolean }[][];
  /** Billboard views: per kind, a row of colour and above it a row of leaf cover: of the leaves' own part of the colour. */
  billboards: Texture;
  /** The impostors' views: colour; normal (rg), leaves (b, as the row of leaf cover). Alpha: cover. Kinds in a 2D grid (impostorGrid). */
  impostor: Texture;
  impostorNormal: Texture;
}

/**
 * A rectangle with its corners cut has eight, here in order round it: of the corner each was cut from
 * its x and y (0 or 1), and whether the cut moved it along x, or else along y. And its six triangles.
 */
const EIGHT = [[0, 0, 0], [0, 0, 1], [1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1], [0, 1, 1], [0, 1, 0]] as const;
const EIGHT_TRIANGLES = [0, 1, 2, 2, 3, 4, 4, 5, 6, 6, 7, 0, 0, 2, 4, 0, 4, 6];
/** Where those are in the picture (the shader's: treeEighth). */
const eightCorners = ([x0, y0, x1, y1]: Crop, o: Cuts) => EIGHT.map(([x, y, along]) => {
  const i = y ? 3 - x : x;
  return along ? [o[i], y ? y1 : y0] as const : [x ? x1 : x0, o[4 + i]] as const;
});

/** Impostor-only assets for streamed distant world trees (no glTF needed). */
export interface TreeImpostors {
  info: TreesInfo;
  forest: Forest;
  impostor: Texture;
  impostorNormal: Texture;
}

const treesInfos = new Map<string, Promise<Pick<Trees, 'info' | 'forest'>>>();
/** A set's trees.json: read once, for the map's own trees and the streamed forests alike. */
function treesInfo(folder: string) {
  const file = `${folder}/trees.json`;
  let reading = treesInfos.get(file);
  if (!reading) {
    reading = (async () => {
      const answer = await fetch(file);
      if (!answer.ok) throw new Error(`no trees: ${file} is missing (docs/TREES.md, "Tree sets")`);
      const info = await answer.json() as TreesInfo;
      if (!info.species || !info.near) throw new Error(`no trees: ${file} does not say which kinds each species is, or has no near models; build the set again with pnpm tree-set`);
      return { info, forest: forestOf(info.kinds, info.heights, info.species) };
    })();
    treesInfos.set(file, reading);
    reading.catch(() => treesInfos.delete(file)); // the next map asks again
  }
  return reading;
}

/** What every map's trees are drawn with, but for the nearest. */
export const pictureFiles = () => ['trees.json', 'billboards.png', 'impostor.png', 'impostor-normal.png'].map((file) => `${treeFolder()}/${file}`);

/** One of a set's own pictures, packed once it has loaded; not one of normals, whose light gets blotchy by it. */
function picture(scene: Scene, folder: string, file: string, pack = true) {
  const t: Texture = pngTexture(scene, `${folder}/${file}`, pack ? () => packPhoto(scene, t) : undefined);
  t.hasAlpha = true;
  t.wrapU = t.wrapV = Texture.CLAMP_ADDRESSMODE; // a view must not take in its neighbour's
  return t;
}

/** Loads only the impostor atlas and metadata for distant world trees (owned by the caller). */
export async function loadTreeImpostors(scene: Scene): Promise<TreeImpostors> {
  const folder = treeFolder();
  const told = await treesInfo(folder);
  return { ...told, impostor: picture(scene, folder, 'impostor.png'), impostorNormal: picture(scene, folder, 'impostor-normal.png', false) };
}

/** A loaded mesh's geometry in the game's axes. */
function geometryOf(mesh: Mesh) {
  // The importer's mirror for glTF baked in (transform turns
  // the winding back with it). The importer also draws its meshes clockwise, where our new
  // meshes draw counter-clockwise: turn the faces once more, or the bark's culling keeps only
  // the trunks' inside faces and they look like hollow halves.
  const data = VertexData.ExtractFromMesh(mesh, true, true);
  data.transform(mesh.computeWorldMatrix(true));
  if (mesh.sideOrientation === Material.ClockWiseSideOrientation) {
    const ix = data.indices!;
    for (let i = 0; i < ix.length; i += 3) [ix[i + 1], ix[i + 2]] = [ix[i + 2], ix[i + 1]];
  }
  return data;
}

/** A set's near models: the meshes named wood_<kind>_<n> and leaves_<kind>_<n>, with their materials' pictures, which outlive the container. */
async function nearModels(kinds: string[], levels: SceneryDetail[], folder: string, scene: Scene): Promise<NonNullable<Trees['models']>> {
  const containers = new Map(await Promise.all([...new Set(levels)].map(async (level) => [level, await LoadAssetContainerAsync(`${folder}/near-${level}.glb`, scene, { pluginOptions: { gltf: { useSRGBBuffers: false } } })] as const)));
  const models = kinds.map((kind, k) => containers.get(levels[k])!.meshes.filter((m) => m.name.split('_')[1] === kind).map((m) => {
    const texture = (m.material as PBRMaterial | null)?.albedoTexture;
    if (!(m instanceof Mesh) || !(texture instanceof Texture)) throw new Error(`near models: no picture on ${m.name}`);
    return { data: geometryOf(m), texture, leaves: m.name.startsWith('leaves_') };
  }));
  const kept = new Set<BaseTexture>(models.flat().map((m) => m.texture));
  for (const container of containers.values()) {
    container.textures = container.textures.filter((t) => !kept.has(t));
    container.dispose();
  }
  for (const t of kept) scene.addTexture(t);
  return models;
}

/** The pictures, and the near models of this scenery detail. */
export async function loadTrees(scene: Scene, scenery: SceneryDetail = 'high'): Promise<Trees> {
  const folder = treeFolder(), { info, forest } = await treesInfo(folder);
  const models = levelsOf(scenery).nearest ? await nearModels(info.kinds, info.kinds.map((kind) => levelFor(scenery, info.near[kind])), folder, scene) : undefined;
  return {
    info, forest, models,
    billboards: picture(scene, folder, 'billboards.png'),
    impostor: picture(scene, folder, 'impostor.png'),
    impostorNormal: picture(scene, folder, 'impostor-normal.png', false),
  };
}

/** Trees loaded but not planted (another map meanwhile, or none on this one): no mesh's material frees their pictures. */
export function disposeTrees({ models, billboards, impostor, impostorNormal }: Trees) {
  for (const t of [...new Set(models?.flat().map((m) => m.texture)), billboards, impostor, impostorNormal]) t.dispose();
}

/** How a material draws trees (TreeLook). */
interface Look {
  /**
   * Which parts take the tree's tint: none (wood), all (leaves), by the cover row above (billboards and their roof, each only
   * where it is seen well, not edge-on: treePlane), impostor.
   */
  leaves: 'none' | 'all' | 'cover' | 'impostor';
  /** All kinds' billboards in one mesh (mergedBillboards): each tree's quads made from its kind's crops. */
  merged?: boolean;
  /** Sways in the breeze (High and Ultra): every part of a tree alike, so they stay together. */
  sway?: boolean;
  /** Impostor: blends the three views nearest the eye's direction, not just the nearest (High and Ultra). */
  blend?: boolean;
  /** Drawn past SOFT_FROM: its edges are soft in a headset too (softEdges.ts). */
  far?: boolean;
}

/**
 * The breeze the trees sway in, the way it blows (x east, z north): from the west-north-west,
 * as the windsock drifts when calm (airfieldAids.ts). No session wind reaches the scenery yet.
 */
const BREEZE = [Math.sin(0.625 * Math.PI), Math.cos(0.625 * Math.PI)];
/** The sway's clock wraps every this many seconds; its rates are whole multiples of 2π over it. */
const SWAY_PERIOD = 100 * Math.PI;

const vertexDefinitions = /* glsl */ `
#ifdef TREE_LOOK
#if defined(TREE_MERGED) || defined(TREE_IMPOSTOR)
// eightCorners: where in a picture a corner of this outline is. side: of the box, 0 or 1; along: cut along x, else y.
vec2 treeEighth(vec4 box, vec4 xCuts, vec4 yCuts, vec2 side, bool along) {
  vec2 cx = side.y < 0.5 ? xCuts.xy : xCuts.wz;
  vec2 cy = side.y < 0.5 ? yCuts.xy : yCuts.wz;
  return along
    ? vec2(side.x < 0.5 ? cx.x : cx.y, side.y < 0.5 ? box.y : box.w)
    : vec2(side.x < 0.5 ? box.x : box.z, side.x < 0.5 ? cy.x : cy.y);
}
#endif
attribute vec4 tint;
varying vec4 vTint;
#ifdef TREE_COVER
#ifdef TREE_MERGED
vec2 treePlane;
// The crown as a ball stretched to its size: its middle and half its size, in the tree's axes.
vec3 treeCrownAt, treeCrownHalf;
#else
attribute vec2 treePlane;
#endif
varying float vTreeShown;
varying vec4 vTreeWood; // the light on wood, and how far up out of the crown's foot, 0 to 1 over the height where limbs come to have the leaves'
#endif
#ifdef TREE_MERGED
attribute vec4 treeBillboard;
// crossedBillboards' normal at (x, y) of a quad: out from the crown's centre, a little forward.
vec3 treeQuadCorner(vec3 right, vec3 view, float x, float y) {
  return normalize(normalize(right * (2.0 * x - 1.0) + vec3(0.0, 2.0 * y - 1.0, 0.0)) + view * 0.3);
}
#endif
#ifdef TREE_IMPOSTOR
varying vec2 vImpostorUV;
varying vec3 vImpostorRight;
varying vec3 vImpostorUp;
varying vec3 vImpostorView;
#ifdef TREE_BLEND
varying vec2 vImpostorUV1;
varying vec2 vImpostorUV2;
varying vec3 vImpostorWeights;
#endif
varying vec3 vImpostorBall; // where on a ball that fills the tree's outline, -1 to 1, and how much of the light is its, not the picture's own normals', 0 to 1
uniform highp sampler2D treeOutlines;
// 0 for a tree nearer than treeFar.x, so many times its height, to 1 past treeFar.y.
float small(float away) { return clamp((away - treeFar.x) / (treeFar.y - treeFar.x), 0.0, 1.0); }
// Widens an outline to hold the view's at cell too: box, each corner's x-intercepts, and y-intercepts.
void treeHold(vec2 cell, float grid, float kind, inout vec4 box, inout vec4 xCuts, inout vec4 yCuts) {
  ivec2 at = ivec2(vec2(3.0, 1.0) * (min(cell, vec2(grid - 1.0)) + vec2(kind * grid, 0.0)) + 0.5);
  vec4 b = texelFetch(treeOutlines, at, 0);
  vec4 x = texelFetch(treeOutlines, at + ivec2(1, 0), 0);
  vec4 y = texelFetch(treeOutlines, at + ivec2(2, 0), 0);
  box = vec4(min(box.xy, b.xy), max(box.zw, b.zw));
  xCuts = vec4(min(xCuts.x, x.x), max(xCuts.yz, x.yz), min(xCuts.w, x.w));
  yCuts = vec4(min(yCuts.xy, y.xy), max(yCuts.zw, y.zw));
}
// Where a corner of the quad is in the pictures, in the view at cell of a kind's grid.
vec2 treeImpostorUV(vec2 cell, vec2 corner, float grid, float kind, vec2 tiles) {
  float k = floor(kind + 0.5);
  float row = floor((k + 0.5) / tiles.x);
  float col = k - row * tiles.x;
  vec2 uv = (min(cell, vec2(grid - 1.0)) + corner + 0.5) / grid;
  return (uv + vec2(col, row)) / tiles;
}
#endif
#endif
`;

// Impostor: the quad's corners (sign of position.xy) spread on the plane facing the camera
// through the tree's centre; which view of the tree it shows from the camera's direction in
// the tree's own axes (its turn undone), in its kind's views (tint.w). Up in each view is
// the world's up as seen along it, as the views were made (treeBake.ts). Blended: the three
// views round that direction (the corners of its triangle of the grid), weighed by how near each.
// Merged: the vertex as crossedBillboards places it for the tree's kind (tint.w): a quad's
// corner (treeBillboard: view, x and y of its crop, and whether it is cut along x), or the roof's (view -1; w: its middle).
// Cover: how well the camera sees a billboard, the same all over it. One seen edge-on shows only
// streaks, and from above the crossed ones make a star: there the roof takes over.
const worldVertex = /* glsl */ `
#ifdef TREE_COVER
  {
    vec3 view = normalize(vEyePosition.xyz - (finalWorld * vec4(0.0, 0.5, 0.0, 1.0)).xyz);
    bool roof = dot(treePlane, treePlane) < 0.5;
    vec3 plane = normalize(mat3(finalWorld) * (roof ? vec3(0.0, 1.0, 0.0) : vec3(treePlane.x, 0.0, treePlane.y)));
    vTreeShown = roof ? smoothstep(0.55, 0.7, view.y) : smoothstep(0.24, 0.3, abs(dot(plane, view)));
    if (vTreeShown == 0.0) worldPos = finalWorld[3];
  }
#endif
#ifdef TREE_SWAY
  {
    // Bent downwind, the more the higher (as the square of the height in the tree), a little to
    // and fro, and across; each tree in its own time, from its turn and size (not its place,
    // which the floating origin moves).
    float bend = clamp(positionUpdated.y, 0.0, 1.2);
    bend *= bend * length(finalWorld[1].xyz);
    float phase = 6.2832 * fract(sin(dot(vec3(finalWorld[0].x, finalWorld[0].z, finalWorld[2].x), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
    vec3 down = vec3(treeWind.x, 0.0, treeWind.y), across = vec3(-treeWind.y, 0.0, treeWind.x);
    worldPos.xyz += bend * (down * (0.006 + 0.004 * sin(1.1 * treeWind.z + phase)) + across * (0.0015 * sin(2.7 * treeWind.z + 1.7 * phase)));
  }
#endif
#ifdef TREE_IMPOSTOR
  {
    vec3 centre = (finalWorld * vec4(treeCentre, 1.0)).xyz;
    float size = length(finalWorld[1].xyz) * treeLook.y;
    vec3 view = normalize(vEyePosition.xyz - centre);
    // Seen from below its centre, a tree shows its side view (local.y below): the quad faces
    // that way too, upright. Tilted to the eye, it would draw the foot nearer and higher than
    // the ground it stands on, and the tree would rise off it as the camera comes close.
    vec3 level = vec3(view.x, max(view.y, 0.0), view.z);
    view = dot(level, level) > 1e-6 ? normalize(level) : vec3(0.0, 0.0, 1.0);
    vec3 up = vec3(0.0, 1.0, 0.0) - view * view.y;
    up = dot(up, up) > 1e-6 ? normalize(up) : vec3(0.0, 0.0, 1.0);
    vec3 right = cross(view, up);
    vec3 local = normalize(transpose(mat3(finalWorld)) * view);
    local.y = max(local.y, 0.0);
    vec2 p = local.xz / (abs(local.x) + local.y + abs(local.z));
    vec2 octa = vec2(p.x + p.y, p.x - p.y) * 0.5 + 0.5;
    float grid = treeLook.x, away = distance(vEyePosition.xyz, centre) / length(finalWorld[1].xyz);
    vec4 box = vec4(1.0, 1.0, 0.0, 0.0), xCuts = vec4(1.0, 0.0, 0.0, 1.0), yCuts = vec4(1.0, 1.0, 0.0, 0.0);
#ifdef TREE_BLEND
    vec2 at = octa * (grid - 1.0), cell = floor(at), f = at - cell;
    bool across = f.x > f.y;
    vec2 cell1 = cell + (across ? vec2(1.0, 0.0) : vec2(0.0, 1.0)), cell2 = cell + 1.0;
    vec3 shares = across ? vec3(1.0 - f.x, f.x - f.y, f.y) : vec3(1.0 - f.y, f.y - f.x, f.x);
    // A view of a small share isn't read. Its share fades to nothing first, so none comes or goes at once as the eye moves.
#ifdef TREE_SOFT
    shares = max(shares - 0.15, 0.0); // the slower a view gives way to the next, the less far trees shimmer in a headset
#else
    shares = max(shares - 0.25, 0.0);
    // Small on the screen, only the largest is, but where two are all but as large: a tree there goes from one view to the next within a tenth.
    shares = max(shares - 0.9 * max(shares.x, max(shares.y, shares.z)) * small(away), 0.0);
#endif
    shares /= shares.x + shares.y + shares.z;
    // The view of the largest share first: it alone tells most of the empty pixels, which then read no other (fragmentLeaves).
    if (shares.y > shares.x) { vec2 was = cell; cell = cell1; cell1 = was; shares.xy = shares.yx; }
    if (shares.z > shares.x) { vec2 was = cell; cell = cell2; cell2 = was; shares.xz = shares.zx; }
    if (shares.y > 0.0) treeHold(cell1, grid, tint.w, box, xCuts, yCuts);
    if (shares.z > 0.0) treeHold(cell2, grid, tint.w, box, xCuts, yCuts);
#else
    vec2 cell = floor(octa * (grid - 1.0) + 0.5);
#endif
    treeHold(cell, grid, tint.w, box, xCuts, yCuts);
    vec2 corner = (position.z == 0.0 ? mix(box.xy, box.zw, step(0.0, position.xy)) : treeEighth(box, xCuts, yCuts, step(0.0, position.xy), position.z > 0.0)) - 0.5;
    worldPos = vec4(centre + (right * corner.x + up * corner.y) * 2.0 * size, 1.0);
#ifdef TREE_BLEND
    vImpostorUV = treeImpostorUV(cell, corner, grid, tint.w, vec2(float(TREE_IMPOSTOR_COLS), float(TREE_IMPOSTOR_ROWS)));
    vImpostorUV1 = treeImpostorUV(cell1, corner, grid, tint.w, vec2(float(TREE_IMPOSTOR_COLS), float(TREE_IMPOSTOR_ROWS)));
    vImpostorUV2 = treeImpostorUV(cell2, corner, grid, tint.w, vec2(float(TREE_IMPOSTOR_COLS), float(TREE_IMPOSTOR_ROWS)));
    vImpostorWeights = shares;
#else
    vImpostorUV = treeImpostorUV(cell, corner, grid, tint.w, vec2(float(TREE_IMPOSTOR_COLS), float(TREE_IMPOSTOR_ROWS)));
#endif
    vImpostorRight = right;
    vImpostorUp = up;
    vImpostorView = view;
    vImpostorBall = vec3((corner + 0.5 - box.xy) / (box.zw - box.xy) * 2.0 - 1.0, small(away));
  }
#endif
`;

// The light on the billboards: that of the crown's side facing the eye, by where on it a point is seen, as its
// near model has it (treeSet.ts). The same for every quad of a tree, so no line shows where two of them cross.
const crownVertex = /* glsl */ `
#ifdef TREE_MERGED
  {
    vec3 eye = normalize(((vEyePosition.xyz - (finalWorld * vec4(treeCrownAt, 1.0)).xyz) * mat3(finalWorld)) / treeCrownHalf);
    vec3 at = (positionUpdated - treeCrownAt) / treeCrownHalf;
    at += eye * (0.667 - dot(at, eye)); // the mean depth of a ball: a straight line across a quad stays one
    vTreeWood.w = (positionUpdated.y - treeCrownAt.y + treeCrownHalf.y + 0.06) / 0.1;
    vNormalW = mat3(finalWorld) * (at / treeCrownHalf + vec3(0.0, 0.2, 0.0));
  }
#endif
#ifdef TREE_COVER
  {
    // The normals are the crown's, which face the ground at its foot: wood is lit as an upright round trunk is
    // on the average of the side seen, by how far round it the sun is from the eye. Between a quad's corners it is as good as straight.
    float low = max(length(treeSun.xz), 0.0001);
    float lit = max(0.5 - 0.5 * dot(normalize(vEyePosition.xz - worldPos.xz), treeSun.xz / low), 0.0);
    vTreeWood.rgb = 0.5 * (treeGround + treeSky) + 0.785 * lit * sqrt(lit) * low * treeSunColour;
  }
#endif
`;

const mergedVertex = /* glsl */ `
#ifdef TREE_MERGED
  {
    float kind = floor(tint.w + 0.5), x, y;
    int at = int(kind) * (3 * TREE_SIDES + 2);
    vec2 uvAt;
    if (treeBillboard.x >= 0.0) {
      at += int(treeBillboard.x + 0.5);
      vec2 corner = treeEighth(treeBillboards[at], treeBillboards[at + TREE_SIDES], treeBillboards[at + 2 * TREE_SIDES], treeBillboard.yz, treeBillboard.w > 0.5);
      x = corner.x;
      y = corner.y;
      float a = treeBillboard.x * 3.14159265 / float(TREE_SIDES);
      vec3 view = vec3(sin(a), 0.0, cos(a)), right = vec3(-view.z, 0.0, view.x);
      positionUpdated = vec3(0.0, 0.5, 0.0) + (right * (2.0 * x - 1.0) + vec3(0.0, 2.0 * y - 1.0, 0.0)) * TREE_HALF;
      normalUpdated = mix(
        mix(treeQuadCorner(right, view, 0.0, 0.0), treeQuadCorner(right, view, 1.0, 0.0), x),
        mix(treeQuadCorner(right, view, 0.0, 1.0), treeQuadCorner(right, view, 1.0, 1.0), x), y);
      uvAt = vec2(treeBillboard.x + x, 2.0 * kind + y);
      treePlane = view.xz;
    } else {
      vec4 crop = treeBillboards[at + 3 * TREE_SIDES], top = treeBillboards[at + 3 * TREE_SIDES + 1];
      x = mix(crop.x, crop.z, treeBillboard.y);
      y = mix(crop.y, crop.w, treeBillboard.z);
      bool middle = treeBillboard.w > 0.5;
      positionUpdated = vec3((1.0 - 2.0 * x) * TREE_HALF, middle ? top.x : top.y, (1.0 - 2.0 * y) * TREE_HALF);
      normalUpdated = normalize(vec3(1.0 - 2.0 * x, middle ? 1.0 : 0.8, 1.0 - 2.0 * y));
      uvAt = vec2(float(TREE_SIDES) + x, 2.0 * kind + y);
      treePlane = vec2(0.0);
    }
    uvUpdated = uvAt / vec2(float(TREE_COLS), 2.0 * treeLook.z);
    vec4 crown = treeBillboards[int(kind) * (3 * TREE_SIDES + 2) + 3 * TREE_SIDES], high = treeBillboards[int(kind) * (3 * TREE_SIDES + 2) + 3 * TREE_SIDES + 1];
    treeCrownAt = vec3((1.0 - crown.x - crown.z) * TREE_HALF, high.z, (1.0 - crown.y - crown.w) * TREE_HALF);
    treeCrownHalf = vec3((crown.z - crown.x) * TREE_HALF, high.w, (crown.w - crown.y) * TREE_HALF);
  }
#endif
`;

const fragmentDefinitions = /* glsl */ `
#ifdef TREE_LOOK
#ifdef TREE_SOFT
#define TREE_CUT(a, cut) float edge = clamp((a - cut) / max(fwidth(a), 0.0001) + 0.5, 0.0, 1.0); if (edge <= 0.0) discard;
#define TREE_EMPTY 0.01
#else
#define TREE_CUT(a, cut) if (a < cut) discard;
#define TREE_EMPTY 0.49
#endif
varying mediump vec4 vTint;
#ifdef TREE_COVER
varying mediump float vTreeShown;
varying mediump vec4 vTreeWood;
#endif
#ifdef TREE_IMPOSTOR
varying vec2 vImpostorUV;
varying mediump vec3 vImpostorRight;
varying mediump vec3 vImpostorUp;
varying mediump vec3 vImpostorView;
varying mediump vec3 vImpostorBall;
#ifdef TREE_BLEND
varying vec2 vImpostorUV1;
varying vec2 vImpostorUV2;
varying mediump vec3 vImpostorWeights;
#endif
uniform sampler2D impostorAlbedo;
uniform sampler2D impostorNormal;
#endif
#endif
`;

// Leaves have a short program of their own in place of the standard material's, which ends here.
// They overlap many deep, so on a slow GPU the woods cost what a leaf's pixel costs, and the
// standard one's general lighting took half the frame on a Mali-G52 (docs/PERFORMANCE.md,
// "What slowed the phones"). The light is the standard material's own sum, the sky and the
// sun on the normal; no fog, as it starts past the farthest tree (scene.ts).
// Leaves take the tree's tint (its kind and the season); bark in the same picture keeps its colour.
// Its numbers are mediump, colours and directions: phones do those faster, and the digits they lose show nothing. Where in a
// picture stays highp, and what is worked out from a place or a uniform is until it is put in one of these.
const fragmentLeaves = /* glsl */ `
#ifdef TREE_LEAVES
  {
    precision mediump float;
    vec3 sun = treeSun;
    vec3 sunColour = treeSunColour, sky = treeSky, ground = treeGround;
#ifdef TREE_IMPOSTOR
#ifdef TREE_BLEND
    // Each view weighed by its cover too, so the empty edge of one does not darken the others.
    // The shares are the same all over a tree, so reading within an if is safe: a pixel's neighbours read too.
    vec4 seen0 = texture2D(impostorAlbedo, vImpostorUV), seen1 = vec4(0.0), seen2 = vec4(0.0);
    // Empty whatever the others show: most of a tree's empty pixels end here, after one read. A soft edge
    // a pixel wide, as a far tree's is, begins where there is next to no cover: TREE_EMPTY is lower there.
    if (seen0.a * vImpostorWeights.x + 1.0 - vImpostorWeights.x < TREE_EMPTY) discard;
    if (vImpostorWeights.y > 0.0) seen1 = texture2D(impostorAlbedo, vImpostorUV1);
    if (vImpostorWeights.z > 0.0) seen2 = texture2D(impostorAlbedo, vImpostorUV2);
    vec3 weights = vImpostorWeights * vec3(seen0.a, seen1.a, seen2.a);
    float cover = weights.x + weights.y + weights.z;
    TREE_CUT(cover, 0.5)
    weights /= max(cover, 0.01);
    vec4 seen = vec4(seen0.rgb * weights.x + seen1.rgb * weights.y + seen2.rgb * weights.z, cover);
    vec3 far = vec3(0.0); // the normal in the view, and the leaves' own grey
    if (vImpostorBall.z < 1.0) {
      far = texture2D(impostorNormal, vImpostorUV).rgb * weights.x;
      if (vImpostorWeights.y > 0.0) far += texture2D(impostorNormal, vImpostorUV1).rgb * weights.y;
      if (vImpostorWeights.z > 0.0) far += texture2D(impostorNormal, vImpostorUV2).rgb * weights.z;
    }
#else
    vec4 seen = texture2D(impostorAlbedo, vImpostorUV);
    TREE_CUT(seen.a, 0.5)
    vec3 far = vImpostorBall.z < 1.0 ? texture2D(impostorNormal, vImpostorUV).rgb : vec3(0.0);
#endif
    float most = max(seen.r, max(seen.g, seen.b)), least = min(seen.r, min(seen.g, seen.b)), hue = (most - least) / max(most, 0.01);
    // The colour is packed and the normals aren't, so where wood and leaves meet they differ a little: dark red and pale specks. The leaves'
    // part is no more than the colour's own grey, and where there are leaves, no less than so little colour tells.
    far.b = clamp(far.b, step(0.1, far.b) * most * max(1.0 - 4.0 * hue, 0.0), least);
    // Too small on the screen for its normals to show, a tree is lit as a ball, and they aren't read: half of what a pixel reads.
    // Which part is leaves shows in the colour itself, for them to be tinted and not the trunk: leaves are grey, wood is not. A birch's
    // is hardly coloured, so less colour is enough down at the trunk; not higher, where the edges of leaves over a limb would lose their tint.
    // Wood is lit from the side, as a trunk stands upright: the ball's underside would leave it dark.
    if (vImpostorBall.z > 0.0) {
      float leafy = max(1.0 - mix(10.0, 4.0, smoothstep(-0.5, -0.1, vImpostorBall.y)) * hue, 0.0), grey = most * leafy;
      far = mix(far, vec3(vImpostorBall.xy * leafy * 0.5 + 0.5, grey), vImpostorBall.z);
    }
    vec2 across = far.rg * 2.0 - 1.0;
    vec3 n = across.x * vImpostorRight + across.y * vImpostorUp + sqrt(max(0.0, 1.0 - dot(across, across))) * vImpostorView;
    vec3 leaf = seen.rgb + far.b * (vTint.rgb - 1.0);
#else
    vec4 seen = texture2D(diffuseSampler, vDiffuseUV);
    TREE_CUT(seen.a, alphaCutOff)
#ifdef TREE_COVER
    if (vTreeShown < 1.0 && vTreeShown < fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))) discard;
#endif
    vec3 n = normalize(vNormalW);
    vec3 leaf = seen.rgb;
#ifdef TREE_COVER
    float cover = texture2D(diffuseSampler, vDiffuseUV + vec2(0.0, treeLook.w)).r;
    // How much of the colour is the leaves' own grey: exact between two pixels too, where a picture's filter mixes wood and leaves.
    vec3 wood = max(leaf - cover, 0.0);
    leaf = cover * vTint.rgb;
#else
    leaf *= vTint.rgb;
#endif
#if defined(VERTEXCOLOR) || defined(INSTANCESCOLOR) && defined(INSTANCES)
    leaf *= vColor.rgb;
#endif
#endif
    float facing = dot(n, -sun);
    vec3 light = min(mix(ground, sky, n.y * 0.5 + 0.5) + max(facing, 0.0) * sunColour, 1.0);
#ifdef TREE_COVER
    vec3 woodLight = min(vTreeWood.rgb, 1.0);
#ifdef TREE_MERGED
    woodLight = mix(woodLight, light, smoothstep(0.0, 1.0, vTreeWood.w)); // limbs among the leaves: as the leaves (darkened there too, treeSet.ts)
#endif
    leaf = leaf * light + wood * woodLight;
    light = vec3(1.0);
#endif
#ifdef TREE_SOFT
#ifdef FADE_SOFT
    edge *= fadeSoft;
#endif
    gl_FragColor = vec4(leaf * light, edge);
#else
    gl_FragColor = vec4(leaf * light, 1.0);
#endif
    return;
  }
#endif
`;

/** The impostors' outlines as a picture: left to right the kinds, in each its views as in theirs, three pixels wide. */
function outlinePicture(scene: Scene, { kinds, grid, outlines }: TreesInfo) {
  const width = 3 * grid * kinds.length, data = new Uint8Array(4 * width * grid);
  outlines.impostor.forEach((views, k) => views.forEach((view, i) => data.set(view, 4 * (Math.floor(i / grid) * width + 3 * (k * grid + i % grid)))));
  return RawTexture.CreateRGBATexture(data, width, grid, scene, false, false, Texture.NEAREST_SAMPLINGMODE);
}

const setLight = (ubo: UniformBuffer, name: string, { r, g, b }: Color3, i: number) => ubo.updateFloat3(name, r * i, g * i, b * i);

/**
 * An impostor shows one view, not a blend of three, and is lit as a ball, not by its picture's normals, from as many of the screen's
 * pixels as this tall, wholly at the second: most of what a city's far trees cost, and hardly seen (docs/PERFORMANCE.md, "Far trees of a city").
 * At 106 to 85 one view already showed: a tree seen from above lost its trunk.
 */
const SMALL = [71, 57];

/** A tree's look on a standard material (see Look). */
class TreeLook extends MaterialPluginBase {
  private readonly trees: Pick<Trees, 'info' | 'impostor' | 'impostorNormal'>;
  private readonly look: Look;
  /** Whether its edges are, in the picture being drawn. */
  private readonly soft: () => boolean;

  constructor(material: Material, trees: Pick<Trees, 'info' | 'impostor' | 'impostorNormal'>, look: Look) {
    super(material, 'TreeLook', 220, {
      TREE_LOOK: false, TREE_LEAVES: false, TREE_COVER: false, TREE_IMPOSTOR: false,
      TREE_MERGED: false, TREE_SIDES: 0, TREE_COLS: 0, TREE_HALF: 0, TREE_IMPOSTOR_COLS: 0, TREE_IMPOSTOR_ROWS: 0, TREE_SWAY: false, TREE_BLEND: false, TREE_SOFT: false,
    });
    this.trees = trees;
    this.look = look;
    const scene = material.getScene();
    this.soft = () => look.leaves !== 'none' && softEdges(scene, !!look.far);
    this._enable(true);
    if (look.leaves !== 'none') coverByAlpha(material, this.soft);
    freezeSoft(material, this.soft);
  }

  /** Impostor: each view's outline, three pixels each (treeHold). */
  private outlines?: RawTexture;
  /** Merged: per kind, each view's crop, then each one's x- and y-intercepts, the roof's crop, and its height in the middle and at the edge. */
  private billboardCrops?: Float32Array;
  /** The scene's lights, one of each for as long as it lives (sun.ts): looked up by name once, not at every draw. */
  private sun?: DirectionalLight;
  private sky?: HemisphericLight;
  private get impostor() { return this.look.leaves === 'impostor'; }
  /** treeBillboards' length: per kind, three for each view and two more (merged). */
  private get billboardsSize() { return this.trees.info.kinds.length * (3 * this.trees.info.sides + 2); }
  override getClassName() { return 'TreeLook'; }
  override prepareDefines(defines: Record<string, unknown>) {
    defines.TREE_LOOK = true;
    defineSoft(defines, 'TREE_SOFT', this.soft());
    defines.TREE_LEAVES = this.look.leaves !== 'none';
    if (this.look.leaves === 'none') defines.ALPHATEST = false; // solid, even where it is drawn among what is cut out (nearestTrees.ts)
    defines.SPECULARTERM = false; // wood does not shine
    defines.TREE_COVER = this.look.leaves === 'cover';
    defines.TREE_IMPOSTOR = this.impostor;
    defines.TREE_MERGED = !!this.look.merged;
    defines.TREE_SWAY = !!this.look.sway;
    defines.TREE_BLEND = this.impostor && !!this.look.blend;
    const { sides, frame } = this.trees.info;
    defines.TREE_SIDES = sides;
    defines.TREE_COLS = sides + 1;
    defines.TREE_HALF = frame;
    if (this.impostor) {
      const [cols, rows] = impostorGrid(this.trees.info.kinds.length);
      defines.TREE_IMPOSTOR_COLS = cols;
      defines.TREE_IMPOSTOR_ROWS = rows;
    }
  }
  override getAttributes(attributes: string[]) {
    attributes.push('tint');
    if (this.look.merged) attributes.push('treeBillboard');
    else if (this.look.leaves === 'cover') attributes.push('treePlane');
  }
  override getSamplers(samplers: string[]) {
    if (this.impostor) samplers.push('impostorAlbedo', 'impostorNormal', 'treeOutlines');
  }
  override getUniforms() {
    const declarations = `#ifdef TREE_LOOK
uniform vec4 treeLook;
uniform vec3 treeCentre;
uniform vec3 treeSun;
uniform vec3 treeSunColour;
uniform vec3 treeSky;
uniform vec3 treeGround;
uniform vec4 treeWind;
uniform vec2 treeFar;
#ifdef TREE_MERGED
uniform vec4 treeBillboards[${this.billboardsSize}];
#endif
#endif`;
    return {
      ubo: [
        { name: 'treeLook', size: 4, type: 'vec4' }, { name: 'treeCentre', size: 3, type: 'vec3' },
        { name: 'treeSun', size: 3, type: 'vec3' }, { name: 'treeSunColour', size: 3, type: 'vec3' },
        { name: 'treeSky', size: 3, type: 'vec3' }, { name: 'treeGround', size: 3, type: 'vec3' },
        { name: 'treeWind', size: 4, type: 'vec4' }, { name: 'treeFar', size: 2, type: 'vec2' },
        ...this.look.merged ? [{ name: 'treeBillboards', size: 4, type: 'vec4', arraySize: this.billboardsSize }] : [],
      ],
      vertex: declarations,
      fragment: declarations,
    };
  }
  override bindForSubMesh(ubo: UniformBuffer) {
    const { grid, radius, centre, kinds } = this.trees.info;
    // The cover row is a row of views above the colour (billboards.png: two rows per kind).
    ubo.updateFloat4('treeLook', grid, radius, kinds.length, 1 / (2 * kinds.length));
    ubo.updateFloat3('treeCentre', centre[0], centre[1], centre[2]);
    const scene = this._material.getScene();
    const sun = this.sun ??= scene.getLightByName('sun') as DirectionalLight, sky = this.sky ??= scene.getLightByName('sky') as HemisphericLight;
    const d = sun.direction;
    ubo.updateFloat3('treeSun', d.x, d.y, d.z);
    setLight(ubo, 'treeSunColour', sun.diffuse, sun.intensity);
    setLight(ubo, 'treeSky', sky.diffuse, sky.intensity);
    setLight(ubo, 'treeGround', sky.groundColor, sky.intensity);
    if (this.look.sway) ubo.updateFloat4('treeWind', BREEZE[0], BREEZE[1], (performance.now() / 1000) % SWAY_PERIOD, 0);
    if (this.look.merged) {
      const { kinds, sides, crops, outlines, tops } = this.trees.info;
      ubo.updateFloatArray('treeBillboards', this.billboardCrops ??= new Float32Array(kinds.flatMap((_, k) => [
        ...crops.billboards[k].slice(0, sides).flat(),
        ...outlines.billboards[k].slice(0, sides).flatMap((o) => o.slice(0, 4)),
        ...outlines.billboards[k].slice(0, sides).flatMap((o) => o.slice(4, 8)),
        ...tops[k].crop, tops[k].middle, tops[k].edge, tops[k].centre, tops[k].half,
      ])));
    }
    if (this.impostor) {
      const camera = scene.activeCamera, pixels = camera ? pixelsOf(camera.rigParent ?? camera) : 0;
      ubo.updateFloat2('treeFar', pixels / SMALL[0], pixels / SMALL[1]);
      ubo.setTexture('treeOutlines', this.outlines ??= outlinePicture(scene, this.trees.info));
      ubo.setTexture('impostorAlbedo', this.trees.impostor);
      ubo.setTexture('impostorNormal', this.trees.impostorNormal);
    }
  }
  override getActiveTextures(textures: BaseTexture[]) {
    if (this.impostor) textures.push(this.trees.impostor, this.trees.impostorNormal);
  }
  override hasTexture(texture: BaseTexture) {
    return this.impostor && (texture === this.trees.impostor || texture === this.trees.impostorNormal);
  }
  override dispose(forceDisposeTextures?: boolean) {
    this.outlines?.dispose();
    if (forceDisposeTextures && this.impostor) {
      this.trees.impostor.dispose();
      this.trees.impostorNormal.dispose();
    }
  }
  override getCustomCode(shaderType: string): Record<string, string> {
    if (shaderType === 'vertex') {
      return {
        CUSTOM_VERTEX_DEFINITIONS: vertexDefinitions,
        CUSTOM_VERTEX_UPDATE_POSITION: mergedVertex,
        CUSTOM_VERTEX_UPDATE_WORLDPOS: worldVertex,
        CUSTOM_VERTEX_MAIN_END: `${crownVertex}
#ifdef TREE_LOOK
  vTint = tint;
#endif`,
      };
    }
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: fragmentDefinitions,
      CUSTOM_FRAGMENT_MAIN_BEGIN: fragmentLeaves,
    };
  }
}

/**
 * Per scenery detail, where the billboards end, m, and the impostors take over, which reach as far as the trees do: sooner
 * on Medium and High, where impostors cost less and look the same (docs/PERFORMANCE.md, "Impostors sooner"). casters: how far
 * trees cast shadows, m. fine: treeMeshes. Each level fades into the next over the last BAND of its reach.
 */
const LEVELS: Record<SceneryDetail, { billboards: number; casters: number; fine: boolean }> = {
  low: { billboards: 200, casters: 200, fine: false },
  medium: { billboards: 300, casters: 500, fine: false },
  high: { billboards: 400, casters: 600, fine: true },
  ultra: { billboards: 1200, casters: 1200, fine: true },
};
/** How many of the nearest trees are models (nearestTrees.ts). */
const NEAREST: Record<SceneryDetail, number> = { low: 32, medium: 64, high: 256, ultra: 256 };
/** Of those, only the ones a pixel of whose picture is over this many of the screen's wide; 0: all (nearestTrees.ts, `detail`). */
const NEAREST_SHARP: Record<SceneryDetail, number> = { low: 1, medium: 0, high: 0, ultra: 0 };
/** Past this from the camera or the aircraft no tree is a model, m; nor where the billboards give way to impostors, which it does not hide. */
const NEAREST_REACH = 500;
const levelsOf = (scenery: SceneryDetail) => ({ ...LEVELS[scenery], nearest: treesNear() ?? NEAREST[scenery], sharp: treeSharp() ?? NEAREST_SHARP[scenery] });
/** Billboards a tree: with a roof, 3 look like 6. */
const QUADS = 3;
const BAND = 0.15;
/** Tile sides, m: smaller near, where a tile's trees cost the most. */
const BILLBOARD_TILE = 250, IMPOSTOR_TILE = 500;

function treeMaterial(scene: Scene, name: string, trees: Trees, texture: Texture, look: Look) {
  const m = new StandardMaterial(name, scene);
  m.diffuseTexture = texture;
  m.specularColor = Color3.Black();
  if (look.leaves === 'none') {
    m.transparencyMode = Material.MATERIAL_OPAQUE;
  } else {
    m.useAlphaFromDiffuseTexture = true; // the test is on the final alpha: the texture's must be in it
    m.transparencyMode = Material.MATERIAL_ALPHATEST; // cut out: nothing to sort
    m.alphaCutOff = 0.5;
    m.backFaceCulling = false; // seen from both sides
  }
  new TreeLook(m, trees, look);
  return m;
}

/**
 * Crossed billboards of kind k: QUADS of the picture's views through the trunk, evenly apart, each showing the
 * view of the tree from its side, and a roof, showing it from above. Normals out from the crown's centre, so it is lit round.
 */
function crossedBillboards(scene: Scene, name: string, { kinds, sides, frame: half, crops: { billboards: crops }, outlines: { billboards: cuts }, tops }: TreesInfo, k: number) {
  const cols = sides + 1, row = 2 * k, rows = 2 * kinds.length, top = tops[k], planes: number[] = [];
  const up = Vector3.Up(), c = new Vector3(0, 0.5, 0);
  const positions: number[] = [], normals: number[] = [], uvs: number[] = [], indices: number[] = [];
  for (let q = 0; q < sides; q += sides / QUADS) {
    const a = (q * Math.PI) / sides, view = new Vector3(Math.sin(a), 0, Math.cos(a));
    const right = Vector3.Cross(view, up), base = positions.length / 3;
    const place = (x: number, y: number) => right.scale((2 * x - 1) * half).add(up.scale((2 * y - 1) * half));
    // As the whole quad's corners have them, so the light does not depend on the crop.
    const normal = (x: number, y: number) => place(x, y).normalize().add(view.scale(0.3)).normalize();
    for (const [x, y] of eightCorners(crops[k][q], cuts[k][q])) {
      const p = c.add(place(x, y));
      const n = Vector3.Lerp(Vector3.Lerp(normal(0, 0), normal(1, 0), x), Vector3.Lerp(normal(0, 1), normal(1, 1), x), y);
      positions.push(p.x, p.y, p.z);
      normals.push(n.x, n.y, n.z);
      uvs.push((q + x) / cols, (row + y) / rows);
      planes.push(view.x, view.z);
    }
    for (const i of EIGHT_TRIANGLES) indices.push(base + i);
  }
  // The roof: the picture from above on four faces, up to the crown's middle.
  const [x0, y0, x1, y1] = top.crop, base = positions.length / 3;
  for (const [x, y] of [[(x0 + x1) / 2, (y0 + y1) / 2], [x0, y0], [x1, y0], [x1, y1], [x0, y1]]) {
    const middle = positions.length / 3 === base, n = new Vector3(1 - 2 * x, middle ? 1 : 0.8, 1 - 2 * y).normalize();
    positions.push((1 - 2 * x) * half, middle ? top.middle : top.edge, (1 - 2 * y) * half);
    normals.push(n.x, n.y, n.z);
    uvs.push((sides + x) / cols, (row + y) / rows);
    planes.push(0, 0);
  }
  for (let i = 0; i < 4; i++) indices.push(base, base + 1 + i, base + 1 + (i + 1) % 4);
  const data = new VertexData();
  Object.assign(data, { positions, normals, uvs, indices });
  const mesh = new Mesh(name, scene);
  data.applyToMesh(mesh);
  mesh.setVerticesData('treePlane', planes, false, 2);
  return mesh;
}

/**
 * crossedBillboards for every kind in one mesh: each vertex says which corner of which quad (or
 * of the roof) it is, and the shader (TreeLook merged) places it as that function would for the
 * tree's kind. Its box holds the whole views, which hold every kind's crops.
 */
function mergedBillboards(scene: Scene, name: string, { sides, frame: half, tops }: TreesInfo) {
  const positions: number[] = [], normals: number[] = [], uvs: number[] = [], corners: number[] = [], indices: number[] = [];
  const high = Math.max(0.5 + half, ...tops.flatMap((t) => [t.middle, t.edge])); // the box only: the shader places them
  /** last: of the roof, whether it is its middle; of a quad, whether cut along x. */
  const vertex = (view: number, x: number, y: number, last = 0) => {
    positions.push((2 * x - 1) * half, y * high + (1 - y) * (0.5 - half), (2 * y - 1) * half);
    normals.push(0, 0, 1);
    uvs.push(x, y);
    corners.push(view, x, y, last);
  };
  for (let q = 0; q < sides; q += sides / QUADS) {
    const base = positions.length / 3;
    for (const [x, y, along] of EIGHT) vertex(q, x, y, along);
    for (const i of EIGHT_TRIANGLES) indices.push(base + i);
  }
  const base = positions.length / 3;
  vertex(-1, 0.5, 0.5, 1);
  for (const [x, y] of [[0, 0], [1, 0], [1, 1], [0, 1]]) vertex(-1, x, y);
  for (let i = 0; i < 4; i++) indices.push(base, base + 1 + i, base + 1 + (i + 1) % 4);
  const data = new VertexData();
  Object.assign(data, { positions, normals, uvs, indices });
  const mesh = new Mesh(name, scene);
  data.applyToMesh(mesh);
  mesh.setVerticesData('treeBillboard', corners, false, 4);
  return mesh;
}

/**
 * The impostor's quad, its corners cut: which one by the sign of x, y and z (EIGHT; the shader places it); its box holds a tree 1 m tall.
 * Behind it, for far trees, the same quad whole (z is 0), of half the corners (treeCells.ts, drawFrom).
 */
function impostorQuad(scene: Scene, name: string, radius: number) {
  const data = new VertexData();
  const at = ([x, y]: readonly number[], z: number) => [x ? radius : -radius, y ? 1 : -0.25, z], whole = [[0, 0], [1, 0], [1, 1], [0, 1]];
  data.positions = [...EIGHT.flatMap((c) => at(c, c[2] ? radius : -radius)), ...whole.flatMap((c) => at(c, 0))];
  data.indices = [...EIGHT_TRIANGLES, 8, 9, 10, 8, 10, 11];
  data.normals = data.positions.map((_, i) => (i % 3 === 2 ? -1 : 0));
  const mesh = new Mesh(name, scene);
  data.applyToMesh(mesh);
  mesh.subMeshes[0].indexCount = EIGHT_TRIANGLES.length;
  return mesh;
}

/** The pictures' meshes, a tree 1 m tall at the origin, its leaves untinted until it has instances. */
export interface TreeMeshes {
  /** Per kind: the shadows' and the tree viewer's. */
  billboards: Mesh[];
  /** All kinds' (tint w), the one cameras draw in the game. */
  merged: Mesh;
  /** All kinds (tint w). */
  impostor: Mesh;
}

/** Creates a single impostor quad mesh + distance-faded material for world tree tiles; blend: Look.blend. */
export function createWorldImpostorTemplate(scene: Scene, impostors: TreeImpostors, reach: number, blend = false) {
  const quad = impostorQuad(scene, 'worldTreeImpostor', impostors.info.radius);
  const material = new StandardMaterial('worldTreeImpostor', scene);
  material.specularColor = Color3.Black();
  material.backFaceCulling = false;
  material.transparencyMode = Material.MATERIAL_ALPHATEST; // as treeMeshes has it: after the near trees that hide it
  new TreeLook(material, impostors, { leaves: 'impostor', blend, far: true });
  fadeWithDistance(material, reach * (1 - BAND), reach, -2, -1, true, treeDissolve());
  quad.material = material;
  quad.setEnabled(false);
  return { quad, material };
}

/**
 * What casts the streamed world's trees' shadows (worldTrees.ts, sceneryShade.ts): per kind, a
 * tree 1 m tall as two crossed quads showing its impostor's level views from the front (+z) and
 * the side (+x), cut from the impostor's own pictures as its shader picks them. Disabled: only
 * the shadow maps draw them (and their copies).
 */
export function createWorldTreeCasters(scene: Scene, impostors: TreeImpostors) {
  const { kinds, grid, radius, centre, crops } = impostors.info;
  const material = new StandardMaterial('worldTreeCaster', scene);
  material.diffuseTexture = impostors.impostor;
  material.useAlphaFromDiffuseTexture = true;
  material.transparencyMode = Material.MATERIAL_ALPHATEST;
  material.alphaCutOff = 0.5;
  material.backFaceCulling = false;
  material.specularColor = Color3.Black();
  // The view's cell in the grid, and the screen's right seen from there (TREE_IMPOSTOR).
  const views = [{ cell: [grid - 1, 0], right: [-1, 0] }, { cell: [grid - 1, grid - 1], right: [0, 1] }];
  const [cols, rows] = impostorGrid(kinds.length);
  const meshes = kinds.map((kind, k) => {
    const kc = k % cols, kr = Math.floor(k / cols);
    const [x0, y0, x1, y1] = crops.impostor[k];
    const positions: number[] = [], normals: number[] = [], uvs: number[] = [], indices: number[] = [];
    for (const { cell, right } of views) {
      const base = positions.length / 3;
      for (const [x, y] of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]) {
        const across = (x - 0.5) * 2 * radius;
        positions.push(centre[0] + right[0] * across, centre[1] + (y - 0.5) * 2 * radius, centre[2] + right[1] * across);
        normals.push(0, 1, 0);
        uvs.push(((cell[0] + x) / grid + kc) / cols, ((cell[1] + y) / grid + kr) / rows);
      }
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    const data = new VertexData();
    Object.assign(data, { positions, normals, uvs, indices });
    const mesh = new Mesh(`worldTreeCaster_${kind}`, scene);
    data.applyToMesh(mesh);
    mesh.material = material;
    mesh.isPickable = false;
    mesh.setEnabled(false);
    setBatched(mesh);
    return mesh;
  });
  return {
    meshes,
    /** Keeps the pictures: they are the impostors'. */
    dispose() {
      for (const mesh of meshes) mesh.dispose(false, false);
      material.dispose(false, false);
    },
  };
}

/**
 * fine: High and Ultra's looks, the trees cameras draw swaying in the breeze (Look.sway; the
 * shadows' stand still) and the impostors blending views (Look.blend). far: the billboards' Look.far.
 */
export function treeMeshes(scene: Scene, trees: Trees, fine = false, far = false): TreeMeshes {
  const { info } = trees;
  const billboard = treeMaterial(scene, 'treeBillboardKinds', trees, trees.billboards, { leaves: 'cover' });
  const merged = treeMaterial(scene, 'treeBillboards', trees, trees.billboards, { leaves: 'cover', merged: true, sway: fine, far });
  const impostor = impostorQuad(scene, 'treeImpostor', info.radius);
  const pictures = new StandardMaterial('treeImpostor', scene);
  pictures.specularColor = Color3.Black();
  pictures.backFaceCulling = false;
  pictures.transparencyMode = Material.MATERIAL_ALPHATEST; // or it is drawn with what is solid, before the near trees that hide it
  new TreeLook(pictures, trees, { leaves: 'impostor', blend: fine, far: true });
  impostor.material = pictures;
  return {
    billboards: info.kinds.map((kind, k) => {
      const m = crossedBillboards(scene, `treeBillboards_${kind}`, info, k);
      m.material = billboard;
      return m;
    }),
    merged: Object.assign(mergedBillboards(scene, 'treeBillboards', info), { material: merged }),
    impostor,
  };
}

/** A set's models as meshes, per kind: a material for each picture, whichever kinds use it. */
export function modelMeshes(scene: Scene, trees: Trees, models: NonNullable<Trees['models']>, sway: boolean): Mesh[][] {
  const materials = new Map<Texture, StandardMaterial>();
  return models.map((parts, k) => parts.map(({ data, texture, leaves }, i) => {
    let material = materials.get(texture);
    if (!material) {
      if (leaves) texture.hasAlpha = true;
      material = treeMaterial(scene, leaves ? 'treeNearLeaves' : 'treeNearWood', trees, texture, { leaves: leaves ? 'all' : 'none', sway });
      materials.set(texture, material);
    }
    const mesh = new Mesh(`treeNear_${trees.info.kinds[k]}_${i}`, scene);
    data.applyToMesh(mesh);
    mesh.material = material;
    return mesh;
  }));
}

export interface Planted {
  /** Every tile's mesh cameras draw: the pictures. */
  meshes: Mesh[];
  /** The nearest few as models: field.ts moves them every frame. */
  nearest?: NearestTrees;
  /**
   * The billboards' tiles, a mesh per kind, that cast the scenery's shadows: drawn only into its
   * maps (sceneryShade.ts shows them meanwhile), so never enabled, nor in a camera's candidates.
   * Made only once asked for: most graphics settings have no such shadows.
   */
  casters: {
    /** Makes them one at a time, yielding each. */
    steps(): Generator<Mesh, { meshes: Mesh[] }>;
    /** What they are copies of, material included; not the ones made. */
    dispose(): void;
  };
  /** Those of trees drawn near the camera or the aircraft only (see field.ts). */
  near: Mesh[];
  /** How far each mesh's trees are drawn, m: past it from every camera, it can be disabled. */
  reach: Map<Mesh, number>;
  /** Shows look i (season) of the tints. */
  show(look: number): void;
}

type PlantedTree = DrawnTree & { nearOnly: boolean };
/**
 * Plants trees at this scenery detail, reaching reach metres. split: whether some trees are
 * drawn near only, in tiles of their own. all: how many trees there are; treeAt: one of them, the same each time, into
 * the last one asked for if that is given; looks: how many each has tints for.
 */
function planter(
  scene: Scene, trees: Trees, scenery: SceneryDetail, reach: number, split: boolean, all: number, looks: number, treeAt: (i: number, into?: PlantedTree) => PlantedTree,
) {
  const { billboards: end, casters: castersEnd, fine, nearest: count, sharp } = levelsOf(scenery);
  const meshes = treeMeshes(scene, trees, fine, end > SOFT_FROM);
  fadeWithDistance(meshes.merged.material!, end * (1 - BAND), end, -2, -1, false, treeDissolve());
  fadeWithDistance(meshes.impostor.material!, reach * (1 - BAND), reach, end * (1 - BAND), end, true, treeDissolve());
  const nearModel = trees.models && modelMeshes(scene, trees, trees.models, fine);
  /** Two rows a kind, each the whole view high; as large as this device has the picture. */
  const pictureDetail = () => trees.billboards.getSize().height / (2 * trees.info.kinds.length) / (2 * trees.info.frame) * sharp;
  const nearest = nearModel && nearestTrees(nearModel, count, meshes.merged.material!, sharp ? pictureDetail : undefined, all, treeAt, Math.min(treeReach() ?? NEAREST_REACH, end * (1 - BAND)), treeMargin());
  const copies = new Copies(all, looks);
  /** Each drawn as one mesh for all kinds. */
  const levels = [
    { source: meshes.merged, end, side: BILLBOARD_TILE },
    { source: meshes.impostor, end: reach, side: IMPOSTOR_TILE },
  ];
  // Farther than the billboards where impostors, which cast none, take over sooner.
  const casters = meshes.billboards.map((b) => tiled(b, castersEnd, BILLBOARD_TILE, copies, 'tint'));
  // Never drawn, only copied.
  for (const mesh of meshes.billboards) scene.removeMesh(mesh);
  const disposeCasters = () => { for (const mesh of meshes.billboards) mesh.dispose(false, true); };
  const ends = new Map(levels.map(({ source, end: to }) => [source, to]));
  const sets = () => new Map(levels.map(({ source, end: to, side }) => [source, tiled(source, to, side, copies, 'tint')]));
  const far = sets(), near = split ? sets() : far;
  let tree: PlantedTree | undefined;
  /** Tree i: each once, in order. */
  function add(i: number, { x, z }: Tree) {
    tree = treeAt(i, tree);
    const { matrix, nearOnly, kind } = tree, tiles = nearOnly ? near : far;
    copies.set(i, matrix, tree.looks);
    for (const set of tiles.values()) set.add(x, z, i);
    nearest?.add(matrix, kind);
    casters[kind].add(x, z, i);
  }
  return {
    /** Takes all the trees, then makes the tiles one at a time, yielding each mesh. Left halfway, also among the trees, all of it goes. */
    *build(list: readonly Tree[]): Generator<Mesh | undefined, Planted> {
      let whole = false;
      const built = function* (tiles: typeof far) {
        const parts = [];
        for (const [source, set] of tiles) parts.push({ source, ...yield* set.steps() });
        return parts;
      };
      let farParts, nearParts;
      try {
        for (let i = 0; i < list.length; i++) {
          add(i, list[i]);
          if (i % 100 === 99) yield; // a tree is a few hundredths of a millisecond on a phone
        }
        farParts = yield* built(far);
        nearParts = near === far ? [] : yield* built(near);
        if (nearest) yield* nearest.build();
        whole = true;
      } finally {
        for (const source of far.keys()) source.dispose(false, !whole); // whole: the tiles use the materials
        if (!whole) {
          disposeCasters();
          nearest?.dispose();
          for (const m of nearest?.materials ?? []) m.dispose(true, true);
        }
      }
      const parts = [...farParts, ...nearParts];
      return {
        meshes: parts.flatMap((p) => p.meshes),
        nearest,
        casters: {
          *steps() {
            const made: Mesh[] = [];
            for (const set of casters) made.push(...(yield* set.steps()).meshes);
            return { meshes: made };
          },
          dispose: disposeCasters,
        },
        near: nearParts.flatMap((p) => p.meshes),
        reach: new Map(parts.flatMap((p) => p.meshes.map((m) => [m, ends.get(p.source)!] as const))),
        show: (look) => {
          for (const p of parts) p.show(look);
          nearest?.show(look);
        },
      };
    },
  };
}

type Rgb = readonly [number, number, number];
/** A kind of tree's leaves: summer green, and the autumn colours it can turn. */
interface Leaves { summer: Rgb; autumn: readonly Rgb[] }
// New England's: oaks turn russet and brown, maples orange and scarlet, birches yellow,
// red maples (in swamps) scarlet; pines and cedars stay green.
const OAK: Leaves = { summer: [0.22, 0.35, 0.12], autumn: [[0.48, 0.25, 0.08], [0.56, 0.19, 0.06], [0.40, 0.28, 0.10]] };
const MAPLE: Leaves = { summer: [0.27, 0.42, 0.13], autumn: [[0.92, 0.40, 0.06], [0.80, 0.13, 0.06], [0.92, 0.62, 0.10]] };
const BIRCH: Leaves = { summer: [0.36, 0.50, 0.16], autumn: [[0.90, 0.74, 0.13], [0.82, 0.64, 0.10]] };
const RED_MAPLE: Leaves = { summer: [0.24, 0.33, 0.12], autumn: [[0.78, 0.09, 0.06], [0.88, 0.24, 0.05], [0.64, 0.08, 0.09]] };
const PINE: Leaves = { summer: [0.11, 0.25, 0.13], autumn: [[0.11, 0.24, 0.12]] };
const CEDAR: Leaves = { summer: [0.09, 0.21, 0.14], autumn: [[0.10, 0.20, 0.13]] };
const LEAVES: Record<TreeSpecies, Leaves> = { oak: OAK, maple: MAPLE, birch: BIRCH, redMaple: RED_MAPLE, pine: PINE, cedar: CEDAR };

const treeFiles = keptMaps.store<Promise<FileTree[]>>();
/** The trees of a map's tree file (FieldMap.treeFile), none without one: fetched once for the scenery and the physics while the map is kept. */
export function loadTreeFile({ id, treeFile: file }: Pick<FieldMap, 'id' | 'treeFile'>): Promise<FileTree[]> {
  if (!file) return Promise.resolve([]);
  let trees = treeFiles.get(file);
  if (!trees) {
    trees = placeFetch(file).then((r) => r.arrayBuffer()).then(decodeTrees);
    trees.catch(() => treeFiles.delete(file)); // try again next time
    treeFiles.set(id, file, trees);
  }
  return trees;
}

/**
 * Trees (core FieldMap.treeFile) as the models above, each standing as core treeShape
 * says (the physics makes the same solid), coloured by its species in summer and autumn.
 * share: the part of them drawn far away; the others are in tiles of their own (near), shown
 * only near the camera or the aircraft. Nothing once stopped() says so (inSlices).
 */
export async function plantTrees(
  scene: Scene, trees: readonly (Tree & { seed?: number })[], map: FieldMap, share: number, reach: number, scenery: SceneryDetail, models: Trees,
  stopped: () => boolean,
) {
  const turn = new Quaternion(), size = new Vector3(), centre = new Vector3();
  function treeAt(i: number, into: PlantedTree = { kind: 0, matrix: new Matrix(), looks: [[], []], nearOnly: false }) {
    const t = trees[i], look = treeLook(i, t), r = (k: number) => treeRandom(look, k), ground = heightAt(map, t.x, t.z);
    const { species, kind: k, yaw, pitch, roll, size: [wide, tall, deep] } = treeShape(i, t, models.forest), leaves = LEAVES[species];
    // Leaves a little lighter or darker, with a subtle per-tree warmth shift; in autumn some trees turn late, half green still.
    const shade = 0.82 + r(5) * 0.36, late = r(6) < 0.25 ? 0.5 : 1;
    const warm = (r(10) - 0.5) * 0.18;
    const turned = leaves.autumn[Math.floor(r(7) * leaves.autumn.length)];
    const [summer, autumn] = into.looks;
    for (let c = 0; c < 3; c++) {
      const m = (c === 0 ? 1 + warm : c === 1 ? 1 + warm * 0.2 : 1 - warm * 0.7) * shade;
      summer[c] = leaves.summer[c] * m;
      autumn[c] = (leaves.summer[c] + (turned[c] - leaves.summer[c]) * late) * m;
    }
    summer[3] = autumn[3] = k; // the kind of tree
    Quaternion.RotationYawPitchRollToRef(yaw, pitch, roll, turn);
    Matrix.ComposeToRef(size.set(wide, tall, deep), turn, centre.set(t.x, ground, t.z), into.matrix);
    into.kind = k;
    into.nearOnly = !treeShown(i, share);
    return into;
  }
  const planted = planter(scene, models, scenery, reach, share < 1, trees.length, 2, treeAt);
  const built = await inSlices(planted.build(trees), stopped);
  if (!built) return undefined;
  const looks: Record<Season, number> = { summer: 0, autumn: 1 };
  return { ...built, show: (season: Season) => built.show(looks[season]) };
}
