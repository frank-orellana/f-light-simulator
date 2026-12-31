import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formFactorFor, isHeadsetUserAgent, isIosUserAgent, memoryRoomFor, presetFor, tilesKept } from '../src/device.ts';

const QUEST = 'Mozilla/5.0 (X11; Linux x86_64; Quest 3) AppleWebKit/537.36 (KHTML, like Gecko) OculusBrowser/40.1.0 Chrome/140.0.0.0 VR Safari/537.36';
const PICO = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) PicoBrowser/3.3.22 Chrome/105.0.5195.68 VR Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const IPOD = 'Mozilla/5.0 (iPod touch; CPU iPhone OS 15_8 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15';
const CHROME_WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';

test('headset browsers are the Quest and Pico ones, by user agent', () => {
  assert.equal(isHeadsetUserAgent(QUEST), true);
  assert.equal(isHeadsetUserAgent(PICO), true);
  assert.equal(isHeadsetUserAgent(CHROME_WIN), false);
});

test('iPhones and iPods are iOS; an iPad saying Macintosh only with a touch screen', () => {
  assert.equal(isIosUserAgent(IPHONE), true);
  assert.equal(isIosUserAgent(IPOD), true);
  assert.equal(isIosUserAgent(MAC, 5), true);
  assert.equal(isIosUserAgent(MAC, 0), false);
  assert.equal(isIosUserAgent(CHROME_WIN, 10), false);
});

test('room to keep things: by the memory told, else by the kind of device', () => {
  const pc = { headset: false, touch: false }, phone = { headset: false, touch: true }, headset = { headset: true, touch: false };
  assert.deepEqual([2, 4, 8, 16, 32].map((memory) => memoryRoomFor({ ...pc, memory })), ['little', 'little', 'some', 'plenty', 'plenty']);
  assert.equal(memoryRoomFor({ ...phone, memory: 8 }), 'some');
  assert.deepEqual([pc, phone, headset].map(memoryRoomFor), ['some', 'little', 'little']);
});

test('tiles kept: all where there is plenty of memory, fewer with less', () => {
  assert.deepEqual([64, 40].map((most) => tilesKept(most, 'plenty', 9)), [64, 40]);
  assert.deepEqual([64, 40].map((most) => tilesKept(most, 'some', 9)), [48, 30]);
  assert.deepEqual([64, 40].map((most) => tilesKept(most, 'little', 9)), [32, 20]);
  assert.equal(tilesKept(64, 'little', 30), 45); // more are wanted: some past them stay all the same
  assert.equal(tilesKept(64, 'little', 60), 64);
});

test('the first preset: headsets by chip, computers by cores and memory', () => {
  assert.equal(presetFor({ headset: true, touch: false, gpu: 'Adreno (TM) 740' }), 'high');
  assert.equal(presetFor({ headset: true, touch: false, gpu: 'Adreno (TM) 650' }), 'medium');
  assert.equal(presetFor({ headset: true, touch: false }), 'medium');
  assert.equal(presetFor({ headset: false, touch: false, cores: 8, memory: 8 }), 'high');
  assert.equal(presetFor({ headset: false, touch: false, cores: 8 }), 'high');
  assert.equal(presetFor({ headset: false, touch: false, cores: 4, memory: 16 }), 'medium');
  assert.equal(presetFor({ headset: false, touch: false, cores: 8, memory: 4 }), 'medium');
  assert.equal(presetFor({ headset: false, touch: false, cores: 0 }), 'medium', 'no core count reads as 4');
});

test('the first preset on phones: low when weak or with a budget chip and no memory told', () => {
  assert.equal(presetFor({ headset: false, touch: true, cores: 4, memory: 8 }), 'low');
  assert.equal(presetFor({ headset: false, touch: true, cores: 8, memory: 3 }), 'low');
  assert.equal(presetFor({ headset: false, touch: true, cores: 8, memory: 8 }), 'medium');
  assert.equal(presetFor({ headset: false, touch: true, cores: 8, gpu: 'PowerVR Rogue GE8320' }), 'low');
  assert.equal(presetFor({ headset: false, touch: true, cores: 8, gpu: 'Adreno (TM) 750' }), 'high');
  const strong = (gpu: string) => presetFor({ headset: false, touch: true, cores: 8, memory: 8, gpu });
  for (const gpu of ['Adreno (TM) 660', 'Adreno (TM) 830', 'Immortalis-G925 MC12']) assert.equal(strong(gpu), 'high', gpu);
  for (const gpu of ['Adreno (TM) 650', 'Adreno (TM) 710', 'Adreno (TM) 720', 'Adreno (TM) 810', 'Mali-G78 MP14', 'Adreno (TM) 650, or similar']) assert.equal(strong(gpu), 'medium', gpu);
});

test('the layout: headsets, computers, and touch screens by their short side', () => {
  assert.equal(formFactorFor({ headset: true, touch: true, shortSide: 400 }), 'xr');
  assert.equal(formFactorFor({ headset: false, touch: false, shortSide: 400 }), 'desktop');
  assert.equal(formFactorFor({ headset: false, touch: true, shortSide: 600 }), 'tablet');
  assert.equal(formFactorFor({ headset: false, touch: true, shortSide: 412 }), 'phone');
});
