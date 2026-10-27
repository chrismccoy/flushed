import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startStubOpenAI } from './stub-openai.js';

function callStub(url) {
  return fetch(`${url}/v1/responses`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'gpt-test' }),
  });
}

test('a responder that throws answers 500 and the error is recorded', async (t) => {
  const stub = await startStubOpenAI();
  t.after(() => stub.close());
  stub.respondWith(() => {
    throw new Error('responder broke');
  });
  const res = await callStub(stub.url);
  assert.equal(res.status, 500);
  assert.match((await res.json()).error.message, /responder broke/);
  assert.equal(stub.errors.length, 1);
  assert.match(stub.errors[0].message, /responder broke/);
});

test('a responder that returns nothing answers 500 and the error is recorded', async (t) => {
  const stub = await startStubOpenAI();
  t.after(() => stub.close());
  stub.respondWith(() => undefined);
  const res = await callStub(stub.url);
  assert.equal(res.status, 500);
  assert.equal(stub.errors.length, 1);
});

test('reset() forgets recorded responder errors', async (t) => {
  const stub = await startStubOpenAI();
  t.after(() => stub.close());
  stub.respondWith(async () => {
    throw new Error('async break');
  });
  assert.equal((await callStub(stub.url)).status, 500);
  stub.reset();
  assert.deepEqual(stub.errors, []);
  assert.equal((await callStub(stub.url)).status, 200);
});
