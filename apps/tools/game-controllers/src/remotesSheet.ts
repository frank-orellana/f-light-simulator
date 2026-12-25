// The Quest remotes' sheet (@web/render/xrRemotesDrawing.ts): each part of both remotes with
// what it does as the game's VR flies it, from the database's mappings (Mode 2, the throttle
// moved to the trigger as in-game: @web/input/xrRead.ts), and what the game's VR gives the
// triggers and grips itself. Drawn on the VR page and, lit while pressed, in the VR check.
import type { ControllerDb } from '@f-light/core/controllers/db';
import { mappingNamed, resolvedChannels } from '@f-light/core/controllers/layouts';
import { controlsFromMapping } from '@f-light/core/controllers/match';
import type { ControlName } from '@f-light/core/input';
import { throttleOnTrigger } from '@web/input/xrRead';
import { remotePartOf, type RemoteHand, type RemotePart, type RemoteView } from '@web/render/xrRemotesDrawing';
import { t } from './i18n';

export const QUEST_KEYS: Record<RemoteHand, string> = {
  left: 'xr:meta-quest-touch-plus:left', right: 'xr:meta-quest-touch-plus:right',
};

export interface RemotesSheet {
  labels: Record<RemoteHand, Partial<Record<RemotePart, string>>>;
  /** Each remote's raw channel (axes, then buttons) to the part it is drawn as. */
  parts: Record<RemoteHand, Map<number, RemotePart>>;
  titles: Record<RemoteHand, Record<RemoteView, string>>;
}

export function remotesSheet(db: ControllerDb): RemotesSheet {
  const tr = t.controllerDb;
  const sheet: RemotesSheet = {
    labels: { left: {}, right: {} }, parts: { left: new Map(), right: new Map() },
    titles: {
      left: { top: tr.vrSheet.leftTop, side: tr.vrSheet.leftSide },
      right: { top: tr.vrSheet.rightTop, side: tr.vrSheet.rightSide },
    },
  };
  for (const hand of ['left', 'right'] as const) {
    const words = new Map<RemotePart, string[]>();
    const add = (part: RemotePart | undefined | null, text: string) => {
      if (!part) return;
      const list = words.get(part) ?? (words.set(part, []), words.get(part)!);
      if (!list.includes(text)) list.push(text);
    };
    const known = mappingNamed(db, QUEST_KEYS[hand]);
    if (known) {
      for (const c of resolvedChannels(db, known)) {
        const part = remotePartOf(c.input);
        if (part) sheet.parts[hand].set(c.channel, part);
      }
      const mapping = throttleOnTrigger(controlsFromMapping(db, known, 2));
      for (const [name, binding] of Object.entries(mapping)) {
        if (!binding) continue;
        const text = t.controls[name as ControlName] ?? t.auxControls[name as keyof typeof t.auxControls] ?? name;
        add(sheet.parts[hand].get(binding.channel), text);
      }
    }
    // The game's VR itself: either trigger picks the menu item its laser touches; a grip held carries a board.
    add('trigger', tr.vrSheet.choose);
    add('grip', tr.vrSheet.moveBoards);
    for (const [part, list] of words) sheet.labels[hand][part] = list.join(' · ');
  }
  return sheet;
}
