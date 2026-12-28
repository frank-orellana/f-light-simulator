// USB phones and headsets: link them to the local servers, and share them between agents.
//
// Linking lets a device open dev, preview, the API and geodata at localhost. adb drops these
// links when a cable comes out, so run it again after replugging. localhost also counts as a
// secure origin, so WebXR (the VR test) works there and not at a LAN IP.
//
// Several agents work at once, each in its own copy of the repo, with the same devices. Before
// driving a device (opening pages, tapping, entering VR, profiling), take its lock; release it
// when done. Locks live beside the repo copies, in ../data/misc/device-locks.json (DEVICE_LOCKS
// overrides the folder), and run out on their own, so a stopped agent never holds a device for long.
//
//   pnpm devices                          link every connected device; show who holds each
//   pnpm devices SERIAL                   link one device
//   pnpm devices status                   who holds what, and until when
//   pnpm devices lock SERIAL [--for 30m] [--why "VR frame rate"] [--portrait] [--by NAME] [--force]
//   pnpm devices unlock SERIAL [--by NAME] [--force]
//   pnpm devices fast SERIAL [PORT|URL]   measure at the screen's full speed (120 fps on the S21 Ultra): see below
//
// NAME defaults to the repo copy's folder name (cadet-env-0, cadets-env-1...).
// A lock held by someone else is refused, unless it has run out or --force is given. Locking
// again with the same NAME extends it.
//
// Locking turns a phone or tablet to landscape, as the game is played: a wide page forced onto a
// phone held upright is only half painted. Unlocking (or the next command after the lock ran
// out) puts its rotation settings back. --portrait leaves it as it is.
//
// fast, on a device you hold: power saving off, the smooth screen on, the dev app in front; it counts the frames
// of an empty page and fails under 110, then opens your build (served on this PC at PORT) in the app's page and
// prints the address for Playwright's connectOverCDP. Unlocking puts the settings back and closes the app.
import { execFileSync } from 'node:child_process';
import { closeSync, mkdirSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The game (dev, preview), the API, geodata, and the controller manager (its VR check needs localhost on the Quest). */
const PORTS = [5173, 4173, 8787, 8790, 5181];
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** The repo copy itself: a git worktree of one may lie elsewhere, and must see the same locks. */
function copyRoot() {
  try {
    const git = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return basename(git) === '.git' ? dirname(git) : ROOT;
  } catch { return ROOT; } // no git here
}
const DIR = process.env.DEVICE_LOCKS || resolve(copyRoot(), '..', 'data', 'misc');
const FILE = join(DIR, 'device-locks.json');
/** Settings to put back, by serial: rotation, and what `fast` changed. */
const TURNED = join(DIR, 'device-rotation.json');
const MUTEX = join(DIR, 'device-locks.mutex');
/** A lock's length when --for is not given. */
const DEFAULT_FOR = '30m';
/** A mutex older than this was left by a crashed run. */
const STALE_MUTEX_MS = 10_000;

const args = process.argv.slice(2);
const option = (name) => {
  const i = args.indexOf(`--${name}`);
  if (i < 0) return undefined;
  const value = args[i + 1];
  args.splice(i, value === undefined || value.startsWith('--') ? 1 : 2);
  return value === undefined || value.startsWith('--') ? true : value;
};
const by = String(option('by') ?? basename(ROOT));
const why = option('why');
const length = option('for');
const force = option('force') === true;
const portrait = option('portrait') === true;
const [command, serialArg] = args;

const adb = (...a) => execFileSync('adb', a, { encoding: 'utf8' }).trim();

function connected() {
  try {
    return adb('devices').split('\n').slice(1).map((l) => l.trim().split(/\s+/)).filter((r) => r.length >= 2);
  } catch {
    console.error('adb not found: install Android platform-tools and put adb on PATH.');
    process.exit(1);
  }
}

function parseLength(text) {
  const m = /^(\d+(?:\.\d+)?)\s*(m|h)?$/.exec(String(text));
  if (!m) throw new Error(`--for takes minutes or hours, like 30m or 2h, not "${text}".`);
  return Number(m[1]) * (m[2] === 'h' ? 3_600_000 : 60_000);
}

function readLocks() {
  try {
    const locks = JSON.parse(readFileSync(FILE, 'utf8'));
    const now = Date.now();
    for (const [serial, lock] of Object.entries(locks)) if (Date.parse(lock.until) <= now) delete locks[serial];
    return locks;
  } catch {
    return {};
  }
}

/** Runs change(locks) with the file to itself, then writes what it left. */
function withLocks(change) {
  mkdirSync(DIR, { recursive: true });
  for (let tries = 0; ; tries++) {
    try {
      closeSync(openSync(MUTEX, 'wx'));
      break;
    } catch {
      try {
        if (Date.now() - statSync(MUTEX).mtimeMs > STALE_MUTEX_MS) unlinkSync(MUTEX);
      } catch { /* gone already */ }
      if (tries > 200) throw new Error(`${MUTEX} stays taken: delete it if no other run is going.`);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
  try {
    const locks = readLocks();
    const result = change(locks);
    writeFileSync(`${FILE}.tmp`, JSON.stringify(locks, null, 2) + '\n');
    renameSync(`${FILE}.tmp`, FILE);
    return result;
  } finally {
    unlinkSync(MUTEX);
  }
}

/** Our app asks for the screen's fastest mode; Chrome holds a page at 60 on the S21 Ultra. */
const FAST_APP = 'com.flightsimulator.flight.dev';
const FAST_SETTINGS = [['secure', 'refresh_rate_mode', '1'], ['global', 'low_power', '0'], ['global', 'low_power_sticky', '0']];
/** Under this the screen is not at 120, and a result says nothing. */
const FAST_FPS = 110;
const COUNT_FRAMES = `new Promise((done) => {
  let frames = 0, from;
  const next = (now) => { from ??= now; if (now - from >= 2000) done(frames * 1000 / (now - from)); else { frames++; requestAnimationFrame(next); } };
  requestAnimationFrame(next);
  setTimeout(() => done(0), 5000);
})`;

/** One DevTools command to the page at `socket`. */
const ask = (socket, method, params) => new Promise((done, fail) => {
  const timer = setTimeout(() => fail(new Error(`The app's page did not answer ${method}.`)), 15_000);
  socket.onmessage = ({ data }) => {
    const { id, result, error } = JSON.parse(data);
    if (id !== 1) return;
    clearTimeout(timer);
    if (error) fail(new Error(error.message)); else done(result);
  };
  socket.send(JSON.stringify({ id: 1, method, params }));
});

async function fast(serial, target) {
  if (!serial) throw new Error('pnpm devices fast SERIAL [PORT|URL]: which device?');
  if (readLocks()[serial]?.by !== by) throw new Error(`Take it first: pnpm devices lock ${serial} --why "..."`);
  const shell = (...a) => adb('-s', serial, 'shell', ...a);
  if (!shell(`pm list packages ${FAST_APP}`)) throw new Error(`${serial} does not have the dev app (${FAST_APP}).`);
  shell('input', 'keyevent', 'KEYCODE_WAKEUP');
  if (/mDreamingLockscreen=true|isKeyguardShowing=true/.test(shell('dumpsys', 'window'))) throw new Error(`${serial} is at its lock screen: ask Frank to unlock it.`);

  const asked = target && (/^\d+$/.test(target) ? `http://127.0.0.1:${target}/` : target);
  // A redirect (the bench server's /b) followed here: the app hands one to the phone's browser instead.
  const url = asked && await fetch(asked).then((r) => r.url, () => asked);
  const port = url && new URL(url).port;
  const turned = readTurned(), mine = (turned[serial] ??= {});
  mine.settings ??= FAST_SETTINGS.map(([space, name]) => [space, name, shell('settings', 'get', space, name)]);
  if (port && !adb('-s', serial, 'reverse', '--list').includes(` tcp:${port} `)) (mine.reverse ??= []).push(port);
  writeFileSync(TURNED, JSON.stringify(turned, null, 2) + '\n'); // first: a stopped run can then still be undone
  for (const [space, name, value] of FAST_SETTINGS) shell('settings', 'put', space, name, value);
  if (port) adb('-s', serial, 'reverse', `tcp:${port}`, `tcp:${port}`);
  shell('am', 'force-stop', FAST_APP); // one left on an empty page by a stopped run would stay there
  shell('am', 'start', '-W', '-n', `${FAST_APP}/com.flightsimulator.flight.MainActivity`);
  if (mine.forward) try { adb('-s', serial, 'forward', '--remove', `tcp:${mine.forward}`); } catch { /* gone with the cable */ }
  mine.forward = adb('-s', serial, 'forward', 'tcp:0', `localabstract:webview_devtools_remote_${shell('pidof', '-s', FAST_APP)}`);
  writeFileSync(TURNED, JSON.stringify(turned, null, 2) + '\n');

  const endpoint = `http://127.0.0.1:${mine.forward}`;
  let page;
  for (let n = 0; n < 60 && !page; n++) {
    page = (await fetch(`${endpoint}/json/list`).then((r) => r.json()).catch(() => [])).find((t) => t.type === 'page' && t.url.startsWith('http'));
    if (!page) await new Promise((done) => setTimeout(done, 500));
  }
  if (!page) throw new Error('The dev app opened no page in 30 s.');
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((done, fail) => { socket.onopen = done; socket.onerror = () => fail(new Error('No connection to the app\'s page.')); });
  try {
    await ask(socket, 'Page.navigate', { url: 'about:blank' }); // empty: this counts the screen, not the game
    let fps = 0;
    for (let n = 0; n < 3 && fps < FAST_FPS; n++) {
      fps = (await ask(socket, 'Runtime.evaluate', { expression: COUNT_FRAMES, awaitPromise: true, returnByValue: true })).result.value;
    }
    const to = url ?? page.url;
    await ask(socket, 'Page.navigate', { url: to });
    let at = '';
    for (let n = 0; n < 40 && at !== new URL(to).origin; n++) {
      await new Promise((done) => setTimeout(done, 500));
      at = await ask(socket, 'Runtime.evaluate', { expression: 'location.origin' }).then((r) => r.result.value, () => '');
    }
    const front = /ResumedActivity.*/.exec(shell('dumpsys', 'activity', 'activities'))?.[0] ?? '';
    if (at !== new URL(to).origin || !front.includes(`${FAST_APP}/`)) {
      throw new Error(`${to} did not open in the dev app (its page: ${at || 'none'}; in front: ${front.trim()}). Does a server answer there?`);
    }
    if (fps < FAST_FPS) throw new Error(`${serial} gives an empty page only ${Math.round(fps)} fps: do not measure on it like this (heat, or a setting of the phone).`);
    console.log(`${serial}: ${Math.round(fps)} fps on an empty page; now in the app at ${to}\nPlaywright: chromium.connectOverCDP('${endpoint}')\nWhen done: pnpm devices unlock ${serial}`);
  } finally { socket.close(); }
}
/** Undoes `fast`: the app closed, its links gone, the settings as they were. */
function slow(serial, { settings, forward, reverse = [] }) {
  if (!settings) return;
  adb('-s', serial, 'shell', `input keyevent KEYCODE_HOME; sleep 1; am kill ${FAST_APP}`);
  for (const [kind, port] of [...reverse.map((p) => ['reverse', p]), ...(forward ? [['forward', forward]] : [])]) {
    try { adb('-s', serial, kind, '--remove', `tcp:${port}`); } catch { /* gone with the cable */ }
  }
  for (const [space, name, value] of settings) {
    if (value === 'null') adb('-s', serial, 'shell', 'settings', 'delete', space, name);
    else adb('-s', serial, 'shell', 'settings', 'put', space, name, value);
  }
}

const setting = (serial, name, value) => adb('-s', serial, 'shell', 'settings', ...(value === undefined ? ['get', 'system', name] : ['put', 'system', name, String(value)]));
function readTurned() {
  try { return JSON.parse(readFileSync(TURNED, 'utf8')); } catch { return {}; }
}
function turn(serial) {
  if (/vr/.test(adb('-s', serial, 'shell', 'getprop', 'ro.build.characteristics')) || /Quest/.test(adb('-s', serial, 'shell', 'getprop', 'ro.product.model'))) return;
  const turned = readTurned();
  if (turned[serial]?.auto === undefined) {
    turned[serial] = { ...turned[serial], auto: setting(serial, 'accelerometer_rotation'), rotation: setting(serial, 'user_rotation') };
  }
  writeFileSync(TURNED, JSON.stringify(turned, null, 2) + '\n'); // first: a stopped run can then still be undone
  const [, width, height] = /(\d+)x(\d+)/.exec(adb('-s', serial, 'shell', 'wm', 'size')).map(Number);
  setting(serial, 'accelerometer_rotation', 0);
  // Turning auto-rotate off makes some Androids write the rotation they are at, a moment later, over ours.
  const wanted = width < height ? 1 : 0;
  for (let i = 0; i < 3; i++) {
    setting(serial, 'user_rotation', wanted);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 400);
    if (setting(serial, 'user_rotation') === String(wanted)) return;
  }
  console.error(`${serial} did not turn to landscape: turn it by hand.`);
}
/** Puts back the rotation, and what `fast` changed, of every device no lock holds any more. */
function turnBack(locks) {
  const turned = readTurned(), here = new Set(connected().map(([serial]) => serial));
  let changed = false;
  for (const [serial, was] of Object.entries(turned)) {
    if (locks[serial] || !here.has(serial)) continue;
    try {
      slow(serial, was);
      if (was.auto !== undefined) {
        setting(serial, 'user_rotation', was.rotation);
        setting(serial, 'accelerometer_rotation', was.auto);
      }
    } catch { continue; } // unplugged just now: next time
    delete turned[serial];
    changed = true;
  }
  if (changed) writeFileSync(TURNED, JSON.stringify(turned, null, 2) + '\n');
}

const describe = (lock) => {
  const left = Math.max(0, Math.round((Date.parse(lock.until) - Date.now()) / 60_000));
  return `held by ${lock.by}${lock.why ? ` (${lock.why})` : ''}, ${left} min left`;
};

function link(serialWanted) {
  const devices = connected().filter(([serial]) => !serialWanted || serial === serialWanted);
  if (devices.length === 0) {
    console.error(serialWanted ? `${serialWanted} is not connected.` : 'No device connected.');
    process.exit(1);
  }
  const locks = readLocks();
  let failed = false;
  for (const [serial, state] of devices) {
    if (state !== 'device') {
      console.log(`${serial}: ${state}, skipped (unlock it and allow USB debugging)`);
      failed = true;
      continue;
    }
    const model = adb('-s', serial, 'shell', 'getprop', 'ro.product.model');
    for (const port of PORTS) adb('-s', serial, 'reverse', `tcp:${port}`, `tcp:${port}`);
    const lock = locks[serial];
    console.log(`${serial} (${model}): localhost ${PORTS.join(', ')} linked; ${lock ? describe(lock) : 'free'}`);
  }
  if (failed) process.exit(1);
}

function status() {
  withLocks(turnBack);
  const locks = readLocks();
  const devices = connected();
  const serials = new Set([...devices.map(([s]) => s), ...Object.keys(locks)]);
  if (serials.size === 0) return console.log('No device connected, none locked.');
  for (const serial of serials) {
    const state = devices.find(([s]) => s === serial)?.[1] ?? 'not connected';
    console.log(`${serial} [${state}]: ${locks[serial] ? describe(locks[serial]) : 'free'}`);
  }
}

function lock(serial) {
  if (!serial) throw new Error('pnpm devices lock SERIAL: which device? (pnpm devices status lists them)');
  const ms = parseLength(length ?? DEFAULT_FOR);
  withLocks((locks) => {
    const held = locks[serial];
    if (held && held.by !== by && !force) {
      console.error(`${serial} is ${describe(held)}. Wait, ask, or take it with --force.`);
      process.exit(2);
    }
    locks[serial] = {
      by, ...(why ? { why: String(why) } : {}),
      since: held?.by === by ? held.since : new Date().toISOString(),
      until: new Date(Date.now() + ms).toISOString(),
    };
    if (!portrait) turn(serial);
    console.log(`${serial} locked by ${by} for ${Math.round(ms / 60_000)} min. Release it with: pnpm devices unlock ${serial}`);
  });
}

function unlock(serial) {
  if (!serial) throw new Error('pnpm devices unlock SERIAL: which device?');
  withLocks((locks) => {
    const held = locks[serial];
    if (!held) {
      turnBack(locks);
      return console.log(`${serial} was free.`);
    }
    if (held.by !== by && !force) {
      console.error(`${serial} is ${describe(held)}, not yours (${by}). Use --force to release it anyway.`);
      process.exit(2);
    }
    delete locks[serial];
    turnBack(locks);
    console.log(`${serial} released.`);
  });
}

try {
  if (command === 'status') status();
  else if (command === 'lock') lock(serialArg);
  else if (command === 'unlock') unlock(serialArg);
  else if (command === 'fast') await fast(serialArg, args[2]);
  else link(command);
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
