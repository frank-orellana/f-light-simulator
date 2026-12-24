// Puts firmware/ on a Pico 2 W that runs CircuitPython, then unplug it and plug it in again.
//   pnpm --filter virtual-controller firmware F:      its CIRCUITPY drive
// A new board first needs CircuitPython: docs/TOOLS.md, Virtual controller.
import { existsSync, readFileSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { help } from '../../../../scripts/help.ts';

help(import.meta.url);
const drive = process.argv[2];
if (!drive) throw new Error('Name its CIRCUITPY drive, such as F:');
const about = join(`${drive}/`, 'boot_out.txt');
if (!existsSync(about) || !readFileSync(about, 'utf8').includes('raspberry_pi_pico2_w')) throw new Error(`${drive} is not a Pico 2 W's CIRCUITPY drive`);
for (const name of ['code.py', 'boot.py']) {
  const file = await open(join(`${drive}/`, name), 'w');
  await file.writeFile(readFileSync(fileURLToPath(new URL(`../firmware/${name}`, import.meta.url))));
  await file.sync();
  await file.close();
}
console.log('Copied. Unplug the Pico and plug it in again.');
