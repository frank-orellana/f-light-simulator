// A mission's next objective in 3D (docs/todo/aircraft.md, Mission mode): its zone as a ring on
// the ground with a see-through column over it (a spot's, not a wide field's) and a beam to find it from afar (a hiker in a
// rescue's, a parcel where one is picked up), a gate as its frame, and a pursuit's target as a
// small orange aircraft where the runner says it is, banked into its turns, in a bubble of the pursuit's radius that
// turns green while the pilot is inside it. Built once per objective, moved per frame; unlit
// and out of the fog, as guidance should be. The figures of an air show have no place: the
// mission's HUD shows them.
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { Gate } from '@f-light/core/gates';
import type { Vec3 } from '@f-light/core/math';
import type { MissionObjective, MissionZone } from '@f-light/core/mission/mission';
import type { MissionSnapshot } from '@f-light/core/mission/runner';
import { lightBeam, lightPillar, part, pillarMaterials, unlit, type PillarMaterials } from './lightPillar';

export interface MissionMarkers {
  /** The scene they are drawn in: a new renderer's needs new markers. */
  readonly scene: Scene;
  /** Draws the run's next objective (null, or a run that is over: none); aircraft: where the pilot is. */
  update(snapshot: MissionSnapshot | null, aircraft: Vec3): void;
  dispose(): void;
}

/** Wider zones are fields to land in, not spots: a ring without a column. */
const SPOT = 60;
/** A target this many times its pursuit radius / 10 m across 2 m: big enough to see, at most 4×. */
const targetScale = (radius: number) => Math.min(4, Math.max(1, radius / 10));

type Tint = 'zone' | 'landing' | 'cargo' | 'gate';
const TINTS: Record<Tint, string> = { zone: '#36c8ff', landing: '#3fd17a', cargo: '#ffc23d', gate: '#ff8a3d' };
const TARGET = '#ff6a1a', NEAR = '#3fd17a', FAR = '#ff6a1a';

export function createMissionMarkers(scene: Scene): MissionMarkers {
  const mats = Object.fromEntries((Object.keys(TINTS) as Tint[]).map((k) => [k, pillarMaterials(scene, `mission_${k}`, TINTS[k])])) as Record<Tint, PillarMaterials>;
  const body = unlit(scene, 'missionTarget', TARGET);
  const white = unlit(scene, 'missionWhite', '#f4f7fa');
  const bubbleMat = unlit(scene, 'missionBubble', FAR, 0.08);
  const nearColour = Color3.FromHexString(NEAR), farColour = Color3.FromHexString(FAR);
  const materials = [...Object.values(mats).flatMap((m) => Object.values(m) as StandardMaterial[]), body, white, bubbleMat];

  let shown: MissionObjective | null = null;
  let root: TransformNode | null = null;
  let pulse: Mesh[] = []; // beacons that breathe
  /** Beams, hidden once the pilot is this near (m, across the ground), not to fly in one. */
  let beams: { mesh: Mesh; x: number; z: number; near: number }[] = [];
  let target: { node: TransformNode; radius: number } | null = null;

  /** Keeps a beam, to hide it near. */
  function beam(mesh: Mesh, reach: number) {
    beams.push({ mesh, x: mesh.position.x, z: mesh.position.z, near: reach + 40 });
  }

  function zone(z: MissionZone, tint: Tint, what: 'hiker' | 'parcel' | null, parent: TransformNode) {
    const [x, y, zz] = z.center;
    const r = z.radius;
    beam(lightPillar(z.center, r, mats[tint], parent, r <= SPOT ? z.above : 0), r);
    if (what === 'hiker') {
      // Someone standing, waiting: a body and a head.
      const person = part(MeshBuilder.CreateCylinder('missionHiker', { height: 1.3, diameter: 0.5, tessellation: 12 }, scene), body, parent);
      person.position.set(x, y + 0.65, zz);
      const head = part(MeshBuilder.CreateSphere('missionHikerHead', { diameter: 0.4, segments: 8 }, scene), white, parent);
      head.position.set(x, y + 1.5, zz);
    } else if (what === 'parcel') {
      const crate = part(MeshBuilder.CreateBox('missionParcel', { size: 1 }, scene), mats.cargo.solid, parent);
      crate.position.set(x, y + 0.5, zz);
    }
  }

  /** A gate as its frame: a ring, a pole, a bar, or the sides and top (and bottom, when off the ground) of the others. */
  function gate(g: Gate, parent: TransformNode) {
    const node = new TransformNode('missionGate', scene);
    node.parent = parent;
    node.position.set(...g.position);
    node.rotation.set(-(g.pitch ?? 0), g.heading, -(g.roll ?? 0));
    const w = g.width, h = g.height;
    const radius = Math.max(0.12, 0.012 * Math.max(w, h));
    if (g.kind === 'ring') {
      const ring = part(MeshBuilder.CreateTorus('missionGateRing', { diameter: w, thickness: 2 * radius, tessellation: 64 }, scene), mats.gate.solid, node);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = w / 2;
    } else if (g.kind === 'pole') {
      const pole = part(MeshBuilder.CreateCylinder('missionGatePole', { height: h, diameter: 2 * radius, tessellation: 12 }, scene), mats.gate.solid, node);
      pole.position.y = h / 2;
    } else if (g.kind === 'bar') {
      const bar = part(MeshBuilder.CreateCylinder('missionGateBar', { height: w, diameter: 2 * radius, tessellation: 12 }, scene), mats.gate.solid, node);
      bar.rotation.z = Math.PI / 2;
      bar.position.y = h;
    } else {
      const path = [new Vector3(-w / 2, 0, 0), new Vector3(-w / 2, h, 0), new Vector3(w / 2, h, 0), new Vector3(w / 2, 0, 0)];
      if (g.position[1] > 0.5) path.push(path[0].clone());
      part(MeshBuilder.CreateTube('missionGateFrame', { path, radius, tessellation: 10, cap: Mesh.CAP_ALL }, scene), mats.gate.solid, node);
    }
    beam(lightBeam([g.position[0], g.position[1] + Math.max(h, g.kind === 'ring' ? w : 0), g.position[2]], 0.4, mats.gate.beam, parent), w / 2);
  }

  /** A small airplane, 2 m across before scaling, nose along +z. */
  function aircraft(radius: number, parent: TransformNode) {
    const node = new TransformNode('missionTarget', scene);
    node.parent = parent;
    const shape = new TransformNode('missionTargetShape', scene);
    shape.parent = node;
    const s = targetScale(radius);
    shape.scaling.set(s, s, s);
    const box = (w: number, h: number, d: number, at: Vec3, mat = body) => {
      const b = part(MeshBuilder.CreateBox('missionTargetPart', { width: w, height: h, depth: d }, scene), mat, shape);
      b.position.set(...at);
    };
    box(0.22, 0.22, 1.6, [0, 0, 0]); // fuselage
    box(2, 0.05, 0.32, [0, 0.08, 0.15]); // wing
    box(0.7, 0.04, 0.2, [0, 0.05, -0.7]); // tailplane
    box(0.04, 0.32, 0.22, [0, 0.2, -0.7]); // fin
    box(0.18, 0.18, 0.06, [0, 0, 0.82], white); // spinner
    const light = part(MeshBuilder.CreateSphere('missionTargetBeacon', { diameter: 0.35, segments: 8 }, scene), white, shape);
    light.position.y = 0.45;
    pulse.push(light);
    part(MeshBuilder.CreateSphere('missionTargetBubble', { diameter: 2 * radius, segments: 24, sideOrientation: Mesh.DOUBLESIDE }, scene), bubbleMat, node);
    target = { node, radius };
  }

  function clear() {
    root?.dispose(false, false); // the materials are shared, kept till dispose
    root = null;
    shown = null;
    target = null;
    pulse = [];
    beams = [];
  }

  function build(o: MissionObjective) {
    clear();
    shown = o;
    root = new TransformNode('missionMarkers', scene);
    const t = o.trigger;
    const tint: Tint = o.cargo ? 'cargo' : t.kind === 'landing' ? 'landing' : 'zone';
    if (t.kind === 'zone') zone(t.zone, tint, t.maxSpeed !== undefined ? 'hiker' : o.cargo === 'load' ? 'parcel' : null, root);
    else if (t.kind === 'landing' && t.zone) zone(t.zone, tint, o.cargo === 'load' ? 'parcel' : null, root);
    else if (t.kind === 'gate') gate(t.gate, root);
    else if (t.kind === 'pursuit') aircraft(t.radius, root);
  }

  return {
    scene,
    update(snapshot, at) {
      if (!snapshot || snapshot.phase !== 'flying' || !snapshot.next) {
        if (shown) clear();
        return;
      }
      if (snapshot.next !== shown) build(snapshot.next);
      const k = 1 + 0.25 * Math.sin(snapshot.time * 5);
      for (const m of pulse) m.scaling.set(k, k, k);
      for (const b of beams) b.mesh.isVisible = Math.hypot(at[0] - b.x, at[2] - b.z) > b.near;
      const where = snapshot.target;
      if (target && where) {
        const [x, y, z] = where.position;
        target.node.position.set(x, y, z);
        target.node.rotation.set(-where.climb, where.heading, -where.bank);
        const inside = Math.hypot(at[0] - x, at[1] - y, at[2] - z) <= target.radius;
        bubbleMat.emissiveColor.copyFrom(inside ? nearColour : farColour);
      }
    },
    dispose() {
      clear();
      for (const m of materials) m.dispose();
    },
  };
}
