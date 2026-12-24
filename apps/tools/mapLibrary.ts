import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import '../../packages/core/src/model/models.ts'; // every kind a map can place
import { OBJECTS_VERSION, parseMapObjects } from '../../packages/core/src/props.ts';

export const MAP_ID = /^[a-z0-9][a-z0-9_-]{0,95}$/;
export function mapFiles(root: string, id: string) {
  if (!MAP_ID.test(id)) throw new Error('map');
  return {
    path: join(root, 'content/drafts/maps', id + '.json'),
    released: join(root, 'packages/core/src/data/maps', id, 'objects.json'),
  };
}

const digest = (s: string) => createHash('sha256').update(s.replaceAll('\r\n', '\n')).digest('hex');
export function mapEntry(root: string, id: string) {
  const files = mapFiles(root, id);
  const raw = existsSync(files.path) ? readFileSync(files.path, 'utf8') : '';
  const text = existsSync(files.released) ? readFileSync(files.released, 'utf8') : '';
  const base = text ? digest(text) : null;
  const live = text ? parseMapObjects(JSON.parse(text)) : { map: id, version: OBJECTS_VERSION, objects: [], roads: [] };
  const draft = raw ? JSON.parse(raw) : null;
  const layer = draft ? parseMapObjects(draft.layer) : live;
  if (layer.map !== id || live.map !== id) throw new Error('map');
  return { layer, live, base,
    /** The released layer the draft began from, to compare with, and its digest; null: no draft. */
    from: draft?.from ? parseMapObjects(draft.from) : null, began: (draft?.base ?? null) as string | null,
    token: digest(JSON.stringify([base, digest(raw)])),
    paired: typeof draft?.paired === 'string' ? draft.paired as string : null, draft: !!draft, stale: !!draft && draft.base !== base };
}

export function mapLibrary(root: string) {
  const ids = new Set<string>();
  const dir = join(root, 'content/drafts/maps');
  if (existsSync(dir)) for (const f of readdirSync(dir)) if (f.endsWith('.json')) ids.add(f.slice(0, -5));
  for (const id of readdirSync(join(root, 'packages/core/src/data/maps'))) {
    if (MAP_ID.test(id) && existsSync(mapFiles(root, id).released)) ids.add(id);
  }
  return [...ids].map(id => mapEntry(root, id));
}
