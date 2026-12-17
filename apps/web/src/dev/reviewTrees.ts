import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Scene } from '@babylonjs/core/scene';
import type { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { treeSelection } from './treeSelection';

export async function reviewTrees(scene: Scene) {
  const { oak, pine, shape } = treeSelection();
  async function load(id: string) {
    const file = '/tree-review/' + id + '/' + shape + '.glb';
    const container = await LoadAssetContainerAsync(file, scene);
    try {
      function part(prefix: string) {
        const mesh = container.meshes.find(m => m.name.startsWith(prefix));
        if (!(mesh instanceof Mesh)) throw Error(file + ' missing ' + prefix);
        const data = VertexData.ExtractFromMesh(mesh, true, true);
        data.transform(mesh.computeWorldMatrix(true));
        const texture = (mesh.material as PBRMaterial).albedoTexture!.clone() as Texture;
        return { data, texture };
      }
      return { id, trunk: part('wood'), leaves: part(shape) };
    } finally {
      container.dispose();
    }
  }
  return Promise.all([load(oak), load(pine)]);
}

// Sharing one mesh per part avoids copying a multi-megabyte vertex buffer into
// every tile. Only upload instances around the camera and aircraft when they move.
export function nearby(parts: Mesh[], reach: number) {
  const groups = new Map<number, Map<number, { matrix: Matrix; colours: number[][]; radius: number }[]>>();
  const side = 100;
  // Bound the transformed model around the middle of its trunk, allowing for tilt.
  let extent = 0;
  for (const part of parts) {
    const v = part.getVerticesData('position')!;
    for (let i = 0; i < v.length; i += 3) extent = Math.max(extent, Math.hypot(v[i], v[i+1]-.5, v[i+2]));
  }
  let maxRadius = 0, look = 0;
  let visible: { matrix: Matrix; colours: number[][] }[] = [];
  function upload() {
    for (const part of parts) part.isVisible = visible.length > 0;
    if (!visible.length) return;
    const matrices = new Float32Array(visible.length * 16);
    const tints = new Float32Array(visible.length * 4);
    visible.forEach(({ matrix, colours }, i) => {
      matrix.copyToArray(matrices, i * 16);
      tints.set(colours[look], i * 4);
    });
    for (const part of parts) {
      part.thinInstanceSetBuffer('matrix', matrices, 16, true);
      part.thinInstanceSetBuffer('tint', tints, 4, true);
    }
  }
  for (const part of parts) part.isVisible = false;
  return {
    parts,
    add(x: number, z: number, matrix: Matrix, colours: number[][], height: number) {
      const i = Math.floor(x/side), j = Math.floor(z/side);
      if (!groups.has(i)) groups.set(i, new Map());
      const column = groups.get(i)!;
      if (!column.has(j)) column.set(j, []);
      const m = matrix.m;
      const radius = extent * Math.max(height, Math.hypot(m[0],m[1],m[2]), Math.hypot(m[8],m[9],m[10]));
      maxRadius = Math.max(maxRadius, radius + Math.hypot(m[4],m[6])/2);
      column.get(j)!.push({ matrix, colours, radius });
    },
    show(index: number) { look = index; upload(); },
    update(eye: Vector3, aircraft: Vector3, margin: number) {
      visible = [];
      const seen = new Set<object>();
      const span = reach + maxRadius + margin;
      for (const p of [eye, aircraft]) {
        for (let i = Math.floor((p.x-span)/side); i <= (p.x+span)/side; i++) {
          const column = groups.get(i);
          if (!column) continue;
          for (let j = Math.floor((p.z-span)/side); j <= (p.z+span)/side; j++) {
            const group = column.get(j);
            if (!group || seen.has(group)) continue;
            seen.add(group);
            for (const tree of group) {
              const m = tree.matrix.m;
              const limit = (reach + tree.radius + margin) ** 2;
              const x = m[12]+m[4]/2, y = m[13]+m[5]/2, z = m[14]+m[6]/2;
              if ((x-eye.x)**2 + (y-eye.y)**2 + (z-eye.z)**2 <= limit ||
                  (x-aircraft.x)**2 + (y-aircraft.y)**2 + (z-aircraft.z)**2 <= limit) visible.push(tree);
            }
          }
        }
      }
      upload();
    },
  };
}
