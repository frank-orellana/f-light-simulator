import type { en } from './en.ts';
import { places } from './es/places.ts';
import { scenery } from './es/scenery.ts';
import { releases } from './es/releases.ts';

export const es: typeof en = {
  ...places,
  ...scenery,
  ...releases,
};
