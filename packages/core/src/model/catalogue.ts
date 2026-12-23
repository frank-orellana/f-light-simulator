// Finding a model among many (docs/MODELS.md, "The catalogue"): by words of its name and by its category.
import type { MapObjects } from '../props.ts';
import type { ModelCategory } from './model.ts';

export interface CatalogueEntry {
  id: string;
  /** As people read it, in their language. */
  name: string;
  category?: ModelCategory;
  /** Its category's name, which finds it too. */
  categoryName?: string;
}

/** Which places (courses, maps) use each model, by its id: what a build that has one of them carries. */
export function usesOf(places: readonly { name: string; objects?: Pick<MapObjects, 'objects'> }[]): Map<string, string[]> {
  const uses = new Map<string, string[]>();
  for (const { name, objects } of places) {
    for (const kind of new Set(objects?.objects.map((o) => o.kind))) uses.set(kind, [...(uses.get(kind) ?? []), name]);
  }
  return uses;
}

const INITIALS = /\b(rc|fpv|gt|tv)\b/g;

/** 'crawlTunnel' as words: 'Crawl tunnel'. */
export const wordsOfId = (id: string) => {
  const words = id.replace(/([a-z])([A-Z0-9])/g, '$1 $2').replace(/([0-9])([A-Z])/g, '$1 $2').toLowerCase()
    .replace(INITIALS, (w) => w.toUpperCase());
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** Without capitals or accents, so 'arbol' finds 'Árbol'. */
const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/**
 * The entries every word of the query is in: in the name, the id or the category's name. Names that
 * start with it come first, then those with a word that does, then the rest, each by name.
 */
export function searchCatalogue<T extends CatalogueEntry>(entries: readonly T[], query: string, category?: ModelCategory): T[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  const rank = (e: T) => {
    const name = plain(e.name), all = `${name} ${plain(wordsOfId(e.id))} ${plain(e.id)} ${plain(e.categoryName ?? '')}`;
    if (!words.every((w) => all.includes(w))) return undefined;
    if (!words.length || name.startsWith(words[0])) return 0;
    return ` ${all}`.includes(` ${words[0]}`) ? 1 : 2;
  };
  return entries
    .flatMap((e) => {
      const r = category && e.category !== category ? undefined : rank(e);
      return r === undefined ? [] : [{ e, r }];
    })
    .sort((a, b) => a.r - b.r || a.e.name.localeCompare(b.e.name, undefined, { numeric: true }))
    .map(({ e }) => e);
}
