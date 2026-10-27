import { createHash, randomBytes } from 'node:crypto';

export function newToken() {
  return randomBytes(32).toString('base64url');
}

export function sha256Hex(text) {
  return createHash('sha256').update(text).digest('hex');
}

export function hashToken(token) {
  return sha256Hex(String(token));
}
