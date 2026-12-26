// The page a phone's browser opens: to install an app the first time, and to have the newest one built.
import { en, type Strings } from './i18n/locales/en.ts';
import { es } from './i18n/locales/es.ts';
import type { Building } from './builder.ts';
import { CHANNELS, type Channel, type KeptApp } from './kept.ts';

export interface Status { apps: Partial<Record<Channel, KeptApp>>; main?: number; building?: Building; failed?: Channel }

export function page({ apps, main, building, failed }: Status, languages = ''): string {
  const spanish = /^\s*es\b/i.test(languages), t: Strings = spanish ? es : en;
  const name = (channel: Channel) => `f-light ${channel}`;
  const cards = CHANNELS.map((channel) => {
    const app = apps[channel];
    return `<section><h2>${name(channel)}</h2>${app
      ? `<p>${t.build(app.build)} · ${t.size((app.bytes / 1e6).toFixed(0))} · ${new Date(app.made).toLocaleString(spanish ? 'es' : 'en', { dateStyle: 'medium', timeStyle: 'short' })}</p>
<a class="button" href="/${channel}.apk" download>${t.download}</a>` : `<p>${t.none}</p>`}
<button data-build="${channel}"${building ? ' disabled' : ''}>${t.make(name(channel))}</button></section>`;
  }).join('\n');
  const news = building ? t.making(name(building.channel), Math.floor((Date.now() - building.since) / 60_000)) : failed ? t.failed(name(failed)) : '';
  return `<!doctype html><html lang="${spanish ? 'es' : 'en'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>${t.title}</title>${building ? '<meta http-equiv="refresh" content="10">' : ''}<style>
body { max-width: 560px; margin: auto; padding: 16px; background: #0d141c; color: #eef3f7; font: 16px/1.45 system-ui, sans-serif; }
section { margin: 16px 0; padding: 4px 16px 16px; border: 1px solid #2c3d4e; border-radius: 10px; background: #17222e; }
.button, button { display: block; width: 100%; box-sizing: border-box; margin-top: 10px; padding: 12px; border: 1px solid #2c3d4e; border-radius: 10px;
  background: #1b2c3d; color: inherit; font: inherit; font-weight: 600; text-align: center; text-decoration: none; }
.button { background: #ff8a3d; border-color: #ff8a3d; color: #1a0d02; } button:disabled { opacity: 0.45; } .news { color: #6fd0ff; } small { color: #a9bac9; }
</style></head><body><h1>${t.title}</h1><p>${t.about}</p><p>${main ? t.main(main) : t.mainUnknown}</p>${news && `<p class="news" role="status">${news}</p>`}
${cards}<small>${t.makeNote}</small>
<script>for (const b of document.querySelectorAll('[data-build]')) b.onclick = async () => {
  const res = await fetch('/build/' + b.dataset.build, { method: 'POST' });
  location.href = res.status === 401 ? '/pair' : '/';
};</script></body></html>`;
}
