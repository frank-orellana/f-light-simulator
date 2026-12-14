// Building records in the dev screen: who and where, sources from the app, new models from a
// connected controller or from telemetry.
import { slug, today, type ControllerModel, type Connection, type ConnectionKind, type KnownInput, type KnownLayout, type Source, type Tested, type ChannelFact } from '@f-light/core/controllers/db';
import { newId } from '@f-light/core/controllers/edit';
import type { SystemInfo } from '@f-light/core/controllers/system';
import type { InputName } from '@f-light/core/input';
import { AUX_NAMES } from '@f-light/core/input';
import type { ControllerType } from '@f-light/core/profile';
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

/** What a layout made here must match: the model, this browser's engine, OS, platform and counts. */
export const matchHere = (pad: Pick<LivePad, 'key' | 'id' | 'standard' | 'axes' | 'buttons'>, sys: SystemInfo): KnownLayout['match'] => ({
  key: pad.key, ids: [pad.id.slice(0, 200)], standard: pad.standard, axes: pad.axes, buttons: pad.buttons,
  browser: sys.engine === 'other' ? sys.browser : sys.engine, os: sys.os, platform: sys.platform,
});

export const layoutIdHere = (connectionId: string, sys: SystemInfo) =>
  `${connectionId}/${slug(`${sys.engine === 'other' ? sys.browser : sys.engine}-${sys.os}-${sys.platform}`)}`;

export function newModel(name: string, type: ControllerType, maker: string | undefined, source: Source): ControllerModel {
  return { id: newId(name), name: name.slice(0, 200), ...(maker && { maker }), type, status: 'guessed', sources: [source], ...stamp };
}

export function newConnection(modelId: string, kind: ConnectionKind, via: string | undefined, source: Source): Connection {
  const id = `${modelId}/${slug(via ? `${kind}-${via}` : kind)}`;
  return { id, modelId, kind, ...(via && { via: via.slice(0, 200) }), status: 'guessed', sources: [source], ...stamp };
}

export function newLayout(connectionId: string, match: KnownLayout['match'], id: string, source: Source): KnownLayout {
  return { id, connectionId, match, channels: [], status: 'guessed', sources: [source], ...stamp };
}

const STICKS: InputName[] = ['roll', 'pitch', 'yaw'];

/**
 * A first model from telemetry: one input per channel players set up, named by its channel,
 * with the action they gave it, all guessed. The owner renames and confirms them.
 */
export function fromTelemetry(row: Seen, kind: ConnectionKind, via: string | undefined) {
  const setup = [...row.saved].sort((a, b) => b.installs - a.installs)[0];
  const type = (setup?.controllerType ?? row.detectedType ?? 'gamepad') as ControllerType;
  const name = row.ids[0]?.replace(/\s*\(.*\)\s*$/, '').trim() || row.key;
  const src = appSource(`telemetry: ${row.installs} installs, key ${row.key}`);
  const model = newModel(name, type, undefined, src);
  const connection = newConnection(model.id, kind, via, src);
  const axes = setup?.axes ?? 0;
  const inputs: KnownInput[] = [];
  const channels: ChannelFact[] = [];
  const byChannel = new Map<number, InputName[]>();
  for (const [action, b] of Object.entries(setup?.layout ?? {})) byChannel.set(b.channel, [...(byChannel.get(b.channel) ?? []), action as InputName]);
  [...byChannel.keys()].sort((a, b) => a - b).forEach((channel, order) => {
    const actions = byChannel.get(channel)!;
    const onButton = setup?.axes !== undefined && channel >= axes;
    const label = onButton ? `Button ${channel - axes + 1}` : `Axis ${channel + 1}`;
    const kindOf = onButton ? 'button' : actions.some((a) => STICKS.includes(a)) ? 'stick'
      : actions.some((a) => (AUX_NAMES as string[]).includes(a)) ? 'switch' : 'trigger';
    const id = `${model.id}/${slug(label)}`;
    inputs.push({
      id, modelId: model.id, label, kind: kindOf, order,
      actions: actions.map((name) => ({ name, status: 'guessed', sources: [src] })),
      status: 'guessed', sources: [src], ...stamp,
    });
    channels.push({ input: id, channel, status: 'guessed', sources: [src] });
  });
  const match: KnownLayout['match'] = {
    key: row.key, ...(row.ids.length && { ids: row.ids.slice(0, 20).map((x) => x.slice(0, 200)) }),
    ...(setup?.standard !== undefined && { standard: setup.standard }),
    ...(setup?.axes !== undefined && { axes: setup.axes }), ...(setup?.buttons !== undefined && { buttons: setup.buttons }),
  };
  const layout = newLayout(connection.id, match, `${connection.id}/telemetry`, src);
  layout.channels = channels;
  return { model, connection, inputs, layout };
}
