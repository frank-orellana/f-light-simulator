// What a start is called in the menu: its name in the game's texts, or the runway by its number.
import { RUNWAY, type StartChoice } from '@f-light/core/starts';
import { t } from '../i18n';

export const startName = (id: string) =>
  (id.startsWith(RUNWAY) ? t.starts.runway(id.slice(RUNWAY.length)) : t.starts.places[id as keyof typeof t.starts.places] ?? id);
export const choiceName = (choice: StartChoice | undefined) => (!choice ? t.starts.usual : 'id' in choice ? startName(choice.id) : t.starts.own);
