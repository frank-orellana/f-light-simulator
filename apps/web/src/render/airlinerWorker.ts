// Makes the parked airliners' shapes for parkedAirliners.ts, apart from the game's own thread: there the first ones held a frame for
// 26 ms, and those in full, as one came near, for 100 to 140.
import { airlinerShape, type AirlinerKind, type AirlinerShape } from './airlinerShape';

export interface ShapeAnswer { kind: AirlinerKind; shape: AirlinerShape }
const port = self as unknown as { onmessage: (event: MessageEvent<AirlinerKind>) => void; postMessage(answer: ShapeAnswer, moved: Transferable[]): void };
port.onmessage = ({ data: kind }) => {
  const shape = airlinerShape(kind);
  port.postMessage({ kind, shape }, [shape.positions.buffer, shape.normals.buffer, shape.colors.buffer, shape.indices.buffer]);
};
