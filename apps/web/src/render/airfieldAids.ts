// Official airfield visual aids driven by FieldMap metadata (FAA NASR + OurAirports):
//   - Angle-dependent 4-box / 2-box PAPI and VASI visual glide slope indicators beside runway
//     touchdown zones (real red/white transition angles around the published glide path).
//   - Animated 3D aviation-orange/white windsock (with optional FAA segmented circle) that
//     points downwind and lifts/ripples with wind speed.
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { heightAt, type FieldMap } from '@f-light/core/map';
import type { Vec3 } from '@f-light/core/math';

const WHITE_LIGHT = new Color3(1, 0.98, 0.9);
const RED_LIGHT = new Color3(1, 0.12, 0.08);
const DIM_LIGHT = new Color3(0.16, 0.16, 0.18);
const RAD_TO_DEG = 180 / Math.PI;
const TRANSITION_HALF_DEG = 0.06;

interface PapiBox {
  thresholdDeg: number;
  lens: Mesh;
  mat: StandardMaterial;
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
  boxes: PapiBox[];
  root: TransformNode;
}

interface WindsockRig {
  x: number;
  z: number;
  root: TransformNode;
  yawNode: TransformNode;
  droopNode: TransformNode;
  segments: Mesh[];
}

export interface AirfieldAids {
  update(eye: Vector3, dt: number, wind?: Vec3): void;
  setVisible(on: boolean): void;
  dispose(): void;
}

export function createAirfieldAids(scene: Scene, map: FieldMap): AirfieldAids {
  const disposables: (Mesh | TransformNode)[] = [];
  const materials: StandardMaterial[] = [];
  const papis: PapiUnit[] = [];
  let windsock: WindsockRig | undefined;
  let visible = true;
  let clock = 0;

  const housingMat = new StandardMaterial('papiHousing', scene);
  housingMat.diffuseColor = Color3.FromHexString('#1e2126');
  housingMat.specularColor = Color3.Black();
  housingMat.freeze();
  materials.push(housingMat);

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

      const root = new TransformNode(`vgsi_${s.runway.id}_${end.id}`, scene);
      disposables.push(root);
      const faceYaw = Math.atan2(-fwdX, -fwdZ);
      const boxes: PapiBox[] = [];

      for (let i = 0; i < angles.length; i++) {
        const lat = baseLat + i * boxSpacing;
        // VASI stacks a second row farther down the runway for 4-box units; PAPI sits in one row.
        const alongExtra = vgsi.kind === 'vasi' && vgsi.boxes === 4 && i >= 2 ? 75 : 0;
        const rowLat = vgsi.kind === 'vasi' && vgsi.boxes === 4 ? baseLat + (i % 2) * boxSpacing : lat;
        const bx = s.x + (alongFromCentre + dir * alongExtra) * sin + sideSign * rowLat * rightX;
        const bz = s.z + (alongFromCentre + dir * alongExtra) * cos + sideSign * rowLat * rightZ;
        const by = heightAt(map, bx, bz);

        const body = MeshBuilder.CreateBox(`vgsiBox_${end.id}_${i}`, { width: 1.5, height: 0.55, depth: 0.75 }, scene);
        body.position.set(bx, by + 0.45, bz);
        body.rotation.y = faceYaw;
        body.material = housingMat;
        body.isPickable = false;
        body.freezeWorldMatrix();
        body.parent = root;
        disposables.push(body);

        const mat = new StandardMaterial(`vgsiLensMat_${s.runway.id}_${end.id}_${i}`, scene);
        mat.disableLighting = true;
        mat.emissiveColor = DIM_LIGHT.clone();
        materials.push(mat);

        // Front-facing emissive lens (faces -Z in local box space -> rotated by faceYaw toward approach).
        const lens = MeshBuilder.CreatePlane(`vgsiLens_${end.id}_${i}`, { width: 1.25, height: 0.5 }, scene);
        lens.position.set(bx - fwdX * 0.42, by + 0.55, bz - fwdZ * 0.42);
        lens.rotation.y = faceYaw + Math.PI;
        lens.material = mat;
        lens.isPickable = false;
        lens.parent = root;
        disposables.push(lens);

        boxes.push({ thresholdDeg: angles[i], lens, mat });
      }

      papis.push({
        x: ux,
        y: uy,
        z: uz,
        approachX: -fwdX,
        approachZ: -fwdZ,
        rightX,
        rightZ,
        boxes,
        root,
      });
    }
  }

  // --- 2. 3D Animated Windsock (+ optional FAA Segmented Circle) ---
  const sock = map.airportMeta?.windsock;
  if (sock) {
    const wy = heightAt(map, sock.x, sock.z);
    const root = new TransformNode('windsockRoot', scene);
    root.position.set(sock.x, wy, sock.z);
    disposables.push(root);

    const whiteMat = new StandardMaterial('windsockWhite', scene);
    whiteMat.diffuseColor = Color3.FromHexString('#f2f3f5');
    whiteMat.specularColor = Color3.Black();
    whiteMat.freeze();
    materials.push(whiteMat);

    const orangeMat = new StandardMaterial('windsockOrange', scene);
    orangeMat.diffuseColor = Color3.FromHexString('#f25c19');
    orangeMat.specularColor = Color3.Black();
    orangeMat.freeze();
    materials.push(orangeMat);

    // Optional white segmented circle (12 flat panels in a 15 m diameter ring)
    if (sock.segmentedCircle) {
      const segMat = new StandardMaterial('segmentedCircleMat', scene);
      segMat.diffuseColor = Color3.FromHexString('#eceee9');
      segMat.specularColor = Color3.Black();
      segMat.zOffset = -1.5;
      segMat.zOffsetUnits = -6;
      segMat.freeze();
      materials.push(segMat);

      const radius = 7.5;
      const count = 12;
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2;
        const panel = MeshBuilder.CreateGround(`segCircle_${i}`, { width: 2.3, height: 0.9, subdivisions: 1 }, scene);
        panel.position.set(Math.sin(a) * radius, 0.016, Math.cos(a) * radius);
        panel.rotation.y = a;
        panel.material = segMat;
        panel.isPickable = false;
        panel.parent = root;
        panel.freezeWorldMatrix();
        disposables.push(panel);
      }
    }

    // Mast pole
    const pole = MeshBuilder.CreateCylinder('windsockPole', { height: 5.6, diameter: 0.14, tessellation: 10 }, scene);
    pole.position.set(0, 2.6, 0);
    pole.material = whiteMat;
    pole.isPickable = false;
    pole.parent = root;
    pole.freezeWorldMatrix();
    disposables.push(pole);

    // Pivoting cone assembly (points along +Z in yawNode local frame, droops around +X)
    const yawNode = new TransformNode('windsockYaw', scene);
    yawNode.position.set(0, 5.25, 0);
    yawNode.parent = root;
    disposables.push(yawNode);

    const droopNode = new TransformNode('windsockDroop', scene);
    droopNode.position.set(0, 0, 0.22);
    droopNode.parent = yawNode;
    disposables.push(droopNode);

    // 5 alternating orange/white tapered bands along +Z (total length 2.5 m)
    const bands = 5;
    const bandLen = 0.5;
    const segments: Mesh[] = [];
    for (let i = 0; i < bands; i++) {
      const d0 = 0.56 - (i / bands) * 0.3;
      const d1 = 0.56 - ((i + 1) / bands) * 0.3;
      const seg = MeshBuilder.CreateCylinder(`windsockBand_${i}`, {
        height: bandLen,
        diameterBottom: d0,
        diameterTop: d1,
        tessellation: 12,
      }, scene);
      // Cylinder runs along +Y -> rotate +90° around X so it points along +Z
      seg.rotation.x = Math.PI / 2;
      seg.position.set(0, 0, i * bandLen + bandLen / 2);
      seg.material = i % 2 === 0 ? orangeMat : whiteMat;
      seg.isPickable = false;
      seg.parent = droopNode;
      disposables.push(seg);
      segments.push(seg);
    }

    windsock = { x: sock.x, z: sock.z, root, yawNode, droopNode, segments };
  }

  return {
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
          for (let i = 0; i < p.boxes.length; i++) {
            p.boxes[i].mat.emissiveColor.copyFrom(DIM_LIGHT);
            p.boxes[i].lens.scaling.setAll(1);
          }
          continue;
        }

        const elevDeg = Math.atan2(dy, approachDist) * RAD_TO_DEG;
        // Gently enlarge lenses at long approach distances so 4 crisp dots remain legible at 2-3 km.
        const distScale = Math.max(1, Math.min(5, approachDist / 320));
        for (let i = 0; i < p.boxes.length; i++) {
          const box = p.boxes[i];
          const t = Math.max(0, Math.min(1, (elevDeg - (box.thresholdDeg - TRANSITION_HALF_DEG)) / (2 * TRANSITION_HALF_DEG)));
          Color3.LerpToRef(RED_LIGHT, WHITE_LIGHT, t, box.mat.emissiveColor);
          box.lens.scaling.set(distScale, distScale, 1);
        }
      }

      // Animate windsock from wind vector (or subtle calm droop + gentle breeze sway)
      if (windsock) {
        const wx = wind ? wind[0] : 0;
        const wz = wind ? wind[2] : 0;
        const speed = Math.hypot(wx, wz);
        // Point downwind; when calm, drift gently in a slow natural breeze around west-northwest.
        const baseYaw = speed > 0.25 ? Math.atan2(wx, wz) : 1.15 + Math.sin(clock * 0.22) * 0.18;
        const flutter = (0.04 + Math.min(0.08, speed * 0.01)) * Math.sin(clock * (2.6 + speed * 0.7));
        windsock.yawNode.rotation.y = baseYaw + flutter;

        // Droop ~62° when calm, lifting smoothly to ~4° at 7.5 m/s (~15 kt)
        const fill = Math.min(1, speed / 7.5);
        const droop = (1 - fill) * 1.08 + 0.07 + Math.sin(clock * (3.1 + speed * 0.9)) * (0.025 + fill * 0.04);
        windsock.droopNode.rotation.x = droop;
      }
    },
    setVisible(on: boolean) {
      if (visible === on) return;
      visible = on;
      for (const p of papis) p.root.setEnabled(on);
      windsock?.root.setEnabled(on);
    },
    dispose() {
      for (const d of disposables) d.dispose();
      for (const m of materials) m.dispose();
    },
  };
}
