import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { fetchAnswer } from '../src/platform/fetchAnswer.ts';

test('a server that says nothing is given up, one that sends slowly is not', async () => {
  const server = createServer((req, res) => {
    if (req.url === '/silent') return;
    res.write('slow');
    setTimeout(() => res.end('ly'), 400);
  });
  await new Promise<void>((up) => { server.listen(0, '127.0.0.1', up); });
  const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    await assert.rejects(fetchAnswer(`${at}/silent`, undefined, 200), /No answer in 0.2 s/);
    assert.equal(await (await fetchAnswer(`${at}/slow`, undefined, 200)).text(), 'slowly');
  } finally {
    server.closeAllConnections();
    server.close();
  }
});
