import assert from 'node:assert/strict';
import { test } from 'node:test';
import { askServer, serverChoice } from '../src/serverChoice.ts';

const CABLE = 'http://10.0.0.1:5173', WIFI = 'http://10.0.0.2:5173';
/** What each address does: ms until its answer; 'wrong': another server; missing: silence. */
type Net = Partial<Record<string, number | 'wrong'>>;
const never = new Promise<never>(() => {});
/** Time that passes by itself, as fast as it can. */
function clock() {
  let now = 0;
  const due: { at: number; go: () => void }[] = [];
  const wait = (ms: number) => new Promise<void>((go) => { due.push({ at: now + ms, go }); });
  const run = async (until: number) => {
    for (;;) {
      for (let i = 0; i < 20; i++) await Promise.resolve();
      due.sort((a, b) => a.at - b.at);
      if (!due.length || due[0].at > until) break;
      const { at, go } = due.shift()!;
      now = at;
      go();
    }
    now = until;
  };
  return { now: () => now, wait, run };
}
function setup(net: Net) {
  const time = clock(), asked: string[] = [];
  const choice = serverChoice([CABLE, WIFI], async (address) => {
    asked.push(address);
    const does = net[address];
    if (does === undefined) return never;
    if (does === 'wrong') return false;
    await time.wait(does);
    return true;
  }, time);
  const answerOf = async <T>(asking: Promise<T>, ms: number) => {
    let said: T | undefined, at = -1;
    const start = time.now();
    void asking.then((value) => { said = value; at = time.now() - start; });
    await time.run(start + ms);
    assert.notEqual(at, -1, `no answer in ${ms} ms`);
    return { said, at };
  };
  return { net, time, asked, choice, answerOf };
}

test('the first address that is there, in the order given', async () => {
  const cases: [string, Net, string | undefined, number][] = [
    ['first only', { [CABLE]: 20 }, CABLE, 20],
    ['second only', { [WIFI]: 20 }, WIFI, 1500],
    ['both', { [CABLE]: 20, [WIFI]: 5 }, CABLE, 20],
    ['first slow', { [CABLE]: 900, [WIFI]: 5 }, CABLE, 900],
    ['first too slow', { [CABLE]: 4000, [WIFI]: 5 }, WIFI, 1500],
    ['another server at the first', { [CABLE]: 'wrong', [WIFI]: 20 }, WIFI, 20],
    ['both late, on a busy computer', { [CABLE]: 3000, [WIFI]: 2500 }, WIFI, 2500],
    ['none', {}, undefined, 4000],
    ['another server at both', { [CABLE]: 'wrong', [WIFI]: 'wrong' }, undefined, 0],
  ];
  for (const [name, net, expected, ms] of cases) {
    const { choice, answerOf } = setup(net);
    assert.deepEqual(await answerOf(choice.current(), 5000), { said: expected, at: ms }, name);
  }
});

test('many who ask at once are one look, and a silent home is not asked all the time', async () => {
  const { choice, asked, answerOf, net } = setup({});
  await answerOf(Promise.all([choice.current(), choice.current()]), 5000);
  assert.equal(asked.length, 2);
  assert.equal((await answerOf(choice.current(), 0)).said, undefined);
  assert.equal(asked.length, 2, 'too soon to look again');
  net[WIFI] = 5;
  await answerOf(Promise.resolve(), 6000);
  assert.equal((await answerOf(choice.current(), 2000)).said, WIFI);
});

test('a server lost in the middle: what reads is asked again at the other address', async () => {
  const { choice, net, time, answerOf } = setup({ [CABLE]: 5, [WIFI]: 5 });
  await answerOf(choice.current(), 100);
  const at: string[] = [];
  const ask = (address: string) => {
    at.push(address);
    let stop = () => {};
    const stopped = new Promise<never>((_, fail) => { stop = () => { fail(new Error('stopped')); }; });
    stopped.catch(() => {});
    return { answer: Promise.race([net[address] === undefined ? never : Promise.resolve(address), stopped]), stop };
  };
  delete net[CABLE]; // the cable's box fails: connections do not end, they fall silent
  assert.deepEqual(await answerOf(askServer(choice, ask, true, time.wait), 10_000), { said: WIFI, at: 4500 });
  assert.deepEqual(at, [CABLE, WIFI]);
  assert.equal((await answerOf(askServer(choice, ask, true, time.wait), 100)).said, WIFI);
  // What writes is not sent twice, and the next one goes to the right address.
  const other = setup({ [CABLE]: 5, [WIFI]: 5 });
  await other.answerOf(other.choice.current(), 100);
  delete other.net[CABLE];
  const refused = askServer(other.choice, () => ({ answer: Promise.reject(new Error('refused')), stop: () => {} }), false, other.time.wait);
  assert.equal((await other.answerOf(refused.catch((e: Error) => e.message), 5000)).said, 'refused');
  assert.equal((await other.answerOf(other.choice.current(), 0)).said, WIFI);
});

test('no server at all: said, not waited for', async () => {
  const { choice, time, answerOf } = setup({});
  assert.deepEqual(await answerOf(askServer(choice, () => { throw new Error('not asked'); }, true, time.wait), 5000), { said: undefined, at: 4000 });
});
