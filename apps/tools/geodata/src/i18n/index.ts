// The geodata UI's words (AGENTS.md: tool strings in every locale under src/i18n/locales).
import { reactive } from 'vue';
import { I18N } from 'simple-i18n-ts';
import { en } from './locales/en.ts';
import { es } from './locales/es.ts';

export const i18n = reactive(new I18N(en));
i18n.add('es', es);
const saved = localStorage.getItem('geodata.lang');
i18n.selectLang(saved || (navigator.language.startsWith('es') ? 'es' : 'en'));
export const t = i18n.msg;
export function setLang(lang: 'en' | 'es'): void {
  i18n.selectLang(lang);
  localStorage.setItem('geodata.lang', lang);
  document.documentElement.lang = lang;
}
