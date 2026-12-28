import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { appReturnUrl, type AppSignInStart } from '@f-light/core/appSignIn';
import type { AccountUser, ApiResult } from '../src/platform/account.ts';
import { signInFlow, type AppSignInSwap } from '../src/platform/signInFlow.ts';

const APP = 'com.flightsimulator.flight', CODE = 'c'.repeat(43);
const player: AccountUser = { id: 'u1', name: 'Ada', handle: null, email: 'ada@example.com', emailVerified: true, image: null };

function setUp(result: ApiResult<AccountUser> = { ok: true, data: player }) {
  const kept = new Map<string, string>(), opened: AppSignInStart[] = [], swaps: AppSignInSwap[] = [];
  const at = { now: 1000, opens: true, under13: false };
  const make = () => signInFlow({
    storage: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => { kept.set(k, v); }, removeItem: (k) => { kept.delete(k); } },
    open: async (start) => { if (!at.opens) throw new Error('no browser'); opened.push(start); },
    swap: async (proof) => { swaps.push(proof); return result; },
    now: () => at.now,
    refused: () => at.under13,
  });
  const back = (n = opened.length - 1) => appReturnUrl(APP, { state: opened[n]!.state, code: CODE });
  return { flow: make(), make, opened, swaps, at, back };
}

test('the answer to the last press is swapped with its verifier, once, also after a restart', async () => {
  const { flow, make, opened, swaps, back } = setUp();
  await flow.start('google');
  assert.equal(flow.pending()?.provider, 'google');
  const again = make();
  assert.deepEqual(await again.answer(back(), undefined), { provider: 'google', link: false, ok: true, user: player });
  const [{ code, verifier, link }] = swaps as [AppSignInSwap];
  assert.deepEqual({ code, link }, { code: CODE, link: undefined });
  assert.equal(createHash('sha256').update(verifier).digest('base64url'), opened[0]!.challenge);
  assert.equal(again.pending(), null);
  assert.equal(await again.answer(back(), undefined), null);
  assert.equal(swaps.length, 1);
});

test("nobody asked: a stranger's link says and does nothing", async () => {
  const { flow, swaps } = setUp();
  assert.equal(await flow.answer(appReturnUrl(APP, { state: 's'.repeat(43), code: CODE }), undefined), null);
  assert.equal(await flow.answer('https://example.com/', undefined), null);
  assert.equal(swaps.length, 0);
});

test('a second press replaces the first, whose answer is not taken', async () => {
  const { flow, swaps, back } = setUp();
  await flow.start('google');
  await flow.start('steam');
  assert.deepEqual(await flow.answer(back(0), undefined), { provider: 'steam', link: false, ok: false, code: 'app_sign_in_earlier' });
  assert.equal(swaps.length, 0);
  assert.equal((await flow.answer(back(1), undefined))?.ok, true);
});

test('cancelled there, cancelled here, too late, no browser: each can be tried again', async () => {
  const { flow, opened, swaps, at, back } = setUp();
  await flow.start('steam');
  const cancelled = await flow.answer(appReturnUrl(APP, { state: opened[0]!.state, error: 'cancelled' }), undefined);
  assert.deepEqual(cancelled, { provider: 'steam', link: false, ok: false, code: 'app_sign_in_cancelled' });
  await flow.start('steam');
  flow.cancel();
  assert.equal(await flow.answer(back(), undefined), null);
  await flow.start('steam');
  at.now += 11 * 60_000;
  assert.equal(flow.pending(), null);
  assert.deepEqual(await flow.answer(back(), undefined), { provider: 'steam', link: false, ok: false, code: 'expired_app_sign_in' });
  at.opens = false;
  await assert.rejects(flow.start('steam'), /no browser/);
  assert.equal(flow.pending(), null);
  assert.equal(swaps.length, 0);
});

test('it is linked only to the player who pressed, and signs in only where nobody is', async () => {
  const { flow, swaps, back } = setUp();
  for (const [link, signedIn] of [['u1', undefined], ['u1', 'u2'], [undefined, 'u2']] as const) {
    await flow.start('google', { link });
    assert.deepEqual(await flow.answer(back(), signedIn), { provider: 'google', link: !!link, ok: false, code: 'invalid_app_sign_in' });
  }
  assert.equal(swaps.length, 0);
  await flow.start('google', { link: 'u1' });
  assert.equal((await flow.answer(back(), 'u1'))?.ok, true);
  assert.equal(swaps[0]?.link, 'u1');
});

test('"I\'m under 13": the answer of a browser already open is not taken, and no sign-in starts', async () => {
  const { flow, opened, swaps, at, back } = setUp();
  await flow.start('google');
  at.under13 = true;
  assert.equal(await flow.answer(back(), undefined), null);
  await flow.start('steam');
  assert.equal(opened.length, 1);
  at.under13 = false; // somebody else uses the device
  assert.equal(flow.pending(), null);
  assert.equal(await flow.answer(back(), undefined), null);
  assert.equal(swaps.length, 0);
});

test("the server's refusal is passed on", async () => {
  const { flow, back } = setUp({ ok: false, code: 'account_not_linked', status: 403 });
  await flow.start('google');
  assert.deepEqual(await flow.answer(back(), undefined), { provider: 'google', link: false, ok: false, code: 'account_not_linked' });
});
