// The signs beside taxiways (core taxiwaySigns.ts): one mesh a tile, all with one picture that has
// every letter on every background, so whatever they say they are one draw.
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { Structure } from '@f-light/core/map';
import type { SceneryDetail } from '@f-light/core/settings';
import { SIGN_ARROWS, type SignPanel, type TaxiwaySign } from '@f-light/core/taxiwaySigns';
import { noShine } from './noShine';

/** A sign's face from its foot to its top, how deep it is, a letter's width and the room at a panel's ends, m. */
const FOOT = 0.25, TOP = 1.2, DEEP = 0.25, LETTER = 0.44, ROOM = 0.14;
/** How far off a tile's signs are drawn, m. */
const REACH: Record<SceneryDetail, number> = { low: 250, medium: 450, high: 800, ultra: 1200 };

const LETTERS = `ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789- ${SIGN_ARROWS}`;
const LOOKS: Record<SignPanel['kind'], { row: number; back: string; ink: string }> = {
  location: { row: 0, back: '#15161a', ink: '#f7c21c' },
  runway: { row: 3, back: '#b3141c', ink: '#ffffff' },
  direction: { row: 6, back: '#f0b81a', ink: '#121212' },
};
const SIDE = 1024, WIDE = 64, HIGH = 112, IN_ROW = SIDE / WIDE;

/** In steps: the first letter, whose font the browser looks for, and the copy to the graphics card take 6 ms each. */
function* letterTexture(scene: Scene): Generator<void, DynamicTexture> {
  const texture = new DynamicTexture('taxiwaySigns', { width: SIDE, height: SIDE }, scene, true);
  const ctx = texture.getContext() as CanvasRenderingContext2D;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 9;
  for (const { row, back, ink } of Object.values(LOOKS)) {
    ctx.fillStyle = back;
    ctx.fillRect(0, row * HIGH, SIDE, 3 * HIGH);
    ctx.fillStyle = ctx.strokeStyle = ink;
    [...LETTERS].forEach((letter, i) => {
      const x = (i % IN_ROW + 0.5) * WIDE, y = (row + Math.floor(i / IN_ROW) + 0.5) * HIGH, turn = SIGN_ARROWS.indexOf(letter);
      if (turn < 0) {
        ctx.font = 'bold 84px Arial, Helvetica, sans-serif';
        ctx.fillText(letter, x, y + 4, WIDE - 6);
        return;
      }
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(turn * Math.PI / 4);
      ctx.beginPath();
      ctx.moveTo(0, 26); ctx.lineTo(0, -22);
      ctx.moveTo(-17, -6); ctx.lineTo(0, -25); ctx.lineTo(17, -6);
      ctx.stroke();
      ctx.restore();
    });
    yield;
  }
  texture.update(true);
  texture.anisotropicFilteringLevel = 4;
  return texture;
}

/** How wide a sign is, m. */
const widthOf = ({ panels }: TaxiwaySign) => panels.reduce((n, p) => n + p.text.length * LETTER + 2 * ROOM, 0);

type Ground = (x: number, z: number) => number;
/** Their boxes to run into. */
export const signSolids = (signs: readonly TaxiwaySign[], groundAt: Ground): Structure[] => signs.map((s) => {
  const y = groundAt(s.x, s.z);
  return { kind: 'building', x: s.x, z: s.z, width: widthOf(s), length: DEEP, bottom: y + FOOT, top: y + TOP, heading: s.heading, surface: 'concrete' };
});

export function createTaxiwaySigns(scene: Scene) {
  interface Tile { mesh: Mesh; x: number; z: number; half: number }
  const tiles = new Map<string, Tile>();
  let material: StandardMaterial | undefined, reach = REACH.medium, enabled = true;

  function* makeReady(): Generator<void, void> {
    if (material) return;
    const letters = yield* letterTexture(scene);
    material = new StandardMaterial('taxiwaySigns', scene);
    material.diffuseTexture = letters;
    material.specularColor = Color3.Black();
    material.emissiveColor = new Color3(0.3, 0.3, 0.3); // lit from inside
    noShine(material);
    material.freeze();
  }

  function drop(name: string) {
    tiles.get(name)?.mesh.dispose(false, false);
    tiles.delete(name);
  }

  return {
    /** Before the first signs: what they are drawn with, in steps of a job (BuildQueue). */
    makeReady,
    /** Those of a tile round cx, cz, `half` from there to its sides; none: it is gone. */
    set(name: string, signs: readonly TaxiwaySign[], cx: number, cz: number, half: number, groundAt: Ground) {
      drop(name);
      if (!signs.length) return;
      const positions: number[] = [], normals: number[] = [], uvs: number[] = [], indices: number[] = [];
      for (const sign of signs) {
        const wide = widthOf(sign), y = groundAt(sign.x, sign.z), fx = Math.sin(sign.heading), fz = Math.cos(sign.heading);
        // a: to the right of who reads it, b: up, c: towards them.
        const put = (a: number, b: number, c: number) => positions.push(sign.x - cx - fz * a + fx * c, y + b, sign.z - cz + fx * a + fz * c);
        /** From its lower left corner to its upper right one as seen from outside; to and up say which way those go. */
        const face = (from: [number, number, number], to: [number, number, number], up: [number, number, number], n: [number, number, number], kind: SignPanel['kind'], letter: string) => {
          const at = positions.length / 3, i = Math.max(0, LETTERS.indexOf(letter)), { row } = LOOKS[kind];
          const u = (i % IN_ROW) * WIDE + 1, v = SIDE - (row + Math.floor(i / IN_ROW)) * HIGH - 1;
          for (const [s, t] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
            put(from[0] + s * to[0] + t * up[0], from[1] + s * to[1] + t * up[1], from[2] + s * to[2] + t * up[2]);
            normals.push(-fz * n[0] + fx * n[2], n[1], fx * n[0] + fz * n[2]);
            uvs.push((u + s * (WIDE - 2)) / SIDE, (v - (1 - t) * (HIGH - 2)) / SIDE);
          }
          indices.push(at, at + 1, at + 2, at, at + 2, at + 3);
        };
        let a = -wide / 2;
        const c = DEEP / 2, high = TOP - FOOT;
        const piece = (w: number, kind: SignPanel['kind'], letter: string) => { face([a, FOOT, c], [w, 0, 0], [0, high, 0], [0, 0, 1], kind, letter); a += w; };
        for (const { kind, text } of sign.panels) {
          piece(ROOM, kind, ' ');
          for (const letter of text) piece(LETTER, kind, letter);
          piece(ROOM, kind, ' ');
        }
        const w = wide / 2, dark = (from: [number, number, number], to: [number, number, number], up: [number, number, number], n: [number, number, number]) => face(from, to, up, n, 'location', ' ');
        dark([w, FOOT, -c], [-wide, 0, 0], [0, high, 0], [0, 0, -1]);
        dark([w, FOOT, c], [0, 0, -DEEP], [0, high, 0], [1, 0, 0]);
        dark([-w, FOOT, -c], [0, 0, DEEP], [0, high, 0], [-1, 0, 0]);
        dark([-w, TOP, c], [wide, 0, 0], [0, 0, -DEEP], [0, 1, 0]);
        for (const leg of [-w * 0.7, w * 0.7]) {
          dark([leg - 0.05, -0.1, 0], [0.1, 0, 0], [0, FOOT + 0.1, 0], [0, 0, 1]);
          dark([leg + 0.05, -0.1, 0], [-0.1, 0, 0], [0, FOOT + 0.1, 0], [0, 0, -1]);
        }
      }
      const mesh = new Mesh(`taxiwaySigns@${name}`, scene);
      Object.assign(new VertexData(), { positions, normals, uvs, indices }).applyToMesh(mesh);
      mesh.material = material!;
      mesh.position.set(cx, 0, cz);
      mesh.isPickable = false;
      mesh.freezeWorldMatrix();
      mesh.setEnabled(false); // until update says it is near
      tiles.set(name, { mesh, x: cx, z: cz, half });
    },
    setScenery(next: SceneryDetail) { reach = REACH[next]; },
    setEnabled(on: boolean) { enabled = on; if (!on) for (const { mesh } of tiles.values()) mesh.setEnabled(false); },
    update(x: number, z: number) {
      if (enabled) for (const t of tiles.values()) t.mesh.setEnabled(Math.max(Math.abs(x - t.x), Math.abs(z - t.z)) < t.half + reach);
    },
    dispose() {
      for (const name of [...tiles.keys()]) drop(name);
      material?.dispose(false, true);
    },
  };
}
