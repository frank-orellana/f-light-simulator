/**
 * The same page at https, for one opened at http:// on the site its API is on; undefined: it is right as it is. Over http the API takes
 * what the page sends but the browser keeps the answers from it (another origin), and controllers, VR and more are off. A copy served on
 * this machine or the local network has no https to go to.
 */
export function secureAddress(page: string, api: string | undefined): string | undefined {
  if (!page.startsWith('http://') || !api?.startsWith('https://')) return undefined;
  const site = new URL(api).hostname.split('.').slice(1).join('.'), { hostname } = new URL(page);
  return site.includes('.') && !/^[\d.]+$/.test(site) && hostname.endsWith(`.${site}`) ? page.replace('http:', 'https:') : undefined;
}
