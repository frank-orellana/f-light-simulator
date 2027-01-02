// Where players and parents write to us, on the landing page. An address made for this, never anybody's personal
// one (Frank, 2027-01-01). It has to take mail before the page is published: apps/landing/README.md. Without an address the page is not built (build.ts).
export const CONTACT = 'privacy@cadetflight.com';

/** Why `contact` cannot stand on a published page; undefined: it can. */
export const contactProblem = (contact: string) =>
  (/^[a-z\d][\w.+-]*@[a-z\d-]+(\.[a-z\d-]+)*\.[a-z]{2,}$/i.test(contact) ? undefined : `the landing page has no contact address yet, only "${contact}": Frank gives one, for apps/landing/contact.ts`);
