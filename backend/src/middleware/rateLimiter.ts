import type { NextFunction, Request, Response } from "express";
import { TooManyRequestsError } from "../utils/errors";

interface Bucket {
  count: number;
  resetAt: number;
}

export function createRateLimiter(options: { windowMs: number; maxRequests: number; keyPrefix?: string }) {
  const buckets = new Map<string, Bucket>();

  // Periodic cleanup to prevent unbounded growth
  const interval = setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of buckets.entries()) {
      if (bucket.resetAt <= now) {
        buckets.delete(key);
      }
    }
  }, Math.max(options.windowMs, 60_000));
  interval.unref?.();

  return (req: Request, res: Response, next: NextFunction): void => {
    const identity = req.user?.userId ?? req.ip ?? "unknown";
    const key = `${options.keyPrefix ?? "global"}:${identity}`;
    const now = Date.now();
    const existing = buckets.get(key);

    if (!existing || existing.resetAt <= now) {
      const resetAt = now + options.windowMs;
      buckets.set(key, { count: 1, resetAt });
      res.setHeader("X-RateLimit-Limit", String(options.maxRequests));
      res.setHeader("X-RateLimit-Remaining", String(options.maxRequests - 1));
      res.setHeader("X-RateLimit-Reset", String(Math.ceil(resetAt / 1000)));
      next();
      return;
    }

    existing.count += 1;
    const remaining = Math.max(0, options.maxRequests - existing.count);
    res.setHeader("X-RateLimit-Limit", String(options.maxRequests));
    res.setHeader("X-RateLimit-Remaining", String(remaining));
    res.setHeader("X-RateLimit-Reset", String(Math.ceil(existing.resetAt / 1000)));

    if (existing.count > options.maxRequests) {
      next(new TooManyRequestsError());
      return;
    }

    next();
  };
}
