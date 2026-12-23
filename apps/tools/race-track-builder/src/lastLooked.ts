import type { ModelCategory } from '@f-light/core/model/model';

/** What the catalogue last showed: it opens there again, to place one more from the same shelf. */
export const lastLooked: { query: string; category?: ModelCategory } = { query: '' };
