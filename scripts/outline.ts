// Prints a compact structural outline (symbols, Vue blocks, top-level template elements,
// section comments, or Markdown headings) with 1-based line numbers so agents can read
// only the lines they need.
//
// Usage:
//   pnpm outline <file> [file...]
//   pnpm outline <file.md> --section <query>
//
// Examples:
//   pnpm outline apps/web/src/App.vue
//   pnpm outline docs/PERFORMANCE.md
//   pnpm outline docs/DECISIONS.md --section "Rendering and performance"
//   pnpm outline packages/core/src/session.ts apps/web/src/ui/StartMenu.vue
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { help } from './help.ts';

help(import.meta.url);

function lineOf(sf: ts.SourceFile, pos: number, offset: number): number {
  return sf.getLineAndCharacterOfPosition(pos).line + 1 + offset;
}

function endLineOf(sf: ts.SourceFile, node: ts.Node, offset: number): number {
  return sf.getLineAndCharacterOfPosition(node.getEnd()).line + 1 + offset;
}

function fmtRange(start: number, end: number): string {
  const s = start === end ? `L${start}` : `L${start}-${end}`;
  return s.padEnd(11);
}

function rhsHint(init: ts.Expression | undefined, sf: ts.SourceFile): string {
  if (!init) return '';
  if (ts.isArrowFunction(init) || ts.isFunctionExpression(init)) {
    const params = init.parameters.map((p) => p.name.getText(sf)).join(', ');
    const isAsync = init.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword);
    return ` = ${isAsync ? 'async ' : ''}(${params.slice(0, 48)}${params.length > 48 ? '…' : ''}) =>`;
  }
  if (ts.isCallExpression(init)) {
    const callee = init.expression.getText(sf);
    return ` = ${callee.slice(0, 40)}(...)`;
  }
  if (ts.isNewExpression(init)) {
    return ` = new ${init.expression.getText(sf).slice(0, 32)}(...)`;
  }
  if (ts.isObjectLiteralExpression(init)) return ' = { ... }';
  if (ts.isArrayLiteralExpression(init)) return ` = [${init.elements.length}]`;
  const text = init.getText(sf).replace(/\s+/g, ' ');
  return text.length <= 44 ? ` = ${text}` : ` = ${text.slice(0, 41)}…`;
}

function hasExport(node: ts.Node): boolean {
  if (!ts.canHaveModifiers(node)) return false;
  return !!ts.getModifiers(node)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
}

function emitDividerComments(text: string, lineOffset: number, out: { line: number; text: string }[]) {
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (/^\/\/\s*(-{2,}|={2,})\s*[^-=\s]/.test(trimmed)) {
      out.push({ line: i + 1 + lineOffset, text: `${fmtRange(i + 1 + lineOffset, i + 1 + lineOffset)} ${trimmed.slice(0, 90)}` });
    }
  }
}

function outlineTs(code: string, fileName: string, lineOffset: number): string[] {
  const kind = fileName.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(fileName, code, ts.ScriptTarget.Latest, true, kind);
  const entries: { line: number; text: string }[] = [];

  emitDividerComments(code, lineOffset, entries);

  for (const stmt of sf.statements) {
    const start = lineOf(sf, stmt.getStart(sf), lineOffset);
    const end = endLineOf(sf, stmt, lineOffset);
    const exp = hasExport(stmt) ? 'export ' : '';

    if (ts.isImportDeclaration(stmt)) continue;

    if (ts.isFunctionDeclaration(stmt)) {
      const name = stmt.name?.getText(sf) ?? '(default)';
      const isAsync = stmt.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword) ? 'async ' : '';
      const params = stmt.parameters.map((p) => p.name.getText(sf)).join(', ');
      const pShort = params.length > 52 ? `${params.slice(0, 49)}…` : params;
      entries.push({ line: start, text: `${fmtRange(start, end)} ${exp}${isAsync}function ${name}(${pShort})` });
    } else if (ts.isClassDeclaration(stmt)) {
      const name = stmt.name?.getText(sf) ?? '(default)';
      entries.push({ line: start, text: `${fmtRange(start, end)} ${exp}class ${name}` });
      for (const m of stmt.members) {
        if ((ts.isMethodDeclaration(m) || ts.isConstructorDeclaration(m) || ts.isGetAccessorDeclaration(m)) && m.name) {
          const ms = lineOf(sf, m.getStart(sf), lineOffset);
          const me = endLineOf(sf, m, lineOffset);
          const mn = ts.isConstructorDeclaration(m) ? 'constructor' : m.name.getText(sf);
          entries.push({ line: ms, text: `${fmtRange(ms, me)}   .${mn}()` });
        }
      }
    } else if (ts.isInterfaceDeclaration(stmt)) {
      entries.push({ line: start, text: `${fmtRange(start, end)} ${exp}interface ${stmt.name.getText(sf)}` });
    } else if (ts.isTypeAliasDeclaration(stmt)) {
      entries.push({ line: start, text: `${fmtRange(start, end)} ${exp}type ${stmt.name.getText(sf)}` });
    } else if (ts.isEnumDeclaration(stmt)) {
      entries.push({ line: start, text: `${fmtRange(start, end)} ${exp}enum ${stmt.name.getText(sf)}` });
    } else if (ts.isVariableStatement(stmt)) {
      const kw = (stmt.declarationList.flags & ts.NodeFlags.Const) ? 'const'
        : (stmt.declarationList.flags & ts.NodeFlags.Let) ? 'let' : 'var';
      for (const d of stmt.declarationList.declarations) {
        const ds = lineOf(sf, d.getStart(sf), lineOffset);
        const de = endLineOf(sf, d, lineOffset);
        const name = d.name.getText(sf).replace(/\s+/g, ' ');
        const nShort = name.length > 42 ? `${name.slice(0, 39)}…` : name;
        entries.push({ line: ds, text: `${fmtRange(ds, de)} ${exp}${kw} ${nShort}${rhsHint(d.initializer, sf)}` });
      }
    } else if (ts.isExpressionStatement(stmt) && ts.isCallExpression(stmt.expression)) {
      const callee = stmt.expression.expression.getText(sf);
      if (/^(watch|watchEffect|onMounted|onBeforeUnmount|onUnmounted|onErrorCaptured|provide|defineExpose)$/.test(callee)) {
        const first = stmt.expression.arguments[0]?.getText(sf).replace(/\s+/g, ' ').slice(0, 44) ?? '';
        entries.push({ line: start, text: `${fmtRange(start, end)} ${callee}(${first}${first.length === 44 ? '…' : ''})` });
      }
    }
  }

  entries.sort((a, b) => a.line - b.line);
  return entries.map((e) => e.text);
}

const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);

function outlineVueTemplate(lines: string[], startLine: number, endLine: number): string[] {
  const out: string[] = [];
  const text = lines.slice(startLine, endLine - 1).join('\n');
  const lineAt = (idx: number) => startLine + 1 + text.slice(0, idx).split('\n').length - 1;
  const tokenRe = /<!--[\s\S]*?-->|<\/([a-zA-Z][\w:-]*)\s*>|<([a-zA-Z][\w:-]*)(?:[^>"']|"[^"]*"|'[^']*')*>/g;
  let depth = 0;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(text))) {
    if (m[0].startsWith('<!--')) continue;
    if (m[1]) {
      depth = Math.max(0, depth - 1);
      continue;
    }
    const name = m[2];
    const selfClose = m[0].endsWith('/>') || VOID_TAGS.has(name.toLowerCase());
    if (depth === 0) {
      const ln = lineAt(m.index);
      out.push(`${fmtRange(ln, ln)} <${name}>`);
    }
    if (!selfClose) depth++;
  }
  return out;
}

function outlineVue(content: string, filePath: string): string[] {
  const lines = content.split(/\r?\n/);
  const blocks: { kind: string; attr: string; start: number; end: number }[] = [];
  const openRe = /^<(script|template|style)(\s[^>]*)?>/;
  let i = 0;
  while (i < lines.length) {
    const m = openRe.exec(lines[i]);
    if (m) {
      const kind = m[1];
      const attr = (m[2] ?? '').trim();
      const start = i + 1;
      const closeRe = new RegExp(`^</${kind}>`);
      let j = i;
      if (!new RegExp(`</${kind}>`).test(lines[i]) && !/\/>$/.test(lines[i].trim())) {
        j = i + 1;
        while (j < lines.length && !closeRe.test(lines[j])) j++;
      }
      blocks.push({ kind, attr, start, end: Math.min(j + 1, lines.length) });
      i = j + 1;
    } else {
      i++;
    }
  }

  const out: string[] = [];
  for (const b of blocks) {
    out.push(`  [${b.kind}${b.attr ? ' ' + b.attr : ''}] L${b.start}-${b.end} (${b.end - b.start + 1} lines)`);
  }
  for (const b of blocks) {
    if (b.kind === 'script' && b.end > b.start) {
      const scriptCode = lines.slice(b.start, b.end - 1).join('\n');
      out.push('  -- script --');
      for (const l of outlineTs(scriptCode, `${filePath}.ts`, b.start)) out.push(`  ${l}`);
    } else if (b.kind === 'template' && b.end > b.start) {
      out.push('  -- template (top-level) --');
      for (const l of outlineVueTemplate(lines, b.start, b.end)) out.push(`  ${l}`);
    }
  }
  return out;
}

interface MarkdownSection {
  level: number;
  title: string;
  start: number;
  end: number;
}

function parseMarkdownSections(content: string): { lines: string[]; sections: MarkdownSection[] } {
  const lines = content.split(/\r?\n/);
  const headings: { level: number; title: string; start: number }[] = [];
  let fence: { char: string; len: number } | null = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (fence) {
      const closeRe = new RegExp(`^ {0,3}${fence.char}{${fence.len},}\\s*$`);
      if (closeRe.test(line)) fence = null;
      continue;
    }
    const open = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (open) {
      fence = { char: open[1][0], len: open[1].length };
      continue;
    }
    const heading = /^ {0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) {
      headings.push({ level: heading[1].length, title: heading[2].trim(), start: i + 1 });
    }
  }

  const sections: MarkdownSection[] = headings.map((h, i) => {
    let end = lines.length;
    for (let j = i + 1; j < headings.length; j++) {
      if (headings[j].level <= h.level) {
        end = headings[j].start - 1;
        break;
      }
    }
    while (end > h.start && lines[end - 1].trim() === '') end--;
    return { ...h, end };
  });

  return { lines, sections };
}

function outlineMarkdown(content: string): string[] {
  const { sections } = parseMarkdownSections(content);
  return sections.map((h) => `  ${fmtRange(h.start, h.end)} ${'  '.repeat(h.level - 1)}${'#'.repeat(h.level)} ${h.title}`);
}

function extractMarkdownSections(content: string, file: string, query: string): string[] {
  const { lines, sections } = parseMarkdownSections(content);
  const q = query.trim().toLowerCase();
  const exact = sections.filter((h) => h.title.toLowerCase() === q);
  const matches = exact.length ? exact : sections.filter((h) => h.title.toLowerCase().includes(q));
  const selected: MarkdownSection[] = [];
  for (const h of matches) {
    if (selected.some((s) => h.start >= s.start && h.end <= s.end)) continue;
    selected.push(h);
  }
  return selected.map((h) => `=== ${file} L${h.start}-${h.end} (${'#'.repeat(h.level)} ${h.title})\n${lines.slice(h.start - 1, h.end).join('\n')}`);
}

function main() {
  const args = process.argv.slice(2);
  const files: string[] = [];
  let sectionQuery: string | undefined;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--section' || arg === '-s') {
      const value = args[++i];
      if (!value) throw new Error(`${arg} requires a heading query`);
      sectionQuery = value;
    } else if (arg.startsWith('--section=')) {
      const value = arg.slice('--section='.length);
      if (!value) throw new Error('--section requires a heading query');
      sectionQuery = value;
    } else {
      files.push(arg);
    }
  }

  if (!files.length) throw new Error('Usage: pnpm outline <file> [file...] [--section <query>]');

  if (sectionQuery !== undefined) {
    for (const file of files) {
      if (!file.endsWith('.md')) throw new Error(`--section only supports Markdown (.md) files: ${file}`);
      const content = readFileSync(resolve(process.cwd(), file), 'utf8');
      const blocks = extractMarkdownSections(content, file, sectionQuery);
      if (!blocks.length) {
        console.error(`No section matching "${sectionQuery}" in ${file}`);
        process.exitCode = 1;
        continue;
      }
      console.log(blocks.join('\n\n'));
    }
    return;
  }

  for (const file of files) {
    const abs = resolve(process.cwd(), file);
    const content = readFileSync(abs, 'utf8');
    const lineCount = content.split(/\r?\n/).length;
    console.log(`=== ${file} (${lineCount} lines)`);
    const lines = file.endsWith('.vue')
      ? outlineVue(content, file)
      : file.endsWith('.md')
        ? outlineMarkdown(content)
        : outlineTs(content, file, 0).map((l) => `  ${l}`);
    console.log(lines.join('\n'));
  }
}

main();
