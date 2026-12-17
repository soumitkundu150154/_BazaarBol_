import { getAiRateLimitConfig } from '../config/env.js';
import AppError from '../utils/AppError.js';

export const createUserRateLimiter = ({
  getConfig = getAiRateLimitConfig,
  nowFn = () => Date.now(),
  message = 'Too many AI meal plan requests. Please wait before trying again.',
} = {}) => {
  const buckets = new Map();

  const pruneExpired = (now, windowMs) => {
    for (const [key, entry] of buckets.entries()) {
      if (now >= entry.resetAt + windowMs) {
        buckets.delete(key);
      }
    }
  };

  const middleware = (req, res, next) => {
    const { windowMs, maxRequests } = getConfig();
    const now = nowFn();

    if (buckets.size > 500) {
      pruneExpired(now, windowMs);
    }

    const userKey = req.user?._id
      ? `user:${String(req.user._id)}`
      : `ip:${req.ip || 'unknown'}`;

    let entry = buckets.get(userKey);
    if (!entry || now >= entry.resetAt) {
      entry = {
        count: 0,
        resetAt: now + windowMs,
      };
    }

    entry.count += 1;
    buckets.set(userKey, entry);

    const remaining = Math.max(0, maxRequests - entry.count);
    const resetSeconds = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));

    res.setHeader('X-RateLimit-Limit', String(maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(Math.ceil(entry.resetAt / 1000)));

    if (entry.count > maxRequests) {
      res.setHeader('Retry-After', String(resetSeconds));
      return next(new AppError(message, 429));
    }

    return next();
  };

  middleware.reset = () => buckets.clear();

  return middleware;
};

export const aiRateLimiter = createUserRateLimiter();
