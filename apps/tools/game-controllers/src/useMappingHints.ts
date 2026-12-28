// Telemetry channel hints and game controller file import/export (extracted from ModelPage.vue).
import { computed, ref, type ComputedRef } from 'vue';
import {
  ACTION_MODE, slug, type BrowserMapping, type ChannelFact, type ControllerDb, type ControllerLayout,
  type ControllerModel, type KnownInput, type MappingFor, type Source,
} from '@f-light/core/controllers/db';
import type { AnyRecord, RecordKind } from '@f-light/core/controllers/edit';
import { channelsFromProfile, profileFromMapping, type SetupChannel } from '@f-light/core/controllers/files';
import type { resolvedChannels } from '@f-light/core/controllers/layouts';
import { systemFromSummary } from '@f-light/core/controllers/system';
import { AUX_CONTROLS, isInputName, type AuxName, type InputName } from '@f-light/core/input';
import { readControllerFile } from '@f-light/core/profile';
import { downloadController } from '@web/ui/controllerFile';
import type { Seen } from './api';
import type { LivePad } from './livePads';
import { appSource, ownerSource, withFacts } from './records';
import { actionGroup, actionName, channelName as nameOf } from './ui';
import type { t } from './i18n';

// --- Channels players saved in the game (telemetry) that the mapping shown doesn't have yet.
export interface Hint {
  action: InputName;
  channel: number;
  sign?: 1 | -1;
  hat?: 'x' | 'y';
  installs: number;
  input?: KnownInput;
}

export interface MappingHintsDeps {
  db: () => ControllerDb;
  modelId: () => string;
  model: ComputedRef<ControllerModel | undefined>;
  layout: ComputedRef<ControllerLayout | undefined>;
  mappings: ComputedRef<BrowserMapping[]>;
  inputs: ComputedRef<KnownInput[]>;
  shown: ComputedRef<BrowserMapping | undefined>;
  reads: ComputedRef<ReturnType<typeof resolvedChannels>>;
  live: ComputedRef<{ pad: LivePad } | null>;
  seen: () => Seen[] | null;
  tr: typeof t.controllerDb;
  ux: typeof t.controllerDb.ux;
  ask: (q: string) => boolean;
  saveMany: (records: [RecordKind, AnyRecord][]) => void;
  importPortable: (text: string, modelId: string) => void;
}

/** Whether a saved setup's browser ("Edge 159 Windows") is on a mapping's engine and OS. */
function sameSystem(browser: string | undefined, w: MappingFor): boolean {
  const s = systemFromSummary(browser);
  return !!s && (!w.browser || w.browser === s.browser) && (!w.os || w.os === s.os);
}

export function useMappingHints(deps: MappingHintsDeps) {
  const channelName = (c: number) => nameOf(c, deps.live.value?.pad.axes ?? deps.shown.value?.when.axes ?? 8);

  const hints = computed<Hint[]>(() => {
    const m = deps.shown.value;
    const seen = deps.seen();
    if (!m || !seen) return [];
    const names = new Set(deps.layout.value?.names);
    const tally = new Map<string, Hint>();
    const setups = seen
      .filter((row) => names.has(row.key) || row.ids.some((id) => names.has(id)))
      .flatMap((row) => row.saved)
      .filter((setup) => m.when.axes === undefined || setup.axes === undefined || setup.axes === m.when.axes);
    // Browsers of another engine or OS can number the same controller's channels differently:
    // setups saved on this mapping's system come first, and alone when there are any.
    const here = setups.filter((setup) => sameSystem(setup.browser, m.when));
    for (const setup of here.length ? here : setups) {
      for (const [action, b] of Object.entries(setup.layout ?? {})) {
        if (!isInputName(action) || typeof b?.channel !== 'number') continue;
        const k = `${action}:${b.channel}:${b.hat ?? ''}`;
        const h = tally.get(k) ?? { action, channel: b.channel, ...(b.sign === -1 && { sign: -1 as const }), ...(b.hat && { hat: b.hat }), installs: 0 };
        h.installs += setup.installs;
        tally.set(k, h);
      }
    }
    // What is mapped here wins: a suggestion only fills an input with no channel yet, on a free channel.
    const held = new Set(deps.reads.value.map((c) => c.channel));
    return [...tally.values()]
      .map((h) => ({ ...h, input: deps.inputs.value.find((i) => i.actions.some((a) => a.name === h.action)) }))
      .sort((a, b) => b.installs - a.installs || a.channel - b.channel)
      // Setups that disagree: keep the channel most setups chose for each action.
      .filter((h, i, list) => list.findIndex((x) => x.action === h.action) === i)
      .filter((h) => !held.has(h.channel) && !(h.input && (m.absent?.includes(h.input.id) || deps.reads.value.some((c) => c.input === h.input!.id))));
  });

  /** The suggestion for an input with no channel here; the ones for actions no input has. */
  const hintFor = (id: string) => hints.value.find((h) => h.input?.id === id);
  const hintTexts = computed(() => new Map(hints.value.flatMap((h) => (h.input ? [[h.input.id, { channel: channelName(h.channel), installs: h.installs }] as const] : []))));
  const newInputHints = computed(() => hints.value.filter((h) => !h.input));

  /** Maps actions to channels in a mapping, as guessed: each to the input that has the action, or to a
   *  new input named after it. */
  function mapActions(m: BrowserMapping, list: (SetupChannel | Hint)[], sourceOf: (h: SetupChannel | Hint) => Source) {
    if (!list.length) return;
    const out: [RecordKind, AnyRecord][] = [];
    const facts: ChannelFact[] = [];
    const made: KnownInput[] = [];
    const modelId = deps.modelId();
    for (const h of list) {
      const src = sourceOf(h);
      let input = ('input' in h ? h.input : undefined) ?? deps.inputs.value.find((i) => i.actions.some((a) => a.name === h.action)) ?? made.find((i) => i.actions.some((a) => a.name === h.action));
      if (!input) {
        const label = actionName(h.action);
        let id = `${modelId}/${slug(label)}`;
        while (deps.inputs.value.some((i) => i.id === id) || made.some((i) => i.id === id)) id += '-2';
        const axes = m.when.axes ?? deps.live.value?.pad.axes;
        const kind: KnownInput['kind'] = axes !== undefined && h.channel >= axes ? 'button'
          : actionGroup(h.action) === 'sticks' ? 'stick' : AUX_CONTROLS[h.action as AuxName].kind === 'lever' ? 'slider' : 'switch';
        input = {
          id, modelId, label, kind, order: deps.inputs.value.length + made.length + 1,
          actions: [{ name: h.action, status: 'guessed', sources: [src] }], status: 'guessed', sources: [src], editedBy: 'owner', updatedAt: 0,
        };
        made.push(input);
        out.push(['input', input]);
      }
      facts.push({
        input: input.id, channel: h.channel, ...(h.hat && { hat: h.hat }), ...(h.sign === -1 && { sign: -1 as const }),
        ...('rest' in h && h.rest !== undefined && { rest: Math.round(h.rest * 1000) / 1000 }), status: 'guessed', sources: [src],
      });
    }
    out.push(['mapping', withFacts(deps.db(), m, facts)]);
    deps.saveMany(out);
  }

  /** Maps each hint into the mapping shown, as guessed: to the input with that action, or a new one. */
  const useHints = (list: Hint[]) => deps.shown.value && mapActions(deps.shown.value, list.map((h) => ({ ...h, input: h.input ?? undefined })),
    (h) => appSource(`telemetry: ${(h as Hint).installs} saved setups, ${h.action} on ${channelName(h.channel)}`));

  // --- Game controller files: a mapping as a setup the game loads, and a setup read back.
  const fileNote = ref('');
  function exportFile(m: BrowserMapping) {
    const l = deps.layout.value, c = deps.model.value;
    if (!l || !c) return;
    const key = l.names[0] ?? l.id;
    downloadController(key, profileFromMapping(deps.db(), m, c, ACTION_MODE), `${c.name} ${key}`);
  }

  let importInto: string | undefined;
  const fileInput = ref<HTMLInputElement>();
  const portableInput = ref<HTMLInputElement>();

  function setImportInto(id: string | undefined) {
    importInto = id;
  }

  async function importPortableFile(e: Event) {
    const el = e.target as HTMLInputElement;
    const file = el.files?.[0];
    el.value = '';
    if (!file) return;
    try {
      deps.importPortable(await file.text(), deps.modelId());
    } catch (error) {
      fileNote.value = `${deps.tr.portableImportFailed} ${String(error)}`;
    }
  }

  async function importFile(e: Event) {
    const el = e.target as HTMLInputElement;
    const file = el.files?.[0];
    el.value = '';
    const m = deps.mappings.value.find((x) => x.id === importInto);
    if (!file || !m) return;
    const read = readControllerFile(await file.text(), file.name);
    if (!read?.controller.mapping) { fileNote.value = deps.ux.importUnreadable(file.name); return; }
    const { list, split } = channelsFromProfile(read.controller);
    const name = file.name.slice(0, 80);
    const pad = read.controller.madeOn?.pad;
    const other = pad && ((m.when.axes !== undefined && pad.axes !== m.when.axes) || (m.when.buttons !== undefined && pad.buttons !== m.when.buttons));
    if (other && !deps.ask(deps.ux.importOtherCounts(pad.axes, pad.buttons))) return;
    const axes = m.when.axes ?? pad?.axes ?? 8;
    mapActions(m, list, (h) => ownerSource(`imported ${name}: ${h.action} on ${nameOf(h.channel, axes)}`));
    fileNote.value = deps.ux.imported(list.length, name) + (split.length ? ' ' + deps.ux.importSplit(split.map(actionName).join(', ')) : '');
  }

  return {
    channelName,
    hints,
    hintFor,
    hintTexts,
    newInputHints,
    useHints,
    mapActions,
    fileNote,
    exportFile,
    fileInput,
    portableInput,
    setImportInto,
    importPortableFile,
    importFile,
  };
}
