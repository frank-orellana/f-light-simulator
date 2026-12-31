import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appTitle } from '../appTitle.ts';

test('the dev server says dev', () => {
  assert.equal(appTitle({ serve: true, mode: 'development', channel: '' }), 'f-light dev');
});

test('a preview and a bench build say preview, whatever channel the environment names', () => {
  assert.equal(appTitle({ serve: false, mode: 'preview', channel: '' }), 'f-light preview');
  assert.equal(appTitle({ serve: false, mode: 'bench', channel: '' }), 'f-light preview');
});

test('the Android and Windows apps say their channel: dev and test', () => {
  for (const mode of ['android', 'offline']) {
    assert.equal(appTitle({ serve: false, mode, channel: 'dev' }), 'f-light dev');
    assert.equal(appTitle({ serve: false, mode, channel: 'test' }), 'f-light test');
  }
});

test('the hosted site\'s test channel says test', () => {
  assert.equal(appTitle({ serve: false, mode: 'test', channel: '' }), 'f-light test');
});

test('the players see simulator: the hosted site, and the apps without a channel', () => {
  assert.equal(appTitle({ serve: false, mode: 'production', channel: '' }), 'f-light simulator');
  assert.equal(appTitle({ serve: false, mode: 'android', channel: '' }), 'f-light simulator');
  assert.equal(appTitle({ serve: false, mode: 'offline', channel: '' }), 'f-light simulator');
});

test('a channel name the apps do not use is not put in the title', () => {
  assert.equal(appTitle({ serve: false, mode: 'android', channel: 'sneaky <b>' }), 'f-light simulator');
});
