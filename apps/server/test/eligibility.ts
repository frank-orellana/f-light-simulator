import assert from 'node:assert/strict';

export async function registrationCookie(app: { request(req: Request): Response | Promise<Response> }) {
  const res = await app.request(new Request('https://api.fly.example/v1/auth/eligibility', {
    method: 'POST', headers: { origin: 'https://fly.example', 'content-type': 'application/json' },
    body: JSON.stringify({ country: 'US', band: 16 }),
  }));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { eligible: true });
  return res.headers.get('set-cookie')!.split(';')[0];
}
