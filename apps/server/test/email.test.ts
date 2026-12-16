import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildOtpEmail, consoleEmailSender, emailSender } from '../src/email.ts';

const config = { EMAIL_FROM: 'codes@mail.example.com', EMAIL_API_KEY: 'test-secret' };
const mail = buildOtpEmail('pilot@example.com', '123456', 'sign-in', 'es');

test('console delivery is local only and incomplete live settings never fall back to logging', () => {
  assert.equal(emailSender({}, true), consoleEmailSender);
  assert.equal(emailSender({}, false), undefined);
  assert.equal(emailSender({ EMAIL_PROVIDER: 'resend' }, true), undefined);
  assert.equal(emailSender({ ...config, EMAIL_PROVIDER: 'other' }, false), undefined);
});

for (const provider of ['resend', 'postmark']) {
  test(provider + ' sends localized plain text only to the intended recipient', async () => {
    let calls = 0;
    const sender = emailSender({ ...config, EMAIL_PROVIDER: provider }, false, async (url, init) => {
      calls++;
      assert.equal(init?.method, 'POST');
      assert.equal(init.redirect, 'error');
      const headers = new Headers(init.headers);
      const body = JSON.parse(String(init.body));
      if (provider === 'resend') {
        assert.equal(url, 'https://api.resend.com/emails');
        assert.equal(headers.get('authorization'), 'Bearer test-secret');
        assert.deepEqual(body, { from: config.EMAIL_FROM, to: [mail.to], subject: mail.subject, text: mail.text });
        return Response.json({ id: 'sent' });
      }
      assert.equal(url, 'https://api.postmarkapp.com/email');
      assert.equal(headers.get('X-Postmark-Server-Token'), config.EMAIL_API_KEY);
      assert.deepEqual(body, { From: config.EMAIL_FROM, To: mail.to, Subject: mail.subject, TextBody: mail.text });
      return Response.json({ ErrorCode: 0, MessageID: 'sent' });
    })!;
    await sender(mail);
    await assert.rejects(sender({ ...mail, to: 'a@example.com,b@example.com' }), /invalid_recipient/);
    assert.equal(calls, 1);
  });

  test(provider + ' suppresses sensitive error details and rejects unsuccessful delivery', async () => {
    for (const send of [
      async () => Response.json({ message: mail.text }, { status: 429 }),
      async () => Response.json({ ErrorCode: 401, Message: mail.text }),
      async () => { throw new Error(config.EMAIL_API_KEY); },
    ]) {
      const sender = emailSender({ ...config, EMAIL_PROVIDER: provider }, false, send)!;
      await assert.rejects(sender(mail), { message: 'email_delivery_failed' });
    }
  });
}
