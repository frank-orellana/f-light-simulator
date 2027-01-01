// Where the flat radio lies and how it is moved and sized; and that what the page lays over it leans as the drawn one.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import type { Box } from '../src/ui/osd/arrowPlace.ts';

registerHooks({ resolve: (id, context, next) => next(/^\.{1,2}\/.*(?<!\.\w+)$/.test(id) ? `${id}.ts` : id, context) });
const { carried, defaultRadio, keepIn, placedRadio, savedRadio, sized, usualWidth } = await import('../src/ui/osd/radioPlace.ts');
const { RADIO_EYE, RADIO_LEAN, RADIO_SHAPE, RADIO_TILT } = await import('../src/render/radioView.ts');

const area: Box = { left: 0, top: 0, right: 900, bottom: 412 };
const sticks: Box[] = [{ left: 9, top: 222, right: 195, bottom: 408 }, { left: 705, top: 222, right: 891, bottom: 408 }];
const USUAL = usualWidth(900, 412);
const near = (a: number, b: number, within = 0.01) => assert.ok(Math.abs(a - b) <= within, `${a} is not ${b}`);

test('by default small, centred at the bottom, its screen all in the area', () => {
  for (const [width, height, most] of [[900, 412, 0.02], [412, 900, 0.025], [1600, 900, 0.015]]) {
    const at = defaultRadio({ left: 0, top: 0, right: width, bottom: height }, width, height);
    assert.equal(at.x, width / 2);
    assert.ok(at.y + at.width * RADIO_SHAPE / 2 < height);
    assert.ok(at.width * at.width * RADIO_SHAPE < most * width * height);
  }
});

test('in a low window, a phone on its side with the browser\'s bars, its texts still have room', () => {
  assert.equal(usualWidth(778, 248), 105);
  assert.ok(usualWidth(900, 412) > 105);
  const low = { left: 8, top: 8, right: 770, bottom: 240 }, { y, width } = defaultRadio(low, 778, 248);
  assert.ok(y + width * 5 / 18 < low.bottom && y - width * 5 / 18 > 124, 'its screen in the lower half');
});

test('grown, it goes up and keeps its foot', () => {
  const foot = (grown: number) => { const at = defaultRadio(area, 900, 412, grown); return at.y + at.width * RADIO_SHAPE / 2; };
  near(foot(1), foot(1.4));
});

test('a saved place comes back, and at another size of the window in the same part of it', () => {
  const at = { x: 300, y: 100, width: 1.5 * USUAL }, saved = savedRadio(at, area, USUAL);
  const back = placedRadio(saved, area, USUAL, sticks);
  near(back.x, 300, 0.1); near(back.y, 100, 0.1); near(back.width, at.width, 0.1);
  const other = placedRadio(saved, { ...area, right: 450 }, 80, []);
  near(other.x, 150, 0.1); near(other.width, 120, 0.1);
});

test('never lost: its middle stays in the area and out from under the sticks', () => {
  for (let x = -500; x <= 1500; x += 50) {
    for (let y = -500; y <= 1000; y += 50) {
      const at = keepIn({ x, y, width: USUAL }, area, sticks);
      assert.ok(at.x >= area.left && at.x <= area.right && at.y >= area.top && at.y <= area.bottom);
      assert.ok(!sticks.some((s) => at.x > s.left && at.x < s.right && at.y > s.top && at.y < s.bottom), `${x}, ${y}`);
    }
  }
});

test('one finger carries it; two also size it, about the point between them', () => {
  const start = { x: 450, y: 300, width: USUAL };
  assert.deepEqual(carried(start, [{ x: 440, y: 310 }], [{ x: 400, y: 210 }], USUAL), { x: 410, y: 200, width: USUAL });
  const at = carried(start, [{ x: 430, y: 300 }, { x: 470, y: 300 }], [{ x: 420, y: 280 }, { x: 500, y: 280 }], USUAL);
  near(at.width, 2 * USUAL); near(at.x, 460); near(at.y, 280);
});

test('no smaller nor larger than the limits, and the pointer keeps its spot of it', () => {
  const start = { x: 450, y: 300, width: USUAL }, spot = { x: 480, y: 310 };
  near(sized(start, 100, spot, spot, USUAL).width, 3 * USUAL);
  near(sized(start, 0.01, spot, spot, USUAL).width, 0.5 * USUAL);
  const at = sized(start, 2, spot, spot, USUAL);
  near((spot.x - at.x) / at.width, (spot.x - start.x) / start.width);
});

test('the page leans what lies over the screen as the camera sees the screen', () => {
  assert.equal(RADIO_TILT, `perspective(calc(var(--w) * ${RADIO_EYE})) rotateX(${RADIO_LEAN}deg)`);
  const lean = RADIO_LEAN * Math.PI / 180, sin = Math.sin(lean), cos = Math.cos(lean);
  for (const [x, y] of [[-0.5, 0.5], [0.5, 0.5], [0.3, -0.5], [0, 0.2]].map(([u, v]) => [u, v * RADIO_SHAPE])) {
    // CSS: turned about x, top (y up here) away from the eye, then divided by the distance.
    const css = RADIO_EYE / (RADIO_EYE + y * sin), page = [x * css, y * cos * css];
    // The camera (radioScreen.ts): RADIO_EYE from the middle, below the screen's normal by the lean, looking at the middle.
    const eye = [-RADIO_EYE * sin, -RADIO_EYE * cos], to = [y - eye[0], -eye[1]]; // [up, out of the screen's plane]
    const depth = to[0] * sin + to[1] * cos, up = to[0] * cos - to[1] * sin;
    near(RADIO_EYE * x / depth, page[0], 1e-9);
    near(RADIO_EYE * up / depth, page[1], 1e-9);
  }
});
