<script setup lang="ts">
// The guided calibration (docs/design/source/Guided.dc.html): one instruction per screen,
// for every controller type. Is this your controller (type, stick mode, or copy or load a
// setup), full range, rest, then each stick control, the actions on switches and buttons (the ones
// it already has are kept), and a last check where switches react and sticks can be inverted.
// Steps move on by themselves; a click or tap anywhere stops that until the next step.
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import type { AircraftCategory } from '@f-light/core/aircraft';
import { assistFromSwitch } from '@f-light/core/assist';
import { AUX_GROUPS, inputsTaken, inputUser } from '@f-light/core/auxGroups';
import {
  AUX_CONTROLS, AUX_NAMES, auxOf, auxSteps as positionsOf, CONTROL_NAMES, copyMapping, DEFAULT_STICK_MODE, invertBinding, isCentredAux,
  POWER_MIDDLES, powerMiddle, readCentred, readControls, readPower, remapMode, STICK_MODES, withMiddle,
  type AuxName, type Binding, type ControlName, type Controls, type Mapping, type PowerMiddle, type StickMode, type SwitchSteps,
} from '@f-light/core/input';
import type { GamepadPart } from '@f-light/core/controllers/gamepadParts';
import type { HotasChannel } from '@f-light/core/controllers/hotasParts';
import type { SwitchProPart } from '@f-light/core/controllers/switchProParts';
import type { PocketChannel } from '@f-light/core/controllers/pocketParts';
import type { EmaxE8Channel } from '@f-light/core/controllers/emaxE8Parts';
import type { JoyConParts } from './xboxParts';
import { asFlown, CONTROLLER_TYPES, powerSpringsBack, readControllerFile, type ControllerProfile, type ControllerType } from '@f-light/core/profile';
import { VIEWS } from '../render/views';
import { t } from '../i18n';
import { askWave } from './askWave';
import { raw } from './live';
import { assignPrompt, auxValue } from './auxValue';
import { inputLabel, inUseText } from './inputLabel';
import AuxDemo from './AuxDemo.vue';
import ControlDemo from './ControlDemo.vue';
import Dropdown from './Dropdown.vue';
import Live from './Live.vue';
import ControllerArt from './ControllerArt.vue';
import PadDrawing from './PadDrawing.vue';
import HotasDrawing from './HotasDrawing.vue';
import JoyConDrawing from './JoyConDrawing.vue';
import SwitchProDrawing from './SwitchProDrawing.vue';
import PocketDrawing from './PocketDrawing.vue';
import EmaxE8Drawing from './EmaxE8Drawing.vue';
import SetupSticks from './SetupSticks.vue';
import { useAuxAssign, withOtherButton } from './useAuxAssign';
import { AUTO_NEXT, useCalibration } from './useCalibration';
import { vWindow } from './windows';

const props = defineProps<{
  type: ControllerType; mode: StickMode; name: string; axes: number;
  /** Its setup so far, in that mode: the switches and buttons are kept, and what a stick's middle means. */
  mapping: Mapping;
  /** Opened from the controller setup, which it goes back to. */
  fromSetup: boolean;
  /** The flown aircraft's kind: arm is asked for drones only, more actions by kind. */
  category: AircraftCategory;
  /** The player's other calibrated controllers, to copy a setup from. */
  others: { key: string; label: string; profile: ControllerProfile }[];
  /** Every connected controller and this one's index: with more than one, another can be picked. */
  devices: { index: number; name: string; ready: boolean }[]; deviceIndex: number;
  /** An Xbox-style controller's parts by raw channel: it is drawn as one. */
  xboxParts: ReadonlyMap<number, GamepadPart> | null;
  /** A T.Flight HOTAS One's parts by raw channel (ControllerDialog), to draw it. */
  hotasParts: ReadonlyMap<number, HotasChannel> | null;
  /** Nintendo Joy-Con kind and parts by raw channel (ControllerDialog), to draw it. */
  joyconParts: JoyConParts | null;
  /** Nintendo Switch Pro Controller parts by raw channel (ControllerDialog), to draw it. */
  switchProParts: ReadonlyMap<number, SwitchProPart> | null;
  /** RadioMaster Pocket parts by raw channel (ControllerDialog), to draw it. */
  pocketParts: ReadonlyMap<number, PocketChannel> | null;
  /** Emax E8 parts by raw channel (ControllerDialog), to draw it. */
  emaxE8Parts: ReadonlyMap<number, EmaxE8Channel> | null;
}>();
/** done: the whole setup, the sticks found and the switches (a skipped one is left out). pick: set up that
 *  connected controller instead. */
const emit = defineEmits<{
  done: [mapping: Mapping, type: ControllerType, mode: StickMode]; exit: []; pick: [index: number];
}>();

/** The actions the more step offers first, by aircraft kind; the rest behind See more. */
const EXTRAS: Record<AircraftCategory, AuxName[]> = {
  drone: ['flightMode', 'arm', 'view', 'reset', 'fastForward'],
  airplane: ['flightMode', 'flaps', 'gear', 'brake', 'view', 'reset', 'fastForward'],
  helicopter: ['flightMode', 'collective', 'throttleHold', 'governor', 'view', 'reset', 'fastForward'],
};
type Step = 'found' | 'range' | 'rest' | ControlName | 'more' | 'done';
const steps: Step[] = ['found', 'range', 'rest', ...CONTROL_NAMES, 'more', 'done'];
/** Seconds the rest position is read before moving on by itself. */
const REST_SECONDS = 2;
/** Seconds the list of actions shows before moving on, with nothing touched: time to read it. */
const MORE_SECONDS = 10;

const type = ref(props.type);
const mode = ref(props.mode);
/** Only radios and gamepads have two sticks; other types fly in the pilot's mode as it is. */
const asksMode = computed(() => type.value === 'radio' || type.value === 'gamepad');

const phase = ref<'found' | 'calib' | 'more' | 'done'>('found');
const sticks = shallowRef<Mapping | null>(null);
const auxFound = shallowRef<Partial<Record<AuxName, Binding>>>(auxOf(copyMapping(props.mapping)));

/** A gamepad stick that springs back, picked for power: its middle is half power, none, or leaves it as it is. */
const springy = (name: ControlName, b: Binding) => name === 'throttle' && powerSpringsBack(b, type.value);
const calibration = useCalibration(raw, () => props.axes, (m) => {
  sticks.value = m;
  // An action kept from before on an input that now flies: the stick control has it.
  auxFound.value = Object.fromEntries(Object.entries(auxFound.value).filter(([name, b]) => !inputUser(name as AuxName, b, m)));
  phase.value = 'more';
});
const { step: calStep, current, candidate, half, oneWay, found, swept, countdown } = calibration;
watch(raw, calibration.update);
/** A stick's middle: no power, or half as it is found (it can be changed in the setup later). */
const setMiddle = (to: PowerMiddle) => { if (candidate.value) calibration.change(withMiddle(candidate.value, to)); };

/** The action being given a second button, which steps it back (flaps up beside flaps down). */
const steppingBack = ref<AuxName | null>(null);
const aux = useAuxAssign(raw, (name) => {
  const taken = inputsTaken(name, { ...sticks.value, ...auxFound.value });
  const own = steppingBack.value === name ? auxFound.value[name] : undefined;
  if (own && !own.hat) taken.channels.push(own.channel);
  return taken;
}, () => props.axes, (name, b) => {
  const first = steppingBack.value === name ? auxFound.value[name] : undefined;
  steppingBack.value = null;
  auxFound.value = { ...auxFound.value, [name]: first ? withOtherButton(first, b, true) : b };
});
/** The stick moved last may still be on its way back: the rest read before says where to. */
const startAux = (name: AuxName) => aux.start(name, false, calibration.resting());
const auxCandidate = aux.candidate;
const auxHalf = aux.half;
const auxAssigning = aux.assigning;
const step = computed<Step>(() => {
  if (phase.value !== 'calib') return phase.value;
  return calStep.value === 1 ? 'range' : calStep.value === 2 ? 'rest' : current.value;
});
const index = computed(() => steps.indexOf(step.value));
/** The stick control asked for now, if any. */
const stickStep = computed(() => (phase.value === 'calib' && calStep.value >= 3 ? current.value : null));

// Moving on by itself: the rest after a few seconds, the actions after more, and the first step once the
// controller moves (the player is holding it). A click or tap stops it for this step: they are reading,
// or choosing something here.
const stopped = calibration.stopped;
let timer: ReturnType<typeof setTimeout> | undefined;
const moveOnIn = (seconds: number) => { timer = setTimeout(() => next(), seconds * 1000); };
const foundBase = [...raw.value];
const foundMoving = ref(false);
watch(step, (now) => {
  clearTimeout(timer);
  stopped.value = foundMoving.value = false;
  if (now === 'rest') moveOnIn(REST_SECONDS);
  if (now === 'more') moveOnIn(MORE_SECONDS);
});
watch(raw, (now) => {
  if (phase.value !== 'found' || stopped.value || foundMoving.value) return;
  if (!now.some((v, i) => Math.abs(v - (foundBase[i] ?? v)) > 0.3)) return;
  foundMoving.value = true;
  moveOnIn(AUTO_NEXT);
});
function stay() {
  stopped.value = true;
  clearTimeout(timer);
}

// Copy another controller's setup, or load a file: then on to the last check.
const load = ref<'none' | 'copy'>('none');
const loaded = shallowRef<Mapping | null>(null);
const loadError = ref('');
const copyKey = ref('');
function openLoad() {
  stay();
  load.value = 'copy';
  loadError.value = '';
}
function useProfile(p: ControllerProfile) {
  if (!p.mapping) { loadError.value = t.importInvalid; return; }
  loaded.value = remapMode(copyMapping(p.mapping), p.mode ?? DEFAULT_STICK_MODE, mode.value);
  type.value = p.type;
  load.value = 'none';
}
function useCopy() {
  const other = props.others.find((o) => o.key === copyKey.value);
  if (other) useProfile(other.profile);
}
const fileInput = ref<HTMLInputElement>();
/** Load a file: straight to the browser's file dialog. */
function openFile() {
  stay();
  loadError.value = '';
  fileInput.value?.click();
}
async function useFile(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = ''; // the same file can be picked again
  if (!file) return;
  const imported = readControllerFile(await file.text(), file.name);
  if (imported) useProfile(imported.controller);
  else loadError.value = t.importInvalid;
}

// Other ways for a control the controller may lack: chips that change the instruction. The
// detection takes any of them (an axis, a hat, or two buttons one after the other).
type Alt = 'stickX' | 'shoulder' | 'twist' | 'buttons' | 'hat' | 'pedals' | 'paddles' | 'slider' | 'lever';
const ALTS: Partial<Record<ControlName, Partial<Record<ControllerType, Alt[]>>>> = {
  yaw: { gamepad: ['stickX', 'shoulder'], flightstick: ['twist', 'buttons', 'hat'], yoke: ['hat', 'buttons'], wheel: ['pedals', 'paddles'] },
  throttle: { flightstick: ['slider', 'buttons'], yoke: ['lever', 'buttons'] },
};
const altPicked = ref<Partial<Record<ControlName, number>>>({});
const alts = computed(() => (stickStep.value ? ALTS[stickStep.value]?.[type.value] ?? [] : []));
const alt = computed(() => (stickStep.value ? alts.value[altPicked.value[stickStep.value] ?? 0] : undefined));
function pickAlt(i: number) {
  if (!stickStep.value) return;
  altPicked.value = { ...altPicked.value, [stickStep.value]: i };
  candidate.value = half.value = null;
}

const title = computed(() => {
  const s = step.value;
  if (s === 'found' || s === 'range' || s === 'rest' || s === 'more' || s === 'done') return t.guided[s].title;
  return t.guided.steps[s].title;
});
const text = computed(() => {
  const s = step.value;
  if (s === 'found') return t.guided.found.text(props.name);
  if (s === 'range' || s === 'rest' || s === 'more' || s === 'done') return t.guided[s].text;
  const a = alt.value;
  if (a === 'buttons' || a === 'shoulder' || a === 'paddles') return t.guided.altText.buttons;
  if (a === 'hat') return t.guided.altText.hat;
  return t.guided.steps[s].text;
});
const usual = computed(() => {
  const choice = (t.guided.usualBy[type.value] as Partial<Record<string, string>>)[step.value];
  return choice ? t.guided.usual(choice) : '';
});

/** The binding being found now: a split pair's two halves together once both are shown. */
const preview = computed<Binding | null>(() =>
  (half.value && candidate.value ? { ...half.value, opposite: candidate.value } : candidate.value));
/** Power found on a gamepad stick that springs back: its middle can be changed. */
const springs = computed(() => !!stickStep.value && !!preview.value && !oneWay.value && springy(stickStep.value, preview.value));
// What they had picked for it before stays picked.
watch(springs, (now) => { if (now && props.mapping.throttle) setMiddle(powerMiddle(props.mapping.throttle)); });

/** The input just moved is another control's: which one, as it is not taken from it. */
const inUse = computed(() => {
  const name = stickStep.value ?? auxAssigning.value;
  const moved = stickStep.value ? calibration.busy.value : aux.busy.value;
  if (!name || !moved) return '';
  return inUseText(name, moved, { ...(sticks.value ?? found.value), ...auxFound.value }, props.axes, t.guided.inUse);
});
const status = computed(() => {
  const s = step.value;
  if (s === 'rest') return t.guided.readingRest;
  if (s === 'found') return foundMoving.value && !stopped.value && !loaded.value ? t.guided.movingOn : '';
  if (s === 'range') return swept.value ? t.guided.swept : '';
  if (stickStep.value) {
    const c = candidate.value;
    if (springs.value) return t.guided.springsBack(inputLabel(preview.value!, props.axes));
    if (c) return oneWay.value ? t.guided.oneWay(inputLabel(c, props.axes)) : `${t.guided.got(inputLabel(preview.value!, props.axes))}. ${t.guided.looksOk}`;
    return half.value ? t.guided.otherWay(inputLabel(half.value, props.axes)) : inUse.value ? '' : t.guided.waiting;
  }
  return '';
});
const got = computed(() => !!stickStep.value && !!candidate.value);
const autoFound = computed(() => step.value === 'found' && foundMoving.value);
/** Seconds this step runs for before it moves on, where a clock alone says so. */
const runs = computed(() => (step.value === 'rest' ? REST_SECONDS : step.value === 'more' ? MORE_SECONDS : autoFound.value ? AUTO_NEXT : 0));
const counting = computed(() => !stopped.value && (runs.value > 0 || (step.value === 'range' && swept.value) || got.value));

/** The way the asked control moves now: 1 the way asked first, -1 the other way of one on two
 *  inputs, 0 once found. */
const askedWay = computed(() => (!stickStep.value || candidate.value ? 0 : half.value ? -1 : 1));
/** A gamepad's sticks rest in their middle, power's too; other types leave power at its lowest. */
const powerRest = computed(() => (type.value === 'gamepad' ? 0.5 : 0));

// The virtual sticks: what is found so far, live; the asked control goes its way until found.
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const shown = computed<Controls>(() => {
  const r = raw.value; // read every frame: also the clock for the waves
  const now = reducedMotion ? 0 : performance.now() / 1000;
  const c: Controls = { roll: 0, pitch: 0, yaw: 0, throttle: powerRest.value };
  if (step.value === 'range') {
    const w = now * 2;
    return { roll: Math.cos(w), pitch: -Math.sin(w + 2), yaw: Math.cos(w + 2), throttle: (Math.sin(w) + 1) / 2 };
  }
  const bound = asFlown(sticks.value ?? found.value, type.value);
  const finding = stickStep.value && preview.value ? asFlown({ [stickStep.value]: preview.value }, type.value) : {};
  for (const name of CONTROL_NAMES) {
    const b = bound[name] ?? finding[name];
    if (b) c[name] = name === 'throttle' ? readPower(r, b) : readCentred(r, b);
    else if (name !== stickStep.value) continue;
    else if (name === 'throttle') c[name] = powerRest.value + askWave() * (1 - powerRest.value);
    else c[name] = askWave() * askedWay.value;
  }
  return c;
});
const setControls = computed(() => {
  if (step.value === 'range' || step.value === 'rest') return Object.fromEntries(CONTROL_NAMES.map((n) => [n, true]));
  const bound = sticks.value ?? found.value;
  return Object.fromEntries(CONTROL_NAMES.map((n) => [n, !!bound[n] || n === stickStep.value]));
});

// More actions: each added by moving it, as the switches are.
const ALL_GROUP = { drone: 'drones', airplane: 'airplanes', helicopter: 'helicopter' } as const;
const allActions = ref(false);
const actions = computed<AuxName[]>(() => {
  const first = EXTRAS[props.category];
  if (!allActions.value) return first;
  const all: AuxName[] = [...AUX_GROUPS[ALL_GROUP[props.category]], ...AUX_GROUPS.all, ...AUX_GROUPS.simulator];
  return [...first, ...all.filter((n) => !first.includes(n))];
});
/** Kept from the setup so far, or added now. The ones added elsewhere show too, though not among the first. */
const extras = computed(() => [...actions.value, ...AUX_NAMES.filter((n) => auxFound.value[n] && !actions.value.includes(n))].map((n) => ({
  name: n, busy: auxAssigning.value === n, added: !!auxFound.value[n],
  // On one button that goes round its positions: another can step it back.
  canStepBack: positionsOf(n) > 2 && !!auxFound.value[n]?.step && !auxFound.value[n]?.opposite,
})));
function stepBack(name: AuxName) {
  steppingBack.value = name;
  startAux(name);
}
function toggleExtra(name: AuxName) {
  steppingBack.value = null;
  if (auxAssigning.value === name) { aux.cancel(); return; }
  if (auxFound.value[name]) {
    const { [name]: _, ...kept } = auxFound.value;
    auxFound.value = kept;
    return;
  }
  startAux(name);
}
/** The picture of an action: live once added, and going the way asked while it is. */
const liveSteps: SwitchSteps = {};
const auxLive = computed(() => readControls(raw.value, auxFound.value, liveSteps).aux ?? {});
function auxNow(name: AuxName) {
  if (auxAssigning.value !== name) return auxLive.value[name];
  const way = auxHalf.value ? -1 : 1;
  const b = auxCandidate.value, now = raw.value; // read every frame: also the clock for the wave
  if (b) return (readControls(now, { [name]: b }).aux?.[name] ?? 0) * way;
  return isCentredAux(name) ? askWave() * way : 0;
}
function extraNote(x: { name: AuxName; busy: boolean; added: boolean }) {
  if (x.busy) {
    if (inUse.value) return inUse.value;
    if (auxCandidate.value) return t.guided.got(inputLabel(auxCandidate.value, props.axes));
    if (auxHalf.value) return t.guided.otherWay(inputLabel(auxHalf.value, props.axes));
    if (steppingBack.value) return t.guided.more.pressBack;
    if (isCentredAux(x.name)) return assignPrompt(x.name);
    const choice = (t.guided.usualBy[type.value] as Partial<Record<string, string>>)[x.name];
    return choice ? `${t.guided.more.pressNow} ${t.guided.usual(choice)}` : t.guided.more.pressNow;
  }
  const b = auxFound.value[x.name];
  if (b) return inputLabel(b, props.axes);
  return x.name === 'flightMode' || x.name === 'arm' ? t.guided.more.about[x.name] : t.guided.more.notSet;
}

// The last check: each control and what it reads; Invert for the sticks, switches react live.
const final = computed<Mapping | null>(() => (sticks.value ? { ...sticks.value, ...auxFound.value } : null));
const checkSteps: SwitchSteps = {};
const doneControls = computed(() => (final.value ? readControls(raw.value, asFlown(final.value, type.value), checkSteps) : null));
const inverted = ref<Partial<Record<ControlName, boolean>>>({});
function invert(name: ControlName) {
  const b = sticks.value?.[name];
  if (!sticks.value || !b) return;
  sticks.value = { ...sticks.value, [name]: invertBinding(b) };
  inverted.value = { ...inverted.value, [name]: !inverted.value[name] };
}
interface State { name: string; on: boolean }
/** A switch's positions as the player names them, the one it is in lit. */
function states(name: AuxName, v: number | undefined): State[] {
  const spec = AUX_CONTROLS[name];
  if (name === 'flightMode') return [0, 1, 2].map((i) => ({ name: t.assists[assistFromSwitch(i, 'trainer')].name, on: v === i }));
  if (name === 'arm') return [{ name: t.guided.armOff, on: v !== 1 }, { name: t.guided.armOn, on: v === 1 }];
  if (name === 'view') return VIEWS.map((view, i) => ({ name: t.views[view], on: v === i })); // each press moves on
  if ('press' in spec) return [{ name: t.guided.pressed, on: v === 1 }];
  return [{ name: auxValue(name, v), on: !!v }];
}
function switchInput(name: AuxName, b: Binding | undefined) {
  if (!b) return t.guided.notSetLater;
  const input = inputLabel(b, props.axes);
  if (name === 'flightMode') return t.guided.withNote(input, b.step ? t.guided.eachPress : t.guided.flipIt);
  if (name === 'arm') return t.guided.withNote(input, t.guided.motorsStill);
  return input;
}
const doneRows = computed(() => {
  const m = final.value;
  const live = doneControls.value;
  if (!m || !live) return [];
  const rows = CONTROL_NAMES.map((n) => ({
    key: n as string, name: t.controls[n], input: m[n] ? inputLabel(m[n]!, props.axes) : t.guided.usingKeys,
    stick: m[n] ? n : null, aux: null as AuxName | null, inverted: !!inverted.value[n], states: [] as State[], lit: false,
  }));
  for (const n of new Set<AuxName>(['flightMode', ...(props.category === 'drone' ? ['arm'] as const : []), ...AUX_NAMES.filter((a) => m[a])])) {
    const st = m[n] ? states(n, live.aux?.[n]) : [];
    rows.push({
      key: n, name: t.auxControls[n], input: switchInput(n, m[n]), stick: null, aux: m[n] ? n : null, inverted: false,
      states: st, lit: n !== 'flightMode' && st.some((s) => s.on && s.name !== t.guided.armOff),
    });
  }
  return rows;
});

const waiting = computed(() => {
  if (phase.value === 'calib') return calStep.value >= 3 && !candidate.value;
  return false;
});
const nextLabel = computed(() => {
  if (step.value === 'done') return props.fromSetup ? t.save : t.guided.saveAndFly;
  if (step.value === 'found') return loaded.value ? t.guided.load.check : t.guided.looksRight;
  if (got.value && stickStep.value && !oneWay.value) return t.guided.looksRight;
  if (step.value === 'more' && !actions.value.some((n) => auxFound.value[n])) return t.guided.skip;
  return t.guided.next;
});

function next() {
  if (phase.value === 'found') {
    if (loaded.value) {
      const m = loaded.value;
      sticks.value = Object.fromEntries(CONTROL_NAMES.filter((n) => m[n]).map((n) => [n, m[n]]));
      auxFound.value = auxOf(m);
      phase.value = 'done';
    } else { phase.value = 'calib'; calibration.start(); }
  } else if (phase.value === 'calib') calibration.next();
  else if (phase.value === 'more') { if (auxHalf.value) aux.done(); aux.cancel(); phase.value = 'done'; }
  else if (final.value) emit('done', final.value, type.value, mode.value);
}
/** No such stick control. */
const skip = () => { if (stickStep.value) calibration.skip(); };
const retry = () => { candidate.value = null; };
function back() {
  if (phase.value === 'found') exit();
  else if (phase.value === 'calib') {
    if (!calibration.back()) { calibration.cancel(); phase.value = 'found'; }
  } else if (phase.value === 'more') { aux.cancel(); sticks.value = null; inverted.value = {}; phase.value = 'calib'; calibration.reopen(); }
  else if (loaded.value) { sticks.value = null; auxFound.value = auxOf(copyMapping(props.mapping)); inverted.value = {}; phase.value = 'found'; }
  else phase.value = 'more';
}
/** What was found here forgotten, from the first step: the switches as they were. */
function startOver() {
  calibration.cancel();
  aux.cancel();
  sticks.value = loaded.value = null;
  auxFound.value = auxOf(copyMapping(props.mapping));
  inverted.value = {};
  altPicked.value = {};
  phase.value = 'found';
}

// Exit: once the sticks are done, save or discard; before that it just leaves.
const leaving = ref(false);
function exit() {
  if (final.value) leaving.value = true;
  else leave();
}
function leave() {
  calibration.cancel();
  aux.cancel();
  emit('exit');
}
function saveAndLeave() {
  if (final.value) emit('done', final.value, type.value, mode.value);
}

const onKey = (e: KeyboardEvent) => {
  if (e.key !== 'Escape') return;
  e.stopImmediatePropagation();
  if (leaving.value) leaving.value = false;
  else exit();
};
onMounted(() => addEventListener('keydown', onKey, true));
onBeforeUnmount(() => {
  removeEventListener('keydown', onKey, true);
  clearTimeout(timer);
  calibration.cancel();
});
const deviceOptions = computed(() => props.devices.map((d) => ({ value: d.index, text: d.ready ? d.name : t.controllerNotSetUp(d.name) })));
const typeOptions = computed(() => CONTROLLER_TYPES.map((k) => ({ value: k, text: t.controllerTypes[k] })));
const modeOptions = computed(() => STICK_MODES.map((m) => ({ value: m, text: t.stickModeName(m) })));
const copyOptions = computed(() => [
  { value: '', text: t.chooseController, disabled: true }, ...props.others.map((o) => ({ value: o.key, text: o.label })),
]);
</script>

<template>
  <div class="gc" role="dialog" v-window="{ checks: true, moved: stay }" :aria-label="t.guided.title" @pointerdown.capture="stay">
    <div class="app">
      <header class="hd">
        <div class="prog" role="img" :aria-label="t.guided.progress(index + 1, steps.length)">
          <i v-for="(s, i) in steps" :key="s" :class="{ past: i < index, now: i === index }" />
        </div>
        <button @click="exit">{{ t.guided.exit }}</button>
      </header>

      <main class="main">
        <div class="say">
          <h1>{{ title }}</h1>
          <p>{{ text }}</p>
          <p v-if="usual" class="usual" :class="{ over: got }">{{ usual }}</p>
          <div v-if="alts.length" class="alts" role="group" :aria-label="t.guided.otherWays">
            <button
              v-for="(a, i) in alts" :key="a" :class="{ on: alt === a }" :aria-pressed="alt === a"
              @click="pickAlt(i)"
            >{{ t.guided.alts[a] }}</button>
          </div>
        </div>

        <div class="stage">
          <div class="art" :class="{ done: step === 'done' }">
            <div v-if="step === 'found'" class="card">
              <label v-if="devices.length > 1" class="line">{{ t.controller }}
                <Dropdown
                  :value="deviceIndex" :options="deviceOptions" :aria-label="t.controllerPick" @focus="stay"
                  @change="emit('pick', $event)"
                />
              </label>
              <label class="line">{{ t.guided.type }}
                <Dropdown :value="type" :options="typeOptions" @focus="stay" @change="type = $event" />
              </label>
              <label v-if="asksMode" class="line">{{ t.guided.stickMode }}
                <Dropdown :value="mode" :options="modeOptions" @focus="stay" @change="mode = $event" />
                <span class="muted does">{{ t.stickModes[mode] }}</span>
              </label>
              <div class="line load">
                <span v-if="loaded" class="got">{{ t.guided.load.loaded }}</span>
                <span v-else-if="load === 'none'" class="muted">{{ t.guided.load.ask }}
                  <button v-if="others.length" class="lnk" @click="openLoad">{{ t.guided.load.copy }}</button>
                  <button class="lnk" @click="openFile">{{ t.guided.load.file }}</button>
                </span>
                <div v-else class="row">
                  <Dropdown :value="copyKey" :options="copyOptions" :aria-label="t.guided.load.copy" @change="copyKey = $event" />
                  <button :disabled="!copyKey" @click="useCopy">{{ t.guided.load.use }}</button>
                  <button @click="load = 'none'">{{ t.cancel }}</button>
                </div>
                <span v-if="loadError" class="warn">{{ loadError }}</span>
                <input ref="fileInput" type="file" accept=".json,application/json" hidden @change="useFile">
              </div>
            </div>

            <Live v-if="phase === 'calib'">
              <div class="viz">
                <PadDrawing v-if="xboxParts && type === 'gamepad'" :parts="xboxParts" :mapping="{}" :asked="{ mode, controls: shown, hot: stickStep, all: step === 'range' }" />
                <HotasDrawing v-else-if="hotasParts && type === 'flightstick'" :parts="hotasParts" :mapping="{}" :asked="{ controls: shown, hot: stickStep, all: step === 'range' }" />
                <JoyConDrawing v-else-if="joyconParts && type === 'gamepad'" :kind="joyconParts.kind" :parts="joyconParts.parts" :mapping="{}" :asked="{ mode, controls: shown, hot: stickStep, all: step === 'range' }" />
                <SwitchProDrawing v-else-if="switchProParts && type === 'gamepad'" :parts="switchProParts" :mapping="{}" :asked="{ mode, controls: shown, hot: stickStep, all: step === 'range' }" />
                <PocketDrawing v-else-if="pocketParts && type === 'radio'" :parts="pocketParts" :mapping="{}" :asked="{ mode, controls: shown, hot: stickStep, all: step === 'range' }" />
                <EmaxE8Drawing v-else-if="emaxE8Parts && type === 'radio'" :parts="emaxE8Parts" :mapping="{}" :asked="{ mode, controls: shown, hot: stickStep, all: step === 'range' }" />
                <ControllerArt v-else :type="type" :mode="mode" :controls="shown" :hot="stickStep" :all="step === 'range'" />
                <ControlDemo v-if="stickStep" class="plane" :name="stickStep" :value="shown[stickStep]" />
              </div>
              <SetupSticks :mode="mode" :controls="shown" :set="setControls" :hot="stickStep" :way="askedWay" />
            </Live>

            <div v-if="step === 'more'" class="card">
              <div v-for="x in extras" :key="x.name" class="line">
                <Live v-if="x.busy || x.added"><AuxDemo :name="x.name" :value="auxNow(x.name)" :asking="!x.busy ? undefined : auxHalf ? -1 : 1" :found="!!auxCandidate" :other-found="!!auxHalf" /></Live>
                <span class="grow"><b>{{ t.auxControls[x.name] }}</b><br>
                  <span :class="x.busy ? 'warn' : x.added ? 'got' : 'muted'">{{ extraNote(x) }}</span>
                </span>
                <button v-if="x.canStepBack && !x.busy" @click="stepBack(x.name)">{{ t.guided.more.addBack }}</button>
                <button @click="toggleExtra(x.name)">
                  {{ x.busy ? t.cancel : x.added ? t.guided.more.remove : t.guided.more.add }}
                </button>
              </div>
              <div v-if="!allActions" class="line"><button class="lnk" @click="allActions = true">{{ t.guided.more.all }}</button></div>
            </div>

            <Live v-if="step === 'done'"><template v-if="doneControls">
              <SetupSticks class="small" :mode="mode" :controls="doneControls" :set="setControls" />
              <div class="card check">
                <div v-for="r in doneRows" :key="r.key" class="line" :class="{ lit: r.lit }">
                  <ControlDemo v-if="r.stick" :name="r.stick" :value="doneControls[r.stick]" />
                  <AuxDemo v-else-if="r.aux" :name="r.aux" :value="doneControls.aux?.[r.aux]" />
                  <span class="grow"><b>{{ r.name }}</b><br><span class="muted">{{ r.input }}</span></span>
                  <button v-if="r.stick" :aria-pressed="r.inverted" @click="invert(r.stick)">
                    {{ r.inverted ? t.guided.inverted : t.guided.invert }}
                  </button>
                  <div v-else-if="r.states.length" class="seg" role="status">
                    <span v-for="s in r.states" :key="s.name" :class="{ on: s.on }">{{ s.name }}</span>
                  </div>
                </div>
              </div>
            </template></Live>
          </div>
        </div>

        <div class="status" role="status">
          <span v-if="status" :class="{ got }">{{ status }}</span>
          <span v-if="inUse && phase !== 'more'" class="warn">{{ inUse }}</span>
          <div v-if="counting" class="auto">
            <div class="count">
              <span v-if="runs" class="run" :style="{ animationDuration: `${runs}s` }" />
              <span v-else :style="{ width: `${((AUTO_NEXT - countdown) / (AUTO_NEXT - 1)) * 100}%` }" />
            </div>
            <button class="stay" :aria-label="t.guided.stay" :title="t.guided.stay" @click="stay">✕</button>
          </div>
          <div v-if="springs" class="alts" role="group" :aria-label="t.guided.middleTitle">
            <span>{{ t.guided.middleTitle }}</span>
            <button v-for="m in POWER_MIDDLES" :key="m" :class="{ on: candidate && powerMiddle(candidate) === m }" :aria-pressed="!!candidate && powerMiddle(candidate) === m" @click="setMiddle(m)">{{ t.guided.middle[m] }}</button>
            <span v-if="candidate" class="note">{{ t.guided.middleNotes[powerMiddle(candidate)] }}</span>
          </div>
          <div v-if="stickStep" class="links">
            <button v-if="got && !oneWay" class="lnk" @click="calibration.flip">{{ t.guided.wrongWay }}</button>
            <button v-if="got" class="lnk" @click="retry">{{ t.guided.tryAgain }}</button>
            <button class="lnk" @click="skip">{{ t.guided.useKeys }}</button>
          </div>
          <span v-if="stickStep" class="note">{{ t.guided.skipNote }}</span>
        </div>
      </main>

      <footer class="ft">
        <button v-if="step !== 'found'" @click="back">‹ {{ t.back }}</button>
        <button v-if="index >= 1" class="lnk" @click="startOver">{{ t.guided.startOver }}</button>
        <span class="gap" />
        <button class="primary" :disabled="waiting" @click="next">{{ nextLabel }}</button>
      </footer>
    </div>

    <div v-if="leaving" class="veil">
      <div class="dlg" role="dialog" v-window aria-labelledby="guided-leave">
        <h2 id="guided-leave">{{ t.guided.leaving.title }}</h2>
        <button class="primary" @click="saveAndLeave">{{ t.guided.leaving.save }}</button>
        <button @click="leave">{{ t.guided.leaving.discard }}</button>
        <button @click="leaving = false">{{ t.guided.leaving.stay }}</button>
      </div>
    </div>
  </div>
</template>

<style scoped src="./fingers.css"></style>
<style scoped>
.gc {
  position: fixed; inset: 0; z-index: 20; container-type: size; overflow: hidden;
  background: radial-gradient(ellipse at 50% 45%, #1b2c3d, #0d141c 70%); color: #eef3f7;
  font: 16px/1.35 system-ui, sans-serif;
}
.app {
  height: 100%; display: flex; flex-direction: column; max-width: 1100px; margin: 0 auto;
  padding: max(12px, env(safe-area-inset-top)) max(20px, env(safe-area-inset-right)) max(12px, env(safe-area-inset-bottom)) max(20px, env(safe-area-inset-left));
  box-sizing: border-box; gap: 8px;
}
button, select {
  font: inherit; color: #eef3f7; background: #17222e; border: 1px solid #2c3d4e; border-radius: 10px;
  min-height: 44px; padding: 0 18px; cursor: pointer; min-width: 0;
}
button:disabled { color: #6d7f90; cursor: default; }
button:focus-visible, select:focus-visible { outline: 3px solid #6fd0ff; outline-offset: 2px; }
.lnk { min-height: 32px; padding: 0 4px; background: transparent; border: none; color: #a9bac9; text-decoration: underline; font-size: 14px; font-weight: 400; }
.load .lnk { color: #6fd0ff; font-size: 13px; padding: 0 6px; }
.primary { background: #ff8a3d; border-color: #ff8a3d; color: #1a0d02; font-weight: 600; }
.primary:disabled { background: #17222e; border-color: #17222e; }
.hd, .ft { display: flex; align-items: center; gap: 12px; }
.gap { flex: 1; }
.prog { flex: 1; display: flex; gap: 4px; }
.prog i { flex: 1; height: 6px; border-radius: 3px; background: #2c3d4e; }
.prog i.past { background: #3ecf8e; }
.prog i.now { background: #ff8a3d; }
.main { flex: 1; min-height: 0; display: flex; flex-direction: column; align-items: center; gap: 8px; text-align: center; }
.say { display: flex; flex-direction: column; gap: 6px; align-items: center; }
h1 { margin: 0; font-size: 36px; line-height: 1.05; }
h2 { margin: 0; font-size: 22px; }
p { margin: 0; color: #c2d0dc; max-width: 560px; }
.usual, .got { color: #8be3a1; }
.warn { color: #ff8a3d; }
.muted { color: #a9bac9; }
.alts { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; justify-content: center; }
.alts button { min-height: 34px; font-size: 13px; padding: 0 12px; border-radius: 999px; }
.alts .on { background: #eef3f7; border-color: #eef3f7; color: #0d141c; }
.stage { container-type: size; flex: 1; min-height: 0; align-self: stretch; }
.art { height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3cqh; --pad: min(36cqw, 36cqh, 190px); }
.viz { display: flex; align-items: center; justify-content: center; gap: 4cqw; }
.plane { width: min(20cqw, 22cqh, 110px); height: auto; }
.whole { height: 100%; }
.small { --pad: min(24cqw, 30cqh, 140px); }
.card { display: flex; flex-direction: column; gap: 8px; width: min(100%, 420px); max-height: 100%; overflow: auto; text-align: left; }
.art.done .card { flex: 0 1 auto; min-height: 0; }
.line { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 8px 12px; border-radius: 10px; background: #17222e; border: 1px solid transparent; }
.line:has(.does) { flex-wrap: wrap; }
.does { flex: 1 1 100%; font-size: 13px; }
.line.lit { border-color: #3ecf8e; }
.load { flex-direction: column; align-items: stretch; background: transparent; border: 1px dashed #2c3d4e; gap: 6px; font-size: 13px; }
.load .row { display: flex; gap: 8px; align-items: center; }
.load .row select { flex: 1; }
.load .row button, .load .row select { min-height: 36px; padding: 0 12px; }
.grow { flex: 1; }
.seg { display: flex; gap: 2px; padding: 2px; border-radius: 8px; border: 1px solid #2c3d4e; font-size: 12px; flex: none; }
.seg span { padding: 3px 8px; border-radius: 6px; color: #a9bac9; }
.seg .on { background: #3ecf8e; color: #06130d; }
.status { min-height: 44px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 5px; font-weight: 600; color: #a9bac9; }
.links { display: flex; gap: 14px; justify-content: center; }
.note { font-weight: 400; font-size: 12px; color: #8aa0b3; max-width: 520px; line-height: 1.3; }
.auto { display: flex; align-items: center; gap: 6px; }
.stay { min-height: 28px; width: 28px; padding: 0; border-radius: 50%; font-size: 13px; color: #a9bac9; }
.count { width: 180px; height: 4px; border-radius: 2px; background: #243444; overflow: hidden; }
.count span { display: block; height: 100%; background: #3ecf8e; transition: width 1s linear; }
.count .run { width: 100%; animation: run 2s linear; }
@keyframes run { from { width: 0; } }
.veil { position: absolute; inset: 0; background: #05090db3; display: flex; padding: 10px; box-sizing: border-box; overflow: auto; }
.dlg {
  margin: auto; width: 100%; max-width: 360px; box-sizing: border-box; display: grid; gap: 10px; padding: 16px;
  background: #111b25; border: 1px solid #2c3d4e; border-radius: 14px;
}
/* Wide screens: the last check in two columns, so it fits without scrolling. */
@container (min-width: 760px) {
  .art.done .card.check { display: grid; grid-template-columns: 1fr 1fr; align-content: start; width: min(100%, 860px); }
}
@container (orientation: landscape) and (max-height: 430px) {
  .gc { font-size: 13px; }
  .app { padding-top: 6px; padding-bottom: 6px; gap: 4px; }
  button, select { min-height: 32px; padding: 0 12px; }
  .main { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr); grid-template-rows: minmax(0, 1fr) auto; column-gap: 14px; }
  .say { grid-column: 1; grid-row: 1; justify-content: center; }
  .status { grid-column: 1; grid-row: 2; min-height: 30px; }
  .stage { grid-column: 2; grid-row: 1 / 3; }
  h1 { font-size: 24px; }
  .art { --pad: min(30cqw, 30cqh, 120px); --art: 24cqh; }
  .note, .usual.over { display: none; } /* once found, what was found needs the room */
}
@container (orientation: portrait) and (max-width: 420px) {
  .gc { font-size: 14px; }
  h1 { font-size: 28px; }
  button, select { min-height: 38px; padding: 0 12px; }
  .art { --pad: min(32cqw, 30cqh, 120px); --art: 26cqh; }
  .note { font-size: 11px; }
}
@media (prefers-reduced-motion: reduce) { .count span, .count .run { transition: none; animation: none; } }
</style>
