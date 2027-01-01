// The action each input of a known controller starts with, and on what that rests, as the list in docs/CONTROLLER_DB.md
// ("Default actions"), out of the data itself (core data/controllers/shipped.json and seed.json):
//   pnpm controllers defaults    writes the list again, and says where the data, the table in CONTROLLERS.md and the gamepads disagree
// Its test (controllerDefaults.test.ts) fails on a list that is out of date, and on a disagreement it does not know.
import { readFileSync, writeFileSync } from 'node:fs';
import type { ControllerDb, ControllerModel, InputAction, KnownInput } from '../packages/core/src/controllers/db.ts';
import { inputsOf } from '../packages/core/src/controllers/db.ts';
import { gamepadParts } from '../packages/core/src/controllers/gamepadParts.ts';
import { resolvedChannels } from '../packages/core/src/controllers/layouts.ts';
import { controlsFromMapping } from '../packages/core/src/controllers/match.ts';
import { SEED_DB } from '../packages/core/src/controllers/seed.ts';
import { SHIPPED_DB } from '../packages/core/src/controllers/shipped.ts';
import type { InputName } from '../packages/core/src/input.ts';
import { help } from './help.ts';

const DB_DOC = new URL('../docs/CONTROLLER_DB.md', import.meta.url), TABLE_DOC = new URL('../docs/CONTROLLERS.md', import.meta.url);
const START = '<!-- pnpm controllers defaults writes from here -->\n', END = '<!-- to here -->\n';
const XBOX = 'xbox-one-game-controller-ptj3id';

/** Where a model's defaults are: the game's own file, or else the looked-up ones, which fly nobody yet. */
const dbOf = (id: string): ControllerDb => (SHIPPED_DB.models.some((m) => m.id === id) ? SHIPPED_DB : SEED_DB);
const shortId = (input: KnownInput) => input.id.slice(input.id.indexOf('/') + 1);
const said = ({ name, way }: Pick<InputAction, 'name' | 'way'>) => `${name}${way ? (way > 0 ? ' +' : ' −') : ''}`;
const actionsSaid = (input: KnownInput | undefined) => input?.actions.map(said).join(', ') || 'nothing';

/**
 * The actions of an input that fly in none of its controller's mappings: another input took them, or it cannot drive them. Not
 * the collective on the throttle's input: with none bound, a helicopter's collective is the throttle stick.
 */
function unused(db: ControllerDb, input: KnownInput): InputName[] {
  const mappings = db.mappings.filter((m) => db.layouts.some((l) => l.id === m.layoutId && l.modelId === input.modelId))
    .map((m) => ({ made: controlsFromMapping(db, m, 2), on: new Set(resolvedChannels(db, m).filter((c) => c.input === input.id).map((c) => c.channel)) })).filter(({ on }) => on.size);
  if (!mappings.length) return [];
  const withThrottle = input.actions.some((a) => a.name === 'throttle');
  return input.actions.map((a) => a.name).filter((name) => !(name === 'collective' && withThrottle) && !mappings.some(({ made, on }) => {
    const b = made[name];
    return b && (on.has(b.channel) || (b.opposite && on.has(b.opposite.channel)));
  }));
}

const RESTS = { guessed: 'guess', looked_up: 'looked up', tested: 'tested', shipped: 'tested' } as const;
/** What a default rests on: how sure, and the pages, the docs or Frank's word. */
function restsOn(a: InputAction): string {
  const from = a.sources.map((s) => (s.kind === 'web' ? `[${s.title ?? new URL(s.url!).hostname}](${s.url})`
    : s.kind === 'owner' ? `Frank, ${s.at}${s.note ? `: ${s.note}` : ''}` : s.kind === 'doc' ? (/By type/.test(s.note ?? '') ? 'By type' : 'CONTROLLERS.md') : 'named so in the browser'));
  return `${RESTS[a.status]}: ${[...new Set(from)].join('; ')}`;
}

const AXES: Record<string, string> = { 'left-x': 'left stick, left/right', 'left-y': 'left stick, up/down', 'right-x': 'right stick, left/right', 'right-y': 'right stick, up/down' };
const cell = (text: string) => text.replaceAll('|', '\\|').replaceAll('\n', ' ');
function tableOf(model: ControllerModel): string {
  const db = dbOf(model.id), parts = gamepadParts(db, model.id);
  /** "Axis 1" says nothing to a reader. */
  const label = (input: KnownInput) => (/^Axis \d+$/.test(input.label) ? `${input.label} (${AXES[parts.get(input.id) ?? ''] ?? '?'})` : input.label);
  return ['| Input | Starts as | Rests on |', '| --- | --- | --- |', ...inputsOf(db, model.id).map((input) => {
    const never = unused(db, input), rests = new Map<string, InputAction[]>();
    for (const a of input.actions) rests.set(restsOn(a), [...rests.get(restsOn(a)) ?? [], a]);
    const why = [...rests].map(([text, of]) => (rests.size > 1 ? `${of.map((a) => a.name).join(', ')}: ${text}` : text)).join('. ');
    return `| ${cell(label(input))} | ${input.actions.map((a) => (never.includes(a.name) ? `~~${said(a)}~~` : said(a))).join(', ') || 'nothing'} | ${cell(why)} |`;
  })].join('\n');
}

/** One place where two of them say something else. id: short and lasting, for the test. */
export interface Disagreement { id: string; text: string }

/** What the "By type" table asks of an input, for the controllers we have: its words, and whether an input is that. */
const radio = { two: (i: KnownInput) => i.kind === 'switch' && i.positions === 2, three: (i: KnownInput) => i.kind === 'switch' && i.positions === 3 };
const button = (i: KnownInput) => i.kind === 'button' || i.kind === 'trigger';
/** The collective, unbound, is the throttle stick. */
const throttle = (i: KnownInput) => i.actions.some((a) => a.name === 'throttle');
type Rule = [says: string, is: (input: KnownInput, part: string | undefined) => boolean];
const BY_TYPE: Record<string, { model: string; rules: Record<string, [column: InputName, ...Rule]> }> = {
  Radio: { model: 'radiomaster-pocket', rules: {
    'Flight mode': ['flightMode', '3-position switch', radio.three],
    Arm: ['arm', '2-position switch out of easy reach', radio.two],
    Flaps: ['flaps', '3-position switch or knob', (i) => radio.three(i) || i.kind === 'knob'],
    Gear: ['gear', '2-position switch', radio.two],
    Collective: ['collective', 'the throttle stick', throttle],
    'Throttle hold': ['throttleHold', '2-position switch', radio.two],
    Reset: ['reset', 'momentary switch or button', button],
    'Change view': ['view', 'momentary button', button],
  } },
  Gamepad: { model: XBOX, rules: {
    Throttle: ['throttle', 'left stick up/down, or right trigger', (_, part) => part === 'left-y' || part === 'rt'],
    Yaw: ['yaw', 'left stick left/right, or shoulder buttons', (_, part) => part === 'left-x' || part === 'lb' || part === 'rb'],
    Pitch: ['pitch', 'right stick up/down', (_, part) => part === 'right-y'],
    Roll: ['roll', 'right stick left/right', (_, part) => part === 'right-x'],
    'Flight mode': ['flightMode', 'shoulder button, Press steps', (_, part) => part === 'lb' || part === 'rb'],
    Arm: ['arm', 'Start / Menu', (_, part) => part === 'menu'],
    Flaps: ['flaps', 'd-pad up/down', (_, part) => part === 'up' || part === 'down'],
    Gear: ['gear', 'a face button', (_, part) => /^[abxy]$/.test(part ?? '')],
    Collective: ['collective', 'left stick up/down', throttle],
    'Throttle hold': ['throttleHold', 'shoulder button', (_, part) => part === 'lb' || part === 'rb'],
    Reset: ['reset', 'Back / View', (_, part) => part === 'view'],
    'Change view': ['view', 'top face button', (_, part) => part === 'y'],
  } },
  'Flight stick': { model: 'thrustmaster-tflight-hotas-one', rules: {
    Throttle: ['throttle', 'slider or throttle lever', (i) => i.kind === 'slider'],
    Yaw: ['yaw', 'twist, else two base buttons', (i) => shortId(i) === 'twist'],
    'Flight mode': ['flightMode', 'base button, Press steps', button],
    Arm: ['arm', 'base button away from the thumb', button],
    Flaps: ['flaps', 'two base buttons', button],
    Gear: ['gear', 'base button', button],
    Collective: ['collective', 'slider', throttle],
    'Throttle hold': ['throttleHold', 'base button', button],
    Reset: ['reset', 'base button', button],
    'Change view': ['view', 'hat', (i) => i.kind === 'hat'],
  } },
};

/** The "By type" table of CONTROLLERS.md: column, then row. */
function byType(): Map<string, Map<string, string>> {
  const text = readFileSync(TABLE_DOC, 'utf8'), rows = text.slice(text.indexOf('\n### By type\n')).split('\n').filter((line) => line.startsWith('|'));
  const end = rows.findIndex((line, n) => n > 1 && /^\|\s*-/.test(line)), cells = (end < 0 ? rows : rows.slice(0, end - 1)).map((line) => line.split('|').slice(1, -1).map((c) => c.trim()));
  const [head, , ...body] = cells;
  return new Map(head.slice(1).map((type, n) => [type, new Map(body.map((row) => [row[0], row[n + 1]]))]));
}

/** Everywhere two of them disagree. */
export function disagreements(): Disagreement[] {
  const out: Disagreement[] = [];
  const nameOf = (id: string) => dbOf(id).models.find((m) => m.id === id)!.name;
  // The game's own file against the looked-up one: loading the seed elsewhere gives other defaults.
  for (const model of SHIPPED_DB.models) for (const input of inputsOf(SHIPPED_DB, model.id)) {
    const seed = SEED_DB.inputs.find((i) => i.id === input.id);
    if (seed && actionsSaid(seed) !== actionsSaid(input)) out.push({ id: `seed ${input.id}`, text: `**${model.name}, ${input.label}:** the game has ${actionsSaid(input)}; the seed has ${actionsSaid(seed)}.` });
  }
  // Every pad in the browsers' standard layout flies as the shipped one (controllers/defaults.ts, standardMatch), whatever its own page says.
  const xbox = new Map(inputsOf(SHIPPED_DB, XBOX).map((i) => [gamepadParts(SHIPPED_DB, XBOX).get(i.id), i]));
  const standard = SEED_DB.models.filter((m) => SEED_DB.mappings.some((x) => x.when.standard && x.when.axes === 4 && SEED_DB.layouts.some((l) => l.id === x.layoutId && l.modelId === m.id)));
  for (const model of standard) {
    if (inputsOf(SEED_DB, model.id).filter((i) => i.kind === 'stick').length < 4) continue; // a lone Joy-Con: another layout on purpose
    const parts = gamepadParts(SEED_DB, model.id), other: string[] = [];
    for (const input of inputsOf(SEED_DB, model.id)) {
      const its = xbox.get(parts.get(input.id)); // none: a button that only some pads have
      // On the d-pad the way may be left out: it is its own (match.ts, actionWay). The collective is the throttle stick either way.
      const words = (i: KnownInput) => i.actions.filter((a) => a.name !== 'collective').map(said).join(', ').replaceAll(/(look\w+) [+−]/g, '$1') || 'nothing';
      if (its && words(its) !== words(input)) other.push(`${input.label} ${words(input)}, not ${words(its)}`);
    }
    if (other.length) out.push({ id: `standard ${model.id}`, text: `**${model.name}, in the seed:** ${other.length} of its ${parts.size} inputs start as something else than on every gamepad in the standard layout: ${other.join('; ')}.` });
  }
  // The table.
  const table = byType();
  for (const [type, { model, rules }] of Object.entries(BY_TYPE)) {
    const db = dbOf(model), parts = gamepadParts(db, model);
    for (const [row, [name, says, is]] of Object.entries(rules)) {
      const cellText = table.get(type)?.get(row);
      if (cellText !== says) throw new Error(`CONTROLLERS.md, By type: ${row} on a ${type} is now "${cellText}", and scripts/controller-defaults.ts still checks for "${says}".`);
      const having = inputsOf(db, model).filter((i) => i.actions.some((a) => a.name === name || (name === 'collective' && a.name === 'throttle')) && !unused(db, i).includes(name));
      if (having.length && having.every((i) => is(i, parts.get(i.id)))) continue;
      out.push({ id: `table ${type} ${name}`, text: `**${row} on a ${type.toLowerCase()}:** the table says ${says}; the ${nameOf(model)} has it ${having.length ? `on ${having.map((i) => i.label).join(' and ')}` : 'nowhere'}.` });
    }
  }
  // A default that never flies.
  for (const db of [SHIPPED_DB, SEED_DB]) for (const input of db.inputs) {
    if (db === SEED_DB && dbOf(input.modelId) === SHIPPED_DB) continue;
    for (const name of unused(db, input)) out.push({ id: `unused ${input.id} ${name}`, text: `**${db.models.find((m) => m.id === input.modelId)!.name}, ${input.label}:** ${name} is listed but never flies: an input before it has it, or this one cannot drive it.` });
  }
  return out;
}

/** The list, as it stands between its two marks in docs/CONTROLLER_DB.md. */
export function defaultsList(): string {
  const models = [...SHIPPED_DB.models, ...SEED_DB.models.filter((m) => dbOf(m.id) === SEED_DB)];
  const part = (m: ControllerModel) => `#### ${m.name}${m.id === XBOX ? ', and every gamepad in the standard layout' : ''}\n\n${tableOf(m)}\n`;
  const flies = (m: ControllerModel) => dbOf(m.id) === SHIPPED_DB, inGame = SHIPPED_DB.inputs.flatMap((i) => i.actions);
  const count = (...statuses: InputAction['status'][]) => inGame.filter((a) => statuses.includes(a.status)).length;
  return `### In the game

Of these ${inGame.length} defaults, ${count('tested', 'shipped')} are marked tested, ${count('looked_up')} looked up and ${count('guessed')} a guess. Which channel each input arrives on is another matter: that was recorded on the real controllers.

${models.filter(flies).map(part).join('\n')}
### Looked up, in the seed only

Nobody flies these yet, but for the Quest 3 remotes in developers' builds. A Switch Pro or a pair of Joy-Cons in the standard layout
flies as the Xbox pad above; a lone Joy-Con and the Emax E8 start with nothing and are set up by hand. The seed's own Xbox-style pad is left out: the one above took its place.

${models.filter((m) => !flies(m) && m.id !== 'xinput-gamepad').map(part).join('\n')}
### Where they disagree

${disagreements().map(({ text }) => `- ${text}`).join('\n')}
`;
}

/** The doc with the list in it. */
export function withList(doc: string): string {
  const from = doc.indexOf(START), to = doc.indexOf(END);
  if (from < 0 || to < from) throw new Error('docs/CONTROLLER_DB.md has lost the marks of the list of default actions.');
  return `${doc.slice(0, from)}${START}\n${defaultsList()}\n${doc.slice(to)}`;
}

if (import.meta.main) {
  help(import.meta.url);
  writeFileSync(DB_DOC, withList(readFileSync(DB_DOC, 'utf8')));
  const all = disagreements();
  console.log(`docs/CONTROLLER_DB.md: the list of default actions, and ${all.length} disagreements:\n${all.map(({ id, text }) => `  ${id}: ${text.replaceAll('**', '')}`).join('\n')}`);
}
