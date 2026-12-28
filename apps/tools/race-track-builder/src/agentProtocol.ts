// What the builder's server asks an open model editor for an agent, and what it answers
// (docs/MODELS.md, "Working with an agent"): editorWindows.ts asks, agentBridge.ts answers.
import type { Vec3 } from '../../../../packages/core/src/math.ts';
import type { Model } from '../../../../packages/core/src/model/model.ts';
import { modelToJson } from '../../../../packages/core/src/model/modelJson.ts';

/** Where a picture is taken from: as the user sees it, or the whole model from a side. */
export const SIDES = ['view', 'front', 'back', 'left', 'right', 'top', 'bottom', 'corner'] as const;
export type Side = typeof SIDES[number];

/** The open model, as it is now. */
export interface EditorState {
  model: Model;
  /** Differs from its file. */
  unsaved: boolean;
  /** It has no file yet. */
  neverSaved: boolean;
  /** The picked part's path. */
  picked: string | null;
  camera: { from: Vec3; to: Vec3 };
}

/** The questions, each with its answer's type. */
export interface Asks {
  state: { ask: object; answer: EditorState };
  /** One step to undo, if the model is still the one of that revision. */
  change: { ask: { revision: string; model: Model }; answer: EditorState };
  open: { ask: { id: string }; answer: EditorState };
  /** Opens a new model, not saved yet. */
  create: { ask: { model: Model; spanishName: string }; answer: EditorState };
  save: { ask: { id: string; spanishName?: string }; answer: EditorState };
  /** An image, as a data address. */
  picture: { ask: { side: Side }; answer: string };
  /** The open model's file was deleted; where it is kept. */
  deleted: { ask: { id: string; kept: string }; answer: EditorState };
}
export type AskName = keyof Asks;
/** Why it was not done: the model is another or has changed, has unsaved changes, does not exist, or a problem in words. */
export type Refusal = 'otherModel' | 'revision' | 'unsaved' | 'noModel' | 'busy' | { problem: string };

/** One question, as sent. */
export type Question = { [K in AskName]: { n: number; name: K; ask: Asks[K]['ask'] } }[AskName];
export type Reply = { n: number; answer: Asks[AskName]['answer'] } | { n: number; refused: Refusal };

/** A model's revision: the same for the same file text (FNV-1a). */
export function revisionOf(model: Model): string {
  let h = 0x811c9dc5;
  for (const c of modelToJson(model)) h = Math.imul(h ^ c.codePointAt(0)!, 0x01000193);
  return (h >>> 0).toString(16).padStart(8, '0');
}
