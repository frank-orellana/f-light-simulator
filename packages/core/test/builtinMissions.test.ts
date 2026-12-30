// The built-in missions as places to fly: each on a map that exists, inside its flying area,
// above the ground, its spots clear of trees, and with aircraft to fly it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SPOT_KINDS, spotKindOf } from '../src/aircraft.ts';
import { heightAt, insideField, type FieldMap } from '../src/map.ts';
import { MAPS } from '../src/maps.ts';
import type { Vec3 } from '../src/math.ts';
import { FlightPath } from '../src/mission/flightPath.ts';
import type { Mission, MissionZone } from '../src/mission/mission.ts';
import { MISSIONS, canStartMission, findMission, missionAircraft, missionFor } from '../src/mission/missions.ts';

/** Zones up to this radius are spots to hover over or land on: clear of trees. */
const SPOT = 60;
/** A pursuit's target flies at least this high over the ground: over the trees (12 m) and roofs. */
const TARGET_CLEARANCE = 20;
/** ... and never banks past this (rad), so its turns look like an airplane's. */
const TARGET_BANK = 35 * Math.PI / 180;

const mapOf = (mission: Mission): FieldMap => {
  const map = MAPS.find((m) => m.id === mission.map);
  assert.ok(map, `${mission.id}: map ${mission.map}`);
  return map;
};

/** Each mission as flown, at each of its levels: as written, and as each kind of aircraft with a variant flies it (full: a full-size one). */
const FLOWN = MISSIONS.flatMap((mission) => (mission.levels ?? [{}]).flatMap(({ variants: forKind, ...changes }, i) => {
  const id = mission.levels ? `${mission.id} level ${i + 1}` : mission.id;
  return [{ mission: { ...mission, ...changes, id }, full: false }, ...SPOT_KINDS.filter((k) => mission.variants?.[k] || forKind?.[k])
    .map((k) => ({ mission: { ...mission, ...mission.variants?.[k], ...changes, ...forKind?.[k], id: `${id} (${k})` }, full: k === 'airplane' || k === 'helicopter' }))];
}));

/** Inside the ground view's flying area, the smallest, or a full-size aircraft's, with room for radius m round it. */
function assertInside(map: FieldMap, where: string, p: Vec3, radius = 0, ground = true) {
  for (const [dx, dz] of [[0, 0], [radius, 0], [-radius, 0], [0, radius], [0, -radius]]) {
    assert.ok(insideField(map, p[0] + dx, p[2] + dz, ground), `${where} at ${p.join(', ')} is outside the flying area`);
  }
}

/** The structure whose top a raised zone stands on, all of the zone on it. */
function roofUnder(map: FieldMap, zone: MissionZone) {
  return map.structures.find((s) => {
    const h = s.heading ?? 0, dx = zone.center[0] - s.x, dz = zone.center[2] - s.z;
    const across = dx * Math.cos(h) - dz * Math.sin(h), along = dx * Math.sin(h) + dz * Math.cos(h);
    return Math.abs(across) + zone.radius <= s.width / 2 && Math.abs(along) + zone.radius <= s.length / 2
      && Math.abs(s.top - zone.center[1]) < 0.5;
  });
}

function zonesOf(mission: Mission): { where: string; zone: MissionZone }[] {
  return mission.objectives.flatMap((o) => {
    const t = o.trigger;
    return (t.kind === 'zone' || t.kind === 'landing') && t.zone ? [{ where: `${mission.id}.${o.id}`, zone: t.zone }] : [];
  });
}

test('every built-in mission is on a map, with aircraft to fly it, its suggestions among them', () => {
  assert.equal(new Set(MISSIONS.map((m) => m.id)).size, MISSIONS.length, 'ids are unique');
  for (const mission of MISSIONS) {
    mapOf(mission);
    const aircraft = missionAircraft(mission).map((a) => a.id);
    assert.ok(aircraft.length > 0, `${mission.id} has aircraft`);
    for (const id of mission.suggested ?? []) assert.ok(aircraft.includes(id), `${mission.id} offers ${id}, which it suggests`);
    assert.ok(canStartMission(mission.id, aircraft[0]));
  }
});

test('every built-in mission stays inside its flying area and above the ground', () => {
  for (const { mission, full } of FLOWN) {
    const map = mapOf(mission);
    assertInside(map, `${mission.id} start`, mission.start.position, 0, !full);
    for (const { where, zone } of zonesOf(mission)) {
      assertInside(map, where, zone.center, zone.radius, !full);
      const ground = heightAt(map, zone.center[0], zone.center[2]);
      assert.ok(zone.center[1] >= ground - 0.5, `${where} is above the ground`);
      // Off the ground, a spot is a roof: all of it on one.
      if (zone.center[1] > ground + 0.5) assert.ok(roofUnder(map, zone), `${where} stands on a roof`);
    }
    for (const o of mission.objectives) {
      const t = o.trigger, where = `${mission.id}.${o.id}`;
      if (t.kind === 'gate') {
        assertInside(map, where, t.gate.position, t.gate.width / 2, !full);
        assert.ok(t.gate.position[1] >= heightAt(map, t.gate.position[0], t.gate.position[2]) - 0.5, `${where} stands on the ground or above`);
      }
      if (t.kind === 'pursuit') {
        const path = new FlightPath(t.path, t.speed, t.loop);
        for (let d = 0; d < path.length; d += 5) {
          const { position: p, bank } = path.pose(d);
          assertInside(map, `${where} path`, p, t.radius, !full);
          assert.ok(p[1] - heightAt(map, p[0], p[2]) >= TARGET_CLEARANCE, `${where} path at ${p.join(', ')} flies over the trees`);
          assert.ok(Math.abs(bank) <= TARGET_BANK, `${where} path at ${p.join(', ')} turns no tighter than an airplane would`);
        }
      }
    }
  }
});

test('the spots to hover over or land on are clear of trees', () => {
  for (const { mission } of FLOWN) {
    const map = mapOf(mission);
    for (const { where, zone } of zonesOf(mission)) {
      if (zone.radius > SPOT) continue; // a field to land in somewhere, not a spot
      const tree = map.trees.find((t) => Math.hypot(t.x - zone.center[0], t.z - zone.center[2]) <= zone.radius);
      assert.equal(tree, undefined, `${where} has a tree in it`);
    }
  }
});

test('the rescue goes to the piston trainer first and to no airplane: none can hold a hover', () => {
  const rescue = findMission('town-rescue')!;
  const aircraft = missionAircraft(rescue);
  assert.equal(aircraft[0]?.id, 'heliPiston');
  assert.ok(aircraft.every((a) => a.category !== 'airplane'));
  assert.ok(canStartMission('town-rescue', 'heliPiston') && !canStartMission('town-rescue', 'tourer'));
});

test('the delivery, pursuit and air show use their runner parts: load and unload, a target, figures', () => {
  const delivery = findMission('town-delivery')!;
  assert.deepEqual(delivery.objectives.map((o) => o.cargo), ['load', 'unload']);
  assert.ok(delivery.cargo);
  assert.ok(findMission('town-pursuit')!.objectives.some((o) => o.trigger.kind === 'pursuit'));
  const figures = findMission('town-airshow')!.objectives.flatMap((o) => (o.trigger.kind === 'manoeuvre' ? [o.trigger.manoeuvre] : []));
  assert.deepEqual(figures, ['loop', 'roll']);
  // The tourer has neither the room nor the speed for them: steep turns, from the main runway.
  const tourer = missionAircraft(findMission('town-airshow')!).find((a) => a.id === 'tourer')!;
  assert.equal(spotKindOf(tourer), 'airplane');
  assert.deepEqual(missionFor(findMission('town-airshow')!, tourer).objectives.flatMap((o) => (o.trigger.kind === 'manoeuvre' ? [o.trigger.manoeuvre] : [])), ['turnLeft', 'turnRight']);
  assert.ok(!canStartMission('town-airshow', 'heliPiston'), 'no loops in a full-size helicopter');
  for (const id of ['cadet', 'kestrel', 'tourer']) assert.ok(!canStartMission('town-delivery', id), `${id} on a roof`);
  // Airplanes fly the air show and the pursuit.
  for (const id of ['town-pursuit', 'town-airshow']) assert.ok(canStartMission(id, 'cadet'), `${id} with the Cadet`);
});
