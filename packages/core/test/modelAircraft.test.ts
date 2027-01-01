// The flight spec measured from a model file, and the Cadet's beside the one written by hand.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AIRCRAFT, findAircraft, KESTREL } from '../src/aircraft.ts';
import type { HeliSpec } from '../src/helicopter.ts';
import type { QuadSpec } from '../src/quadcopter.ts';
import { massProperties, measureAirplane, pilotEye } from '../src/model/aircraft.ts';
import { flyableModel } from '../src/model/flyable.ts';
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

test('flyableModel: the low detail of every aircraft that flies, as in the catalogue', () => {
  for (const { id, flight } of AIRCRAFT) {
    if (!flight) continue;
    const model = flyableModel(flight.look.model);
    assert.ok(model, id);
    assert.deepEqual(model, MODELS.find((m) => m.id === model.id));
    assert.ok(modelMeshes(model, 'low').length, id);
  }
  assert.equal(flyableModel('aircraft/none'), undefined);
});

/** A model's outline from the side, on a grid: the cells its triangles cover. */
function sideView(model: Model, detail: 'high' | 'low', cell: number) {
  const cells = new Set<string>();
  for (const { seen, positions: p, indices } of modelMeshes(model, detail)) {
    if (seen === 'pilot' || seen === 'never') continue;
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => [p[indices[i + k] * 3 + 2], p[indices[i + k] * 3 + 1]]);
      const n = Math.ceil(Math.max(Math.hypot(b[0] - a[0], b[1] - a[1]), Math.hypot(c[0] - a[0], c[1] - a[1])) / cell * 2) + 1;
      for (let s = 0; s <= n; s++) for (let t = 0; s + t <= n; t++) {
        cells.add([0, 1].map((k) => Math.round((a[k] + (b[k] - a[k]) * s / n + (c[k] - a[k]) * t / n) / cell)).join());
      }
    }
  }
  return cells;
}

test('low detail: an aircraft keeps its outline from the side, with its fin and its wheels', () => {
  for (const { id, span, flight } of AIRCRAFT) {
    const model = flight && flyableModel(flight.look.model);
    if (!model) continue;
    const low = sideView(model, 'low', span / 40), high = [...sideView(model, 'high', span / 40)];
    // Beside a cell of low detail is near enough: its edges are plainer.
    const lost = high.filter((at) => {
      const [x, y] = at.split(',').map(Number);
      return ![-1, 0, 1].some((i) => [-1, 0, 1].some((j) => low.has(`${x + i},${y + j}`)));
    });
    assert.ok(lost.length <= high.length * 0.05, `${id}: ${lost.length} of ${high.length} cells of its outline are empty in low detail`);
  }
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
  assert.deepEqual(modelMeshes(cadet, 'high').filter((m) => m.material === 'glass').map((m) => m.seen), ['outside', 'outside', 'outside']);
  // Moved up, the eye goes with it, and nothing it flies by changes.
  const raised = updatePart(cadet, 'cockpit', { at: [0, 0.3, 0.02] });
  near(pilotEye(raised)![1] - eye[1], 0.05, 1e-6, 'raised');
  assert.deepEqual(measureAirplane(raised), measureAirplane(cadet));
  assert.equal(pilotEye({ ...cadet, parts: cadet.parts.filter((p) => p.id !== 'cockpit') }), undefined);
  assert.deepEqual(problemsOf(() => measureAirplane(updatePart(cadet, 'motor', { role: 'cockpit' }))), ['role cockpit: 2 parts, needs 1 at most']);
  assert.deepEqual(problemsOf(() => parseModel(updatePart(cadet, 'wing', { seen: 'outside' }))), ['wing.seen: wings, tails and propellers are seen by everyone']);
});

test("every aircraft with a seat has its cockpit in its model file, at the game's eye", () => {
  for (const id of ['cadet', 'kestrel', 'tourer', 'heliPiston']) {
    const model = MODELS.find((m) => m.id === id)!, { eye } = findAircraft(id)!.flight!.look.cockpit;
    pilotEye(model)!.forEach((v, i) => near(v, eye[i], 1e-3, `${id} eye`));
    assert.ok(modelMeshes(model, 'high').some((m) => m.seen === 'pilot'), id);
  }
});

test('the stretch of a wing inside the cabin: the same wing, but its pilot does not see it', () => {
  const inside = modelMeshes(cadet, 'high').filter((m) => m.part === 'wing' && m.seen === 'outside').flatMap((m) => m.positions.filter((_, i) => i % 3 === 0));
  assert.ok(inside.length && inside.every((x) => Math.abs(x) < 0.067));
  const whole = updatePart(cadet, 'wing', { inside: undefined });
  assert.deepEqual(measureAirplane(cadet).wing, measureAirplane(whole).wing);
  assert.deepEqual(problemsOf(() => parseModel(updatePart(cadet, 'wing', { inside: 2 }))), ['wing.inside: longer than the wing']);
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

test('the drones, the Tourer and the helicopters: only their look is in the file, drawn to their flight data', () => {
  const lookOf = (id: string) => {
    const { spec, look } = findAircraft(id)!.flight!, model = MODELS.find((m) => m.id === id)!;
    assert.equal(look.model, `aircraft/${id}`);
    assert.deepEqual(problemsOf(() => measureAirplane(model)), ['aircraft.motor: missing, so it gives only the look']);
    const [, balance] = model.aircraft!.balance!, meshes = modelMeshes(model, 'high');
    const reach = (name: string, across: 0 | 1 | 2) => {
      const own = meshes.filter((m) => m.moving?.name === name), { at } = own[0].moving!;
      return { at: [at[0], at[1] - balance, at[2]], radius: Math.max(...own.flatMap((m) => m.positions.flatMap((v, i) => (i % 3 === across ? [Math.abs(v - at[across])] : [])))) };
    };
    return { spec, look, reach, low: Math.min(...meshes.flatMap((m) => m.positions.filter((_, i) => i % 3 === 1))), balance };
  };
  for (const id of ['racer', 'whoop']) {
    const { spec, look, reach, low, balance } = lookOf(id), { size, body, prop } = spec as QuadSpec, a = size / 2 / Math.SQRT2;
    near(low, 0, 1e-4, `${id} stands on the ground`);
    near(balance, body.height / 2, 1e-6, `${id} contacts`);
    const props = [0, 1, 2, 3].map((k) => reach(`prop_${k}`, 2));
    for (const { at, radius } of props) {
      near(Math.abs(at[0]), a, 1e-4, `${id} motor`);
      near(Math.abs(at[2]), a, 1e-4, `${id} motor`);
      assert.ok(radius < prop.diameter / 2 + 1e-4 && radius > 0.4 * prop.diameter, `${id} propeller ${radius}`);
    }
    assert.equal(new Set(props.map(({ at }) => at.map(Math.sign).join())).size, 4, 'one on each corner');
    // The camera the player sees through is just ahead of the one drawn.
    const { at } = reach('outside_camera', 2), eye = look.cockpit.eye;
    assert.ok(Math.hypot(at[1] - eye[1], at[2] - eye[2]) < 0.02, `${id} camera`);
  }
  { // The small helicopter's, on top of its nose.
    const { look, reach } = lookOf('heliTrainer'), { at } = reach('outside_camera', 2), eye = look.cockpit.eye;
    assert.ok(Math.hypot(at[1] - eye[1], at[2] - eye[2]) < 0.02, 'heliTrainer camera');
  }
  for (const id of ['heliTrainer', 'heliPiston']) {
    const { spec, reach } = lookOf(id), { rotor, tail } = spec as HeliSpec;
    const main = reach('prop_0', 2), side = reach('tail_rotor', 2);
    main.at.forEach((v, i) => near(v, rotor.hub[i], 1e-3, `${id} rotor head: the game turns it there`));
    near(main.radius, rotor.radius, 0.002 * rotor.radius, `${id} rotor`);
    [1, 2].forEach((i) => near(side.at[i], tail.at[i], 1e-3, `${id} tail rotor`));
    near(side.radius, tail.radius, 0.01 * tail.radius, `${id} tail rotor`);
  }
  const { spec, reach, low, balance } = lookOf('tourer'), plane = spec as typeof KESTREL;
  near(low, 0, 1e-3, 'wheels on the ground');
  near(balance, plane.gearHeight - 0.01, 1e-6, 'parked');
  const prop = reach('prop', 1);
  near(prop.at[2], plane.motor.at[2], 1e-3, 'propeller');
  near(prop.radius, plane.motor.prop.diameter / 2, 1e-3, 'propeller');
  assert.deepEqual(['aileron_L', 'aileron_R', 'flap_L', 'flap_R', 'elevator', 'rudder'].filter((n) => !modelMeshes(MODELS.find((m) => m.id === 'tourer')!, 'high').some((m) => m.moving?.name === n)), []);
});

test('sides: how round a cylinder is, half in low detail', () => {
  const nut = solid([{ id: 'nut', shape: 'cylinder', radius: 1, height: 1, sides: 6, material: 'red' }]);
  const count = (detail: 'high' | 'low') => modelMeshes(nut, detail)[0].indices.length / 3;
  assert.equal(count('high'), 6 * 4); // two for each side, one at each end
  assert.equal(count('low'), 3 * 4);
  assert.deepEqual(problemsOf(() => solid([{ id: 'nut', shape: 'cylinder', radius: 1, height: 1, sides: 2, material: 'red' }])), ['nut.sides']);
});
