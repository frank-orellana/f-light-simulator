// The groups collapsed in the model editor's list, kept in this browser for each model.
const keyOf = (id: string) => `f-light.builder.collapsed.${id}`;

export function readCollapsed(id: string): Set<string> {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(keyOf(id)) ?? '[]');
    return new Set(Array.isArray(list) ? list.filter((path) => typeof path === 'string') : []);
  } catch { return new Set(); }
}
export function keepCollapsed(id: string, groups: ReadonlySet<string>) {
  try {
    if (groups.size) localStorage.setItem(keyOf(id), JSON.stringify([...groups]));
    else localStorage.removeItem(keyOf(id));
  } catch { /* private window: kept until it closes */ }
}
