// Shares the runs of a playthrough among several of GitHub's machines (pnpm playthrough --part 2/3). Each machine
// works out the whole split and takes its own part, so every run is on one of them, a new one too.

/** About how long a run takes on GitHub, in seconds, with another beside it. A wrong one makes a part longer; it leaves nothing out. */
const SECONDS: Record<string, number> = {
  'tool model editor': 130, 'screen lost context': 110, 'screen menu again in VR': 80, 'screen menu again': 65,
  'screen guided calibration': 60, 'screen bug report': 35, 'screen controller setup': 35, 'screen flight recording': 35,
  'tool track builder': 35, 'screen controls card': 25, 'screen power inputs': 25, 'screen second thumb': 25,
  'race marshfield-tree-pylons': 30, 'race town-strip-loop': 30, 'race town-karting': 25,
};
const OTHER = 15;
/** What the first part of the screens' machine does besides (check.yml: the build and the smoke test), as long as this many seconds of runs. */
const FIRST = 70;

/** The runs of part `2/3`, the longest first; the longest left goes to the part with the least to do. */
export function partOf<T extends { name: string }>(runs: T[], part: string): T[] {
  const [which, of] = (/^([1-9]\d*)\/([1-9]\d*)$/.exec(part) ?? []).slice(1).map(Number);
  if (!of || which > of) throw new Error(`Not a part: ${part}. The second of three is 2/3.`);
  const seconds = (run: T) => SECONDS[run.name] ?? OTHER;
  const first = runs.some((run) => run.name.startsWith('screen')) ? FIRST : 0;
  const parts = Array.from({ length: of }, (_, i) => ({ load: i ? 0 : first, runs: [] as T[] }));
  for (const run of [...runs].sort((a, b) => seconds(b) - seconds(a))) {
    const least = parts.reduce((a, b) => (b.load < a.load ? b : a));
    least.load += seconds(run);
    least.runs.push(run);
  }
  return parts[which - 1].runs;
}
