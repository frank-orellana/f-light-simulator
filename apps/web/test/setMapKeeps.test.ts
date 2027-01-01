// A map left goes from memory in the built game too. leftBehind.test.ts runs the source, where buildField has a scope of its own; the
// build puts its code in setMap, and there a function that uses the old field has every new one keep it (pnpm smoke maps).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';

test('setMap of the renderer makes no function of its own', () => {
  const file = new URL('../src/render/scene.ts', import.meta.url);
  const source = ts.createSourceFile('scene.ts', readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true), made: string[] = [], bodies: ts.Node[] = [];
  const find = (node: ts.Node) => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === 'setMap' && node.body) bodies.push(node.body);
    ts.forEachChild(node, find);
  };
  const look = (node: ts.Node) => {
    if (ts.isFunctionLike(node)) made.push(node.getText());
    ts.forEachChild(node, look);
  };
  find(source);
  assert.ok(bodies.length === 1 && bodies[0].getText().includes('buildField('), 'setMap is where the field is made');
  look(bodies[0]);
  assert.deepEqual(made, []);
});
