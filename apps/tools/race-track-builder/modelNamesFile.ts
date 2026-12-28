// The models' Spanish names as text (src/i18n/modelNames.es.ts), for the dev server to add and remove one.
const ENTRY = /(?<=[\s{])([a-z][A-Za-z0-9]*): '((?:[^'\\\n]|\\.)*)',?/g;

/** The names in the file, by model id. */
export const spanishNames = (source: string): Record<string, string> => Object.fromEntries(
  source.split('\n').filter((line) => /^ {2}[a-z]/.test(line))
    .flatMap((line) => [...line.matchAll(ENTRY)].map(([, id, name]) => [id, name.replace(/\\(.)/g, '$1')])),
);

/** The file with one more name, on a line of its own under its category's heading, or the last. */
export function withName(source: string, id: string, name: string, category?: string): string {
  const eol = source.includes('\r\n') ? '\r\n' : '\n', lines = source.split(eol);
  const heading = lines.findIndex((line) => line.trim().toLowerCase() === `// ${category}`);
  const after = lines.findIndex((line, i) => i > heading && (line === '};' || (heading >= 0 && line.trim().startsWith('//'))));
  const text = name.replace(/\s+/g, ' ').replace(/['\\]/g, '\\$&');
  lines.splice(after, 0, `  ${id}: '${text}',`);
  return lines.join(eol);
}

/** The file without a model's name. */
export function withoutName(source: string, id: string): string {
  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  return source.split(eol).flatMap((line) => {
    const left = line.replace(ENTRY, (entry, key: string) => (key === id ? '' : entry));
    if (left === line) return [line];
    const words = left.trim().replace(/ {2,}/g, ' ');
    return words ? [`  ${words}`] : [];
  }).join(eol);
}
