import { settings } from './en/settings';
import { modes } from './en/modes';
import { training } from './en/training';
import { account } from './en/account';
import { flight } from './en/flight';

export type { HowWay } from './en/training';

export const en = {
  ...settings,
  ...modes,
  ...training,
  ...account,
  ...flight,
};

export type Messages = typeof en;
