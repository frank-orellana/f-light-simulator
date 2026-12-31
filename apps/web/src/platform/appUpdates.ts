// The Android dev app updates itself and the test app from the computer that builds them (apps/tools/app-updates),
// by its own plugin (UpdatesPlugin.java). A web preview asks the same computer only for main's build number.

import { atComputer } from './devServer';

export type Channel = 'dev' | 'test';
export const APP_CHANNELS: readonly Channel[] = ['dev', 'test'];
/** The computer's address for them; empty: not the dev app. */
export const UPDATES_URL = import.meta.env.APP_UPDATES ?? '';

/** As app-updates' /apps.json: the build number of each app there, and of main. */
export interface AppUpdates { apps: Partial<Record<Channel, { build: number }>>; main?: number; building?: { channel: Channel } }
interface Updates {
  installed(): Promise<Partial<Record<Channel, number>>>;
  install(app: { channel: Channel; url: string }): Promise<void>;
  addListener(event: 'progress', heard: (now: { part: number }) => void): Promise<{ remove(): Promise<void> }>;
  addListener(event: 'done', heard: () => void): Promise<{ remove(): Promise<void> }>;
}
// In an object, as androidApp.ts's.
let updates: Promise<{ plugin: Updates }> | undefined;
const app = () => updates ??= import('@capacitor/core').then(({ registerPlugin }) => ({ plugin: registerPlugin<Updates>('Updates') }));

export const installedApps = async () => (await app()).plugin.installed();
/** Android has installed one: after its question is gone, so later than the return to the game. */
export const onInstalled = async (heard: () => void) => (await app()).plugin.addListener('done', heard);
/** What the computer has; rejects when it does not answer. */
export async function builtApps(): Promise<AppUpdates> {
  const res = await fetch(`${UPDATES_URL}/apps.json`, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`App updates answered ${res.status}`);
  return res.json();
}
/** Whether this is the hosted test site (pnpm test-site deploy-web): its newest build is the one published there. */
export const HOSTED_TEST = import.meta.env.MODE === 'test';
/** The newest build's number: on the hosted test site, of version.json beside the page; for a web preview, main's, which its server passes on (vite.config.ts). Rejects when it is not known. */
export async function newestBuild(): Promise<number> {
  if (HOSTED_TEST) {
    const res = await fetch('version.json', { cache: 'no-cache', signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`version.json answered ${res.status}`);
    const { build } = await res.json() as { build?: number };
    if (!build) throw new Error('version.json has no build number');
    return build;
  }
  const res = await fetch('app-updates/apps.json', { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`App updates answered ${res.status}`);
  const { main } = await res.json() as AppUpdates;
  if (!main) throw new Error('App updates could not ask for main');
  return main;
}
/** Downloads one and opens Android's installer, which asks the player. An update of this app ends it. */
export async function installApp(channel: Channel, progress: (part: number) => void) {
  const { plugin } = await app(), listener = await plugin.addListener('progress', ({ part }) => progress(part));
  try {
    await plugin.install({ channel, url: await atComputer(`${UPDATES_URL}/${channel}.apk`) });
  } finally {
    await listener.remove();
  }
}
export const openUpdatesPage = async () => (await import('@capacitor/browser')).Browser.open({ url: await atComputer(UPDATES_URL) });
