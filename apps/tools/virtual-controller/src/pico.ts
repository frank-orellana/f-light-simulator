// The Pico, moved from this computer over its USB serial port (firmware/code.py). Windows only so far.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

export const KEY = '1209:4f54';
const AXES = 8;

/** The bridge to its port, one question at a time; "ready" if it got it, else "none" or "busy". */
async function open() {
  const bridge = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', fileURLToPath(new URL('bridge.ps1', import.meta.url))],
    { stdio: ['pipe', 'pipe', 'inherit'] });
  bridge.stdin.on('error', () => { /* it ended: the next answer says so */ });
  const answers = createInterface({ input: bridge.stdout })[Symbol.asyncIterator]();
  const answer = async () => { const next = await answers.next(); return next.done ? 'the bridge to it stopped' : next.value.trim(); };
  return {
    state: await answer(),
    ask: (text: string) => { bridge.stdin.write(`${text}\n`); return answer(); },
    close: () => new Promise<void>((resolve) => {
      if (bridge.exitCode !== null) { resolve(); return; }
      bridge.once('exit', () => resolve());
      bridge.stdin.end();
    }),
  };
}
type Port = Awaited<ReturnType<typeof open>>;

/** Axis values -1 to 1, by channel from 0; those not named rest. Buttons down, from 0. */
export type Pose = { axes?: Record<number, number>; down?: number[] };

const command = ({ axes = {}, down = [] }: Pose) => {
  // As a radio at rest: sticks centred, no power (channel 3).
  const values = Array.from({ length: AXES }, (_, i) => Math.round(((axes[i] ?? (i === 2 ? -1 : 0)) + 1) / 2 * 2047));
  return `s ${values.join(' ')} ${down.reduce((mask, b) => mask + 2 ** b, 0).toString(16)}`;
};

async function find(ms: number): Promise<Port> {
  const until = Date.now() + ms;
  for (;;) {
    const port = await open();
    if (port.state === 'ready' && await port.ask(command({})) === 'ok') return port;
    await port.close();
    if (Date.now() > until) {
      throw new Error(port.state === 'busy' ? 'The Pico is in use, by another agent\'s test perhaps.'
        : 'No Pico answers. Plug it in; a new one needs its firmware first (docs/TOOLS.md, Virtual controller).');
    }
    await delay(300);
  }
}

export async function connectPico() {
  let port = await find(3000);
  const say = async (text: string) => {
    const answer = await port.ask(text);
    if (answer !== 'ok') throw new Error(`The Pico: ${answer}`);
  };
  return {
    /** Puts it in a pose, and leaves it there. */
    pose: (pose: Pose) => say(command(pose)),
    /** Off the USB for some seconds, as if its cable was pulled. Then back() waits for it. */
    unplug: async (seconds: number) => { await say(`u ${seconds}`); await port.close(); },
    back: async () => { port = await find(30_000); },
    close: async () => { await port.ask(command({})); await port.close(); },
  };
}
export type Pico = Awaited<ReturnType<typeof connectPico>>;
