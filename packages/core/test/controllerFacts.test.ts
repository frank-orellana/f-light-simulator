import { test } from 'node:test';
import assert from 'node:assert/strict';
import { controllerKey } from '../src/controllerInfo.ts';
import { FACT_SOURCES, padFacts } from '../src/controllers/facts.ts';
import { chromiumIds, chromiumRemaps, makersFromUsbIds, typesFromSdl } from '../src/controllers/factsDb.ts';
import facts from '../src/data/controllers/facts.json' with { type: 'json' };
import makers from '../src/data/controllers/usb-makers.json' with { type: 'json' };

test('SDL\'s types: not what is commented out, not an id with two of them, not a kind without a name here', () => {
  const list = `
    #define MAKE_CONTROLLER_ID( nVID, nPID )	(unsigned int)( (unsigned int)nVID << 16 | (unsigned int)nPID )
    { MAKE_CONTROLLER_ID( 0x054c, 0x09cc ), k_eControllerType_PS4Controller, NULL },	// Sony PS4 Slim Controller
    { MAKE_CONTROLLER_ID( 0x054c, 0x09cc ), k_eControllerType_PS4Controller, "Again" },
    //{ MAKE_CONTROLLER_ID( 0x046d, 0xc24f ), k_eControllerType_PS3Controller, NULL },	// Logitech G29 (PS3)
    /* { MAKE_CONTROLLER_ID( 0x046d, 0xc24e ), k_eControllerType_PS3Controller, NULL }, */
    { MAKE_CONTROLLER_ID( 0x0f0d, 0x00ed ), k_eControllerType_XInputPS4Controller, NULL },
    { MAKE_CONTROLLER_ID( 0x0f0d, 0x00ed ), k_eControllerType_XBoxOneController, NULL },
    { MAKE_CONTROLLER_ID( 0x1, 0xAB ), k_eControllerType_XBox360Controller, NULL },
    { MAKE_CONTROLLER_ID( 0x28de, 0x0001 ), k_eControllerType_UnknownNonSteamController, NULL },`;
  assert.deepEqual(typesFromSdl(list), { xbox360: ['0001:00ab'], ps4: ['054c:09cc'] });
});

test('Chromium\'s pads: by system, and not one made up for pads without ids', () => {
  const names = 'kPowerALicPro = 0x0000ff00,\n  kSonyProduct05c4 = 0x054c05c4,\n  kDjiProduct1020 = 0x2ca31020,';
  const table = (...pads: string[]) => `constexpr struct MappingData {\n  GamepadId gamepad_id;\n} kAvailableMappings[] = {\n${pads.map((pad) => `    // A pad\n    {GamepadId::${pad}, MapperAny},`).join('\n')}\n};\nif (gamepad_id == GamepadId::kDjiProduct1020) {}`;
  assert.deepEqual(chromiumRemaps(names, { windows: table('kPowerALicPro', 'kSonyProduct05c4'), linux: table('kSonyProduct05c4'), mac: table('kDjiProduct1020') }),
    { '054c:05c4': 'wl', '2ca3:1020': 'm' });
  assert.deepEqual(chromiumIds('{{0x0079, 0x0006}, kXInputTypeNone},\n // Xbox\n {{0x045e, 0x028e}, kXInputTypeXbox360},'),
    { xinput: { xbox: [], xbox360: ['045e:028e'], xboxOne: [] }, known: ['0079:0006'] });
});

test('the makers end where the other lists of usb.ids begin', () => {
  assert.deepEqual(makersFromUsbIds('# Version: 2026.12.25\n\n0483  STMicroelectronics\n\t5710  Joystick in FS Mode\n054c  Sony Corp.\n\nC 00  (Defined at Interface level)\n\t01  Nothing\nAT 0100  USB Streaming\nffff  Not a maker'),
    { '0483': 'STMicroelectronics', '054c': 'Sony Corp.' });
});

test('a controller is looked up by the key the game uses', () => {
  assert.deepEqual(padFacts(controllerKey('Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)')),
    { type: 'ps4', labels: 'playstation', chrome: ['windows', 'linux', 'mac'], firefox: true, maker: 'Sony Corp.' });
  assert.deepEqual(padFacts('057e:2009'), { type: 'switchPro', labels: 'nintendo', chrome: ['windows', 'linux', 'mac'], firefox: true, maker: 'Nintendo Co., Ltd' });
  assert.deepEqual(padFacts('045e:028e'), { type: 'xbox360', labels: 'xbox', chrome: ['mac'], xinput: 'xbox360', maker: 'Microsoft Corp.' });
  // A radio: only its chip's maker is known, which names no model.
  assert.deepEqual(padFacts('0483:5710'), { maker: 'STMicroelectronics' });
  for (const key of ['xinput', 'toString', '', 'fffe:0001']) assert.equal(padFacts(key), undefined, key);
});

test('the data: keys as the game writes them, each once in a list, and where it came from', () => {
  for (const list of [Object.values(facts.types).flat(), Object.keys(facts.chromium), facts.firefox, [...Object.values(facts.xinput).flat(), ...facts.known]]) {
    assert.ok(list.every((key) => /^[0-9a-f]{4}:[0-9a-f]{4}$/.test(key)) && new Set(list).size === list.length);
    assert.ok(list.length > 30);
  }
  assert.ok(Object.entries(makers.makers).every(([id, name]) => /^[0-9a-f]{4}$/.test(id) && name));
  for (const { url, commit } of Object.values(FACT_SOURCES)) assert.ok(/^[0-9a-f]{40}$/.test(commit) && url.includes(commit));
});
