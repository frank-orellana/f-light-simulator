// What makes this computer slow: how busy and how hot it is, its memory, and the programs that use them most, with
// the copy of the repo that started each.
//   pnpm load            now
//   pnpm load --watch    until stopped: writes it to ~/.f-light/load.log only when the computer struggles (the
//                        processor over 90 % for a minute, or less than 3 GB of memory free). Costs nothing otherwise.
//   pnpm load --log      what the watch wrote last
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { cpus, freemem, homedir, totalmem } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { help } from './help.ts';

help(import.meta.url);

const FOLDER = join(homedir(), '.f-light'), LOG = join(FOLDER, 'load.log');
const EVERY_MS = 10_000, BUSY = 0.9, BUSY_LOOKS = 6, LOW_GB = 3, QUIET_MS = 5 * 60_000, HOT = 90, COOL = 75;
const GB = 2 ** 30;

const times = () => cpus().reduce((sum, { times: t }) => {
  const all = t.user + t.nice + t.sys + t.idle + t.irq;
  return { all: sum.all + all, idle: sum.idle + t.idle };
}, { all: 0, idle: 0 });
/** The processor's use since `from`, 0 to 1. */
const usedSince = (from: ReturnType<typeof times>) => {
  const now = times();
  return 1 - (now.idle - from.idle) / Math.max(1, now.all - from.all);
};

/** Temperatures in °C: the board's sensor, which follows the processor's load, and the graphics card. Windows only; '' without a sensor. */
function temperatures(): string {
  const run = (program: string, args: string[]) => {
    try { return Number(execFileSync(program, args, { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }).trim()); } catch { return NaN; }
  };
  const board = run('powershell', ['-NoProfile', '-Command', "[math]::Round((Get-Counter '\\Thermal Zone Information(*)\\High Precision Temperature').CounterSamples[0].CookedValue / 10 - 273.15)"]);
  const card = run('nvidia-smi', ['--query-gpu=temperature.gpu', '--format=csv,noheader']);
  return [board && `processor ${board} °C${board >= HOT ? ` (hot: start nothing heavy until it is under ${COOL})` : ''}`, card && `graphics card ${card} °C`].filter(Boolean).map((t) => `, ${t}`).join('');
}

interface Program { id: number; parent: number; name: string; line: string; cores: number; gb: number }
/** The busiest and the biggest programs; Windows only. */
function programs(): string {
  const script = `$a=@{}; Get-Process | % { $a[$_.Id]=$_.TotalProcessorTime.TotalSeconds }; Start-Sleep -Milliseconds 1500
    $c=@{}; Get-Process | % { $c[$_.Id]=@((($_.TotalProcessorTime.TotalSeconds-$a[$_.Id])/1.5), ($_.PrivateMemorySize64/1GB)) }
    ConvertTo-Json -Compress @(Get-CimInstance Win32_Process | % { $u=$c[[int]$_.ProcessId]; if($u){ @{ id=$_.ProcessId; parent=$_.ParentProcessId; name=$_.Name; line=[string]$_.CommandLine; cores=[math]::Round($u[0],1); gb=[math]::Round($u[1],1) } } })`;
  const json = execFileSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8', maxBuffer: 2 ** 26, windowsHide: true });
  // The console's code page turns some characters of a command line (an arrow) into control characters.
  const all = JSON.parse(json.replace(/\p{Cc}/gu, ' ')) as Program[];
  const byId = new Map(all.map((p) => [p.id, p]));
  /** The repo copy named by the program's command or by one that started it. */
  const copy = (p: Program | undefined, depth = 0): string => {
    const found = p && p.name !== 'Code.exe' && /flight-simulator[\\/]+(?:f-light-wt[\\/]+)?([\w-]+)/.exec(p.line)?.[1];
    return found || (p && depth < 8 ? copy(byId.get(p.parent), depth + 1) : '');
  };
  const rows = new Set([...all].sort((a, b) => b.cores - a.cores).slice(0, 4).filter((p) => p.cores >= 0.5));
  for (const p of [...all].sort((a, b) => b.gb - a.gb).slice(0, 4)) rows.add(p);
  return [...rows].map((p) => {
    const starter = byId.get(p.parent);
    const line = /headless|electron/i.test(p.name) && p.line.includes('--type=') && starter ? byId.get(starter.parent)?.line ?? p.line : p.line;
    return `  ${p.cores.toFixed(1).padStart(5)} cores ${p.gb.toFixed(1).padStart(5)} GB  ${p.name} ${p.id} ${copy(p) && `[${copy(p)}] `}${line.replace(/\s+/g, ' ').slice(0, 160)}`;
  }).join('\n');
}
/** The check of everything that is on now, if any (turn.ts). */
const turn = () => {
  try { return `  now: ${(JSON.parse(readFileSync(join(FOLDER, 'heavy-run.json'), 'utf8')) as { what: string }).what}\n`; } catch { return ''; }
};
const report = (used: number) => `${new Date().toLocaleString('sv')}  processor ${Math.round(used * 100)} %, memory free ${(freemem() / GB).toFixed(1)} of ${(totalmem() / GB).toFixed(0)} GB${temperatures()}\n${turn()}${programs()}\n`;

if (process.argv.includes('--log')) {
  let text = '';
  try { text = readFileSync(LOG, 'utf8'); } catch { /* never struggled */ }
  console.log(text.split(/\n(?=\d{4}-)/).slice(-10).join('\n') || 'Nothing written: the computer did not struggle while the watch ran.');
} else if (process.argv.includes('--watch')) {
  mkdirSync(FOLDER, { recursive: true });
  console.log(`Watching; writes to ${LOG}`);
  for (let busy = 0, last = 0; ; ) {
    const from = times();
    await wait(EVERY_MS);
    const used = usedSince(from);
    busy = used > BUSY ? busy + 1 : 0;
    if (busy < BUSY_LOOKS && freemem() > LOW_GB * GB || Date.now() - last < QUIET_MS) continue;
    last = Date.now();
    try {
      const text = report(used);
      appendFileSync(LOG, text);
      console.log(text);
    } catch (err) { console.error(err instanceof Error ? err.message : err); }
  }
} else {
  const from = times();
  await wait(1000);
  console.log(report(usedSince(from)));
}
