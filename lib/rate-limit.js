import { systemNow } from './time.js';

const SWEEP_INTERVAL_MS = 60_000;

export function createRateLimiter({ repository, windowMs, max, now = systemNow }) {
  let lastSweep = now().getTime();

  function check(key, bounds = {}) {
    const windowSize = bounds.windowMs ?? windowMs;
    const ceiling = bounds.max ?? max;
    const currentTime = now().getTime();

    if (currentTime - lastSweep >= SWEEP_INTERVAL_MS) {
      repository.sweep(currentTime);
      lastSweep = currentTime;
    }

    const { count, expiresAt } = repository.hit(key, currentTime, windowSize);
    const resetInSeconds = Math.max(1, Math.ceil((expiresAt - currentTime) / 1000));

    return {
      allowed: count <= ceiling,
      remaining: Math.max(0, ceiling - count),
      resetInSeconds,
    };
  }

  return { check };
}
