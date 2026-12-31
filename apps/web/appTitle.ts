// The page title of each build, short name first, so a tab, a bookmark or a crashed page says which
// version of the game it is. vite.config.ts writes it into index.html at build (and serve) time, so
// it is in the HTML itself, not set by a script. Not user text, so no locale.

/** What a build is: served by the dev server (`pnpm dev`), its Vite mode, and the apps' channel
 *  (F_LIGHT_APP_BUILD: dev or test; empty for the players' app and the hosted site). */
export interface BuildOf {
  serve: boolean;
  mode: string;
  channel: string;
}

export function appTitle({ serve, mode, channel }: BuildOf): string {
  if (serve && mode === 'development') return 'f-light dev';
  if (mode === 'preview' || mode === 'bench') return 'f-light preview';
  if (mode === 'test') return 'f-light test';
  if ((mode === 'android' || mode === 'offline') && (channel === 'dev' || channel === 'test')) return `f-light ${channel}`;
  return 'f-light simulator';
}
