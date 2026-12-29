// The model editor's calls to the builder's server (modelsApi.ts).
import type { Piece, Pieces } from '@f-light/core/model/mesh';
import { ModelError, parseModel, type Model } from '@f-light/core/model/model';
import { modelToJson } from '@f-light/core/model/modelJson';

async function answer<T>(res: Response): Promise<T> {
  const body = await res.json() as T & { error?: string };
  if (!res.ok) throw new Error(body.error ?? res.statusText);
  return body;
}

/** The models on disk, and what is wrong with those that cannot be read. */
export async function loadModels(): Promise<{ models: Model[]; problems: string[] }> {
  const models: Model[] = [], problems: string[] = [];
  for (const json of await answer<unknown[]>(await fetch('/builder-api/models'))) {
    try {
      models.push(parseModel(json));
    } catch (e) {
      if (!(e instanceof ModelError)) throw e;
      problems.push(`${String((json as { id?: unknown } | null)?.id)}: ${e.problems.join('; ')}`);
    }
  }
  return { models, problems };
}

/** A picture for materials: its file, bytes, and where it is from: 'own', a CC0 one's page, or none if not known. */
export interface Surface { file: string; bytes: number; from?: string }
export const pictureUrl = (file: string) => `/builder-api/surfaces/${encodeURIComponent(file)}`;
export const loadSurfaces = async () => answer<Surface[]>(await fetch('/builder-api/surfaces'));

/** Keeps a picture for materials, and where it is from: a CC0 one's page, or none for our own. Returns its file name. */
export const addSurface = async (name: string, picture: Blob, page: string) => answer<string>(
  await fetch(`/builder-api/surfaces/${encodeURIComponent(name)}?${new URLSearchParams({ page })}`, { method: 'POST', body: picture }),
);

/** A new model needs its Spanish name. */
export const saveModel = async (model: Model, spanish: string) => answer<{ saved: string; new: boolean }>(await fetch(`/builder-api/models/${model.id}?${new URLSearchParams({ es: spanish })}`, {
  method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: modelToJson(model),
}));

/** What keeps a model from being deleted: what uses it; lines of code that only mention its name. */
export interface InUse { uses: string[]; mentions: string[] }

/** Deletes a model and says where its files are kept; or what uses it, with nothing deleted. */
export async function deleteModel(id: string, mentionsChecked: boolean): Promise<{ kept: string } | InUse> {
  const res = await fetch(`/builder-api/models/${id}${mentionsChecked ? '?checked=1' : ''}`, { method: 'DELETE' });
  return res.status === 409 ? await res.json() as InUse : answer<{ kept: string }>(res);
}

/** What an outside file's pieces look like. */
export const loadPieces = async (file: string): Promise<Pieces> =>
  new Map(Object.entries(await answer<Record<string, Piece>>(await fetch(`/builder-api/pieces/${encodeURIComponent(file)}`))));

/** Hands an outside .glb to the server, which keeps it, and returns its first model file, not saved yet. */
export const importModel = async (id: string, file: File, about: Record<string, string>) => parseModel(await answer<unknown>(
  await fetch(`/builder-api/import/${encodeURIComponent(id)}?${new URLSearchParams(about)}`, { method: 'POST', body: file }),
));

const hot = (import.meta as ImportMeta & { hot?: { on(event: string, cb: () => void): void } }).hot;
/** Calls back when a model file changes on disk: an agent edited it, or another window saved. */
export const onModelsChanged = (changed: () => void) => hot?.on('models:changed', changed);
/** Calls back when there is a new model, or one less. */
export const onModelList = (changed: () => void) => hot?.on('models:list', changed);
