// The remote to use, on the lesson's card in VR: a copy of the very model in the player's hand,
// its stick or trigger moving the way the step asks for, over and over, until the player moves it;
// then it follows their hand (docs/TRAINING.md, "Controller picture"). xrGlow.ts lights the part,
// here as in the hand. With no model (not loaded yet, a step on the Menu button, which no model
// has as a part) the card keeps its flat drawing (xrRemotesDrawing.ts).
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { WebXRInputSource } from '@babylonjs/core/XR/webXRInputSource';
import { remotePart, type RemoteModel } from './xrGlow';
import type { VrRemoteCue } from './xrPanels';

type Hand = 'left' | 'right';
/** Where on the card: its middle (from the card's own, y up) and size, m. */
export interface PictureBox { x: number; y: number; w: number; h: number }

/** The xr-standard gamepad: the stick's two axes, the trigger's button. */
const AXIS_X = 2, AXIS_Y = 3, TRIGGER = 0;
/** One showing of the movement, ms: out, held there, back, and a rest. */
const LOOP = 1700, OUT = 0.3, HOLD = 0.7, BACK = 0.85;
/** Moved more than this, the player's own hand is shown; the loop comes back this long after, ms. */
const TRIED = 0.15, FORGOTTEN = 1500;
/** How fast the part goes where it should, 1/s: no jump from the loop to the hand. */
const FOLLOW = 14;
/**
 * How a remote is turned to the eyes (rad; the left one, the right one mirrored): its face with
 * the stick, or its inner side with the trigger.
 */
const TURN = { stick: { pitch: -1.75, yaw: 0.2 }, trigger: { pitch: -0.55, yaw: 1.25 } };
/** Its longest line against the box: turned to the eyes it is foreshortened, and fits. */
const FILLS = 1.35;
/** Two remotes stand this far from the middle, of the box's width: room for an arrow at the card's edge. */
const APART = 0.15;

const smooth = (x: number) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };

/** How far out the movement is, 0..1, at phase 0..1 of a showing. */
export const showing = (phase: number) => (phase < HOLD ? smooth(phase / OUT) : 1 - smooth((phase - HOLD) / (BACK - HOLD)));

interface Moving { value: TransformNode; min: TransformNode; max: TransformNode }
interface Copy {
  hand: Hand;
  /** The model in the hand it was copied from. */
  of: AbstractMesh;
  at: TransformNode;
  root: AbstractMesh;
  /** Corner to corner, m. */
  size: number;
  x: Moving | null; y: Moving | null; trigger: Moving | null;
  now: { x: number; y: number; trigger: number };
  triedAt: number;
}

export function createRemotePicture(scene: Scene, card: Mesh, group: number) {
  const copies = new Map<Hand, Copy>();
  const blue = new StandardMaterial('vr-remote-arrow', scene);
  blue.disableLighting = true;
  blue.emissiveColor = Color3.FromHexString('#38BDF8');
  blue.backFaceCulling = false;
  const arrows: Mesh[] = [];
  let steppedAt = 0;
  const spot = new Vector3(), into = new Matrix();

  /** Arrow i: pointing to +x, 1 long, flat to the card. */
  function arrow(i: number) {
    if (!arrows[i]) {
      const mesh = new Mesh(`vr-remote-arrow-${i}`, scene);
      const data = new VertexData();
      data.positions = [0, 0.16, 0, 0.45, 0.16, 0, 0.45, -0.16, 0, 0, -0.16, 0, 0.45, 0.42, 0, 1, 0, 0, 0.45, -0.42, 0];
      data.indices = [0, 1, 2, 0, 2, 3, 4, 5, 6];
      data.applyToMesh(mesh);
      mesh.material = blue;
      mesh.parent = card;
      mesh.isPickable = false;
      mesh.renderingGroupId = group;
      arrows[i] = mesh;
    }
    return arrows[i];
  }

  function copyOf(hand: Hand, model: AbstractMesh): Copy | null {
    const root = model.clone(`vr-picture-${hand}`, null);
    if (!root) return null;
    const at = new TransformNode(`vr-picture-${hand}`, scene);
    root.parent = null; // a clone stays in the hand otherwise
    root.position.setAll(0);
    root.scaling.setAll(1);
    root.setEnabled(true); // the hand's own may be hidden (Low)
    for (const mesh of [root, ...root.getChildMeshes(false)]) {
      mesh.isPickable = false;
      mesh.renderingGroupId = group;
    }
    root.computeWorldMatrix(true);
    const { min, max } = root.getHierarchyBoundingVectors(true);
    root.parent = at;
    root.position.copyFrom(min.add(max).scaleInPlace(-0.5));
    at.parent = card;
    const node = (name: string) => root.getDescendants(false, (n) => n.name.endsWith(name))[0] as TransformNode | undefined;
    const moving = (name: string): Moving | null => {
      const [value, low, high] = ['value', 'min', 'max'].map((end) => node(`${name}_pressed_${end}`));
      return value && low && high ? { value, min: low, max: high } : null;
    };
    return {
      hand, of: model, at, root, size: max.subtract(min).length(),
      x: moving('xr_standard_thumbstick_xaxis'), y: moving('xr_standard_thumbstick_yaxis'), trigger: moving('xr_standard_trigger'),
      now: { x: 0, y: 0, trigger: 0 }, triedAt: -Infinity,
    };
  }
  function drop(copy: Copy) {
    copy.root.dispose(false, false); // its paints are the hand's
    copy.at.dispose();
    copies.delete(copy.hand);
  }

  /** The part between its two ends (t 0..1), as the hand's own model is moved. */
  function pose(part: Moving | null, t: number) {
    if (!part) return;
    const { value, min, max } = part;
    if (min.rotationQuaternion && max.rotationQuaternion) {
      value.rotationQuaternion ??= new Quaternion();
      Quaternion.SlerpToRef(min.rotationQuaternion, max.rotationQuaternion, t, value.rotationQuaternion);
    }
    Vector3.LerpToRef(min.position, max.position, t, value.position);
  }

  /** The middle of what a copy's part draws, in the card's space. */
  function partSpot(copy: Copy, input: VrRemoteCue['input']) {
    const mesh = remotePart(copy.root, input)[0];
    if (!mesh) return null;
    mesh.computeWorldMatrix(true);
    card.getWorldMatrix().invertToRef(into);
    return Vector3.TransformCoordinatesToRef(mesh.getBoundingInfo().boundingBox.centerWorld, into, spot);
  }

  return {
    /**
     * Before the card is drawn: whether the picture can take the drawing's place for these cues.
     * Makes the copies, before xrGlow.ts paints the hand's own.
     */
    ready(remotes: readonly WebXRInputSource[], cues: readonly VrRemoteCue[]): boolean {
      for (const remote of remotes) {
        const hand = remote.inputSource.handedness, model = remote.motionController?.rootMesh;
        if (hand === 'none' || !model) continue;
        const old = copies.get(hand);
        if (old?.of === model) continue;
        if (old) drop(old);
        const copy = copyOf(hand, model);
        if (copy) copies.set(hand, copy);
      }
      return cues.length > 0 && cues.every(({ hand, input }) => {
        const copy = hand === 'none' ? undefined : copies.get(hand);
        return !!copy && !copy.of.isDisposed() && (input === 'trigger' ? !!copy.trigger : input !== 'menu' && !!copy.x && !!copy.y);
      });
    },
    /** Each frame: the remotes that cues ask for, in box; none without cues. */
    update(remotes: readonly WebXRInputSource[], cues: readonly VrRemoteCue[], box: PictureBox) {
      const now = performance.now(), dt = Math.min(0.1, (now - steppedAt) / 1000);
      steppedAt = now;
      const phase = (now % LOOP) / LOOP, out = showing(phase);
      const both = new Set(cues.map((c) => c.hand)).size > 1;
      let drawn = 0;
      for (const copy of copies.values()) {
        const mine = cues.filter((c) => c.hand === copy.hand);
        copy.at.setEnabled(mine.length > 0);
        if (!mine.length) continue;
        const side = copy.hand === 'left' ? -1 : 1;
        const turn = mine.some((c) => c.input === 'trigger') ? TURN.trigger : TURN.stick;
        const scale = Math.min(box.h, box.w / (both ? 2 : 1)) * FILLS / copy.size;
        copy.at.scaling.setAll(scale);
        copy.at.rotation.set(turn.pitch, -side * turn.yaw, 0);
        // Wholly in front of the card, whichever way it is turned.
        copy.at.position.set(box.x + (both ? side * box.w * APART : 0), box.y, -copy.size * scale * 0.5);

        const pad = remotes.find((r) => r.inputSource.handedness === copy.hand)?.inputSource.gamepad;
        const live = { x: pad?.axes[AXIS_X] ?? 0, y: pad?.axes[AXIS_Y] ?? 0, trigger: pad?.buttons[TRIGGER]?.value ?? 0 };
        if (mine.some(({ input }) => input !== 'menu' && Math.abs(live[input]) > TRIED)) copy.triedAt = now;
        const trying = now - copy.triedAt < FORGOTTEN;
        const want = trying ? live : { x: 0, y: 0, trigger: 0 };
        if (!trying) {
          for (const { input, way } of mine) {
            if (input === 'trigger') want.trigger = out;
            // Either way will do: one, then the other.
            else if (input !== 'menu') want[input] = out * (way || (Math.floor(now / LOOP) % 2 ? 1 : -1));
          }
        }
        const step = 1 - Math.exp(-FOLLOW * dt);
        for (const key of ['x', 'y', 'trigger'] as const) copy.now[key] += (want[key] - copy.now[key]) * step;
        pose(copy.x, copy.now.x * 0.5 + 0.5);
        pose(copy.y, copy.now.y * 0.5 + 0.5);
        pose(copy.trigger, copy.now.trigger);

        for (const { input, way } of mine) {
          const from = partSpot(copy, input);
          if (!from) continue;
          const long = box.h * 0.17;
          // Pulled back (y +) is down; the trigger goes in, towards the hand.
          const ways = input === 'trigger' ? [side] : way ? [way] : [1, -1];
          for (const d of ways) {
            const mesh = arrow(drawn++);
            const [dx, dy] = input === 'y' ? [0, -d] : [d, 0];
            const gap = input === 'trigger' ? -long * (1.75 - 0.35 * out) : long * (0.6 + 0.35 * out);
            mesh.setEnabled(true);
            mesh.scaling.setAll(long);
            mesh.rotation.z = Math.atan2(dy, dx);
            mesh.position.set(from.x + dx * gap, from.y + dy * gap, -copy.size * scale); // over the remote
          }
        }
      }
      arrows.forEach((mesh, i) => { if (i >= drawn) mesh.setEnabled(false); });
    },
    /** The copies, for xrGlow.ts. */
    models: (): RemoteModel[] => [...copies.values()].map(({ hand, root }) => ({ hand, root })),
    dispose() {
      for (const copy of [...copies.values()]) drop(copy);
      for (const mesh of arrows) mesh.dispose();
      blue.dispose();
    },
  };
}
