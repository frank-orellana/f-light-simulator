import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appTitle } from '../appTitle.ts';

test('the dev server says dev', () => {
  assert.equal(appTitle({ serve: true, mode: 'development', channel: '' }), 'Cadet Flight dev');
});

test('a preview and a bench build say preview, whatever channel the environment names', () => {
  assert.equal(appTitle({ serve: false, mode: 'preview', channel: '' }), 'Cadet Flight preview');
  assert.equal(appTitle({ serve: false, mode: 'bench', channel: '' }), 'Cadet Flight preview');
});

test('the Android and Windows apps say their channel: dev and test', () => {
  for (const mode of ['android', 'offline']) {
    assert.equal(appTitle({ serve: false, mode, channel: 'dev' }), 'Cadet Flight dev');
    assert.equal(appTitle({ serve: false, mode, channel: 'test' }), 'Cadet Flight test');
  }
});

test('the hosted site\'s test channel says test', () => {
  assert.equal(appTitle({ serve: false, mode: 'test', channel: '' }), 'Cadet Flight test');
});

test('the players see simulator: the hosted site, and the apps without a channel', () => {
  assert.equal(appTitle({ serve: false, mode: 'production', channel: '' }), 'Cadet Flight Simulator');
  assert.equal(appTitle({ serve: false, mode: 'android', channel: '' }), 'Cadet Flight Simulator');
  assert.equal(appTitle({ serve: false, mode: 'offline', channel: '' }), 'Cadet Flight Simulator');
});

test('a channel name the apps do not use is not put in the title', () => {
  assert.equal(appTitle({ serve: false, mode: 'android', channel: 'sneaky <b>' }), 'Cadet Flight Simulator');
});
