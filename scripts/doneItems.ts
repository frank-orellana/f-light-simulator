// The open items ("- [ ]") of a to-do file, nested ones too: `pnpm done move` picks one by its own words.
export interface TodoItem {
  start: number;
  /** The line after its last. */
  end: number;
  /** All of it, with what is nested in it, moved to the left edge. */
  text: string;
  /** Its own words only: a nested item's are that item's. */
  own: string;
}

const depth = (line: string) => /^ */.exec(line)![0].length;
const isListLine = (line: string) => /^ *- /.test(line);
const isItem = (line: string) => /^ *- \[.\] /.test(line);

/** The line after a list line's last: at a heading, the next list line no deeper, or text back at the edge after a blank line. */
function endOf(lines: string[], start: number) {
  let end = start + 1;
  for (; end < lines.length; end++) {
    const line = lines[end];
    if (/^#/.test(line) || (isListLine(line) && depth(line) <= depth(lines[start]))) break;
    if (line.trim() === '' && end + 1 < lines.length && !/^\s+/.test(lines[end + 1])) break;
  }
  while (end > start + 1 && lines[end - 1].trim() === '') end--;
  return end;
}

export function openItems(lines: string[]): TodoItem[] {
  const items: TodoItem[] = [];
  lines.forEach((line, start) => {
    if (!/^ *- \[ \] /.test(line)) return;
    const end = endOf(lines, start), edge = depth(line), own: string[] = [];
    for (let i = start; i < end;) {
      if (i > start && isItem(lines[i])) i = endOf(lines, i);
      else own.push(lines[i++]);
    }
    items.push({ start, end, own: own.join('\n'), text: lines.slice(start, end).map((l) => l.slice(Math.min(edge, depth(l)))).join('\n') });
  });
  return items;
}
