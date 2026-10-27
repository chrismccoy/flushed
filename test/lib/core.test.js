import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLogger } from '../../lib/logger.js';
import { hashPassword, verifyPassword } from '../../lib/password.js';
import { hashToken, newToken, sha256Hex } from '../../lib/tokens.js';
import {
  AppError,
  ValidationError,
  InvalidCredentialsError,
  NoCreditsError,
  QueueFullError,
  NotFoundError,
  NotConfiguredError,
  ProviderError,
  ANALYSIS_FAILED_MESSAGE,
  GENERIC_ERROR_MESSAGE,
  toPublicError,
} from '../../lib/errors.js';
import { encrypt, decrypt, parseKey } from '../../lib/secret-box.js';

test('password round-trip and rejection', async () => {
  const h = await hashPassword('correct horse');
  assert.equal(await verifyPassword('correct horse', h), true);
  assert.equal(await verifyPassword('wrong', h), false);
  assert.equal(await verifyPassword('x', 'garbage'), false);
  assert.equal(await verifyPassword('x', null), false);
});

test('tokens', () => {
  const t = newToken();
  assert.match(t, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(t, newToken());
  assert.equal(sha256Hex('a'), sha256Hex('a'));
  assert.match(sha256Hex('a'), /^[0-9a-f]{64}$/);
  assert.notEqual(sha256Hex('a'), sha256Hex('b'));
});

test('hashToken is sha256Hex of the token text', () => {
  assert.equal(hashToken('abc'), sha256Hex('abc'));
  assert.equal(hashToken(123), sha256Hex('123'));
});

test('sha256Hex matches the standard SHA-256 test vector', () => {
  assert.equal(sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

test('secret box', () => {
  const k1 = Buffer.alloc(32, 1);
  const k2 = Buffer.alloc(32, 2);
  const enc = encrypt('sk-x', k1);
  assert.ok(enc.startsWith('enc:v1:'));
  assert.equal(decrypt(enc, k1), 'sk-x');
  assert.equal(decrypt(enc, k2), null);
  assert.equal(decrypt(enc.slice(0, -4) + 'AAAA', k1), null);
  assert.equal(decrypt('plain', k1), null);
  assert.equal(decrypt('enc:v1:', k1), null);
  assert.equal(decrypt(null, k1), null);
  assert.equal(decrypt(enc, null), null);
  assert.throws(() => encrypt('x', null));
});

test('parseKey', () => {
  assert.equal(parseKey('ab'.repeat(32)).length, 32);
  assert.equal(parseKey(Buffer.alloc(32, 3).toString('base64')).length, 32);
  assert.equal(parseKey('short'), null);
  assert.equal(parseKey(undefined), null);
});

test('toPublicError never leaks unknown messages', () => {
  const r = toPublicError(new Error('secret sk-abc'));
  assert.deepEqual(r, { status: 500, message: GENERIC_ERROR_MESSAGE });
  assert.ok(!r.message.includes('sk-abc'));
  assert.equal(ANALYSIS_FAILED_MESSAGE, 'Something went wrong while analyzing your photo. Please try again.');
  assert.deepEqual(toPublicError(null), { status: 500, message: GENERIC_ERROR_MESSAGE });
  assert.deepEqual(toPublicError(null, ANALYSIS_FAILED_MESSAGE), { status: 500, message: ANALYSIS_FAILED_MESSAGE });
});

test('typed errors map to public status and copy', () => {
  const cases = [
    [new InvalidCredentialsError('internal'), 401, 'Incorrect email or password.'],
    [new NoCreditsError(), 402, 'You have no credits left. Ask the admin for more.'],
    [new QueueFullError(), 429, 'The queue is full. Try again in a minute.'],
    [new NotFoundError(), 404, 'Not found.'],
    [new NotConfiguredError(), 503, 'Analysis is not set up yet. Ask the admin.'],
    [new ProviderError('upstream said sk-zzz', { status: 500 }), 502, ANALYSIS_FAILED_MESSAGE],
    [new ValidationError('This invite link has already been used.'), 400, 'This invite link has already been used.'],
    [new AppError('x'), 500, GENERIC_ERROR_MESSAGE],
  ];
  for (const [err, status, message] of cases) {
    assert.deepEqual(toPublicError(err), { status, message });
  }
});

test('createLogger writes JSON lines to the streams it is given', () => {
  const out = [];
  const err = [];
  const logger = createLogger({ out: { write: (t) => out.push(t) }, err: { write: (t) => err.push(t) } });
  logger.info('hello', { n: 1 });
  logger.warn('careful');
  logger.error('broken');
  assert.equal(out.length, 1);
  assert.equal(JSON.parse(out[0]).message, 'hello');
  assert.deepEqual(
    err.map((t) => JSON.parse(t).level),
    ['warn', 'error'],
  );
});

test('password hashes record their scrypt parameters; legacy salt:key hashes still verify', async () => {
  const { scryptSync, randomBytes } = await import('node:crypto');
  const h = await hashPassword('correct horse');
  assert.match(h, /^scrypt\$16384\$8\$1\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
  const salt = randomBytes(16);
  const legacy = `${salt.toString('hex')}:${scryptSync('old password', salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex')}`;
  assert.equal(await verifyPassword('old password', legacy), true);
  assert.equal(await verifyPassword('wrong', legacy), false);
  const parts = h.split('$');
  assert.equal(await verifyPassword('correct horse', ['scrypt', String(2 ** 30), ...parts.slice(2)].join('$')), false);
  assert.equal(await verifyPassword('correct horse', ['scrypt', '1000', ...parts.slice(2)].join('$')), false);
  assert.equal(await verifyPassword('correct horse', `${h}$extra`), false);
});

test('a stored hash cannot make verification use more than 128 MiB of scrypt memory', async () => {
  const { scryptSync, randomBytes } = await import('node:crypto');
  const hashWith = (N, r) => {
    const salt = randomBytes(16);
    const key = scryptSync('pw', salt, 64, { N, r, p: 1, maxmem: 128 * N * r + 1024 * 1024 });
    return `scrypt$${N}$${r}$1$${salt.toString('hex')}$${key.toString('hex')}`;
  };
  assert.equal(await verifyPassword('pw', hashWith(2 ** 17, 8)), true);
  assert.equal(await verifyPassword('pw', hashWith(2 ** 17, 16)), false);
});

test('the logger never throws on fields JSON cannot encode: BigInt becomes text, a cycle a marker', () => {
  const out = [];
  const logger = createLogger({ out: { write: (t) => out.push(t) }, err: { write: () => {} } });
  const loop = { name: 'loop' };
  loop.self = loop;
  assert.doesNotThrow(() => logger.info('odd fields', { big: 10n, loop }));
  const line = JSON.parse(out[0]);
  assert.equal(line.message, 'odd fields');
  assert.equal(line.level, 'info');
  assert.equal(line.big, '10');
  assert.deepEqual(line.loop, { name: 'loop', self: '[Circular]' });
});
