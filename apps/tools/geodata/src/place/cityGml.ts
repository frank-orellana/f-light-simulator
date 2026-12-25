// Reads the buildings of a CityGML 2.0 file (LoD2) out of its zip, piece by piece: unpacked they are hundreds of MB.
import earcut from 'earcut';
import { Unzip, UnzipInflate } from 'fflate';

export interface GmlBuilding {
  id: string;
  /** Its text values by name: its own, and before them its surfaces'. */
  values: Record<string, string>;
  /** Triangles, 9 numbers each, as in the file: its closed solid where it has one, else its surfaces. */
  triangles: number[][];
}

export function gmlBuildings(zip: Uint8Array): GmlBuilding[] {
  const found: GmlBuilding[] = [], decoder = new TextDecoder(), END = '</bldg:Building>';
  let text = '';
  const unzip = new Unzip((file) => {
    if (!file.name.endsWith('.gml')) return;
    file.ondata = (error, bytes, last) => {
      if (error) throw error;
      text += decoder.decode(bytes, { stream: !last });
      let from = 0;
      for (let to; (to = text.indexOf(END, from)) >= 0; from = to + END.length) found.push(building(text.slice(text.indexOf('<bldg:Building ', from), to)));
      text = text.slice(from);
    };
    file.start();
  });
  unzip.register(UnzipInflate);
  for (let i = 0; i < zip.length; i += 1 << 20) unzip.push(zip.subarray(i, i + (1 << 20)), i + (1 << 20) >= zip.length);
  return found;
}

function building(text: string): GmlBuilding {
  const values: Record<string, string> = {};
  for (const [, name, value] of text.matchAll(/Attribute name="([^"]*)">\s*<gen:value[^>]*>([^<]*)</g)) values[name] = value;
  const solids = [...text.matchAll(/<gml:Solid[ >][\s\S]*?<\/gml:Solid>/g)].map((m) => m[0]), triangles: number[][] = [];
  for (const [face] of (solids.length ? solids.join() : text).matchAll(/<gml:Polygon[ >][\s\S]*?<\/gml:Polygon>/g)) {
    // The outline first, then its holes, each without the last corner, which is the first again.
    triangles.push(...cut([...face.matchAll(/<gml:posList[^>]*>([^<]*)</g)].map((m) => m[1].trim().split(/\s+/).map(Number).slice(0, -3))));
  }
  return { id: /gml:id="([^"]*)"/.exec(text)?.[1] ?? '', values, triangles };
}

/** A flat face as triangles that turn as it does. */
function cut(rings: number[][]): number[][] {
  if (rings.length === 1 && rings[0].length === 9) return rings;
  const outline = rings[0], n = [0, 0, 0];
  for (let i = 0; i < outline.length; i += 3) for (let k = 0; k < 3; k++) {
    const j = (i + 3) % outline.length, a = (k + 1) % 3, b = (k + 2) % 3;
    n[k] += (outline[i + a] - outline[j + a]) * (outline[i + b] + outline[j + b] - 2 * outline[b]);
  }
  // Seen along the axis that it faces most.
  const k = [0, 1, 2].reduce((m, i) => (Math.abs(n[i]) > Math.abs(n[m]) ? i : m), 0), [a, b] = [(k + 1) % 3, (k + 2) % 3];
  const all = rings.flat(), flat: number[] = [], holes = rings.slice(0, -1).map((_, i) => rings.slice(0, i + 1).reduce((s, r) => s + r.length / 3, 0));
  for (let i = 0; i < all.length; i += 3) flat.push(all[i + a] - all[a], all[i + b] - all[b]);
  const t = earcut(flat, holes), out: number[][] = [];
  for (let i = 0; i < t.length; i += 3) {
    const [p, q, r] = [t[i], t[i + 1], t[i + 2]], turn = (flat[2 * q] - flat[2 * p]) * (flat[2 * r + 1] - flat[2 * p + 1]) - (flat[2 * q + 1] - flat[2 * p + 1]) * (flat[2 * r] - flat[2 * p]);
    out.push((turn * n[k] >= 0 ? [p, q, r] : [p, r, q]).flatMap((c) => all.slice(3 * c, 3 * c + 3)));
  }
  return out;
}
