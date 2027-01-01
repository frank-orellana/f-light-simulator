// Fetches a PNG and works out its pixels, apart from the game's own thread (pngTexture.ts).
import { decodePng } from './png';
import type { PngAnswer } from './pngTexture';

const port = self as unknown as { onmessage: (event: MessageEvent<string>) => void; postMessage(answer: PngAnswer, moved: Transferable[]): void };
port.onmessage = ({ data: url }) => {
  fetch(url).then((r) => { if (!r.ok) throw new Error(`${r.status}`); return r.arrayBuffer(); }).then(decodePng)
    .then((pixels) => port.postMessage({ url, pixels }, [pixels.rgba.buffer]), (e: unknown) => port.postMessage({ url, failed: String(e) }, []));
};
