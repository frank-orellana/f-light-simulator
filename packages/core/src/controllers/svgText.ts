// Words in a controller's drawing (gamepadSvg.ts, hotasSvg.ts).

/** Text as it goes in an SVG. */
export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Words in lines of at most `fits` characters. */
export function wrap(text: string, fits: number): string[] {
  const out: string[] = [];
  for (const word of text.split(' ')) {
    const last = out.at(-1);
    if (last !== undefined && `${last} ${word}`.length <= fits) out[out.length - 1] = `${last} ${word}`;
    else out.push(word);
  }
  return out;
}
