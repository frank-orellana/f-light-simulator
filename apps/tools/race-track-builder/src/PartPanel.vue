<script setup lang="ts">
// The picked part's fields. It gives back what to change; the page checks and keeps it.
import { computed } from 'vue';
import { DETAILS, type Detail } from '@f-light/core/levels';
import type { Vec3 } from '@f-light/core/math';
import type { PartPatch } from '@f-light/core/model/edits';
import { AIRFOILS } from '@f-light/core/aero';
import { BOX_FACES, CONTROL_KINDS, isIn, PART_ROLES, PART_SEEN, radiiAlong, type BoxFace, type LoftSection, type ModelPart, type PictureCrop, type TubePart, type Vec2, type WingControl, type WingPart } from '@f-light/core/model/model';
import { t } from './i18n';
import PointsField from './PointsField.vue';

const props = defineProps<{
  part: ModelPart; path: string; materials: string[];
  /** The model is an aircraft: only then do its parts have roles, controls and masses. */
  aircraft: boolean;
  /** The model goes on maps: only there can it be hit. */
  placed: boolean;
  /** The group whose box already makes it solid. */
  solidGroup?: string;
  /** The levels of detail the model has, and those it would have if this part named none. */
  levels: Detail[];
  levelsWithout: Detail[];
  /** The model it is a copy of is still there, to take again. */
  original: boolean;
}>();
const emit = defineEmits<{
  patch: [patch: PartPatch];
  pick: [path: string | null];
  do: [what: 'duplicate' | 'group' | 'copyName' | 'remove' | 'takeAgain'];
}>();
const tm = computed(() => t.model);
const tb = computed(() => t.builder);

const DEG = 180 / Math.PI;
const AXES = [0, 1, 2] as const;
const TURNS = ['heading', 'pitch', 'roll'] as const;
const round = (v: number) => Math.round(v * 1e4) / 1e4;
/** The groups it is in, from the model down. */
const groups = computed(() => props.path.split('/').slice(0, -1).map((name, i, all) => ({ name, path: all.slice(0, i + 1).join('/') })));
/** The pilot's own view is an aircraft's; one already set still shows. */
const seenBy = computed(() => PART_SEEN.filter((s) => props.aircraft || s === 'never' || s === props.part.seen));
const painted = computed(() => (props.part.shape === 'group' ? [] : [props.part.material].flat()));

/** A lathe's arc with one end changed, from degrees; without a number there, it is turned all round. */
const arcWith = (arc: Vec2 | undefined, end: number, degrees?: number): Vec2 | undefined => {
  if (degrees === undefined) return undefined;
  const at = degrees / DEG, [from, to] = arc ?? [0, Math.PI / 2];
  return end ? [Math.min(from, at - 1 / DEG), at] : [at, Math.max(to, at + 1 / DEG)];
};

const numberOf = (e: Event) => {
  const v = (e.target as HTMLInputElement).valueAsNumber;
  return Number.isFinite(v) ? v : undefined;
};
const levelsIn = computed(() => props.levels.filter((l) => isIn(props.part, l)));
/** In every level the others have, it names none: it is then in those they get later too. */
function toggleLevel(level: Detail) {
  const next = DETAILS.filter((l) => levelsIn.value.includes(l) !== (l === level));
  const all = next.length === props.levelsWithout.length && next.every((l) => props.levelsWithout.includes(l));
  emit('patch', { detail: all ? undefined : next.length === 1 ? next[0] : next });
}
const selectValue = (e: Event) => (e.target as HTMLSelectElement).value;
const withAxis = (v: Vec3, axis: 0 | 1 | 2, e: Event): Vec3 => {
  const next: Vec3 = [...v];
  next[axis] = numberOf(e) ?? 0;
  return next;
};
function setAt(axis: 0 | 1 | 2, e: Event) {
  const at = withAxis(props.part.at ?? [0, 0, 0], axis, e);
  emit('patch', { at: at.some((v) => v !== 0) ? at : undefined });
}
function setTurn(key: typeof TURNS[number], e: Event) {
  emit('patch', { [key]: Math.round((numberOf(e) ?? 0) / DEG * 1e5) / 1e5 || undefined });
}
function setMaterial(i: number, name: string | null) {
  const next = [...painted.value];
  if (name === null) next.splice(i, 1);
  else next[i] = name;
  emit('patch', { material: next.length === 1 ? next[0] : next });
}
function setFace(face: BoxFace, name: string) {
  if (props.part.shape !== 'box') return;
  const faces = { ...props.part.faces, [face]: name };
  if (!name) delete faces[face];
  emit('patch', { faces: Object.keys(faces).length ? faces : undefined });
}
/** A wing's lengths, and what an empty optional one means. */
const WING = [['span', 0.05], ['chord', 0.01], ['tipChord', 0.01], ['sweep', 0.01], ['thicknessRatio', 0.01], ['inside', 0.01]] as const;
const wingDefault = (w: WingPart, key: typeof WING[number][0]) => ({ span: '', chord: '', tipChord: String(round(w.chord)), sweep: '0', inside: '0', thicknessRatio: '0.12' })[key];
function setControl(controls: readonly WingControl[], i: number, change: Partial<WingControl>) {
  emit('patch', { controls: controls.map((c, k) => (k === i ? { ...c, ...change } : c)) });
}
/** A loft's sections as rows of numbers, and back. */
const sectionRows = (sections: readonly LoftSection[]) => sections.map((s) => [s.z, s.width, s.height, s.y ?? 0, s.round ?? 0.5]);
const toSections = (rows: number[][]): LoftSection[] => rows.map(([z, width, height, y, r]) => ({ z, width, height, ...(y ? { y } : {}), ...(r === 0.5 ? {} : { round: r }) }));
/** A tapered tube's points, each with its radius last. */
const limbRows = (tube: TubePart) => radiiAlong(tube).map((r, i) => [...tube.path[i], r]);
/** A picture's piece as typed, in percent, kept inside the picture and never empty. */
const toCrop = (row: number[]): PictureCrop => {
  const [left, top, right, bottom] = row.map((v) => Math.min(100, Math.max(0, v)) / 100);
  return [Math.min(left, 0.99), Math.min(top, 0.99), Math.max(right, Math.min(left, 0.99) + 0.01), Math.max(bottom, Math.min(top, 0.99) + 0.01)].map(round) as PictureCrop;
};
const toPercent = (crop: PictureCrop) => crop.map((v) => Math.round(v * 1e4) / 100);
/** What an emptied radius becomes, m: none would be no tube, or no leaves. */
const LEAST_RADIUS = 0.001;
function setTaper(tube: TubePart, taper: boolean) {
  emit('patch', { radius: taper ? radiiAlong(tube) : radiiAlong(tube)[0] });
}
function setCount(e: Event) {
  const count = numberOf(e) ?? 1;
  emit('patch', { repeat: count > 1 ? { count, step: props.part.repeat?.step ?? [0.5, 0, 0] } : undefined });
}
</script>

<template>
  <section>
    <h2>{{ tm.shapes[part.shape] }}: {{ part.id }}</h2>
    <p class="hint crumbs">
      <button class="link" :title="tm.tips.wholeModel" @click="emit('pick', null)">{{ tm.wholeModel }}</button>
      <template v-for="g in groups" :key="g.path"> › <button class="link" :title="tm.tips.openGroup" @click="emit('pick', g.path)">{{ g.name }}</button></template>
      › {{ part.id }}
    </p>
    <div v-if="part.shape === 'group' && part.from" class="copy">
      <span :title="tm.tips.copyOf">{{ tm.copyOf(part.from) }}</span>
      <button :disabled="!original" :title="tm.tips.takeAgain" @click="emit('do', 'takeAgain')">{{ tm.takeAgain }}</button>
    </div>
    <label :title="tm.tips.id">{{ tm.fields.id }}<input :value="part.id" spellcheck="false" @change="emit('patch', { id: ($event.target as HTMLInputElement).value.trim() })"></label>
    <div class="xyz">
      <label v-for="a in AXES" :key="a" :title="[tm.tips.x, tm.tips.y, tm.tips.z][a]">{{ [tm.fields.x, tm.fields.y, tm.fields.z][a] }}<input type="number" step="0.05" :value="part.at?.[a] ?? 0" @change="setAt(a, $event)"></label>
    </div>
    <div class="xyz">
      <label v-for="k in TURNS" :key="k" :title="tm.tips[k]">{{ tm.fields[k] }}<input type="number" step="5" :value="Math.round((part[k] ?? 0) * DEG * 100) / 100" @change="setTurn(k, $event)"></label>
    </div>

    <div v-if="part.shape === 'box' || part.shape === 'mesh'" class="xyz">
      <label v-for="a in AXES" :key="a" :title="[tm.tips.width, tm.tips.height, tm.tips.length][a]">{{ [tm.fields.width, tm.fields.height, tm.fields.length][a] }}<input type="number" min="0" step="0.05" :value="round(part.size[a])" @change="emit('patch', { size: withAxis(part.size, a, $event) })"></label>
    </div>
    <label v-if="part.shape === 'box'" :title="tm.tips.bevel">{{ tm.fields.bevel }}<input type="number" min="0" step="0.005" :value="part.bevel ?? 0" @change="emit('patch', { bevel: numberOf($event) || undefined })"></label>
    <div v-if="part.shape === 'cylinder' || part.shape === 'sphere' || part.shape === 'tube'" class="xyz">
      <label v-if="typeof part.radius === 'number'" :title="tm.tips.radius">{{ tm.fields.radius }}<input type="number" min="0" step="0.01" :value="round(part.radius)" @change="emit('patch', { radius: numberOf($event) ?? 0 })"></label>
      <template v-if="part.shape === 'cylinder'">
        <label :title="tm.tips.topRadius">{{ tm.fields.topRadius }}<input type="number" min="0" step="0.01" :value="part.topRadius" :placeholder="String(round(part.radius))" @change="emit('patch', { topRadius: numberOf($event) })"></label>
        <label :title="tm.tips.height">{{ tm.fields.height }}<input type="number" min="0" step="0.05" :value="round(part.height)" @change="emit('patch', { height: numberOf($event) ?? 0 })"></label>
      </template>
      <label v-if="part.shape !== 'sphere'" :title="tm.tips.hole">{{ tm.fields.hole }}<input type="number" min="0" step="0.01" :value="part.hole ?? 0" @change="emit('patch', { hole: numberOf($event) || undefined })"></label>
    </div>
    <template v-if="part.shape === 'sphere'">
      <div class="xyz">
        <label v-for="a in AXES" :key="a" :title="tm.tips.egg">{{ tm.fields.stretch }} {{ 'xyz'[a] }}<input type="number" min="0" step="0.05" :value="round((part.stretch ?? [1, 1, 1])[a])" @change="emit('patch', { stretch: withAxis(part.stretch ?? [1, 1, 1], a, $event) })"></label>
      </div>
      <label class="check" :title="tm.tips.dome"><input type="checkbox" :checked="part.dome" @change="emit('patch', { dome: ($event.target as HTMLInputElement).checked || undefined })">{{ tm.fields.dome }}</label>
    </template>
    <template v-if="part.shape === 'tube'">
      <label class="check" :title="tm.tips.taper"><input type="checkbox" :checked="typeof part.radius !== 'number'" @change="setTaper(part, ($event.target as HTMLInputElement).checked)">{{ tm.fields.taper }}</label>
      <PointsField v-if="typeof part.radius === 'number'" :label="tm.fields.path" :tip="tm.tips.path" :points="part.path" :least="2" @change="emit('patch', { path: $event as Vec3[] })" />
      <PointsField v-else :label="tm.fields.taperPath" :tip="tm.tips.path" :points="limbRows(part)" :least="2" @change="emit('patch', { path: $event.map(([x, y, z]): Vec3 => [x, y, z]), radius: $event.map((row) => Math.max(LEAST_RADIUS, row[3])) })" />
    </template>
    <template v-if="part.shape === 'plate'">
      <label :title="tm.tips.thickness">{{ tm.fields.thickness }}<input type="number" min="0" step="0.01" :value="round(part.thickness)" @change="emit('patch', { thickness: numberOf($event) ?? 0 })"></label>
      <PointsField :label="tm.fields.outline" :tip="tm.tips.outline" :points="part.outline" :least="3" @change="emit('patch', { outline: $event as Vec2[] })" />
    </template>
    <PointsField v-if="part.shape === 'lathe'" :label="tm.fields.profile" :tip="tm.tips.profile" :points="part.profile" :least="3" @change="emit('patch', { profile: $event as Vec2[] })" />
    <div v-if="part.shape === 'lathe'" class="pairs">
      <label v-for="(name, i) in ['arcFrom', 'arcTo'] as const" :key="name" :title="tm.tips.arc">{{ tm.fields[name] }}<input type="number" step="5" :value="part.arc && round(part.arc[i] * DEG)" :placeholder="tm.fields.allRound" @change="emit('patch', { arc: arcWith(part.arc, i, numberOf($event)) })"></label>
    </div>

    <label v-if="part.shape === 'cylinder' || part.shape === 'lathe' || part.shape === 'sphere' || part.shape === 'tube'" :title="tm.tips.sides">{{ tm.fields.sides }}<input type="number" min="3" max="64" step="1" :value="part.sides" :placeholder="tm.fields.auto" @change="emit('patch', { sides: numberOf($event) })"></label>
    <label v-if="part.shape === 'cylinder' && part.sides && part.sides % 2 === 0 && !part.hole" :title="tm.tips.flutes">{{ tm.fields.flutes }}<input type="number" min="0" max="0.5" step="0.05" :value="part.flutes ?? 0" @change="emit('patch', { flutes: numberOf($event) || undefined })"></label>

    <template v-if="part.shape === 'wing'">
      <div class="pairs">
        <label v-for="[k, step] in WING" :key="k" :title="tm.tips[k]">{{ tm.fields[k] }}<input type="number" :step="step" :value="part[k]" :placeholder="wingDefault(part, k)" @change="emit('patch', { [k]: numberOf($event) })"></label>
      </div>
      <label :title="tm.tips.airfoil">{{ tm.fields.airfoil }}
        <select :value="part.airfoil" @change="emit('patch', { airfoil: selectValue($event) as WingPart['airfoil'] })"><option v-for="(_, k) in AIRFOILS" :key="k" :value="k">{{ tm.airfoils[k] }}</option></select>
      </label>
      <template v-for="(c, i) in aircraft ? part.controls : []" :key="c.kind">
        <span class="hint">{{ tm.controls[c.kind] }}</span>
        <div class="pairs">
          <label v-for="k in (['from', 'to', 'chord'] as const)" :key="k" :title="tm.tips.control[k]">{{ tm.controlFields[k] }}<input type="number" min="0" max="100" step="5" :value="Math.round(c[k] * 1000) / 10" @change="setControl(part.controls!, i, { [k]: (numberOf($event) ?? 0) / 100 })"></label>
          <label :title="tm.tips.control.throw">{{ tm.controlFields.throw }}<input type="number" min="0" step="1" :value="Math.round(c.throw * DEG * 10) / 10" @change="setControl(part.controls!, i, { throw: Math.round((numberOf($event) ?? 0) / DEG * 1e5) / 1e5 })"></label>
        </div>
      </template>
    </template>
    <PointsField v-if="part.shape === 'loft'" :label="tm.fields.sections" :tip="tm.tips.sections" :points="sectionRows(part.sections)" :least="2" @change="emit('patch', { sections: toSections($event) })" />

    <template v-if="part.shape === 'foliage'">
      <PointsField :label="tm.fields.clumps" :tip="tm.tips.clumps" :points="part.clumps" :least="1" @change="emit('patch', { clumps: $event.map(([x, y, z, r]) => [x, y, z, Math.max(LEAST_RADIUS, r)]) })" />
      <PointsField :label="tm.fields.crops" :tip="tm.tips.crops" :points="(part.crops ?? [[0, 0, 1, 1]]).map(toPercent)" :least="1" @change="emit('patch', { crops: $event.map(toCrop) })" />
      <label class="check" :title="tm.tips.upright"><input type="checkbox" :checked="part.upright" @change="emit('patch', { upright: ($event.target as HTMLInputElement).checked || undefined })">{{ tm.fields.upright }}</label>
    </template>

    <div v-if="part.shape !== 'group'" :title="tm.tips.material">
      <span class="hint">{{ tm.fields.material }}</span>
      <div v-for="(m, i) in painted" :key="i" class="xyz row">
        <select :value="m" :aria-label="tm.fields.material" @change="setMaterial(i, selectValue($event))"><option v-for="n in materials" :key="n" :value="n">{{ n }}</option></select>
        <button :title="tm.tips.addTurn" @click="setMaterial(painted.length, m)">+</button>
        <button v-if="painted.length > 1" :title="tm.tips.removeTurn" @click="setMaterial(i, null)">✕</button>
      </div>
    </div>
    <details v-if="part.shape === 'box'" :title="tm.tips.faces" :open="!!part.faces">
      <summary class="hint">{{ tm.fields.faces }}</summary>
      <div class="pairs">
        <label v-for="f in BOX_FACES" :key="f">{{ tm.faces[f] }}
          <select :value="part.faces?.[f] ?? ''" @change="setFace(f, selectValue($event))">
            <option value="">{{ tm.fields.sameFace }}</option>
            <option v-for="n in materials" :key="n" :value="n">{{ n }}</option>
          </select>
        </label>
      </div>
    </details>

    <label :title="tm.tips.count">{{ tm.fields.count }}<input type="number" min="1" max="500" step="1" :value="part.repeat?.count ?? 1" @change="setCount"></label>
    <template v-if="part.repeat">
      <span class="hint" :title="tm.tips.step">{{ tm.fields.step }}</span>
      <div class="xyz" :title="tm.tips.step">
        <label v-for="a in AXES" :key="a">{{ [tm.fields.x, tm.fields.y, tm.fields.z][a] }}<input type="number" step="0.05" :value="part.repeat.step[a]" @change="emit('patch', { repeat: { count: part.repeat.count, step: withAxis(part.repeat.step, a, $event) } })"></label>
      </div>
    </template>
    <label :title="tm.tips.mirror">{{ tm.fields.mirror }}
      <select :value="part.mirror ?? 'none'" @change="emit('patch', { mirror: selectValue($event) === 'none' ? undefined : selectValue($event) as ModelPart['mirror'] })">
        <option v-for="(name, k) in tm.mirrors" :key="k" :value="k">{{ name }}</option>
      </select>
    </label>
    <span class="hint" :title="tm.tips.detail">{{ tm.fields.detail }}</span>
    <div class="levels" :title="tm.tips.detail">
      <label v-for="l in DETAILS" :key="l"><input type="checkbox" :checked="levelsIn.includes(l)" :disabled="levelsIn.length === 1 && levelsIn[0] === l" @change="toggleLevel(l)"> {{ tm.levelNames[l] }}</label>
    </div>
    <template v-if="placed || part.solid">
      <label v-if="part.shape === 'group' && !solidGroup" :title="tm.tips.solidShape">{{ tm.fields.solidShape }}
        <select :value="part.solid === 'round' ? 'round' : part.solid ? 'box' : 'parts'" @change="emit('patch', { solid: { parts: undefined, box: true, round: 'round' as const }[selectValue($event)] })">
          <option v-for="(name, k) in tm.solidShapes" :key="k" :value="k">{{ name }}</option>
        </select>
      </label>
      <label v-else class="check" :title="solidGroup ? tm.tips.solidInGroup(solidGroup) : tm.tips.solid">
        <input type="checkbox" :checked="!!part.solid || !!solidGroup" :disabled="!!solidGroup" @change="emit('patch', { solid: ($event.target as HTMLInputElement).checked || undefined })">{{ tm.fields.solid }}
      </label>
    </template>

    <label v-if="aircraft" :title="tm.tips.role">{{ tm.fields.role }}
      <select :value="part.role ?? ''" @change="emit('patch', { role: (selectValue($event) || undefined) as ModelPart['role'] })">
        <option value="">{{ tm.noRole }}</option>
        <option v-for="r in PART_ROLES" :key="r" :value="r">{{ tm.roles[r] }}</option>
      </select>
    </label>
    <label v-if="aircraft" :title="tm.tips.moves">{{ tm.fields.moves }}
      <select :value="part.moves ?? ''" @change="emit('patch', { moves: (selectValue($event) || undefined) as ModelPart['moves'] })">
        <option value="">{{ tm.movesWithNone }}</option>
        <option v-for="k in CONTROL_KINDS" :key="k" :value="k">{{ tm.controls[k] }}</option>
      </select>
    </label>
    <label v-if="aircraft && part.shape !== 'group'" :title="tm.tips.mass">{{ tm.fields.mass }}<input type="number" min="0" step="0.01" :value="part.mass" @change="emit('patch', { mass: numberOf($event) || undefined })"></label>

    <label :title="aircraft ? tm.tips.seen : tm.tips.seenPlain">{{ tm.fields.seen }}
      <select :value="part.seen ?? ''" @change="emit('patch', { seen: (selectValue($event) || undefined) as ModelPart['seen'] })">
        <option value="">{{ tm.seenByAll }}</option>
        <option v-for="s in seenBy" :key="s" :value="s">{{ aircraft || s !== 'never' ? tm.seen[s] : tm.seenByNobody }}</option>
      </select>
    </label>

    <div class="buttons">
      <button :title="tm.tips.copyName" @click="emit('do', 'copyName')">{{ tm.copyName }}</button>
      <button :title="tm.tips.duplicate" @click="emit('do', 'duplicate')">{{ tb.duplicate }}</button>
      <button :title="tm.tips.group" @click="emit('do', 'group')">{{ tm.group }}</button>
      <button class="danger" :title="tm.tips.remove" @click="emit('do', 'remove')">{{ tb.remove }}</button>
    </div>
  </section>
</template>

<style scoped src="./panels.css"></style>
<style scoped>
.crumbs { margin: 0 0 6px; }
.crumbs .link { color: #7fb6e6; }
.copy { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-bottom: 6px; }
.row { margin: 3px 0; }
.row select { flex: 1; min-width: 0; }
.xyz label { justify-content: flex-end; }
.levels { display: flex; flex-wrap: wrap; gap: 2px 12px; }
.pairs { display: grid; grid-template-columns: 1fr 1fr; gap: 0 6px; }
.pairs label { min-width: 0; }
details { margin: 6px 0; }
summary { cursor: pointer; }
</style>
