// The page a phone's or a computer's browser opens: to download an app, and to have the newest one built.
import { GAME_SHORT } from '@f-light/core/gameName';
import { en, type Strings } from './i18n/locales/en.ts';
import { es } from './i18n/locales/es.ts';
import type { Building } from './builder.ts';
import { CHANNELS, SYSTEMS, type App, type Channel, type KeptApp, type KeptWindows } from './kept.ts';

export interface Status {
  /** Android's. */
  apps: Partial<Record<Channel, KeptApp>>;
  windows: Partial<Record<Channel, KeptWindows>>;
  main?: number; building?: Building; failed?: App;
}

export function page({ apps, windows, main, building, failed }: Status, languages = ''): string {
  const spanish = /^\s*es\b/i.test(languages), t: Strings = spanish ? es : en;
  const name = ({ system, channel }: App) => t.app(`${GAME_SHORT} ${channel}`, t.systems[system]);
  const link = (href: string, label: string, bytes: number) => `<a class="button" href="${href}" download>${label} · ${t.size((bytes / 1e6).toFixed(0))}</a>`;
  const card = (app: App) => {
    const { system, channel } = app, android = apps[channel], pc = windows[channel], here = system === 'windows' ? pc : android;
    const links = system === 'windows' ? pc && link(`/windows-${channel}-setup.exe`, t.setup, pc.setup.bytes) + link(`/windows-${channel}-portable.exe`, t.portable, pc.portable.bytes)
      : android && link(`/${channel}.apk`, t.download, android.bytes);
    return `<section><h3>${GAME_SHORT} ${channel}</h3><p>${here
      ? `${t.build(here.build)} · ${new Date(here.made).toLocaleString(spanish ? 'es' : 'en', { dateStyle: 'medium', timeStyle: 'short' })}` : t.none}</p>
${links ?? ''}<button data-build="${system}-${channel}"${building ? ' disabled' : ''}>${t.make(name(app))}</button></section>`;
  };
  const groups = SYSTEMS.map((system) => `<h2>${t.systems[system]}</h2><p>${t.how[system]}</p><div class="cards">
${CHANNELS.map((channel) => card({ system, channel })).join('\n')}</div>`).join('\n');
  const news = building ? t.making(name(building), Math.floor((Date.now() - building.since) / 60_000)) : failed ? t.failed(name(failed)) : '';
  return `<!doctype html><html lang="${spanish ? 'es' : 'en'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>${t.title}</title>${building ? '<meta http-equiv="refresh" content="10">' : ''}<style>
body { max-width: 760px; margin: auto; padding: 16px; background: #0d141c; color: #eef3f7; font: 16px/1.45 system-ui, sans-serif; }
h2 { margin: 28px 0 0; } h2 + p { margin: 4px 0 12px; } h3 { margin: 12px 0 0; } section p { margin: 4px 0; }
.cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(270px, 1fr)); gap: 16px; }
section { padding: 4px 16px 16px; border: 1px solid #2c3d4e; border-radius: 10px; background: #17222e; }
.button, button { display: block; width: 100%; box-sizing: border-box; margin-top: 10px; padding: 12px; border: 1px solid #2c3d4e; border-radius: 10px;
  background: #1b2c3d; color: inherit; font: inherit; font-weight: 600; text-align: center; text-decoration: none; }
.button { background: #ff8a3d; border-color: #ff8a3d; color: #1a0d02; } button:disabled { opacity: 0.45; } .news { color: #6fd0ff; } small { color: #a9bac9; }
</style></head><body><h1>${t.title}</h1><p>${t.about}</p><p>${main ? t.main(main) : t.mainUnknown}</p>${news && `<p class="news" role="status">${news}</p>`}
${groups}<p><small>${t.makeNote}</small></p>
<script>for (const b of document.querySelectorAll('[data-build]')) b.onclick = async () => {
  const res = await fetch('/build/' + b.dataset.build, { method: 'POST' });
  location.href = res.status === 401 ? '/pair' : '/';
};</script></body></html>`;
}
