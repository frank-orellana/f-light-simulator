import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
/** Downloads, caches and the index. Set F_LIGHT_DATA to keep it on another drive. */
export const DATA = process.env.F_LIGHT_DATA ?? join(ROOT, 'data');
