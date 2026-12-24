// Everything to press, pick or read a state from says what it is in a tooltip: the app is for people
// who don't know its words ("Connected", "Shipped"). A title on what is around it counts too.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parse } from 'vue/compiler-sfc';

const SRC = new URL('../src/', import.meta.url);
interface Prop { name: string; value?: { content: string }; arg?: { content?: string }; loc: { source: string } }
interface Element { type: number; tag?: string; props?: Prop[]; children?: Element[]; loc: { start: { line: number }; source: string } }

const named = (n: Element, name: string) => (n.props ?? []).filter((p) => p.name === name || p.arg?.content === name);
/** Buttons, lists to pick from, pills, and words with a help cursor, that can be seen. */
const needsOne = (n: Element) => !named(n, 'hidden').length && (n.tag === 'button' || n.tag === 'select' || named(n, 'class').some((p) => /\b(pill|help)\b/.test(p.loc.source)));
const hasOne = (n: Element) => named(n, 'title').length > 0;

test('every button, list and pill has a tooltip', () => {
  const missing: string[] = [];
  for (const file of readdirSync(SRC).filter((f) => f.endsWith('.vue'))) {
    const { descriptor } = parse(readFileSync(new URL(file, SRC), 'utf8'));
    const look = (n: Element, covered: boolean) => {
      // A dialog's title is its heading, not a tooltip.
      const now = !/Modal|Dialog/.test(n.tag ?? '') && (covered || hasOne(n));
      if (n.type === 1 && needsOne(n) && !now) missing.push(`${file}:${n.loc.start.line} ${n.loc.source.replace(/\s+/g, ' ').slice(0, 130)}`);
      for (const c of n.children ?? []) look(c, now);
    };
    if (descriptor.template?.ast) look(descriptor.template.ast as unknown as Element, false);
  }
  assert.deepEqual(missing, []);
});
