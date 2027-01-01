// Device-independent transmitter mapping. A "raw channel" is any axis OR button value,
// so a radio whose switches show up as triggers (buttons) can still be assigned.

export type ControlName = 'roll' | 'pitch' | 'yaw' | 'throttle';
export const CONTROL_NAMES: ControlName[] = ['throttle', 'yaw', 'pitch', 'roll'];

/**
 * Transmitter modes: which control each stick moves. Mode 2 is the most common. A
 * controller's mapping is saved with the mode it was calibrated in, which says where each
 * physical stick is; remapMode moves the controls between sticks when the mode changes.
 */
export type StickMode = 1 | 2 | 3 | 4;
export const STICK_MODES: StickMode[] = [1, 2, 3, 4];
export const DEFAULT_STICK_MODE: StickMode = 2;
/** The controls on one stick: x is left/right, y is up/down. */
export interface StickAxes { x: ControlName; y: ControlName }
const MODES: Record<StickMode, readonly [left: StickAxes, right: StickAxes]> = {
  1: [{ x: 'yaw', y: 'pitch' }, { x: 'roll', y: 'throttle' }],
  2: [{ x: 'yaw', y: 'throttle' }, { x: 'roll', y: 'pitch' }],
  3: [{ x: 'roll', y: 'pitch' }, { x: 'yaw', y: 'throttle' }],
  4: [{ x: 'roll', y: 'throttle' }, { x: 'yaw', y: 'pitch' }],
};
/** [left stick, right stick] for a mode. */
export const sticksFor = (mode: StickMode) => MODES[mode];
export const isStickMode = (v: unknown): v is StickMode => STICK_MODES.includes(v as StickMode);

/**
 * Controls from a stick position (x right, y up, both -1..1). Throttle: bottom is off.
 * Elevator: pulling back (down) is nose up, which is positive pitch.
 */
export function fromStick(axes: StickAxes, x: number, y: number): Partial<Controls> {
  return { [axes.x]: x, [axes.y]: axes.y === 'throttle' ? (y + 1) / 2 : 0 - y };
}

/** Where a stick sits for the given controls (x right, y up, -1..1), written into to: fromStick reversed. */
export function toStick(axes: StickAxes, c: Controls, to = { x: 0, y: 0 }): { x: number; y: number } {
  to.x = c[axes.x];
  to.y = axes.y === 'throttle' ? c.throttle * 2 - 1 : 0 - c[axes.y];
  return to;
}

/**
 * The same physical sticks in another mode: each stick position keeps its channel, and the
 * control the new mode puts there takes it over. Moving between throttle and elevator flips
 * the direction (throttle counts up, elevator counts pulling back) and moves the rest point:
 * the elevator rests in the middle, the throttle at its low end. Aux controls are kept.
 */
export function remapMode(m: Mapping, from: StickMode, to: StickMode): Mapping {
  const out: Mapping = { ...m };
  const [oldSticks, newSticks] = [sticksFor(from), sticksFor(to)];
  const { fromRest, stays } = m.throttle ?? {}; // the stick power moves to springs back as well
  for (const side of [0, 1] as const) {
    for (const axis of ['x', 'y'] as const) {
      const was = oldSticks[side][axis];
      const now = newSticks[side][axis];
      const bound = m[was];
      if (!bound) { delete out[now]; continue; } // not bound: the new place stays empty too
      const b = (was === 'throttle') !== (now === 'throttle') ? invertBinding(bound) : { ...bound };
      if (isTwoWay(b)) { out[now] = b; continue; } // two buttons or a d-pad work any control both ways
      if (now === 'throttle') {
        if (fromRest) b.fromRest = true;
        else if (stays) b.stays = true;
        else if (m.throttle && !isCentred(m.throttle)) b.rest = b.sign === 1 ? b.min : b.max; // stays put
      } else if (was === 'throttle') {
        if (!isCentred(b)) b.rest = (b.min + b.max) / 2;
        delete b.fromRest;
        delete b.stays;
      }
      out[now] = b;
    }
  }
  return out;
}

/**
 * Controls beyond the four sticks, by function, never by channel: an aircraft asks for
 * "flightMode", and each player's mapping says which switch drives it. Add new ones here.
 * - lever: 0..1 and stays where it is put (like the throttle)
 * - switch: a position from 0 to positions - 1; press: acts on each move to 1 (a button is
 *   enough, stepping makes no sense)
 */
export const AUX_CONTROLS = {
  collective: { kind: 'lever', nudge: true }, // helicopter blade pitch; nudge: two buttons can move it (LeverNudge)
  flaps: { kind: 'lever', notches: 4 }, // up, then 10°, 20° and 30°: buttons step it a notch at a time
  brake: { kind: 'lever' }, // airplane wheel brakes: 0 = off, 1 = full; a button gives full while held
  gear: { kind: 'switch', positions: 2 }, // 0 = up, 1 = down
  flightMode: { kind: 'switch', positions: 3 }, // what each position means is the aircraft's
  arm: { kind: 'switch', positions: 2 }, // drone motors: 0 = disarmed
  reset: { kind: 'switch', positions: 2, press: true }, // the game, not the aircraft: resets on each move to 1
  view: { kind: 'switch', positions: 3, press: true }, // the game too: the next view on each press, or each move of a switch (readCycle)
  fastForward: { kind: 'switch', positions: 2, press: true }, // the game: the next speed (1×, 2×, 4×) on each move to 1
  throttleHold: { kind: 'switch', positions: 2 }, // helicopter: 1 = engine to idle, motor off (autorotation)
  governor: { kind: 'switch', positions: 2 }, // helicopter: 0 = governor off; unbound, the assist level decides
  turtle: { kind: 'switch', positions: 2 }, // drones: 1 = turtle mode, flipped back over (a stick picks the way); easy and trainer flip on their own
  menu: { kind: 'switch', positions: 2, press: true }, // the game: the menu over the paused flight on each move to 1, and back to flying
  parkingBrake: { kind: 'switch', positions: 2 }, // airplanes: 1 = wheels held, whatever the brake control says
  spoilers: { kind: 'switch', positions: 2 }, // airplanes: 1 = spoilers up, less lift and more drag to descend or slow down
  trim: { kind: 'lever', centred: true }, // airplanes: elevator trim, -1..1; held off centre it moves the trim that way, centred it stays
  // The game: look around, -1..1 (right, up); held off centre the view turns that way and stays
  // (look.ts). way: on a hat, the one of its two ways that drives it.
  lookSide: { kind: 'lever', centred: true, way: 'x' },
  lookUp: { kind: 'lever', centred: true, way: 'y' },
  resetView: { kind: 'switch', positions: 2, press: true }, // the game: the view back to straight ahead on each move to 1
  outsideView: { kind: 'switch', positions: 2, press: true }, // the game: from the cockpit to outside and back on each move to 1
  engineStop: { kind: 'switch', positions: 2 }, // airplanes: 1 = engine or motor stopped; 0 (or unset) = running
  // Helicopters with the governor off (full size, acro): the throttle's twist grip, -1..1;
  // held off centre it rolls on or off from the correlator's setting and stays there.
  twistGrip: { kind: 'lever', centred: true },
  rescue: { kind: 'switch', positions: 2, hold: true }, // every aircraft: held at 1, the easy level flies it back to level, whatever the assist level
  rates: { kind: 'switch', positions: 2 }, // airplanes and helicopters: 0 = low rates (the aircraft setup's), 1 = high (full throw, no expo); unbound, the setup's
} as const satisfies Record<string, { kind: 'lever'; notches?: number; centred?: true; nudge?: true; way?: 'x' | 'y' } | { kind: 'switch'; positions: number; press?: true; hold?: true }>;
export type AuxName = keyof typeof AUX_CONTROLS;
export const AUX_NAMES = Object.keys(AUX_CONTROLS) as AuxName[];
/** The hat way (x or y) a control takes on a hat, if it is one of a pair (look around). */
export const auxWay = (name: AuxName): 'x' | 'y' | undefined => (AUX_CONTROLS[name] as { way?: 'x' | 'y' }).way;
/** A smooth lever two buttons can nudge up and down (the collective): see LeverNudge. */
export const isNudgeAux = (name: AuxName) => 'nudge' in AUX_CONTROLS[name];
/** A switch a button works while it is held (rescue), rather than a position a press. */
export const isHoldAux = (name: AuxName) => 'hold' in AUX_CONTROLS[name];
/** A lever that reads -1..1 from its centre (trim), not 0..1 from its low end. */
export const isCentredAux = (name: AuxName) => 'centred' in AUX_CONTROLS[name];
/** A control one button moves one way only, so it takes a button for each: roll, pitch and yaw,
 *  a lever around its centre (look, trim), one two buttons nudge, and flaps up and down. */
export const takesTwoButtons = (name: InputName): boolean =>
  name === 'roll' || name === 'pitch' || name === 'yaw' || name === 'throttle' || name === 'flaps'
  || (name in AUX_CONTROLS && (isCentredAux(name) || isNudgeAux(name)));
/** How many positions a button steps a control through (Binding.step, Binding.each): a switch's
 *  positions, a lever's notches; 0 when buttons cannot step it (a press, a smooth lever). */
export function auxSteps(name: AuxName): number {
  const spec: { kind: string; positions?: number; notches?: number; press?: true } = AUX_CONTROLS[name];
  if (spec.kind === 'switch') return spec.press ? 0 : spec.positions ?? 2;
  return spec.notches ?? 0;
}

/** Every control a mapping can bind. */
export type InputName = ControlName | AuxName;
export const isInputName = (s: string): s is InputName =>
  (CONTROL_NAMES as string[]).includes(s) || Object.hasOwn(AUX_CONTROLS, s);

/** What the player is doing, as the flight model reads it. aux holds only what is bound. */
export interface Controls {
  roll: number; pitch: number; yaw: number; throttle: number;
  aux?: Partial<Record<AuxName, number>>;
}

/** Sticks centred, throttle off. */
export const NEUTRAL: Readonly<Controls> = Object.freeze({ roll: 0, pitch: 0, yaw: 0, throttle: 0 });

/**
 * A radio's dual rate and expo on one stick: the share of the control's throw full stick
 * gives (0..1), and how much of the stick's travel stays gentle near the centre (0..1).
 */
export interface StickRate { rate: number; expo: number }
export type StickRates = Record<'roll' | 'pitch' | 'yaw', StickRate>;
/** Full throw and no expo: the sticks as they are. */
export const FULL_THROWS: StickRates = {
  roll: { rate: 1, expo: 0 }, pitch: { rate: 1, expo: 0 }, yaw: { rate: 1, expo: 0 },
};

/** The rates flown: the setup's (low rates), or full throw on the rate switch's high side. */
export const flownRates = (low: StickRates, rateSwitch: number | undefined) => rateSwitch === 1 ? FULL_THROWS : low;

/** A stick through its rate and expo, as a radio's: expo bends it to a cubic near the centre. */
export const shapeStick = (stick: number, r: StickRate) =>
  r.rate * (r.expo * stick ** 3 + (1 - r.expo) * stick);

const clamp1 = (v: number) => Math.max(-1, Math.min(1, v));

/** Minimum change in an analog axis (0..1 or -1..1) that counts as deliberate movement (ignores jitter). */
export const AXIS_MOVE_THRESHOLD = 0.02;

export type AxisKind = 'centred' | 'lever' | 'switch';

export interface SourceReading {
  /** Stable identifier for this input source (e.g. 'pad-0', 's-1'). */
  id: string;
  controls: Controls;
  /** Optional set of stick axes bound by this source (omitted means all four stick axes). */
  bound?: ReadonlySet<ControlName>;
}

/** Whether id is among the first count of ids. */
function present(ids: readonly string[], count: number, id: string) {
  for (let i = 0; i < count; i++) if (ids[i] === id) return true;
  return false;
}

/** Per-channel last-moved-wins arbiter for one centred stick, lever, or switch. */
class ChannelArbiter {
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

  /** The first count of ids and values are this frame's sources and what each reads. */
  read(ids: readonly string[], values: readonly number[], count: number, claimed: string | null): number {
    if (count === 0) {
      this.last.clear();
      this.owner = this.moved = null;
      return 0;
    }
    let movedId: string | null = null;
    let movedDelta = this.threshold;

    for (let i = 0; i < count; i++) {
      const id = ids[i], value = values[i];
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
      if (!present(ids, count, id)) this.last.delete(id);
    }
    if (this.owner && !present(ids, count, this.owner)) this.owner = null;
    if (movedId) this.owner = movedId;
    this.moved = movedId;

    const pick = this.owner ?? (claimed && present(ids, count, claimed) ? claimed : null);
    if (pick) {
      for (let i = 0; i < count; i++) if (ids[i] === pick) return values[i];
    }
    if (count === 1) return values[0];

    if (this.kind === 'lever') {
      let max = 0;
      for (let i = 0; i < count; i++) if (values[i] > max) max = values[i];
      return max;
    }
    if (this.kind === 'centred') {
      // Before any stick moves, pick the source nearest to centre so a tilted idle stick never pulls off-centre.
      let best = values[0];
      for (let i = 1; i < count; i++) {
        if (Math.abs(values[i]) < Math.abs(best)) best = values[i];
      }
      return best;
    }
    return values[count - 1];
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
export class InputArbiter {
  private readonly sticks: Record<ControlName, ChannelArbiter> = {
    roll: new ChannelArbiter('centred'),
    pitch: new ChannelArbiter('centred'),
    yaw: new ChannelArbiter('centred'),
    throttle: new ChannelArbiter('lever'),
  };
  private readonly aux = new Map<AuxName, ChannelArbiter>();
  /** The aux channels in the order they were first read (the order aux iterates). */
  private readonly auxOrder: AuxName[] = [];
  private claimed: string | null = null;
  /** The active input: the source that last moved a stick (or claimed them all); null when
   *  none has yet or it is gone. */
  active: string | null = null;
  // Kept between reads, so a read makes no garbage but the controls it returns: a stick's
  // sources and values, and each aux channel's, with the read they were last filled on.
  private readonly ids: string[] = [];
  private readonly values: number[] = [];
  private readonly auxReads = new Map<AuxName, { ids: string[]; values: number[]; count: number; read: number }>();
  private readonly auxSeen: AuxName[] = [];
  private reads = 0;

  read(readings: readonly SourceReading[]): Controls {
    if (readings.length === 0) {
      for (const name of CONTROL_NAMES) this.sticks[name].read(this.ids, this.values, 0, null);
      for (const name of this.auxOrder) this.aux.get(name)!.read(this.ids, this.values, 0, null);
      this.active = null;
      return { ...NEUTRAL };
    }

    const out: Controls = { ...NEUTRAL }, { ids, values } = this;
    for (const name of CONTROL_NAMES) {
      let count = 0;
      for (const r of readings) {
        if (!r.bound || r.bound.has(name)) { ids[count] = r.id; values[count++] = r.controls[name]; }
      }
      const v = this.sticks[name].read(ids, values, count, this.claimed);
      out[name] = name === 'throttle' ? clamp(v, 0, 1) : clamp1(v);
      this.active = this.sticks[name].moved ?? this.active;
    }
    if (this.active && !this.isReading(readings, this.active)) this.active = null;

    const read = ++this.reads;
    let seen = 0;
    for (const r of readings) {
      const aux = r.controls.aux;
      if (!aux) continue;
      for (const name in aux) {
        const v = aux[name as AuxName];
        if (v === undefined) continue;
        let list = this.auxReads.get(name as AuxName);
        if (!list) this.auxReads.set(name as AuxName, list = { ids: [], values: [], count: 0, read: 0 });
        if (list.read !== read) { list.read = read; list.count = 0; this.auxSeen[seen++] = name as AuxName; }
        list.ids[list.count] = r.id;
        list.values[list.count++] = v;
      }
    }

    let auxOut: Partial<Record<AuxName, number>> | undefined;
    for (let i = 0; i < seen; i++) {
      const name = this.auxSeen[i], list = this.auxReads.get(name)!;
      let arb = this.aux.get(name);
      if (!arb) { this.aux.set(name, arb = new ChannelArbiter(AUX_CONTROLS[name].kind)); this.auxOrder.push(name); }
      (auxOut ??= {})[name] = arb.read(list.ids, list.values, list.count, this.claimed);
    }
    for (const name of this.auxOrder) {
      if (this.auxReads.get(name)?.read !== read) this.aux.get(name)!.read(ids, values, 0, null);
    }

    if (auxOut) out.aux = auxOut;
    return out;
  }

  private isReading(readings: readonly SourceReading[], id: string) {
    for (const r of readings) if (r.id === id) return true;
    return false;
  }

  /** Lets a freshly calibrated or selected controller claim all axes it binds immediately. */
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
export interface Range { min: number; max: number }
export interface Binding {
  channel: number; rest: number; min: number; max: number; sign: 1 | -1;
  /**
   * A centred control split over two inputs that each move one way only (two buttons, two
   * pedals, two triggers): this binding is the positive way, from its rest in its sign's
   * direction, and opposite the negative way.
   */
  opposite?: Binding;
  /** A hat switch (a d-pad reported as one axis): which of its two axes this control reads. */
  hat?: 'x' | 'y';
  /** A switch on a button: each press steps to the next position (and round), instead of
   *  holding a position only while pressed. With opposite, two buttons: this one steps up and
   *  opposite steps down, each stopping at the end. */
  step?: boolean;
  /** A switch on one button per position (raw channels, in position order; channel is the
   *  first): the last one pressed sets the position. */
  each?: number[];
  /** With each: the switch position that sends no button (a radio's 3-position switch sent as
   *  two buttons, nothing in the middle). each then lists the other positions' buttons in
   *  order, and the switch reads as held: the button pressed, else this position. */
  none?: number;
  /** A switch on an input with fewer positions than the switch has: the switch position each
   *  of the input's own stands for, low end first. A 2-position switch for flight mode as
   *  trainer and acro is [0, 2]. */
  positions?: number[];
  /** The flight mode switch on a stepping button: its presses also stop at Easy, before
   *  Trainer (read as position -1). */
  easy?: boolean;
  /** A centred control's dead zone: the share of travel each side of rest (0..0.5) that reads
   *  as centre; the rest of the travel still reaches full. Worn or loose sticks need some. */
  dead?: number;
  /** Power on a stick that springs back to its middle: no power there, full pushed all the
   *  way, instead of half power at rest. */
  fromRest?: boolean;
  /** Power on such a stick that stays where it was left (full-size airplanes): pushed up it adds,
   *  pulled down it takes away (KeptPower). Elsewhere, and where nothing keeps it, half at rest. */
  stays?: boolean;
  /** Power on such a stick reads half where it rests, not in the middle of its travel, through its
   *  dead zone. Told from the controller's type as it is read (profile.ts, asFlown), never saved. */
  springs?: boolean;
}

/**
 * Hat switches: browsers report a d-pad as one axis, a value per direction, from up (-1)
 * clockwise in eighths of 2/7, and 9/7 (outside -1..1) when it is let go.
 */
const HAT_STEP = 2 / 7;
const HAT_X = [0, 1, 1, 1, 0, -1, -1, -1];
const HAT_Y = [1, 1, 0, -1, -1, -1, 0, 1];
/** A channel resting outside -1..1 by about a hat's step: a hat switch let go. */
export const isHatRest = (v: number) => v > 1 + HAT_STEP / 2 && v < 1 + 1.5 * HAT_STEP;
/** The hat's direction: x right, y up, each -1, 0 or 1; centred when let go. */
export function hatDirection(v: number): { x: number; y: number } {
  if (!(v >= -1 - HAT_STEP / 2 && v <= 1 + HAT_STEP / 2)) return { x: 0, y: 0 };
  const k = ((Math.round((v + 1) / HAT_STEP) % 8) + 8) % 8;
  return { x: HAT_X[k], y: HAT_Y[k] };
}
/** A switch stepped by one direction of a hat (pressed: the value it read while held): that
 *  direction as a stepping binding, up/down before left/right on a diagonal; null if let go. */
export function hatStepBinding(channel: number, rest: number, pressed: number): Binding | null {
  const d = hatDirection(pressed);
  const hat = d.y ? 'y' : d.x ? 'x' : null;
  if (!hat) return null;
  return { channel, rest, min: -1, max: 1, sign: (hat === 'y' ? d.y : d.x) > 0 ? 1 : -1, hat, step: true };
}
const readHat = (raw: number[], b: Binding) => {
  const d = hatDirection(raw[b.channel] ?? b.rest);
  return (b.hat === 'x' ? d.x : d.y) * b.sign;
};
/** Each control bound to the controller, by name. A stick control may be missing (a controller
 *  without a rudder, pedals alone): it reads as neutral, so keys or touch can cover it. */
export type Mapping = Partial<Record<ControlName, Binding>> & Partial<Record<AuxName, Binding>>;

/** One physical input as the player counts them: axes and buttons each from 1. */
export interface InputRef { kind: 'axis' | 'button'; n: number }
/** A raw channel (axes first, then buttons, as readRaw lists them) as the player counts it. */
export const inputRef = (channel: number, axes: number): InputRef =>
  channel < axes ? { kind: 'axis', n: channel + 1 } : { kind: 'button', n: channel - axes + 1 };
/** What a binding reads, for showing to the player ("Axis 3", "Buttons 5 and 6", "Hat, left
 *  and right"): its input, the other way's for a split pair, and the hat axis if a hat. */
export function bindingInputs(b: Binding, axes: number): { inputs: InputRef[]; hat?: 'x' | 'y' } {
  const inputs = [inputRef(b.channel, axes)];
  if (b.opposite) inputs.push(inputRef(b.opposite.channel, axes));
  return b.hat ? { inputs, hat: b.hat } : { inputs };
}

/**
 * The controls each raw channel drives, by channel: a binding's own channel, the other way's
 * for a split pair, and every button of a switch with one per position. Controls in
 * CONTROL_NAMES then AUX_NAMES order.
 */
export function controlsByChannel(mapping: Mapping): Map<number, InputName[]> {
  const out = new Map<number, InputName[]>();
  for (const name of [...CONTROL_NAMES, ...AUX_NAMES]) {
    const b = mapping[name];
    if (!b) continue;
    const channels = new Set([b.channel, ...(b.opposite ? [b.opposite.channel] : []), ...(b.each ?? [])]);
    for (const c of channels) out.set(c, [...(out.get(c) ?? []), name]);
  }
  return out;
}

/** A standard gamepad's Start button (Gamepad API button 9). */
export const STANDARD_START = 9;
/**
 * The raw channel a standard gamepad's Start opens the menu from when its setup gives `menu`
 * no input and Start nothing else; null otherwise (the player's own binding wins).
 */
export function defaultMenuChannel(mapping: Mapping | null | undefined, pad: { standard: boolean; axes: number; buttons: number }, button: 1 | 9 = STANDARD_START): number | null {
  if (!pad.standard || pad.buttons <= button || mapping?.menu) return null;
  const channel = pad.axes + button;
  return mapping && controlsByChannel(mapping).has(channel) ? null : channel;
}

export function readRaw(pad: {
  axes: readonly number[];
  buttons: readonly { value: number }[];
}): number[] {
  const { axes, buttons } = pad, n = axes.length, raw = new Array<number>(n + buttons.length);
  for (let i = 0; i < n; i++) raw[i] = axes[i];
  for (let i = 0; i < buttons.length; i++) raw[n + i] = buttons[i].value;
  return raw;
}

export function updateRanges(ranges: Range[], raw: number[]): Range[] {
  return raw.map((v, i) => {
    const r = ranges[i] ?? { min: v, max: v };
    return { min: Math.min(r.min, v), max: Math.max(r.max, v) };
  });
}

/** Find the unassigned channel that moved furthest from rest (at least 30% of its travel). */
export function detectBinding(
  rest: number[], current: number[], ranges: Range[], used: number[], hatsUsed: readonly string[] = [],
): Binding | null {
  // A hat switch pushed one way (not a diagonal): a whole centred axis in one, the way pushed
  // positive. Each of its two axes can be a control of its own: hatsUsed lists the taken ones
  // ("9x", "9y"), and used holds no hat channels.
  for (let channel = 0; channel < current.length; channel++) {
    if (rest[channel] === undefined || !isHatRest(rest[channel])) continue;
    const { x, y } = hatDirection(current[channel]);
    if (used.includes(channel) || (!x && !y)) continue; // taken, or let go
    const free = (['x', 'y'] as const).filter((a) => (a === 'x' ? x : y) && !hatsUsed.includes(channel + a));
    // A diagonal is taken as its free axis when the other is taken; with both free it is
    // unclear which was meant. (Some wheels report up where the browser expects up-left.)
    if (free.length !== 1) continue;
    const hat = free[0];
    return { channel, rest: rest[channel], min: -1, max: 1, sign: (hat === 'x' ? x : y) > 0 ? 1 : -1, hat };
  }
  let best: Binding | null = null;
  let bestMove = 0.3;
  current.forEach((value, channel) => {
    const r = ranges[channel];
    const start = rest[channel];
    if (!r || start === undefined || used.includes(channel) || isHatRest(start) || r.max - r.min < 0.2) return;
    const move = Math.abs(value - start) / (r.max - r.min);
    if (move > bestMove) {
      bestMove = move;
      best = { channel, rest: start, min: r.min, max: r.max, sign: value > start ? 1 : -1 };
    }
  });
  return best;
}

/**
 * While one control is being asked for: what detectBinding sees now, given what it found before.
 * The way first moved is the way that was asked, so moving the same input back and forth keeps
 * its direction. The other axis of the same stick, brought along a little, does not take over.
 * Null: nothing new.
 */
export function followBinding(
  before: Binding | null, rest: number[], current: number[], ranges: Range[], used: number[], hatsUsed: readonly string[] = [],
): Binding | null {
  const now = detectBinding(rest, current, ranges, used, hatsUsed);
  if (!before || !now) return now;
  const move = (c: number) => Math.abs(current[c] - rest[c]) / (ranges[c].max - ranges[c].min);
  const same = now.channel === before.channel && now.hat === before.hat;
  if (!same && (before.hat || now.hat || move(now.channel) > 1.5 * move(before.channel))) return now;
  return before.hat ? before : { ...before, min: ranges[before.channel].min, max: ranges[before.channel].max };
}

/**
 * For assigning a switch or lever: the channel that travelled furthest while the player
 * moved it through all its positions, as a binding (low end = 0). Channels in `used` (the
 * sticks) are skipped, and so is anything that moved less than 30% of a full axis.
 */
export function detectAux(rest: number[], ranges: Range[], used: number[]): Binding | null {
  let best: Binding | null = null;
  let bestTravel = 0.3;
  ranges.forEach((r, channel) => {
    const travel = r.max - r.min;
    if (used.includes(channel) || rest[channel] === undefined || travel <= bestTravel) return;
    bestTravel = travel;
    best = { channel, rest: rest[channel], min: r.min, max: r.max, sign: 1 };
  });
  return best;
}

/**
 * A copy made of plain objects only, safe to store or send. structuredClone cannot copy a
 * mapping that contains a UI framework's reactive proxies (e.g. bindings carried over from
 * an edited mapping); this reads through them.
 */
export function copyMapping(m: Mapping): Mapping {
  const out: Partial<Mapping> = {};
  for (const [name, b] of Object.entries(m) as [keyof Mapping, Binding | undefined][]) {
    if (b) out[name] = copyBinding(b);
  }
  return out;
}

/** The aux bindings of a mapping, to keep when the sticks are calibrated again. */
export function auxOf(m: Partial<Mapping> | null | undefined): Partial<Record<AuxName, Binding>> {
  const out: Partial<Record<AuxName, Binding>> = {};
  for (const name of AUX_NAMES) if (m?.[name]) out[name] = m[name];
  return out;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function copyBinding(b: Binding): Binding {
  const out: Binding = { channel: b.channel, rest: b.rest, min: b.min, max: b.max, sign: b.sign };
  if (b.fromRest) out.fromRest = true;
  if (b.stays) out.stays = true;
  if (b.opposite) out.opposite = copyBinding(b.opposite);
  if (b.hat) out.hat = b.hat;
  if (b.step) out.step = true;
  if (b.easy) out.easy = true;
  if (b.dead) out.dead = b.dead;
  if (b.each) out.each = [...b.each];
  if (b.none !== undefined) out.none = b.none;
  if (b.positions) out.positions = [...b.positions];
  return out;
}

/** One way only, 0..1: how far the input has moved from its rest in its sign's direction. */
export function readOneWay(raw: number[], b: Binding): number {
  const offset = ((raw[b.channel] ?? b.rest) - b.rest) * b.sign;
  const span = b.sign === 1 ? b.max - b.rest : b.rest - b.min;
  return span > 0 ? clamp(offset / span, 0, 1) : 0;
}

/** The same control the other way round: a split one swaps its two inputs. */
export function invertBinding(b: Binding): Binding {
  if (!b.opposite) return { ...b, sign: b.sign === 1 ? -1 : 1 };
  const { opposite, dead, ...positive } = b;
  return dead ? { ...opposite, opposite: positive, dead } : { ...opposite, opposite: positive };
}

/**
 * Keys and d-pads are on or off, nothing between. A press moves each centred control to part
 * of its throw (full roll or pitch would flick the aircraft over at a touch); held, it climbs
 * to DIGITAL_FULL over DIGITAL_RAMP seconds; let go, it is back at centre at once. Pitch stays
 * at its start: climbing to full felt worse than a steady 40 %.
 */
export const DIGITAL_START = { roll: 0.6, pitch: 0.4, yaw: 0.5 } as const;
export const DIGITAL_FULL = { roll: 1, pitch: 0.4, yaw: 1 } as const;
export const DIGITAL_RAMP = 0.5;

type DigitalAxis = keyof typeof DIGITAL_START;

/** The ramp above, per axis: kept by each key or d-pad source between reads. */
export class DigitalSticks {
  /** All of them, on every axis, to the end of the throw: while a lesson shows a part moving, the aircraft still. */
  static whole = false;
  private held: Record<DigitalAxis, { dir: number; t: number }> = {
    roll: { dir: 0, t: 0 }, pitch: { dir: 0, t: 0 }, yaw: { dir: 0, t: 0 },
  };

  /** dir: -1, 0 or 1 (which way it is pushed); dt: seconds since the last read. start: the
   *  share of throw a press gives at first (the player's key rates); held, it climbs to full,
   *  or stays where it starts if that is already more. */
  read(axis: DigitalAxis, dir: number, dt: number, start: number = DIGITAL_START[axis]): number {
    const h = this.held[axis];
    dir = Math.sign(dir);
    if (dir !== h.dir) { h.dir = dir; h.t = 0; } else h.t += dt;
    if (!dir) return 0;
    const full = DigitalSticks.whole ? 1 : Math.max(start, DIGITAL_FULL[axis]);
    return dir * (start + (full - start) * Math.min(1, h.t / DIGITAL_RAMP));
  }
}

/** Whether a centred control is on/off inputs that should ramp like keys: a d-pad, or a split
 *  pair whose two halves are both buttons (raw channels at or past the pad's axes). */
export function rampsLikeKeys(b: Binding | undefined, axes: number): boolean {
  if (!b) return false;
  return !!b.hat || (!!b.opposite && b.channel >= axes && b.opposite.channel >= axes);
}

/** How fast two buttons nudge a smooth lever: its whole travel in 1 / NUDGE_RATE seconds. */
export const NUDGE_RATE = 0.5;

/** Whether a lever is on two buttons that nudge it (both raw channels at or past the axes). */
export function isNudgePair(name: AuxName, b: Binding | undefined, axes: number): boolean {
  return !!b && isNudgeAux(name) && !!b.opposite && b.channel >= axes && b.opposite.channel >= axes;
}

/**
 * A smooth lever (the collective) on two buttons: held, one moves it up and the other down,
 * at NUDGE_RATE of its travel a second; let go, it stays where it is. Kept per controller.
 */
export class LeverNudge {
  private at = new Map<AuxName, number>();
  /** up, down: each button held; dt: seconds since the last read. Starts at the low end. */
  read(name: AuxName, up: boolean, down: boolean, dt: number): number {
    const v = clamp((this.at.get(name) ?? 0) + ((up ? 1 : 0) - (down ? 1 : 0)) * NUDGE_RATE * dt, 0, 1);
    this.at.set(name, v);
    return v;
  }
}

/** What the middle of a stick that springs back means for power: none, half, or as it was left. */
export const POWER_MIDDLES = ['stays', 'off', 'half'] as const;
export type PowerMiddle = typeof POWER_MIDDLES[number];
export const powerMiddle = (b: Binding): PowerMiddle => (b.stays ? 'stays' : b.fromRest ? 'off' : 'half');
export function withMiddle({ fromRest: _, stays: __, ...b }: Binding, middle: PowerMiddle): Binding {
  return middle === 'stays' ? { ...b, stays: true } : middle === 'off' ? { ...b, fromRest: true } : b;
}

/** On two one-way inputs (buttons, triggers) or a d-pad. For power: one way adds, the other takes
 *  away, and it stays when let go (KeptPower), as with the power keys. */
export const isTwoWay = (b: Binding) => !!b.opposite || !!b.hat;

/** Self-centring controls: -1..1 around the captured rest position, or a split pair's
 *  difference, through the binding's dead zone. */
export function readCentred(raw: number[], b: Binding): number {
  if (b.hat) return readHat(raw, b) + 0;
  let v: number;
  if (b.opposite) v = clamp(readOneWay(raw, b) - readOneWay(raw, b.opposite), -1, 1);
  else {
    const offset = (raw[b.channel] ?? b.rest) - b.rest;
    const span = offset >= 0 ? b.max - b.rest : b.rest - b.min;
    v = span > 0 ? clamp((offset / span) * b.sign, -1, 1) : 0;
  }
  return pastDead(v, b) + 0; // + 0 turns -0 into 0
}
/** A value from its centre (-1..1) through the binding's dead zone. */
function pastDead(v: number, b: Binding): number {
  const dead = clamp(b.dead ?? 0, 0, 0.5);
  if (!dead) return v;
  return Math.abs(v) <= dead ? 0 : Math.sign(v) * (Math.abs(v) - dead) / (1 - dead);
}

/** Throttle has no centre: 0 at the low end of travel (or at rest: Binding.fromRest), 1 at the high end. */
export function readThrottle(raw: number[], b: Binding): number {
  if (b.hat) return Math.max(0, readHat(raw, b)); // full while held that way
  if (b.fromRest) return pastDead(readOneWay(raw, b), b);
  if (b.springs) return (readCentred(raw, b) + 1) / 2;
  const span = b.max - b.min;
  if (span <= 0) return 0;
  const t = clamp(((raw[b.channel] ?? b.rest) - b.min) / span, 0, 1);
  return b.sign === 1 ? t : 1 - t;
}

/** Power as the setup shows it. On two buttons or a d-pad, which move it: half, and all or none while
 *  held. In flight KeptPower keeps it. */
export const readPower = (raw: number[], b: Binding): number =>
  (isTwoWay(b) ? (readCentred(raw, b) + 1) / 2 : readThrottle(raw, b));

/** A switch's position: its travel split evenly into positions (0 at the low end), or into
 *  its own positions standing for the switch's (Binding.positions). */
export function readSwitch(raw: number[], b: Binding, positions: number): number {
  const own = b.positions?.length ?? positions;
  const i = Math.round(readThrottle(raw, b) * (own - 1));
  return b.positions ? b.positions[i] : i;
}

/** Switches on buttons that step (Binding.step) or have one per position (Binding.each):
 *  whether each button was down, and where the switch is. For one that goes round (readCycle):
 *  where its input was (at), its place in the round, and whether this read moved it on. */
export type SwitchSteps = Partial<Record<AuxName, { down: boolean; position: number; back?: boolean; held?: boolean[]; moved?: boolean; at?: number; stepped?: boolean }>>;

const pressed = (raw: number[], channel: number) => (raw[channel] ?? 0) > 0.5;
type StepState = NonNullable<SwitchSteps[AuxName]>;

/** One button per position (Binding.each), as a position counted from 0 over total: the last
 *  pressed; without kept state, the one held. */
function readEach(raw: number[], each: number[], total: number, s: StepState | undefined): number {
  if (!s) {
    let last = 0;
    for (let i = 0; i < each.length; i++) if (pressed(raw, each[i])) last = i;
    return Math.min(last, total - 1);
  }
  const held = (s.held ??= []);
  for (let i = 0; i < each.length; i++) {
    const on = pressed(raw, each[i]);
    if (on && !held[i]) s.position = i;
    held[i] = on;
  }
  held.length = each.length;
  return Math.min(s.position, total - 1);
}

/** Buttons for all a switch's positions but one (Binding.none), read as held: the position of
 *  the button pressed, else the one with no button. */
function readEachHeld(raw: number[], each: number[], none: number, total: number): number {
  const i = each.findIndex((ch) => pressed(raw, ch));
  return Math.min(i < 0 ? none : i < none ? i : i + 1, total - 1);
}

/** A stepping switch (Binding.step), as a position counted from 0 over total: round on one
 *  button; up and down on two (with opposite), stopping at the ends. */
function readStep(raw: number[], b: Binding, total: number, s: StepState): number {
  const down = readThrottle(raw, b) > 0.5;
  const back = b.opposite ? readThrottle(raw, b.opposite) > 0.5 : false;
  if (b.opposite) {
    if (down && !s.down) s.position = Math.min(s.position + 1, total - 1);
    if (back && !s.back) s.position = Math.max(s.position - 1, 0);
  } else if (down && !s.down) s.position = (s.position + 1) % total;
  if ((down && !s.down) || (back && !s.back)) s.moved = true;
  s.down = down;
  s.back = back;
  return Math.min(s.position, total - 1);
}

/**
 * A control that goes round (view): its place, one on for each press of a button, or for each
 * change of position of a switch, whichever way it moves. Letting a button go is no step.
 */
function readCycle(raw: number[], b: Binding, total: number, steps: SwitchSteps, name: AuxName): number {
  const hat = !b.hat && isHatRest(b.rest); // a whole hat: any way pressed
  const button = hat || !!b.hat || (b.min === 0 && b.max === 1);
  const at = hat ? Number(!isHatRest(raw[b.channel] ?? b.rest)) : button ? Number(readThrottle(raw, b) > 0.5) : readSwitch(raw, b, total);
  const s = (steps[name] ??= { down: false, position: 0, at }); // where it is when first read is no step
  s.stepped = at !== s.at && (!button || at === 1);
  if (s.stepped) s.position = (s.position + 1) % total;
  s.at = at;
  return s.position;
}

/** A switch a button steps, whose place before the first press is only where it was built to start.
 *  The flight mode counts by its changes alone (FlightSession.assist), so it always reads. */
const saysNothingYet = (name: AuxName, b: Binding | undefined, steps: SwitchSteps) =>
  !!b?.step && name !== 'flightMode' && AUX_CONTROLS[name].kind === 'switch' && !steps[name]?.moved;

/**
 * Controls as flown: a switch on a button that steps it is left out until the button is first pressed, as
 * the keyboard's are. Off and not said differ: with nothing said a drone arms and turns itself over, and a
 * helicopter's governor is the assist level's. The view reads 1 on the read that steps it, else 0, as a
 * press: with several controllers, each one's own place in the round would hide some steps.
 */
export function flownControls(raw: number[], m: Mapping, steps: SwitchSteps): Controls {
  return read(raw, m, steps, true);
}

/** The aircraft was put back at its start: what buttons stepped starts again too. The flight mode stays, and
 *  so does a switch with a button for each position, which a radio may be holding. */
export function resetSteps(steps: SwitchSteps) {
  for (const name of AUX_NAMES) if (name !== 'flightMode' && !steps[name]?.held) delete steps[name];
}

/** The game moves a switch itself (a cold start's parking brake): the button that steps it goes on from there. */
export function setStep(steps: SwitchSteps, m: Mapping, name: AuxName, position: number) {
  if (m[name]?.step) steps[name] = { down: true, back: true, position, moved: true }; // down: a button held now is no press
}

/** steps: kept by the caller between reads, so a stepping switch moves on each press;
 *  without it such a switch reads as held. */
export function readControls(raw: number[], m: Mapping, steps?: SwitchSteps): Controls {
  return read(raw, m, steps, false);
}

/** readControls, or flownControls where flown. Every frame for each controller, so it makes nothing but what it returns. */
function read(raw: number[], m: Mapping, steps: SwitchSteps | undefined, flown: boolean): Controls {
  const controls: Controls = {
    roll: m.roll ? readCentred(raw, m.roll) : 0, // not bound: neutral, for keys or touch to cover
    pitch: m.pitch ? readCentred(raw, m.pitch) : 0,
    yaw: m.yaw ? readCentred(raw, m.yaw) : 0,
    throttle: m.throttle ? readPower(raw, m.throttle) : 0,
  };
  for (const name of AUX_NAMES) {
    const b = m[name];
    if (!b) continue;
    const aux = (controls.aux ??= {}), v = readAux(raw, name, b, steps);
    if (!flown || !steps) aux[name] = v;
    else if (!saysNothingYet(name, b, steps)) aux[name] = name === 'view' ? (steps.view?.stepped ? 1 : 0) : v;
  }
  return controls;
}

function readAux(raw: number[], name: AuxName, b: Binding, steps: SwitchSteps | undefined): number {
  const spec = AUX_CONTROLS[name];
  const lever = spec.kind !== 'switch';
  // A lever stepped by buttons (flaps a notch per press) reads as its notch over the last.
  const notches = lever ? auxSteps(name) : 0;
  if (lever && isCentredAux(name)) return readCentred(raw, b);
  if (lever && !(notches && (b.each || (b.step && steps)))) return readThrottle(raw, b);
  const extra = name === 'flightMode' && b.easy ? 1 : 0; // Easy, before the first position
  const total = (lever ? notches : spec.positions) + extra;
  let position: number;
  if (name === 'view' && steps) return readCycle(raw, b, total, steps, name);
  if (b.each && b.none !== undefined) position = readEachHeld(raw, b.each, b.none, total);
  else if (b.each) position = readEach(raw, b.each, total, steps && (steps[name] ??= { down: false, position: 0 }));
  else if (b.step && steps) position = readStep(raw, b, total, steps[name] ??= { down: readThrottle(raw, b) > 0.5, back: false, position: 0 });
  else return readSwitch(raw, b, (spec as { positions: number }).positions);
  return lever ? position / (notches - 1) : position - extra;
}

/** A self-centring stick rests inside its travel, or one direction is lost. A worn one can rest far
 *  off the middle (an Xbox One pad's at -0.64); a trigger or a pedal rests at its end. */
export function isCentred(b: Binding): boolean {
  if (b.hat) return true;
  const margin = (b.max - b.min) * 0.1;
  return b.rest - b.min > margin && b.max - b.rest > margin;
}

/** The mapping with its sticks centred where they rest now (raw, let go), for one that does not rest in
 *  the middle; power too, on a stick that springs back (powerSprings). One held near an end keeps its centre. */
export function centredHere(raw: number[], m: Mapping, powerSprings = false): Mapping {
  const out = { ...m };
  for (const name of ['roll', 'pitch', 'yaw', ...(powerSprings ? ['throttle'] as const : [])] as const) {
    const b = m[name], rest = b && raw[b.channel];
    if (!b || b.hat || b.opposite || rest === undefined || !isCentred(b)) continue;
    const here = { ...b, rest };
    if (isCentred(here)) out[name] = here;
  }
  return out;
}

/**
 * A stick axis seen moving one way only from a rest near its middle (one control assigned
 * without the full-range sweep): its other half is taken as the mirror of the half seen, so
 * it reads both ways. Anything resting near an end (a trigger, a pedal) is kept as it is.
 */
export function mirrorHalf(b: Binding): Binding {
  if (b.hat || b.opposite || Math.abs(b.rest) > 0.8) return b;
  const reach = Math.max(b.max - b.rest, b.rest - b.min);
  return { ...b, min: Math.max(-1, b.rest - reach), max: Math.min(1, b.rest + reach) };
}
