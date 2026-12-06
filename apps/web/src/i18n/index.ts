import { reactive } from 'vue';
import { I18N } from 'simple-i18n-ts';
import { en } from './locales/en';
import { es } from './locales/es';

// To add a language: create locales/xx.ts typed as Messages, then register it here.
export const languages = { en: 'English', es: 'Español' };

export const i18n = reactive(new I18N(en));
i18n.add('es', es);

export const t = i18n.msg;

/** null follows the browser language. Called after add() so every language can match. */
export function setLanguage(lang: string | null) {
  i18n.selectLang(lang ?? undefined);
  document.documentElement.lang = i18n.realCurrentLang;
}
