// The last lines a page logged, for a bug report: a few hundred kilobytes at most, however long it runs.

/** Longer lines are cut: a shader's source, a dumped object. */
const MAX_LINE = 4000;

export class LogRing {
  private lines: string[] = [];
  private size = 0;
  private repeats = 0;
  private last = '';
  /** Grows with every line, so a keeper knows whether there is anything new. */
  count = 0;

  readonly most: number;
  /** most: characters kept. */
  constructor(most = 200_000) { this.most = most; }

  /** at: ms since the page opened. A line that comes again and again is counted, not repeated. */
  add(at: number, level: string, text: string): void {
    this.count++;
    const line = `${level} ${text.length > MAX_LINE ? `${text.slice(0, MAX_LINE)}… (${text.length} characters)` : text}`;
    if (line === this.last) { this.repeats++; return; }
    this.endRepeats();
    this.last = line;
    this.push(`${(at / 1000).toFixed(2).padStart(8)} ${line}`);
  }

  private endRepeats() {
    if (this.repeats) this.push(`         (${this.repeats} more like it)`);
    this.repeats = 0;
  }

  private push(line: string) {
    this.lines.push(line);
    this.size += line.length + 1;
    let gone = 0;
    while (this.size > this.most && gone < this.lines.length - 1) this.size -= this.lines[gone++].length + 1;
    if (gone) this.lines.splice(0, gone);
  }

  text(): string {
    return [...this.lines, ...(this.repeats ? [`         (${this.repeats} more like it)`] : [])].join('\n');
  }
}
