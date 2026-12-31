// The server's long work, in processes of their own (laneWork.ts), so that it answers everyone meanwhile: tiles made
// when a game asks for them, and maps given to players. A lane starts when there is work for it, does several things
// at once as far as they wait for the network, ends after a while without, and ends with the server.
import { spawn, type ChildProcess } from 'node:child_process';
import { join } from 'node:path';
import type { Change } from './laneWork.ts';
import { ROOT } from './paths.ts';
import type { PlayerRelease, PlayerState } from './place/playerRelease.ts';
import type { DynamicTileKind } from './place/onDemandTiles.ts';
import { tileName, type TileKey } from './place/simCore.ts';
import type { StoreId } from './place/stores.ts';
import { httpErr } from './tiles.ts';

/** A lane without work ends after this long, ms: until then it keeps the ground and the walls it has read. */
const IDLE = 5 * 60_000;

export type Work = { tile: TileKey; kind: DynamicTileKind } | { change: Change; store: StoreId; slug: string };
/** What a lane answers; code: the HTTP status of its refusal. */
export type Answer = { id: number; result: unknown } | { id: number; code: number; error: string };

interface Asked { done: (result: unknown) => void; fail: (e: Error) => void }
interface Lane { proc: ChildProcess; asked: Map<number, Asked>; idle?: NodeJS.Timeout }
let ids = 0;

/** At most so many processes of the program; each new work goes to the one with the least. */
export function lanes(most: number, program = join(ROOT, 'src', 'laneWork.ts')) {
  const all = new Set<Lane>();
  const start = () => {
    const proc = spawn(process.execPath, [program], { cwd: ROOT, stdio: ['ignore', 'inherit', 'inherit', 'ipc'], serialization: 'advanced', windowsHide: true });
    const lane: Lane = { proc, asked: new Map() };
    proc.on('message', (answer: Answer) => {
      const asked = lane.asked.get(answer.id);
      lane.asked.delete(answer.id);
      if (!lane.asked.size) lane.idle = setTimeout(() => { all.delete(lane); proc.disconnect(); }, IDLE).unref();
      if ('error' in answer) asked?.fail(httpErr(answer.code, answer.error)); else asked?.done(answer.result);
    });
    const gone = () => {
      all.delete(lane);
      clearTimeout(lane.idle);
      for (const { fail } of lane.asked.values()) fail(httpErr(500, 'The process that did this stopped: try again.'));
      lane.asked.clear();
    };
    proc.on('error', gone);
    proc.on('exit', gone);
    // The server is what keeps running, not its lanes.
    proc.unref();
    proc.channel?.unref();
    all.add(lane);
    return lane;
  };
  return (work: Work) => new Promise<unknown>((done, fail) => {
    const least = [...all].reduce<Lane | undefined>((a, b) => (a && a.asked.size <= b.asked.size ? a : b), undefined);
    const lane = least && (!least.asked.size || all.size >= most) ? least : start(), id = ++ids;
    clearTimeout(lane.idle);
    lane.asked.set(id, { done, fail });
    lane.proc.send({ id, work }, (e) => { if (e && lane.asked.delete(id)) fail(e); });
  });
}

/** Each may take a processor core. A city tile takes a minute or two at a stretch, so those have a lane to themselves. */
const forTiles = lanes(2), forCities = lanes(1), forPlayers = lanes(1);

const making = new Map<string, Promise<Buffer | null>>();
/** A tile as getOrBakeWorldTile gives it (onDemandTiles.ts), made in a lane; asked for twice, it is made once. */
export function tileFromLane(kind: DynamicTileKind, tile: TileKey): Promise<Buffer | null> {
  const key = `${kind}/${tileName(tile)}`;
  let one = making.get(key);
  if (!one) {
    one = ((kind === 'city' ? forCities : forTiles)({ kind, tile }) as Promise<Buffer | null>).finally(() => making.delete(key));
    making.set(key, one);
  }
  return one;
}

/** Changes what a store gives players (playerRelease.ts); all in one lane, which makes one change after another. */
export const changeForPlayers = (change: Change, store: StoreId, slug: string) => forPlayers({ change, store, slug }) as Promise<PlayerRelease | PlayerState>;
