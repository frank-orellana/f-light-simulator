// The pictures and files of a bug report (bugReport.ts): made small enough to send, and with what the player drew on them.
import { BUG_FILES, bugFileType } from '@f-light/core/bugReport';
import type { Added, DraftPicture, Lines } from './bugStore';

/** All the pictures of the screen of one report take 8 MB at most. */
const PICTURE_BYTES = 1_600_000, ADDED_BYTES = 2_500_000;

/** The picture as a file of fewer bytes than this; undefined: it can't be. */
export async function pictureFile(picture: HTMLCanvasElement, most = PICTURE_BYTES): Promise<Blob | undefined> {
  for (const [type, quality] of [['image/webp', 0.9], ['image/webp', 0.7], ['image/jpeg', 0.85], ['image/jpeg', 0.6], ['image/jpeg', 0.35]] as const) {
    const blob = await new Promise<Blob | null>((resolve) => { picture.toBlob(resolve, type, quality); });
    // A browser that cannot write WebP gives a PNG, which is large.
    if (blob && blob.type === type && blob.size < most) return blob;
  }
  return undefined;
}

function canvasOf(image: ImageBitmap, most = Infinity) {
  const canvas = document.createElement('canvas'), scale = Math.min(1, most / Math.max(image.width, image.height)), on = canvas.getContext('2d')!;
  canvas.width = image.width * scale;
  canvas.height = image.height * scale;
  on.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return { canvas, on };
}

/** What the player drew, on the picture itself. */
export function drawLines(on: CanvasRenderingContext2D, lines: Lines) {
  Object.assign(on, { strokeStyle: '#ff3b30', lineWidth: Math.max(3, on.canvas.width / 300), lineJoin: 'round', lineCap: 'round' });
  for (const [first, ...rest] of lines) {
    on.beginPath();
    on.moveTo(...first);
    for (const point of rest) on.lineTo(...point);
    on.stroke();
  }
}

/** The picture as it is sent; without the lines if this browser fails to draw them. */
export async function withLines({ blob, lines }: DraftPicture): Promise<Blob> {
  if (!lines.length) return blob;
  const image = await createImageBitmap(blob).catch(() => undefined);
  if (!image) return blob;
  const { canvas, on } = canvasOf(image);
  drawLines(on, lines);
  return await pictureFile(canvas) ?? blob;
}

/** The file as a report takes it, a large picture made smaller; undefined: of a kind it does not take, or too large. */
export async function addable(file: File): Promise<Added | undefined> {
  const { name } = file;
  if (file.type.startsWith('image/')) {
    if (file.size <= ADDED_BYTES && bugFileType('added1', file.type)) return { name, blob: file };
    const image = await createImageBitmap(file).catch(() => undefined), blob = image && await pictureFile(canvasOf(image, 2560).canvas, ADDED_BYTES);
    return blob && { name, blob };
  }
  // A phone may not say what a file is: its name does.
  const type = /\.json$/i.test(name) ? 'application/json' : /\.(txt|log|md|csv)$/i.test(name) || file.type.startsWith('text/') ? 'text/plain' : undefined;
  return type && file.size <= BUG_FILES.added1.bytes ? { name, blob: new Blob([file], { type }) } : undefined;
}
