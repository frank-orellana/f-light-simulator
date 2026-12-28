// The desktop app's side of a player's session: the token, encrypted by the system, and Google and Steam through the
// system's browser (docs/ACCOUNTS.md, "Through the system's browser"). The page asks for it by preload.cjs; what it says is
// checked here. build.ts puts this in one file for the packaged app.
import { readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { app, ipcMain, safeStorage, shell, type BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import { appSignInUrl, isAppId, isSignInToken, readAppReturn, type AppSignInStart } from '../../packages/core/src/appSignIn.ts';

/** Any one Windows user's own: DPAPI on Windows, the keyring elsewhere. */
const encrypts = async () => await safeStorage.isAsyncEncryptionAvailable() &&
  (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text');
const isToken = (value: unknown): value is string => typeof value === 'string' && /^[\w.%+/=-]{16,2048}$/.test(value);

function tokenStore(file: string) {
  return {
    async load() {
      const kept = await readFile(file).catch(() => undefined);
      if (!kept) return null;
      const { result } = await safeStorage.decryptStringAsync(kept);
      return isToken(result) ? result : null;
    },
    async save(token: unknown) {
      if (!isToken(token)) throw new Error('Not a session token');
      if (!await encrypts()) throw new Error('This computer cannot encrypt the session: it is not kept');
      await writeFile(file, await safeStorage.encryptStringAsync(token));
    },
    clear: () => rm(file, { force: true }),
  };
}

function isStart(value: unknown): value is AppSignInStart {
  if (typeof value !== 'object' || value === null) return false;
  const { provider, challenge, state } = value as Record<string, unknown>;
  return (provider === 'google' || provider === 'steam') && isSignInToken(challenge) && isSignInToken(state);
}

/** This app's own sign-in address, where the browser (or anyone) gave one: Windows hands it over as an argument. */
const returnIn = (args: readonly string[], id: string) => args.find((arg) => arg.startsWith(`${id}://`) && readAppReturn(arg));

/**
 * Before the app is ready. False: another copy with this profile runs, has been told, and this one must close.
 * `api`: the address of the server in use, as the browser can reach it.
 */
export function startSignIn({ id, page, api }: { id: string; page: string; api: () => Promise<string | undefined> }): { attach(window: BrowserWindow): void } | false {
  let returned = returnIn(process.argv, id), window: BrowserWindow | undefined;
  // From source, two copies of the game may run side by side: only one that brings an answer gives way.
  if (!app.requestSingleInstanceLock() && (app.isPackaged || returned)) return false;
  app.on('second-instance', (_event, args) => {
    const url = returnIn(args, id);
    if (!url && !app.isPackaged) return;
    if (window?.isMinimized()) window.restore();
    window?.focus();
    if (!url) return;
    returned = url;
    window?.webContents.send('sign-in:returned');
  });

  const handle = (name: string, answer: (value: unknown) => unknown) => {
    ipcMain.handle(name, (event: IpcMainInvokeEvent, value: unknown) => {
      if (!event.senderFrame || event.senderFrame.parent || !event.senderFrame.url.startsWith(page + '/')) throw new Error('Not the game');
      return answer(value);
    });
  };
  const tokens = tokenStore(join(app.getPath('userData'), 'session.bin'));
  handle('session:load', tokens.load);
  handle('session:save', tokens.save);
  handle('session:clear', tokens.clear);
  handle('sign-in:take', () => { const url = returned; returned = undefined; return url; });
  handle('sign-in:open', async (start) => {
    if (!isStart(start) || !isAppId(id)) throw new Error('Not a sign-in');
    const server = await api();
    if (!server) throw new Error('No server');
    // At each press, for this Windows user: the portable app and an updated one are in another folder than before.
    const own = app.isPackaged ? [] : [app.getAppPath(), ...process.argv.filter((arg) => arg.startsWith('--user-data-dir='))];
    if (!app.setAsDefaultProtocolClient(id, process.execPath, own)) throw new Error('The way back to the app could not be registered');
    await shell.openExternal(appSignInUrl(server, id, start));
  });
  return { attach: (its) => { window = its; } };
}
