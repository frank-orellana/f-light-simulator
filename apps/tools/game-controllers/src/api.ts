// The dev screen's calls to /v1/controllers (apps/server/README.md, "Controller database").
import type { ControllerDb } from '@f-light/core/controllers/db';
import type { CheckKind, CheckRecord, OwnerChecks } from '@f-light/core/controllers/checks';
import type { AnyRecord, RecordKind } from '@f-light/core/controllers/edit';

const API = import.meta.env.VITE_API_URL;
const BASE = API ? `${API}/v1/controllers` : '';

/** A saved setup and the controller players connected, as the server lists them. */
export interface Seen {
  key: string; installs: number; lastAt: number; ids: string[]; detectedType: string | null; modelId: string | null;
  saved: { id?: string; browser?: string; standard?: boolean; axes?: number; buttons?: number; controllerType: string; layout?: Record<string, { channel: number; sign?: 1 | -1; hat?: 'x' | 'y' }>; installs: number; names?: string[]; lastAt?: number }[];
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, detail?: string) {
    super(detail ? `${code}: ${detail}` : code);
    this.status = status;
    this.code = code;
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  if (!BASE) throw new ApiError(0, 'no_server');
  return answer<T>(await fetch(BASE + path, init));
}
async function answer<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = await res.json().catch(() => ({})) as { error?: string; detail?: string };
    throw new ApiError(res.status, body.error ?? String(res.status), body.detail);
  }
  return res.json() as Promise<T>;
}

const sendJson = (method: string, body: unknown): RequestInit =>
  ({ method, body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });

export const api = {
  report: (kind: string, token: string) => call<(string | number | null)[][]>(`/reports/${kind}`, {
    headers: token ? { authorization: `Bearer ${token}` } : {},
    cache: 'no-store', redirect: 'error',
  }),
  all: () => call<ControllerDb>(''),
  seen: () => call<Seen[]>('/seen'),
  /** What the owner checked, answered and has: kept beside the database (core checks.ts). */
  checks: () => call<OwnerChecks>('/checks'),
  putCheck: (kind: CheckKind, record: CheckRecord) => call<CheckRecord>(`/checks/${kind}`, sendJson('PUT', record)),
  removeCheck: (kind: CheckKind, id: string) => call<{ removed: number }>(`/checks/${kind}?id=${encodeURIComponent(id)}`, { method: 'DELETE' }),
  /** The controllers built into the game (gameFile.ts, this tool's dev server). */
  game: async () => answer<ControllerDb>(await fetch('/game-file')),
  /** Writes one controller into them, as it is shipped here now. */
  toGame: async (modelId: string) => answer<ControllerDb>(await fetch('/game-file', sendJson('POST', { modelId }))),
  /** modelId: only that controller's looked-up records. */
  seed: (modelId?: string) => call<{ written: number; kept: number }>(modelId ? `/seed?model=${encodeURIComponent(modelId)}` : '/seed', { method: 'POST' }),
  put: <T extends AnyRecord>(kind: RecordKind, record: T) => call<T>(`/records/${kind}`, sendJson('PUT', record)),
  remove: (kind: RecordKind, id: string) => call<{ removed: number }>(`/records/${kind}?id=${encodeURIComponent(id)}`, { method: 'DELETE' }),
  imageUrl: (modelId: string, updatedAt = 0) => `${BASE}/images/${encodeURIComponent(modelId)}?v=${updatedAt}`,
  putImage: (modelId: string, blob: Blob) =>
    call<AnyRecord>(`/images/${encodeURIComponent(modelId)}`, { method: 'PUT', body: blob, headers: { 'content-type': blob.type } }),
  getImage: async (modelId: string): Promise<Blob> => {
    if (!BASE) throw new ApiError(0, 'no_server');
    const res = await fetch(`${BASE}/images/${encodeURIComponent(modelId)}`);
    if (!res.ok) throw new ApiError(res.status, String(res.status));
    return res.blob();
  },
  removeImage: (modelId: string) => call<AnyRecord>(`/images/${encodeURIComponent(modelId)}`, { method: 'DELETE' }),
};

/** A photo made small enough to keep: at most 800 px a side, as webp (jpeg where webp is not made). */
export async function shrinkImage(file: File, max = 800): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = (type: string) => new Promise<Blob | null>((ok) => canvas.toBlob(ok, type, 0.85));
  const webp = await blob('image/webp');
  return webp?.type === 'image/webp' ? webp : (await blob('image/jpeg'))!;
}
