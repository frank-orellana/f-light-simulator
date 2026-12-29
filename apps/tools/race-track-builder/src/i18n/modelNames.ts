// The models' names (packages/core/src/data/models) in each language, for the catalogue. English reads the id
// ('crawlTunnel' is 'Crawl tunnel'), and so does a model with no name here yet.
import { wordsOfId } from '@f-light/core/model/catalogue';
import { withGameKind } from '../forestTrees';
import { i18n } from './index';
import { es } from './modelNames.es';

const names: Readonly<Record<string, string>> = es;
/** Names of models saved since the page loaded: a new file of names does not load it again. */
const added: Record<string, string> = {};

/** A model's name in Spanish, if it has one. */
export const spanishName = (id: string): string | undefined => added[id] ?? names[id];
export const nameInSpanish = (id: string, name: string) => { added[id] = name; };

export const modelName = (id: string): string => withGameKind(id, (i18n.realCurrentLang === 'es' ? spanishName(id) : undefined) ?? wordsOfId(id));
