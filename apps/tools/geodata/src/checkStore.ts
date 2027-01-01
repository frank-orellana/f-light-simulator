// Tries an online store end to end, with one small file of its own (releases/check.json):
//   pnpm --filter geodata check-store [test]
import { cacheControlOf, StoreConflict } from './place/releaseStore.ts';
import { r2Settings, R2_FILE } from './place/r2Store.ts';
import { addressOf, isStoreId, STORES } from './place/stores.ts';
import { help } from '../../../../scripts/help.ts';

help(import.meta.url);

const id = process.argv[2] ?? 'test';
if (!isStoreId(id) || id === 'practice') throw new Error(`no such online store: ${id}`);
const KEY = 'releases/check.json', COPY = 'releases/check-copy.json';
const data = Buffer.from(JSON.stringify({ checked: new Date().toISOString() }));
const store = STORES[id];
const need = (ok: unknown, why: string) => { if (!ok) throw new Error(why); };

const steps: [string, () => Promise<void>][] = [
  ['Settings', async () => need(r2Settings(id), `fill in every field of "${id}" in ${R2_FILE}`)],
  ['Write and read', async () => {
    await store.put(KEY, data);
    need((await store.get(KEY))?.data.equals(data), 'the file came back different');
  }],
  ['Replace only what was read', async () => {
    await store.put(KEY, data, (await store.get(KEY))!.tag);
    for (const tag of [null, '"0123456789abcdef0123456789abcdef"']) {
      const refused = await store.put(KEY, data, tag).then(() => false, (e: unknown) => { if (e instanceof StoreConflict) return true; throw e; });
      need(refused, 'a file that had changed was overwritten');
    }
  }],
  ['Copy', async () => {
    await store.copy(KEY, COPY);
    need((await store.get(COPY))?.data.equals(data), 'the copy is different');
  }],
  ['Players can download', async () => {
    const res = await fetch(`${addressOf(id)!.replace(/\/+$/, '')}/${KEY}?${Date.now()}`, { headers: { Origin: 'http://localhost:5173' } });
    need(res.ok, `${addressOf(id)} answers ${res.status}: is the domain connected to the bucket?`);
    need(Buffer.from(await res.arrayBuffer()).equals(data), 'the address gives another file');
    need(res.headers.get('access-control-allow-origin'), 'the game may not read it: add the CORS policy to the bucket (docs/CONTENT_RELEASES.md)');
    need(res.headers.get('cache-control') === cacheControlOf(KEY), `caching is "${res.headers.get('cache-control')}", not "${cacheControlOf(KEY)}": set the domain's Browser Cache TTL to Respect Existing Headers`);
  }],
];
for (const [name, step] of steps) {
  try {
    await step();
    console.log(`ok    ${name}`);
  } catch (e) {
    console.log(`FAIL  ${name}: ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
    break;
  }
}
