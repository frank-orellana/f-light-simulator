// Checklists as training steps (checklists.ts): one step per item of a phase, so a lesson can
// walk a full-size pilot through it. An item the game can see is done when the controls show
// it (flaps up, parking brake off); the others are read, and pass after a few seconds. The
// words are the checklist's own (promptKey `checklist.<kind>.<phase>.<item>`), with the key
// that does it. Not graded: a lesson's points stay with its flying.
import { CHECKLISTS, type ChecklistKind } from '../checklists.ts';
import type { ControlHint, LessonStep, StepGoal } from '../training.ts';

/** Seconds an item stays up once done, so it can be read even when it already was. */
export const CHECKLIST_ITEM_SHOW = 1;
/** Seconds an item the game cannot check stays up. */
export const CHECKLIST_ITEM_READ = 2.5;

const control = (name: Extract<StepGoal, { kind: 'control' }>['control'], limits: { min?: number; max?: number; absMin?: number }): StepGoal =>
  ({ kind: 'control', control: name, ...limits });

/** What shows an item done, by checklist and item id; missing: read only. */
const CHECKS: Record<ChecklistKind, Record<string, { goal: StepGoal; hint?: ControlHint }>> = {
  airplane: {
    engine: { goal: control('engineStop', { max: 0 }) },
    parkingBrake: { goal: control('parkingBrake', { max: 0 }) },
    flaps: { goal: control('flaps', { max: 0.34 }) }, // up or the first of 3 notches
    controls: {
      goal: { kind: 'all', sequential: true, goals: [control('roll', { absMin: 0.4 }), control('pitch', { absMin: 0.4 })] },
      hint: { control: 'roll', direction: 0 },
    },
    throttle: { goal: control('throttle', { min: 0.95 }), hint: { control: 'throttle', direction: 1 } },
    flapsUp: { goal: control('flaps', { max: 0.01 }) },
    power: { goal: control('throttle', { max: 0.6 }), hint: { control: 'throttle', direction: -1 } },
    landingFlaps: { goal: control('flaps', { min: 0.3 }) },
    brakes: { goal: control('brake', { min: 0.5 }) },
    flapsAway: { goal: control('flaps', { max: 0.01 }) },
    park: { goal: control('parkingBrake', { min: 1 }) },
  },
  helicopter: {
    collectiveDown: { goal: control('collective', { max: 0.05 }), hint: { control: 'collective', direction: -1 } },
    pedals: { goal: control('yaw', { min: -0.1, max: 0.1 }) },
    collectiveFull: { goal: control('collective', { max: 0.02 }), hint: { control: 'collective', direction: -1 } },
  },  seaplane: {}, // no lesson has it
};

/** Whether the game can see an item done (else it is read). */
export const checklistItemChecked = (kind: ChecklistKind, item: string) => item in CHECKS[kind];

/** The steps for one phase of a checklist, in its order; none for an unknown phase. */
export function checklistSteps(kind: ChecklistKind, phase: string): LessonStep[] {
  const found = (CHECKLISTS[kind] as readonly { id: string; items: readonly { id: string }[] }[]).find((p) => p.id === phase);
  if (!found) return [];
  return found.items.map((item): LessonStep => {
    const check = CHECKS[kind][item.id];
    return {
      id: `checklist-${phase}-${item.id}`,
      promptKey: `checklist.${kind}.${phase}.${item.id}`,
      scoreWeight: 0, // a walk-through, not graded: the lesson's 100 points stay its flying's
      hintAfter: 8,
      ...(check?.hint ? { controlHint: check.hint } : {}),
      goal: check
        ? { kind: 'all', goals: [check.goal], holdSeconds: CHECKLIST_ITEM_SHOW }
        : { kind: 'wait', seconds: CHECKLIST_ITEM_READ },
    };
  });
}
