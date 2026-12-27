// Reads, searches, checks, and updates i18n locale strings across the split locale modules
// without opening the full locale files.
//
// Usage:
//   pnpm i18n find <query> [--app <name>|all]
//   pnpm i18n get <dot.key> [--app <name>]
//   pnpm i18n set <dot.key> --en "<val>" --es "<val>" [--app <name>]
//   pnpm i18n check [--app <name>|all]
//
// Apps (--app, default: web): web, builder, controllers, geodata (or all for find/check).
//
// Examples:
//   pnpm i18n get title
//   pnpm i18n find "Turtle mode" --app web
//   pnpm i18n set inGame.example --en "Hello" --es "Hola"
//   pnpm i18n check --app all
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { help } from './help.ts';

help(import.meta.url);

const root = fileURLToPath(new URL('..', import.meta.url));

const APPS: Record<string, string> = {
  web: 'apps/web/src/i18n/locales',
  builder: 'apps/tools/race-track-builder/src/i18n/locales',
  controllers: 'apps/tools/game-controllers/src/i18n/locales',
  geodata: 'apps/tools/geodata/src/i18n/locales',
};

interface LeafEntry {
  key: string;
  file: string;
  line: number;
  endLine: number;
  start: number;
  end: number;
  kind: 'string' | 'other';
  value: string;
}

interface ObjLocation {
  file: string;
  closePos: number;
  indent: string;
}

interface ParsedFile {
  file: string;
  text: string;
  sf: ts.SourceFile;
  imports: Map<string, string>; // localName -> resolvedFilePath
  exports: Map<string, ts.ObjectLiteralExpression>;
}

function resolveImport(fromFile: string, spec: string): string | null {
  if (!spec.startsWith('.')) return null;
  const base = resolve(dirname(fromFile), spec);
  for (const cand of [base, `${base}.ts`, `${base}/index.ts`]) {
    if (existsSync(cand) && cand.endsWith('.ts')) return cand;
  }
  return null;
}

function parseFile(file: string, cache: Map<string, ParsedFile>): ParsedFile {
  const hit = cache.get(file);
  if (hit) return hit;
  const text = readFileSync(file, 'utf8');
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const imports = new Map<string, string>();
  const exports = new Map<string, ts.ObjectLiteralExpression>();
  for (const s of sf.statements) {
    if (ts.isImportDeclaration(s) && ts.isStringLiteral(s.moduleSpecifier) && s.importClause?.namedBindings) {
      if (s.importClause.isTypeOnly) continue;
      const target = resolveImport(file, s.moduleSpecifier.text);
      if (!target) continue;
      if (ts.isNamedImports(s.importClause.namedBindings)) {
        for (const el of s.importClause.namedBindings.elements) {
          if (el.isTypeOnly) continue;
          imports.set(el.name.text, target);
        }
      }
    } else if (ts.isVariableStatement(s)) {
      for (const d of s.declarationList.declarations) {
        if (ts.isIdentifier(d.name) && d.initializer && ts.isObjectLiteralExpression(d.initializer)) {
          exports.set(d.name.text, d.initializer);
        }
      }
    }
  }
  const parsed: ParsedFile = { file, text, sf, imports, exports };
  cache.set(file, parsed);
  return parsed;
}

function propKeyName(name: ts.PropertyName, sf: ts.SourceFile): string {
  if (ts.isIdentifier(name)) return name.text;
  if (ts.isStringLiteral(name) || ts.isNumericLiteral(name)) return name.text;
  return name.getText(sf);
}

const unwrap = (node: ts.Expression): ts.Expression => {
  let cur = node;
  while (ts.isAsExpression(cur) || ts.isSatisfiesExpression(cur) || ts.isParenthesizedExpression(cur)) {
    cur = cur.expression;
  }
  return cur;
};

function collectObject(
  pf: ParsedFile,
  obj: ts.ObjectLiteralExpression,
  prefix: string,
  cache: Map<string, ParsedFile>,
  leaves: Map<string, LeafEntry>,
  objs: Map<string, ObjLocation>,
) {
  const closePos = obj.getEnd() - 1;
  const closeLine = pf.sf.getLineAndCharacterOfPosition(closePos).line;
  const lineStart = pf.sf.getLineStarts()[closeLine];
  const indentMatch = /^(\s*)/.exec(pf.text.slice(lineStart, closePos));
  const indent = `${indentMatch ? indentMatch[1] : ''}  `;
  if (prefix) objs.set(prefix, { file: pf.file, closePos, indent });

  for (const prop of obj.properties) {
    if (ts.isSpreadAssignment(prop) && ts.isIdentifier(prop.expression)) {
      const id = prop.expression.text;
      const target = pf.imports.get(id);
      if (target) {
        const sub = parseFile(target, cache);
        const subObj = sub.exports.get(id);
        if (subObj) collectObject(sub, subObj, prefix, cache, leaves, objs);
      } else {
        const localObj = pf.exports.get(id);
        if (localObj) collectObject(pf, localObj, prefix, cache, leaves, objs);
      }
      continue;
    }
    if (!ts.isPropertyAssignment(prop)) continue;
    const key = propKeyName(prop.name, pf.sf);
    const full = prefix ? `${prefix}.${key}` : key;
    const init = unwrap(prop.initializer);
    if (ts.isObjectLiteralExpression(init)) {
      collectObject(pf, init, full, cache, leaves, objs);
    } else if (ts.isStringLiteral(init) || ts.isNoSubstitutionTemplateLiteral(init)) {
      const line = pf.sf.getLineAndCharacterOfPosition(init.getStart(pf.sf)).line + 1;
      const endLine = pf.sf.getLineAndCharacterOfPosition(init.getEnd()).line + 1;
      leaves.set(full, {
        key: full, file: pf.file, line, endLine,
        start: init.getStart(pf.sf), end: init.getEnd(),
        kind: 'string', value: init.text,
      });
    } else {
      const line = pf.sf.getLineAndCharacterOfPosition(init.getStart(pf.sf)).line + 1;
      const endLine = pf.sf.getLineAndCharacterOfPosition(init.getEnd()).line + 1;
      const raw = init.getText(pf.sf).replace(/\s+/g, ' ');
      leaves.set(full, {
        key: full, file: pf.file, line, endLine,
        start: init.getStart(pf.sf), end: init.getEnd(),
        kind: 'other', value: raw.length > 90 ? `${raw.slice(0, 87)}…` : raw,
      });
    }
  }
}

function loadLocale(app: string, lang: 'en' | 'es') {
  const relDir = APPS[app];
  if (!relDir) throw new Error(`Unknown app "${app}". Expected one of: ${Object.keys(APPS).join(', ')}`);
  const entry = resolve(root, relDir, `${lang}.ts`);
  const cache = new Map<string, ParsedFile>();
  const pf = parseFile(entry, cache);
  const obj = pf.exports.get(lang);
  if (!obj) throw new Error(`Could not find export const ${lang} in ${entry}`);
  const leaves = new Map<string, LeafEntry>();
  const objs = new Map<string, ObjLocation>();
  collectObject(pf, obj, '', cache, leaves, objs);
  return { leaves, objs };
}

function parseFlags(args: string[]): { flags: Record<string, string>; positional: string[] } {
  const flags: Record<string, string> = {};
  const positional: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = args[i + 1];
      if (next === undefined) throw new Error(`Missing value for --${key}`);
      flags[key] = next;
      i++;
    } else {
      positional.push(a);
    }
  }
  return { flags, positional };
}

function quoteSingle(val: string): string {
  return `'${val.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\r?\n/g, '\\n')}'`;
}

function rel(p: string): string {
  return relative(root, p).replace(/\\/g, '/');
}

function setKeyInLang(app: string, lang: 'en' | 'es', dotKey: string, val: string) {
  const { leaves, objs } = loadLocale(app, lang);
  const hit = leaves.get(dotKey);
  if (hit) {
    if (hit.kind !== 'string') {
      throw new Error(`Cannot overwrite non-string entry ${lang}.${dotKey} at ${rel(hit.file)}:L${hit.line}-${hit.endLine}`);
    }
    const text = readFileSync(hit.file, 'utf8');
    const updated = text.slice(0, hit.start) + quoteSingle(val) + text.slice(hit.end);
    writeFileSync(hit.file, updated, 'utf8');
    console.log(`Updated ${lang} ${dotKey} in ${rel(hit.file)}:L${hit.line}`);
    return;
  }

  const parts = dotKey.split('.');
  const leafName = parts.pop()!;
  const parentKey = parts.join('.');
  const parent = objs.get(parentKey);
  if (!parent) {
    throw new Error(`Parent object "${parentKey || '(root)'}" not found in ${app}/${lang}; add parent manually.`);
  }
  const keyText = /^[A-Za-z_$][\w$]*$/.test(leafName) ? leafName : quoteSingle(leafName);
  const text = readFileSync(parent.file, 'utf8');
  const before = text.slice(0, parent.closePos);
  const after = text.slice(parent.closePos);
  const needsNewline = !before.endsWith('\n');
  const trimBefore = before.replace(/\s*$/, '');
  const needsComma = !trimBefore.endsWith(',') && !trimBefore.endsWith('{');
  const insertPrefix = needsComma ? `${trimBefore},\n` : (needsNewline ? `${before}\n` : before);
  const line = `${parent.indent}${keyText}: ${quoteSingle(val)},\n`;
  writeFileSync(parent.file, insertPrefix + line + after, 'utf8');
  console.log(`Inserted ${lang} ${dotKey} into ${rel(parent.file)}`);
}

function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  if (!cmd) throw new Error('Expected subcommand: find, get, set, or check (try pnpm i18n --help)');
  const { flags, positional } = parseFlags(rest);
  const appFlag = flags.app ?? 'web';
  const targetApps = appFlag === 'all' ? Object.keys(APPS) : [appFlag];

  if (cmd === 'find') {
    const query = positional.join(' ').trim().toLowerCase();
    if (!query) throw new Error('Usage: pnpm i18n find <query> [--app <name>|all]');
    let count = 0;
    for (const app of targetApps) {
      const { leaves } = loadLocale(app, 'en');
      for (const e of leaves.values()) {
        if (e.key.toLowerCase().includes(query) || e.value.toLowerCase().includes(query)) {
          console.log(`${app.padEnd(11)} ${e.key}  ${rel(e.file)}:${e.line}  ${e.value}`);
          count++;
        }
      }
    }
    if (!count) console.log(`No matches for "${query}".`);
    return;
  }

  if (cmd === 'get') {
    const dotKey = positional[0];
    if (!dotKey) throw new Error('Usage: pnpm i18n get <dot.key> [--app <name>]');
    const app = targetApps[0];
    const en = loadLocale(app, 'en').leaves.get(dotKey);
    const es = loadLocale(app, 'es').leaves.get(dotKey);
    if (!en && !es) throw new Error(`Key "${dotKey}" not found in app "${app}".`);
    if (en) console.log(`en  ${rel(en.file)}:${en.line}  ${en.value}`);
    else console.log('en  (missing)');
    if (es) console.log(`es  ${rel(es.file)}:${es.line}  ${es.value}`);
    else console.log('es  (missing)');
    return;
  }

  if (cmd === 'set') {
    const dotKey = positional[0];
    if (!dotKey) throw new Error('Usage: pnpm i18n set <dot.key> --en "<val>" --es "<val>" [--app <name>]');
    if (flags.en === undefined || flags.es === undefined) throw new Error('set requires both --en and --es values');
    const app = targetApps[0];
    // Validate both sides exist or can be inserted before mutating either.
    const enData = loadLocale(app, 'en');
    const esData = loadLocale(app, 'es');
    const enHit = enData.leaves.get(dotKey);
    const esHit = esData.leaves.get(dotKey);
    if (enHit && enHit.kind !== 'string') throw new Error(`Cannot overwrite non-string en.${dotKey} at ${rel(enHit.file)}:L${enHit.line}-${enHit.endLine}`);
    if (esHit && esHit.kind !== 'string') throw new Error(`Cannot overwrite non-string es.${dotKey} at ${rel(esHit.file)}:L${esHit.line}-${esHit.endLine}`);
    setKeyInLang(app, 'en', dotKey, flags.en);
    setKeyInLang(app, 'es', dotKey, flags.es);
    return;
  }

  if (cmd === 'check') {
    let errors = 0;
    for (const app of targetApps) {
      const en = loadLocale(app, 'en').leaves;
      const es = loadLocale(app, 'es').leaves;
      const missingInEs = [...en.keys()].filter((k) => !es.has(k));
      const extraInEs = [...es.keys()].filter((k) => !en.has(k));
      if (!missingInEs.length && !extraInEs.length) {
        console.log(`ok   ${app.padEnd(12)} ${en.size} keys match`);
      } else {
        errors++;
        console.log(`FAIL ${app.padEnd(12)} missingInEs=${missingInEs.length} extraInEs=${extraInEs.length}`);
        for (const k of missingInEs) console.log(`  - es missing: ${k}`);
        for (const k of extraInEs) console.log(`  - es extra:   ${k}`);
      }
    }
    if (errors) process.exit(1);
    return;
  }

  throw new Error(`Unknown subcommand "${cmd}". Use find, get, set, or check (try pnpm i18n --help).`);
}

main();
