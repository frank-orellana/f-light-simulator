import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFlightModel, findAircraft } from '../src/aircraft.ts';
import { DIGITAL_FULL } from '../src/input.ts';
import { LESSONS, findLesson, nextLessonInTrack } from '../src/lessons.ts';
import { FlightSession } from '../src/session.ts';
import { TOWN_AIRFIELD } from '../src/town.ts';
import { TrainingRunner, resolveSpawnPose } from '../src/training.ts';
import {
  TUTORIALS,
  TUTORIAL_TRACK_IDS,
  defaultTutorialAircraft,
  findTutorial,
  tutorialsIn,
} from '../src/tutorials.ts';

test('every tutorial in data/tutorials.json has an authored lesson with valid spawns and 100-point grading', () => {
  assert.equal(LESSONS.length, TUTORIALS.length);
  for (const spec of TUTORIALS) {
    const lesson = findLesson(spec.id);
    assert.ok(lesson, `missing authored lesson for ${spec.id}`);
    assert.equal(lesson.track, spec.track);
    assert.ok(lesson.steps.length > 0, `lesson ${lesson.id} must have at least one step`);

    const aircraftId = defaultTutorialAircraft(spec);
    assert.ok(aircraftId, `lesson ${lesson.id} must have a default aircraft`);
    const aircraft = findAircraft(aircraftId);
    assert.ok(aircraft?.flight, `lesson ${lesson.id} default aircraft must have a flight model`);

    const model = createFlightModel(aircraft.flight);
    const session = new FlightSession(TOWN_AIRFIELD, model);
    const groundAt = (x: number, z: number) => session.sim.world.heightAt(x, z);
    const runner = new TrainingRunner(
      lesson,
      TOWN_AIRFIELD,
      groundAt,
      nextLessonInTrack(lesson.id),
    );

    const spawn = runner.start();
    session.resetTo(spawn.at, spawn.heading, spawn.options);
    assert.equal(model.state.crashed, false, `${lesson.id} crashed on initial spawn`);
    if (lesson.spawn.offset && lesson.spawn.offset[1] > 0) {
      assert.equal(model.state.onGround, false, `${lesson.id} airborne spawn should not be on ground`);
    } else {
      assert.equal(model.state.onGround, true, `${lesson.id} ground spawn should be on ground`);
    }

    // Verify every step checkpoint spawns cleanly without crashing and sums to 100 possible points.
    for (const step of lesson.steps) {
      if (step.checkpoint) {
        const cp = resolveSpawnPose(TOWN_AIRFIELD, step.checkpoint, groundAt);
        session.resetTo(cp.at, cp.heading, cp.options);
        assert.equal(model.state.crashed, false, `${lesson.id}/${step.id} checkpoint crashed`);
      }
      runner.skipStep();
    }
    const grade = runner.snapshot().grade;
    assert.ok(grade, `${lesson.id} should produce a grade on completion`);
    const totalPossible = grade.breakdown.reduce((sum, item) => sum + item.possible, 0);
    assert.equal(totalPossible, 100, `${lesson.id} score weights should sum to 100 (got ${totalPossible})`);
  }
});

test('every track links its playable lessons sequentially via nextLessonInTrack', () => {
  for (const track of TUTORIAL_TRACK_IDS) {
    const specs = tutorialsIn(track);
    assert.ok(specs.length >= 3, `track ${track} should have lessons`);
    for (let i = 0; i < specs.length; i++) {
      assert.equal(findTutorial(specs[i].id)?.track, track);
      const next = specs[i + 1]?.id ?? null;
      assert.equal(nextLessonInTrack(specs[i].id), next);
    }
  }
});

test('rc-plane-landing has a smooth monotonic approach guide and rc-plane-turns orb starts ahead of the previous gate', () => {
  const landing = findLesson('rc-plane-landing')!;
  const runner = new TrainingRunner(landing, TOWN_AIRFIELD, () => 0);
  runner.start();
  while (runner.snapshot().stepId !== 'approach-gates') runner.skipStep();
  const guide = runner.snapshot().markers.find((m) => m.kind === 'guide');
  assert.ok(guide?.points && guide.points.length >= 15);
  for (let i = 1; i < guide.points.length; i++) {
    assert.ok(
      guide.points[i][2] > guide.points[i - 1][2],
      `rc-plane-landing guide must progress monotonically forward (index ${i}: ${guide.points[i - 1][2]} -> ${guide.points[i][2]})`,
    );
  }
  assert.ok(guide.points[guide.points.length - 1][2] - guide.points[0][2] >= 240, 'landing approach should have ample length');

  // Verify rc-plane-turns pursuit orb spawns directly in front of fly-back's final gate.
  const turns = findLesson('rc-plane-turns')!;
  const flyBack = turns.steps.find((s) => s.id === 'solo-oval')!.goal;
  const oval = turns.steps.find((s) => s.id === 'complete-oval')!.goal;
  assert.equal(flyBack.kind, 'gateSequence');
  assert.equal(oval.kind, 'pursuit');
  const lastGate = flyBack.gates[flyBack.gates.length - 1];
  const h = lastGate.headingOffset ?? 0;
  const dx = oval.waypoints[0][0] - lastGate.at[0];
  const dz = oval.waypoints[0][2] - lastGate.at[2];
  const forwardDot = dx * Math.sin(h) + dz * Math.cos(h);
  const dist = Math.hypot(dx, dz);
  assert.ok(forwardDot > 15 && dist < 50, `orb should start ahead of last gate (forwardDot=${forwardDot.toFixed(1)}, dist=${dist.toFixed(1)})`);
});

test('rc-plane-controls and real-plane-cockpit start off the runway and guide along the town taxiways', () => {
  // Town airfield should include paved taxiways on both the RC and main runway sides.
  const taxiways = TOWN_AIRFIELD.structures.filter((s) => s.kind === 'taxiway');
  assert.ok(taxiways.length >= 10, `expected full town taxiway network, got ${taxiways.length}`);

  // RC taxi: starts on the RC taxiway (x=-17, off the x=0 strip) and curves onto the RC strip stop box.
  const controls = findLesson('rc-plane-controls')!;
  assert.equal(controls.spawn.anchor, 'rcTaxi');
  const rcRunner = new TrainingRunner(controls, TOWN_AIRFIELD, () => 0);
  const rcSpawn = rcRunner.start();
  assert.ok(rcSpawn.at[0] < -10, `rc-plane-controls should start off the RC strip, got x=${rcSpawn.at[0]}`);
  // The controls are met in rc-plane-controller: the taxi lesson starts at its taxi gates.
  const rcSnap = rcRunner.snapshot();
  assert.equal(rcSnap.stepId, 'roll-ahead');
  const rcGuide = rcSnap.markers.find((m) => m.kind === 'guide');
  assert.ok(rcGuide?.points && rcGuide.points.length >= 10, 'RC taxiing lesson should emit a guide tube');
  const expectedRcX = rcSpawn.at[0] + Math.sin(rcSpawn.heading);
  const expectedRcZ = rcSpawn.at[2] + Math.cos(rcSpawn.heading);
  assert.ok(
    Math.hypot(rcGuide.points[0][0] - expectedRcX, rcGuide.points[0][2] - expectedRcZ) < 0.05,
    `RC taxi guide should start 1 m ahead of spawn (${expectedRcX}, ${expectedRcZ}), got (${rcGuide.points[0][0]}, ${rcGuide.points[0][2]})`,
  );
  const rcLast = rcGuide.points[rcGuide.points.length - 1];
  assert.ok(Math.abs(rcLast[0]) < 1 && rcLast[2] > 30, `RC taxi guide should finish inside the RC strip stop box (got ${rcLast})`);

  // Real plane cockpit & taxi: starts on the main apron (x=102, off the x=70 runway) and leads north to the connector where it turns left; alone, it goes south to A2.
  const cockpit = findLesson('real-plane-cockpit')!;
  assert.equal(cockpit.spawn.anchor, 'apron');
  const realRunner = new TrainingRunner(cockpit, TOWN_AIRFIELD, () => 0);
  const realSpawn = realRunner.start();
  assert.ok(realSpawn.at[0] > 95, `real-plane-cockpit should start on the apron off the main runway, got x=${realSpawn.at[0]}`);
  // The control checks are in real-plane-controller: the cockpit lesson starts at its taxi.
  const realSnap = realRunner.snapshot();
  assert.equal(realSnap.stepId, 'roll-ahead');
  const realGuide = realSnap.markers.find((m) => m.kind === 'guide');
  assert.ok(realGuide?.points && realGuide.points.length >= 10, 'real-plane taxiing lesson should emit a guide tube');
  const expectedRealX = realSpawn.at[0] + Math.sin(realSpawn.heading);
  const expectedRealZ = realSpawn.at[2] + Math.cos(realSpawn.heading);
  assert.ok(
    Math.hypot(realGuide.points[0][0] - expectedRealX, realGuide.points[0][2] - expectedRealZ) < 0.05,
    `real taxi guide should start 1 m ahead of apron spawn (${expectedRealX}, ${expectedRealZ}), got (${realGuide.points[0][0]}, ${realGuide.points[0][2]})`,
  );
  const realLast = realGuide.points[realGuide.points.length - 1];
  assert.ok(realLast[0] < 92 && realLast[0] > 80 && Math.abs(realLast[2] - 180) < 3, `real taxi guide should end at the practice's stop box (got ${realLast})`);
});

test('real-plane takeoff, circuit and landing guides match Tourer climb, turn and glideslope geometry', () => {
  // Takeoff: smooth guide from wheel level up to the last ring, at the climb the Tourer has (3 m/s at 34 m/s).
  const takeoff = findLesson('real-plane-takeoff')!;
  const toRunner = new TrainingRunner(takeoff, TOWN_AIRFIELD, () => 0);
  toRunner.start();
  const toGuide = toRunner.snapshot().markers.find((m) => m.kind === 'guide');
  assert.ok(toGuide?.points && toGuide.points.length >= 15);
  assert.ok(toGuide.points[0][1] <= 0.3, 'takeoff guide starts at wheel level');
  const toEnd = toGuide.points[toGuide.points.length - 1];
  assert.ok(toEnd[1] >= 45 && toEnd[1] <= 60, `takeoff departure height should be reachable by Tourer (got ${toEnd[1]})`);

  // Circuit: base gate lies south of final gate so the left turn onto final curves north without an S-kink.
  const circuit = findLesson('real-plane-circuit')!;
  const baseFinal = circuit.steps.find((s) => s.id === 'base-final')!.goal;
  assert.equal(baseFinal.kind, 'gateSequence');
  assert.ok(baseFinal.gates[1].at[2] > baseFinal.gates[0].at[2], 'final gate should lie north (ahead) of base turn');

  // Landing: monotonic forward glideslope guide all the way from approach spawn down onto the main runway.
  const landing = findLesson('real-plane-landing')!;
  const landRunner = new TrainingRunner(landing, TOWN_AIRFIELD, () => 0);
  landRunner.start();
  const landGuide = landRunner.snapshot().markers.find((m) => m.kind === 'guide');
  assert.ok(landGuide?.points && landGuide.points.length >= 20);
  for (let i = 1; i < landGuide.points.length; i++) {
    assert.ok(
      landGuide.points[i][2] > landGuide.points[i - 1][2],
      `real-plane-landing guide must progress monotonically forward (index ${i}: ${landGuide.points[i - 1][2]} -> ${landGuide.points[i][2]})`,
    );
  }
  const landEnd = landGuide.points[landGuide.points.length - 1];
  assert.ok(landEnd[1] <= 1.0 && landEnd[2] >= -50, `landing guide should reach runway rollout (got ${landEnd})`);
});

test('RC and real helicopter lessons have aligned orb starts, tail-in guides, and apron approach glidepaths', () => {
  // RC heli forward: pursuit orb spawns well ahead of the depart gate so it is immediately visible.
  const rcForward = findLesson('rc-heli-forward')!;
  const depart = rcForward.steps.find((x) => x.id === 'depart')!.goal;
  const oval = rcForward.steps.find((x) => x.id === 'oval-orb')!.goal;
  assert.equal(depart.kind, 'gateSequence');
  assert.equal(oval.kind, 'pursuit');
  const dzOrb = oval.waypoints[0][2] - depart.gates[0].at[2];
  assert.ok(dzOrb >= 15 && dzOrb <= 30, `RC heli orb should start 15–30 m ahead of depart gate (got ${dzOrb})`);

  // RC heli landing: emits a guide tube leading directly into rcPad [0, 0, -10].
  const rcLand = findLesson('rc-heli-landing')!;
  const rcLandRunner = new TrainingRunner(rcLand, TOWN_AIRFIELD, () => 0);
  rcLandRunner.start();
  const rcLandGuide = rcLandRunner.snapshot().markers.find((m) => m.kind === 'guide');
  assert.ok(rcLandGuide?.points && rcLandGuide.points.length >= 10, 'RC heli landing should emit a guide tube');
  const rcLandEnd = rcLandGuide.points[rcLandGuide.points.length - 1];
  assert.ok(Math.hypot(rcLandEnd[0] - 0, rcLandEnd[2] - -10) < 2, `RC heli landing guide should end at rcPad (got ${rcLandEnd})`);

  // Real heli hover: the first pedal turn goes left (-pi/2), away from the hangars east of the apron.
  const realHover = findLesson('real-heli-hover')!;
  const firstTurns = ['pedal-left', 'turn-left'].map((id) => realHover.steps.find((x) => x.id === id)!.goal);
  for (const goal of firstTurns) {
    assert.equal(goal.kind, 'heading');
    assert.ok((goal.turnDelta ?? 0) < 0, 'the first pedal turn should be to the left, away from the hangars');
  }

  // Real heli approach: monotonic forward glidepath guide all the way from spawn into the apron hover pad.
  const realApproach = findLesson('real-heli-approach')!;
  const appRunner = new TrainingRunner(realApproach, TOWN_AIRFIELD, () => 0);
  appRunner.start();
  const appGuide = appRunner.snapshot().markers.find((m) => m.kind === 'guide');
  assert.ok(appGuide?.points && appGuide.points.length >= 15);
  for (let i = 1; i < appGuide.points.length; i++) {
    assert.ok(
      appGuide.points[i][2] > appGuide.points[i - 1][2],
      `real-heli-approach guide must progress monotonically forward (index ${i})`,
    );
  }
  const appEnd = appGuide.points[appGuide.points.length - 1];
  assert.ok(Math.hypot(appEnd[0] - 100, appEnd[2] - -15) < 3 && appEnd[1] <= 5, `approach guide should end in apron hover zone (got ${appEnd})`);
});

test('FPV drone lessons have forward-curving orb exit and monotonic landing guide into DRONE_PAD', () => {
  // fpv-drone-forward: orb starts ahead of slalom's final gate and continues forward (no immediate hairpin back).
  const fwd = findLesson('fpv-drone-forward')!;
  const slalom = fwd.steps.find((s) => s.id === 'slalom')!.goal;
  const orb = fwd.steps.find((s) => s.id === 'orb-chase')!.goal;
  assert.equal(slalom.kind, 'gateSequence');
  assert.equal(orb.kind, 'pursuit');
  const lastSlalom = slalom.gates[slalom.gates.length - 1].at;
  assert.ok(orb.waypoints[0][2] - lastSlalom[2] >= 12, 'orb should start cleanly ahead of final slalom gate');
  assert.ok(orb.waypoints[1][2] > orb.waypoints[0][2], 'orb initial segment should continue forward instead of reversing');

  // fpv-drone-landing: monotonic forward guide from the practice's start down into rcPad [0, 0, -10].
  const land = findLesson('fpv-drone-landing')!;
  const runner = new TrainingRunner(land, TOWN_AIRFIELD, () => 0);
  runner.start();
  const guide = runner.snapshot().markers.find((m) => m.kind === 'guide');
  assert.ok(guide?.points && guide.points.length >= 15);
  for (let i = 1; i < guide.points.length; i++) {
    assert.ok(
      guide.points[i][2] > guide.points[i - 1][2],
      `fpv-drone-landing guide must progress monotonically forward (index ${i})`,
    );
  }
  const end = guide.points[guide.points.length - 1];
  assert.ok(Math.hypot(end[0] - 0, end[2] - -10) < 1 && end[1] <= 0.5, `FPV landing guide should end at rcPad (got ${end})`);
});

test('every control goal can be reached with keys (pitch keys stop at DIGITAL_FULL.pitch)', () => {
  for (const lesson of LESSONS) {
    for (const step of lesson.steps) {
      const goal = step.goal;
      if (goal.kind !== 'control' || !(goal.control in DIGITAL_FULL)) continue;
      const reach = DIGITAL_FULL[goal.control as keyof typeof DIGITAL_FULL];
      if (goal.bothWays !== undefined) assert.ok(step.freeze, `${lesson.id}/${step.id}: keys go all the way only while still`);
      for (const need of [goal.absMin, goal.min, goal.max === undefined ? undefined : -goal.max]) {
        if (need !== undefined) assert.ok(need <= reach, `${lesson.id}/${step.id} asks ${need} of ${goal.control}, keys give ${reach}`);
      }
    }
  }
});
