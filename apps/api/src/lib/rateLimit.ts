import type { FastifyReply, FastifyRequest } from 'fastify';

interface RateBucket {
  count: number;
  resetAt: number;
}

const activeStores: Array<Map<string, RateBucket>> = [];

export interface RateLimitOptions {
  name: string;
  max: number;
  windowMs: number;
  keyFn?: (request: FastifyRequest) => string;
  errorMessage?: string;
}

export function resetAllRateLimiters() {
  for (const store of activeStores) {
    store.clear();
  }
}

export function createRateLimiter(opts: RateLimitOptions) {
  const store = new Map<string, RateBucket>();
  activeStores.push(store);

  const sweepTimer = setInterval(() => {
    const now = Date.now();
    for (const [k, b] of store.entries()) {
      if (b.resetAt <= now) store.delete(k);
    }
  }, Math.max(30_000, opts.windowMs));
  sweepTimer.unref?.();

  return async (request: FastifyRequest, reply: FastifyReply) => {
    const now = Date.now();
    const keyPart = opts.keyFn
      ? opts.keyFn(request)
      : request.user?.userId || request.ip || 'anon';
    const key = `${opts.name}:${keyPart}`;

    let bucket = store.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + opts.windowMs };
      store.set(key, bucket);
    }

    bucket.count += 1;
    const remaining = Math.max(0, opts.max - bucket.count);
    const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));

    reply.header('X-RateLimit-Limit', String(opts.max));
    reply.header('X-RateLimit-Remaining', String(remaining));

    if (bucket.count > opts.max) {
      reply.header('Retry-After', String(retryAfterSec));
      return reply.status(429).send({
        error:
          opts.errorMessage ||
          `Too many requests. Please wait ${retryAfterSec}s before trying again.`,
        retryAfterSec,
      });
    }
  };
}
