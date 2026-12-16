import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guidIds, namesFromDb } from '../src/controllers/sdlDb.ts';
import { sdlName, SDL_SOURCE } from '../src/controllers/sdlNames.ts';
import { controllerKey } from '../src/controllerInfo.ts';

test('an SDL GUID gives vendor:product only when it was made from USB or Bluetooth ids', () => {
  assert.equal(guidIds('030000005e040000ea02000000000000'), '045e:02ea'); // USB, old style
  assert.equal(guidIds('050000007e0500000920000001000000'), '057e:2009'); // Bluetooth
  assert.equal(guidIds('03008fe54c050000cc09000000016800'), '054c:09cc'); // USB with a CRC and a version
  assert.equal(guidIds('78696e70757401000000000000000000'), null); // "xinput", made from a name
  assert.equal(guidIds('03000000000000000000000000000000'), null); // no vendor
  assert.equal(guidIds('nope'), null);
});

test('one name per controller: the majority wins, generic names never do, clone ids get none', () => {
  const db = [
    '# comment',
    '030000005e040000ea02000000000000,Xbox One Controller,a:b0,platform:Windows,',
    '030000005e040000ea02000000000000,Xbox  One Controller,a:b0,platform:Linux,',
    '030000005e040000ea02000000000000,Microsoft Xbox One Controller,a:b0,platform:Mac OS X,',
    '03000000790000000600000000000000,USB Gamepad,a:b2,platform:Windows,',
    '03000000790000000600000000000000,Marvo GT-004,a:b2,platform:Linux,',
    '03000000c82d00001038000000000000,8BitDo F30 Pro,a:b1,platform:Windows,',
    '03000000c82d00001038000000000000,8BitDo FC30 Pro,a:b1,platform:Linux,',
    '78696e70757401000000000000000000,XInput Controller,a:b0,platform:Windows,',
  ].join('\n');
  assert.deepEqual(namesFromDb(db), { '045e:02ea': 'Xbox One Controller' });
});

test('the shipped table names well-known pads by the same key the game uses', () => {
  assert.match(SDL_SOURCE.url, /^https:\/\/github\.com\/mdqinc\/SDL_GameControllerDB\/blob\/[0-9a-f]{40}\//);
  assert.equal(SDL_SOURCE.license, 'zlib');
  const key = controllerKey('Wireless Gamepad (Vendor: 057e Product: 2009)');
  assert.equal(sdlName(key), 'Nintendo Switch Pro Controller');
  assert.equal(sdlName('0079:0006'), undefined); // shared by many cheap pads
  assert.equal(sdlName('toString'), undefined);
});
