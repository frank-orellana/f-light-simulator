// Files in a folder: the place search's (pnpm places:load --folder) and the bug reports'.
import { mkdir, open, readFile, rm, rmdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { PrivateFiles } from '../src/stores/bugs.ts';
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

/** The routes make the names (an id they have checked, and a name of their own): nothing here comes straight from a request. */
export const folderPrivateFiles = (folder: string): PrivateFiles => ({
  async put(name, bytes) {
    const path = join(folder, name);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, bytes);
  },
  get: (name) => readFile(join(folder, name)).then((b) => new Uint8Array(b), orNone),
  async remove(names) {
    await Promise.all(names.map((name) => rm(join(folder, name), { force: true })));
    for (const dir of new Set(names.map((name) => dirname(join(folder, name))))) await rmdir(dir).catch(() => { /* not empty, or gone */ });
  },
});
