// What a parked airliner (parkedAirliners.ts) is drawn as, in one mesh. No Babylon here: a worker makes them (airlinerWorker.ts).
import { airlinerModel, paintedMaterial } from '@f-light/core/model/airliners';
import { withoutCovered } from '@f-light/core/model/covered';
import { modelMeshes } from '@f-light/core/model/mesh';
import type { StandSize } from '@f-light/core/worldAeroways';

/** far: one plain shape for every size, the narrow one's; else a size in low or in full. */
export type AirlinerKind = 'far' | `${StandSize} ${'low' | 'high'}`;
export interface AirlinerShape { positions: Float32Array<ArrayBuffer>; normals: Float32Array<ArrayBuffer>; colors: Float32Array<ArrayBuffer>; indices: Uint32Array<ArrayBuffer> }

/** What of the narrow one's low model stands for every size far off. */
const FAR_PARTS = ['fuselagePlain', 'wingPlain', 'finPlain', 'tailplanePlain'];
/** The models' paints under the game's sun are lighter than their own. */
export const DIM = 0.8;
/** What has this for red takes its instance's paint: every colour in one draw. */
const PAINTED = -1;

/** Takes 10 to 130 ms on a PC: not for the game's own thread. */
export function airlinerShape(kind: AirlinerKind): AirlinerShape {
  const [size, detail] = (kind === 'far' ? 'narrow low' : kind).split(' ') as [StandSize, 'low' | 'high'];
  const model = airlinerModel(size), painted = paintedMaterial(model), positions: number[] = [], normals: number[] = [], colors: number[] = [], indices: number[] = [];
  // A square-edged body will do far off.
  const plain = () => ({ ...model, parts: model.parts.filter((p) => FAR_PARTS.includes(p.id))
    .map((p) => (p.shape === 'loft' ? { ...p, sections: p.sections.map((s) => ({ ...s, round: 0 })) } : p)) });
  for (const part of kind === 'far' ? modelMeshes(plain(), 'low') : withoutCovered(modelMeshes(model, detail).filter((p) => p.seen !== 'never'), model.materials)) {
    const from = positions.length / 3, [r, g, b] = [1, 3, 5].map((k) => parseInt(model.materials[part.material].colour.slice(k, k + 2), 16) / 255 * DIM);
    for (const v of part.positions) positions.push(v);
    for (const v of part.normals) normals.push(v);
    for (let i = 0; i < part.positions.length; i += 3) colors.push(part.material === painted ? PAINTED : r, g, b, 1);
    for (const i of part.indices) indices.push(i + from);
  }
  return { positions: new Float32Array(positions), normals: new Float32Array(normals), colors: new Float32Array(colors), indices: new Uint32Array(indices) };
}
