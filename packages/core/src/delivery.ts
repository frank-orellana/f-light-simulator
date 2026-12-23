import type { BuildTarget } from './place.ts';
import type { ContentItem } from './contentPlan.ts';

export interface Payload extends ContentItem {
  key: `race:${string}` | `scenery:${string}`;
  map: string;
  digest: string;
}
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
