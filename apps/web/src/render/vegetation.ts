// Trees as models with levels of detail (docs/TREES.md, Steps 3 and 4), made by
// tools/models/trees.py: near, LOD0 (trunk, limbs and leaf cards); farther, LOD1 (a few
// large cards); then an impostor, one quad facing the camera that shows the tree as LOD0
// looks from that direction (hemi-octahedral views, from straight down to level); past the
// trees' reach, nothing (the aerial photo shows the woods). Each level fades into the next
// with complementary dithers (distanceFade.ts), so no tree pops.
// Each level is in tiles of its own size (tiles.ts): small near, where trees cost most.
// Per tree: its place, turn and size (the matrix) and its leaves' colour (tint, per season).
// Only LOD1 casts shadows: it is drawn in its tiles from the camera out, near trees too.
// None takes the sun's shadows: a level's shadow falls on another's cards inside the same
// crown and blackens it; the leaves' normals, pointing out of the crown, shade it instead.
// Floating origin: shader positions are the camera's offset away (scene.ts); the impostor
// works on those, never on absolute ones.
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { Material } from '@babylonjs/core/Materials/material';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Matrix } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import type { Scene } from '@babylonjs/core/scene';
import type { SceneryDetail } from '@f-light/core/settings';
import { fadeWithDistance } from './distanceFade';
import { tiled } from './tiles';

/** What trees.py says of a species (its .json), for a tree 1 m tall in the game's axes. */
interface SpeciesInfo {
  /** Impostor views per side, and the sphere they frame. */
  grid: number; centre: [number, number, number]; radius: number;
  /** Atlas u from which it is bark (not tinted). */
  barkU: number;
  triangles: { lod0: number; lod1: number; impostor: number };
}

export interface Species {
  name: string;
  info: SpeciesInfo;
  lod0: VertexData;
  lod1: VertexData;
  /** Leaf clumps and bark, for LOD0 and LOD1. */
  atlas: Texture;
  /** The impostor's views: colour; normal (rg), leaves (b). Alpha: cover. */
  impostor: Texture;
  impostorNormal: Texture;
}

/** Loads a species from public/trees (tools/models/trees.ts), for this scene. */
export async function loadSpecies(scene: Scene, name: string): Promise<Species> {
  const base = `trees/${name}`;
  const [info, container] = await Promise.all([
    fetch(`${base}.json`).then((r) => r.json() as Promise<SpeciesInfo>),
    LoadAssetContainerAsync(`${base}.glb`, scene),
  ]);
  // The geometry in the game's axes: the importer's mirror for glTF baked in (and the
  // winding turned back with it).
  const geometry = (level: string) => {
    const mesh = container.meshes.find((m) => m.name === `${name}_${level}`);
    if (!(mesh instanceof Mesh)) throw new Error(`${base}.glb: no ${name}_${level}`);
    const data = VertexData.ExtractFromMesh(mesh, true, true);
    data.transform(mesh.computeWorldMatrix(true));
    return data;
  };
  const species = { name, info, lod0: geometry('lod0'), lod1: geometry('lod1') };
  container.dispose();
  const views = (file: string) => {
    const t = new Texture(file, scene);
    t.wrapU = t.wrapV = Texture.CLAMP_ADDRESSMODE; // a view must not take in its neighbour's
    return t;
  };
  return {
    ...species,
    atlas: new Texture(`${base}-atlas.png`, scene), // wraps: the bark repeats up the trunk
    impostor: views(`${base}-impostor.png`),
    impostorNormal: views(`${base}-impostor-normal.png`),
  };
}

const vertexDefinitions = /* glsl */ `
#ifdef TREE_LOOK
attribute vec4 tint;
varying vec4 vTint;
#ifdef TREE_IMPOSTOR
varying vec2 vImpostorUV;
varying vec3 vImpostorRight;
varying vec3 vImpostorUp;
varying vec3 vImpostorView;
#endif
#endif
`;

// The quad's corners (sign of position.xy) spread on the plane facing the camera through the
// tree's centre; which view of the tree it shows from the camera's direction in the tree's
// own axes (its turn undone). Up in each view is the world's up as seen along it, as the
// views were made (trees.py: aim).
const impostorVertex = /* glsl */ `
#ifdef TREE_IMPOSTOR
  {
    vec3 centre = (finalWorld * vec4(treeCentre, 1.0)).xyz;
    float size = length(finalWorld[1].xyz) * treeLook.y;
    vec3 view = normalize(vEyePosition.xyz - centre);
    vec3 up = vec3(0.0, 1.0, 0.0) - view * view.y;
    up = dot(up, up) > 1e-6 ? normalize(up) : vec3(0.0, 0.0, 1.0);
    vec3 right = cross(view, up);
    vec2 corner = sign(position.xy) * 0.5;
    worldPos = vec4(centre + (right * corner.x + up * corner.y) * 2.0 * size, 1.0);
    vec3 local = normalize(transpose(mat3(finalWorld)) * view);
    local.y = max(local.y, 0.0);
    vec2 p = local.xz / (abs(local.x) + local.y + abs(local.z));
    vec2 octa = vec2(p.x + p.y, p.x - p.y) * 0.5 + 0.5;
    float grid = treeLook.x;
    vImpostorUV = (floor(octa * (grid - 1.0) + 0.5) + corner + 0.5) / grid;
    vImpostorRight = right;
    vImpostorUp = up;
    vImpostorView = view;
  }
#endif
`;

const fragmentDefinitions = /* glsl */ `
#ifdef TREE_LOOK
varying vec4 vTint;
#ifdef TREE_IMPOSTOR
varying vec2 vImpostorUV;
varying vec3 vImpostorRight;
varying vec3 vImpostorUp;
varying vec3 vImpostorView;
uniform sampler2D impostorAlbedo;
uniform sampler2D impostorNormal;
#endif
#endif
`;

// Leaves take the tree's tint (its kind and the season); bark keeps its colour.
const fragmentColour = /* glsl */ `
#ifdef TREE_IMPOSTOR
  {
    vec4 seen = texture2D(impostorAlbedo, vImpostorUV);
    if (seen.a < 0.5) discard;
    float leaves = step(0.5, texture2D(impostorNormal, vImpostorUV).b);
    baseColor.rgb = seen.rgb * mix(vec3(1.0), vTint.rgb, leaves);
  }
#elif defined(TREE_LOOK)
  baseColor.rgb *= vDiffuseUV.x < treeLook.z ? vTint.rgb : vec3(1.0);
#endif
`;

// The impostor's normal, from the view's (x right, y up, z towards the camera).
const fragmentNormal = /* glsl */ `
#ifdef TREE_IMPOSTOR
  {
    vec2 across = texture2D(impostorNormal, vImpostorUV).rg * 2.0 - 1.0;
    float towards = sqrt(max(0.0, 1.0 - dot(across, across)));
    normalW = normalize(across.x * vImpostorRight + across.y * vImpostorUp + towards * vImpostorView);
  }
#endif
`;

/** A tree's look on a standard material: tint per tree on the leaves, and as an impostor. */
class TreeLook extends MaterialPluginBase {
  constructor(material: Material, private readonly species: Species, private readonly impostor: boolean) {
    super(material, 'TreeLook', 220, { TREE_LOOK: false, TREE_IMPOSTOR: false });
    this._enable(true);
  }

  override getClassName() { return 'TreeLook'; }
  override prepareDefines(defines: Record<string, unknown>) {
    defines.TREE_LOOK = true;
    defines.TREE_IMPOSTOR = this.impostor;
  }
  override getAttributes(attributes: string[]) { attributes.push('tint'); }
  override getSamplers(samplers: string[]) {
    if (this.impostor) samplers.push('impostorAlbedo', 'impostorNormal');
  }
  override getUniforms() {
    const declarations = `#ifdef TREE_LOOK
uniform vec4 treeLook;
uniform vec3 treeCentre;
#endif`;
    return {
      ubo: [{ name: 'treeLook', size: 4, type: 'vec4' }, { name: 'treeCentre', size: 3, type: 'vec3' }],
      vertex: declarations,
      fragment: declarations,
    };
  }
  override bindForSubMesh(ubo: UniformBuffer) {
    const { grid, radius, barkU, centre } = this.species.info;
    ubo.updateFloat4('treeLook', grid, radius, barkU, 0);
    ubo.updateFloat3('treeCentre', centre[0], centre[1], centre[2]);
    if (this.impostor) {
      ubo.setTexture('impostorAlbedo', this.species.impostor);
      ubo.setTexture('impostorNormal', this.species.impostorNormal);
    }
  }
  override getActiveTextures(textures: BaseTexture[]) {
    if (this.impostor) textures.push(this.species.impostor, this.species.impostorNormal);
  }
  override hasTexture(texture: BaseTexture) {
    return this.impostor && (texture === this.species.impostor || texture === this.species.impostorNormal);
  }
  override dispose(forceDisposeTextures?: boolean) {
    if (forceDisposeTextures && this.impostor) {
      this.species.impostor.dispose();
      this.species.impostorNormal.dispose();
    }
  }
  override getCustomCode(shaderType: string): Record<string, string> {
    if (shaderType === 'vertex') {
      return {
        CUSTOM_VERTEX_DEFINITIONS: vertexDefinitions,
        CUSTOM_VERTEX_UPDATE_WORLDPOS: impostorVertex,
        CUSTOM_VERTEX_MAIN_END: `
#ifdef TREE_LOOK
  vTint = tint;
#endif`,
      };
    }
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: fragmentDefinitions,
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: fragmentColour,
      CUSTOM_FRAGMENT_BEFORE_LIGHTS: fragmentNormal,
    };
  }
}

/**
 * Where each level ends, m, per scenery detail (LOD0, LOD1; the impostors reach as far as
 * the trees do). Each fades into the next over the last BAND of its reach.
 */
const LEVELS: Record<SceneryDetail, [number, number]> = {
  low: [60, 300],
  medium: [100, 500],
  high: [150, 600],
};
const BAND = 0.15;
/** Tile sides per level, m: small near, where a tile's trees cost the most. */
const SIDES = [125, 250, 500];

function cardMaterial(scene: Scene, name: string, species: Species) {
  const m = new StandardMaterial(name, scene);
  m.diffuseTexture = species.atlas;
  m.diffuseTexture.hasAlpha = true;
  m.useAlphaFromDiffuseTexture = true; // the test is on the final alpha: the texture's must be in it
  m.transparencyMode = Material.MATERIAL_ALPHATEST; // cut out: nothing to sort
  m.alphaCutOff = 0.5;
  m.backFaceCulling = false; // cards are seen from both sides
  m.specularColor = Color3.Black();
  new TreeLook(m, species, false);
  return m;
}

/** The impostor's quad: corners by the sign of x, y; its box holds a tree 1 m tall. */
function impostorQuad(scene: Scene, name: string, radius: number) {
  const data = new VertexData();
  data.positions = [-radius, -0.25, -radius, radius, -0.25, radius, radius, 1, -radius, -radius, 1, radius];
  data.indices = [0, 1, 2, 0, 2, 3];
  data.normals = [0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1];
  const mesh = new Mesh(name, scene);
  data.applyToMesh(mesh);
  return mesh;
}

/**
 * A species' three levels as meshes (LOD0, LOD1, impostor), each with its own material: a
 * tree 1 m tall at the origin, its leaves untinted until it has instances with a tint.
 */
export function levelMeshes(scene: Scene, species: Species): [Mesh, Mesh, Mesh] {
  const lod0 = new Mesh(`${species.name}Lod0`, scene), lod1 = new Mesh(`${species.name}Lod1`, scene);
  species.lod0.applyToMesh(lod0);
  species.lod1.applyToMesh(lod1);
  lod0.material = cardMaterial(scene, `${species.name}Lod0`, species);
  lod1.material = cardMaterial(scene, `${species.name}Lod1`, species);
  const impostor = impostorQuad(scene, `${species.name}Impostor`, species.info.radius);
  const material = new StandardMaterial(`${species.name}Impostor`, scene);
  material.specularColor = Color3.Black();
  material.backFaceCulling = false;
  new TreeLook(material, species, true);
  impostor.material = material;
  return [lod0, lod1, impostor];
}

export interface Planted {
  /** Every tile's mesh, all levels. */
  meshes: Mesh[];
  /** Those that cast shadows (LOD1). */
  casters: Mesh[];
  /** Those of trees drawn near the camera or the aircraft only (see field.ts). */
  near: Mesh[];
  /** Shows look i (season) of the tints. */
  show(look: number): void;
}

/**
 * Plants a species at this scenery detail, its trees reaching reach metres. split: whether
 * some trees are drawn near only (add's near), in tiles of their own.
 */
export function planter(scene: Scene, species: Species, scenery: SceneryDetail, reach: number, split: boolean) {
  const [end0, end1] = LEVELS[scenery];
  const sources = levelMeshes(scene, species);
  fadeWithDistance(sources[0].material!, end0 * (1 - BAND), end0);
  fadeWithDistance(sources[1].material!, end1 * (1 - BAND), end1, end0 * (1 - BAND), end0);
  fadeWithDistance(sources[2].material!, reach * (1 - BAND), reach, end1 * (1 - BAND), end1);
  const ends = [end0, end1, reach];
  const sets = () => sources.map((source, level) => tiled(source, ends[level], SIDES[level], 'tint'));
  const far = sets(), near = split ? sets() : far;

  return {
    /** A tree: its matrix (a tree 1 m tall at the origin to its place), its tints per look. */
    add(x: number, z: number, matrix: Matrix, nearOnly: boolean, ...looks: number[][]) {
      for (const level of nearOnly ? near : far) level.add(x, z, matrix, ...looks);
    },
    build(): Planted {
      const farParts = far.map((level) => level.build());
      const nearParts = near === far ? [] : near.map((level) => level.build());
      for (const source of sources) source.dispose(false, false); // not the materials: the tiles use them
      const parts = [...farParts, ...nearParts];
      return {
        meshes: parts.flatMap((p) => p.meshes),
        casters: [farParts[1], nearParts[1]].flatMap((p) => p?.meshes ?? []),
        near: nearParts.flatMap((p) => p.meshes),
        show: (look) => { for (const p of parts) p.show(look); },
      };
    },
  };
}
