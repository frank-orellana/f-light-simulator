// A PNG's pixels, worked out in plain code: what a worker of ours can do apart from the page in every browser. Firefox decodes
// on the page whatever a worker asks it to, and gives its own decoder's pixels with their alpha multiplied in, the colour
// of clear ones lost: that colour is mixed into a tree's edges as it gets smaller.

/** rgba: 4 bytes a pixel, the lowest row first, as textures are kept. */
export interface Pixels { width: number; height: number; rgba: Uint8Array<ArrayBuffer> }

/** Takes away a row's filter: each byte was written as its difference from what these before it foretold. above: the row before, without. */
function unfilter(kind: number, row: Uint8Array, above: Uint8Array | undefined, size: number) {
  const many = row.length;
  if (kind === 1) for (let i = size; i < many; i++) row[i] += row[i - size];
  else if (kind === 2) { if (above) for (let i = 0; i < many; i++) row[i] += above[i]; }
  else if (kind === 3) for (let i = 0; i < many; i++) row[i] += ((i < size ? 0 : row[i - size]) + (above ? above[i] : 0)) >> 1;
  else if (kind === 4) {
    for (let i = 0; i < many; i++) {
      const a = i < size ? 0 : row[i - size], b = above ? above[i] : 0, c = i < size || !above ? 0 : above[i - size];
      const toA = Math.abs(b - c), toB = Math.abs(a - c), toC = Math.abs(a + b - 2 * c);
      row[i] += toA <= toB && toA <= toC ? a : toB <= toC ? b : c;
    }
  } else if (kind) throw new Error(`PNG: filter ${kind}`);
}

/** Of 8 bits a colour, with alpha or without, not interlaced; it throws on any other. */
export async function decodePng(file: ArrayBuffer): Promise<Pixels> {
  const view = new DataView(file), parts: Uint8Array<ArrayBuffer>[] = [];
  if (file.byteLength < 33 || view.getUint32(0) !== 0x89504e47) throw new Error('not a PNG');
  const width = view.getUint32(16), height = view.getUint32(20), bits = view.getUint8(24), colours = view.getUint8(25);
  if (bits !== 8 || (colours !== 2 && colours !== 6) || view.getUint8(28)) throw new Error(`PNG: ${bits} bits, colours ${colours}, or interlaced`);
  for (let at = 8; at + 8 <= file.byteLength; at += 12 + view.getUint32(at)) {
    if (view.getUint32(at + 4) === 0x49444154) parts.push(new Uint8Array(file, at + 8, view.getUint32(at))); // IDAT
  }
  const packed = new Blob(parts).stream().pipeThrough(new DecompressionStream('deflate'));
  const raw = new Uint8Array(await new Response(packed).arrayBuffer());
  const size = colours === 6 ? 4 : 3, wide = width * size;
  if (raw.length !== height * (wide + 1)) throw new Error('PNG: cut off');
  const rgba = new Uint8Array(4 * width * height);
  let above: Uint8Array | undefined;
  for (let y = 0; y < height; y++) {
    const from = y * (wide + 1), row = raw.subarray(from + 1, from + 1 + wide), to = 4 * width * (height - 1 - y);
    unfilter(raw[from], row, above, size);
    if (size === 4) rgba.set(row, to);
    else opaque(row, rgba, to);
    above = row;
  }
  return { width, height, rgba };
}

function opaque(row: Uint8Array, rgba: Uint8Array, to: number) {
  for (let i = 0, o = to; i < row.length; i += 3, o += 4) {
    rgba[o] = row[i];
    rgba[o + 1] = row[i + 1];
    rgba[o + 2] = row[i + 2];
    rgba[o + 3] = 255;
  }
}
