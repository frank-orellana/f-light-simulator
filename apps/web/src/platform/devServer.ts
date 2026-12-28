// The computer that the Android dev app's servers are on, when it has more than one address (by cable, and by Wi-Fi when
// the cable fails; scripts/appBuild.ts). Everywhere else the first is written, in the page's URLs and in what it keeps;
// here a request goes to the one that answers (core serverChoice.ts), so what is kept stays good whichever that is.
// Only in the dev app, and only with several: main.ts.
import { askServer, serverChoice, type ServerChoice } from '@f-light/core/serverChoice';

/** Their host names, the best first. */
export interface Computer { addresses: readonly string[]; api: string; updates: string }

let computer: Computer | undefined, choice: ServerChoice | undefined;
/** The one last asked, for what cannot wait to be told. */
let used: string | undefined;

const withAddress = (url: string, address: string) => {
  const to = new URL(url);
  to.hostname = address;
  return to.href;
};
const isThere = (url: string) => !!computer && URL.canParse(url) && new URL(url).hostname === computer.addresses[0];
const wait = (ms: number) => new Promise<void>((done) => { setTimeout(done, ms); });

/** Sends the page's requests for the computer to the address that answers. */
export function followComputer(its: Computer, page: Pick<typeof globalThis, 'fetch'> & { navigator?: Partial<Pick<Navigator, 'sendBeacon'>> } = globalThis) {
  const ask = page.fetch.bind(page), beacon = page.navigator?.sendBeacon?.bind(page.navigator);
  const says = async (url: string, address: string, ours: (answer: Record<string, unknown>) => boolean) => {
    const res = await ask(withAddress(url, address), { cache: 'no-store', signal: AbortSignal.timeout(5000) });
    if (!res.ok || !ours(await res.json() as Record<string, unknown>)) throw new Error(`Not our server: ${address}`);
    return true;
  };
  computer = its;
  used = undefined;
  // The game's API, or App updates, which also gives new builds while the game's servers are stopped.
  const chosen = choice = serverChoice(its.addresses, (address) => Promise.any([
    says(`${its.api}/v1/health`, address, ({ ok }) => ok === true),
    says(`${its.updates}/apps.json`, address, ({ apps }) => typeof apps === 'object'),
  ]), { now: Date.now, wait });

  page.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : undefined;
    if (url === undefined || !isThere(url)) return ask(input, init);
    const reads = !init?.method || /^(get|head)$/i.test(init.method);
    const answer = await askServer(chosen, (address) => {
      used = address;
      const stop = new AbortController();
      const signal = init?.signal ? AbortSignal.any([init.signal, stop.signal]) : stop.signal;
      return { answer: ask(withAddress(url, address), { ...init, signal }), stop: () => { stop.abort(); } };
    }, reads, wait);
    if (!answer) throw new TypeError(`No answer from the computer: ${its.addresses.join(', ')}`);
    return answer;
  };
  if (beacon && page.navigator) page.navigator.sendBeacon = (url, data) => beacon(used && isThere(String(url)) ? withAddress(String(url), used) : url, data);
}

/** The same URL at the address that answers, for what asks by itself: Android's download, the browser. */
export async function atComputer(url: string): Promise<string> {
  const address = isThere(url) ? await choice?.current() : undefined;
  return address ? withAddress(url, address) : url;
}
