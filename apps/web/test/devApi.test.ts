import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gameApiAllows } from '../devApi.ts';

test('the game\'s dev server passes on what the game calls, and no controller database changes', () => {
  for (const [method, url] of [
    ['GET', '/api/v1/controllers/shipped'], ['GET', '/api/v1/controllers/shipped?x=1'], ['HEAD', '/api/v1/controllers/shipped'],
    ['GET', '/api/v1/controllers/images/pad-1'], ['POST', '/api/v1/events'], ['POST', '/api/v1/bugs'], ['PUT', '/api/v1/profile'],
    ['GET', '/api/v1/account/export'], ['POST', '/v1/auth/sign-in/email-otp'], ['GET', '/index.html'],
  ]) assert.equal(gameApiAllows(method, url), true, `${method} ${url}`);
  for (const [method, url] of [
    ['GET', '/api/v1/controllers'], ['GET', '/api/v1/controllers/db'], ['PUT', '/api/v1/controllers/model/x'],
    ['DELETE', '/api/v1/controllers/model/x'], ['POST', '/api/v1/controllers/shipped'], ['POST', '/api/v1/controllers/seed'],
    ['GET', '/api/v1/controllers/images/a/b'], ['GET', '/api/v1/controllers/reports/skipped'],
    ['GET', '/api/v1/controllers/%2e%2e/shipped'], ['PUT', '/api/v1/controllers/images/pad-1'],
    ['PUT', '/api/v1/controllers%2fmodel/x'], ['PUT', '/api/v1/Controllers/model/x'], ['PUT', '/api/v1/x/../controllers/model/x'],
    ['GET', '/api/v1/controllers/images/..'], ['GET', '/api/v1/controllers/shipped/../db'],
    ['GET', '/api/v1/bugs'], ['GET', '/api/v1/bugs/1226-K7FQ2/screenshot'], ['PATCH', '/api/v1/bugs/1226-K7FQ2'], ['DELETE', '/api/v1/Bugs%2f1226-K7FQ2'], ['GET', '/api/v1/x/../bugs'],
  ]) assert.equal(gameApiAllows(method, url), false, `${method} ${url}`);
});
