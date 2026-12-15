// Marshfield's buildings, from the file the game fetches (FieldMap.buildingsFile).
import { readFileSync } from 'node:fs';
import type { BuildingRow } from '../src/buildings.ts';
import { MARSHFIELD } from '../src/marshfield.ts';

const file = new URL(`../../../apps/web/public/${MARSHFIELD.buildingsFile}`, import.meta.url);
export const MARSHFIELD_BUILDINGS = JSON.parse(readFileSync(file, 'utf8')) as BuildingRow[];
