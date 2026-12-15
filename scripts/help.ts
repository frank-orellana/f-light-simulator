// For the tools: --help prints the comment at the top of the tool's own file.
import { readFileSync } from 'node:fs';

/** Pass import.meta.url. Ends the program if help was asked for. */
export function help(url: string) {
  if (!process.argv.some((arg) => arg === '--help' || arg === '-h')) return;
  const lines = readFileSync(new URL(url), 'utf8').split(/\r?\n/);
  const end = lines.findIndex((line) => !line.startsWith('//') && !line.startsWith('#!'));
  console.log(lines.slice(0, end).filter((line) => line.startsWith('//')).map((line) => line.replace(/^\/\/ ?/, '')).join('\n'));
  process.exit();
}
