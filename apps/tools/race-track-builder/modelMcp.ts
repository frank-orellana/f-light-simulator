// The model editor for an agent on this PC, at /mcp of the builder's dev server (docs/MODELS.md,
// "Working with an agent"). What is open in an editor is read and changed there, so it can be undone
// and nothing is written behind it; the rest, and all of it with no editor open, in the files.
import { readFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { toNodeHandler } from '@modelcontextprotocol/node';
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { newModel } from '../../../packages/core/src/model/edits.ts';
import { searchCatalogue, usesOf, wordsOfId } from '../../../packages/core/src/model/catalogue.ts';
import { MODEL_CATEGORIES, ModelError, parseModel, type Model, type ModelPart } from '../../../packages/core/src/model/model.ts';
import { MODEL_ID, modelToJson } from '../../../packages/core/src/model/modelJson.ts';
import { modelBounds } from '../../../packages/core/src/model/solids.ts';
import { Refused, type EditorWindow, type EditorWindows } from './editorWindows.ts';
import { applyEdits, Edit, FORMAT } from './modelEdits.ts';
import { deleteModel, isTaken, listModels, ModelInUse, saveModel, type ModelDirs } from './modelFiles.ts';
import { spanishNames } from './modelNamesFile.ts';
import { revisionOf, SIDES, type EditorState, type Refusal } from './src/agentProtocol.ts';
import { withGameKind } from './src/forestTrees.ts';
import { fromThisPc } from './thisPc.ts';

export interface ModelMcpOptions {
  dirs: ModelDirs;
  windows: EditorWindows;
  /** The maps and courses, with what they place. */
  places: () => Parameters<typeof usesOf>[0];
  /** The editor's address. */
  url: () => string;
}

const WHY: Record<Exclude<Refusal, object>, string> = {
  otherModel: 'the editor shows another model by now: call selection',
  revision: 'the model has changed since that revision, perhaps by the user: call read_model again',
  unsaved: 'the open model has unsaved changes, which this would lose: save_model first, or ask the user',
  noModel: 'no such model: call list_models',
  busy: 'the editor is saving: try again',
};
const FILE_WHY: Record<string, string> = {
  id: 'an id is a lower case letter, then letters and digits', taken: 'there is a model or road with this id already',
  name: 'a new model needs spanishName', nameTaken: 'another model has this Spanish name',
};
const textOf = (e: unknown): string => {
  if (e instanceof Refused) return typeof e.why === 'string' ? WHY[e.why] : FILE_WHY[e.why.problem] ?? e.why.problem;
  if (e instanceof ModelError) return e.problems.join('; ');
  const text = e instanceof Error ? e.message : String(e);
  return FILE_WHY[text] ?? text;
};

const instructions = (folder: string) => `The 3D models of a flight simulator, and its model editor. The user watches the editor: what you change there shows at once and can be undone, and is only written by save_model. With no editor open, each change is written at once.
The files changed are those of ${folder}: if you work in another copy of the repo, tell the user before you change any.
Usual order: create_model or open_model, read_model, edit_model, picture (look at it, from more than one side), save_model. Every edit needs the revision last given. Work in small steps, and look before you say it is done.`;

const sizeOf = (model: Model) => {
  const { min, max } = modelBounds(model);
  return min.map((v, i) => Math.round((max[i] - v) * 1000) / 1000);
};
const copiesIn = (parts: readonly ModelPart[]): string[] => parts.flatMap((p) => (p.shape === 'group' ? [...(p.from ? [p.from] : []), ...copiesIn(p.parts)] : []));

const id = z.string().describe("The model's id, such as 'crawlTunnel'");
const revision = z.string().describe('From read_model or the last answer');
const spanishName = z.string().describe("The model's name in Spanish, for the user's catalogue, such as 'Túnel de gateo'. In English it is the id as words");
const category = z.enum(MODEL_CATEGORIES);

/** The tools, on these files and windows. */
export function modelTools({ dirs, windows, places, url }: ModelMcpOptions): McpServer {
  const server = new McpServer({ name: 'f-light-models', version: '1.0.0' }, { instructions: instructions(dirs.models) });
  const text = (value: unknown) => ({ content: [{ type: 'text' as const, text: typeof value === 'string' ? value : JSON.stringify(value) }] });
  /** What a tool throws, as an answer the agent can act on. */
  const tried = async <T>(work: () => Promise<T>) => {
    try {
      return await work();
    } catch (e) {
      return { ...text(textOf(e)), isError: true };
    }
  };

  const fileOf = (wanted: string): Model => {
    const json = listModels(dirs.models).find((m) => (m as { id?: unknown }).id === wanted);
    if (!json) throw new Refused('noModel');
    return parseModel(json);
  };
  const editor = async () => (await windows()).at(0);
  const openEditor = async () => {
    const found = await editor();
    if (!found) throw new Error(`the model editor is not open: ask the user to open ${url()}, or the same page on a paired phone`);
    return found;
  };
  /** The model where it is now: in the editor, or its file. */
  const find = async (wanted: string): Promise<{ model: Model; open?: EditorWindow; state?: EditorState }> => {
    const open = await editor(), state = await open?.ask('state', {});
    return state?.model.id === wanted ? { model: state.model, open, state } : { model: fileOf(wanted), open };
  };
  const about = (model: Model, state?: EditorState) => ({
    id: model.id, revision: revisionOf(model), ...(state ? { openInEditor: true, unsaved: state.unsaved } : { openInEditor: false }), size: sizeOf(model),
  });
  const aboutState = (state: EditorState) => about(state.model, state);

  server.registerTool('list_models', {
    description: 'Finds built-in models by words of their name or category, with their size (width, height, length in m) and the maps, courses and models that use them.',
    inputSchema: z.object({ query: z.string().optional(), category: category.optional(), limit: z.number().int().positive().default(40) }),
    annotations: { readOnlyHint: true },
  }, async ({ query = '', category: only, limit }) => tried(async () => {
    const wrong: string[] = [], models = listModels(dirs.models).flatMap((json) => {
      try {
        return [parseModel(json)];
      } catch (e) {
        wrong.push(`${String((json as { id?: unknown } | null)?.id)}: ${textOf(e)}`);
        return [];
      }
    });
    const spanish = spanishNames(readFileSync(dirs.names, 'utf8')), uses = usesOf(places());
    const copies = new Map<string, string[]>();
    for (const m of models) for (const from of new Set(copiesIn(m.parts))) copies.set(from, [...(copies.get(from) ?? []), m.id]);
    // Both names find it.
    const entries = models.map((m) => ({ id: m.id, name: withGameKind(m.id, `${wordsOfId(m.id)} / ${spanish[m.id] ?? '-'}`), category: m.category, categoryName: m.category, model: m }));
    const found = searchCatalogue(entries, query, only);
    return text({
      found: found.length,
      models: found.slice(0, limit).map(({ id: one, name, category: of, model }) => ({ id: one, name, category: of, size: sizeOf(model), usedBy: [...(uses.get(one) ?? []), ...(copies.get(one) ?? [])] })),
      ...(wrong.length ? { unreadable: wrong } : {}),
    });
  }));

  server.registerTool('selection', {
    description: "What the user sees in the editor: the open model, the picked part's path, the camera, and whether there are unsaved changes; and where that editor is open (on). With several open, on this PC and paired phones or tablets, the one last touched answers all tools: to change another, the user touches it.",
    annotations: { readOnlyHint: true },
  }, async () => tried(async () => {
    const open = await openEditor(), state = await open.ask('state', {});
    return text({ ...aboutState(state), on: open.on, neverSaved: state.neverSaved, picked: state.picked, camera: state.camera });
  }));

  server.registerTool('open_model', {
    description: 'Shows a model in the editor. Refused while the open one has unsaved changes.',
    inputSchema: z.object({ id }),
  }, async ({ id: wanted }) => tried(async () => text(aboutState(await (await openEditor()).ask('open', { id: wanted })))));

  server.registerTool('read_model', {
    description: 'A model as it is now, saved or not: its revision, and its JSON with a part to a line. What the fields mean is in edit_model.',
    inputSchema: z.object({ id: id.optional().describe('Left out: the one open in the editor') }),
    annotations: { readOnlyHint: true },
  }, async ({ id: wanted }) => tried(async () => {
    const state = wanted === undefined ? await (await openEditor()).ask('state', {}) : undefined;
    const found = state ? { model: state.model, state } : await find(wanted!);
    return text(`${JSON.stringify(about(found.model, found.state))}\n${modelToJson(found.model)}`);
  }));

  server.registerTool('create_model', {
    description: 'A new model: a grey box of 1 m to change, or to remove once there is another part (the last part of a model stays), or a copy of another. It opens in the editor, unsaved; with no editor open, its file is written at once. Refused while the open model has unsaved changes.',
    inputSchema: z.object({ id: z.string().describe("Lower case letter, then letters and digits; its English name is made from it: 'crawlTunnel' is 'Crawl tunnel'"), spanishName, category, copyOf: z.string().optional().describe('The id of the model to copy') }),
  }, async ({ id: wanted, spanishName: name, category: of, copyOf }) => tried(async () => {
    if (!MODEL_ID.test(wanted)) throw new Error('id');
    if (isTaken(dirs, wanted)) throw new Error('taken');
    if (!name.trim()) throw new Error('name');
    if (Object.values(spanishNames(readFileSync(dirs.names, 'utf8'))).includes(name.trim())) throw new Error('nameTaken');
    const { model: from, open } = copyOf === undefined ? { model: newModel(wanted), open: await editor() } : await find(copyOf);
    const model = parseModel({ ...from, id: wanted, category: of });
    if (open) return text(aboutState(await open.ask('create', { model, spanishName: name.trim() })));
    saveModel(dirs, wanted, modelToJson(model), name);
    return text({ ...about(model), written: true });
  }));

  server.registerTool('edit_model', {
    description: 'Changes a model by a list of edits: all of them, or none if one is wrong. In the editor it is one step for the user to undo, not saved yet; with no editor open, the file is written. Answers with the new revision and the paths of new parts. The format of parts is under edits.',
    inputSchema: z.object({ id, revision, edits: z.array(Edit).min(1).describe(`Made in order.\n${FORMAT}`) }),
  }, async ({ id: wanted, revision: seen, edits }) => tried(async () => {
    const { model, open, state } = await find(wanted);
    if (open && !state) throw new Error('the editor shows another model: open_model first');
    if (revisionOf(model) !== seen) throw new Refused('revision');
    const next = applyEdits(model, edits, fileOf);
    if (open) return text({ ...aboutState(await open.ask('change', { revision: seen, model: next.model })), made: next.made });
    saveModel(dirs, wanted, modelToJson(next.model));
    return text({ ...about(next.model), made: next.made, written: true });
  }));

  server.registerTool('picture', {
    description: 'A picture of the open model: as the user sees it now (view), or all of it from a side. A grey figure of 1.8 m stands to its right for scale, if the user shows it (not from left and right); the ground has a line each metre.',
    inputSchema: z.object({ side: z.enum(SIDES).default('view').describe("front: from ahead of it; left, right: its own; corner: from the front right, a little above") }),
    annotations: { readOnlyHint: true },
  }, async ({ side }) => tried(async () => {
    const image = await (await openEditor()).ask('picture', { side }), [, mimeType, data] = /^data:([^;]+);base64,(.*)$/s.exec(image)!;
    return { content: [{ type: 'image' as const, mimeType, data }] };
  }));

  server.registerTool('save_model', {
    description: "Writes the editor's model to its file and its glTF files; a new one also into the game's list of models.",
    inputSchema: z.object({ id, spanishName: spanishName.optional().describe('Only for a new model that the user began without one') }),
  }, async ({ id: wanted, spanishName: name }) => tried(async () => {
    const { model, open, state } = await find(wanted);
    if (open && state) return text(aboutState(await open.ask('save', { id: wanted, spanishName: name })));
    return text({ ...about(model), note: 'not open in the editor: its file already has everything' });
  }));

  server.registerTool('delete_model', {
    description: 'Deletes a model with its files. Refused while a map, course, aircraft or other model uses it, and while it is open with unsaved changes. Its files are kept in a folder, which the answer names. Only when the user asked for it.',
    inputSchema: z.object({ id, mentionsChecked: z.boolean().default(false).describe('True only after a refusal that listed lines of code with its name, and you read them: none needs the model') }),
    annotations: { destructiveHint: true },
  }, async ({ id: wanted, mentionsChecked }) => tried(async () => {
    const open: EditorWindow[] = [];
    for (const window of await windows()) {
      const state = await window.ask('state', {});
      if (state.model.id !== wanted) continue;
      if (state.unsaved) throw new Refused('unsaved');
      open.push(window);
    }
    try {
      const { kept, files } = deleteModel(dirs, wanted, mentionsChecked);
      for (const window of open) await window.ask('deleted', { id: wanted, kept });
      return text({ deleted: wanted, files, kept });
    } catch (e) {
      if (!(e instanceof ModelInUse)) throw e;
      const { uses, mentions } = e.references;
      throw new Error(uses.length ? `Not deleted: it is used by ${uses.join('; ')}` : `Not deleted: these lines have its name. Read them, and if none needs the model, call again with mentionsChecked:\n${mentions.join('\n')}`);
    }
  }));

  return server;
}

/** The endpoint, for programs on this PC alone: a paired device, or a web page here, is refused. */
export function modelMcp(options: ModelMcpOptions) {
  const handle = toNodeHandler(createMcpHandler(() => modelTools(options)));
  return (req: IncomingMessage, res: ServerResponse) => {
    if (fromThisPc(req)) return void handle(req, res);
    res.statusCode = 403;
    res.end();
  };
}
