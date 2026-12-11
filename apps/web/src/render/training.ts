// 3D spatial visuals for Training mode (docs/TRAINING.md): gates, landing zones, hover
// volumes, glideslope/taxi paths and pursuit orbs. Always rendered in 3D inside Babylon so
// flat screens and stereo WebXR headsets share the exact same world-space markers.
// Performance: fixed pre-allocated pools, shared frozen unlit materials, zero per-frame garbage.
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Quaternion } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { AirplaneLook } from '@f-light/core/aircraft';
import type { PartCallout, TrainingMarker } from '@f-light/core/training';
import { inFront } from './field';

const GATE_POOL = 8;
const ZONE_POOL = 4;
const VOLUME_POOL = 2;
const PATH_POOL = 24;
const ORB_POOL = 1;

export interface TrainingVisuals {
  /** Updates all pooled 3D markers and optional aircraft control-surface callout arrows. */
  update(markers: readonly TrainingMarker[], callout: PartCallout | null, dt: number): void;
  dispose(): void;
}

export function createTrainingVisuals(
  scene: Scene,
  plane: TransformNode,
  look: () => AirplaneLook | undefined,
): TrainingVisuals {
  const root = new TransformNode('trainingVisuals', scene);

  const glow = (name: string, r: number, g: number, b: number, alpha = 1, depthBias = false) => {
    const m = new StandardMaterial(name, scene);
    m.disableLighting = true;
    m.diffuseColor = Color3.Black();
    m.specularColor = Color3.Black();
    m.emissiveColor = new Color3(r, g, b);
    if (alpha < 1) {
      m.alpha = alpha;
      m.backFaceCulling = false;
    }
    if (depthBias) inFront(m);
    m.freeze();
    return m;
  };

  const activeMat = glow('trainActive', 1.0, 0.56, 0.18);
  const nextMat = glow('trainNext', 0.44, 0.82, 1.0, 0.45);
  const passedMat = glow('trainPassed', 0.36, 0.9, 0.52);
  const warningMat = glow('trainWarn', 1.0, 0.3, 0.3);
  const zoneActiveMat = glow('trainZoneActive', 1.0, 0.58, 0.2, 0.32, true);
  const zonePassedMat = glow('trainZonePassed', 0.36, 0.9, 0.52, 0.38, true);
  const volumeActiveMat = glow('trainVolActive', 0.3, 0.8, 1.0, 0.2);
  const volumePassedMat = glow('trainVolPassed', 0.36, 0.9, 0.52, 0.26);
  const pathMat = glow('trainPath', 0.45, 0.88, 1.0, 0.72, true);
  const materials = [
    activeMat, nextMat, passedMat, warningMat, zoneActiveMat, zonePassedMat,
    volumeActiveMat, volumePassedMat, pathMat,
  ];

  const stateMat = (state: TrainingMarker['state']) =>
    state === 'passed' ? passedMat : state === 'next' ? nextMat : state === 'warning' ? warningMat : activeMat;

  // Gates: unit-radius vertical ring (diameter 2 m) inside a TransformNode rotated by heading/pitch.
  const gates = Array.from({ length: GATE_POOL }, (_, i) => {
    const node = new TransformNode(`trainGate${i}`, scene);
    node.parent = root;
    const ring = MeshBuilder.CreateTorus(`trainGateRing${i}`, {
      diameter: 2, thickness: 0.14, tessellation: 24,
    }, scene);
    ring.rotation.x = Math.PI / 2; // stand upright facing +z
    ring.isPickable = false;
    ring.parent = node;
    node.setEnabled(false);
    return { node, ring };
  });

  // Ground zones: pooled circle disc + rectangle plane laid flat just above the ground.
  const zones = Array.from({ length: ZONE_POOL }, (_, i) => {
    const node = new TransformNode(`trainZone${i}`, scene);
    node.parent = root;
    const disc = MeshBuilder.CreateDisc(`trainZoneDisc${i}`, {
      radius: 1, tessellation: 32, sideOrientation: Mesh.DOUBLESIDE,
    }, scene);
    disc.rotation.x = Math.PI / 2;
    disc.isPickable = false;
    disc.parent = node;

    const ring = MeshBuilder.CreateTorus(`trainZoneEdge${i}`, {
      diameter: 2, thickness: 0.08, tessellation: 32,
    }, scene);
    ring.isPickable = false;
    ring.parent = node;

    const rect = MeshBuilder.CreatePlane(`trainZoneRect${i}`, {
      size: 1, sideOrientation: Mesh.DOUBLESIDE,
    }, scene);
    rect.rotation.x = Math.PI / 2;
    rect.isPickable = false;
    rect.parent = node;

    // Crisp glowing outline around rectangular ground boxes so stop/landing boundaries stand out.
    const border = Array.from({ length: 4 }, (_, b) => {
      const edge = MeshBuilder.CreateBox(`trainZoneBorder${i}_${b}`, { width: 1, height: 0.08, depth: 1 }, scene);
      edge.isPickable = false;
      edge.parent = node;
      return edge;
    });

    node.setEnabled(false);
    return { node, disc, ring, rect, border };
  });

  // Hover volumes: translucent cylinder + base ring + rising progress ring.
  const volumes = Array.from({ length: VOLUME_POOL }, (_, i) => {
    const node = new TransformNode(`trainVol${i}`, scene);
    node.parent = root;
    const cyl = MeshBuilder.CreateCylinder(`trainVolCyl${i}`, {
      diameter: 2, height: 1, tessellation: 28, cap: Mesh.NO_CAP, sideOrientation: Mesh.DOUBLESIDE,
    }, scene);
    cyl.isPickable = false;
    cyl.parent = node;

    const base = MeshBuilder.CreateTorus(`trainVolBase${i}`, {
      diameter: 2, thickness: 0.06, tessellation: 28,
    }, scene);
    base.position.y = -0.5;
    base.isPickable = false;
    base.parent = node;

    const fill = MeshBuilder.CreateTorus(`trainVolFill${i}`, {
      diameter: 1.92, thickness: 0.08, tessellation: 28,
    }, scene);
    fill.isPickable = false;
    fill.parent = node;

    node.setEnabled(false);
    return { node, cyl, base, fill };
  });

  // Path markers: lightweight directional diamonds/bars spaced along path points.
  const pathNodes = Array.from({ length: PATH_POOL }, (_, i) => {
    const mesh = MeshBuilder.CreateBox(`trainPath${i}`, { width: 1.4, height: 0.18, depth: 2.2 }, scene);
    mesh.material = pathMat;
    mesh.isPickable = false;
    mesh.parent = root;
    mesh.setEnabled(false);
    return mesh;
  });

  // Pursuit orb: sphere + outer halo ring.
  const orbs = Array.from({ length: ORB_POOL }, (_, i) => {
    const node = new TransformNode(`trainOrb${i}`, scene);
    node.parent = root;
    const sphere = MeshBuilder.CreateSphere(`trainOrbSphere${i}`, { diameter: 2, segments: 12 }, scene);
    sphere.isPickable = false;
    sphere.parent = node;
    const halo = MeshBuilder.CreateTorus(`trainOrbHalo${i}`, { diameter: 2.8, thickness: 0.14, tessellation: 24 }, scene);
    halo.rotation.x = Math.PI / 2;
    halo.isPickable = false;
    halo.parent = node;
    node.setEnabled(false);
    return { node, sphere, halo };
  });

  // 3D aircraft part callout arrows: tracks plane pose without parenting under plane (so shadows
  // and setAircraft cleanup never touch them). Works identically on flat screens and in WebXR.
  const calloutRoot = new TransformNode('trainCalloutRoot', scene);
  calloutRoot.rotationQuaternion = new Quaternion();
  calloutRoot.parent = root;
  const calloutArrows = Array.from({ length: 2 }, (_, i) => {
    const node = new TransformNode(`trainCalloutArrow${i}`, scene);
    node.parent = calloutRoot;
    const tip = MeshBuilder.CreateCylinder(`trainCalloutTip${i}`, {
      diameterTop: 0.14, diameterBottom: 0, height: 0.14, tessellation: 12,
    }, scene);
    tip.position.y = 0.07;
    tip.material = activeMat;
    tip.isPickable = false;
    tip.parent = node;
    const shaft = MeshBuilder.CreateCylinder(`trainCalloutShaft${i}`, {
      diameter: 0.04, height: 0.18, tessellation: 12,
    }, scene);
    shaft.position.y = 0.22;
    shaft.material = activeMat;
    shaft.isPickable = false;
    shaft.parent = node;
    node.setEnabled(false);
    return node;
  });

  let time = 0;

  function updateCallout(callout: PartCallout | null) {
    const aircraft = look();
    if (!callout || !aircraft) {
      calloutArrows[0].setEnabled(false);
      calloutArrows[1].setEnabled(false);
      return;
    }
    calloutRoot.position.copyFrom(plane.position);
    if (plane.rotationQuaternion) calloutRoot.rotationQuaternion!.copyFrom(plane.rotationQuaternion);
    const scale = Math.max(0.75, aircraft.span * 0.68);
    const bob = 0.06 * scale * (0.5 + 0.5 * Math.sin(time * 5.5));
    const { span, length: l, wingY } = aircraft;

    const place = (idx: number, x: number, y: number, z: number) => {
      const a = calloutArrows[idx];
      a.position.set(x, y + bob, z);
      a.scaling.set(scale, scale, scale);
      a.setEnabled(true);
    };

    if (callout === 'rudder') {
      place(0, 0, 0.25 * scale, -0.46 * l);
      calloutArrows[1].setEnabled(false);
    } else if (callout === 'elevator') {
      place(0, -0.13 * span, 0.07 * scale, -0.50 * l);
      place(1, 0.13 * span, 0.07 * scale, -0.50 * l);
    } else if (callout === 'ailerons') {
      place(0, -0.35 * span, wingY + 0.07 * scale, -0.02 * l);
      place(1, 0.35 * span, wingY + 0.07 * scale, -0.02 * l);
    } else {
      place(0, 0, 0.14 * scale, 0.50 * l);
      calloutArrows[1].setEnabled(false);
    }
  }

  function update(markers: readonly TrainingMarker[], callout: PartCallout | null, dt: number) {
    time += dt;
    updateCallout(callout);
    let gi = 0, zi = 0, vi = 0, pi = 0, oi = 0;

    for (let i = 0; i < markers.length; i++) {
      const m = markers[i];
      if (m.kind === 'gate' && gi < GATE_POOL) {
        const g = gates[gi++];
        const r = m.radius ?? 5;
        const pulse = m.state === 'active' ? 1 + 0.03 * Math.sin(time * 4.5) : 1;
        g.node.position.set(m.position[0], m.position[1], m.position[2]);
        g.node.rotation.set(m.pitch ?? 0, m.heading ?? 0, 0);
        g.node.scaling.set(r * pulse, r * pulse, r * pulse);
        g.ring.material = stateMat(m.state);
        g.node.setEnabled(true);
      } else if (m.kind === 'zone' && zi < ZONE_POOL) {
        const z = zones[zi++];
        const isRect = m.shape === 'rect';
        const passed = m.state === 'passed';
        z.node.position.set(m.position[0], m.position[1] + 0.06, m.position[2]);
        z.node.rotation.set(0, m.heading ?? 0, 0);
        z.disc.setEnabled(!isRect);
        z.ring.setEnabled(!isRect);
        z.rect.setEnabled(isRect);
        for (const edge of z.border) edge.setEnabled(isRect);
        if (isRect) {
          const sx = m.size?.[0] ?? 10;
          const sz = m.size?.[2] ?? 20;
          const t = 0.35;
          const edgeMat = passed ? passedMat : activeMat;
          z.rect.scaling.set(sx, sz, 1);
          z.rect.material = passed ? zonePassedMat : zoneActiveMat;
          z.border[0].position.set(0, 0.04, sz / 2);
          z.border[0].scaling.set(sx + t, 1, t);
          z.border[1].position.set(0, 0.04, -sz / 2);
          z.border[1].scaling.set(sx + t, 1, t);
          z.border[2].position.set(-sx / 2, 0.04, 0);
          z.border[2].scaling.set(t, 1, sz);
          z.border[3].position.set(sx / 2, 0.04, 0);
          z.border[3].scaling.set(t, 1, sz);
          for (const edge of z.border) edge.material = edgeMat;
        } else {
          const r = m.radius ?? m.size?.[0] ?? 5;
          z.disc.scaling.set(r, r, 1);
          z.ring.scaling.set(r, 1, r);
          z.disc.material = passed ? zonePassedMat : zoneActiveMat;
          z.ring.material = passed ? passedMat : activeMat;
        }
        z.node.setEnabled(true);
      } else if (m.kind === 'volume' && vi < VOLUME_POOL) {
        const v = volumes[vi++];
        const r = m.radius ?? 4;
        const h = Math.max(0.5, m.size?.[1] ?? 2);
        const passed = m.state === 'passed';
        v.node.position.set(m.position[0], m.position[1], m.position[2]);
        v.node.scaling.set(r, h, r);
        v.cyl.material = passed ? volumePassedMat : volumeActiveMat;
        v.base.material = passed ? passedMat : activeMat;
        v.fill.material = passedMat;
        v.fill.position.y = -0.5 + (m.progress ?? 0);
        v.fill.setEnabled((m.progress ?? 0) > 0.01);
        v.node.setEnabled(true);
      } else if (m.kind === 'path' && m.points && m.points.length >= 2) {
        for (let k = 0; k < m.points.length - 1 && pi < PATH_POOL; k++) {
          const a = m.points[k], b = m.points[k + 1];
          const mesh = pathNodes[pi++];
          mesh.position.set((a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5 + 0.1, (a[2] + b[2]) * 0.5);
          mesh.rotation.set(0, Math.atan2(b[0] - a[0], b[2] - a[2]), 0);
          const wave = 0.85 + 0.25 * Math.sin(time * 4 - k * 0.8);
          mesh.scaling.set(wave, 1, wave);
          mesh.setEnabled(true);
        }
      } else if (m.kind === 'orb' && oi < ORB_POOL) {
        const o = orbs[oi++];
        const r = m.radius ?? 1.5;
        o.node.position.set(m.position[0], m.position[1], m.position[2]);
        o.node.rotation.set(0, time * 1.4, 0);
        o.node.scaling.set(r, r, r);
        o.sphere.material = stateMat(m.state);
        o.halo.material = (m.progress ?? 0) > 0 ? passedMat : nextMat;
        o.node.setEnabled(true);
      }
    }

    for (; gi < GATE_POOL; gi++) gates[gi].node.setEnabled(false);
    for (; zi < ZONE_POOL; zi++) zones[zi].node.setEnabled(false);
    for (; vi < VOLUME_POOL; vi++) volumes[vi].node.setEnabled(false);
    for (; pi < PATH_POOL; pi++) pathNodes[pi].setEnabled(false);
    for (; oi < ORB_POOL; oi++) orbs[oi].node.setEnabled(false);
  }

  return {
    update,
    dispose() {
      root.dispose(false, false);
      for (const m of materials) m.dispose();
    },
  };
}
