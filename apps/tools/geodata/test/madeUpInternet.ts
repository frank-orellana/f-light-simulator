// For buildPlaceOut.test.ts: every download answers at once, a grey photo, ground at sea level and a road bridge through each map tile.
// MADE_UP_ANSWER, '503 some.server': what that server answers instead.
import sharp from 'sharp';
import { madeUpPlanet, planetSite } from './madeUpPlanet.ts';

process.env.F_LIGHT_PLANETS = ''; // not this computer's own

const flat = (r: number, g: number, b: number) => sharp({ create: { width: 256, height: 256, channels: 3, background: { r, g, b } } });
const photo = new Uint8Array(await flat(120, 120, 120).jpeg().toBuffer()), ground = new Uint8Array(await flat(128, 0, 0).png().toBuffer());
// A vector tile: one line from north to south, a primary road's bridge (as cleanPhoto.test.ts writes them).
const varint = (v: number): number[] => (v > 127 ? [v & 127 | 128, ...varint(v >>> 7)] : [v]);
const field = (n: number, bytes: number[]) => [...varint(n << 3 | 2), ...varint(bytes.length), ...bytes];
const text = (s: string) => [...Buffer.from(s)];
const words = ['class', 'primary', 'brunnel', 'bridge'];
const line = [1 << 3 | 1, 4096, 0, 1 << 3 | 2, 0, 8192].flatMap(varint);
const map = new Uint8Array(field(3, [
  ...field(1, text('transportation')), ...field(2, [...field(2, [0, 1, 2, 3]), 3 << 3, 2, ...field(4, line)]),
  ...words.flatMap((w) => field(3, text(w))), ...words.flatMap((w) => field(4, field(1, text(w)))),
]));

// The pauses between downloads are for a real server.
const { setTimeout } = globalThis;
globalThis.setTimeout = ((run: () => void) => setTimeout(run, 0)) as typeof globalThis.setTimeout;

const [status, server] = process.env.MADE_UP_ANSWER?.split(' ') ?? [];

const planet = { '20270103_080001_pt': madeUpPlanet([{ tile: 0, run: 4 ** 15, data: map }]) }; // the same tile everywhere

globalThis.fetch = (async (address: string | URL, how?: RequestInit) => {
  const url = String(address);
  if (server && url.includes(server)) return new Response(null, { status: Number(status) });
  const part = planetSite(planet, url, how);
  if (part) return part;
  if (url.includes('terrarium')) return new Response(ground);
  if (url.includes('list-type=2')) return new Response('<ListBucketResult></ListBucketResult>');
  if (/\/\d+\/\d+\/\d+|bbox/i.test(url)) return new Response(photo);
  return new Response(null, { status: 404 });
}) as typeof fetch;
