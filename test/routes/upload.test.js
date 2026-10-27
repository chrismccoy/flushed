import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import { prepareUpload, publicUploadError, uploadSingle } from '../../routes/upload.js';
import { tooLargeMessage } from '../../domain/upload-copy.js';
import { ANALYSIS_FAILED_MESSAGE, ProviderError, ValidationError } from '../../lib/errors.js';
import { recordingLogger } from '../helpers/fixtures.js';

test('an expected 4xx keeps its copy and is not logged', () => {
  const { logger, error: errors } = recordingLogger();
  assert.deepEqual(publicUploadError(new ValidationError('Choose urine or stool.'), logger, 'analyze failed'), {
    status: 400,
    message: 'Choose urine or stool.',
  });
  assert.deepEqual(errors, []);
});

test('a 5xx AppError and an unexpected error are logged under the label without their message', () => {
  const { logger, error: errors } = recordingLogger();
  assert.deepEqual(
    publicUploadError(new ProviderError('upstream 503', { status: 503 }), logger, 'queue upload failed'),
    {
      status: 502,
      message: ANALYSIS_FAILED_MESSAGE,
    },
  );
  assert.deepEqual(publicUploadError(new TypeError('secret detail'), logger, 'analyze failed'), {
    status: 500,
    message: ANALYSIS_FAILED_MESSAGE,
  });
  assert.deepEqual(errors, [
    ['queue upload failed', { name: 'ProviderError', status: 503 }],
    ['analyze failed', { name: 'TypeError', status: undefined }],
  ]);
});

async function postThroughPrepareUpload(form, maxUploadBytes) {
  const app = express();
  const [parse] = uploadSingle(maxUploadBytes);
  app.post('/upload', parse, async (req, res) => {
    try {
      await prepareUpload(req);
      res.json({ ok: true });
    } catch (error) {
      res.status(error.publicStatus ?? 500).json({ message: error.publicMessage, name: error.name });
    }
  });
  const server = app.listen(0);
  try {
    await once(server, 'listening');
    const res = await fetch(`http://127.0.0.1:${server.address().port}/upload`, { method: 'POST', body: form });
    return { status: res.status, body: await res.json() };
  } finally {
    server.close();
  }
}

test('prepareUpload throws the multer size failure as a 413 with the limit copy, before any other check', async () => {
  const form = new FormData();
  form.append('sample_type', 'blood');
  form.append('image', new Blob([Buffer.alloc(2 * 1024 * 1024, 1)], { type: 'image/jpeg' }), 'big.jpg');
  const { status, body } = await postThroughPrepareUpload(form, 1024 * 1024);
  assert.equal(status, 413);
  assert.equal(body.message, tooLargeMessage(1));
});

test('prepareUpload throws any other multer failure as a 400 "could not be read"', async () => {
  const form = new FormData();
  form.append('sample_type', 'urine');
  form.append('image', new Blob([Buffer.from('a')], { type: 'image/jpeg' }), 'a.jpg');
  form.append('image', new Blob([Buffer.from('b')], { type: 'image/jpeg' }), 'b.jpg');
  const { status, body } = await postThroughPrepareUpload(form, 1024 * 1024);
  assert.equal(status, 400);
  assert.equal(body.message, 'The upload could not be read. Choose one photo and try again.');
});
