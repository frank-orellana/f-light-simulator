import { validateDb, type ControllerDb, type ControllerModel } from '@f-light/core/controllers/db';
import { CHECK_KINDS, CHECK_LIST_OF, checkRefersTo, emptyChecks, validateCheckRecord, type CheckEntry, type CheckRecord, type OwnerChecks } from '@f-light/core/controllers/checks';
import { LIST_OF, RECORD_KINDS, type AnyRecord, type Entry } from '@f-light/core/controllers/edit';
import { t } from './i18n';

const FORMAT = 'f-light-controller-database';
const VERSION = 2;
const tr = t.controllerDb;

export interface PortableControllerFile {
  format: typeof FORMAT;
  version: typeof VERSION;
  scope: 'controller' | 'database';
  db: ControllerDb;
  images: Record<string, { mime: string; dataUrl: string }>;
  /** What the owner checked, answered and has: only in a whole database's file. */
  checks?: OwnerChecks;
}

export function makePortableFile(
  db: ControllerDb,
  scope: PortableControllerFile['scope'],
  modelId?: string,
  images: PortableControllerFile['images'] = {},
  checks?: OwnerChecks,
): PortableControllerFile {
  let data = db;
  if (scope === 'controller') {
    const model = db.models.find((m) => m.id === modelId);
    if (!model) throw new Error(tr.portableNotFound);
    const layouts = db.layouts.filter((l) => l.modelId === model.id);
    const layoutIds = new Set(layouts.map((l) => l.id));
    data = {
      models: [model],
      inputs: db.inputs.filter((i) => i.modelId === model.id),
      layouts,
      mappings: db.mappings.filter((m) => layoutIds.has(m.layoutId)),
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
    ...(scope === 'database' && checks && { checks }),
  };
}

/** The checks in a file, each about something in it; none in a file without them. */
function parseChecks(value: unknown, db: ControllerDb): OwnerChecks | undefined {
  if (value === undefined) return undefined;
  const out = emptyChecks();
  for (const kind of CHECK_KINDS) {
    const list = (value as Record<string, unknown> | null)?.[CHECK_LIST_OF[kind]];
    if (!Array.isArray(list)) throw new Error(`${tr.portableInvalidData} checks`);
    for (const record of list) {
      const checked = validateCheckRecord(kind, record);
      if (!checked.ok) throw new Error(`${tr.portableInvalidData} ${checked.error}`);
      // One about a layout or input removed since says nothing any more.
      if (checkRefersTo(db, kind, checked.value)) (out[CHECK_LIST_OF[kind]] as CheckRecord[]).push(checked.value);
    }
  }
  return out;
}

/** The checks to put in: those there are none of here. */
export const checksToImport = (file: PortableControllerFile, current: OwnerChecks | null): CheckEntry[] =>
  CHECK_KINDS.flatMap((kind) => {
    const had = new Set((current?.[CHECK_LIST_OF[kind]] ?? []).map((r) => r.id));
    return (file.checks?.[CHECK_LIST_OF[kind]] ?? []).filter((r) => !had.has(r.id)).map((value) => ({ kind, value }));
  });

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
  const checks = scope === 'database' ? parseChecks(file.checks, checked.value) : undefined;
  return { format: FORMAT, version: VERSION, scope, db: checked.value, images: file.images, ...(checks && { checks }) };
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
