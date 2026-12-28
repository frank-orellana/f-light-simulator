import assert from 'node:assert/strict';
import { test } from 'node:test';
import { atComputer, followComputer } from '../src/platform/devServer.ts';

const CABLE = '192.168.0.10', WIFI = '192.168.0.11';
const its = { addresses: [CABLE, WIFI], api: `http://${CABLE}:5173/api`, updates: `http://${CABLE}:4320` };

/** A page whose requests are answered by the addresses that are up. */
function page(up: Record<string, unknown>) {
  const asked: string[] = [];
  const fetch = async (input: string | URL | Request) => {
    const url = new URL(input as string);
    asked.push(url.href);
    if (!(url.hostname in up)) throw new TypeError('fetch failed');
    return Response.json(url.pathname.endsWith('/health') ? up[url.hostname] : { from: url.hostname });
  };
  const beacons: string[] = [];
  return { fetch: fetch as typeof globalThis.fetch, navigator: { sendBeacon: (url: string | URL) => beacons.push(String(url)) > 0 }, asked, beacons };
}
const from = async (res: Promise<Response>) => ((await (await res).json()) as { from: string }).from;

test('the page asks the first address, the backup when that is gone, and other sites as ever', async () => {
  const both = page({ [CABLE]: { ok: true }, [WIFI]: { ok: true } });
  followComputer(its, both);
  assert.equal(await from(both.fetch(`http://${CABLE}:5173/places-dev/index.json?drafts`)), CABLE);

  const wifi = page({ [WIFI]: { ok: true }, 'example.com': {} });
  followComputer(its, wifi);
  assert.equal(await from(wifi.fetch(`http://${CABLE}:5173/places-dev/index.json?drafts`)), WIFI);
  assert.equal(wifi.asked.at(-1), `http://${WIFI}:5173/places-dev/index.json?drafts`);
  assert.equal(await atComputer(`http://${CABLE}:4320/dev.apk`), `http://${WIFI}:4320/dev.apk`);
  wifi.navigator.sendBeacon(`http://${CABLE}:5173/api/v1/telemetry`);
  assert.deepEqual(wifi.beacons, [`http://${WIFI}:5173/api/v1/telemetry`]);
  assert.equal(await from(wifi.fetch('https://example.com/a')), 'example.com');
});

test('another program at an address is not our computer, and with none the request fails', async () => {
  const router = page({ [CABLE]: { hello: 'router' }, [WIFI]: { ok: true } });
  followComputer(its, router);
  assert.equal(await from(router.fetch(`http://${CABLE}:5173/a`)), WIFI);

  const none = page({});
  followComputer(its, none);
  await assert.rejects(none.fetch(`http://${CABLE}:5173/a`), /No answer/);
  assert.equal(await atComputer(`http://${CABLE}:4320/`), `http://${CABLE}:4320/`);
});
