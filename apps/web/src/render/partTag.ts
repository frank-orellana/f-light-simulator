// A label on a part of the aircraft in a lesson ("Watch the tail fin", docs/TRAINING.md, "Tag"):
// words that keep still, out of the way, and a thin line from them to each part, which follows it.
// In the world, so flat screens and VR show the same.
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';

/** The texture, px: words FONT tall on a plate PLATE tall, as wide as they need. */
const WIDTH = 1024, PLATE = 128, FONT = 76, PAD = 44;
/** The line's thickness, in label heights. */
const LINE = 0.045;

export interface PartTag {
  /**
   * Shows text with a line to each of `points` (world m). The plate's right edge, halfway up, is
   * at `right`, turned as `turn`, and `height` tall (m): long words grow away from the edge.
   * Empty text or no point hides it.
   */
  update(text: string, points: readonly Vector3[], right: Vector3, turn: Quaternion, height: number): void;
  dispose(): void;
}

export function createPartTag(scene: Scene, parent: TransformNode, lines: number): PartTag {
  const texture = new DynamicTexture('trainTag', { width: WIDTH, height: PLATE }, scene, true);
  texture.hasAlpha = true;
  texture.anisotropicFilteringLevel = 4;
  const ctx = texture.getContext() as unknown as CanvasRenderingContext2D;
  const words = new StandardMaterial('trainTag', scene);
  words.diffuseTexture = texture;
  words.useAlphaFromDiffuseTexture = true;
  words.emissiveColor = Color3.White();
  words.disableLighting = true;
  const ink = new StandardMaterial('trainTagLine', scene);
  ink.disableLighting = true;
  ink.emissiveColor = Color3.FromHexString('#FFAA44');

  const own = (mesh: Mesh, material: StandardMaterial) => {
    mesh.material = material;
    mesh.parent = parent;
    mesh.isPickable = false;
    mesh.applyFog = false;
    mesh.setEnabled(false);
    return mesh;
  };
  const label = own(MeshBuilder.CreatePlane('trainTag', { width: WIDTH / PLATE, height: 1 }, scene), words);
  label.rotationQuaternion = new Quaternion();
  const leaders = Array.from({ length: lines }, (_, i) => {
    const line = own(MeshBuilder.CreateCylinder(`trainTagLine${i}`, { height: 1, diameter: 1, tessellation: 6 }, scene), ink);
    line.rotationQuaternion = new Quaternion();
    return line;
  });

  let drawn = '', plate = 0; // the plate's width, in heights
  function draw(text: string) {
    drawn = text;
    let font = FONT;
    do ctx.font = `700 ${font}px Barlow, system-ui, sans-serif`;
    while (ctx.measureText(text).width > WIDTH - 2 * PAD && --font > 30);
    const width = ctx.measureText(text).width + 2 * PAD;
    plate = width / PLATE;
    ctx.clearRect(0, 0, WIDTH, PLATE);
    ctx.fillStyle = 'rgba(16, 20, 26, 0.82)';
    ctx.beginPath();
    ctx.roundRect((WIDTH - width) / 2, 2, width, PLATE - 4, 36);
    ctx.fill();
    ctx.fillStyle = '#F4F6F8';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, WIDTH / 2, PLATE / 2 + 4);
    texture.update();
  }

  const foot = new Vector3(), along = new Vector3(), side = new Vector3();
  return {
    update(text, points, right, turn, height) {
      const on = !!text && points.length > 0;
      label.setEnabled(on);
      for (let i = 0; i < lines; i++) leaders[i].setEnabled(on && i < points.length);
      if (!on) return;
      if (text !== drawn) draw(text);
      label.rotationQuaternion!.copyFrom(turn);
      label.scaling.setAll(height);
      Vector3.RightReadOnly.rotateByQuaternionToRef(turn, side);
      side.scaleAndAddToRef(-height * plate / 2, label.position.copyFrom(right));
      Vector3.UpReadOnly.rotateByQuaternionToRef(turn, side);
      side.scaleAndAddToRef(-height / 2, foot.copyFrom(label.position)); // the plate's lower edge
      for (let i = 0; i < Math.min(lines, points.length); i++) {
        const line = leaders[i];
        foot.subtractToRef(points[i], along);
        const length = along.length();
        Vector3.LerpToRef(points[i], foot, 0.5, line.position);
        line.scaling.set(height * LINE, length, height * LINE);
        Quaternion.FromUnitVectorsToRef(Vector3.UpReadOnly, along.scaleInPlace(1 / Math.max(length, 1e-6)), line.rotationQuaternion!);
      }
    },
    dispose() {
      label.dispose();
      for (const line of leaders) line.dispose();
      texture.dispose();
      words.dispose();
      ink.dispose();
    },
  };
}
