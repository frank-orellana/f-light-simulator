import type { ControllerInfo } from '@f-light/core/controllerInfo';
import { isXboxStyle, partsByChannel, type GamepadPart } from '@f-light/core/controllers/gamepadParts';
import type { ControllerType } from '@f-light/core/profile';
import { knownDb, selectedKnown } from '../input/knownControllers';

/** The selected controller's parts by raw channel, to draw it (PadDrawing), if it is an Xbox-style one; null for any other. */
export function xboxPartsOf(pad: { id: string; index: number; axes: number; info: ControllerInfo }, type: ControllerType | null): ReadonlyMap<number, GamepadPart> | null {
  const known = selectedKnown.value?.template ? undefined : selectedKnown.value?.match;
  const xbox = known ? isXboxStyle(knownDb.value, known.model.id) : pad.info.vendorId === '045e' || /xbox|xinput/i.test(pad.id);
  if (type !== 'gamepad' || !xbox) return null;
  const standard = navigator.getGamepads()[pad.index]?.mapping === 'standard';
  const parts = partsByChannel({ standard, axes: pad.axes }, known && { db: knownDb.value, modelId: known.model.id, mapping: known.mapping });
  return parts.size ? parts : null;
}
