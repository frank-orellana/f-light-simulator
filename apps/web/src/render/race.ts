// Race gates in 3D (docs/RACING.md, "Look"): built once per track, never per frame. Each
// gate is a dark frame body with neon edges coloured by its state (next, after, passed,
// missed, waiting), with glowing glass across where to fly through while it is one of the next
// two; its course number floating above it, start pads on the ground, and a
// neon guide through the course. Shares the neon materials and glow with training
// (render/neon.ts).
import type { Camera } from '@babylonjs/core/Cameras/camera';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { FLOATING, gateAxes, gateBeam, gateMiddle, gateRegion, POLE_THICKNESS, type Gate } from '@f-light/core/gates';
import type { Vec3 } from '@f-light/core/math';
import { countedSteps, type GuideMode, type RaceTrack } from '@f-light/core/race/track';
import type { SceneryDetail } from '@f-light/core/settings';
import { createNeon, type NeonKit } from './neon';

/** What the race says about the course now (RaceSnapshot): which steps are next. */
export interface RaceProgress {
  /** Course step (sequence index) to fly next, and the one after; -1 when none. */
  next: number;
  after: number;
  missed: boolean;
  /** The guide as the player set it, if not the track's. */
  guide?: GuideMode;
}

/** Tools (the track builder): the parts of a race to draw. gates takes the start pads with it. */
export interface RaceLayers { gates: boolean; line: boolean; waypoints: boolean }

export interface RaceVisuals {
  /**
   * start: the slot the pilot starts from, where the guide to the first gate begins. numbers:
   * each gate's course number floating above it (the builder; races go without).
   */
  setTrack(track: RaceTrack | null, start?: number, numbers?: boolean): void;
  setProgress(progress: RaceProgress): void;
  /** Everything is drawn until a tool hides some of it. */
  setLayers(layers: RaceLayers): void;
  update(dt: number): void;
  dispose(): void;
  /** The gates' frame bodies, which cast shadows with the scenery's (sceneryShade.ts). */
  readonly casters: readonly AbstractMesh[];
  /** Another number whenever the casters change, no two tracks' the same. */
  readonly version: number;
}

type GateState = 'next' | 'after' | 'passed' | 'missed' | 'idle';
/** Seconds a passed gate shows green before it goes back to waiting. */
const PASSED_FLASH = 0.9;
/** Cells across and up a gate's glass. */
const GLASS_CELLS = 12;
/** 1 at 0 and below, falling smoothly to 0 at 1. */
const fade = (x: number) => { const k = Math.min(1, Math.max(0, x)); return 1 - k * k * (3 - 2 * k); };
/** Shared by every RaceVisuals, so a new one's casters never pass for an old one's. */
let versions = 0;
const TESS: Record<SceneryDetail, { tube: number; round: number; guide: number }> = {
  low: { tube: 6, round: 24, guide: 12 },
  medium: { tube: 8, round: 36, guide: 20 },
  high: { tube: 10, round: 48, guide: 28 },
  ultra: { tube: 16, round: 72, guide: 40 },
};

interface BuiltGate {
  node: TransformNode;
  neon: Mesh;
  state: GateState;
  flash: number;
  /** The glass across where to fly; hidden while the gate waits its turn. */
  glass: Mesh;
}

export function createRaceVisuals(
  scene: Scene, camera: Camera, quality: SceneryDetail, groundAt: (x: number, z: number) => number,
): RaceVisuals {
  const tess = TESS[quality];
  const kit: NeonKit = createNeon(scene, 'raceNeon', camera, quality);
  const mats: Record<GateState, StandardMaterial> = {
    next: kit.neon('raceNext', [0.95, 0.34, 0.04], [1.0, 0.62, 0.2]),
    after: kit.neon('raceAfter', [0.08, 0.52, 0.98], [0.36, 0.82, 1.0], 0.9),
    passed: kit.neon('racePassed', [0.08, 0.84, 0.34], [0.32, 0.96, 0.56]),
    missed: kit.neon('raceMissed', [0.95, 0.14, 0.14], [1.0, 0.42, 0.38]),
    idle: kit.neon('raceIdle', [0.5, 0.6, 0.72], [0.82, 0.88, 0.95], 0.55),
  };
  const glass: Record<Exclude<GateState, 'idle'>, StandardMaterial> = {
    next: kit.glass('raceGlassNext', [1, 0.42, 0.04]),
    after: kit.glass('raceGlassAfter', [0.05, 0.5, 1]),
    passed: kit.glass('raceGlassPassed', [0.2, 0.95, 0.45]),
    missed: kit.glass('raceGlassMissed', [1, 0.24, 0.2]),
  };
  // The next gate pulses: only its materials change each frame.
  const pulsing = [mats.next, glass.next].map((m) => {
    m.unfreeze();
    return { colour: m.emissiveColor, base: m.emissiveColor.clone() };
  });
  const guideNext = kit.neon('raceGuideNext', [0.08, 0.62, 0.98], [0.34, 0.86, 1.0], 0.9);
  const guideRest = kit.neon('raceGuideRest', [0.2, 0.42, 0.62], [0.5, 0.66, 0.8], 0.4);
  const padMat = kit.flat('racePad', 0.2, 0.75, 1.0, 0.35, true);
  // The frame itself: a dark, slightly glossy padded body, lit by the sun like the scenery.
  const body = new StandardMaterial('raceBody', scene);
  body.diffuseColor = new Color3(0.09, 0.1, 0.12);
  body.specularColor = new Color3(0.25, 0.25, 0.28);
  body.freeze();
  // Chequered banner over a start/finish gate.
  const checkerTex = new DynamicTexture('raceChecker', { width: 256, height: 32 }, scene, true);
  {
    const g = checkerTex.getContext();
    for (let x = 0; x < 16; x++) for (let y = 0; y < 2; y++) {
      g.fillStyle = (x + y) % 2 ? '#111' : '#f4f4f4';
      g.fillRect(x * 16, y * 16, 16, 16);
    }
    checkerTex.update();
  }
  const checker = new StandardMaterial('raceCheckerMat', scene);
  checker.diffuseTexture = checkerTex;
  checker.emissiveColor = new Color3(0.35, 0.35, 0.35);
  checker.specularColor = Color3.Black();
  checker.backFaceCulling = false;
  checker.freeze();

  const root = new TransformNode('raceVisuals', scene);
  let clock = 0;
  let built: BuiltGate[] = [];
  let gateOfStep: number[] = [];
  /** For each step, the place among the gates that must be flown (track.ts, countedSteps) of the one it leads to. */
  let legOf: number[] = [];
  let builderPreview = false;
  /** Checkpoints that are only waypoints: seen in the builder, not in a race. */
  let hidden: BuiltGate[] = [];
  let guides: Mesh[] = [];
  let markers: Mesh[] = [], pads: Mesh[] = [];
  let layers: RaceLayers = { gates: true, line: true, waypoints: true };
  let extras: (Mesh | DynamicTexture | StandardMaterial)[] = [];
  let casters: Mesh[] = [];
  let version = ++versions;
  let track: RaceTrack | null = null;
  let progress: RaceProgress = { next: -1, after: -1, missed: false };

  const done = (m: Mesh, parent: TransformNode | null = root) => {
    m.isPickable = false;
    m.parent = parent;
    m.freezeWorldMatrix();
    return m;
  };
  const tube = (path: Vector3[], radius: number, closed = false) =>
    MeshBuilder.CreateTube('raceTube', {
      path: closed ? [...path, path[0]] : path, radius, tessellation: tess.tube, cap: Mesh.CAP_ALL,
    }, scene);
  const box = (w: number, h: number, d: number, x: number, y: number, z = 0) => {
    const b = MeshBuilder.CreateBox('raceBox', { width: w, height: h, depth: d }, scene);
    b.position.set(x, y, z);
    return b;
  };
  const merge = (parts: Mesh[]) => Mesh.MergeMeshes(parts, true, true)!;

  /** The gate's frame body and neon edges, in its own frame: u = x, v = y, facing = z. */
  function buildGate(g: Gate, index: number, label: string | null): BuiltGate {
    const node = new TransformNode(`raceGate${index}`, scene);
    node.parent = root;
    node.position.set(...g.position);
    node.rotation.set(-(g.pitch ?? 0), g.heading, -(g.roll ?? 0));
    node.computeWorldMatrix(true); // its parts freeze relative to it
    const w = g.width, h = g.height;
    const size = Math.max(w, h);
    const beam = gateBeam(g); // the solids' size too (core gateSolids)
    const r = Math.min(0.06, Math.max(0.018, 0.012 * size));
    const level = Math.abs(g.pitch ?? 0) < 0.1 && Math.abs(g.roll ?? 0) < 0.1;
    const lift = g.position[1] - groundAt(g.position[0], g.position[2]);
    const floating = lift > FLOATING;
    const bodyParts: Mesh[] = [];
    const neonParts: Mesh[] = [];
    const face = beam / 2 + 0.012; // just in front of the body, both sides
    let top = h;

    switch (g.kind) {
      case 'ring': {
        const ringBody = MeshBuilder.CreateTorus('raceRing', { diameter: w + beam, thickness: beam, tessellation: tess.round }, scene);
        ringBody.rotation.x = Math.PI / 2;
        ringBody.position.y = w / 2;
        bodyParts.push(ringBody);
        for (const z of [-face, face]) {
          const n = MeshBuilder.CreateTorus('raceRingNeon', { diameter: w, thickness: r * 2, tessellation: tess.round }, scene);
          n.rotation.x = Math.PI / 2;
          n.position.set(0, w / 2, z);
          neonParts.push(n);
        }
        top = w + beam;
        if (floating && level) bodyParts.push(box(beam * 0.6, lift, beam * 0.6, 0, -lift / 2 - beam / 2));
        break;
      }
      case 'pole': {
        const side = g.side === 'left' ? -1 : 1;
        const pole = MeshBuilder.CreateCylinder('racePole', { height: h, diameter: POLE_THICKNESS, tessellation: 12 }, scene);
        pole.position.y = h / 2;
        bodyParts.push(pole);
        neonParts.push(tube([new Vector3(side * 0.1, 0.05, 0), new Vector3(side * 0.1, h, 0)], r));
        break;
      }
      case 'bar': {
        for (const u of [-w / 2, w / 2]) bodyParts.push(box(beam, h, beam, u, h / 2));
        const bar = MeshBuilder.CreateCylinder('raceBar', { height: w + beam, diameter: beam, tessellation: 12 }, scene);
        bar.rotation.z = Math.PI / 2;
        bar.position.y = h;
        bodyParts.push(bar);
        for (const z of [-face, face]) {
          neonParts.push(tube([new Vector3(-w / 2, h, z), new Vector3(w / 2, h, z)], r));
        }
        top = h + 0.3;
        break;
      }
      case 'arch': {
        for (const u of [-w / 2 - beam / 2, w / 2 + beam / 2]) {
          const pole = MeshBuilder.CreateCylinder('raceArchPole', { height: h, diameter: beam, tessellation: 12 }, scene);
          pole.position.set(u, h / 2, 0);
          bodyParts.push(pole);
        }
        for (const z of [-face, face]) for (const u of [-w / 2, w / 2]) {
          neonParts.push(tube([new Vector3(u, 0.05, z), new Vector3(u, h, z)], r));
        }
        break;
      }
      default: {
        // square (any rectangle), checkpoint, start/finish.
        const checkpoint = g.kind === 'checkpoint';
        if (!checkpoint) {
          bodyParts.push(box(w + 2 * beam, beam, beam, 0, h + beam / 2));
          for (const u of [-w / 2 - beam / 2, w / 2 + beam / 2]) bodyParts.push(box(beam, h + (floating ? beam : 0), beam, u, h / 2 - (floating ? beam / 2 : 0)));
          if (floating) {
            bodyParts.push(box(w + 2 * beam, beam, beam, 0, -beam / 2));
            if (level) for (const u of [-w / 2 - beam / 2, w / 2 + beam / 2]) bodyParts.push(box(beam * 0.6, lift, beam * 0.6, u, -lift / 2 - beam));
          }
        }
        const corners = (z: number) => floating || checkpoint
          ? [new Vector3(-w / 2, 0, z), new Vector3(-w / 2, h, z), new Vector3(w / 2, h, z), new Vector3(w / 2, 0, z)]
          : [new Vector3(-w / 2, 0.02, z), new Vector3(-w / 2, h, z), new Vector3(w / 2, h, z), new Vector3(w / 2, 0.02, z)];
        for (const z of checkpoint ? [0] : [-face, face]) neonParts.push(tube(corners(z), checkpoint ? r * 0.6 : r, floating || checkpoint));
        top = h + beam;
        if (g.kind === 'startFinish') {
          const banner = MeshBuilder.CreatePlane('raceBanner', { width: w + 2 * beam, height: Math.min(0.6, 0.2 * w), sideOrientation: Mesh.DOUBLESIDE }, scene);
          banner.position.y = h + beam + Math.min(0.3, 0.1 * w);
          banner.material = checker;
          extras.push(done(banner, node));
          top += Math.min(0.6, 0.2 * w);
        }
      }
    }

    if (bodyParts.length) {
      const b = merge(bodyParts);
      b.material = body;
      done(b, node);
      extras.push(b);
      casters.push(b);
    }
    const neon = done(kit.addGlow(merge(neonParts)), node);
    neon.material = mats.idle;

    // Its course number(s), floating above it and turned to face the camera (null: none).
    const numSize = Math.max(0.6, 0.3 * size);
    const numX = g.kind === 'pole' ? (g.side === 'left' ? -1 : 1) * 0.5 : 0, numY = top + numSize * 0.7;
    if (label !== null) buildNumber(index, label, numSize, numX, numY, node);

    const pane = done(glassPane(g), node);
    pane.setEnabled(false);
    node.freezeWorldMatrix();
    return { node, neon, glass: pane, state: 'idle', flash: 0 };
  }

  /**
   * The glass across a gate, in its own frame: all of a closed gate, brighter along its frame. An
   * arch, a bar or a pole counts passes far beyond what is drawn: there it covers the
   * best way through and fades out towards the rest.
   */
  function glassPane(g: Gate): Mesh {
    const w = g.width, h = g.height;
    const [u0, u1, v0, v1] = gateRegion(g);
    const positions: number[] = [], colors: number[] = [], uvs: number[] = [], indices: number[] = [];
    /** A grid over the unit square, placed and shaded by `at`: [u, v, alpha]. */
    const grid = (at: (s: number, t: number) => [number, number, number]) => {
      const n = GLASS_CELLS;
      for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
        const [u, v, alpha] = at(i / n, j / n);
        positions.push(u, v, 0);
        uvs.push(i / n, j / n);
        colors.push(1, 1, 1, alpha);
        if (i === n || j === n) continue;
        const a = j * (n + 1) + i;
        indices.push(a, a + 1, a + n + 2, a, a + n + 2, a + n + 1);
      }
    };
    // Cells are smaller near the edges, where the shade changes.
    const eased = (s: number) => (1 - Math.cos(s * Math.PI)) / 2;
    const rim = (d: number, size: number) => 0.3 + 0.4 * fade(d / (0.2 * size));
    if (g.kind === 'ring') {
      const R = w / 2;
      grid((s, t) => {
        const r = R * Math.sqrt(t), a = s * 2 * Math.PI;
        return [Math.cos(a) * r, R + Math.sin(a) * r, rim(R - r, w)];
      });
      // Across the disc, not round it.
      for (let k = 0; k < uvs.length / 2; k++) {
        uvs[k * 2] = positions[k * 3] / w + 0.5;
        uvs[k * 2 + 1] = positions[k * 3 + 1] / w;
      }
    } else if (g.kind === 'pole') {
      const out = Math.min(u1 - u0, Math.max(4, 1.5 * h)), side = Math.sign(u0 + u1), top = Math.min(v1, 1.6 * h);
      grid((s, t) => {
        const v = t * top;
        return [side * s * out, v, 0.75 * fade(s) * fade((v - 0.7 * h) / Math.max(0.01, top - 0.7 * h))];
      });
    } else if (g.kind === 'bar') {
      const below = g.side === 'below', half = Math.min(u1, w), high = below ? h : Math.min(v1 - v0, Math.max(3, 0.8 * w));
      grid((s, t) => {
        const u = (eased(s) * 2 - 1) * half;
        return [u, v0 + t * high, (below ? 0.4 : 0.75 * fade(t)) * fade((Math.abs(u) - 0.35 * w) / Math.max(0.01, half - 0.35 * w))];
      });
    } else if (g.kind === 'arch') {
      grid((s, t) => {
        const u = (eased(s) - 0.5) * w, v = eased(t) * h;
        return [u, v, 0.1 + (rim(w / 2 - Math.abs(u), w) - 0.1) * fade(Math.abs(v - h / 2) / (h / 2))];
      });
    } else {
      grid((s, t) => {
        const u = (eased(s) - 0.5) * w, v = eased(t) * h;
        return [u, v, rim(Math.min(w / 2 - Math.abs(u), v, h - v), Math.min(w, h))];
      });
    }
    const pane = new Mesh('raceGlass', scene);
    Object.assign(new VertexData(), { positions, colors, uvs, indices }).applyToMesh(pane);
    pane.hasVertexAlpha = true;
    return pane;
  }

  function buildNumber(index: number, label: string, numSize: number, x: number, y: number, node: TransformNode) {
    const tex = new DynamicTexture(`raceNum${index}`, { width: 128, height: 64 }, scene, false);
    tex.hasAlpha = true;
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, 128, 64);
    ctx.font = `700 ${label.length > 3 ? 34 : 50}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 8;
    ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.strokeText(label, 64, 34);
    ctx.fillStyle = '#fff';
    ctx.fillText(label, 64, 34);
    tex.update();
    const numMat = new StandardMaterial(`raceNumMat${index}`, scene);
    numMat.diffuseTexture = tex;
    numMat.opacityTexture = tex;
    numMat.emissiveColor = Color3.White();
    numMat.disableLighting = true;
    numMat.backFaceCulling = false;
    numMat.freeze();
    const num = MeshBuilder.CreatePlane(`raceNumPlane${index}`, { width: numSize * 2, height: numSize }, scene);
    num.material = numMat;
    num.isPickable = false;
    num.billboardMode = Mesh.BILLBOARDMODE_ALL;
    num.parent = node;
    num.position.set(x, y, 0);
    extras.push(num, tex, numMat);
  }

  /** A smooth curve leaving `a` along `da` and arriving at `b` along `db` (Hermite). */
  function curve(a: Vec3, da: Vec3, b: Vec3, db: Vec3, followGround: boolean): Vector3[] {
    const d = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const L = d * 0.6;
    const pts: Vector3[] = [];
    for (let k = 0; k <= tess.guide; k++) {
      const t = k / tess.guide, t2 = t * t, t3 = t2 * t;
      const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
      const p = [0, 1, 2].map((i) => h00 * a[i] + h10 * L * da[i] + h01 * b[i] + h11 * L * db[i]);
      // Never below the ground: a guide that dips into a hill is hidden.
      if (followGround) p[1] = Math.max(p[1], groundAt(p[0], p[2]) + 0.3);
      pts.push(new Vector3(p[0], p[1], p[2]));
    }
    return pts;
  }

  function clear() {
    for (const g of built) g.node.dispose(false, false);
    for (const m of guides) m.dispose();
    for (const e of extras) e.dispose();
    built = [];
    hidden = [];
    guides = [];
    markers = [];
    pads = [];
    extras = [];
    casters = [];
    version = ++versions;
    gateOfStep = [];
    legOf = [];
  }

  function applyStates() {
    if (!track) return;
    const next = progress.next >= 0 ? gateOfStep[progress.next] : -1;
    const after = progress.after >= 0 ? gateOfStep[progress.after] : -1;
    built.forEach((g, i) => {
      const state: GateState = i === next ? (progress.missed ? 'missed' : 'next')
        : g.flash > 0 ? 'passed' : i === after ? 'after' : 'idle';
      if (state !== g.state) {
        g.state = state;
        g.neon.material = mats[state];
        g.glass.setEnabled(state !== 'idle');
        if (state !== 'idle') g.glass.material = glass[state];
      }
    });
    const mode = progress.guide ?? track.guide;
    // Counted by the gate each piece leads to: those to a waypoint on the way go with it.
    const n = Math.max(...legOf) + 1;
    guides.forEach((m, i) => {
      const ahead = progress.next < 0 ? Infinity : (legOf[i] - legOf[progress.next] + n) % n;
      const show = mode === 'full' || (mode === 'ahead' && ahead <= 1);
      m.setEnabled(layers.line && (builderPreview || (show && progress.next >= 0)));
      m.material = ahead === 0 ? guideNext : guideRest;
    });
  }
  function applyLayers() {
    for (const g of built) g.node.setEnabled(layers.gates && !hidden.includes(g));
    for (const pad of pads) pad.setEnabled(layers.gates);
    for (const marker of markers) marker.setEnabled(layers.waypoints);
  }

  return {
    get casters() { return casters; },
    get version() { return version; },
    setTrack(next, start = 0, numbers = false) {
      clear();
      track = next;
      builderPreview = numbers;
      progress = { next: -1, after: -1, missed: false };
      kit.setGlowing(!!next);
      if (!next) return;
      const index = new Map(next.gates.map((g, i) => [g.id, i]));
      gateOfStep = next.sequence.map((s) => index.get(s.gate)!);
      const counted = countedSteps(next);
      legOf = next.sequence.map((_, i) => counted.findIndex((c) => c >= i));
      // On a circuit, past its last gate it is the first again.
      if (legOf.includes(-1)) legOf = legOf.map((k) => (k < 0 ? 0 : k));
      const labels = next.gates.map((_, i) => gateOfStep.flatMap((gi, step) => (gi === i ? [String(step + 1)] : [])).join('·'));
      built = next.gates.map((g, i) => buildGate(g, i, numbers ? labels[i] || '' : null));
      const flown = new Set(counted.map((step) => gateOfStep[step]));
      hidden = numbers ? [] : built.filter((_, i) => next.gates[i].kind === 'checkpoint' && !flown.has(i));

      // The guide: one piece per course step, arriving at that step's gate.
      const steps = next.sequence.length;
      const dirOf = (step: number): Vec3 => {
        const g = next.gates[gateOfStep[step]];
        const { normal } = gateAxes(g);
        const s = next.sequence[step].reverse ? -1 : 1;
        return [normal[0] * s, normal[1] * s, normal[2] * s];
      };
      const middleOf = (step: number) => gateMiddle(next.gates[gateOfStep[step]]);
      for (let step = 0; step < steps; step++) {
        let from: Vec3, fromDir: Vec3;
        if (step > 0 || next.layout === 'circuit') {
          const prev = (step - 1 + steps) % steps;
          from = middleOf(prev);
          fromDir = dirOf(prev);
        } else {
          const slot = next.slots[start] ?? next.slots[0];
          from = [slot.position[0], groundAt(slot.position[0], slot.position[2]) + Math.max(1, slot.agl ?? 0), slot.position[2]];
          fromDir = [Math.sin(slot.heading), 0, Math.cos(slot.heading)];
        }
        const waypoints = next.sequence[step].waypoints ?? [];
        const points = [from, ...waypoints, middleOf(step)];
        const directions = [fromDir, ...waypoints.map((p, i): Vec3 => {
          const before = Vector3.FromArray(p).subtract(Vector3.FromArray(points[i])).normalize();
          const after = Vector3.FromArray(points[i + 2]).subtract(Vector3.FromArray(p)).normalize();
          const tangent = before.add(after).normalize();
          return [tangent.x, tangent.y, tangent.z];
        }), dirOf(step)];
        const path: Vector3[] = [Vector3.FromArray(from)];
        for (let i = 1; i < points.length; i++) {
          const segment = curve(points[i - 1], directions[i - 1], points[i], directions[i], !waypoints.length);
          if (i === 1) path[0] = segment[0];
          for (const point of segment.slice(1)) {
            if (!point.equalsWithEpsilon(path[path.length - 1])) path.push(point);
          }
        }
        // A repeated gate or point can leave a leg with no length.
        if (path.length < 2) path.push(path[0].add(new Vector3(0, 0.001, 0)));
        if (numbers) for (const point of waypoints) {
          const marker = MeshBuilder.CreateSphere('raceWaypoint', { diameter: 0.9, segments: 8 }, scene);
          marker.position.set(...point);
          done(marker);
          marker.material = guideNext;
          extras.push(marker);
          markers.push(marker);
        }
        const m = done(kit.addGlow(MeshBuilder.CreateTube(`raceGuide${step}`, {
          path, radius: numbers ? 0.22 : 0.025, tessellation: tess.tube,
        }, scene)));
        m.setEnabled(false);
        guides.push(m);
      }

      // Start pads.
      for (const slot of next.slots) {
        const pad = MeshBuilder.CreateDisc('racePad', { radius: 0.8, tessellation: 24 }, scene);
        pad.rotation.x = Math.PI / 2;
        pad.position.set(slot.position[0], groundAt(slot.position[0], slot.position[2]) + 0.04, slot.position[2]);
        pad.material = padMat;
        extras.push(done(pad));
        pads.push(pad);
      }
      applyStates();
      applyLayers();
    },
    setProgress(p) {
      if (!track) return;
      if (p.next !== progress.next && progress.next >= 0 && !progress.missed) {
        // The step left behind was passed (or missed and skipped under a penalty rule).
        const g = built[gateOfStep[progress.next]];
        if (g) g.flash = PASSED_FLASH;
      }
      const changed = p.next !== progress.next || p.after !== progress.after || p.missed !== progress.missed || p.guide !== progress.guide;
      progress = { ...p };
      if (changed) applyStates();
    },
    setLayers(next) {
      layers = { ...next };
      applyStates();
      applyLayers();
    },
    update(dt) {
      clock += dt;
      if (track) {
        const k = 0.75 + 0.45 * (0.5 + 0.5 * Math.sin(clock * 6));
        for (const { colour, base } of pulsing) base.scaleToRef(k, colour);
      }
      let ended = false;
      for (const g of built) {
        if (g.flash > 0) {
          g.flash -= dt;
          if (g.flash <= 0) ended = true;
        }
      }
      if (ended) applyStates();
    },
    dispose() {
      clear();
      root.dispose();
      kit.dispose();
      body.dispose();
      checker.dispose();
      checkerTex.dispose();
    },
  };
}
