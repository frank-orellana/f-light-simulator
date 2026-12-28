// A computer known by more than one address (by cable, and by Wi-Fi when the cable fails): which of them to use,
// found by asking all at once and looked for again when it stops answering. The dev apps' (Windows:
// apps/desktop/servers.ts; Android: apps/web/src/platform/devServer.ts). No DOM here: they do the asking.

export interface ServerChoice {
  /** The address in use; the first call asks them all. undefined: none answers, asked again after a pause. */
  current(): Promise<string | undefined>;
  /** Asks them all again, now: this one failed, or is silent. */
  again(): Promise<string | undefined>;
}

/**
 * addresses: the best first; it is taken whenever it answers in time, though another is quicker.
 * answers: whether our own server is there; false or an error when nothing or something else is.
 * limit: how long the best has before another is taken; late: how long until all are given up, on a busy computer;
 * pause: how long they are then left alone (ms).
 */
export function serverChoice(
  addresses: readonly string[], answers: (address: string) => Promise<boolean>,
  clock: { now: () => number; wait: (ms: number) => Promise<void> }, { limit = 1500, late = 4000, pause = 5000 } = {},
): ServerChoice {
  let looking: Promise<string | undefined> | undefined, chosen: string | undefined, lastLook = -Infinity;
  const look = async () => {
    const over = clock.wait(limit).then(() => false), givenUp = clock.wait(late);
    const all = addresses.map((address) => answers(address).catch(() => false));
    chosen = undefined;
    for (const [i, answer] of all.entries()) if (await Promise.race([answer, over])) { chosen = addresses[i]; break; }
    // None in time: whichever is first.
    chosen ??= await Promise.race([
      Promise.any(all.map(async (answer, i) => { if (!await answer) throw new Error('not there'); return addresses[i]; })).catch(() => undefined),
      givenUp.then(() => undefined),
    ]);
    lastLook = clock.now();
    return chosen;
  };
  const again = () => looking ??= look().finally(() => { looking = undefined; });
  return { again, current: async () => chosen ?? (looking || clock.now() - lastLook >= pause ? again() : undefined) };
}

/** Nothing for this long: the address may be gone, which a connection does not say by itself. */
const SILENT = 3000;

/** One question on its way; stopped, it fails. */
export interface Asking<T> { answer: Promise<T>; stop: () => void }

/**
 * Asks the server in use, and once more at another address if that one is found gone.
 * repeat: whether it may be asked twice (reading may; what changes something may have been done already).
 * undefined: no server answers.
 */
export async function askServer<T>(
  choice: ServerChoice, ask: (address: string) => Asking<T>, repeat: boolean, wait: (ms: number) => Promise<void>,
): Promise<T | undefined> {
  const address = await choice.current();
  if (!address) return undefined;
  const { answer, stop } = ask(address);
  let over = false;
  void wait(SILENT).then(async () => { if (!over && await choice.again() !== address && !over) stop(); })
    .catch(() => { /* the question itself says what went wrong */ });
  try {
    return await answer;
  } catch (error) {
    over = true;
    const known = await choice.current(); // another question may have found it gone already
    const next = known === address ? await choice.again() : known;
    if (!next) return undefined;
    if (next === address || !repeat) throw error;
    return await ask(next).answer;
  } finally {
    over = true;
  }
}
