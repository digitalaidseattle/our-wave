import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.FIREBASE_CONFIG = JSON.stringify({ projectId: 'demo-wave', storageBucket: 'demo-wave.appspot.com' });
const { processProjectContext } = await import('./index.js');
const auth = { uid: 'user-id', token: {} };

test('rejects unauthenticated requests before processing files', async () => {
  await assert.rejects(processProjectContext.run({ data: { name: 'file.txt', data: 'SGk=' } }), { code: 'unauthenticated' });
});

test('processes authenticated requests and returns unavailable counts without a model', async () => {
  const response = await processProjectContext.run({ auth, data: { name: 'file.txt', data: Buffer.from('Mission').toString('base64') } });
  assert.deepEqual(response, { part: { text: 'Mission' }, tokenCount: null });
});

test('returns useful errors for invalid payloads and files', async () => {
  for (const data of [{}, { name: 'file.txt', data: 'bad base64' }, { name: 'file.json', data: 'YnJva2Vu' }, { name: 'file.txt', data: 'SGk=', storagePath: 'other' }]) {
    await assert.rejects(processProjectContext.run({ auth, data }), { code: 'invalid-argument' });
  }
});

test('saved-file downloads forward Authorization and enforce Storage access', async () => {
  const originalFetch = globalThis.fetch;
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url, options };
    return new Response('Saved content');
  };
  const input = { auth, rawRequest: { get: () => 'Bearer caller-id-token' }, data: { name: 'file.txt', storagePath: 'contexts/recipe-id/file.txt' } };
  try {
    const response = await processProjectContext.run(input);
    assert.equal(response.part.text, 'Saved content');
    assert.match(request.url, /contexts%2Frecipe-id%2Ffile.txt/);
    assert.equal(request.options.headers.Authorization, 'Firebase caller-id-token');
    globalThis.fetch = async () => new Response('Forbidden', { status: 403 });
    await assert.rejects(processProjectContext.run(input), { code: 'permission-denied' });
  } finally {
    globalThis.fetch = originalFetch;
  }
});
