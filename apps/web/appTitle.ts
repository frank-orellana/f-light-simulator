// The page title of each build, short name first, so a tab, a bookmark or a crashed page says which
// version of the game it is. vite.config.ts writes it into index.html at build (and serve) time, so
// it is in the HTML itself, not set by a script. Not user text, so no locale.
import { GAME_NAME, GAME_SHORT } from '../../packages/core/src/gameName.ts';

/** What a build is: served by the dev server (`pnpm dev`), its Vite mode, and the apps' channel
 *  (F_LIGHT_APP_BUILD: dev or test; empty for the players' app and the hosted site). */
export interface BuildOf {
  serve: boolean;
  mode: string;
  channel: string;
}

export function appTitle({ serve, mode, channel }: BuildOf): string {
  if (serve && mode === 'development') return `${GAME_SHORT} dev`;
  if (mode === 'preview' || mode === 'bench') return `${GAME_SHORT} preview`;
  if (mode === 'test') return `${GAME_SHORT} test`;
  if ((mode === 'android' || mode === 'offline') && (channel === 'dev' || channel === 'test')) return `${GAME_SHORT} ${channel}`;
  return GAME_NAME;
}
