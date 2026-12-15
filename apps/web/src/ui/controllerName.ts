import { describeKey, type ControllerInfo } from '@f-light/core/controllerInfo';
import { calibrationModel, type ControllerProfile, type ControllerType } from '@f-light/core/profile';
import { t } from '../i18n';

/** The product name when the controller reports a useful one, else e.g. "Radio 1". */
export function defaultControllerName(info: ControllerInfo, index: number, type?: ControllerType | null) {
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
  const model = c.product || connected || describeKey(calibrationModel(key));
  const title = c.name || model;
  return { title, detail: [c.name ? model : '', t.controllerKinds[c.type]].filter(Boolean).join(' · ') };
}
