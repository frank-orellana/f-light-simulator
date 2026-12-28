/** Resolves a relative path against a directory base (handles '../' segments, URL origins and leading '/'). */
export function resolveUrlPath(dir: string, rel: string): string {
  if (/^https?:\/\//i.test(rel) || rel.startsWith('/')) return rel;
  const originMatch = /^(https?:\/\/[^/]+)(\/.*)?$/i.exec(dir);
  let prefix = '';
  let pathBase = dir;
  if (originMatch) {
    prefix = `${originMatch[1]}/`;
    pathBase = originMatch[2] ?? '';
  } else if (dir.startsWith('/')) {
    prefix = '/';
    pathBase = dir.slice(1);
  }
  pathBase = pathBase.replace(/\/+$/, '');
  const parts = (pathBase ? `${pathBase}/${rel}` : rel).split('/');
  const out: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (out.length && out[out.length - 1] !== '..') out.pop();
      else if (!prefix) out.push('..');
    } else {
      out.push(part);
    }
  }
  return prefix + out.join('/');
}

/**
 * A file's name in the browser's cache, which takes only http addresses: the desktop app's own, flight://game/x, is
 * https://game/x there. Any other is as it is.
 */
export function cacheKey(url: string, page = globalThis.location?.href): string {
  if (/^https?:/i.test(url) || !page || /^https?:/i.test(page)) return url;
  const { host, pathname, search } = new URL(url, page);
  return `https://${host}${pathname}${search}`;
}

/** Strips the trailing filename from a URL/path to get its containing folder. */
export function dirnameUrl(url: string): string {
  const i = url.lastIndexOf('/');
  return i >= 0 ? url.slice(0, i) : '';
}
