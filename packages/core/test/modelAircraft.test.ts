// The flight spec measured from a model file, and the Cadet's beside the one written by hand.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findAircraft, KESTREL } from '../src/aircraft.ts';
import { massProperties, measureAirplane, pilotEye } from '../src/model/aircraft.ts';
import { modelMeshes } from '../src/model/mesh.ts';
import { updatePart } from '../src/model/edits.ts';
import { ModelError, parseModel, type Model } from '../src/model/model.ts';
import { MODELS } from '../src/model/models.ts';

const near = (a: number, b: number, eps: number, what: string) => assert.ok(Math.abs(a - b) <= eps, `${what}: ${a} vs ${b}`);
const cadet = MODELS.find((m) => m.id === 'cadet')!;
const problemsOf = (run: () => unknown) => {
  try { run(); return []; } catch (e) { assert.ok(e instanceof ModelError); return e.problems; }
};
const solid = (parts: unknown[]): Model => parseModel({
  version: 1, id: 'm', source: { origin: 'own', licence: 'own' }, materials: { red: { colour: '#ff0000' } }, parts,
});

test('massProperties: a box, two of them, and one turned', () => {
  const box = { id: 'b', shape: 'box', size: [1, 2, 3], material: 'red', mass: 12 };
  const one = massProperties(solid([{ ...box, at: [4, 5, 6] }]))!;
  assert.equal(one.mass, 12);
  one.centre.forEach((v, i) => near(v, [4, 5, 6][i], 1e-9, 'centre'));
  one.inertia.forEach((v, i) => near(v, [13, 10, 5][i], 1e-9, 'a box of m: m (h² + l²) / 12'));
  // Mirrored: the same 12 kg between two boxes 8 m apart.
  const two = massProperties(solid([{ ...box, at: [4, 0, 0], mirror: 'x' }]))!;
  assert.equal(two.mass, 12);
  near(two.centre[0], 0, 1e-9, 'centre');
  near(two.inertia[0], 13, 1e-9, 'about the line through both');
  near(two.inertia[2], 5 + 12 * 16, 1e-9, 'across it');
  near(massProperties(solid([{ ...box, heading: Math.PI / 2 }]))!.inertia[0], 5, 1e-9, 'turned');
  assert.equal(massProperties(solid([{ ...box, mass: undefined }].map(({ mass: _, ...b }) => b))), undefined);
});

test('the Cadet measured from its model: the sizes of a typical 1.4 m trainer kit', () => {
  const spec = measureAirplane(cadet);
  const close = (a: number, b: number, share: number, what: string) => near(a, b, Math.abs(b) * share, what);
  close(spec.wing.span, 1.4, 0.001, 'span');
  close(spec.wing.chord, 0.24, 0.001, 'chord');
  close(spec.wing.dihedral!, 0.12, 0.001, 'dihedral');
  assert.deepEqual(spec.wing.aileron, { chord: 0.25, throw: 0.3, span: 0.5 });
  close(spec.stabiliser.span, 0.5, 0.001, 'tail span');
  close(spec.stabiliser.chord, 0.144, 0.001, 'tail chord');
  near(spec.stabiliser.incidence!, 0.02, 1e-6, 'tail incidence');
  near(spec.wing.at[2], 0, 0.002, 'it balances at a quarter of the chord');
  near(spec.stabiliser.at[2], -0.6, 0.01, 'tail arm');
  close(spec.fin!.height * spec.fin!.chord, 0.032, 0.2, 'fin area');
  close(spec.body.length * spec.body.height, 0.14, 0.02, 'side area');
  close(spec.motor.prop.diameter, 0.254, 0.001, 'propeller');
  near(spec.motor.at[2], 0.5, 0.001, 'propeller place');
  near(spec.gearTrack!, 0.3, 1e-6, 'track');
  near(spec.motor.at[1], 0, 0.04, 'thrust line');
});

test('measuring: a typed balance and mass beat the measured, and a wider wing measures wider', () => {
  const own = measureAirplane(cadet);
  const typed = measureAirplane({ ...cadet, aircraft: { ...cadet.aircraft!, mass: 3, balance: [0, 0.17, 0.01] } });
  assert.equal(typed.mass, 3);
  near(typed.inertia![0], 2 * own.inertia![0], 1e-4, 'the parts scaled to the typed mass');
  near(typed.wing.at[1], 0.09, 1e-9, 'from the typed balance');
  near(typed.wing.at[2], -0.01, 1e-9, 'from the typed balance');
  near(measureAirplane(updatePart(cadet, 'wing', { span: 0.9 })).wing.span, 1.8, 1e-6, 'span');
  // A tapered, swept wing: its area, and the middle of its lift.
  const swept = measureAirplane({ ...updatePart(cadet, 'wing', { tipChord: 0.12, sweep: 0.3 }), aircraft: { ...cadet.aircraft!, balance: [0, 0.17, 0] } });
  near(swept.wing.chord, 0.18, 1e-9, 'mean chord');
  near(swept.wing.at[2], -0.3 * 4 / 9, 1e-6, 'behind the root');
});

test('measuring: says what is missing, and what it has no place for', () => {
  assert.deepEqual(problemsOf(() => measureAirplane(solid([{ id: 'b', shape: 'box', size: [1, 1, 1], material: 'red' }]))), ['aircraft: missing']);
  assert.deepEqual(problemsOf(() => measureAirplane({ ...cadet, parts: cadet.parts.filter((p) => p.id !== 'fin') })), ['role fin: 0 parts, needs 1']);
  assert.deepEqual(problemsOf(() => measureAirplane(updatePart(cadet, 'wing', { mirror: undefined }))), ['wing: 1 copies, needs 2']);
  assert.deepEqual(problemsOf(() => measureAirplane(updatePart(cadet, 'wing', { controls: undefined }))), ['wing: no aileron']);
  assert.deepEqual(problemsOf(() => measureAirplane(updatePart(cadet, 'motor', { role: 'fin' }))), ['role fin: 2 parts, needs 1']);
});

test('mesh: what turns stands apart, each side of a wing on its own, with its hinge', () => {
  const meshes = modelMeshes(cadet, 'high');
  const moving = new Map(meshes.flatMap((m) => (m.moving ? [[m.moving.name, m] as const] : [])));
  assert.deepEqual([...moving.keys()].sort(), ['aileron_L', 'aileron_R', 'elevator', 'prop', 'rudder']);
  for (const [name, { positions, moving: m }] of moving) {
    if (name === 'prop') continue;
    // Behind its hinge, all of it (an elevator's tapers a little across its own); and the hinge runs along it.
    for (let i = 0; i < positions.length; i += 3) assert.ok(positions[i + 2] <= m!.at[2] + (name === 'elevator' ? 0.013 : 0.002), `${name}: ahead of its hinge`);
    assert.ok(Math.abs(m!.axis[2]) < 0.01, name);
  }
  const { aileron_R: right, aileron_L: left } = Object.fromEntries(moving);
  assert.ok(right.positions.every((v, i) => i % 3 || v > 0) && left.positions.every((v, i) => i % 3 || v < 0));
  assert.deepEqual(meshes.flatMap((m) => m.piece ?? []).sort(), ['L_inner', 'L_outer', 'R_inner', 'R_outer']);
  assert.deepEqual(meshes.filter((m) => m.seen === 'never').map((m) => m.part), ['battery', 'speedController', 'radio']);
});

test('the cockpit: a group at the pilot\'s eye, all of it for the pilot only, closed under and behind', () => {
  const eye = pilotEye(cadet)!;
  assert.deepEqual(eye, findAircraft('cadet')!.flight!.look.cockpit.eye);
  near(eye[1], 0.047, 0.001, 'eye above the balance');
  const cockpit = modelMeshes(cadet, 'high').filter((m) => m.part.startsWith('cockpit/'));
  assert.ok(cockpit.length && cockpit.every((m) => m.seen === 'pilot'));
  assert.deepEqual(modelMeshes(cadet, 'high').filter((m) => m.material === 'glass').map((m) => m.seen), ['outside', 'outside']);
  // Moved up, the eye goes with it, and nothing it flies by changes.
  const raised = updatePart(cadet, 'cockpit', { at: [0, 0.3, 0.02] });
  near(pilotEye(raised)![1] - eye[1], 0.05, 1e-6, 'raised');
  assert.deepEqual(measureAirplane(raised), measureAirplane(cadet));
  assert.equal(pilotEye({ ...cadet, parts: cadet.parts.filter((p) => p.id !== 'cockpit') }), undefined);
  assert.deepEqual(problemsOf(() => measureAirplane(updatePart(cadet, 'motor', { role: 'cockpit' }))), ['role cockpit: 2 parts, needs 1 at most']);
  assert.deepEqual(problemsOf(() => parseModel(updatePart(cadet, 'wing', { seen: 'outside' }))), ['wing.seen: wings, tails and propellers are seen by everyone']);
});

test('parseModel: mistakes in a wing, a loft and the aircraft block', () => {
  const problems = (change: (json: { parts: Record<string, unknown>[]; aircraft: Record<string, unknown> }) => void) => {
    const json = structuredClone(cadet) as unknown as { parts: Record<string, unknown>[]; aircraft: Record<string, unknown> };
    change(json);
    return problemsOf(() => parseModel(json));
  };
  const wing = { kind: 'aileron', from: 0.5, to: 1, chord: 0.25, throw: 0.3 };
  assert.deepEqual(problems((j) => { j.parts.find((p) => p.id === 'wing')!.controls = [wing, { ...wing, kind: 'flap', from: 0.2, to: 0.6 }]; }), ['wing.controls: end before they start, or overlap']);
  assert.deepEqual(problems((j) => { j.parts.find((p) => p.id === 'wing')!.controls = [{ ...wing, thrw: 1 }]; }), ['wing.controls[0].thrw: unknown field']);
  assert.deepEqual(problems((j) => { j.parts.find((p) => p.id === 'wing')!.controls = [{ ...wing, material: 'blue' }]; }), ['wing.material: no material blue']);
  assert.deepEqual(problems((j) => { (j.parts[0].sections as { z: number }[])[1].z = 1; }), ['cowl.sections: not in order along z']);
  assert.deepEqual(problems((j) => { delete j.aircraft.battery; }), ['aircraft.motor: needs kv, resistance and a battery, or piston']);
  assert.deepEqual(problems((j) => { (j.aircraft.motor as { prop: object }).prop = { pich: 1 }; }), ['aircraft.motor.prop.pitch', 'aircraft.motor.prop.pich: unknown field']);
});

test("the Kestrel's model is drawn to its flight data, which stays the hand-written one", () => {
  const drawn = measureAirplane(MODELS.find((m) => m.id === 'kestrel')!);
  near(drawn.wing.span, KESTREL.wing.span, 0.001, 'span');
  near(drawn.wing.chord, KESTREL.wing.chord, 0.001, 'chord');
  near(drawn.stabiliser.span, KESTREL.stabiliser.span, 0.001, 'tail span');
  near(drawn.gearHeight, KESTREL.gearHeight, 0.001, 'wheels on the ground');
  near(drawn.motor.prop.diameter, KESTREL.motor.prop.diameter, 0.001, 'propeller');
  for (const [a, b] of [[drawn.wing.at, KESTREL.wing.at], [drawn.stabiliser.at, KESTREL.stabiliser.at], [drawn.motor.at, KESTREL.motor.at]]) {
    a.forEach((v, i) => near(v, b[i], 0.012, 'place'));
  }
});

test('the glider and the aerobatic plane measure as aircraft that balance at a quarter of the chord', () => {
  for (const id of ['motorGlider', 'aerobat']) {
    const spec = measureAirplane(MODELS.find((m) => m.id === id)!);
    near(spec.wing.at[2], 0, 0.05 * spec.wing.chord, id);
  }
});
