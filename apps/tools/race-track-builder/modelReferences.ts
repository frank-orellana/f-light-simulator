// What refers to a model, looked for before it is deleted (modelFiles.ts, docs/MODELS.md).
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { AIRCRAFT } from '../../../packages/core/src/aircraft.ts';

export interface References {
  /** What breaks without it: maps, courses and their drafts, models with a copy of it, aircraft, imports. */
  uses: string[];
  /** Lines of code and tests with its id in quotes, as file:line: a use, or only the same word. */
  mentions: string[];
}

const DATA = 'packages/core/src/data';

/** Whether an object anywhere in this data has the value under the key. Gates have kinds of their own. */
function holds(data: unknown, key: string, value: string): boolean {
  if (Array.isArray(data)) return data.some((d) => holds(d, key, value));
  if (typeof data !== 'object' || data === null) return false;
  return Object.entries(data).some(([k, v]) => (k === key && v === value) || (k !== 'gates' && holds(v, key, value)));
}

function jsonFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.json')).map((f) => join(dir, f)).sort();
}

export function referencesTo({ root, models }: { root: string; models: string }, id: string): References {
  const read = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'));
  const named = (file: string) => relative(root, file).replaceAll('\\', '/');
  const placed = [`${DATA}/maps`, `${DATA}/tracks`, 'content/drafts/maps', 'content/drafts/tracks'].flatMap((dir) => jsonFiles(join(root, dir)));
  const uses = [
    ...placed.filter((file) => holds(read(file), 'kind', id)).map(named),
    ...jsonFiles(models).filter((file) => file !== join(models, `${id}.json`) && holds(read(file), 'from', id)).map(named),
    ...AIRCRAFT.filter((a) => a.flight?.look.model === `aircraft/${id}`).map((a) => `aircraft ${a.id}`),
  ];
  const mentions: string[] = [];
  for (const line of quoted(root, id)) {
    const [, where, text] = /^(.+?:\d+):(.*)$/.exec(line)!;
    (text.includes(`data/models/${id}.json`) ? uses : mentions).push(where);
  }
  return { uses, mentions };
}

/** The lines with the id in quotes, alone or as a file's name: 'bench', "props/bench.glb". New files too. */
function quoted(root: string, id: string): string[] {
  const not = [`${DATA}/maps`, `${DATA}/tracks`, `${DATA}/models`, 'packages/core/src/model/models.ts', 'apps/tools/race-track-builder/src/i18n/modelNames.es.ts'];
  try {
    return execFileSync('git', [
      'grep', '--untracked', '-nIE', `['"\`]([^'"\`]*/)?${id}(-low|-medium|-ultra)?(\\.[a-z]+)?['"\`]`, '--', 'apps', 'packages', ...not.map((path) => `:!${path}`),
    ], { cwd: root, encoding: 'utf8', maxBuffer: 64e6 }).split('\n').filter(Boolean);
  } catch (e) {
    if ((e as { status?: number }).status === 1) return []; // none found
    throw e;
  }
}
