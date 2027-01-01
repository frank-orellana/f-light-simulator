// Turns photos into pictures for photoTexture.ts, apart from the game's own thread: turned over there, each held it for 1 to 2 ms.
// One at a time: the browser decodes as many as it is asked for at once, each on a core, and a headset's picture then waited for one.
import type { PhotoAnswer, PhotoTask } from './photoTexture';

const port = self as unknown as { onmessage: (event: MessageEvent<PhotoTask>) => void; postMessage(answer: PhotoAnswer, moved: Transferable[]): void };
let last = Promise.resolve();
port.onmessage = ({ data: { id, photo, options } }) => {
  last = last.then(() => createImageBitmap(photo, options)).then((image) => port.postMessage({ id, image }, [image]), () => port.postMessage({ id }, []));
};
