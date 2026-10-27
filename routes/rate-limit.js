import { jsonError } from './respond.js';

export const TOO_MANY = 'Too many attempts. Try again in a few minutes.';

export function rateLimit({
  limiter,
  key = (req) => req.ip ?? 'unknown',
  message = 'Too many attempts. Try again later.',
  onRefused = (_req, res, text) => jsonError(res, 429, text),
}) {
  return (req, res, next) => {
    const { allowed, remaining, resetInSeconds } = limiter.check(key(req));
    res.setHeader('RateLimit-Remaining', String(remaining));
    res.setHeader('RateLimit-Reset', String(resetInSeconds));
    if (allowed) return next();
    res.setHeader('Retry-After', String(resetInSeconds));
    return onRefused(req, res, message, resetInSeconds);
  };
}

export function formLimit({ limiter, key, render }) {
  return rateLimit({
    limiter,
    key,
    message: TOO_MANY,
    onRefused: (req, res, text) => render(req, res, { status: 429, error: text }),
  });
}
