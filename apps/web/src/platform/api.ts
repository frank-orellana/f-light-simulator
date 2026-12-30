/** A page that measures (?bench, dev and bench builds): it must load and send nothing but the game. */
export const measures = (import.meta.env.DEV || import.meta.env.MODE === 'bench') && new URLSearchParams(location.search).has('bench');

/** The API's address, where this build has one (pnpm bench --serve: only when opened to be played). */
export const API: string | undefined = measures ? undefined : import.meta.env.VITE_API_URL;
