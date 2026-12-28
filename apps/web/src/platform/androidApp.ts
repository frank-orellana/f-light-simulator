// The Android app's own code (PhonePlugin.java), for what a page in a WebView cannot do; and files saved
// from the game, which the app can only do that way and a browser downloads.
import { isAppId, type AppId } from '@f-light/core/appSignIn';
import type { TokenStore } from './sessionFetch';

export const inAndroidApp = import.meta.env.MODE === 'android';

/** battery: °C. near: how near the phone is to slowing itself down for heat; 1: it does. Left out: not told. */
export interface Heat { battery?: number; near?: number }
interface Phone { save(file: { name: string; text: string }): Promise<void>; heat(): Promise<Heat> }

// In an object: a promise of the plugin itself would never settle, as it answers any name, "then" too.
let phone: Promise<{ plugin: Phone }> | undefined;
const app = () => phone ??= import('@capacitor/core').then(({ registerPlugin }) => ({ plugin: registerPlugin<Phone>('Phone') }));

export const readHeat = async (): Promise<Heat> => (inAndroidApp ? (await app()).plugin.heat() : {});

interface Session { load(): Promise<{ token?: string }>; save(kept: { token: string }): Promise<void>; clear(): Promise<void> }
let session: Promise<{ plugin: Session }> | undefined;
const kept = () => session ??= import('@capacitor/core').then(({ registerPlugin }) => ({ plugin: registerPlugin<Session>('Session') }));

/** The session's token, encrypted with a key of the Android Keystore (SessionPlugin.java). */
export const keystoreTokens: TokenStore = {
  load: async () => (await (await kept()).plugin.load()).token ?? null,
  save: async (token) => (await kept()).plugin.save({ token }),
  clear: async () => (await kept()).plugin.clear(),
};

/** Opens the system's browser, which the player leaves for this app again (`onSignInReturn`). `address`: for the app of this id. */
export async function openSignIn(address: (app: AppId) => Promise<string>): Promise<void> {
  const { App } = await import('@capacitor/app'), { id } = await App.getInfo();
  if (!isAppId(id)) throw new Error(`No sign-in for ${id}`);
  const { Browser } = await import('@capacitor/browser');
  await Browser.open({ url: await address(id) });
}

/** Each address the app is opened with, also the one that started it: the plugin keeps it until somebody listens. */
export const onSignInReturn = async (heard: (url: string) => void): Promise<void> => {
  const { App } = await import('@capacitor/app');
  await App.addListener('appUrlOpen', ({ url }) => { heard(url); });
};

/** Saves a JSON file where downloads go. Rejects when the app could not; a browser does not say. */
export async function saveFile(name: string, text: string): Promise<void> {
  if (inAndroidApp) return (await app()).plugin.save({ name, text });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
