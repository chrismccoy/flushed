import { createHmac } from 'node:crypto';
import { newToken } from '../lib/tokens.js';

export const UNAVAILABLE_MESSAGE = "This shared result isn't available.";

export const VIEW_RETENTION_DAYS = 90;

const TOKEN_LENGTH = 32;

const PREVIEW_BOT_NAMES = [
  'whatsapp',
  'facebookexternalhit',
  'facebookcatalog',
  'slackbot',
  'slack-imgproxy',
  'twitterbot',
  'linkedinbot',
  'discordbot',
  'telegrambot',
  'googlebot',
  'bingbot',
  'applebot',
  'duckduckbot',
  'yandexbot',
  'pinterestbot',
  'redditbot',
  'skypeuripreview',
  'bot',
  'link ?preview',
];
const PREVIEW_BOT_PATTERN = new RegExp(`\\b(?:${PREVIEW_BOT_NAMES.join('|')})\\b|(?:crawler|spider)\\b`, 'i');

export function newNonce() {
  return newToken();
}

export function shareToken(secret, nonce) {
  return createHmac('sha256', secret).update(`share:${nonce}`).digest('base64url').slice(0, TOKEN_LENGTH);
}

export function isPreviewBot(userAgent) {
  return typeof userAgent === 'string' && PREVIEW_BOT_PATTERN.test(userAgent);
}
