import { ref } from 'vue';
import type { ModelCategory, ModelTheme } from '@f-light/core/model/model';

/** What the catalogue shows besides a category: a set, or the models picked last. */
export type Shelf = ModelCategory | ModelTheme | 'recent';
export type Order = 'name' | 'size' | 'triangles';

/** What the catalogue last showed: it opens there again, to place one more from the same shelf. */
export const lastLooked: { query: string; shelf?: Shelf; order: Order } = { query: '', order: 'name' };

const KEY = 'track-builder:recent-models', MOST = 24;
function stored(): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((id) => typeof id === 'string') : [];
  } catch { return []; }
}
/** The models picked last, the latest first; kept in this browser. */
export const recent = ref(stored());
export function picked(id: string) {
  recent.value = [id, ...recent.value.filter((r) => r !== id)].slice(0, MOST);
  try { localStorage.setItem(KEY, JSON.stringify(recent.value)); } catch { /* private window: kept until it closes */ }
}
