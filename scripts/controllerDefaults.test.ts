// What each input of a known controller starts as: the list in docs/CONTROLLER_DB.md says it as the data does, and nothing disagrees but what is written here.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { disagreements, withList } from './controller-defaults.ts';

/**
 * Known, and for Frank to settle (docs/todo/controllers.md, "Audit the default action of every input"). A new one fails here: put
 * the default or the table right, or add it with its reason. One that is settled goes from here.
 */
const KNOWN = [
  // Changed on the controller manager by Frank on 2026-12-24 and shipped; the seed still has what was looked up.
  'seed radiomaster-pocket/sc', 'seed radiomaster-pocket/sd',
  // The seed's Xbox-style pad is from before the shipped one (2026-12-22).
  'standard xinput-gamepad',
  // The "By type" table is older than what ships, and the game's "Usually: ..." hints say the same as the table.
  'table Radio flaps', 'table Radio throttleHold', 'table Radio view',
  'table Gamepad flightMode', 'table Gamepad arm', 'table Gamepad flaps', 'table Gamepad throttleHold', 'table Gamepad reset', 'table Gamepad view',
  // Two functions the HOTAS One has nowhere, and five of its buttons do nothing.
  'table Flight stick throttleHold', 'table Flight stick reset', 'table Flight stick view',
];

test('the defaults, the seed, the table by type and the standard gamepads disagree only where it is known', () => {
  assert.deepEqual(disagreements().map(({ id }) => id), KNOWN);
});

test('docs/CONTROLLER_DB.md lists every default as it is: pnpm controllers defaults writes it', () => {
  const doc = readFileSync(new URL('../docs/CONTROLLER_DB.md', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  assert.equal(doc, withList(doc));
});
