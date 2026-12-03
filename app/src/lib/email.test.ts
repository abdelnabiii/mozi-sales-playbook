import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emailConfigured, emailOutcomeText, inviteEmail, resetEmail, sendEmail, surveyEmail } from './email.ts';

const message = { to: 'new.person@example.test', subject: 'Your invitation', text: 'Open https://app.example.test/invite/SECRET-TOKEN to start.' };
const env = { RESEND_API_KEY: 're_test_key', EMAIL_FROM: 'Sales <sales@example.test>' };

type Call = { url: string; init: RequestInit };
function stub(response: Response | Error) {
  const calls: Call[] = [];
  const fake = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    if (response instanceof Error) throw response;
    return response;
  }) as typeof fetch;
  return { calls, fake };
}

test('email is configured only when both variables are set', () => {
  assert.equal(emailConfigured({}), false);
  assert.equal(emailConfigured({ RESEND_API_KEY: 're_x' }), false);
  assert.equal(emailConfigured({ EMAIL_FROM: 'a@example.test' }), false);
  assert.equal(emailConfigured({ RESEND_API_KEY: '  ', EMAIL_FROM: 'a@example.test' }), false);
  assert.equal(emailConfigured(env), true);
});

test('nothing is sent, and fetch is never called, when email is not configured', async () => {
  const { calls, fake } = stub(new Response('{}', { status: 200 }));
  assert.deepEqual(await sendEmail(message, { env: {}, fetch: fake }), { status: 'not_configured' });
  assert.deepEqual(await sendEmail(message, { env: { RESEND_API_KEY: 're_x' }, fetch: fake }), { status: 'not_configured' });
  assert.equal(calls.length, 0);
});

test('when configured, one request goes to the Resend API with the key, the sender and the message', async () => {
  const { calls, fake } = stub(new Response('{"id":"1"}', { status: 200 }));
  assert.deepEqual(await sendEmail(message, { env, fetch: fake }), { status: 'sent' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.resend.com/emails');
  assert.equal(calls[0].init.method, 'POST');
  const headers = calls[0].init.headers as Record<string, string>;
  assert.equal(headers.Authorization, 'Bearer re_test_key');
  assert.equal(headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(String(calls[0].init.body)), { from: env.EMAIL_FROM, to: [message.to], subject: message.subject, text: message.text });
});

test('a refusal from the provider is a failure, not an exception, and logs no body, link, address or key', async () => {
  const logged: string[] = [];
  const { fake } = stub(new Response('{"message":"The domain is not verified"}', { status: 403 }));
  assert.deepEqual(await sendEmail(message, { env, fetch: fake, log: (text) => logged.push(text) }), { status: 'failed' });
  assert.equal(logged.length, 1);
  assert.match(logged[0], /403/);
  for (const secret of ['SECRET-TOKEN', 'https://', message.to, 're_test_key', 'not verified', message.subject]) assert.equal(logged[0].includes(secret), false, secret);
});

test('a network error is a failure, not an exception', async () => {
  const logged: string[] = [];
  const { fake } = stub(new TypeError('fetch failed: https://api.resend.com/emails SECRET-TOKEN'));
  assert.deepEqual(await sendEmail(message, { env, fetch: fake, log: (text) => logged.push(text) }), { status: 'failed' });
  assert.equal(logged[0].includes('SECRET-TOKEN'), false);
});

test('the screen text says whether an email went, and why not', () => {
  assert.equal(emailOutcomeText({ status: 'sent' }, 'a@example.test'), 'An email with the link was sent to a@example.test.');
  assert.match(emailOutcomeText({ status: 'failed' }, 'a@example.test'), /^The email could not be sent, copy the link/);
  assert.match(emailOutcomeText({ status: 'not_configured' }, 'a@example.test'), /^No email was sent: email sending is not configured\./);
});

test('each message carries its link once and says how long it lasts', () => {
  const link = 'https://app.example.test/x/abc';
  const invite = inviteEmail({ name: 'Ada', link, days: 7, company: 'Acme' });
  assert.equal(invite.text.split(link).length, 2);
  assert.match(invite.text, /valid for 7 days/);
  assert.match(invite.subject, /Acme/);
  assert.match(resetEmail({ name: 'Ada', link, hours: 24, company: '' }).text, /valid for 24 hours/);
  assert.equal(surveyEmail({ name: 'Ada', link, company: '' }).text.split(link).length, 2);
});
