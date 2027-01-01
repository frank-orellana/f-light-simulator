// Shares the runs of a playthrough among several of GitHub's machines (pnpm playthrough --part 2/3). Each machine
// works out the whole split and takes its own part, so every run is on one of them, a new one too.

/** About how long a run takes on GitHub, in seconds, with another beside it. A wrong one makes a part longer; it leaves nothing out. */
const SECONDS: Record<string, number> = {
  'tool model pictures': 160, 'tool model editor': 60, 'screen lost context': 125, 'screen menu again in VR': 90, 'screen menu again': 85,
  'screen bug drafts': 80, 'screen guided calibration': 50, 'screen bug report': 40, 'screen frames throw in VR': 40, 'screen frames throw': 35, 'screen controller setup': 35, 'screen remembered': 35,
  'screen second thumb': 30, 'screen flight recording': 30, 'screen power inputs': 25, 'tool track builder': 25, 'screen VR question too late': 25,
  'screen damaged saves': 70, 'screen lost context in VR': 20, 'screen controls card': 20, 'screen VR question': 20, 'screen starts': 20, 'tool geodata': 20,
  'lesson rc-heli-controller': 30, 'lesson fpv-drone-controller': 30, 'lesson rc-heli-forward': 30, 'race marshfield-tree-pylons': 30, 'race town-karting': 25,
  'mission town-delivery': 25, 'lesson rc-plane-controller': 25, 'lesson real-plane-takeoff': 25, 'lesson real-plane-controller': 25, 'lesson real-heli-hover': 25,
  'race town-strip-loop': 25, 'lesson rc-plane-controls': 25,
};
const OTHER = 15;
/** What the first part of the screens' machine does besides (check.yml), as long as this many seconds of runs: in Chromium more, in Firefox less. */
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
