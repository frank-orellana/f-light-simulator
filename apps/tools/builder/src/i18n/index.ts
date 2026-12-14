import { reactive } from 'vue';
import { I18N } from 'simple-i18n-ts';
import { en } from './locales/en';
import { es } from './locales/es';

export const i18n = reactive(new I18N(en));
i18n.add('es', es);
export const t = i18n.msg;

export function setLanguage(lang: string | null) {
  i18n.selectLang(lang ?? undefined);
  document.documentElement.lang = i18n.realCurrentLang;
}
