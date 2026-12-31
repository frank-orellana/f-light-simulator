// Turns photos into pictures for photoTexture.ts, apart from the game's own thread: turned over there, each held it for 1 to 2 ms.
import type { PhotoAnswer, PhotoTask } from './photoTexture';

const port = self as unknown as { onmessage: (event: MessageEvent<PhotoTask>) => void; postMessage(answer: PhotoAnswer, moved: Transferable[]): void };
port.onmessage = ({ data: { id, photo, options } }) => {
  createImageBitmap(photo, options).then((image) => port.postMessage({ id, image }, [image]), () => port.postMessage({ id }, []));
};
