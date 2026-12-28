// InputArbiter reads with no garbage but the controls it returns (scratch kept between reads).
// This checks it against the arbiter as it was before (copied below, unchanged): the same
// controls and the same active source, for any run of reads, claims and resets.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fc from 'fast-check';
import {
  AUX_CONTROLS, AXIS_MOVE_THRESHOLD, CONTROL_NAMES, InputArbiter, NEUTRAL,
  type AuxName, type AxisKind, type ControlName, type Controls, type SourceReading,
} from '../src/input.ts';

const clamp1 = (v: number) => Math.max(-1, Math.min(1, v));
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Per-channel last-moved-wins arbiter for one centred stick, lever, or switch. */
class OldChannelArbiter {
  private last = new Map<string, number>();
  private owner: string | null = null;
  /** The source that moved this channel on the last read, if one did. */
  moved: string | null = null;
  private readonly kind: AxisKind;
  private readonly threshold: number;

  constructor(kind: AxisKind) {
    this.kind = kind;
    this.threshold = kind === 'switch' ? 0.001 : AXIS_MOVE_THRESHOLD;
  }

  read(entries: readonly (readonly [id: string, value: number])[], claimed: string | null): number {
    if (entries.length === 0) {
      this.last.clear();
      this.owner = this.moved = null;
      return 0;
    }
    const present = new Set<string>();
    let movedId: string | null = null;
    let movedDelta = this.threshold;

    for (const [id, value] of entries) {
      present.add(id);
      const prev = this.last.get(id);
      if (prev === undefined) {
        this.last.set(id, value);
      } else {
        const delta = Math.abs(value - prev);
        if (delta >= movedDelta) {
          movedDelta = delta;
          movedId = id;
        }
        // Keep the untouched anchor on non-owners so slow smooth movements still cross the threshold.
        if (delta >= this.threshold || id === this.owner) {
          this.last.set(id, value);
        }
      }
    }

    for (const id of this.last.keys()) {
      if (!present.has(id)) this.last.delete(id);
    }
    if (this.owner && !present.has(this.owner)) this.owner = null;
    if (movedId) this.owner = movedId;
    this.moved = movedId;

    const pick = this.owner ?? (claimed && present.has(claimed) ? claimed : null);
    if (pick) {
      const found = entries.find(([id]) => id === pick);
      if (found) return found[1];
    }
    if (entries.length === 1) return entries[0][1];

    if (this.kind === 'lever') {
      let max = 0;
      for (const [, v] of entries) if (v > max) max = v;
      return max;
    }
    if (this.kind === 'centred') {
      // Before any stick moves, pick the source nearest to centre so a tilted idle stick never pulls off-centre.
      let best = entries[0][1];
      for (let i = 1; i < entries.length; i++) {
        if (Math.abs(entries[i][1]) < Math.abs(best)) best = entries[i][1];
      }
      return best;
    }
    return entries[entries.length - 1][1];
  }

  claim(id: string) {
    if (this.last.has(id)) this.owner = id;
    else this.owner = null;
  }

  reset() {
    this.owner = this.moved = null;
    this.last.clear();
  }
}

/**
 * Combines multiple active input sources (several controllers, keyboard, touch) using
 * per-axis last-moved-wins arbitration: whichever source moved a stick, lever, or switch
 * most recently owns that axis, so an idle second controller parked above zero or with stick
 * drift never interferes, while split rigs (stick + separate pedals + throttle) still work.
 */
class OldArbiter {
  private readonly sticks: Record<ControlName, OldChannelArbiter> = {
    roll: new OldChannelArbiter('centred'),
    pitch: new OldChannelArbiter('centred'),
    yaw: new OldChannelArbiter('centred'),
    throttle: new OldChannelArbiter('lever'),
  };
  private readonly aux = new Map<AuxName, OldChannelArbiter>();
  private claimed: string | null = null;
  /** The active input: the source that last moved a stick (or claimed them all); null when
   *  none has yet or it is gone. */
  active: string | null = null;

  read(readings: readonly SourceReading[]): Controls {
    if (readings.length === 0) {
      for (const name of CONTROL_NAMES) this.sticks[name].read([], null);
      for (const arb of this.aux.values()) arb.read([], null);
      this.active = null;
      return { ...NEUTRAL };
    }

    const out = { ...NEUTRAL };
    for (const name of CONTROL_NAMES) {
      const entries: [string, number][] = [];
      for (const r of readings) {
        if (!r.bound || r.bound.has(name)) entries.push([r.id, r.controls[name]]);
      }
      const v = this.sticks[name].read(entries, this.claimed);
      out[name] = name === 'throttle' ? clamp(v, 0, 1) : clamp1(v);
      this.active = this.sticks[name].moved ?? this.active;
    }
    if (this.active && !readings.some((r) => r.id === this.active)) this.active = null;

    const auxEntries = new Map<AuxName, [string, number][]>();
    for (const r of readings) {
      if (!r.controls.aux) continue;
      for (const [name, v] of Object.entries(r.controls.aux) as [AuxName, number | undefined][]) {
        if (v === undefined) continue;
        let list = auxEntries.get(name);
        if (!list) auxEntries.set(name, list = []);
        list.push([r.id, v]);
      }
    }

    const auxOut: Partial<Record<AuxName, number>> = {};
    for (const [name, list] of auxEntries) {
      let arb = this.aux.get(name);
      if (!arb) this.aux.set(name, arb = new OldChannelArbiter(AUX_CONTROLS[name].kind));
      auxOut[name] = arb.read(list, this.claimed);
    }
    for (const [name, arb] of this.aux) {
      if (!auxEntries.has(name)) arb.read([], null);
    }

    return Object.keys(auxOut).length ? { ...out, aux: auxOut } : out;
  }

  claim(id: string) {
    this.claimed = this.active = id;
    for (const name of CONTROL_NAMES) this.sticks[name].claim(id);
    for (const arb of this.aux.values()) arb.claim(id);
  }

  /** Clears ownership and baselines (e.g. after a flight reset) so resets don't look like movement. */
  reset() {
    this.claimed = this.active = null;
    for (const name of CONTROL_NAMES) this.sticks[name].reset();
    for (const arb of this.aux.values()) arb.reset();
  }
}

const IDS = ['pad-0', 'pad-1', 'keys', 's-1'];
const AUX: AuxName[] = ['flaps', 'gear', 'arm', 'collective', 'flightMode'];
/** Few values, so sources often stay still, move a little or cross the threshold. */
const value = fc.constantFrom(-1, -0.5, -0.15, -0.01, 0, 0.005, 0.01, 0.02, 0.03, 0.2, 0.35, 0.5, 1);
const reading = fc.record({
  id: fc.constantFrom(...IDS),
  controls: fc.record({
    roll: value, pitch: value, yaw: value, throttle: value,
    aux: fc.option(fc.dictionary(fc.constantFrom(...AUX), fc.option(value, { nil: undefined }), { maxKeys: 4 }), { nil: undefined }),
  }, { requiredKeys: ['roll', 'pitch', 'yaw', 'throttle'] }),
  bound: fc.option(fc.subarray<ControlName>(CONTROL_NAMES).map((names) => new Set(names)), { nil: undefined }),
});
const step = fc.oneof(
  { weight: 8, arbitrary: fc.array(reading, { maxLength: 4 }).map((readings) => ({ readings })) },
  { weight: 1, arbitrary: fc.constantFrom(...IDS).map((claim) => ({ claim })) },
  { weight: 1, arbitrary: fc.constant({ reset: true }) },
);

test('InputArbiter gives the same controls and active source as before it kept its scratch', async () => {
  await fc.assert(fc.property(fc.array(step, { minLength: 1, maxLength: 40 }), (steps) => {
    const now = new InputArbiter(), before = new OldArbiter();
    for (const s of steps) {
      if ('claim' in s) { now.claim(s.claim); before.claim(s.claim); } else if ('reset' in s) { now.reset(); before.reset(); } else {
        const readings = s.readings as SourceReading[];
        assert.deepEqual(now.read(readings), before.read(readings));
      }
      assert.equal(now.active, before.active);
    }
  }));
});

test('InputArbiter lists aux channels in the order they first appear', () => {
  const now = new InputArbiter(), c = (aux: Controls['aux']): Controls => ({ ...NEUTRAL, aux });
  const out = now.read([{ id: 'a', controls: c({ gear: 1 }) }, { id: 'b', controls: c({ flaps: 0.5, gear: 0 }) }]);
  assert.deepEqual(Object.keys(out.aux!), ['gear', 'flaps']);
  assert.deepEqual(Object.keys(out), ['roll', 'pitch', 'yaw', 'throttle', 'aux']);
});
