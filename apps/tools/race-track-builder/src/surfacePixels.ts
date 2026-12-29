// What a material's picture is made of: its size and how much of it is there.
import { CUTOUT } from '@f-light/core/model/model';
import { pictureUrl } from './modelsServer';

/** solid: the share of it a cutout draws, 0 to 1; seeThrough: whether any of it is not drawn. */
export interface Measures { width: number; height: number; solid: number; seeThrough: boolean }

const known = new Map<string, Promise<Measures>>();

async function measure(file: string): Promise<Measures> {
  const res = await fetch(pictureUrl(file));
  if (!res.ok) throw new Error(`${file}: ${res.status}`);
  const image = await createImageBitmap(await res.blob()), { width, height } = image;
  const paper = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!;
  paper.drawImage(image, 0, 0);
  image.close();
  const { data } = paper.getImageData(0, 0, width, height);
  let there = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] >= CUTOUT * 255) there++;
  return { width, height, solid: there / (width * height), seeThrough: there < width * height };
}

/** Measured once for each picture; tried again if it could not be read. */
export function measured(file: string): Promise<Measures> {
  let its = known.get(file);
  if (!its) {
    known.set(file, its = measure(file));
    its.catch(() => known.delete(file));
  }
  return its;
}
