import type { en } from './en';
import { builder } from './es/builder';
import { catalogue } from './es/catalogue';
import { model } from './es/model';

export const es: typeof en = {
  ...builder,
  ...catalogue,
  ...model,
};
