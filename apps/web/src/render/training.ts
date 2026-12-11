// 3D spatial visuals for Training mode (docs/TRAINING.md): gates, landing zones, hover
// volumes, glideslope/taxi paths and pursuit orbs. Always rendered in 3D inside Babylon so
// flat screens and stereo WebXR headsets share the exact same world-space markers.
// Performance: fixed pre-allocated pools, shared frozen unlit materials, zero per-frame garbage.
import { Constants } from '@babylonjs/core/Engines/constants';
import type { Material } from '@babylonjs/core/Materials/material';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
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
const GUIDE_SEG_POOL = 40;
const ORB_POOL = 1;

/** Model node/mesh names (GLB and box fallback) to glow for each PartCallout. */
const CALLOUT_PARTS: Record<PartCallout, readonly string[]> = {
  rudder: ['rudder', 'fin'],
  elevator: ['elevator', 'tailplane'],
  ailerons: ['aileron_L', 'aileron_R'],
  throttle: ['prop'],
};

export interface TrainingVisuals {
  /** Updates all pooled 3D markers and optional aircraft control-surface glow/pointer. */
  update(markers: readonly TrainingMarker[], callout: PartCallout | null, dt: number): void;
  /** Restores any glowing aircraft meshes to their original material before rebuilding the aircraft. */
  clearHighlight(): void;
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

  const additive = (name: string, r: number, g: number, b: number, alpha: number) => {
    const m = new StandardMaterial(name, scene);
    m.disableLighting = true;
    m.diffuseColor = Color3.Black();
    m.specularColor = Color3.Black();
    m.emissiveColor = new Color3(r, g, b);
    m.alpha = alpha;
    m.alphaMode = Constants.ALPHA_ADD;
    m.disableDepthWrite = true;
    m.backFaceCulling = false;
    m.freeze();
    return m;
  };

  // One shared soft radial gradient texture drawn once at startup for hazy billboard orb glow.
  const hazeTex = new DynamicTexture('trainHazeTex', 128, scene, false);
  hazeTex.hasAlpha = true;
  {
    const g = hazeTex.getContext();
    const grad = g.createRadialGradient(64, 64, 2, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
    grad.addColorStop(0.28, 'rgba(255, 255, 255, 0.55)');
    grad.addColorStop(0.62, 'rgba(255, 255, 255, 0.16)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    g.clearRect(0, 0, 128, 128);
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    hazeTex.update();
  }
  const hazeBillboard = (name: string, r: number, g: number, b: number, alpha: number) => {
    const m = new StandardMaterial(name, scene);
    m.disableLighting = true;
    m.diffuseColor = Color3.Black();
    m.specularColor = Color3.Black();
    m.emissiveColor = new Color3(r, g, b);
    m.emissiveTexture = hazeTex;
    m.opacityTexture = hazeTex;
    m.alpha = alpha;
    m.alphaMode = Constants.ALPHA_ADD;
    m.disableDepthWrite = true;
    m.backFaceCulling = false;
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
  // Hazy glowing 3D guide line materials (bright core + soft inner & outer additive haze).
  const guideCoreActive = glow('trainGuideCoreA', 0.78, 0.96, 1.0, 0.92);
  const guideCorePassed = glow('trainGuideCoreP', 0.75, 1.0, 0.84, 0.92);
  const guideHazeInActive = additive('trainGuideHazeInA', 0.35, 0.85, 1.0, 0.28);
  const guideHazeInPassed = additive('trainGuideHazeInP', 0.32, 0.95, 0.58, 0.28);
  const guideHazeOutActive = additive('trainGuideHazeOutA', 0.25, 0.75, 1.0, 0.11);
  const guideHazeOutPassed = additive('trainGuideHazeOutP', 0.26, 0.9, 0.52, 0.11);
  // High-quality luminous orb materials (white-hot core + main shell + layered hazy glow).
  const orbCoreActive = glow('trainOrbCoreA', 1.0, 0.93, 0.75);
  const orbCorePassed = glow('trainOrbCoreP', 0.85, 1.0, 0.9);
  const orbShellActive = glow('trainOrbShellA', 1.0, 0.62, 0.2, 0.88);
  const orbShellPassed = glow('trainOrbShellP', 0.34, 0.94, 0.58, 0.88);
  const orbHazeInActive = additive('trainOrbHazeInA', 1.0, 0.56, 0.16, 0.34);
  const orbHazeInPassed = additive('trainOrbHazeInP', 0.32, 0.94, 0.58, 0.34);
  const orbHazeOutActive = additive('trainOrbHazeOutA', 1.0, 0.48, 0.12, 0.15);
  const orbHazeOutPassed = additive('trainOrbHazeOutP', 0.24, 0.88, 0.55, 0.15);
  const orbAuraActive = hazeBillboard('trainOrbAuraA', 1.0, 0.62, 0.22, 0.85);
  const orbAuraPassed = hazeBillboard('trainOrbAuraP', 0.36, 0.96, 0.62, 0.85);
  // Warm pulsing highlight for focused aircraft control surfaces (kept lit so deflection shading stays clear).
  const partGlowMat = new StandardMaterial('trainPartGlow', scene);
  partGlowMat.diffuseColor = new Color3(1.0, 0.62, 0.16);
  partGlowMat.specularColor = Color3.Black();
  partGlowMat.emissiveColor = new Color3(0.75, 0.38, 0.06);
  const materials = [
    activeMat, nextMat, passedMat, warningMat, zoneActiveMat, zonePassedMat,
    volumeActiveMat, volumePassedMat, pathMat,
    guideCoreActive, guideCorePassed, guideHazeInActive, guideHazeInPassed,
    guideHazeOutActive, guideHazeOutPassed,
    orbCoreActive, orbCorePassed, orbShellActive, orbShellPassed,
    orbHazeInActive, orbHazeInPassed, orbHazeOutActive, orbHazeOutPassed,
    orbAuraActive, orbAuraPassed, partGlowMat,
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

  // Hazy glowing 3D guide line segments: slim bright core + dual additive haze sheaths.
  const guideSegs = Array.from({ length: GUIDE_SEG_POOL }, (_, i) => {
    const node = new TransformNode(`trainGuide${i}`, scene);
    node.rotationQuaternion = new Quaternion();
    node.parent = root;
    const core = MeshBuilder.CreateCylinder(`trainGuideCore${i}`, {
      diameter: 0.24, height: 1, tessellation: 8, cap: Mesh.NO_CAP,
    }, scene);
    core.isPickable = false;
    core.parent = node;
    const hazeIn = MeshBuilder.CreateCylinder(`trainGuideHazeIn${i}`, {
      diameter: 0.9, height: 1, tessellation: 10, cap: Mesh.NO_CAP,
    }, scene);
    hazeIn.isPickable = false;
    hazeIn.parent = node;
    const hazeOut = MeshBuilder.CreateCylinder(`trainGuideHazeOut${i}`, {
      diameter: 1.85, height: 1, tessellation: 10, cap: Mesh.NO_CAP,
    }, scene);
    hazeOut.isPickable = false;
    hazeOut.parent = node;
    node.setEnabled(false);
    return { node, core, hazeIn, hazeOut };
  });

  // High-quality pursuit orb: luminous core, smooth shell, dual hazy glow shells, billboard aura, progress halo.
  const orbs = Array.from({ length: ORB_POOL }, (_, i) => {
    const node = new TransformNode(`trainOrb${i}`, scene);
    node.parent = root;
    const core = MeshBuilder.CreateSphere(`trainOrbCore${i}`, { diameter: 1.15, segments: 24 }, scene);
    core.isPickable = false;
    core.parent = node;
    const sphere = MeshBuilder.CreateSphere(`trainOrbSphere${i}`, { diameter: 1.85, segments: 24 }, scene);
    sphere.isPickable = false;
    sphere.parent = node;
    const hazeIn = MeshBuilder.CreateSphere(`trainOrbHazeIn${i}`, { diameter: 2.75, segments: 20 }, scene);
    hazeIn.isPickable = false;
    hazeIn.parent = node;
    const hazeOut = MeshBuilder.CreateSphere(`trainOrbHazeOut${i}`, { diameter: 4.1, segments: 18 }, scene);
    hazeOut.isPickable = false;
    hazeOut.parent = node;
    const aura = MeshBuilder.CreatePlane(`trainOrbAura${i}`, { size: 5.8 }, scene);
    aura.billboardMode = Mesh.BILLBOARDMODE_ALL;
    aura.isPickable = false;
    aura.parent = node;
    const halo = MeshBuilder.CreateTorus(`trainOrbHalo${i}`, { diameter: 3.0, thickness: 0.12, tessellation: 36 }, scene);
    halo.rotation.x = Math.PI / 2;
    halo.isPickable = false;
    halo.parent = node;
    node.setEnabled(false);
    return { node, core, sphere, hazeIn, hazeOut, aura, halo };
  });

  // Reused scratch vector for zero-allocation guide segment alignment.
  const scratchDir = new Vector3();

  // 3D aircraft part callout pointers + surface glow: tracks plane pose without parenting under
  // plane (so shadows and setAircraft cleanup never touch them). Works on flat screens and WebXR.
  const calloutRoot = new TransformNode('trainCalloutRoot', scene);
  calloutRoot.rotationQuaternion = new Quaternion();
  calloutRoot.parent = root;
  const calloutArrows = Array.from({ length: 2 }, (_, i) => {
    const node = new TransformNode(`trainCalloutArrow${i}`, scene);
    node.parent = calloutRoot;
    const tip = MeshBuilder.CreateCylinder(`trainCalloutTip${i}`, {
      diameterTop: 0.056, diameterBottom: 0, height: 0.06, tessellation: 12,
    }, scene);
    tip.position.y = 0.03;
    tip.material = activeMat;
    tip.isPickable = false;
    tip.parent = node;
    const shaft = MeshBuilder.CreateCylinder(`trainCalloutShaft${i}`, {
      diameter: 0.016, height: 0.055, tessellation: 12,
    }, scene);
    shaft.position.y = 0.085;
    shaft.material = activeMat;
    shaft.isPickable = false;
    shaft.parent = node;
    node.setEnabled(false);
    return node;
  });

  const highlighted = new Map<AbstractMesh, Material | null>();
  let highlightedKind: PartCallout | null = null;

  function clearHighlight() {
    for (const [mesh, original] of highlighted) {
      if (!mesh.isDisposed()) mesh.material = original;
    }
    highlighted.clear();
    highlightedKind = null;
  }

  function syncPartGlow(callout: PartCallout | null) {
    // Re-bind if the callout changed or if the GLB finished loading and replaced the box meshes.
    let stale = callout !== highlightedKind;
    if (!stale && callout) {
      if (highlighted.size === 0) stale = true;
      else {
        for (const mesh of highlighted.keys()) {
          if (mesh.isDisposed()) { stale = true; break; }
        }
      }
    }
    if (stale) {
      clearHighlight();
      if (callout) {
        const names = CALLOUT_PARTS[callout];
        const targets = new Set<AbstractMesh>();
        for (const node of plane.getDescendants(false)) {
          if (!names.includes(node.name)) continue;
          if ('material' in node && typeof (node as AbstractMesh).isDisposed === 'function') {
            targets.add(node as AbstractMesh);
          }
          for (const child of node.getChildMeshes(false)) targets.add(child);
        }
        // Prefer GLB-named surfaces when present; fall back to box names (fin/tailplane).
        const exact = [...targets].filter((m) => m.name !== 'fin' && m.name !== 'tailplane');
        for (const mesh of exact.length ? exact : [...targets]) {
          highlighted.set(mesh, mesh.material);
          mesh.material = partGlowMat;
        }
        highlightedKind = callout;
      }
    }
    if (highlighted.size > 0) {
      const pulse = 0.45 + 0.5 * (0.5 + 0.5 * Math.sin(time * 5.2));
      partGlowMat.emissiveColor.set(pulse, 0.52 * pulse, 0.1 * pulse);
    }
  }

  let time = 0;

  function updateCallout(callout: PartCallout | null) {
    syncPartGlow(callout);
    const aircraft = look();
    if (!callout || !aircraft) {
      calloutArrows[0].setEnabled(false);
      calloutArrows[1].setEnabled(false);
      return;
    }
    const scale = Math.max(0.75, aircraft.span * 0.65);
    const bob = 0.025 * scale * (0.5 + 0.5 * Math.sin(time * 5.2));
    const clearance = 0.045 * scale;

    // When the exact aircraft part mesh(es) are highlighted, hover directly above their actual
    // world bounding box top so dihedral, wing thickness and surface deflection never clip them.
    if (highlighted.size > 0) {
      calloutRoot.position.set(0, 0, 0);
      calloutRoot.rotationQuaternion!.set(0, 0, 0, 1);
      let idx = 0;
      for (const mesh of highlighted.keys()) {
        if (idx >= calloutArrows.length || mesh.isDisposed()) break;
        const wm = mesh.computeWorldMatrix(true);
        const bi = mesh.getBoundingInfo();
        bi.update(wm);
        const bb = bi.boundingBox;
        const a = calloutArrows[idx++];
        a.position.set(bb.centerWorld.x, bb.maximumWorld.y + clearance + bob, bb.centerWorld.z);
        a.scaling.set(scale, scale, scale);
        a.setEnabled(true);
      }
      for (; idx < calloutArrows.length; idx++) calloutArrows[idx].setEnabled(false);
      return;
    }

    // Fallback when a model has no named mesh for this callout: place relative to the airframe.
    calloutRoot.position.copyFrom(plane.position);
    if (plane.rotationQuaternion) calloutRoot.rotationQuaternion!.copyFrom(plane.rotationQuaternion);
    const { span, length: l, wingY } = aircraft;

    const place = (idx: number, x: number, y: number, z: number) => {
      const a = calloutArrows[idx];
      a.position.set(x, y + bob, z);
      a.scaling.set(scale, scale, scale);
      a.setEnabled(true);
    };

    if (callout === 'rudder') {
      place(0, 0, 0.27 * scale, -0.46 * l);
      calloutArrows[1].setEnabled(false);
    } else if (callout === 'elevator') {
      place(0, -0.13 * span, 0.09 * scale, -0.50 * l);
      place(1, 0.13 * span, 0.09 * scale, -0.50 * l);
    } else if (callout === 'ailerons') {
      place(0, -0.35 * span, wingY + 0.16 * scale, -0.02 * l);
      place(1, 0.35 * span, wingY + 0.16 * scale, -0.02 * l);
    } else {
      place(0, 0, 0.15 * scale, 0.50 * l);
      calloutArrows[1].setEnabled(false);
    }
  }

  function update(markers: readonly TrainingMarker[], callout: PartCallout | null, dt: number) {
    time += dt;
    updateCallout(callout);
    let gi = 0, zi = 0, vi = 0, pi = 0, gsi = 0, oi = 0;

    for (let i = 0; i < markers.length; i++) {
      const m = markers[i];
      if (m.kind === 'gate' && gi < GATE_POOL) {
        const g = gates[gi++];
        const r = m.radius ?? 5;
        const pulse = m.state === 'active'
          ? 1 + 0.03 * Math.sin(time * 4.5)
          : m.state === 'passed' ? 1.1 : 1;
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
          const boxState = m.pointsState?.[k] ?? 'pending';
          mesh.position.set((a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5 + 0.1, (a[2] + b[2]) * 0.5);
          mesh.rotation.set(0, Math.atan2(b[0] - a[0], b[2] - a[2]), 0);
          mesh.material = boxState === 'passed' ? passedMat : boxState === 'missed' ? activeMat : pathMat;
          const wave = boxState === 'passed'
            ? 1.15
            : boxState === 'missed' ? 0.9 : 0.85 + 0.25 * Math.sin(time * 4 - k * 0.8);
          mesh.scaling.set(wave, 1, wave);
          mesh.setEnabled(true);
        }
      } else if (m.kind === 'guide' && m.points && m.points.length >= 2) {
        const passed = m.state === 'passed';
        const cMat = passed ? guideCorePassed : guideCoreActive;
        const hInMat = passed ? guideHazeInPassed : guideHazeInActive;
        const hOutMat = passed ? guideHazeOutPassed : guideHazeOutActive;
        const thickness = m.radius ?? 1;
        for (let k = 0; k < m.points.length - 1 && gsi < GUIDE_SEG_POOL; k++) {
          const a = m.points[k], b = m.points[k + 1];
          const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
          const len = Math.hypot(dx, dy, dz);
          if (len < 1e-3) continue;
          const seg = guideSegs[gsi++];
          seg.node.position.set((a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5, (a[2] + b[2]) * 0.5);
          scratchDir.set(dx / len, dy / len, dz / len);
          Quaternion.FromUnitVectorsToRef(Vector3.UpReadOnly, scratchDir, seg.node.rotationQuaternion!);
          const shimmer = 0.88 + 0.2 * Math.sin(time * 4.5 - k * 0.55);
          seg.node.scaling.set(thickness, len + 0.12, thickness);
          seg.core.material = cMat;
          seg.hazeIn.material = hInMat;
          seg.hazeIn.scaling.set(shimmer, 1, shimmer);
          seg.hazeOut.material = hOutMat;
          seg.hazeOut.scaling.set(shimmer, 1, shimmer);
          seg.node.setEnabled(true);
        }
      } else if (m.kind === 'orb' && oi < ORB_POOL) {
        const o = orbs[oi++];
        const r = m.radius ?? 1.5;
        const passed = m.state === 'passed';
        const pulse = 1 + 0.06 * Math.sin(time * 4.2);
        const hazePulse = 1 + 0.1 * Math.sin(time * 3.1 + 0.7);
        o.node.position.set(m.position[0], m.position[1], m.position[2]);
        o.node.scaling.set(r * pulse, r * pulse, r * pulse);
        o.core.material = passed ? orbCorePassed : orbCoreActive;
        o.sphere.material = passed ? orbShellPassed : orbShellActive;
        o.hazeIn.material = passed ? orbHazeInPassed : orbHazeInActive;
        o.hazeIn.scaling.set(hazePulse, hazePulse, hazePulse);
        o.hazeOut.material = passed ? orbHazeOutPassed : orbHazeOutActive;
        o.hazeOut.scaling.set(hazePulse, hazePulse, hazePulse);
        o.aura.material = passed ? orbAuraPassed : orbAuraActive;
        o.aura.scaling.set(hazePulse, hazePulse, 1);
        const haloScale = 0.92 + 0.35 * (m.progress ?? 0);
        o.halo.rotation.y = time * 1.6;
        o.halo.scaling.set(haloScale, haloScale, haloScale);
        o.halo.material = passed ? passedMat : nextMat;
        o.node.setEnabled(true);
      }
    }

    for (; gi < GATE_POOL; gi++) gates[gi].node.setEnabled(false);
    for (; zi < ZONE_POOL; zi++) zones[zi].node.setEnabled(false);
    for (; vi < VOLUME_POOL; vi++) volumes[vi].node.setEnabled(false);
    for (; pi < PATH_POOL; pi++) pathNodes[pi].setEnabled(false);
    for (; gsi < GUIDE_SEG_POOL; gsi++) guideSegs[gsi].node.setEnabled(false);
    for (; oi < ORB_POOL; oi++) orbs[oi].node.setEnabled(false);
  }

  return {
    update,
    clearHighlight,
    dispose() {
      clearHighlight();
      root.dispose(false, false);
      for (const m of materials) m.dispose();
      hazeTex.dispose();
    },
  };
}
