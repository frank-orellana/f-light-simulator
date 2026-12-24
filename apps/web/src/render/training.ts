// 3D spatial visuals for Training mode (docs/TRAINING.md): static neon-tube gates, slim
// continuous neon guide lines, landing zones, hover volumes, and neon pursuit orbs. Always
// rendered in 3D inside Babylon so flat screens and stereo WebXR share the exact same world
// markers. Uses Fresnel white-hot-core neon materials + a whitelisted, main-camera-only
// GlowLayer (fixed texture size, disabled outside training) scaled by graphics quality.
import type { Camera } from '@babylonjs/core/Cameras/camera';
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
import { createNeon } from './neon';
import { createPartTag } from './partTag';

const GATE_POOL = 12;
const ZONE_POOL = 4;
const VOLUME_POOL = 2;
const PATH_POOL = 24;
const GUIDE_POOL = 2;
const ORB_POOL = 1;
/**
 * Where a part's label keeps still. Flat: its right edge and middle, from the screen's middle (1: the edge),
 * above the big message, and its height as a share of the screen's. VR: its right edge from the
 * seat, m, right of the big message, and its height, m (its words about 1.5°).
 */
const TAG_FLAT = { x: 0.95, y: 0.67, height: 0.05 };
const TAG_VR = { at: new Vector3(1.02, 0.02, 1.35), height: 0.08 };
/** Flat: how far in front of the camera, as a share of the way to the aircraft. */
const TAG_NEAR = 0.8;

interface QualitySpec {
  gateTess: number;
  zoneTess: number;
  guidePoints: number;
  guideTess: number;
  orbSegs: number;
  orbHaloTess: number;
}

const QUALITY: Record<SceneryDetail, QualitySpec> = {
  low: {
    gateTess: 32, zoneTess: 28,
    guidePoints: 18, guideTess: 8,
    orbSegs: 18, orbHaloTess: 32,
  },
  medium: {
    gateTess: 52, zoneTess: 44,
    guidePoints: 32, guideTess: 12,
    orbSegs: 28, orbHaloTess: 48,
  },
  high: {
    gateTess: 72, zoneTess: 64,
    guidePoints: 48, guideTess: 16,
    orbSegs: 36, orbHaloTess: 64,
  },
  ultra: {
    gateTess: 96, zoneTess: 96,
    guidePoints: 64, guideTess: 20,
    orbSegs: 48, orbHaloTess: 96,
  },
};

/** Model node/mesh names (GLB and box fallback) to glow for each PartCallout. */
const CALLOUT_PARTS: Record<PartCallout, readonly string[]> = {
  rudder: ['rudder', 'fin'],
  elevator: ['elevator', 'tailplane'],
  ailerons: ['aileron_L', 'aileron_R'],
  throttle: ['prop'],
};
/** The aircraft's parts a lesson may highlight, looked up by name. */
export const HIGHLIGHTED_PARTS = new Set(Object.values(CALLOUT_PARTS).flat());

export interface TrainingVisuals {
  /**
   * Updates all pooled 3D markers and optional aircraft control-surface glow/pointer. vr: the
   * bloom runs on the flat screen's camera only, so in VR the gates wear a halo instead. tag:
   * words on the callout's part, in place of its arrows ('': none); vrSeat: what the headset rides, in VR.
   */
  update(markers: readonly TrainingMarker[], callout: PartCallout | null, dt: number, tag?: string, vrSeat?: TransformNode | null): void;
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
  camera: Camera,
  quality: SceneryDetail = 'medium',
): TrainingVisuals {
  const q = QUALITY[quality];
  const root = new TransformNode('trainingVisuals', scene);

  // Real optical light bloom restricted strictly to whitelisted neon training meshes on the main camera.
  // Never runs on the radio PiP camera and disables itself completely when no training markers are shown.
  const kit = createNeon(scene, 'trainingNeon', camera, quality);
  const glowLayer = kit.glow;
  const addGlow = kit.addGlow;
  /** Unlit translucent/solid helper material for ground fills and callouts. */
  const flat = kit.flat;
  /** Real neon glass tube material (render/neon.ts), shared by every glowing training element. */
  const neon = kit.neon;

  // Fallback soft billboard aura for orbs only on `low` quality (when GlowLayer is disabled).
  let hazeTex: DynamicTexture | null = null;
  let orbAuraActive: StandardMaterial | null = null;
  let orbAuraPassed: StandardMaterial | null = null;
  if (!glowLayer) {
    hazeTex = new DynamicTexture('trainHazeTex', 128, scene, false);
    hazeTex.hasAlpha = true;
    const g = hazeTex.getContext();
    const grad = g.createRadialGradient(64, 64, 2, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.9)');
    grad.addColorStop(0.35, 'rgba(255, 255, 255, 0.42)');
    grad.addColorStop(0.7, 'rgba(255, 255, 255, 0.1)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    g.clearRect(0, 0, 128, 128);
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    hazeTex.update();
    const makeAura = (name: string, r: number, gC: number, b: number) => {
      const m = new StandardMaterial(name, scene);
      m.disableLighting = true;
      m.diffuseColor = Color3.Black();
      m.specularColor = Color3.Black();
      m.emissiveColor = new Color3(r, gC, b);
      m.emissiveTexture = hazeTex;
      m.opacityTexture = hazeTex;
      m.alpha = 0.78;
      m.alphaMode = Constants.ALPHA_ADD;
      m.disableDepthWrite = true;
      m.backFaceCulling = false;
      m.freeze();
      return m;
    };
    orbAuraActive = makeAura('trainOrbAuraA', 1.0, 0.6, 0.18);
    orbAuraPassed = makeAura('trainOrbAuraP', 0.34, 0.95, 0.56);
  }

  // Unified neon tube materials shared across all glowing training elements (gates, arches, guide, boxes, borders, orbs).
  const neonActive = neon('trainNeonActive', [0.95, 0.34, 0.04], [1.0, 0.58, 0.16]);
  const neonNext = neon('trainNeonNext', [0.08, 0.52, 0.98], [0.34, 0.8, 1.0], 0.82);
  const neonPassed = neon('trainNeonPassed', [0.08, 0.84, 0.34], [0.3, 0.95, 0.52]);
  const neonWarn = neon('trainNeonWarn', [0.95, 0.14, 0.14], [1.0, 0.4, 0.38]);
  const neonGuideActive = neon('trainNeonGuideA', [0.08, 0.62, 0.98], [0.32, 0.86, 1.0]);
  const neonGuidePassed = neon('trainNeonGuideP', [0.08, 0.86, 0.38], [0.32, 0.96, 0.56]);

  const activeMat = flat('trainActive', 1.0, 0.56, 0.18);
  const zoneActiveMat = flat('trainZoneActive', 1.0, 0.56, 0.18, 0.24, true);
  const zoneNextMat = flat('trainZoneNext', 0.24, 0.76, 1.0, 0.16, true);
  const zonePassedMat = flat('trainZonePassed', 0.28, 0.92, 0.52, 0.3, true);
  const volumeActiveMat = flat('trainVolActive', 0.28, 0.8, 1.0, 0.16);
  const volumeNextMat = flat('trainVolNext', 0.28, 0.8, 1.0, 0.1);
  const volumePassedMat = flat('trainVolPassed', 0.3, 0.92, 0.52, 0.24);
  const pathMat = flat('trainPath', 0.42, 0.88, 1.0, 0.72, true);

  // Warm pulsing highlight for focused aircraft control surfaces (kept lit so deflection shading stays clear).
  const partGlowMat = new StandardMaterial('trainPartGlow', scene);
  partGlowMat.diffuseColor = new Color3(1.0, 0.62, 0.16);
  partGlowMat.specularColor = Color3.Black();
  partGlowMat.emissiveColor = new Color3(0.75, 0.38, 0.06);

  // The kit disposes its own neon and flat materials; these are the rest.
  const materials: Material[] = [
    partGlowMat,
    ...(orbAuraActive ? [orbAuraActive] : []),
    ...(orbAuraPassed ? [orbAuraPassed] : []),
  ];

  // Gates: the one to fly through green, the others grey (Frank, 2026-12-21), a problem red.
  const neonGate = neon('trainNeonGate', [0.06, 0.82, 0.3], [0.45, 1.0, 0.6]);
  const neonGateIdle = neon('trainNeonGateIdle', [0.3, 0.33, 0.38], [0.62, 0.65, 0.7], 0.7);
  const gateMat = (state: TrainingMarker['state']) =>
    state === 'active' ? neonGate : state === 'warning' ? neonWarn : neonGateIdle;
  /** The halo round a gate where nothing blooms (VR, Low): soft, added to what is behind. */
  const halo = (id: string, r: number, g: number, b: number, alpha: number) => {
    const m = new StandardMaterial(id, scene);
    m.disableLighting = true;
    m.diffuseColor = Color3.Black();
    m.specularColor = Color3.Black();
    m.emissiveColor = new Color3(r, g, b);
    m.alpha = alpha;
    m.alphaMode = Constants.ALPHA_ADD;
    m.backFaceCulling = false;
    m.disableDepthWrite = true;
    m.freeze();
    materials.push(m);
    return m;
  };
  const haloGate = halo('trainHaloGate', 0.2, 1.0, 0.45, 0.32);
  const haloIdle = halo('trainHaloIdle', 0.5, 0.52, 0.56, 0.12);
  const haloWarn = halo('trainHaloWarn', 1.0, 0.25, 0.2, 0.3);

  const neonStateMat = (state: TrainingMarker['state']) =>
    state === 'passed' ? neonPassed : state === 'next' ? neonNext : state === 'warning' ? neonWarn : neonActive;

  // Semicircle path for ground-standing neon arch gates (zero geometry below ground = zero underground glow).
  const archSteps = Math.max(20, Math.round(q.gateTess / 2));
  const archPath = Array.from({ length: archSteps + 1 }, (_, k) => {
    const a = (k / archSteps) * Math.PI;
    return new Vector3(-Math.cos(a), Math.max(0.015, Math.sin(a)), 0);
  });

  // Static neon-tube gates: full ring for sky gates + standing arch for ground gates, glowing via GlowLayer.
  const gates = Array.from({ length: GATE_POOL }, (_, i) => {
    const node = new TransformNode(`trainGate${i}`, scene);
    node.parent = root;
    const ring = addGlow(MeshBuilder.CreateTorus(`trainGateRing${i}`, {
      diameter: 2, thickness: 0.044, tessellation: q.gateTess,
    }, scene));
    ring.rotation.x = Math.PI / 2;
    ring.isPickable = false;
    ring.parent = node;

    const arch = addGlow(MeshBuilder.CreateTube(`trainGateArch${i}`, {
      path: archPath, radius: 0.022, tessellation: Math.max(10, q.guideTess),
    }, scene));
    arch.isPickable = false;
    arch.parent = node;

    const ringHalo = MeshBuilder.CreateTorus(`trainGateRingHalo${i}`, { diameter: 2, thickness: 0.2, tessellation: q.gateTess }, scene);
    ringHalo.rotation.x = Math.PI / 2;
    const archHalo = MeshBuilder.CreateTube(`trainGateArchHalo${i}`, { path: archPath, radius: 0.1, tessellation: Math.max(10, q.guideTess) }, scene);
    for (const h of [ringHalo, archHalo]) {
      h.isPickable = false;
      h.parent = node;
      h.setEnabled(false);
    }

    node.setEnabled(false);
    return { node, ring, arch, ringHalo, archHalo };
  });

  // Ground zones: translucent floor tint + crisp static neon-tube border.
  const zones = Array.from({ length: ZONE_POOL }, (_, i) => {
    const node = new TransformNode(`trainZone${i}`, scene);
    node.parent = root;
    const disc = MeshBuilder.CreateDisc(`trainZoneDisc${i}`, {
      radius: 1, tessellation: q.zoneTess, sideOrientation: Mesh.DOUBLESIDE,
    }, scene);
    disc.rotation.x = Math.PI / 2;
    disc.isPickable = false;
    disc.parent = node;

    const ring = addGlow(MeshBuilder.CreateTorus(`trainZoneEdge${i}`, {
      diameter: 2, thickness: 0.042, tessellation: q.zoneTess,
    }, scene));
    ring.isPickable = false;
    ring.parent = node;

    const rect = MeshBuilder.CreatePlane(`trainZoneRect${i}`, {
      size: 1, sideOrientation: Mesh.DOUBLESIDE,
    }, scene);
    rect.rotation.x = Math.PI / 2;
    rect.isPickable = false;
    rect.parent = node;

    const border = Array.from({ length: 4 }, (_, b) => {
      const edge = addGlow(MeshBuilder.CreateCylinder(`trainZoneBorder${i}_${b}`, {
        diameter: 0.14, height: 1, tessellation: 10,
      }, scene));
      edge.rotation.z = b < 2 ? Math.PI / 2 : 0;
      edge.rotation.x = b >= 2 ? Math.PI / 2 : 0;
      edge.isPickable = false;
      edge.parent = node;
      return edge;
    });

    node.setEnabled(false);
    return { node, disc, ring, rect, border };
  });

  // Hover volumes: subtle translucent cylinder + neon base ring + rising neon progress ring.
  const volumes = Array.from({ length: VOLUME_POOL }, (_, i) => {
    const node = new TransformNode(`trainVol${i}`, scene);
    node.parent = root;
    const cyl = MeshBuilder.CreateCylinder(`trainVolCyl${i}`, {
      diameter: 2, height: 1, tessellation: q.zoneTess, cap: Mesh.NO_CAP, sideOrientation: Mesh.DOUBLESIDE,
    }, scene);
    cyl.isPickable = false;
    cyl.parent = node;

    const base = addGlow(MeshBuilder.CreateTorus(`trainVolBase${i}`, {
      diameter: 2, thickness: 0.045, tessellation: q.zoneTess,
    }, scene));
    base.position.y = -0.5;
    base.isPickable = false;
    base.parent = node;

    const fill = addGlow(MeshBuilder.CreateTorus(`trainVolFill${i}`, {
      diameter: 1.94, thickness: 0.055, tessellation: q.zoneTess,
    }, scene));
    fill.isPickable = false;
    fill.parent = node;

    node.setEnabled(false);
    return { node, cyl, base, fill };
  });

  // Ground path markers (taxi strip boxes): slim neon bars turning green when hit, orange when missed.
  const pathNodes = Array.from({ length: PATH_POOL }, (_, i) => {
    const mesh = addGlow(MeshBuilder.CreateBox(`trainPath${i}`, { width: 1.2, height: 0.08, depth: 2.0 }, scene));
    mesh.material = pathMat;
    mesh.isPickable = false;
    mesh.parent = root;
    mesh.setEnabled(false);
    return mesh;
  });

  // Slim continuous neon-tube 3D guide line (radius 0.014 m ≈ 2.8 cm diameter, 1 draw call per path).
  const guides = Array.from({ length: GUIDE_POOL }, (_, i) => {
    const scratchPath = Array.from({ length: q.guidePoints }, (_, k) => new Vector3(0, 0, k));
    const tube = addGlow(MeshBuilder.CreateTube(`trainGuideTube${i}`, {
      path: scratchPath, radius: 0.014, tessellation: q.guideTess, updatable: true,
    }, scene));
    tube.isPickable = false;
    tube.parent = root;
    tube.setEnabled(false);
    return { tube, scratchPath, lastSig: '' };
  });

  // Neon pursuit orb: smooth white-hot Fresnel sphere + crisp neon progress ring (+ billboard aura on low).
  const orbs = Array.from({ length: ORB_POOL }, (_, i) => {
    const node = new TransformNode(`trainOrb${i}`, scene);
    node.parent = root;
    const sphere = addGlow(MeshBuilder.CreateSphere(`trainOrbSphere${i}`, { diameter: 1.8, segments: q.orbSegs }, scene));
    sphere.isPickable = false;
    sphere.parent = node;
    const halo = addGlow(MeshBuilder.CreateTorus(
      `trainOrbHalo${i}`, { diameter: 2.8, thickness: 0.075, tessellation: q.orbHaloTess }, scene,
    ));
    halo.rotation.x = Math.PI / 2;
    halo.isPickable = false;
    halo.parent = node;
    let aura: Mesh | null = null;
    if (!glowLayer) {
      aura = MeshBuilder.CreatePlane(`trainOrbAura${i}`, { size: 5.0 }, scene);
      aura.billboardMode = Mesh.BILLBOARDMODE_ALL;
      aura.isPickable = false;
      aura.parent = node;
    }
    node.setEnabled(false);
    return { node, sphere, halo, aura };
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

  const tagLabel = createPartTag(scene, root, calloutArrows.length);
  const tagPoints: Vector3[] = [];
  const halves = [new Vector3(), new Vector3()];

  const highlighted = new Map<AbstractMesh, Material | null>();
  let highlightedKind: PartCallout | null = null;

  function clearHighlight() {
    for (const [mesh, original] of highlighted) {
      if (!mesh.isDisposed()) mesh.material = original;
    }
    highlighted.clear();
    highlightedKind = null;
  }

  /** Seconds between looks for a part the aircraft does not have so far: its model may still load. */
  const SEEK_EVERY = 0.5;
  let soughtAt = 0;
  function syncPartGlow(callout: PartCallout | null) {
    let stale = callout !== highlightedKind;
    if (!stale && callout) {
      if (highlighted.size === 0) stale = time - soughtAt >= SEEK_EVERY; // no such part, or not loaded yet
      else {
        for (const mesh of highlighted.keys()) {
          if (mesh.isDisposed()) { stale = true; break; }
        }
      }
    }
    if (stale) {
      soughtAt = time;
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

  const tagAt = new Vector3(), tagTurn = new Quaternion();
  /** The words where they keep still, a line to each glowing part. */
  function updateTag(text: string, vrSeat: TransformNode | null) {
    tagPoints.length = 0;
    if (text) {
      for (const mesh of highlighted.keys()) {
        if (tagPoints.length >= calloutArrows.length) break;
        const info = mesh.getBoundingInfo();
        info.update(mesh.computeWorldMatrix(true));
        tagPoints.push(info.boundingBox.centerWorld);
      }
      // One part across the tail, the elevator: a line to each half, its middle is behind the fin.
      if (highlightedKind === 'elevator' && tagPoints.length === 1) {
        const [mesh] = highlighted.keys();
        const middle = tagPoints[0], reach = mesh.getBoundingInfo().boundingSphere.radiusWorld * 0.55;
        plane.getDirectionToRef(Vector3.RightReadOnly, halves[0]);
        halves[0].scaleInPlace(reach);
        middle.subtractToRef(halves[0], halves[1]);
        halves[0].addInPlace(middle);
        tagPoints.length = 0;
        tagPoints.push(...halves);
      }
      if (!tagPoints.length) tagPoints.push(plane.position); // a model without that part
    }
    let height = TAG_VR.height;
    if (text && vrSeat) {
      // Fixed to the seat, not the head: it stays put as the head turns, facing the seat.
      Vector3.TransformCoordinatesToRef(TAG_VR.at, vrSeat.computeWorldMatrix(true), tagAt);
      Quaternion.RotationYawPitchRollToRef(Math.atan2(TAG_VR.at.x, TAG_VR.at.z), 0, 0, tagTurn);
      vrSeat.rotationQuaternion?.multiplyToRef(tagTurn, tagTurn);
    } else if (text) {
      camera.getViewMatrix(true); // where the camera is this frame
      const world = camera.getWorldMatrix();
      const far = TAG_NEAR * Vector3.Distance(camera.globalPosition, plane.position);
      const half = far * Math.tan(camera.fov / 2); // of the screen's height, there
      tagAt.set(TAG_FLAT.x * half * scene.getEngine().getAspectRatio(camera), TAG_FLAT.y * half, far);
      Vector3.TransformCoordinatesToRef(tagAt, world, tagAt);
      Quaternion.FromRotationMatrixToRef(world.getRotationMatrix(), tagTurn);
      height = TAG_FLAT.height * 2 * half;
    }
    tagLabel.update(text, tagPoints, tagAt, tagTurn, height);
  }

  function updateCallout(callout: PartCallout | null, tag: string, vrSeat: TransformNode | null) {
    syncPartGlow(callout);
    updateTag(tag, vrSeat);
    const aircraft = look();
    if (!callout || !aircraft || tag) {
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

  function update(markers: readonly TrainingMarker[], callout: PartCallout | null, dt: number, tag = '', vrSeat: TransformNode | null = null) {
    const haloed = !!vrSeat || !glowLayer;
    time += dt;
    updateCallout(callout, tag, vrSeat);
    let gi = 0, zi = 0, vi = 0, pi = 0, gui = 0, oi = 0;

    for (let i = 0; i < markers.length; i++) {
      const m = markers[i];
      if (m.kind === 'gate' && gi < GATE_POOL) {
        // Static neon tube: standing arch on the ground (no underground glow) or full ring in the sky.
        const g = gates[gi++];
        const r = m.radius ?? 5;
        const mat = gateMat(m.state);
        const isArch = !!m.arch;
        g.node.position.set(m.position[0], isArch ? (m.groundY ?? 0) : m.position[1], m.position[2]);
        g.node.rotation.set(isArch ? 0 : (m.pitch ?? 0), m.heading ?? 0, 0);
        g.node.scaling.set(r, r, r);
        g.ring.setEnabled(!isArch);
        g.arch.setEnabled(isArch);
        g.ring.material = mat;
        g.arch.material = mat;
        const hm = m.state === 'active' ? haloGate : m.state === 'warning' ? haloWarn : haloIdle;
        g.ringHalo.setEnabled(haloed && !isArch);
        g.archHalo.setEnabled(haloed && isArch);
        g.ringHalo.material = hm;
        g.archHalo.material = hm;
        g.node.setEnabled(true);
      } else if (m.kind === 'zone' && zi < ZONE_POOL) {
        const z = zones[zi++];
        const isRect = m.shape === 'rect';
        const passed = m.state === 'passed';
        const isNext = m.state === 'next';
        const edgeMat = neonStateMat(m.state);
        const floorMat = passed ? zonePassedMat : isNext ? zoneNextMat : zoneActiveMat;
        z.node.position.set(m.position[0], m.position[1] + 0.06, m.position[2]);
        z.node.rotation.set(0, m.heading ?? 0, 0);
        z.disc.setEnabled(!isRect);
        z.ring.setEnabled(!isRect);
        z.rect.setEnabled(isRect);
        for (const edge of z.border) edge.setEnabled(isRect);
        if (isRect) {
          const sx = m.size?.[0] ?? 10;
          const sz = m.size?.[2] ?? 20;
          z.rect.scaling.set(sx, sz, 1);
          z.rect.material = floorMat;
          z.border[0].position.set(0, 0.06, sz / 2);
          z.border[0].scaling.set(1, sx, 1);
          z.border[1].position.set(0, 0.06, -sz / 2);
          z.border[1].scaling.set(1, sx, 1);
          z.border[2].position.set(-sx / 2, 0.06, 0);
          z.border[2].scaling.set(1, sz, 1);
          z.border[3].position.set(sx / 2, 0.06, 0);
          z.border[3].scaling.set(1, sz, 1);
          for (const edge of z.border) edge.material = edgeMat;
        } else {
          const r = m.radius ?? m.size?.[0] ?? 5;
          z.disc.scaling.set(r, r, 1);
          z.ring.scaling.set(r, 1, r);
          z.disc.material = floorMat;
          z.ring.material = edgeMat;
        }
        z.node.setEnabled(true);
      } else if (m.kind === 'volume' && vi < VOLUME_POOL) {
        const v = volumes[vi++];
        const r = m.radius ?? 4;
        const h = Math.max(0.5, m.size?.[1] ?? 2);
        const passed = m.state === 'passed';
        const isNext = m.state === 'next';
        v.node.position.set(m.position[0], m.position[1], m.position[2]);
        v.node.scaling.set(r, h, r);
        v.cyl.material = passed ? volumePassedMat : isNext ? volumeNextMat : volumeActiveMat;
        v.base.material = neonStateMat(m.state);
        v.fill.material = neonPassed;
        v.fill.position.y = -0.5 + (m.progress ?? 0);
        v.fill.setEnabled((m.progress ?? 0) > 0.01);
        v.node.setEnabled(true);
      } else if (m.kind === 'path' && m.points && m.points.length >= 2) {
        for (let k = 0; k < m.points.length - 1 && pi < PATH_POOL; k++) {
          const a = m.points[k], b = m.points[k + 1];
          const mesh = pathNodes[pi++];
          const boxState = m.pointsState?.[k] ?? 'pending';
          mesh.position.set((a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5 + 0.06, (a[2] + b[2]) * 0.5);
          mesh.rotation.set(0, Math.atan2(b[0] - a[0], b[2] - a[2]), 0);
          mesh.material = boxState === 'passed' ? neonPassed : boxState === 'missed' ? neonActive : neonGuideActive;
          mesh.setEnabled(true);
        }
      } else if (m.kind === 'guide' && m.points && m.points.length >= 2 && gui < GUIDE_POOL) {
        const gd = guides[gui++];
        const scale = m.radius ?? 1;
        const sig = pointsSignature(m.points, scale);
        if (sig !== gd.lastSig) {
          if (!resamplePolyline(m.points, gd.scratchPath)) {
            gd.tube.setEnabled(false);
            continue;
          }
          MeshBuilder.CreateTube('', { path: gd.scratchPath, radius: 0.014 * scale, instance: gd.tube });
          gd.tube.refreshBoundingInfo();
          gd.lastSig = sig;
        }
        gd.tube.material = m.state === 'passed' ? neonGuidePassed : neonGuideActive;
        gd.tube.setEnabled(true);
      } else if (m.kind === 'orb' && oi < ORB_POOL) {
        const o = orbs[oi++];
        const r = m.radius ?? 1.5;
        const passed = m.state === 'passed';
        o.node.position.set(m.position[0], m.position[1], m.position[2]);
        o.node.scaling.set(r, r, r);
        o.sphere.material = passed ? neonPassed : neonActive;
        const haloScale = 0.92 + 0.32 * (m.progress ?? 0);
        o.halo.rotation.y = time * 1.4;
        o.halo.scaling.set(haloScale, haloScale, haloScale);
        o.halo.material = passed ? neonPassed : neonNext;
        if (o.aura) o.aura.material = passed ? orbAuraPassed : orbAuraActive;
        o.node.setEnabled(true);
      }
    }

    // Before the loops below run the counts to their ends: glowing costs a pass and its blurs.
    kit.setGlowing(!!callout || gi + zi + vi + pi + gui + oi > 0);
    for (; gi < GATE_POOL; gi++) gates[gi].node.setEnabled(false);
    for (; zi < ZONE_POOL; zi++) zones[zi].node.setEnabled(false);
    for (; vi < VOLUME_POOL; vi++) volumes[vi].node.setEnabled(false);
    for (; pi < PATH_POOL; pi++) pathNodes[pi].setEnabled(false);
    for (; gui < GUIDE_POOL; gui++) guides[gui].tube.setEnabled(false);
    for (; oi < ORB_POOL; oi++) orbs[oi].node.setEnabled(false);
  }

  return {
    update,
    clearHighlight,
    dispose() {
      clearHighlight();
      tagLabel.dispose();
      kit.dispose();
      root.dispose(false, false);
      for (const m of materials) m.dispose();
      hazeTex?.dispose();
    },
  };
}
