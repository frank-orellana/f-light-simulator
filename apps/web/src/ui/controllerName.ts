import { describeKey, isSharedKey, type ControllerInfo } from '@f-light/core/controllerInfo';
import { layoutNames, type LayoutMatchResult } from '@f-light/core/controllers/match';
import { calibrationModel, type ControllerProfile, type ControllerType } from '@f-light/core/profile';
import { t } from '../i18n';

/** What to call a model the controller database knows: one entry stands for every Xbox-style
 *  controller, where the browser hides which it is. */
export const knownModelName = (match: LayoutMatchResult) =>
  (layoutNames(match.layout.match).some(isSharedKey) ? t.xboxStyleController : match.model.name);

/** The product name when the controller reports a useful one, else e.g. "Radio 1". */
export function defaultControllerName(info: ControllerInfo, key: string, index: number, type?: ControllerType | null) {
  if (isSharedKey(key)) return t.xboxStyleController;
  if (info.relay) return t.radioVia(info.relay.firmware);
  if (info.name) return info.name;
  const kind = type ?? info.type;
  return t.numberedController(kind ? t.controllerKinds[kind] : t.controllerKinds.gamepad, index + 1);
}

/**
 * A saved controller in a list: the player's name, else the model. detail: the model when
 * the name hides it, and the kind. connected: what the plugged-in controller calls itself.
 */
export function savedControllerLabel(key: string, c: ControllerProfile, connected?: string) {
  const id = calibrationModel(key);
  const model = isSharedKey(id) ? t.xboxStyleController : c.product || connected || describeKey(id);
  const title = c.name || model;
  return { title, detail: [c.name ? model : '', t.controllerKinds[c.type]].filter(Boolean).join(' · ') };
}
