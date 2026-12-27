import type { Messages } from './en';
import { settings } from './es/settings';
import { modes } from './es/modes';
import { training } from './es/training';
import { account } from './es/account';
import { flight } from './es/flight';

export const es: Messages = {
  ...settings,
  ...modes,
  ...training,
  ...account,
  ...flight,
};
