// Where players and parents write to us, on the landing page. Frank gives it: an address made for this, never anybody's
// personal one. Until then this is no address, and the page is not built without one (build.ts), so it cannot be published so.
export const CONTACT = 'CONTACT-ADDRESS-FROM-FRANK';

/** Why `contact` cannot stand on a published page; undefined: it can. */
export const contactProblem = (contact: string) =>
  (/^[a-z\d][\w.+-]*@[a-z\d-]+(\.[a-z\d-]+)*\.[a-z]{2,}$/i.test(contact) ? undefined : `the landing page has no contact address yet, only "${contact}": Frank gives one, for apps/landing/contact.ts`);
