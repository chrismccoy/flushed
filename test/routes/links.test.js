import { test } from 'node:test';
import assert from 'node:assert/strict';
import { baseUrl, inviteUrl, linkOrigin, resetUrl, shareUrl } from '../../routes/links.js';
import { PATHS } from '../../config/paths.js';

const req = { protocol: 'http', get: (name) => (name === 'host' ? 'app.test:3000' : undefined) };

test('linkOrigin prefers PUBLIC_URL and falls back to the configured host and port, never the request', () => {
  assert.equal(
    linkOrigin({ publicUrl: 'https://flushed.example', host: '127.0.0.1', port: 3000 }),
    'https://flushed.example',
  );
  assert.equal(linkOrigin({ publicUrl: null, host: '127.0.0.1', port: 3000 }), 'http://127.0.0.1:3000');
  assert.equal(linkOrigin({ publicUrl: null, host: '::1', port: 3000 }), 'http://[::1]:3000');
  assert.equal(baseUrl('https://flushed.example'), 'https://flushed.example');
  assert.throws(() => baseUrl(null), /link origin/);
});

test('share, invite and reset URLs use the page prefixes from config/paths.js', () => {
  const publicUrl = 'https://flushed.example';
  assert.equal(shareUrl(publicUrl, req, 'tok'), `https://flushed.example${PATHS.share}/tok`);
  assert.equal(inviteUrl(publicUrl, req, 'tok'), `https://flushed.example${PATHS.invite}/tok`);
  assert.equal(resetUrl('http://127.0.0.1:3000', req, 'tok'), `http://127.0.0.1:3000${PATHS.reset}/tok`);
  assert.equal(shareUrl('http://127.0.0.1:3000', req, 'abc'), 'http://127.0.0.1:3000/s/abc');
});
