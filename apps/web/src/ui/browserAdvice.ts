// Tells players when a connected controller has known problems in this browser that another
// browser or the desktop app avoids: the controller database's open issues that say where
// it works better (`betterIn`, docs/CONTROLLER_DB.md). The data decides; nothing here names
// a browser or a controller.
import { betterElsewhere, openIssues } from '@f-light/core/controllers/defaults';
import type { KnownIssue } from '@f-light/core/controllers/db';
import { knownDb, system } from '../input/knownControllers';
import { t } from '../i18n';

export interface BrowserAdvice {
  text: string;
  issues: KnownIssue[]; // the open issues it comes from, for their titles
}

/** Advice for a controller (its model in the database, if known, and its Gamepad id key), or
 *  null when nothing known says it works better somewhere else. */
export function browserAdvice(modelId: string | null, key: string): BrowserAdvice | null {
  const issues = openIssues(knownDb.value, modelId, system, key).filter((i) => i.betterIn?.length);
  const there = betterElsewhere(issues, system);
  if (!there.length) return null;
  const places = t.knownController.places as Record<string, string | undefined>;
  const name = (b: string) => places[b] ?? b;
  return {
    text: t.knownController.betterIn(places[system.browser] ?? places.here!, t.knownController.orList(there.map(name))),
    issues: issues.filter((i) => i.betterIn!.some((b) => there.includes(b))),
  };
}
