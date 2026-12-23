// The game starts with no models and adds those its maps use. In a process that never imports the
// tools' full list: that would put every model in the catalogue first.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { findModel, PROPS } from '@f-light/core/props';
import type { Delivery } from '@f-light/core/delivery';

const dist = mkdtempSync(join(tmpdir(), 'model-content-')), remote = mkdtempSync(join(tmpdir(), 'model-remote-'));
execFileSync(process.execPath, ['--input-type=module', '-e', `
  const { deliveryPlan, readSource, readTargets, releasedContent, writeContent } = await import(${JSON.stringify(new URL('../../tools/delivery.ts', import.meta.url).href)});
  const root = ${JSON.stringify(join(import.meta.dirname, '../../..'))}, { index } = readSource(root);
  const content = releasedContent(root, index, { ...readTargets(root), 'race:town-karting': [], 'race:town-strip-loop': [], 'scenery:town': [] });
  writeContent(${JSON.stringify(dist)}, content, deliveryPlan(index, content, 'web').delivery);
  writeContent(${JSON.stringify(remote)}, content, deliveryPlan(index, content, 'dev').delivery);
`]);

test('a downloaded course brings the models it places, and its size counts them', async (t) => {
  let refuse = '';
  t.mock.method(globalThis, 'fetch', async (path: string) => {
    if (refuse && path.includes(refuse)) throw new Error('offline');
    return new Response(path.startsWith('remote/') ? readFileSync(join(remote, path.slice('remote/'.length))) : readFileSync(join(dist, path)));
  });
  const { installCourse, loadCourses, downloadBytes, optionalCourses, mapScenery } = await import('../src/platform/courseContent.ts');
  assert.ok(PROPS.every((k) => k.placement === 'road'), 'none to start with');
  await loadCourses('remote');
  const { files } = JSON.parse(readFileSync(join(dist, 'content/index.json'), 'utf8')) as Delivery;
  const layer = files.find((f) => f.key === 'scenery:town')!, course = optionalCourses.find((f) => f.key === 'race:town-karting')!;
  const models = files.filter((f) => [...layer.requires, ...course.requires].some((r) => r.key === f.key && r.key.startsWith('asset:')));
  assert.ok(models.length > 2 && models.every((f) => !f.bundled));
  assert.equal(downloadBytes(course), [course, layer, ...models].reduce((n, f) => n + f.bytes, 0));

  // One model that does not arrive: no course, rather than one with things missing.
  refuse = models[0].digest;
  await assert.rejects(installCourse(course), /offline/);
  refuse = '';
  assert.equal((await installCourse(course))?.id, 'town-karting');
  assert.ok((await mapScenery('town'))!.objects.every((o) => findModel(o.kind)));
  assert.equal(downloadBytes(course), course.bytes);
});
