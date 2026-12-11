import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AVAILABLE_MODES, findAircraft } from '../src/aircraft.ts';
import { isAssistLevel } from '../src/assist.ts';
import { MAPS } from '../src/maps.ts';
import {
  TUTORIALS, TUTORIAL_TRACKS, TUTORIAL_TRACK_IDS,
  canStartTutorial, defaultTutorialAircraft, defaultTutorialMap, findTutorial, firstTutorial,
  isTrackPlayable, isTutorialPlayable, tutorialAircraft, tutorialMaps, tutorialsIn,
} from '../src/tutorials.ts';

test('training mode is enabled and every track is defined in the tutorial config', () => {
  assert.ok(AVAILABLE_MODES.includes('training'));
  assert.deepEqual(TUTORIAL_TRACKS.map((t) => t.id), TUTORIAL_TRACK_IDS);
  for (const id of TUTORIAL_TRACK_IDS) {
    assert.ok(tutorialsIn(id).length > 0, `track ${id} should list at least one tutorial`);
  }
});

test('tutorial ids are unique and every configured aircraft, map and assist level is valid', () => {
  const ids = new Set<string>();
  const mapIds = new Set(MAPS.map((m) => m.id));
  for (const tutorial of TUTORIALS) {
    assert.ok(!ids.has(tutorial.id), `duplicate tutorial id: ${tutorial.id}`);
    ids.add(tutorial.id);
    assert.ok(TUTORIAL_TRACK_IDS.includes(tutorial.track));
    assert.ok(isAssistLevel(tutorial.assist), `invalid assist on ${tutorial.id}`);
    assert.ok(tutorial.maps.length > 0, `tutorial ${tutorial.id} needs at least one map`);
    for (const mapId of tutorial.maps) assert.ok(mapIds.has(mapId), `unknown map ${mapId} on ${tutorial.id}`);
    for (const aircraftId of tutorial.aircraft) {
      assert.ok(findAircraft(aircraftId), `unknown aircraft ${aircraftId} on ${tutorial.id}`);
    }
    assert.equal(tutorialAircraft(tutorial).length, tutorial.aircraft.length);
    assert.equal(tutorialMaps(tutorial).length, tutorial.maps.length);
    assert.equal(defaultTutorialMap(tutorial), 'town');
  }
});

test('playability respects comingSoon flags as well as flyable aircraft and maps', () => {
  assert.ok(isTrackPlayable('rcPlane'));
  assert.ok(!isTrackPlayable('realPlane'));
  assert.ok(!isTrackPlayable('fpvDrone'));
  assert.ok(!isTrackPlayable('rcHeli'));
  assert.ok(!isTrackPlayable('realHeli'));

  const rcPlane = firstTutorial('rcPlane')!;
  assert.ok(isTutorialPlayable(rcPlane));
  assert.equal(defaultTutorialAircraft(rcPlane), 'cadet');

  const rcHeli = firstTutorial('rcHeli')!;
  assert.ok(!isTutorialPlayable(rcHeli));
  assert.equal(defaultTutorialAircraft(rcHeli), 'heliTrainer');

  const realHeli = firstTutorial('realHeli')!;
  assert.ok(!isTutorialPlayable(realHeli));
  assert.equal(defaultTutorialAircraft(realHeli), 'heliPiston');
});

test('a tutorial starts only when enabled, with an allowed flyable aircraft on an allowed map', () => {
  const rcPlane = findTutorial('rc-plane-takeoff')!;
  assert.ok(canStartTutorial(rcPlane.id, 'cadet', 'town'));
  assert.ok(canStartTutorial(rcPlane.id, 'kestrel', 'town'));
  assert.ok(!canStartTutorial(rcPlane.id, 'whoop', 'town')); // wrong aircraft for track
  assert.ok(!canStartTutorial(rcPlane.id, 'cadet', 'marshfield')); // map not allowed yet

  // Tracks marked comingSoon cannot be started until enabled.
  assert.ok(!canStartTutorial('real-plane-takeoff', 'tourer', 'town'));
  assert.ok(!canStartTutorial('fpv-drone-hover', 'whoop', 'town'));
  assert.ok(!canStartTutorial('fpv-drone-acro', 'racer', 'town'));
  assert.ok(!canStartTutorial('rc-heli-hover', 'heliTrainer', 'town'));
  assert.ok(!canStartTutorial('real-heli-hover', 'heliPiston', 'town'));
  assert.ok(!canStartTutorial('real-heli-hover', 'heliTrainer', 'town'));
  assert.ok(!canStartTutorial('real-heli-hover', undefined, 'town'));
  assert.ok(!canStartTutorial('unknown-lesson', 'cadet', 'town'));
});
