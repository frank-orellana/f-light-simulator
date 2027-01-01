import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TerrainChunk } from '@f-light/core/terrain';
import { buildsNeeded, buildsWaiting, createBuildQueue, createFrameRoom, Footing, PICTURE } from '../src/render/buildQueue.ts';

const chunk = (): TerrainChunk => ({ size: 2, heights: new Float32Array(4) });

test('what stands on a tile is built again only where the ground has moved, and once it is still', () => {
  const coarse = [chunk()], fine = [chunk(), chunk()], finer = [chunk(), chunk(), chunk()], footing = new Footing(coarse, () => 5);
  assert.equal(footing.heightAt(10, 20), 5);
  assert.equal(footing.isLeft(coarse, () => 9, 0.1, 0), false, 'the same tiles are not looked at');
  assert.equal(footing.isLeft(fine, () => 9, 0.1, 1000), false, 'more may come');
  assert.equal(footing.isLeft(finer, () => 9, 0.1, 2000), false, 'and did');
  assert.equal(footing.isLeft(finer, () => 9, 0.1, 3600), true);
  assert.equal(footing.isLeft(finer, () => 5.05, 0.1, 3700), false);
  assert.equal(footing.isLeft(finer, () => 9, 0.1, 9000), false, 'found where it was: known from now on');
});

test('every place asked for is looked at again, however many there are', () => {
  const before = [chunk()], after = [chunk()], height = (x: number, z: number) => x + z;
  for (const about of [undefined, 1, 300]) {
    for (const moved of [0, 1, 150, 299]) {
      const footing = new Footing(before, height, about);
      for (let i = 0; i < 300; i++) assert.equal(footing.heightAt(i, 0.5), i + 0.5);
      footing.isLeft(after, height, 0.1, 0);
      assert.equal(footing.isLeft(after, (x, z) => height(x, z) + (x === moved ? 1 : 0), 0.1, 2000), true, `place ${moved}, room for ${about}`);
    }
    const still = new Footing(before, height, about);
    for (let i = 0; i < 300; i++) still.heightAt(i, 0.5);
    still.isLeft(after, height, 0.1, 0);
    assert.equal(still.isLeft(after, height, 0.1, 2000), false);
  }
});

/** Work of a few ms: longer than a frame's share. */
const work = () => { const end = performance.now() + 3; while (performance.now() < end); };

test('a long job goes on over the frames, ground first, one at a time; asked for again only once it is done', () => {
  const queue = createBuildQueue(), seen: string[] = [], tile = {}, other = {};
  const long = (name: string) => function* () { for (let i = 1; i < 3; i++) { work(); seen.push(`${name}${i}`); yield; } seen.push(`${name} done`); };
  queue.add(tile, long('tile'));
  while (!seen.length) queue.run(); // a busy computer may use up the first frame before the first step
  assert.deepEqual(seen, ['tile1']);
  queue.add(tile, long('again'));
  queue.add(other, () => { seen.push('other'); });
  queue.addGround(other, () => { seen.push('ground'); });
  for (let i = 0; i < 9; i++) queue.run();
  assert.deepEqual(seen, ['tile1', 'tile2', 'tile done', 'ground', 'other']);
  queue.add(tile, () => { seen.push('again'); });
  queue.run();
  assert.equal(seen.at(-1), 'again');
});

test('a photo that comes while tiles of ground wait is not behind them, nor does it cut into one begun', () => {
  const queue = createBuildQueue(), seen: string[] = [];
  const tile = (name: string) => { queue.addGround({}, function* () { work(); yield; work(); seen.push(name); }); };
  tile('tile 1');
  tile('tile 2');
  queue.run(false, 0);
  queue.addQuick({}, () => { seen.push('photo'); });
  for (let i = 0; i < 9; i++) queue.run(false, 0);
  assert.deepEqual(seen, ['tile 1', 'photo', 'tile 2']);
});

test('a job that fails is not tried for ever, nor does it hold up the others', () => {
  const queue = createBuildQueue(), seen: string[] = [];
  queue.add({}, function* () { yield; throw new Error('broken'); });
  queue.add({}, () => { seen.push('next'); });
  assert.throws(() => { for (let i = 0; i < 3; i++) queue.run(); }, /broken/);
  queue.run();
  assert.deepEqual(seen, ['next']);
});

test('what comes last halts while anything else is to be built, and goes on where it was', () => {
  const queue = createBuildQueue(), seen: string[] = [];
  queue.addLast({}, function* () { for (let i = 0; i < 3; i++) { seen.push(`last ${i}`); if (!i) queue.addGround({}, function* () { seen.push('ground'); yield; seen.push('ground, done'); }); yield; } });
  for (let i = 0; i < 100; i++) queue.run();
  assert.deepEqual(seen, ['last 0', 'ground', 'ground, done', 'last 1', 'last 2']);
  assert.equal(buildsWaiting(), 0);
});

test('under a loading screen a frame builds much more; what only makes it lighter to draw is not waited for', () => {
  const inOneFrame = (covered: boolean) => {
    const queue = createBuildQueue();
    let done = 0;
    for (let i = 0; i < 8; i++) queue.add({}, () => { work(); done++; });
    queue.run(covered);
    return done;
  };
  assert.ok(inOneFrame(true) > inOneFrame(false));
  const queue = createBuildQueue();
  queue.addLast({}, () => {});
  queue.addLast({}, () => {});
  queue.add({}, () => { work(); work(); });
  queue.run();
  assert.equal(buildsNeeded(), 0);
  assert.ok(buildsWaiting() > 0);
  while (buildsWaiting()) queue.run();
});

test('what stands far off is not waited for under a loading screen, and comes in its turn in flight', () => {
  const queue = createBuildQueue(), seen: string[] = [], tile = {};
  queue.addFar({}, function* () { seen.push('far'); yield; yield; seen.push('far, done'); });
  for (let i = 0; i < 200; i++) queue.addFar({}, () => { seen.push('more'); });
  queue.addFar(tile, () => { seen.push('came near'); });
  queue.add(tile, () => { for (const from = performance.now(); performance.now() < from + 120;); seen.push('near'); }); // all of a turn
  while (buildsNeeded()) queue.run(true);
  assert.equal(seen[0], 'near');
  assert.ok(buildsWaiting() > 0);
  queue.addLast({}, () => { seen.push('last'); });
  // Late for each frame, and something new all the time, as on a slow phone and in a headset.
  for (let i = 0; i < 300 && buildsWaiting() > 1; i++) { queue.add({}, () => {}); queue.run(false, 0.5, 'headset'); }
  assert.equal(seen.filter((s) => s === 'more').length, 200);
  assert.ok(seen.includes('far, done') && !seen.includes('came near'));
  while (buildsWaiting()) queue.run();
  assert.equal(seen.at(-1), 'last');
});

test('a frame builds only as long as it stays in time for the screen, where it can be in time at all', () => {
  const screen = createFrameRoom(), headset = createFrameRoom(), slow = createFrameRoom();
  for (let i = 0; i < 1000; i++) {
    screen(13.9, 8);
    headset(13.9, 5, 'headset');
    slow(30, 30);
  }
  assert.ok(Math.abs(screen(13.9, 8)! - 1.9) < 0.1, 'what is left of its 13.9 ms, but a little');
  assert.ok(Math.abs(headset(13.9, 5, 'headset')! - 1.9) < 0.1, 'less in a headset, whose picture takes more of the frame after the script');
  assert.equal(screen(13.9, 13), 1, 'the least after a frame that did much else already');
  assert.equal(headset(13.9, 9, 'headset'), 0.5);
  assert.equal(slow(30, 30), undefined);
});

test('a frame with no room still builds one step', () => {
  const queue = createBuildQueue(), seen: number[] = [];
  queue.add({}, function* () { for (let i = 0; i < 3; i++) { work(); seen.push(i); yield; } });
  while (!seen.length) queue.run(false, -5);
  assert.deepEqual(seen, [0]);
});

test('far behind, a screen\'s frame builds on though it is late for it; a headset\'s less, and the more the more waits', (t) => {
  let now = 0; // ms, a tenth each step
  t.mock.method(performance, 'now', () => now);
  const spent = (jobs: number, on: 'screen' | 'headset') => {
    const queue = createBuildQueue(), start = now;
    for (let i = 0; i < jobs; i++) queue.add({}, function* () { for (;;) { now += 0.1; yield; } });
    queue.run(false, 0.5, on);
    return Math.round(now - start);
  };
  assert.deepEqual([spent(130, 'screen'), spent(60, 'screen'), spent(130, 'headset'), spent(60, 'headset')], [8, 1, 4, 2]);
});

test('a frame that is seen gives the GPU two pictures, more after a long one, and one that is not seen all of them', (t) => {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const give = () => { let given = 0; const queue = createBuildQueue(); for (let i = 0; i < 20; i++) queue.addQuick({}, () => { given++; return PICTURE; }); return { queue, given: () => given }; };
  const seen = give(), unseen = give();
  seen.queue.run();
  assert.equal(seen.given(), 2);
  now += 16;
  seen.queue.run();
  assert.equal(seen.given(), 4);
  now += 48;
  seen.queue.run();
  assert.equal(seen.given(), 10, 'as a slow phone has them');
  unseen.queue.run(true);
  assert.equal(unseen.given(), 20);
  // Time without work is no long frame.
  const idle = createBuildQueue();
  now += 1000;
  idle.run();
  now += 16;
  let given = 0;
  for (let i = 0; i < 9; i++) idle.addQuick({}, () => { given++; return PICTURE; });
  idle.run();
  assert.equal(given, 2);
});

test('pictures over the two do not keep the ground, or end what is light to draw half-way', (t) => {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const queue = createBuildQueue(), done: string[] = [];
  queue.addLast({}, function* () { for (let i = 0; i < 3; i++) { now += 10; yield; } done.push('last'); });
  queue.run();
  queue.addLast({}, () => { done.push('other'); });
  for (let i = 0; i < 3; i++) queue.addQuick({}, () => { done.push('picture'); return PICTURE; });
  queue.addGround({}, () => { done.push('ground'); });
  queue.run();
  assert.deepEqual(done, ['picture', 'picture', 'ground']);
  for (let i = 0; i < 9; i++) queue.run();
  assert.deepEqual(done, ['picture', 'picture', 'ground', 'picture', 'last', 'other']);
});

test('a job that fails is not waited for, nor tried again', () => {
  const queue = createBuildQueue();
  let tries = 0;
  queue.add({}, () => { tries++; throw new Error('no such tile'); });
  assert.throws(() => queue.run(), /no such tile/);
  assert.deepEqual([buildsNeeded(), buildsWaiting()], [0, 0]);
  queue.run();
  assert.equal(tries, 1);
});
