import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AVAILABLE_MODES, findAircraft } from '../src/aircraft.ts';
import { isAssistLevel } from '../src/assist.ts';
import { MAPS } from '../src/maps.ts';
import { isShown, showUnreleased } from '../src/release.ts';
import {
  TUTORIALS, TUTORIAL_TRACKS, TUTORIAL_TRACK_IDS,
  canStartTutorial, defaultTutorialAircraft, defaultTutorialMap, findTutorial, firstTutorial,
  isTrackComingSoon, isTrackPlayable, isTutorialPlayable, tutorialAircraft, tutorialMaps, tutorialsIn,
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
    assert.deepEqual(tutorialAircraft(tutorial).map((a) => a.id), tutorial.aircraft.filter((id) => isShown('aircraft', id)));
    assert.equal(tutorialMaps(tutorial).length, tutorial.maps.length);
    assert.equal(defaultTutorialMap(tutorial), 'town');
  }
});

test('all tracks with flyable aircraft are playable while unfinished tracks keep comingSoon badges', () => {
  for (const id of TUTORIAL_TRACK_IDS) {
    assert.ok(isTrackPlayable(id), `track ${id} should be playable`);
  }
  assert.equal(isTrackComingSoon('rcPlane'), false);
  assert.equal(isTrackComingSoon('realPlane'), true);
  assert.equal(isTrackComingSoon('fpvDrone'), true);
  assert.equal(isTrackComingSoon('rcHeli'), true);
  assert.equal(isTrackComingSoon('realHeli'), true);

  // Default tutorial still picks the first finished lesson (rcPlane).
  assert.equal(firstTutorial()?.track, 'rcPlane');

  const rcPlane = firstTutorial('rcPlane')!;
  assert.ok(isTutorialPlayable(rcPlane));
  assert.equal(defaultTutorialAircraft(rcPlane), 'cadet');

  const rcHeli = firstTutorial('rcHeli')!;
  assert.ok(isTutorialPlayable(rcHeli));
  assert.equal(rcHeli.comingSoon, true);
  assert.equal(defaultTutorialAircraft(rcHeli), 'heliTrainer');

  const realHeli = firstTutorial('realHeli')!;
  assert.ok(isTutorialPlayable(realHeli));
  assert.equal(realHeli.comingSoon, true);
  assert.equal(defaultTutorialAircraft(realHeli), 'heliPiston');
});

test('a tutorial starts with an allowed flyable aircraft on an allowed map', () => {
  const rcPlane = findTutorial('rc-plane-takeoff')!;
  assert.ok(canStartTutorial(rcPlane.id, 'cadet', 'town'));
  assert.ok(canStartTutorial(rcPlane.id, 'kestrel', 'town'));
  assert.ok(!canStartTutorial(rcPlane.id, 'cadetModel', 'town')); // dev builds only
  showUnreleased(true);
  assert.ok(canStartTutorial(rcPlane.id, 'cadetModel', 'town'));
  showUnreleased(false);
  assert.ok(!canStartTutorial(rcPlane.id, 'whoop', 'town')); // wrong aircraft for track
  assert.ok(!canStartTutorial(rcPlane.id, 'cadet', 'marshfield')); // map not allowed yet

  // Preview/coming-soon tracks are enabled and startable with their allowed aircraft and map.
  assert.ok(canStartTutorial('real-plane-takeoff', 'tourer', 'town'));
  assert.ok(canStartTutorial('fpv-drone-hover', 'whoop', 'town'));
  assert.ok(canStartTutorial('fpv-drone-acro', 'racer', 'town'));
  assert.ok(canStartTutorial('rc-heli-hover', 'heliTrainer', 'town'));
  assert.ok(canStartTutorial('real-heli-hover', 'heliPiston', 'town'));
  assert.ok(!canStartTutorial('real-heli-hover', 'heliTrainer', 'town')); // wrong aircraft
  assert.ok(!canStartTutorial('real-heli-hover', undefined, 'town'));
  assert.ok(!canStartTutorial('unknown-lesson', 'cadet', 'town'));
});
