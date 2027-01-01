// Turns photos into pictures for photoTexture.ts, apart from the game's own thread: turned over there, each held it for 1 to 2 ms.
import type { PhotoAnswer, PhotoTask } from './photoTexture';

/**
 * The browser decodes as many as it is asked for at once, each on a core for 5 ms and more, and a headset's picture then waited for one:
 * so one at a time. With more than MANY waiting, as on a loading screen, FAST at once.
 */
const MANY = 8, FAST = 4;
const port = self as unknown as { onmessage: (event: MessageEvent<PhotoTask>) => void; postMessage(answer: PhotoAnswer, moved: Transferable[]): void };
const waiting: PhotoTask[] = [];
let reading = 0;
function next() {
  while (waiting.length && reading < (waiting.length > MANY ? FAST : 1)) {
    const { id, photo, options } = waiting.shift()!;
    reading++;
    createImageBitmap(photo, options).then((image) => port.postMessage({ id, image }, [image]), () => port.postMessage({ id }, [])).finally(() => {
      reading--;
      next();
    });
  }
}
port.onmessage = ({ data }) => {
  waiting.push(data);
  next();
};
