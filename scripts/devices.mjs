// Lets USB-connected phones and headsets open the local servers at localhost: dev, preview, the
// API and geodata. adb drops these links when a cable comes out, so run it again after replugging.
// localhost also counts as a secure origin, so WebXR (the VR test) works there and not at a LAN IP.
//   pnpm devices            every connected device
//   pnpm devices SERIAL     one device
import { execFileSync } from 'node:child_process';

const PORTS = [5173, 4173, 8787, 8790];
const adb = (...args) => execFileSync('adb', args, { encoding: 'utf8' }).trim();

let listed;
try {
  listed = adb('devices');
} catch {
  console.error('adb not found: install Android platform-tools and put adb on PATH.');
  process.exit(1);
}
const rows = listed.split('\n').slice(1).map((l) => l.trim().split(/\s+/)).filter((r) => r.length >= 2);
const wanted = process.argv[2];
const devices = rows.filter(([serial]) => !wanted || serial === wanted);
if (devices.length === 0) {
  console.error(wanted ? `${wanted} is not connected.` : 'No device connected.');
  process.exit(1);
}
let failed = false;
for (const [serial, state] of devices) {
  if (state !== 'device') {
    console.log(`${serial}: ${state}, skipped (unlock it and allow USB debugging)`);
    failed = true;
    continue;
  }
  const model = adb('-s', serial, 'shell', 'getprop', 'ro.product.model');
  for (const port of PORTS) adb('-s', serial, 'reverse', `tcp:${port}`, `tcp:${port}`);
  console.log(`${serial} (${model}): localhost ${PORTS.join(', ')} linked`);
}
if (failed) process.exit(1);
