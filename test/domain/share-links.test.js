import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  UNAVAILABLE_MESSAGE,
  VIEW_RETENTION_DAYS,
  isPreviewBot,
  newNonce,
  shareToken,
} from '../../domain/share-links.js';
import { PATHS } from '../../config/paths.js';

test('newNonce: 32 random bytes as base64url, different each call', () => {
  const a = newNonce();
  assert.match(a, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(a, newNonce());
});

test('shareToken: deterministic 32-char base64url token', () => {
  const t = shareToken('secret', 'nonce');
  assert.equal(t, shareToken('secret', 'nonce'));
  assert.match(t, /^[A-Za-z0-9_-]{32}$/);
});

test('shareToken: known-answer vector', () => {
  assert.equal(shareToken('secret', 'nonce'), 'NWxpDZgTbE_dbHNZ0KoI4YwzlVcnDHiK');
});

test('shareToken: differs by secret and by nonce', () => {
  assert.notEqual(shareToken('secret', 'nonce'), shareToken('other', 'nonce'));
  assert.notEqual(shareToken('secret', 'nonce'), shareToken('secret', 'other'));
});

test('constants', () => {
  assert.equal(PATHS.share, '/s');
  assert.equal(UNAVAILABLE_MESSAGE, "This shared result isn't available.");
  assert.equal(VIEW_RETENTION_DAYS, 90);
});

test('isPreviewBot: true for link-preview fetchers and crawlers', () => {
  for (const ua of [
    'Slackbot-LinkExpanding 1.0',
    'WhatsApp/2.23',
    'facebookexternalhit/1.1',
    'Twitterbot/1.0',
    'Discordbot/2.0',
    'TelegramBot',
    'LinkedInBot/1.0',
    'SkypeUriPreview',
    'Applebot/0.1',
    'Googlebot/2.1',
    'bingbot/2.0',
    'SomeCrawler',
    'link preview fetcher',
    'Some Spider 1.0',
  ]) {
    assert.equal(isPreviewBot(ua), true, ua);
  }
});

test('isPreviewBot: false for real browsers and missing agents', () => {
  for (const ua of [
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
    '',
    undefined,
  ]) {
    assert.equal(isPreviewBot(ua), false, String(ua));
  }
});
