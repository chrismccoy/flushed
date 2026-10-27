import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createVisionService } from '../../services/vision.service.js';
import { NotConfiguredError, ProviderError } from '../../lib/errors.js';
import { defaultReply, startStubOpenAI } from '../helpers/stub-openai.js';
import { envelope } from '../helpers/openai-stub-core.js';
import { testConfig } from '../helpers/context.js';
import { makeJpeg } from '../helpers/images.js';

const KEY = 'sk-test-secret-key-123';
let stub;
let visionService;
let jpeg;

before(async () => {
  stub = await startStubOpenAI();
  jpeg = await makeJpeg();
  visionService = createVisionService({ config: stubConfig() });
});
after(() => stub.close());
beforeEach(() => {
  stub.reset();
});

const stubConfig = () => testConfig({ OPENAI_BASE_URL: `${stub.url}/v1`, OPENAI_TIMEOUT_MS: '5000' });

const args = (over = {}) => ({
  apiKey: KEY,
  model: 'gpt-6-luna',
  effort: 'low',
  instructions: 'INSTR TEXT',
  jpeg,
  sampleType: 'stool',
  ...over,
});

test('sends the exact vision request shape', async () => {
  const out = await visionService.classify(args());
  assert.equal(out.model, 'gpt-6-luna');
  assert.equal(stub.requests.length, 1);
  const body = stub.requests[0];
  assert.equal(body.store, false);
  assert.equal(body.model, 'gpt-6-luna');
  assert.equal(body.reasoning.effort, 'low');
  assert.equal(body.instructions, 'INSTR TEXT');
  const [text, image] = body.input[0].content;
  assert.equal(body.input[0].role, 'user');
  assert.equal(text.type, 'input_text');
  assert.equal(text.text, 'Classify the apparent visible color of the stool sample in this image.');
  assert.equal(image.type, 'input_image');
  assert.ok(image.image_url.startsWith('data:image/jpeg;base64,'));
  assert.equal(image.detail, 'high');
  assert.equal(body.text.format.type, 'json_schema');
  assert.equal(body.text.format.strict, true);
  assert.equal(body.text.format.name, 'stool_color_classification');
  assert.ok(body.text.format.schema.properties.classification);
});

test('valid stool reply parses', async () => {
  const { result } = await visionService.classify(args());
  assert.equal(result.classification, 'brown');
  assert.equal(result.sample_detected, true);
});

test('normalizes a no-sample reply', async () => {
  stub.respondWith((b) => JSON.stringify({ ...JSON.parse(defaultReply(b)), sample_detected: false }));
  const { result } = await visionService.classify(args());
  assert.equal(result.classification, 'inconclusive');
  assert.equal(result.confidence, 'low');
});

test('urine-only label for stool is a ProviderError', async () => {
  stub.respondWith((b) => JSON.stringify({ ...JSON.parse(defaultReply(b)), classification: 'amber' }));
  await assert.rejects(visionService.classify(args()), ProviderError);
});

test('non-JSON text is a ProviderError without leaking output', async () => {
  stub.respondWith(() => 'this is not json SECRETOUTPUT');
  await assert.rejects(visionService.classify(args()), (e) => {
    assert.ok(e instanceof ProviderError);
    assert.ok(!e.message.includes('SECRETOUTPUT'));
    assert.ok(!String(e.cause ?? '').includes('SECRETOUTPUT'));
    return true;
  });
});

test('empty output is a ProviderError', async () => {
  stub.respondWith(() => '');
  await assert.rejects(visionService.classify(args()), ProviderError);
});

test('refusal part is a ProviderError', async () => {
  stub.respondWith(() => ({
    status: 200,
    json: envelope({ model: 'm', content: [{ type: 'refusal', refusal: 'REFUSAL TEXT' }] }),
  }));
  await assert.rejects(visionService.classify(args()), (e) => {
    assert.ok(e instanceof ProviderError);
    assert.ok(!e.message.includes('REFUSAL TEXT'));
    return true;
  });
});

test('incomplete status is a ProviderError', async () => {
  stub.respondWith(() => ({
    status: 200,
    json: envelope({ status: 'incomplete', model: 'm', incompleteReason: 'max_output_tokens' }),
  }));
  await assert.rejects(visionService.classify(args()), ProviderError);
});

test('HTTP 500 is a ProviderError and leaks no key', async () => {
  stub.respondWith(() => ({ status: 500, json: { error: { message: `boom ${KEY}`, type: 'server_error' } } }));
  await assert.rejects(visionService.classify(args()), (e) => {
    assert.ok(e instanceof ProviderError);
    assert.equal(e.status, 500);
    assert.ok(!e.message.includes('sk-test'));
    assert.ok(!String(e.cause ?? '').includes('sk-test'));
    return true;
  });
});

test('null apiKey is NotConfiguredError', async () => {
  await assert.rejects(visionService.classify(args({ apiKey: null })), NotConfiguredError);
  assert.equal(stub.requests.length, 0);
});

test('clients are cached per api key', async () => {
  const keys = [];
  const svc = createVisionService({
    config: stubConfig(),
    makeClient: (k) => {
      keys.push(k);
      return {
        responses: {
          create: async (body) => ({ status: 'completed', output: [], output_text: defaultReply(body) }),
        },
      };
    },
  });
  await svc.classify(args({ apiKey: 'a' }));
  await svc.classify(args({ apiKey: 'a' }));
  await svc.classify(args({ apiKey: 'b' }));
  assert.deepEqual(keys, ['a', 'b']);
});
