// The models' names (packages/core/src/data/models) in each language, for the catalogue. English reads the id
// ('crawlTunnel' is 'Crawl tunnel'), and so does a model with no name here yet.
import { wordsOfId } from '@f-light/core/model/catalogue';
import { i18n } from './index';
import { es } from './modelNames.es';

const NAMES: Record<string, Readonly<Record<string, string>>> = { es };

export const modelName = (id: string): string => NAMES[i18n.realCurrentLang]?.[id] ?? wordsOfId(id);
