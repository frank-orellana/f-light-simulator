import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clickedLinkOut, installLinksOut, linkOut } from '../src/platform/linksOut.ts';

const APP = 'https://localhost';

test('https links to other sites go to the phone browser', () => {
  assert.equal(linkOut('https://example.com/guide?x=1', APP), 'https://example.com/guide?x=1');
});

test('the game\'s own pages stay in the app', () => {
  assert.equal(linkOut('/privacy', APP), undefined);
  assert.equal(linkOut('https://localhost/privacy', APP), undefined);
  assert.equal(linkOut('#', APP), undefined);
});

test('anything but plain https is left to the page', () => {
  for (const href of [undefined, null, '', '#', 'http://example.com', 'javascript:alert(1)', 'mailto:a@b.c',
    'file:///etc/hosts', 'intent://x', 'https://user:pass@example.com', 'https://']) {
    assert.equal(linkOut(href, APP), undefined, String(href));
  }
});

const anchor = (href: string, extra: { target?: string; download?: boolean } = {}) => ({
  href: new URL(href, APP).href,
  target: extra.target ?? '',
  hasAttribute: (name: string) => name === 'download' && !!extra.download,
});
const click = (a: ReturnType<typeof anchor> | null, over: Partial<{ button: number; defaultPrevented: boolean }> = {}) => ({
  defaultPrevented: false, button: 0,
  ...over,
  target: { closest: () => a },
  preventDefault() {},
});

test('a click on a link out is taken; other clicks are not', () => {
  assert.equal(clickedLinkOut(click(anchor('https://example.com')), APP), 'https://example.com/');
  assert.equal(clickedLinkOut(click(anchor('https://example.com', { target: '_blank' })), APP), 'https://example.com/');
  assert.equal(clickedLinkOut(click(anchor('/setup', { target: '_blank' })), APP), undefined);
  assert.equal(clickedLinkOut(click(anchor('/setup')), APP), undefined);
  assert.equal(clickedLinkOut(click(anchor('#')), APP), undefined);
  assert.equal(clickedLinkOut(click(anchor('https://example.com', { download: true })), APP), undefined);
  assert.equal(clickedLinkOut(click(anchor('https://example.com'), { button: 1 }), APP), undefined);
  assert.equal(clickedLinkOut(click(anchor('https://example.com'), { defaultPrevented: true }), APP), undefined);
  assert.equal(clickedLinkOut(click(null), APP), undefined);
});

test('installed, clicks and window.open go to the opener, and stop puts things back', async () => {
  const opened: string[] = [];
  const pageOpens: unknown[][] = [];
  let listener: ((e: unknown) => void) | undefined;
  const pageOpen = function (this: unknown, ...a: unknown[]) { pageOpens.push([this === win, ...a]); return null; };
  const win = {
    location: { origin: APP },
    open: pageOpen,
    document: {
      addEventListener: (_: string, f: (e: unknown) => void) => { listener = f; },
      removeEventListener: () => { listener = undefined; },
    },
  };
  const stop = installLinksOut((error) => assert.fail(String(error)), async (url) => { opened.push(url); }, win as unknown as Window);

  let prevented = false;
  listener?.({ ...click(anchor('https://example.com/shop')), preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(win.open('https://example.com/policy', '_blank'), null);
  win.open('/in-game', '_blank');
  assert.deepEqual(opened, ['https://example.com/shop', 'https://example.com/policy']);
  assert.deepEqual(pageOpens, [[true, '/in-game', '_blank', undefined]]);

  stop();
  assert.equal(listener, undefined);
  assert.equal(win.open, pageOpen);
});
