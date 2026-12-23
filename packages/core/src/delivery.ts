import type { BuildTarget } from './place.ts';
import type { ContentItem } from './contentPlan.ts';

interface Digested extends ContentItem {
  digest: string;
}
/** A race or a map's scenery. */
export interface CoursePayload extends Digested {
  key: `race:${string}` | `scenery:${string}`;
  map: string;
}
/** A model file (docs/MODELS.md), required by what places it. */
export interface ModelPayload extends Digested {
  key: `asset:${string}`;
}
export type Payload = CoursePayload | ModelPayload;
export interface Delivery {
  schema: 1;
  target: BuildTarget | 'dev';
  files: (Payload & { bundled: boolean })[];
}
/** Never use a path supplied by a remote manifest. */
export function payloadPath(item: Pick<Payload, 'digest'>): string {
  if (!/^[0-9a-f]{64}$/.test(item.digest)) throw new Error('Invalid content digest');
  return 'content/' + item.digest + '.json';
}
