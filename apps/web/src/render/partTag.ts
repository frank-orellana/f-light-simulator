// A label on a part of the aircraft in a lesson ("Watch the tail fin", docs/TRAINING.md, "Tag"):
// words above the part and a thin line down to it, in the world, so flat screens and VR show the
// same. It faces the eyes, stays upright and keeps one size to them whatever the distance.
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
/** The label's bottom above the part's top, in label heights. */
const LIFT = 0.9;
/** The line's thickness, in label heights. */
const LINE = 0.045;

export interface PartTag {
  /**
   * Shows text over `top`, a line to each of `points` (all world m), facing eye. size: the
   * plate's height per metre of distance. Empty text or no point hides it.
   */
  update(text: string, points: readonly Vector3[], top: number, eye: Vector3, size: number): void;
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
  const leaders = Array.from({ length: lines }, (_, i) => {
    const line = own(MeshBuilder.CreateCylinder(`trainTagLine${i}`, { height: 1, diameter: 1, tessellation: 6 }, scene), ink);
    line.rotationQuaternion = new Quaternion();
    return line;
  });

  let drawn = '';
  function draw(text: string) {
    drawn = text;
    let font = FONT;
    do ctx.font = `700 ${font}px Barlow, system-ui, sans-serif`;
    while (ctx.measureText(text).width > WIDTH - 2 * PAD && --font > 30);
    const width = ctx.measureText(text).width + 2 * PAD;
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

  const at = new Vector3(), foot = new Vector3(), along = new Vector3();
  return {
    update(text, points, top, eye, size) {
      const on = !!text && points.length > 0;
      label.setEnabled(on);
      for (let i = 0; i < lines; i++) leaders[i].setEnabled(on && i < points.length);
      if (!on) return;
      if (text !== drawn) draw(text);
      at.setAll(0);
      for (const p of points) at.addInPlace(p);
      at.scaleInPlace(1 / points.length);
      const height = size * Vector3.Distance(at, eye);
      at.y = top + height * (LIFT + 0.5);
      label.position.copyFrom(at);
      label.scaling.setAll(height);
      const dx = at.x - eye.x, dy = at.y - eye.y, dz = at.z - eye.z;
      label.rotation.set(-Math.atan2(dy, Math.hypot(dx, dz)), Math.atan2(dx, dz), 0);
      foot.copyFrom(at);
      foot.y -= height * 0.5;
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
