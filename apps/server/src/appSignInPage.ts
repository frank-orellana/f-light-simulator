// The page the system's browser ends on after signing in for an installed app: it goes back to
// the app by itself, with a button for a browser that wants a press first.
import type { EmailLocale } from './email.ts';

const TEXTS: Record<EmailLocale, { title: string; back: string; button: string; stale: string }> = {
  en: {
    title: 'Back to the game',
    back: 'You can close this page once the game is open.',
    button: 'Open the game',
    stale: 'This sign-in is no longer valid. Go back to the game and start it again.',
  },
  es: {
    title: 'De vuelta al juego',
    back: 'Puedes cerrar esta página cuando se abra el juego.',
    button: 'Abrir el juego',
    stale: 'Este inicio de sesión ya no es válido. Vuelve al juego y empieza de nuevo.',
  },
};

const STYLE = 'body{font:18px/1.5 system-ui,sans-serif;max-width:26em;margin:20vh auto;padding:0 1em;text-align:center;'
  + 'color:#e8eef5;background:#101821}a{display:inline-block;margin-top:1em;padding:.6em 1.4em;border-radius:.5em;'
  + 'background:#2f7de1;color:#fff;text-decoration:none}';

/**
 * `appUrl`: the app's address to go to (appReturnUrl, so only letters, digits and -_.:/?=&), or
 * null for a sign-in this browser didn't start, which goes nowhere.
 */
export function appSignInPage(locale: EmailLocale, appUrl: string | null): Response {
  const t = TEXTS[locale];
  const nonce = crypto.randomUUID();
  const href = appUrl?.replaceAll('&', '&amp;');
  const body = appUrl
    ? `<p>${t.back}</p><a href="${href}">${t.button}</a><script nonce="${nonce}">location.replace(${JSON.stringify(appUrl)})</script>`
    : `<p>${t.stale}</p>`;
  const html = `<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">`
    + `<meta name="referrer" content="no-referrer"><title>${t.title}</title><style nonce="${nonce}">${STYLE}</style></head>`
    + `<body><h1>${t.title}</h1>${body}</body></html>`;
  return new Response(html, {
    status: appUrl ? 200 : 400,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'content-security-policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; base-uri 'none'; frame-ancestors 'none'`,
    },
  });
}
