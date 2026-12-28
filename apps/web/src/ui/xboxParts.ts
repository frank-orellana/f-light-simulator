import type { ControllerInfo } from '@f-light/core/controllerInfo';
import { hotasPartsByChannel, isHotasOne, type HotasChannel } from '@f-light/core/controllers/hotasParts';
import { isXboxStyle, partsByChannel, type GamepadPart } from '@f-light/core/controllers/gamepadParts';
import { joyconKind, joyconKindFromPad, joyconPartsByChannel, type JoyConKind, type JoyConPart } from '@f-light/core/controllers/joyconParts';
import { isRadioMasterPocket, pocketPartsByChannel, type PocketChannel } from '@f-light/core/controllers/pocketParts';
import { emaxE8PartsByChannel, isEmaxE8, type EmaxE8Channel } from '@f-light/core/controllers/emaxE8Parts';
import { isSwitchPro, isSwitchProPad, switchProPartsByChannel, type SwitchProPart } from '@f-light/core/controllers/switchProParts';
import type { ControllerType } from '@f-light/core/profile';
import { knownDb, selectedKnown } from '../input/knownControllers';

export interface JoyConParts {
  kind: JoyConKind;
  parts: ReadonlyMap<number, JoyConPart>;
}

/** The selected controller's parts by raw channel, to draw it (PadDrawing), if it is an Xbox-style one; null for any other. */
export function xboxPartsOf(pad: { id: string; index: number; axes: number; info: ControllerInfo }, type: ControllerType | null): ReadonlyMap<number, GamepadPart> | null {
  const known = selectedKnown.value?.template ? undefined : selectedKnown.value?.match;
  const xbox = known ? isXboxStyle(knownDb.value, known.model.id) : pad.info.vendorId === '045e' || /xbox|xinput/i.test(pad.id);
  if (type !== 'gamepad' || !xbox) return null;
  const standard = navigator.getGamepads()[pad.index]?.mapping === 'standard';
  const parts = partsByChannel({ standard, axes: pad.axes }, known && { db: knownDb.value, modelId: known.model.id, mapping: known.mapping });
  return parts.size ? parts : null;
}

/** The selected controller's parts by raw channel, to draw it (HotasDrawing), if it is a T.Flight HOTAS One; null for any other. */
export function hotasPartsOf(): ReadonlyMap<number, HotasChannel> | null {
  const known = selectedKnown.value?.template ? undefined : selectedKnown.value?.match;
  if (!known || !isHotasOne(knownDb.value, known.model.id)) return null;
  const parts = hotasPartsByChannel({ db: knownDb.value, modelId: known.model.id, mapping: known.mapping });
  return parts.size ? parts : null;
}

/** The selected controller's Joy-Con kind and parts by raw channel, to draw it (JoyConDrawing); null for any other. */
export function joyconPartsOf(pad: { id: string; index: number; axes: number; info: ControllerInfo }, type: ControllerType | null): JoyConParts | null {
  if (type !== 'gamepad') return null;
  const known = selectedKnown.value?.template ? undefined : selectedKnown.value?.match;
  const kind = known ? joyconKind(knownDb.value, known.model.id) : joyconKindFromPad(pad);
  if (!kind) return null;
  const standard = navigator.getGamepads()[pad.index]?.mapping === 'standard';
  const parts = joyconPartsByChannel({ standard, axes: pad.axes, kind }, known && { db: knownDb.value, modelId: known.model.id, mapping: known.mapping });
  return parts.size ? { kind, parts } : null;
}

/** The selected controller's parts by raw channel, to draw it (SwitchProDrawing), if it is a Switch Pro Controller; null for any other. */
export function switchProPartsOf(pad: { id: string; index: number; axes: number; info: ControllerInfo }, type: ControllerType | null): ReadonlyMap<number, SwitchProPart> | null {
  if (type !== 'gamepad') return null;
  const known = selectedKnown.value?.template ? undefined : selectedKnown.value?.match;
  const pro = known ? isSwitchPro(knownDb.value, known.model.id) : isSwitchProPad(pad);
  if (!pro) return null;
  const standard = navigator.getGamepads()[pad.index]?.mapping === 'standard';
  const parts = switchProPartsByChannel({ standard, axes: pad.axes }, known && { db: knownDb.value, modelId: known.model.id, mapping: known.mapping });
  return parts.size ? parts : null;
}

/** The selected controller's parts by raw channel, to draw it (PocketDrawing), if it is a RadioMaster Pocket; null for any other. */
export function pocketPartsOf(type: ControllerType | null): ReadonlyMap<number, PocketChannel> | null {
  if (type !== 'radio') return null;
  const known = selectedKnown.value?.template ? undefined : selectedKnown.value?.match;
  if (!known || !isRadioMasterPocket(knownDb.value, known.model.id)) return null;
  const parts = pocketPartsByChannel({ db: knownDb.value, modelId: known.model.id, mapping: known.mapping });
  return parts.size ? parts : null;
}

/** The selected controller's parts by raw channel, to draw it (EmaxE8Drawing), if it is an Emax E8; null for any other. */
export function emaxE8PartsOf(type: ControllerType | null): ReadonlyMap<number, EmaxE8Channel> | null {
  if (type !== 'radio') return null;
  const known = selectedKnown.value?.template ? undefined : selectedKnown.value?.match;
  if (!known || !isEmaxE8(knownDb.value, known.model.id)) return null;
  const parts = emaxE8PartsByChannel({ db: knownDb.value, modelId: known.model.id, mapping: known.mapping });
  return parts.size ? parts : null;
}
