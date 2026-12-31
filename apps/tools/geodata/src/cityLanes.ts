// What the commands on city tiles share (cityTiles.ts, checkBridges.ts): which tiles are round a place, and work on them in several processes.
import { spawn, spawnSync } from 'node:child_process';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { findAirportByCode } from './ourairports.ts';
import { ROOT } from './paths.ts';
import { placeLocation } from './place/settings.ts';
import { cityOf, WORLD_BUILDING_ZOOM, worldBuildingTilesAround, type TileKey } from './place/simCore.ts';

/** The tiles with a city of its own model within some km of an airport, a place or a point (lat,lon). */
export async function cityTilesRound(where: string, km: number, db: DatabaseSync): Promise<TileKey[]> {
  const point = /^(-?[\d.]+),(-?[\d.]+)$/.exec(where);
  const origin = point ? { lat: +point[1], lon: +point[2] } : placeLocation(where)?.origin ?? await findAirportByCode(where.toUpperCase(), db);
  if (!origin) throw new Error(`${where}: not a place here, nor an airport`);
  return worldBuildingTilesAround({ lat: origin.lat, lon: origin.lon, elevation: 0 }, 0, 0, km * 1000, WORLD_BUILDING_ZOOM).filter((t) => cityOf(t));
}

/** In a lane: does each tile that it is sent, one at a time. */
export function lane<T>(work: (tile: TileKey) => Promise<T>) {
  process.on('message', (tile: TileKey) => { work(tile).then((done) => process.send!({ done }), (err: unknown) => { console.error(err); process.send!({}); }); });
}

/** Has every tile done in so many processes of a program, which answer with lane(). The tiles that failed. */
export async function inLanes<T>(program: string, count: number, tiles: readonly TileKey[], got: (done: T, tile: TileKey) => void): Promise<TileKey[]> {
  const left = [...tiles], failed: TileKey[] = [];
  await Promise.all(Array.from({ length: Math.min(count, left.length) }, () => new Promise<void>((ended) => {
    const proc = spawn(process.execPath, [program], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'], serialization: 'advanced', windowsHide: true });
    let busy: TileKey | undefined;
    const next = () => { busy = left.shift(); if (busy) proc.send(busy); else proc.disconnect(); };
    proc.on('message', (answer: { done?: T }) => { if (answer.done === undefined) failed.push(busy!); else got(answer.done, busy!); next(); });
    proc.on('exit', () => { if (busy) failed.push(busy); ended(); });
    next();
  })));
  return [...failed, ...left];
}

/** Looks under the bridges round a place that was just built. What is wrong comes from a source and is no reason to be without the map: it only says so. */
export const warnOfBridges = (places: string, ...args: string[]) => { spawnSync(process.execPath, [join(ROOT, 'src', 'checkBridges.ts'), ...args], { stdio: 'inherit', windowsHide: true, env: { ...process.env, F_LIGHT_PLACES: places } }); };
