import { validateDb, type ControllerDb, type ControllerModel } from '@f-light/core/controllers/db';
import { LIST_OF, RECORD_KINDS, type AnyRecord, type Entry } from '@f-light/core/controllers/edit';
import { t } from '@web/i18n';

const FORMAT = 'f-light-controller-database';
const VERSION = 1;
const tr = t.controllerDb;

export interface PortableControllerFile {
  format: typeof FORMAT;
  version: typeof VERSION;
  scope: 'controller' | 'database';
  db: ControllerDb;
  images: Record<string, { mime: string; dataUrl: string }>;
}

export function makePortableFile(
  db: ControllerDb,
  scope: PortableControllerFile['scope'],
  modelId?: string,
  images: PortableControllerFile['images'] = {},
): PortableControllerFile {
  let data = db;
  if (scope === 'controller') {
    const model = db.models.find((m) => m.id === modelId);
    if (!model) throw new Error(tr.portableNotFound);
    const connectionIds = new Set(db.connections.filter((c) => c.modelId === model.id).map((c) => c.id));
    data = {
      models: [model],
      inputs: db.inputs.filter((i) => i.modelId === model.id),
      connections: db.connections.filter((c) => c.modelId === model.id),
      layouts: db.layouts.filter((l) => connectionIds.has(l.connectionId)),
      issues: db.issues.filter((i) => i.modelIds.includes(model.id)),
    };
  }
  const modelIds = new Set(data.models.map((m) => m.id));
  return {
    format: FORMAT,
    version: VERSION,
    scope,
    db: data,
    images: Object.fromEntries(Object.entries(images).filter(([id]) => modelIds.has(id))),
  };
}

export function parsePortableFile(text: string): PortableControllerFile {
  let value: unknown;
  try { value = JSON.parse(text); } catch { throw new Error(tr.portableInvalidJson); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(tr.portableInvalidFile);
  const file = value as Partial<PortableControllerFile>;
  const scope = file.scope;
  if (file.format !== FORMAT || file.version !== VERSION || (scope !== 'controller' && scope !== 'database')) {
    throw new Error(tr.portableUnsupported);
  }
  const checked = validateDb(file.db);
  if (!checked.ok) throw new Error(`${tr.portableInvalidData} ${checked.error}`);
  if (scope === 'controller' && checked.value.models.length !== 1) throw new Error(tr.portableOneController);
  if (!file.images || typeof file.images !== 'object' || Array.isArray(file.images)) throw new Error(tr.portableImagesInvalid);
  const modelIds = new Set(checked.value.models.map((m) => m.id));
  for (const [id, image] of Object.entries(file.images)) {
    if (!modelIds.has(id) || !image || typeof image.mime !== 'string'
      || !/^image\/(?:webp|jpeg|png)$/.test(image.mime)
      || typeof image.dataUrl !== 'string'
      || !new RegExp(`^data:${image.mime.replace('/', '\\/')};base64,[A-Za-z0-9+/]*={0,2}$`).test(image.dataUrl)) {
      throw new Error(tr.portableImageInvalid);
    }
  }
  for (const model of checked.value.models) {
    if (model.image && !file.images[model.id]) throw new Error(tr.portableImageMissing(model.name));
  }
  return { format: FORMAT, version: VERSION, scope, db: checked.value, images: file.images };
}

export function entriesToImport(file: PortableControllerFile, current: ControllerDb): { entries: Entry[]; skipped: number } {
  const entries: Entry[] = [];
  let skipped = 0;
  for (const kind of RECORD_KINDS) {
    const list = file.db[LIST_OF[kind]] as AnyRecord[];
    const currentIds = new Set((current[LIST_OF[kind]] as { id: string }[]).map((record) => record.id));
    for (const record of list) {
      if (currentIds.has(record.id)) {
        skipped++;
      } else {
        entries.push({ kind, value: record });
      }
    }
  }
  return { entries, skipped };
}

export function withoutImportedImage(model: ControllerModel): ControllerModel {
  const copy = { ...model };
  delete copy.image;
  return copy;
}

export async function blobFromDataUrl(dataUrl: string): Promise<Blob> {
  const response = await fetch(dataUrl);
  if (!response.ok) throw new Error(tr.portableImageReadFailed);
  return response.blob();
}

export function dataUrlFromBlob(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error(tr.portableImageReadFailed));
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error(tr.portableImageReadFailed));
    reader.readAsDataURL(blob);
  });
}

export function downloadPortableFile(file: PortableControllerFile, name: string) {
  const blob = new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' });
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = `${name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'controller-database'}.f-light-controller.json`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
