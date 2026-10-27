import { Router } from 'express';
import { TOO_MANY, rateLimit } from '../rate-limit.js';
import { toResultView } from '../../domain/result-view.js';
import { UNAVAILABLE_MESSAGE, isPreviewBot } from '../../domain/share-links.js';
import { formatUtc } from '../format.js';
import { noStore, renderPublic } from '../respond.js';
import { BRAND } from '../../config/brand.js';
import { PATHS } from '../../config/paths.js';

const SHARE_META = Object.freeze({
  title: `A shared result on ${BRAND.name}`,
  description: 'Open the link to see the result.',
});

export function createShareRouter({ sharesService, shareLimiter }) {
  const router = Router();

  function shareHeaders(_req, res, next) {
    noStore(res).set('X-Robots-Tag', 'noindex');
    next();
  }

  const limit = rateLimit({
    limiter: shareLimiter,
    key: (req) => `share:${req.ip}`,
    message: TOO_MANY,
    onRefused: (_req, res, text) =>
      renderPublic(res.status(429), 'pages/error', {
        title: 'Too many requests',
        message: text,
        meta: SHARE_META,
        link: { href: PATHS.front, label: `Go to ${BRAND.name}` },
      }),
  });

  router.get(`${PATHS.share}/:token`, shareHeaders, limit, (req, res) => {
    const userAgent = req.get('user-agent');
    const row = sharesService.open(req.params.token, {
      ip: req.ip,
      userAgent,
      viewer: req.user,
      record: req.method !== 'HEAD',
    });
    if (!row) {
      return renderPublic(res.status(404), 'pages/share-unavailable', { title: UNAVAILABLE_MESSAGE, meta: SHARE_META });
    }
    if (isPreviewBot(userAgent)) {
      return renderPublic(res, 'pages/share-preview', { title: SHARE_META.title, meta: SHARE_META });
    }
    return renderPublic(res, 'pages/share', {
      title: 'Shared result',
      meta: SHARE_META,
      result: toResultView(row),
      when: formatUtc(row.created_at),
    });
  });

  return router;
}
