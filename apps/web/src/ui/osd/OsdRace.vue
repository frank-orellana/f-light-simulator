<script setup lang="ts">
// The race's clock, lap, gate and lap times, as an OSD element the player places (docs/RACING.md,
// "Web"), and a missed gate still to fly. The countdown and the moment's missed-gate warning are
// RaceHud's. Reads only the core RaceSnapshot, as a WebXR board will.
import type { RaceSnapshot } from '@f-light/core/race/runner';
import type { OsdSettings } from '@f-light/core/settings';
import { t } from '../../i18n';
import { raceDelta, raceTime } from '../raceTime';

defineOptions({ live: true }); // follows every frame, as it should (dev/renderGuard.ts)

/** snapshot: the race now, or a sample in the layout editor; pb: the stored personal best lap. */
defineProps<{ osd: OsdSettings; snapshot: RaceSnapshot; pb?: number }>();
</script>

<template>
  <div class="race" role="status" aria-live="off">
    <div class="clock">{{ raceTime(snapshot.time) }}</div>
    <div class="line">
      <span>{{ t.race.lap(snapshot.lap, snapshot.laps) }}</span>
      <span>{{ t.race.gate(snapshot.gate, snapshot.gates) }}</span>
      <span v-if="snapshot.pilots > 1">{{ t.race.position(snapshot.position, snapshot.pilots) }}</span>
    </div>
    <div v-if="snapshot.lastLap !== null || snapshot.bestLap !== null || pb !== undefined" class="line laps">
      <span v-if="snapshot.lastLap !== null">{{ t.race.last }} <b>{{ raceTime(snapshot.lastLap) }}</b></span>
      <span v-if="snapshot.bestLap !== null">{{ t.race.best }} <b>{{ raceTime(snapshot.bestLap) }}</b></span>
      <span v-if="snapshot.delta !== null" class="delta" :class="snapshot.delta <= 0 ? 'ahead' : 'behind'">
        {{ raceDelta(snapshot.delta) }}
      </span>
      <span v-if="pb !== undefined">{{ t.race.pb }} <b>{{ raceTime(pb) }}</b></span>
    </div>
    <div v-if="snapshot.missed" class="line pen">{{ t.race.missed }}</div>
    <div v-if="snapshot.penalties > 0" class="line pen">{{ t.race.penalties(String(snapshot.penalties)) }}</div>
  </div>
</template>

<style scoped>
.race {
  display: flex; flex-direction: column; align-items: flex-start; gap: 1px;
  font-weight: 600; font-variant-numeric: tabular-nums;
}
.clock { font-size: 22px; font-weight: 700; line-height: 1.2; letter-spacing: 0.02em; }
.line { display: flex; flex-wrap: wrap; gap: 0 10px; }
.laps { font-weight: 500; color: #cfdbe6; }
.laps b { color: #fff; }
.delta.ahead { color: #6be39a; }
.delta.behind { color: #ff7a6b; }
.pen { color: #ffb36b; }
</style>
