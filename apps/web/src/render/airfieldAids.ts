// Official airfield visual aids driven by FieldMap metadata (FAA NASR + OurAirports):
//   - Angle-dependent 4-box / 2-box PAPI and VASI visual glide slope indicators beside runway
//     touchdown zones (real red/white transition angles around the published glide path).
//   - Animated 3D aviation-orange/white windsock (with optional FAA segmented circle) that
//     points downwind and lifts/ripples with wind speed.
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { heightAt, type FieldMap } from '@f-light/core/map';
import type { Vec3 } from '@f-light/core/math';
import { airfieldModel } from '@f-light/core/model/airfield';
import { modelMeshes } from '@f-light/core/model/mesh';
import type { SceneryDetail } from '@f-light/core/settings';
import { paintedMesh } from './mapObjects';
import { instances } from './tiles';

const WHITE_LIGHT = new Color3(1, 0.98, 0.9);
const RED_LIGHT = new Color3(1, 0.12, 0.08);
const DIM_LIGHT = new Color3(0.16, 0.16, 0.18);
const RAD_TO_DEG = 180 / Math.PI;
const TRANSITION_HALF_DEG = 0.06;

/** A lens, one of those in the airfield's one mesh of them: (x, y, z) its middle, turned by yaw. */
interface Lens { x: number; y: number; z: number; yaw: number; thresholdDeg: number }
const LENS = { width: 1.25, height: 0.5 };
/** Lenses look this much larger from far, at the most, so that they stay legible. */
const LARGEST = 5;

/**
 * An airfield's lenses in one mesh, as a large airport has dozens and each was a draw call: a
 * square each, its colour in its corners.
 */
function lensMesh(scene: Scene, lenses: readonly Lens[], material: StandardMaterial) {
  const positions = new Float32Array(lenses.length * 12), colours = new Float32Array(lenses.length * 16), sizes = lenses.map(() => 0);
  const mesh = new Mesh('vgsiLenses', scene);
  let changed = false;
  /** Shows a lens this large, in this colour. */
  function set(i: number, size: number, { r, g, b }: Color3) {
    if (sizes[i] !== size) {
      sizes[i] = size;
      changed = true;
      const { x, y, z, yaw } = lenses[i], w = size * LENS.width / 2, h = size * LENS.height / 2;
      // Lower left, lower right, upper right, upper left. By number, no lists: near a runway each lens changes every frame.
      for (let k = 0, at = 12 * i; k < 4; k++, at += 3) {
        const across = k === 1 || k === 2 ? w : -w;
        positions[at] = x + across * Math.cos(yaw);
        positions[at + 1] = y + (k < 2 ? -h : h);
        positions[at + 2] = z - across * Math.sin(yaw);
      }
    }
    const at = 16 * i;
    if (colours[at] === Math.fround(r) && colours[at + 1] === Math.fround(g) && colours[at + 2] === Math.fround(b)) return;
    changed = true;
    for (let k = at; k < at + 16; k += 4) {
      colours[k] = r;
      colours[k + 1] = g;
      colours[k + 2] = b;
      colours[k + 3] = 1;
    }
  }
  function send() {
    if (!changed) return;
    changed = false;
    mesh.updateVerticesData(VertexBuffer.PositionKind, positions);
    mesh.updateVerticesData(VertexBuffer.ColorKind, colours);
  }
  lenses.forEach((_, i) => set(i, LARGEST, DIM_LIGHT)); // so that its box holds them at their largest
  const data = new VertexData();
  data.positions = positions;
  data.colors = colours;
  data.indices = lenses.flatMap((_, i) => [0, 1, 2, 0, 2, 3].map((k) => 4 * i + k));
  data.applyToMesh(mesh, true);
  mesh.material = material;
  mesh.isPickable = false;
  mesh.freezeWorldMatrix();
  return { mesh, set, send };
}

interface PapiUnit {
  x: number;
  y: number;
  z: number;
  /** Unit vector pointing FROM the PAPI toward the approaching aircraft (opposite runway heading). */
  approachX: number;
  approachZ: number;
  rightX: number;
  rightZ: number;
  /** Its lenses, by number in the airfield's. */
  lenses: number[];
}

interface WindsockRig {
  x: number;
  z: number;
  root: TransformNode;
  /** The sock, on its pivot. */
  cone: Mesh;
}

export interface AirfieldAids {
  /** Where the windsock hangs, for the wind it is to show; nothing on a map without one. */
  readonly windsockAt?: Vec3;
  update(eye: Vector3, dt: number, wind?: Vec3): void;
  setVisible(on: boolean): void;
  dispose(): void;
}

export function createAirfieldAids(scene: Scene, map: FieldMap, scenery: SceneryDetail): AirfieldAids {
  const disposables: (Mesh | TransformNode)[] = [];
  const materials: StandardMaterial[] = [];
  const papis: PapiUnit[] = [], housings: Matrix[] = [], lenses: Lens[] = [];
  let windsock: WindsockRig | undefined;
  let visible = true;
  let clock = 0;
  let flutterPhase = 0, ripplePhase = 0; // integrated: their rates follow a wind that changes
  const colour = new Color3();

  const painted = new StandardMaterial('airfieldAids', scene); // white: the models' colours are in their corners
  painted.specularColor = Color3.Black();
  painted.freeze();
  materials.push(painted);

  // --- 1. PAPI / VASI visual glide slope units per runway end ---
  for (const s of map.structures) {
    if (s.kind !== 'runway' || !s.runway) continue;
    const h = s.heading ?? 0;
    const sin = Math.sin(h), cos = Math.cos(h);
    const ends = s.runway.ends;
    const dt0 = ends[0].displacedThreshold_m || 0;
    const dt1 = ends[1].displacedThreshold_m || 0;
    const usableLen = Math.max(120, s.length - dt0 - dt1);
    const aimM = Math.min(300, Math.max(90, usableLen * 0.22));

    for (let endIdx = 0; endIdx < 2; endIdx++) {
      const end = ends[endIdx];
      const vgsi = end.vgsi;
      if (!vgsi) continue;

      // Forward along the runway in the landing direction for this end.
      const dir = endIdx === 0 ? 1 : -1;
      const fwdX = sin * dir, fwdZ = cos * dir;
      const rightX = cos * dir, rightZ = -sin * dir;
      const sideSign = vgsi.side === 'right' ? 1 : -1;

      const dt = endIdx === 0 ? dt0 : dt1;
      const alongFromCentre = dir * (-s.length / 2 + dt + aimM);
      const baseLat = s.width / 2 + 12;
      const boxSpacing = vgsi.kind === 'vasi' ? 5.5 : 6.5;

      // FAA transition angles from innermost box (closest to runway) to outermost.
      const a = vgsi.angle_deg;
      const angles = vgsi.boxes === 4
        ? [a + 0.5, a + 0.17, a - 0.17, a - 0.5]
        : [a + 0.25, a - 0.25];

      const midLat = baseLat + ((angles.length - 1) / 2) * boxSpacing;
      const ux = s.x + alongFromCentre * sin + sideSign * midLat * rightX;
      const uz = s.z + alongFromCentre * cos + sideSign * midLat * rightZ;
      const uy = heightAt(map, ux, uz) + 0.55;

      const faceYaw = Math.atan2(-fwdX, -fwdZ);
      const first = lenses.length;

      for (let i = 0; i < angles.length; i++) {
        const lat = baseLat + i * boxSpacing;
        // VASI stacks a second row farther down the runway for 4-box units; PAPI sits in one row.
        const alongExtra = vgsi.kind === 'vasi' && vgsi.boxes === 4 && i >= 2 ? 75 : 0;
        const rowLat = vgsi.kind === 'vasi' && vgsi.boxes === 4 ? baseLat + (i % 2) * boxSpacing : lat;
        const bx = s.x + (alongFromCentre + dir * alongExtra) * sin + sideSign * rowLat * rightX;
        const bz = s.z + (alongFromCentre + dir * alongExtra) * cos + sideSign * rowLat * rightZ;
        const by = heightAt(map, bx, bz);

        housings.push(Matrix.RotationY(faceYaw).setTranslationFromFloats(bx, by, bz));

        // The lens is on the box's front, towards the approach.
        lenses.push({ x: bx - fwdX * 0.42, y: by + 0.55, z: bz - fwdZ * 0.42, yaw: faceYaw + Math.PI, thresholdDeg: angles[i] });
      }

      papis.push({
        x: ux,
        y: uy,
        z: uz,
        approachX: -fwdX,
        approachZ: -fwdZ,
        rightX,
        rightZ,
        lenses: angles.map((_, i) => first + i),
      });
    }
  }

  let lights: ReturnType<typeof lensMesh> | undefined;
  let housing: Mesh | undefined;
  if (housings.length) {
    const model = airfieldModel('papiUnit');
    housing = paintedMesh(scene, 'vgsiBoxes', model, modelMeshes(model, scenery), painted);
    instances(housing, housings);
    housing.isPickable = false;
    housing.freezeWorldMatrix();
    const lensMat = new StandardMaterial('vgsiLenses', scene);
    lensMat.disableLighting = true;
    lensMat.emissiveColor = Color3.White(); // each has its own, in its corners
    lensMat.freeze();
    materials.push(lensMat);
    lights = lensMesh(scene, lenses, lensMat);
    disposables.push(housing, lights.mesh);
  }

  // --- 2. 3D Animated Windsock (+ optional FAA Segmented Circle) ---
  const sock = map.airportMeta?.windsock;
  if (sock) {
    const wy = heightAt(map, sock.x, sock.z);
    const root = new TransformNode('windsockRoot', scene);
    root.position.set(sock.x, wy, sock.z);
    disposables.push(root);

    // Optional white segmented circle (12 flat panels in a 15 m diameter ring)
    if (sock.segmentedCircle) {
      const segMat = new StandardMaterial('segmentedCircleMat', scene);
      segMat.diffuseColor = Color3.FromHexString('#eceee9');
      segMat.specularColor = Color3.Black();
      segMat.zOffset = 1;
      segMat.zOffsetUnits = 16;
      segMat.freeze();
      materials.push(segMat);

      const radius = 7.5, count = 12;
      const circle = MeshBuilder.CreateGround('segmentedCircle', { width: 2.3, height: 0.9 }, scene);
      instances(circle, Array.from({ length: count }, (_, i) => {
        const a = (i / count) * Math.PI * 2;
        return Matrix.RotationY(a).setTranslationFromFloats(Math.sin(a) * radius, 0.016, Math.cos(a) * radius);
      }));
      circle.material = segMat;
      circle.isPickable = false;
      circle.parent = root;
      circle.freezeWorldMatrix();
      disposables.push(circle);
    }

    const model = airfieldModel('windsock'), parts = modelMeshes(model, scenery), isSock = (part: { part: string }) => part.part.startsWith('sock/');
    const mast = paintedMesh(scene, 'windsockMast', model, parts.filter((p) => !isSock(p)), painted);
    mast.isPickable = false;
    mast.parent = root;
    mast.freezeWorldMatrix();
    disposables.push(mast);

    // The sock points along its own +z: turned to the wind first, then drooping about its x.
    const pivot = model.parts.find((p) => p.id === 'sock')!.at!;
    const cone = paintedMesh(scene, 'windsockSock', model, parts.filter(isSock), painted);
    cone.bakeTransformIntoVertices(Matrix.Translation(-pivot[0], -pivot[1], -pivot[2]));
    cone.position.fromArray(pivot);
    cone.isPickable = false;
    cone.parent = root;
    disposables.push(cone);

    windsock = { x: sock.x, z: sock.z, root, cone };
  }

  return {
    windsockAt: windsock && [windsock.x, windsock.root.position.y + windsock.cone.position.y, windsock.z],
    update(eye: Vector3, dt: number, wind?: Vec3) {
      if (!visible) return;
      clock += dt;

      // Update PAPI/VASI lens colors and distance-scaled visibility for the active camera
      for (let u = 0; u < papis.length; u++) {
        const p = papis[u];
        const dx = eye.x - p.x;
        const dy = eye.y - p.y;
        const dz = eye.z - p.z;
        const approachDist = dx * p.approachX + dz * p.approachZ;
        const lateralDist = Math.abs(dx * p.rightX + dz * p.rightZ);
        const inBeam = approachDist > 6 && approachDist < 5500 && lateralDist < approachDist * 0.52;

        if (!inBeam) {
          for (const i of p.lenses) lights?.set(i, 1, DIM_LIGHT);
          continue;
        }

        const elevDeg = Math.atan2(dy, approachDist) * RAD_TO_DEG;
        // Gently enlarge lenses at long approach distances so 4 crisp dots remain legible at 2-3 km.
        const distScale = Math.max(1, Math.min(LARGEST, approachDist / 320));
        for (const i of p.lenses) {
          const t = Math.max(0, Math.min(1, (elevDeg - (lenses[i].thresholdDeg - TRANSITION_HALF_DEG)) / (2 * TRANSITION_HALF_DEG)));
          Color3.LerpToRef(RED_LIGHT, WHITE_LIGHT, t, colour);
          lights?.set(i, distScale, colour);
        }
      }
      lights?.send();

      // The windsock points downwind and lifts with the wind's speed; in still air it hangs, swaying a little.
      if (windsock) {
        const wx = wind ? wind[0] : 0;
        const wz = wind ? wind[2] : 0;
        const speed = Math.hypot(wx, wz);
        // Calm: it turns slowly around west-northwest.
        const baseYaw = speed > 0.25 ? Math.atan2(wx, wz) : 1.15 + Math.sin(clock * 0.22) * 0.18;
        flutterPhase += dt * (2.6 + speed * 0.7);
        ripplePhase += dt * (3.1 + speed * 0.9);
        const flutter = (0.04 + Math.min(0.08, speed * 0.01)) * Math.sin(flutterPhase);
        windsock.cone.rotation.y = baseYaw + flutter;

        // Droop ~80° when calm, lifting smoothly to ~4° at 7.5 m/s (~15 kt)
        const fill = Math.min(1, speed / 7.5);
        const droop = (1 - fill) * 1.33 + 0.07 + Math.sin(ripplePhase) * (0.025 + fill * 0.04);
        windsock.cone.rotation.x = droop;
      }
    },
    setVisible(on: boolean) {
      if (visible === on) return;
      visible = on;
      housing?.setEnabled(on);
      lights?.mesh.setEnabled(on);
      windsock?.root.setEnabled(on);
    },
    dispose() {
      for (const d of disposables) d.dispose();
      for (const m of materials) m.dispose();
    },
  };
}
