import type { ControllerInfo } from '@f-light/core/controllerInfo';
import type { ControllerType } from '@f-light/core/profile';
import { t } from '../i18n';

/** The product name when the controller reports a useful one, else e.g. "Radio 1". */
export function defaultControllerName(info: ControllerInfo, index: number, type?: ControllerType | null) {
  if (info.relay) return t.radioVia(info.relay.firmware);
  if (info.name) return info.name;
  const kind = type ?? info.type;
  return t.numberedController(kind ? t.controllerKinds[kind] : t.controllerKinds.gamepad, index + 1);
}
