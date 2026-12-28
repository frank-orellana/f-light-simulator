// The one-time move of a database's controller records from connections and layouts to layouts and
// browser mappings (docs/CONTROLLER_LAYOUTS.md, "Moving the data"). To be deleted, with its test and
// its call in controllerStore.ts, once the owner's database has been moved (docs/todo/controllers.md).
import type { BrowserMapping, ControllerLayout, MappingFor } from '@f-light/core/controllers/db';
import { isAnyBrowser, sameAsAnyBrowser } from '@f-light/core/controllers/layouts';
import type { D1Like } from './types.ts';

type OldConnection = Omit<ControllerLayout, 'names'>;
type OldLayout = Omit<BrowserMapping, 'layoutId' | 'when' | 'absent'> & { connectionId: string; match: MappingFor & { key: string; ids?: string[] } };
interface Row { kind: string; body: string }

const COUNTS = ['standard', 'axes', 'buttons'] as const;
const WHEN = ['browser', 'minVersion', 'maxVersion', 'os', 'platform', ...COUNTS] as const;
const only = (m: MappingFor, keys: readonly (typeof WHEN)[number][]): MappingFor =>
  Object.fromEntries(keys.filter((k) => m[k] !== undefined).map((k) => [k, m[k]]));
const inChromium = (w: MappingFor) => w.browser !== undefined && ['chromium', 'chrome', 'edge', 'opera'].includes(w.browser);

/** The mapping to make a layout's default: one tried on the real controller in Chrome, a shipped one
 *  first, then in a page rather than the desktop app, and on Windows. None: nothing was tried there. */
function triedInChrome(mappings: readonly BrowserMapping[]): BrowserMapping | undefined {
  const rank = ({ status, when }: BrowserMapping) => (status === 'shipped' ? 4 : 0)
    + (when.platform === undefined || when.platform === 'web' ? 2 : 0) + (when.os === undefined || when.os === 'windows' ? 1 : 0);
  return mappings.filter((m) => m.tested && m.channels.length && (inChromium(m.when) || isAnyBrowser(m.when)))
    .sort((a, b) => rank(b) - rank(a))[0];
}

/** One layout's mappings with Chrome's as the one for any browser, and in the others only what differs
 *  from it. Where Chromium on the same system says something else, or an untried default did, Chrome's wins. */
function settled(mappings: BrowserMapping[]): BrowserMapping[] {
  const best = triedInChrome(mappings);
  if (!best) return mappings;
  // One that names no browser is the default as it is: the Quest remotes' stays for WebXR.
  const any: BrowserMapping = isAnyBrowser(best.when) ? best : { ...best, when: only(best.when, COUNTS) };
  const others = mappings.filter((m) => m !== best).flatMap((m) => {
    if (isAnyBrowser(m.when) && m.when.platform === undefined) return [];
    const noCounts = COUNTS.every((k) => m.when[k] === undefined);
    if (!noCounts && COUNTS.some((k) => m.when[k] !== any.when[k])) return [m]; // numbered its own way
    if (inChromium(m.when) && m.when.os === best.when.os) return [];
    const here = { ...m, when: { ...m.when, ...only(any.when, COUNTS) } };
    const channels = m.channels.filter((c) => !sameAsAnyBrowser({ mappings: [any, here] }, here, c.input));
    return channels.length ? [{ ...here, channels }] : [];
  });
  return [any, ...others];
}

/** Each connection as a layout, with every name its layouts matched, and its old layouts as mappings. */
export function movedLayouts(connections: OldConnection[], old: OldLayout[]): { layouts: ControllerLayout[]; mappings: BrowserMapping[] } {
  const layouts: ControllerLayout[] = [], mappings: BrowserMapping[] = [];
  for (const c of connections) {
    const own = old.filter((l) => l.connectionId === c.id);
    layouts.push({ ...c, names: [...new Set(own.flatMap((l) => [l.match.key, ...(l.match.ids ?? [])]))] });
    mappings.push(...settled(own.map(({ connectionId, match, ...rest }) => ({ ...rest, layoutId: connectionId, when: only(match, WHEN) }))));
  }
  return { layouts, mappings };
}

/** Moves the records if they are still the old ones, all in one batch, and gives them as they are now.
 *  Only while there are connections: "layout" is a kind before and after. */
export async function moveLayouts(db: D1Like, rows: Row[]): Promise<Row[]> {
  const of = <T>(kind: string) => rows.filter((r) => r.kind === kind).map((r) => JSON.parse(r.body) as T);
  const connections = of<OldConnection>('connection');
  if (!connections.length) return rows;
  const old = of<OldLayout>('layout');
  const { layouts, mappings } = movedLayouts(connections, old);
  const now = [...layouts.map((value) => ({ kind: 'layout', value })), ...mappings.map((value) => ({ kind: 'mapping', value }))];
  const drop = (kind: string, id: string) => db.prepare('DELETE FROM controller_records WHERE kind = ? AND id = ?').bind(kind, id);
  await db.batch([
    ...connections.map((c) => drop('connection', c.id)), ...old.map((l) => drop('layout', l.id)),
    ...now.map(({ kind, value }) => db.prepare('INSERT OR REPLACE INTO controller_records (kind, id, body, updated_at) VALUES (?, ?, ?, ?)')
      .bind(kind, value.id, JSON.stringify(value), value.updatedAt)),
  ]);
  return [...rows.filter((r) => r.kind !== 'connection' && r.kind !== 'layout'), ...now.map(({ kind, value }) => ({ kind, body: JSON.stringify(value) }))];
}
