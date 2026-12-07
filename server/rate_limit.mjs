import { setBoundedMap } from './cache.mjs';

const DEFAULT_MAX_TRACKED_IPS = 5000;

/**
 * Create an Express rate-limiting middleware backed by a bounded Map (zero dependencies).
 * Uses FIFO/LRU-on-write eviction via setBoundedMap so random IP floods cannot OOM memory.
 *
 * @param {object} options
 * @param {number} options.windowMs - Time window in milliseconds
 * @param {number} options.max - Maximum allowed requests per IP per window
 * @param {string} [options.keyPrefix='rl'] - Namespace prefix for store keys
 * @param {number} [options.maxTrackedIps=5000] - Upper bound on tracked IP entries
 * @param {() => number} [options.nowFn=Date.now] - Clock function (injectable for tests)
 */
export function createRateLimiter({
  windowMs,
  max,
  keyPrefix = 'rl',
  maxTrackedIps = DEFAULT_MAX_TRACKED_IPS,
  nowFn = () => Date.now(),
} = {}) {
  if (!Number.isFinite(windowMs) || windowMs <= 0) {
    throw new RangeError('createRateLimiter requires a positive windowMs');
  }
  if (!Number.isFinite(max) || max <= 0) {
    throw new RangeError('createRateLimiter requires a positive max');
  }

  const store = new Map();

  function rateLimitMiddleware(req, res, next) {
    const clientIp = req.ip || req.socket?.remoteAddress || 'unknown';
    const key = `${keyPrefix}:${clientIp}`;
    const now = nowFn();

    let entry = store.get(key);
    if (!entry || now >= entry.resetAt) {
      entry = { count: 1, resetAt: now + windowMs };
    } else {
      entry = { count: entry.count + 1, resetAt: entry.resetAt };
    }

    setBoundedMap(store, key, entry, maxTrackedIps);

    const remaining = Math.max(0, max - entry.count);
    const resetEpochSec = Math.ceil(entry.resetAt / 1000);

    res.setHeader('X-RateLimit-Limit', String(max));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(resetEpochSec));

    if (entry.count > max) {
      const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        ok: false,
        error: '請求過於頻繁，請稍後再試',
        retryAfterSec,
      });
    }

    return next();
  }

  rateLimitMiddleware.store = store;
  rateLimitMiddleware.getTrackedCount = () => store.size;

  return rateLimitMiddleware;
}
