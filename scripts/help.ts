// For the tools: --help prints the comment at the top of the tool's own file.
import { readFileSync } from 'node:fs';

/** Pass import.meta.url. Ends the program if help was asked for. */
export function help(url: string) {
  if (!process.argv.some((arg) => arg === '--help' || arg === '-h')) return;
  console.log(comment(readFileSync(new URL(url), 'utf8')));
  process.exit();
}

/** The comment that a file begins with, as text: lines of //, or one in stars. */
export function comment(source: string): string {
  const lines = source.split(/\r?\n/).filter((line) => !line.startsWith('#!'));
  const starred = lines[0].startsWith('/**'), end = lines.findIndex((line) => (starred ? line.includes('*/') : !line.startsWith('//')));
  return lines.slice(starred ? 1 : 0, end).map((line) => line.replace(starred ? /^ \* ?/ : /^\/\/ ?/, '')).join('\n');
}
