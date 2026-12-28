// Links out of the game in the phone apps: a page from another site (a setup guide, a shop, the
// privacy policy) opens over the game (Capacitor Browser: a Custom Tab on Android), and closing it
// is back in the game. Without this, Capacitor's WebView leaves for the browser app itself. Same rule as the desktop
// app (apps/desktop/policy.cjs, opensExternally): plain https addresses only, with no user name or
// password in them. Links inside the game, and anything not https, are left as they were.

/** The address to open in the phone's browser, or undefined to leave the link to the page. */
export function linkOut(href: string | null | undefined, pageOrigin: string): string | undefined {
  if (!href) return undefined;
  let u: URL;
  try {
    u = new URL(href, pageOrigin);
  } catch {
    return undefined;
  }
  if (u.protocol !== 'https:' || u.username || u.password || !u.hostname) return undefined;
  // The game's own pages stay in the app: the app's origin means nothing to the phone's browser.
  if (u.origin === pageOrigin) return undefined;
  return u.href;
}

interface Anchor { href: string; hasAttribute(name: string): boolean }
interface ClickLike {
  defaultPrevented: boolean;
  button: number;
  target: unknown;
  preventDefault(): void;
}

/** The link a click lands on, if it is a link out; the click is then taken from the WebView. */
export function clickedLinkOut(event: ClickLike, pageOrigin: string): string | undefined {
  if (event.defaultPrevented || event.button !== 0) return undefined;
  const start = event.target as { closest?: (selector: string) => unknown } | null;
  const anchor = start?.closest?.('a[href]') as Anchor | null | undefined;
  if (!anchor || anchor.hasAttribute('download')) return undefined;
  return linkOut(anchor.href, pageOrigin);
}

type Opener = (url: string) => Promise<unknown>;
type Report = (error: unknown) => void;

/**
 * Sends links out to `open` (the phone's browser): clicks on links and `window.open`; a failed open
 * goes to `report`. Returns its stop. Only the Android build calls it (main.ts); a browser and the
 * desktop app do this already.
 */
export function installLinksOut(report: Report, open: Opener = openInPhoneBrowser, target: Window = window): () => void {
  const origin = target.location.origin;
  const onClick = (event: MouseEvent) => {
    const url = clickedLinkOut(event, origin);
    if (!url) return;
    event.preventDefault();
    open(url).catch(report);
  };
  const pageOpen = target.open;
  target.open = ((url?: string | URL, name?: string, features?: string) => {
    const out = linkOut(url === undefined ? undefined : String(url), origin);
    if (!out) return pageOpen.call(target, url, name, features);
    open(out).catch(report);
    return null;
  }) as Window['open'];
  target.document.addEventListener('click', onClick);
  return () => {
    target.document.removeEventListener('click', onClick);
    target.open = pageOpen;
  };
}

function openInPhoneBrowser(url: string) {
  return import('@capacitor/browser').then(({ Browser }) => Browser.open({ url }));
}
