// Building records in the dev screen: who and where, sources from the app, new models from a
// connected controller or from telemetry.
import { describeController } from '@f-light/core/controllerInfo';
import {
  DB_LIMITS, inputsOf, slug, today, type BrowserMapping, type ChannelFact, type ConnectionKind, type ControllerDb, type ControllerLayout, type ControllerModel,
  type InputAction, type KnownInput, type MappingFor, type Source, type Tested,
} from '@f-light/core/controllers/db';
import { mapInto, newId } from '@f-light/core/controllers/edit';
import { anyBrowserMapping, sameBrowsers } from '@f-light/core/controllers/layouts';
import { freeId } from '@f-light/core/controllers/merge';
import { sdlName, SDL_SOURCE } from '@f-light/core/controllers/sdlNames';
import { systemFromSummary, type SystemInfo } from '@f-light/core/controllers/system';
import type { InputName } from '@f-light/core/input';
import { AUX_NAMES } from '@f-light/core/input';
import type { ControllerType } from '@f-light/core/profile';
import { t } from './i18n';
import type { LivePad } from './livePads';
import type { Seen } from './api';

/** The server stamps who edited and when; these are placeholders it replaces. */
const stamp = { editedBy: 'owner' as const, updatedAt: 0 };

export const appSource = (note: string): Source => ({ kind: 'app', at: today(), note });
export const ownerSource = (note?: string): Source => ({ kind: 'owner', at: today(), ...(note && { note }) });

/** "Tested" as the owner, here and now. */
export const testedHere = (sys: SystemInfo): Tested => ({
  by: 'owner', browser: `${sys.browser}${sys.version ? ` ${sys.version}` : ''}`, os: sys.os, platform: sys.platform, at: today(),
});

/** Tested here, by who said so on the capture and recording screens. */
export function testedByMe(sys: SystemInfo): Tested {
  const by = localStorage.getItem('controllerDb.testedBy')?.trim().slice(0, DB_LIMITS.text);
  return { ...testedHere(sys), ...(by && { by }) };
}

type Counts = Pick<LivePad, 'standard' | 'axes' | 'buttons'>;
/** A mapping for any browser that reads the controller with these counts. */
export const whenAny = ({ standard, axes, buttons }: Counts): MappingFor => ({ standard, axes, buttons });
/** A mapping for this browser's engine, OS and platform alone. */
export const whenHere = (pad: Counts, sys: SystemInfo): MappingFor =>
  ({ browser: sys.engine === 'other' ? sys.browser : sys.engine, os: sys.os, platform: sys.platform, ...whenAny(pad) });

/** The names a connected or seen device goes by, for its layout. */
export const namesOf = (pad: { key: string; id?: string; ids?: string[] }): string[] =>
  [...new Set([pad.key, ...(pad.id ? [pad.id] : []), ...(pad.ids ?? [])].map((x) => x.slice(0, DB_LIMITS.text)))].slice(0, 20);
/** A layout that goes by these names too, or null when it does already. */
export function withNames(l: ControllerLayout, names: readonly string[]): ControllerLayout | null {
  const all = [...new Set([...l.names, ...names])];
  return all.length > l.names.length ? { ...l, names: all } : null;
}

export function newModel(name: string, type: ControllerType, maker: string | undefined, source: Source): ControllerModel {
  return { id: newId(name), name: name.slice(0, 200), ...(maker && { maker }), type, status: 'guessed', sources: [source], ...stamp };
}

export function newLayout(modelId: string, kind: ConnectionKind, via: string | undefined, names: string[], source: Source): ControllerLayout {
  const id = `${modelId}/${slug(via ? `${kind}-${via}` : kind)}`;
  return { id, modelId, kind, ...(via && { via: via.slice(0, 200) }), names, status: 'guessed', sources: [source], ...stamp };
}

/** An empty mapping of a layout, its id said by what it is for ("pocket/usb/gecko-android-web"). */
export function newMapping(db: Pick<ControllerDb, 'mappings'>, layoutId: string, when: MappingFor, source: Source): BrowserMapping {
  const id = `${layoutId}/${slug([when.browser, when.os, when.platform].filter(Boolean).join('-') || 'any')}`;
  return { id: freeId(id, new Set(db.mappings.map((m) => m.id))), layoutId, when, channels: [], status: 'guessed', sources: [source], ...stamp };
}

/** The mapping with these facts put in. Once one of them is tested, so is the mapping, unless it is
 *  in the game already. */
export function withFacts(db: Pick<ControllerDb, 'mappings'>, mapping: BrowserMapping, facts: readonly ChannelFact[]): BrowserMapping {
  const next = facts.reduce((m, f) => mapInto(db, m, f), mapping);
  const tested = facts.find((f) => f.status === 'tested')?.tested;
  return tested && next.status !== 'shipped' ? { ...next, status: 'tested', tested } : next;
}

/** Another mapping's channels as a start for one, all guessed. Buttons are numbered after the axes, so
 *  they move along when the two have another number of axes. */
export function copiedChannels(channels: readonly ChannelFact[], from: MappingFor, to: MappingFor, note: Source): ChannelFact[] {
  const shift = (c: number) => (from.axes !== undefined && to.axes !== undefined && c >= from.axes ? c - from.axes + to.axes : c);
  return channels.filter((c) => from.axes === undefined || to.axes === undefined || c.channel >= from.axes || c.channel < to.axes)
    .map((c) => ({ ...c, channel: shift(c.channel), status: 'guessed', tested: undefined, sources: [...c.sources, note].slice(-20) }));
}

const STICKS: InputName[] = ['roll', 'pitch', 'yaw'];

/** The saved setup to start from: one with a mapping, that says its axis count (without it a
 *  button reads as an axis), then the one most players saved, then the fullest. */
function bestSetup(row: Seen) {
  const size = (s: Seen['saved'][number]) => Object.keys(s.layout ?? {}).length;
  return row.saved.filter(size).sort((a, b) => Number(b.axes !== undefined) - Number(a.axes !== undefined)
    || b.installs - a.installs || size(b) - size(a))[0] ?? row.saved[0];
}
/** Whether there is a mapping to start from. */
export const hasMapping = (row: Seen) => row.saved.some((s) => Object.keys(s.layout ?? {}).length > 0);

/** What the setup started from was saved with. */
const telemetryCounts = (row: Seen): MappingFor => {
  const { standard, axes, buttons } = bestSetup(row) ?? {};
  return { ...(standard !== undefined && { standard }), ...(axes !== undefined && { axes }), ...(buttons !== undefined && { buttons }) };
};
const telemetrySource = (row: Seen) => {
  const browser = bestSetup(row)?.browser;
  return appSource(`telemetry: ${row.installs} installs, key ${row.key}${browser ? `, ${browser}` : ''}`);
};
type Saved = NonNullable<Seen['saved'][number]['layout']>[string];
const telemetryFact = (input: string, b: Saved, src: Source): ChannelFact =>
  ({ input, channel: b.channel, ...(b.hat && { hat: b.hat }), ...(b.sign === -1 && { sign: -1 as const }), status: 'guessed', sources: [src] });

/**
 * A mapping from telemetry for a layout of a controller already known: each action players set up, on
 * the input that has it, all guessed. For any browser when the layout has no such mapping yet, else for
 * the browser it was saved in, which may number its channels differently. Null when the layout has one
 * for that browser. Actions no input has are left to the page's suggestions.
 */
export function telemetryMapping(db: ControllerDb, layout: ControllerLayout, row: Seen): BrowserMapping | null {
  const src = telemetrySource(row);
  const any = anyBrowserMapping(db, layout.id);
  const when: MappingFor = { ...(any && systemFromSummary(bestSetup(row)?.browser)), ...telemetryCounts(row) };
  if (db.mappings.some((m) => m.layoutId === layout.id && sameBrowsers(m.when, when))) return null;
  let mapping = newMapping(db, layout.id, when, src);
  const inputs = inputsOf(db, layout.modelId);
  const taken = new Set<string>();
  for (const [action, b] of Object.entries(bestSetup(row)?.layout ?? {})) {
    const input = inputs.find((i) => i.actions.some((a) => a.name === action));
    const at = `${b.channel}${b.hat ?? ''}`;
    if (!input || taken.has(at) || mapping.channels.some((c) => c.input === input.id && c.hat === b.hat)) continue;
    taken.add(at);
    mapping = mapInto(db, mapping, telemetryFact(input.id, b, src));
  }
  return mapping;
}

/** A new controller's sticks, to record it from nothing (RecordPanel.vue): what its type usually has,
 *  with their usual actions (Mode 2). None for a yoke or a wheel: those are captured. */
export function starterInputs(model: ControllerModel): KnownInput[] {
  const names = t.controllerDb.ux.record.starters;
  const src = ownerSource('recorded: the usual sticks');
  const make = (label: string, actions: InputName[], more: Partial<KnownInput>, order: number): KnownInput => ({
    id: `${model.id}/${slug(label)}`, modelId: model.id, label, kind: 'stick', selfCentring: true, order,
    actions: actions.map((name) => ({ name, status: 'guessed', sources: [src] })), status: 'guessed', sources: [src], ...stamp, ...more,
  });
  const power: InputName[] = ['throttle', 'collective'];
  if (model.type === 'radio' || model.type === 'gamepad') {
    return [
      make(names.leftX, ['yaw'], { stick: 'left', axis: 'x' }, 1),
      make(names.leftY, power, { stick: 'left', axis: 'y', selfCentring: model.type === 'gamepad' }, 2),
      make(names.rightX, ['roll'], { stick: 'right', axis: 'x' }, 3),
      make(names.rightY, ['pitch'], { stick: 'right', axis: 'y' }, 4),
    ];
  }
  if (model.type !== 'flightstick') return [];
  return [
    make(names.stickX, ['roll'], { stick: 'right', axis: 'x' }, 1),
    make(names.stickY, ['pitch'], { stick: 'right', axis: 'y' }, 2),
    make(names.twist, ['yaw'], {}, 3),
    make(names.throttle, power, { kind: 'slider', selfCentring: undefined }, 4),
  ];
}

const GENERIC = new Set(['controller', 'gamepad', 'joystick', 'wireless', 'virtual']);
/** Known controllers whose maker or name shows up in what a device calls itself. */
export function similarModels(db: ControllerDb, ids: readonly string[]): ControllerModel[] {
  const said = ids.join(' ').toLowerCase();
  const score = (m: ControllerModel) => new Set(`${m.maker ?? ''} ${m.name}`.toLowerCase().split(/[^a-z0-9]+/)
    .filter((w) => w.length > 3 && !GENERIC.has(w) && said.includes(w))).size;
  return db.models.map((m) => ({ m, n: score(m) })).filter((x) => x.n).sort((a, b) => b.n - a.n).map((x) => x.m);
}

/**
 * A first model from telemetry: one input per channel players set up, named by its channel,
 * with the action they gave it, all guessed, for any browser. The owner renames and confirms them.
 */
export function fromTelemetry(row: Seen, kind: ConnectionKind, via: string | undefined) {
  const setup = bestSetup(row);
  const type = (setup?.controllerType ?? row.detectedType ?? 'gamepad') as ControllerType;
  const said = row.ids[0]?.replace(/\s*\(.*\)\s*$/, '').trim();
  // When the browser's name says nothing ("USB Gamepad"), SDL's community list may name the model.
  const info = row.ids[0] ? describeController({ id: row.ids[0], index: 0, mapping: '', axes: 0, buttons: 0 }) : undefined;
  const sdl = !said || (info?.name === null && !info.relay) ? sdlName(row.key) : undefined;
  const name = sdl ?? (said || row.key);
  const src = telemetrySource(row);
  const model = newModel(name, type, undefined, src);
  if (sdl) model.sources.push({ kind: 'web', url: SDL_SOURCE.url, title: 'SDL_GameControllerDB', at: SDL_SOURCE.at, note: `name for ${row.key}` });
  const layout = newLayout(model.id, kind, via, namesOf(row), src);
  const axes = setup?.axes ?? 0;
  const inputs: KnownInput[] = [];
  const channels: ChannelFact[] = [];
  // A hat's two ways are two inputs: one input's actions could not say which way each is.
  const places = new Map<string, { b: Saved; actions: InputName[] }>();
  for (const [action, b] of Object.entries(setup?.layout ?? {})) {
    const at = `${b.channel}${b.hat ?? ''}`;
    places.set(at, { b: places.get(at)?.b ?? b, actions: [...(places.get(at)?.actions ?? []), action as InputName] });
  }
  [...places.values()].sort((x, y) => x.b.channel - y.b.channel || (x.b.hat ?? '').localeCompare(y.b.hat ?? '')).forEach(({ b, actions }, order) => {
    const onButton = setup?.axes !== undefined && b.channel >= axes;
    const label = onButton ? `Button ${b.channel - axes + 1}` : `Axis ${b.channel + 1}${b.hat ? ` (${b.hat})` : ''}`;
    const kindOf = onButton ? 'button' : b.hat ? 'hat' : actions.some((a) => STICKS.includes(a)) ? 'stick'
      : actions.some((a) => (AUX_NAMES as string[]).includes(a)) ? 'switch' : 'trigger';
    const id = `${model.id}/${slug(label)}`;
    inputs.push({
      id, modelId: model.id, label, kind: kindOf, order,
      actions: actions.map((name) => ({ name, status: 'guessed', sources: [src] })),
      status: 'guessed', sources: [src], ...stamp,
    });
    channels.push(telemetryFact(id, b, src));
  });
  const mapping = { ...newMapping({ mappings: [] }, layout.id, telemetryCounts(row), src), channels };
  return { model, layout, inputs, mapping };
}

/** An input with an action added; one it has already for the same control (the other way) is replaced. */
export function withAction(i: KnownInput, picked: Pick<InputAction, 'name' | 'way'>): KnownInput {
  const action: InputAction = { ...picked, status: 'guessed', sources: [ownerSource()] };
  const had = i.actions.some((a) => a.name === picked.name);
  return { ...i, actions: had ? i.actions.map((a) => (a.name === picked.name ? action : a)) : [...i.actions, action] };
}
