// A gamepad, flight stick or radio connected through the browser's Gamepad API.
// For now only the first connected one is used; each further one could be its own source.
import { computed, shallowRef, type Ref } from 'vue';
import { controllerKey, describeController, type ControllerInfo } from '@f-light/core/controllerInfo';
import { readControls, readRaw } from '@f-light/core/input';
import { mappingInMode, type Profile } from '@f-light/core/profile';
import { track } from '../platform/telemetry';
import { defaultControllerName } from '../ui/controllerName';
import { raw } from '../ui/live';
import type { InputSource } from './sources';

export interface ConnectedPad {
  id: string; // Gamepad.id, as this browser words it: shown to the player, never a key
  key: string; // the model (controllerKey): configs are saved and looked up by it
  index: number;
  info: ControllerInfo;
}

/** The connected controller, its saved config from the profile, and its input source. */
export function useGamepad(profile: Ref<Profile>) {
  const pad = shallowRef<ConnectedPad | null>(null);

  /** The player's saved config for this model, if any. */
  const config = computed(() => (pad.value ? profile.value.controllers[pad.value.key] : undefined));
  /** As flown in the pilot's mode. Set once calibrated; without it the controller gives no input. */
  const mapping = computed(() => mappingInMode(config.value, profile.value.stickMode));
  /** The name the player gave it, else one made from what the browser reports. */
  const name = computed(() => {
    const p = pad.value;
    return config.value?.name ?? (p ? defaultControllerName(p.info, p.index, config.value?.type) : '');
  });

  /** Notices a controller being connected, unplugged or swapped. */
  function detect(gamepad: Gamepad | undefined) {
    if ((gamepad?.id ?? '') === (pad.value?.id ?? '')) return;
    if (!gamepad) { pad.value = null; return; }
    const info = describeController({
      id: gamepad.id, index: gamepad.index, mapping: gamepad.mapping,
      axes: gamepad.axes.length, buttons: gamepad.buttons.length,
    });
    pad.value = { id: gamepad.id, key: controllerKey(gamepad.id), index: gamepad.index, info };
    track({
      type: 'controller_seen', key: pad.value.key, id: gamepad.id,
      vendorId: info.vendorId, productId: info.productId, detectedType: info.type,
      relay: info.relay?.firmware,
    });
  }

  const source: InputSource = {
    read() {
      // Browsers only list a controller after a button or stick moves on the page.
      const gamepad = Array.from(navigator.getGamepads?.() ?? []).find((p) => p !== null) ?? undefined;
      detect(gamepad);
      raw.value = gamepad ? readRaw(gamepad) : []; // also shown while calibrating
      return mapping.value ? readControls(raw.value, mapping.value) : null;
    },
  };

  return { pad, config, mapping, name, source };
}
