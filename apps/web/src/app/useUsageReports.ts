// Whether usage reports go: at once, never, or only after the player answers the strip (docs/DECISIONS.md, "Usage reports:
// ask first in the EU and the UK").
import { computed, ref, watch, type Ref } from 'vue';
import type { Profile } from '@f-light/core/profile';
import { usageState } from '@f-light/core/usageConsent';
import { forgetTelemetry, setTelemetryEnabled } from '../platform/telemetry';
import { under13 } from '../platform/under13';
import { askWhetherToAsk, usageChoice, usagePaused } from '../platform/usageChoice';

export function useUsageReports(profile: Ref<Profile>) {
  /** The player's profile is loaded: before it, what they chose is not known. */
  const started = ref(false);
  const mustAsk = ref<boolean | null>();
  const state = computed(() => (usagePaused.value ? 'off' : usageState({
    profile: profile.value.telemetry, choice: usageChoice.value, under13: under13.value, mustAsk: mustAsk.value,
  })));

  // At once: nothing may be sent between a "no" and the next tick.
  watch(() => started.value && state.value, (now) => {
    if (!now) return;
    if (now === 'waiting') { askWhetherToAsk().then((ask) => { mustAsk.value = ask; }, () => { mustAsk.value = null; }); return; }
    setTelemetryEnabled(now === 'on', now === 'unknown');
    if (now === 'ask') forgetTelemetry();
  }, { flush: 'sync' });

  return {
    startUsageReports: () => { started.value = true; },
    /** The player is to be asked. */
    usageAsked: computed(() => started.value && state.value === 'ask'),
    /** Reports go: what the switch in Settings shows. */
    usageOn: computed(() => state.value === 'on'),
  };
}
