import assert from 'node:assert/strict';
import type { EmailMessage } from '../src/email.ts';

const ORIGIN = 'https://fly.example';
const API = 'https://api.fly.example';
type App = { request(req: Request): Response | Promise<Response> };

/** Catches the mails of a test server: give `sendEmail` to its auth config. */
export function mailbox() {
  const sent: EmailMessage[] = [];
  return { sent, sendEmail: async (mail: EmailMessage) => { sent.push(mail); } };
}

/**
 * Registers a player as the game does: the emailed code and, with `password`, a first password.
 * Returns the answer to the code.
 */
export async function register(app: App, mails: EmailMessage[], player: {
  email: string; name?: string; password?: string; headers?: Record<string, string>;
}): Promise<Response> {
  const { email, name, password, headers = {} } = player;
  const post = (path: string, body: object, cookie = '') => app.request(new Request(`${API}${path}`, {
    method: 'POST', headers: { ...headers, origin: ORIGIN, 'content-type': 'application/json', cookie },
    body: JSON.stringify(body),
  }));
  assert.equal((await post('/v1/auth/email-otp/send-verification-otp', { email, type: 'sign-in' })).status, 200);
  const otp = mails.filter(mail => mail.to === email).at(-1)?.otp ?? '000000';
  const res = await post('/v1/auth/sign-in/email-otp', { email, otp, name });
  if (password && res.ok) {
    const session = res.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
    assert.equal((await post('/v1/account/password', { newPassword: password }, session)).status, 200);
  }
  return res;
}
