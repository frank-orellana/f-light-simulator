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
/** Above the ground, m. */
const UP = 0.4;
/** As wide on the screen near and far, from any height, m for each metre away: 2 pixels on a 1080p screen. */
const WIDE = 0.002;
/** The labels stand side by side, the nearest at the left, this far apart, rad. */
const APART = 0.13;
const FORWARD = Vector3.Forward();

export const ringsAsked = () => (import.meta.env.DEV || import.meta.env.MODE === 'bench') && new URLSearchParams(location.search).has('rings');

export function createDistanceRings(scene: Scene) {
  const rings = COLORS.slice(0, RINGS).map((color, k) => {
    const far = (k + 1) * EVERY;
    const line = [far, far].map((r) => Array.from({ length: SIDES + 1 }, (_, i) => new Vector3(r * Math.sin(2 * Math.PI * i / SIDES), 0, r * Math.cos(2 * Math.PI * i / SIDES))));
    const mesh = MeshBuilder.CreateRibbon(`ring${far}`, { pathArray: line, updatable: true }, scene);
    const label = MeshBuilder.CreatePlane(`ringLabel${far}`, { width: 0.09 * far, height: 0.036 * far }, scene);
    label.billboardMode = Mesh.BILLBOARDMODE_ALL;
    const texture = new DynamicTexture(`ringText${far}`, { width: 320, height: 128 }, scene, true);
    texture.drawText(`${far} m`, null, 92, 'bold 84px sans-serif', '#ffffff', '#101820');
    [mesh, label].forEach((m, i) => {
      const material = new StandardMaterial(`${m.name}Look`, scene);
      material.disableLighting = true;
      material.fogEnabled = false;
      material.backFaceCulling = false;
      if (i) material.emissiveTexture = texture;
      else material.emissiveColor = Color3.FromHexString(color);
      m.material = material;
      m.renderingGroupId = 1; // over all else: trees would hide them
      m.isPickable = false;
      m.alwaysSelectAsActiveMesh = true;
    });
    return { far, mesh, label, at: Float32Array.from(mesh.getVerticesData(VertexBuffer.PositionKind)!) }; // its inner edge, then its outer one
  });
  let map: FieldMap | undefined;
  const ahead = new Vector3();
  return {
    setMap(next: FieldMap) { map = next; },
    update(eye: Vector3, camera: Camera) {
      if (!map) return;
      camera.getDirectionToRef(FORWARD, ahead);
      const facing = Math.atan2(ahead.x, ahead.z);
      for (const { far, mesh, label, at } of rings) {
        const turn = facing + (far / EVERY - (RINGS + 1) / 2) * APART, x = eye.x + far * Math.sin(turn), z = eye.z + far * Math.cos(turn);
        label.position.set(x, heightAt(map, x, z) + UP + 0.025 * far, z);
        // Every frame, or it jumps along as the camera flies. Its outer edge lies across the line of sight, so it is as wide seen from low as from high.
        mesh.position.set(eye.x, 0, eye.z);
        for (let i = 0, o = at.length / 2; i < at.length / 2; i += 3, o += 3) {
          const y = heightAt(map, eye.x + at[i], eye.z + at[i + 2]) + UP, out = 1 + WIDE * Math.max(eye.y - y, 0) / far;
          at[i + 1] = y;
          at[o] = at[i] * out;
          at[o + 1] = y + WIDE * far;
          at[o + 2] = at[i + 2] * out;
        }
        mesh.updateVerticesData(VertexBuffer.PositionKind, at);
      }
    },
    dispose() { for (const { mesh, label } of rings) for (const m of [mesh, label]) m.dispose(false, true); },
  };
}
