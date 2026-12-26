// The files of the place search in a folder (pnpm places:load --folder).
import { open, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Files } from '../src/stores/places.ts';

const orNone = (err: NodeJS.ErrnoException) => { if (err.code === 'ENOENT') return undefined; throw err; };

export const folderFiles = (folder: string): Files => ({
  text: (name) => readFile(join(folder, name), 'utf8').catch(orNone),
  async range(name, offset, length) {
    const file = await open(join(folder, name)).catch(orNone);
    if (!file) return undefined;
    try {
      const { buffer, bytesRead } = await file.read(Buffer.alloc(length), 0, length, offset);
      return buffer.toString('utf8', 0, bytesRead);
    } finally { await file.close(); }
  },
});
