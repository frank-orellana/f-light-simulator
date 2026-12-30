// The maps' pictures in the game's list of maps (docs/CONTENT_RELEASES.md, "Pictures of the maps"). They are kept
// in Git, in previews/<slug>.webp, apart from the builds: `pnpm map-previews` takes one, and no place is built, gets
// another version or is downloaded again for it. An index names a map's picture by its contents, beside itself:
// previews/<slug>-<first 8 of its SHA-256>.webp, so an address never changes what it holds.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { PlaceIndex } from './manifest.ts';

/** Twice as wide as a card of the list on most screens. */
export const PREVIEW_SIZE = { width: 640, height: 360 };
const QUALITY = 60;

export interface Preview { name: string; data: Buffer }

const folderOf = (repo: string) => path.join(repo, 'apps/tools/geodata/previews');

/** A map's picture; undefined: none was taken. */
export function previewOf(repo: string, slug: string): Preview | undefined {
  const file = path.join(folderOf(repo), `${slug}.webp`);
  if (!existsSync(file)) return undefined;
  const data = readFileSync(file);
  return { name: `previews/${slug}-${createHash('sha256').update(data).digest('hex').slice(0, 8)}.webp`, data };
}

/** A line of an index, with the picture the map has now. */
export function withPreview<T extends { slug: string; preview?: string }>(repo: string, { preview: _, ...entry }: T): Omit<T, 'preview'> & { preview?: string } {
  const now = previewOf(repo, entry.slug);
  return { ...entry, ...(now && { preview: now.name }) };
}

/** Writes the pictures an index names into its folder. */
export function writePreviews(repo: string, folder: string, { places }: PlaceIndex): void {
  for (const { slug, preview } of places) {
    const now = preview && previewOf(repo, slug);
    if (!now || now.name !== preview || existsSync(path.join(folder, preview))) continue;
    mkdirSync(path.join(folder, 'previews'), { recursive: true });
    writeFileSync(path.join(folder, preview), now.data);
  }
}

/** Removes the pictures beside an index that it does not name. */
export function prunePreviews(folder: string, { places }: Pick<PlaceIndex, 'places'>): void {
  const dir = path.join(folder, 'previews'), named = new Set(places.map((p) => p.preview));
  if (!existsSync(dir)) return;
  for (const file of readdirSync(dir)) if (!named.has(`previews/${file}`)) rmSync(path.join(dir, file));
}

/** Makes a screenshot of the game a map's picture. */
export async function savePreview(repo: string, slug: string, screenshot: Buffer): Promise<Preview> {
  const { width, height } = PREVIEW_SIZE, { default: sharp } = await import('sharp'); // only here: the index's readers do without
  const data = await sharp(screenshot).resize(width, height, { fit: 'cover' }).webp({ quality: QUALITY, effort: 6, smartSubsample: true }).toBuffer();
  mkdirSync(folderOf(repo), { recursive: true });
  writeFileSync(path.join(folderOf(repo), `${slug}.webp`), data);
  return previewOf(repo, slug)!;
}
