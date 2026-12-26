// The Android app's own code (PhonePlugin.java), for what a page in a WebView cannot do; and files saved
// from the game, which the app can only do that way and a browser downloads.
export const inAndroidApp = import.meta.env.MODE === 'android';

/** battery: °C. near: how near the phone is to slowing itself down for heat; 1: it does. Left out: not told. */
export interface Heat { battery?: number; near?: number }
interface Phone { save(file: { name: string; text: string }): Promise<void>; heat(): Promise<Heat> }

// In an object: a promise of the plugin itself would never settle, as it answers any name, "then" too.
let phone: Promise<{ plugin: Phone }> | undefined;
const app = () => phone ??= import('@capacitor/core').then(({ registerPlugin }) => ({ plugin: registerPlugin<Phone>('Phone') }));

export const readHeat = async (): Promise<Heat> => (inAndroidApp ? (await app()).plugin.heat() : {});

/** Saves a JSON file where downloads go. Rejects when the app could not; a browser does not say. */
export async function saveFile(name: string, text: string): Promise<void> {
  if (inAndroidApp) return (await app()).plugin.save({ name, text });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
