/** A file, not the game's own page, which some hosts (Cloudflare Pages, vite preview) send for one they lack. */
export const isTile = (res: Response) => res.ok && !res.headers.get('content-type')?.includes('text/html');
