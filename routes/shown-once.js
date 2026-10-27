import { hashToken } from '../lib/tokens.js';

export const SHOWN_ONCE_MS = 5 * 60 * 1000;
const MAX_ENTRIES = 1000;

export function createShownOnce({ ttlMs = SHOWN_ONCE_MS, now = Date.now } = {}) {
  const entries = new Map();

  const keyFor = (req, key) => (req.sessionToken ? `${hashToken(req.sessionToken)}:${key}` : null);

  function prune() {
    const at = now();
    for (const [key, entry] of entries) if (entry.expiresAt <= at) entries.delete(key);
    while (entries.size >= MAX_ENTRIES) entries.delete(entries.keys().next().value);
  }

  return {
    put(req, key, value) {
      const mapKey = keyFor(req, key);
      if (!mapKey) return;
      prune();
      entries.delete(mapKey);
      entries.set(mapKey, { value, expiresAt: now() + ttlMs });
    },
    take(req, key) {
      const mapKey = keyFor(req, key);
      const entry = mapKey ? entries.get(mapKey) : undefined;
      if (!entry) return null;
      entries.delete(mapKey);
      return entry.expiresAt > now() ? entry.value : null;
    },
  };
}
