// 3D spatial visuals for Training mode (docs/TRAINING.md): gates, landing zones, hover
// volumes, continuous hazy glowing guide tubes, and layered glow pursuit orbs. Always rendered
// in 3D inside Babylon so flat screens and stereo WebXR headsets share the exact same world
// markers. Tessellation and glow layers scale cleanly with graphics quality (low/medium/high).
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
import type { Vec3 } from '@f-light/core/math';
import type { SceneryDetail } from '@f-light/core/settings';
import type { PartCallout, TrainingMarker } from '@f-light/core/training';
import { inFront } from './field';

const GATE_POOL = 8;
const ZONE_POOL = 4;
const VOLUME_POOL = 2;
const PATH_POOL = 24;
const GUIDE_POOL = 2;
const ORB_POOL = 1;

interface QualitySpec {
  gateTess: number;
  gateOuterHaze: boolean;
  zoneTess: number;
  guidePoints: number;
  guideTess: number;
  guideOuterHaze: boolean;
  orbSegs: number;
  orbHaloTess: number;
  orbOuterHaze: boolean;
}

const QUALITY: Record<SceneryDetail, QualitySpec> = {
  low: {
    gateTess: 28, gateOuterHaze: false, zoneTess: 28,
    guidePoints: 18, guideTess: 6, guideOuterHaze: false,
    orbSegs: 16, orbHaloTess: 28, orbOuterHaze: false,
  },
  medium: {
    gateTess: 44, gateOuterHaze: false, zoneTess: 44,
    guidePoints: 28, guideTess: 10, guideOuterHaze: true,
    orbSegs: 24, orbHaloTess: 44, orbOuterHaze: true,
  },
  high: {
    gateTess: 64, gateOuterHaze: true, zoneTess: 64,
    guidePoints: 40, guideTess: 16, guideOuterHaze: true,
    orbSegs: 32, orbHaloTess: 60, orbOuterHaze: true,
  },
};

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

/** Resamples a 3D polyline evenly by arc length into `out` (reusing Vector3s, zero allocations). */
function resamplePolyline(pts: readonly Vec3[], out: Vector3[]): boolean {
  const n = pts.length;
  if (n < 2) return false;
  let total = 0;
  for (let i = 1; i < n; i++) {
    total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]);
  }
  if (total < 1e-3) return false;
  const count = out.length;
  let seg = 0;
  let segStart = 0;
  let segLen = Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1], pts[1][2] - pts[0][2]);
  for (let i = 0; i < count; i++) {
    const target = (i / (count - 1)) * total;
    while (seg < n - 2 && segStart + segLen < target - 1e-6) {
      segStart += segLen;
      seg++;
      segLen = Math.hypot(
        pts[seg + 1][0] - pts[seg][0],
        pts[seg + 1][1] - pts[seg][1],
        pts[seg + 1][2] - pts[seg][2],
      );
    }
    const t = segLen > 1e-6 ? Math.min(1, Math.max(0, (target - segStart) / segLen)) : 0;
    const a = pts[seg], b = pts[seg + 1];
    out[i].set(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
  }
  return true;
}

function pointsSignature(pts: readonly Vec3[], radius: number): string {
  const a = pts[0], m = pts[pts.length >> 1], b = pts[pts.length - 1];
  return `${pts.length}|${radius.toFixed(2)}|${a[0].toFixed(2)},${a[1].toFixed(2)},${a[2].toFixed(2)}|`
    + `${m[0].toFixed(2)},${m[1].toFixed(2)},${m[2].toFixed(2)}|`
    + `${b[0].toFixed(2)},${b[1].toFixed(2)},${b[2].toFixed(2)}`;
}

export function createTrainingVisuals(
  scene: Scene,
  plane: TransformNode,
  look: () => AirplaneLook | undefined,
  quality: SceneryDetail = 'medium',
): TrainingVisuals {
  const q = QUALITY[quality];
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
    grad.addColorStop(0.28, 'rgba(255, 255, 255, 0.52)');
    grad.addColorStop(0.62, 'rgba(255, 255, 255, 0.14)');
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
  const nextMat = glow('trainNext', 0.44, 0.82, 1.0, 0.48);
  const passedMat = glow('trainPassed', 0.36, 0.9, 0.52);
  const warningMat = glow('trainWarn', 1.0, 0.3, 0.3);

  // Smooth luminous gate materials: bright core + translucent ring + hazy additive aura.
  const gateCoreActive = glow('trainGateCoreA', 1.0, 0.88, 0.68);
  const gateCoreNext = glow('trainGateCoreN', 0.72, 0.94, 1.0, 0.75);
  const gateCorePassed = glow('trainGateCoreP', 0.8, 1.0, 0.86);
  const gateCoreWarn = glow('trainGateCoreW', 1.0, 0.75, 0.75);
  const gateShellActive = glow('trainGateShellA', 1.0, 0.56, 0.18, 0.82);
  const gateShellNext = glow('trainGateShellN', 0.42, 0.82, 1.0, 0.45);
  const gateShellPassed = glow('trainGateShellP', 0.34, 0.92, 0.54, 0.85);
  const gateShellWarn = glow('trainGateShellW', 1.0, 0.3, 0.3, 0.82);
  const gateHazeInActive = additive('trainGateHazeInA', 1.0, 0.54, 0.16, 0.28);
  const gateHazeInNext = additive('trainGateHazeInN', 0.36, 0.8, 1.0, 0.16);
  const gateHazeInPassed = additive('trainGateHazeInP', 0.3, 0.94, 0.56, 0.32);
  const gateHazeInWarn = additive('trainGateHazeInW', 1.0, 0.26, 0.26, 0.3);
  const gateHazeOutActive = additive('trainGateHazeOutA', 1.0, 0.48, 0.12, 0.11);
  const gateHazeOutNext = additive('trainGateHazeOutN', 0.3, 0.76, 1.0, 0.07);
  const gateHazeOutPassed = additive('trainGateHazeOutP', 0.24, 0.9, 0.52, 0.13);
  const gateHazeOutWarn = additive('trainGateHazeOutW', 1.0, 0.22, 0.22, 0.12);

  const zoneActiveMat = glow('trainZoneActive', 1.0, 0.58, 0.2, 0.32, true);
  const zonePassedMat = glow('trainZonePassed', 0.36, 0.9, 0.52, 0.38, true);
  const volumeActiveMat = glow('trainVolActive', 0.3, 0.8, 1.0, 0.2);
  const volumePassedMat = glow('trainVolPassed', 0.36, 0.9, 0.52, 0.26);
  const pathMat = glow('trainPath', 0.45, 0.88, 1.0, 0.72, true);

  // Sleek hazy glowing 3D guide line materials (slim bright core + soft additive sheaths).
  const guideCoreActive = glow('trainGuideCoreA', 0.82, 0.97, 1.0, 0.92);
  const guideCorePassed = glow('trainGuideCoreP', 0.78, 1.0, 0.86, 0.92);
  const guideHazeInActive = additive('trainGuideHazeInA', 0.35, 0.86, 1.0, 0.3);
  const guideHazeInPassed = additive('trainGuideHazeInP', 0.32, 0.95, 0.58, 0.3);
  const guideHazeOutActive = additive('trainGuideHazeOutA', 0.24, 0.76, 1.0, 0.12);
  const guideHazeOutPassed = additive('trainGuideHazeOutP', 0.24, 0.9, 0.52, 0.12);

  // High-quality luminous orb materials (white-hot core + smooth shell + layered hazy glow).
  const orbCoreActive = glow('trainOrbCoreA', 1.0, 0.94, 0.78);
  const orbCorePassed = glow('trainOrbCoreP', 0.86, 1.0, 0.9);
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
    activeMat, nextMat, passedMat, warningMat,
    gateCoreActive, gateCoreNext, gateCorePassed, gateCoreWarn,
    gateShellActive, gateShellNext, gateShellPassed, gateShellWarn,
    gateHazeInActive, gateHazeInNext, gateHazeInPassed, gateHazeInWarn,
    gateHazeOutActive, gateHazeOutNext, gateHazeOutPassed, gateHazeOutWarn,
    zoneActiveMat, zonePassedMat, volumeActiveMat, volumePassedMat, pathMat,
    guideCoreActive, guideCorePassed, guideHazeInActive, guideHazeInPassed,
    guideHazeOutActive, guideHazeOutPassed,
    orbCoreActive, orbCorePassed, orbShellActive, orbShellPassed,
    orbHazeInActive, orbHazeInPassed, orbHazeOutActive, orbHazeOutPassed,
    orbAuraActive, orbAuraPassed, partGlowMat,
  ];

  const gateMats = (state: TrainingMarker['state']) => {
    if (state === 'passed') {
      return { core: gateCorePassed, shell: gateShellPassed, hazeIn: gateHazeInPassed, hazeOut: gateHazeOutPassed };
    }
    if (state === 'next') {
      return { core: gateCoreNext, shell: gateShellNext, hazeIn: gateHazeInNext, hazeOut: gateHazeOutNext };
    }
    if (state === 'warning') {
      return { core: gateCoreWarn, shell: gateShellWarn, hazeIn: gateHazeInWarn, hazeOut: gateHazeOutWarn };
    }
    return { core: gateCoreActive, shell: gateShellActive, hazeIn: gateHazeInActive, hazeOut: gateHazeOutActive };
  };

  // Gates: smooth quality-scaled glowing ring (slim bright core + translucent shell + hazy glow).
  const gates = Array.from({ length: GATE_POOL }, (_, i) => {
    const node = new TransformNode(`trainGate${i}`, scene);
    node.parent = root;
    const core = MeshBuilder.CreateTorus(`trainGateCore${i}`, {
      diameter: 2, thickness: 0.036, tessellation: q.gateTess,
    }, scene);
    core.rotation.x = Math.PI / 2;
    core.isPickable = false;
    core.parent = node;

    const shell = MeshBuilder.CreateTorus(`trainGateShell${i}`, {
      diameter: 2, thickness: 0.078, tessellation: q.gateTess,
    }, scene);
    shell.rotation.x = Math.PI / 2;
    shell.isPickable = false;
    shell.parent = node;

    const hazeIn = MeshBuilder.CreateTorus(`trainGateHazeIn${i}`, {
      diameter: 2, thickness: 0.2, tessellation: Math.max(24, q.gateTess - 12),
    }, scene);
    hazeIn.rotation.x = Math.PI / 2;
    hazeIn.isPickable = false;
    hazeIn.parent = node;

    let hazeOut: Mesh | null = null;
    if (q.gateOuterHaze) {
      hazeOut = MeshBuilder.CreateTorus(`trainGateHazeOut${i}`, {
        diameter: 2, thickness: 0.36, tessellation: Math.max(24, q.gateTess - 16),
      }, scene);
      hazeOut.rotation.x = Math.PI / 2;
      hazeOut.isPickable = false;
      hazeOut.parent = node;
    }

    node.setEnabled(false);
    return { node, core, shell, hazeIn, hazeOut };
  });

  // Ground zones: pooled circle disc + rectangle plane laid flat just above the ground.
  const zones = Array.from({ length: ZONE_POOL }, (_, i) => {
    const node = new TransformNode(`trainZone${i}`, scene);
    node.parent = root;
    const disc = MeshBuilder.CreateDisc(`trainZoneDisc${i}`, {
      radius: 1, tessellation: q.zoneTess, sideOrientation: Mesh.DOUBLESIDE,
    }, scene);
    disc.rotation.x = Math.PI / 2;
    disc.isPickable = false;
    disc.parent = node;

    const ring = MeshBuilder.CreateTorus(`trainZoneEdge${i}`, {
      diameter: 2, thickness: 0.06, tessellation: q.zoneTess,
    }, scene);
    ring.isPickable = false;
    ring.parent = node;

    const rect = MeshBuilder.CreatePlane(`trainZoneRect${i}`, {
      size: 1, sideOrientation: Mesh.DOUBLESIDE,
    }, scene);
    rect.rotation.x = Math.PI / 2;
    rect.isPickable = false;
    rect.parent = node;

    const border = Array.from({ length: 4 }, (_, b) => {
      const edge = MeshBuilder.CreateBox(`trainZoneBorder${i}_${b}`, { width: 1, height: 0.06, depth: 1 }, scene);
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
      diameter: 2, height: 1, tessellation: q.zoneTess, cap: Mesh.NO_CAP, sideOrientation: Mesh.DOUBLESIDE,
    }, scene);
    cyl.isPickable = false;
    cyl.parent = node;

    const base = MeshBuilder.CreateTorus(`trainVolBase${i}`, {
      diameter: 2, thickness: 0.055, tessellation: q.zoneTess,
    }, scene);
    base.position.y = -0.5;
    base.isPickable = false;
    base.parent = node;

    const fill = MeshBuilder.CreateTorus(`trainVolFill${i}`, {
      diameter: 1.94, thickness: 0.075, tessellation: q.zoneTess,
    }, scene);
    fill.isPickable = false;
    fill.parent = node;

    node.setEnabled(false);
    return { node, cyl, base, fill };
  });

  // Path markers: lightweight directional bars spaced along ground strip path points.
  const pathNodes = Array.from({ length: PATH_POOL }, (_, i) => {
    const mesh = MeshBuilder.CreateBox(`trainPath${i}`, { width: 1.4, height: 0.14, depth: 2.2 }, scene);
    mesh.material = pathMat;
    mesh.isPickable = false;
    mesh.parent = root;
    mesh.setEnabled(false);
    return mesh;
  });

  // Continuous smooth 3D guide tubes: slim glowing beam + soft additive haze sheaths.
  // Pre-allocated once and updated in-place via `instance` only when path points change.
  const guides = Array.from({ length: GUIDE_POOL }, (_, i) => {
    const node = new TransformNode(`trainGuide${i}`, scene);
    node.parent = root;
    const scratchPath = Array.from({ length: q.guidePoints }, (_, k) => new Vector3(0, 0, k));
    const core = MeshBuilder.CreateTube(`trainGuideCore${i}`, {
      path: scratchPath, radius: 0.028, tessellation: q.guideTess, updatable: true,
    }, scene);
    core.isPickable = false;
    core.parent = node;

    const hazeIn = MeshBuilder.CreateTube(`trainGuideHazeIn${i}`, {
      path: scratchPath, radius: 0.095, tessellation: q.guideTess, updatable: true,
    }, scene);
    hazeIn.isPickable = false;
    hazeIn.parent = node;

    let hazeOut: Mesh | null = null;
    if (q.guideOuterHaze) {
      hazeOut = MeshBuilder.CreateTube(`trainGuideHazeOut${i}`, {
        path: scratchPath, radius: 0.22, tessellation: Math.max(6, q.guideTess - 2), updatable: true,
      }, scene);
      hazeOut.isPickable = false;
      hazeOut.parent = node;
    }

    node.setEnabled(false);
    return { node, core, hazeIn, hazeOut, scratchPath, lastSig: '' };
  });

  // High-quality pursuit orb: luminous core, smooth shell, layered hazy glow shells, billboard aura, progress halo.
  const orbs = Array.from({ length: ORB_POOL }, (_, i) => {
    const node = new TransformNode(`trainOrb${i}`, scene);
    node.parent = root;
    const core = MeshBuilder.CreateSphere(`trainOrbCore${i}`, { diameter: 1.15, segments: q.orbSegs }, scene);
    core.isPickable = false;
    core.parent = node;
    const sphere = MeshBuilder.CreateSphere(`trainOrbSphere${i}`, { diameter: 1.85, segments: q.orbSegs }, scene);
    sphere.isPickable = false;
    sphere.parent = node;
    const hazeIn = MeshBuilder.CreateSphere(
      `trainOrbHazeIn${i}`, { diameter: 2.75, segments: Math.max(14, q.orbSegs - 4) }, scene,
    );
    hazeIn.isPickable = false;
    hazeIn.parent = node;
    let hazeOut: Mesh | null = null;
    if (q.orbOuterHaze) {
      hazeOut = MeshBuilder.CreateSphere(
        `trainOrbHazeOut${i}`, { diameter: 4.1, segments: Math.max(12, q.orbSegs - 8) }, scene,
      );
      hazeOut.isPickable = false;
      hazeOut.parent = node;
    }
    const aura = MeshBuilder.CreatePlane(`trainOrbAura${i}`, { size: 5.8 }, scene);
    aura.billboardMode = Mesh.BILLBOARDMODE_ALL;
    aura.isPickable = false;
    aura.parent = node;
    const halo = MeshBuilder.CreateTorus(
      `trainOrbHalo${i}`, { diameter: 3.0, thickness: 0.11, tessellation: q.orbHaloTess }, scene,
    );
    halo.rotation.x = Math.PI / 2;
    halo.isPickable = false;
    halo.parent = node;
    node.setEnabled(false);
    return { node, core, sphere, hazeIn, hazeOut, aura, halo };
  });

  // 3D aircraft part callout pointers + surface glow: tracks plane pose without parenting under
  // plane (so shadows and setAircraft cleanup never touch them). Works on flat screens and WebXR.
  const calloutRoot = new TransformNode('trainCalloutRoot', scene);
  calloutRoot.rotationQuaternion = new Quaternion();
  calloutRoot.parent = root;
  const calloutArrows = Array.from({ length: 2 }, (_, i) => {
    const node = new TransformNode(`trainCalloutArrow${i}`, scene);
    node.parent = calloutRoot;
    const tip = MeshBuilder.CreateCylinder(`trainCalloutTip${i}`, {
      diameterTop: 0.056, diameterBottom: 0, height: 0.06, tessellation: 14,
    }, scene);
    tip.position.y = 0.03;
    tip.material = activeMat;
    tip.isPickable = false;
    tip.parent = node;
    const shaft = MeshBuilder.CreateCylinder(`trainCalloutShaft${i}`, {
      diameter: 0.016, height: 0.055, tessellation: 14,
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
    let gi = 0, zi = 0, vi = 0, pi = 0, gui = 0, oi = 0;

    for (let i = 0; i < markers.length; i++) {
      const m = markers[i];
      if (m.kind === 'gate' && gi < GATE_POOL) {
        const g = gates[gi++];
        const r = m.radius ?? 5;
        const pulse = m.state === 'active'
          ? 1 + 0.025 * Math.sin(time * 4.2)
          : m.state === 'passed' ? 1.08 : 1;
        const mats = gateMats(m.state);
        g.node.position.set(m.position[0], m.position[1], m.position[2]);
        g.node.rotation.set(m.pitch ?? 0, m.heading ?? 0, 0);
        g.node.scaling.set(r * pulse, r * pulse, r * pulse);
        g.core.material = mats.core;
        g.shell.material = mats.shell;
        g.hazeIn.material = mats.hazeIn;
        if (g.hazeOut) g.hazeOut.material = mats.hazeOut;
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
          const t = 0.3;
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
          mesh.position.set((a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5 + 0.08, (a[2] + b[2]) * 0.5);
          mesh.rotation.set(0, Math.atan2(b[0] - a[0], b[2] - a[2]), 0);
          mesh.material = boxState === 'passed' ? passedMat : boxState === 'missed' ? activeMat : pathMat;
          const wave = boxState === 'passed'
            ? 1.12
            : boxState === 'missed' ? 0.9 : 0.88 + 0.2 * Math.sin(time * 4 - k * 0.8);
          mesh.scaling.set(wave, 1, wave);
          mesh.setEnabled(true);
        }
      } else if (m.kind === 'guide' && m.points && m.points.length >= 2 && gui < GUIDE_POOL) {
        const gd = guides[gui++];
        const scale = m.radius ?? 1;
        const sig = pointsSignature(m.points, scale);
        if (sig !== gd.lastSig) {
          if (!resamplePolyline(m.points, gd.scratchPath)) {
            gd.node.setEnabled(false);
            continue;
          }
          MeshBuilder.CreateTube('', { path: gd.scratchPath, radius: 0.028 * scale, instance: gd.core });
          gd.core.refreshBoundingInfo();
          MeshBuilder.CreateTube('', { path: gd.scratchPath, radius: 0.095 * scale, instance: gd.hazeIn });
          gd.hazeIn.refreshBoundingInfo();
          if (gd.hazeOut) {
            MeshBuilder.CreateTube('', { path: gd.scratchPath, radius: 0.22 * scale, instance: gd.hazeOut });
            gd.hazeOut.refreshBoundingInfo();
          }
          gd.lastSig = sig;
        }
        const passed = m.state === 'passed';
        gd.core.material = passed ? guideCorePassed : guideCoreActive;
        gd.hazeIn.material = passed ? guideHazeInPassed : guideHazeInActive;
        if (gd.hazeOut) gd.hazeOut.material = passed ? guideHazeOutPassed : guideHazeOutActive;
        gd.node.setEnabled(true);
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
        if (o.hazeOut) {
          o.hazeOut.material = passed ? orbHazeOutPassed : orbHazeOutActive;
          o.hazeOut.scaling.set(hazePulse, hazePulse, hazePulse);
        }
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
    for (; gui < GUIDE_POOL; gui++) guides[gui].node.setEnabled(false);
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
