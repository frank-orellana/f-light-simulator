// What the benchmark's tables share (bench.ts, benchResults.ts).
export const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
export const line = (cells: (string | number)[]) => cells.map((c, i) => (i ? String(c).padStart(10) : String(c).padEnd(16))).join('');
