import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isStrongHeadsetGpu, isWeakMobileGpu } from '../src/gpu.ts';

test('weak phone chips by the name WebGL gives', () => {
  for (const weak of ['PowerVR Rogue GE8320', 'Mali-G52 MC2', 'Mali-T830', 'Mali-400 MP', 'Adreno (TM) 610', 'Adreno (TM) 506', 'ANGLE (Qualcomm, Adreno (TM) 618, OpenGL ES 3.2)']) {
    assert.ok(isWeakMobileGpu(weak), weak);
  }
  for (const fine of ['Adreno (TM) 740', 'Adreno (TM) 650', 'Mali-G78 MP14', 'Mali-G710', 'Apple GPU', 'ANGLE (NVIDIA GeForce RTX 3060)', '', undefined]) {
    assert.ok(!isWeakMobileGpu(fine), String(fine));
  }
});

test('headset chips that start on High: the Quest 3 and newer', () => {
  for (const strong of ['Adreno (TM) 740', 'ANGLE (Qualcomm, Adreno (TM) 750, OpenGL ES 3.2)']) assert.ok(isStrongHeadsetGpu(strong), strong);
  for (const not of ['Adreno (TM) 650', 'Adreno (TM) 540', 'Mali-G78 MP14', '', undefined]) assert.ok(!isStrongHeadsetGpu(not), String(not));
});
