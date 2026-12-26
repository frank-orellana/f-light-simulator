// Stands in for Cloudflare D1 (which is SQLite), so the real SQL and migrations are exercised without the Workers runtime.
import { fileURLToPath } from 'node:url';
import { sqliteD1 as open } from '../node/sqliteD1.ts';

export const sqliteD1 = () => open(':memory:', fileURLToPath(new URL('../migrations/', import.meta.url)));
