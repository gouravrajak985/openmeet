import Redis from "ioredis";
import { logger } from "./logger";
import { config } from "./config";

/** Prefix for all Redis keys to avoid collisions with other apps sharing the same Redis. */
export const REDIS_KEY_PREFIX = "sherymeet:";

/** Custom error for Redis failures - surfaces as 503 Service Unavailable in API responses. */
export class RedisError extends Error {
  constructor(
    message: string,
    public readonly cause?: unknown,
  ) {
    super(message);
    this.name = "RedisError";
  }
}

/**
 * Shared distributed store for rate limiting and replay (nonce) protection.
 *
 * Backed exclusively by Redis (REDIS_URL is a required env var — see
 * config.ts) so counters and nonces hold across restarts and multiple
 * instances. There is no in-memory fallback: if Redis is unreachable, calls
 * throw and are surfaced as a 5xx by the central error handler (see
 * run-middlewares.ts) rather than silently degrading to per-process state.
 * The browser-facing per-IP limit is the exception: it lets the request
 * through when Redis fails (see ip-rate-limit-middleware.ts).
 *
 * Every command has a time limit. Without one, a connection the network
 * dropped silently (production, 18 Nov 2026: requests hung until the load
 * balancer returned 504) never errors, so every request waits forever.
 */

/** A Redis command gets this long to answer before it fails with a RedisError. */
const COMMAND_TIMEOUT_MS = 2_000;
/** Idle time before the OS starts TCP keepalive probes, to notice a dead peer. */
const KEEPALIVE_MS = 10_000;
/** At most one forced reconnect in this window, so a burst of timeouts reconnects once. */
const RECONNECT_COOLDOWN_MS = 5_000;

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  reset: number;
}

export interface AppStore {
  /** Redis SET NX semantics: returns true only if the key was newly set. */
  setNx(key: string, value: string, ttlSeconds: number): Promise<boolean>;
  /** Sliding-window rate limit check that also records the current request. */
  checkRateLimit(key: string, limit: number, windowSeconds: number): Promise<RateLimitResult>;
  /**
   * Verifies the store is actually reachable. Forces the lazy connection
   * open and round-trips a PING so a boot-time caller (instrumentation.ts)
   * finds out immediately whether Redis is up, instead of on the first
   * request.
   */
  connect(): Promise<void>;
}

class RedisAppStore implements AppStore {
  private redis: Redis;
  private lastReconnectAt = 0;

  constructor(url: string) {
    this.redis = new Redis(url, {
      maxRetriesPerRequest: 2,
      connectTimeout: 5_000,
      commandTimeout: COMMAND_TIMEOUT_MS,
      keepAlive: KEEPALIVE_MS,
      lazyConnect: true,
    });
    this.redis.on("error", (err) => {
      logger.error("Redis connection error", err);
    });
  }

  /**
   * A command timed out: the connection is probably dead without the socket
   * knowing it. Drop it so ioredis opens a fresh one, and the next request gets
   * a working connection instead of timing out too.
   */
  private reconnectIfTimedOut(error: unknown): void {
    if (!(error instanceof Error) || !/timed out/i.test(error.message)) return;
    const now = Date.now();
    if (now - this.lastReconnectAt < RECONNECT_COOLDOWN_MS) return;
    this.lastReconnectAt = now;
    logger.warn("Redis command timed out; reconnecting");
    this.redis.disconnect(true);
  }

  async connect(): Promise<void> {
    try {
      logger.info("Connecting to Redis...");
      await this.redis.connect();
      await this.redis.ping();
      logger.info("Redis connected successfully!");
    } catch (error) {
      logger.error("Redis connection failed", error);
      throw error;
    }
  }

  async setNx(key: string, value: string, ttlSeconds: number): Promise<boolean> {
    try {
      const result = await this.redis.set(key, value, "EX", ttlSeconds, "NX");
      return result === "OK";
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : String(error);
      logger.error("Redis setNx failed", { key, error: errMsg });
      this.reconnectIfTimedOut(error);
      throw new RedisError("Redis connection failed", error);
    }
  }

  async checkRateLimit(
    key: string,
    limit: number,
    windowSeconds: number,
  ): Promise<RateLimitResult> {
    try {
      const now = Date.now();
      const windowMs = windowSeconds * 1000;

      // Sorted-set sliding window: drop entries outside the window, count
      // what's left, and only record this request if it's under the limit.
      const pruned = this.redis
        .multi()
        .zremrangebyscore(key, 0, now - windowMs)
        .zcard(key);
      const results = await pruned.exec();
      const count = (results?.[1]?.[1] as number) ?? 0;

      if (count >= limit) {
        const oldest = await this.redis.zrange(key, 0, 0, "WITHSCORES");
        const oldestScore = oldest.length === 2 ? Number(oldest[1]) : now;
        const reset = Math.max(1, Math.ceil((oldestScore + windowMs - now) / 1000));
        return { allowed: false, remaining: 0, reset };
      }

      await this.redis
        .multi()
        .zadd(key, now, `${now}:${Math.random().toString(36).slice(2, 8)}`)
        .expire(key, windowSeconds)
        .exec();

      return { allowed: true, remaining: limit - count - 1, reset: windowSeconds };
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : String(error);
      logger.error("Redis checkRateLimit failed", { key, error: errMsg });
      this.reconnectIfTimedOut(error);
      throw new RedisError("Redis connection failed", error);
    }
  }
}

declare global {
  var appStoreSingleton: AppStore | undefined;
}

/**
 * Returns the process-wide store instance (cached on globalThis so Next.js
 * dev-mode module reloads don't open extra Redis connections).
 */
export function getStore(): AppStore {
  if (!global.appStoreSingleton) {
    global.appStoreSingleton = new RedisAppStore(config.REDIS_URL);
  }
  return global.appStoreSingleton;
}
