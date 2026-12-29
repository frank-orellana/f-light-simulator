// ?rings=1 (dev and bench builds): a circle on the ground every 100 m from the camera, each with its distance ahead,
// to judge distances by eye. From the camera, not the aircraft: the trees' levels are measured from there.
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import type { Camera } from '@babylonjs/core/Cameras/camera';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import type { Scene } from '@babylonjs/core/scene';
import { heightAt, type FieldMap } from '@f-light/core/map';

const EVERY = 100, RINGS = 5, SIDES = 180, COLORS = ['#ffd400', '#ff7a00', '#ff2e88', '#a855f7', '#22b8ff'];
/** Above the ground, and laid again once the camera has moved this far, m. */
const UP = 0.4, MOVED = 1;
/** The labels stand side by side, the nearest at the left, this far apart, rad. */
const APART = 0.13;
const FORWARD = Vector3.Forward();

export const ringsAsked = () => (import.meta.env.DEV || import.meta.env.MODE === 'bench') && new URLSearchParams(location.search).has('rings');

export function createDistanceRings(scene: Scene) {
  const rings = COLORS.slice(0, RINGS).map((color, k) => {
    const far = (k + 1) * EVERY, wide = 0.02 * far; // about as wide on the screen, near and far
    const line = [far - wide, far].map((r) => Array.from({ length: SIDES + 1 }, (_, i) => new Vector3(r * Math.sin(2 * Math.PI * i / SIDES), 0, r * Math.cos(2 * Math.PI * i / SIDES))));
    const mesh = MeshBuilder.CreateRibbon(`ring${far}`, { pathArray: line, updatable: true, sideOrientation: Mesh.DOUBLESIDE }, scene);
    const label = MeshBuilder.CreatePlane(`ringLabel${far}`, { width: 0.09 * far, height: 0.036 * far }, scene);
    label.billboardMode = Mesh.BILLBOARDMODE_ALL;
    const texture = new DynamicTexture(`ringText${far}`, { width: 320, height: 128 }, scene, true);
    texture.drawText(`${far} m`, null, 92, 'bold 84px sans-serif', '#ffffff', '#101820');
    [mesh, label].forEach((m, i) => {
      const material = new StandardMaterial(`${m.name}Look`, scene);
      material.disableLighting = true;
      material.fogEnabled = false;
      if (i) material.emissiveTexture = texture;
      else material.emissiveColor = Color3.FromHexString(color);
      m.material = material;
      m.renderingGroupId = 1; // over all else: trees would hide them
      m.isPickable = false;
      m.alwaysSelectAsActiveMesh = true;
    });
    return { far, mesh, label, at: Float32Array.from(mesh.getVerticesData(VertexBuffer.PositionKind)!) };
  });
  let map: FieldMap | undefined;
  const last = new Vector3(Infinity, 0, 0), ahead = new Vector3();
  return {
    setMap(next: FieldMap) { map = next; last.x = Infinity; },
    update(eye: Vector3, camera: Camera) {
      if (!map) return;
      camera.getDirectionToRef(FORWARD, ahead);
      const facing = Math.atan2(ahead.x, ahead.z), moved = Math.hypot(eye.x - last.x, eye.z - last.z) >= MOVED;
      if (moved) last.copyFrom(eye);
      for (const { far, mesh, label, at } of rings) {
        const turn = facing + (far / EVERY - (RINGS + 1) / 2) * APART, x = last.x + far * Math.sin(turn), z = last.z + far * Math.cos(turn);
        label.position.set(x, heightAt(map, x, z) + UP + 0.025 * far, z);
        if (!moved) continue;
        mesh.position.set(last.x, 0, last.z);
        for (let i = 0; i < at.length; i += 3) at[i + 1] = heightAt(map, last.x + at[i], last.z + at[i + 2]) + UP;
        mesh.updateVerticesData(VertexBuffer.PositionKind, at);
      }
    },
    dispose() { for (const { mesh, label } of rings) for (const m of [mesh, label]) m.dispose(false, true); },
  };
}
