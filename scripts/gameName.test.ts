// What people read has the game's name (packages/core/src/gameName.ts), and none it had before.
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildLanding } from '../apps/landing/build.ts';
import { buildOtpEmail, type AuthEmailType } from '../apps/server/src/email.ts';
import { page } from '../apps/tools/app-updates/src/page.ts';
import { appTitle } from '../apps/web/appTitle.ts';
import { APP_IDS } from '../packages/core/src/appSignIn.ts';
import { GAME_NAME, GAME_SHORT } from '../packages/core/src/gameName.ts';
import { appBuild } from './appBuild.ts';

const read = (file: string) => readFileSync(join(import.meta.dirname, '..', file), 'utf8');
/** Not the packages (@f-light/core) nor what is kept under it (f-light.profile, ~/.f-light): no player sees those. */
const OLD = /(?<![@.])\bf-light(?![/.:]\w)|(?<!Cadet )\bflight sim(ulator)?\b/i;
const found = (text: string, pattern: RegExp) => { const [, match] = pattern.exec(text) ?? []; assert.ok(match, String(pattern)); return match; };

test('page titles, the manifest and the labels of the apps', () => {
  const channels = ['dev', 'test', 'preview'].map((channel) => `${GAME_SHORT} ${channel}`), strings = read('apps/web/android/app/src/main/res/values/strings.xml');
  assert.equal(found(read('apps/web/index.html'), /<title>(.*)<\/title>/), GAME_NAME);
  assert.equal(appTitle({ serve: false, mode: 'production', channel: '' }), GAME_NAME);
  for (const [serve, mode, channel] of [[true, 'development', ''], [false, 'test', ''], [false, 'preview', ''], [false, 'android', 'dev'], [false, 'offline', 'test']] as const) {
    assert.ok(channels.includes(appTitle({ serve, mode, channel })), mode);
  }
  const { name, short_name } = JSON.parse(read('apps/web/public/site.webmanifest')) as Record<string, string>;
  assert.deepEqual([name, short_name], [GAME_NAME, GAME_SHORT]);
  assert.equal(found(strings, /"app_name">(.*?)</), GAME_SHORT, 'a launcher cuts a longer one');
  assert.equal(found(strings, /"title_activity_main">(.*?)</), GAME_NAME);
  assert.equal(found(read('apps/web/android/app/build.gradle'), /appLabel: channel \? '(.*?) ' \+ channel/), GAME_SHORT);
  assert.equal(found(read('apps/web/capacitor.config.ts'), /appName: '(.*?)'/), GAME_SHORT);
  for (const file of ['apps/web/trees.html', 'apps/tools/game-controllers/index.html', 'apps/tools/race-track-builder/index.html', 'apps/tools/geodata/src/ui/index.html']) {
    assert.ok(found(read(file), /<title>(.*)<\/title>/).startsWith(`${GAME_SHORT} `), file);
  }
  for (const language of ['en', 'es']) assert.doesNotMatch(page({ apps: {}, windows: {} }, language), OLD);
});

test('the apps’ ids, programs and files', () => {
  const ID = 'com.cadetflight.simulator', android = 'apps/web/android/app';
  assert.deepEqual(APP_IDS, ['', '.dev', '.test', '.debug', '.unpackaged'].map((end) => ID + end));
  const gradle = read(`${android}/build.gradle`), strings = read(`${android}/src/main/res/values/strings.xml`);
  for (const [text, pattern] of [
    [gradle, /namespace = "(.*?)"/], [gradle, /applicationId "(.*?)"/], [read('apps/web/capacitor.config.ts'), /appId: '(.*?)'/],
    [strings, /"package_name">(.*?)</], [strings, /"custom_url_scheme">(.*?)</],
  ] as const) assert.equal(found(text, pattern), ID);
  for (const kind of ['main', 'dev']) {
    const folder = `${android}/src/${kind}/java/${ID.replaceAll('.', '/')}`; // Java's rule: a folder for each part of it
    for (const file of readdirSync(join(import.meta.dirname, '..', folder))) assert.equal(found(read(join(folder, file)), /^package (.*?);/), ID, file);
  }
  assert.deepEqual([[], ['--test'], ['--dev', '--server=http://192.168.1.2:5173']].map((args) => appBuild(args).name), [GAME_NAME, `${GAME_SHORT} test`, `${GAME_SHORT} dev`]);
  // What makes them, and what looks for them by name.
  for (const file of ['apps/desktop/build.ts', 'apps/desktop/DisplaySetup.cs', '.github/workflows/check.yml', '.github/workflows/desktop-linux.yml', 'scripts/android.ts', 'apps/tools/app-updates/src/kept.ts', 'apps/tools/app-updates/src/server.ts']) {
    for (const line of read(file).split('\n')) assert.doesNotMatch(line.replace('RC and cockpit flight simulator', ''), OLD, file);
  }
});

test('mails', () => {
  for (const type of ['sign-in', 'email-verification', 'forget-password', 'change-email'] satisfies AuthEmailType[]) {
    for (const language of ['en', 'es']) {
      const { subject, text } = buildOtpEmail('someone@example.com', '123456', type, language as 'en' | 'es');
      for (const words of [subject, text]) {
        assert.ok(words.includes(GAME_SHORT), words);
        assert.doesNotMatch(words, OLD);
      }
    }
  }
});

test('the landing page', () => {
  const folder = mkdtempSync(join(tmpdir(), 'landing-'));
  buildLanding(folder, { build: '1', date: new Date(), contact: 'players@example.com' });
  for (const file of ['index.html', 'es/index.html']) {
    const text = readFileSync(join(folder, file), 'utf8');
    assert.ok(found(text, /<title>(.*)<\/title>/).startsWith(GAME_NAME));
    assert.equal(found(text, /<h1>(.*)<\/h1>/), GAME_NAME);
    assert.doesNotMatch(text, OLD);
  }
  rmSync(folder, { recursive: true });
});

test('the words of the game and of its tools', () => {
  for (const folder of ['web', 'tools/app-updates', 'tools/game-controllers', 'tools/geodata', 'tools/race-track-builder'].map((app) => `apps/${app}/src/i18n`)) {
    const files = readdirSync(join(import.meta.dirname, '..', folder), { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.ts'));
    assert.ok(files.length, folder);
    for (const file of files) for (const line of read(join(folder, file)).split('\n')) assert.doesNotMatch(line, OLD, file);
  }
});
