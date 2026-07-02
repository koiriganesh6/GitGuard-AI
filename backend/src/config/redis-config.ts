/**
 * @file src/config/redis-config.ts
 * @description Shared IORedis connection factory for BullMQ.
 *
 * Supports two connection modes:
 *  1. REDIS_URL  — full connection string, e.g. rediss://default:password@host:port
 *                  (recommended for Upstash — paste the URL directly from the dashboard)
 *  2. Individual — REDIS_HOST + REDIS_PORT + REDIS_PASSWORD
 *
 * BullMQ required options:
 *  • maxRetriesPerRequest: null  — disables per-request timeout (required by BullMQ)
 *  • enableReadyCheck: false     — required by BullMQ
 *
 * @module config/redis
 */

import IORedis from 'ioredis';
import { env } from './env';
import { logger } from '../lib/logger';

/** Detects un-replaced placeholder values from the .env template */
const PLACEHOLDER_PATTERNS = [
  'YOUR_UPSTASH',
  'YOUR_REDIS',
  'PLACEHOLDER',
  'EXAMPLE',
];

function isPlaceholder(value: string): boolean {
  if (!value) return false;
  return PLACEHOLDER_PATTERNS.some((p) => value.toUpperCase().includes(p));
}

let _connection: IORedis | null = null;

/**
 * Returns the singleton IORedis connection used by BullMQ.
 * Creates it on first call; subsequent calls return the cached instance.
 */
export function getRedisConnection(): IORedis {
  if (!_connection) {
    // ── Detect placeholder values ──────────────────────────────────────
    const hasPlaceholderUrl = isPlaceholder(env.REDIS_URL || '');
    const hasPlaceholderHost = isPlaceholder(env.REDIS_HOST);

    if (hasPlaceholderUrl || hasPlaceholderHost) {
      logger.error(
        '🚨 REDIS MISCONFIGURATION DETECTED: Your Redis credentials are still placeholder values. ' +
        'Go to https://console.upstash.com, create a Redis database, and set REDIS_URL in your backend .env. ' +
        'BullMQ will fail to connect — AI reviews will NOT run until this is fixed.',
      );
    }

    // ── Build connection from REDIS_URL or individual vars ─────────────
    const redisUrl = env.REDIS_URL && !hasPlaceholderUrl ? env.REDIS_URL : null;

    if (redisUrl) {
      // Mode 1: Full URL (preferred for Upstash)
      logger.info('Connecting to Redis via REDIS_URL');
      _connection = new IORedis(redisUrl, {
        maxRetriesPerRequest: null, // Required by BullMQ
        enableReadyCheck: false,    // Required by BullMQ
        tls: redisUrl.startsWith('rediss://') ? {} : undefined,
      });
    } else {
      // Mode 2: Individual host/port/password
      const tls =
        env.REDIS_HOST !== 'localhost' && env.REDIS_HOST !== '127.0.0.1' ? {} : undefined;
      logger.info({ host: env.REDIS_HOST, port: env.REDIS_PORT }, 'Connecting to Redis via host/port');
      _connection = new IORedis({
        host: env.REDIS_HOST,
        port: env.REDIS_PORT,
        username: env.REDIS_PASSWORD ? 'default' : undefined,
        password: env.REDIS_PASSWORD || undefined,
        tls,
        maxRetriesPerRequest: null, // Required by BullMQ
        enableReadyCheck: false,    // Required by BullMQ
        lazyConnect: false,
      });
    }

    _connection.on('connect', () => {
      logger.info({ host: env.REDIS_HOST, port: env.REDIS_PORT }, '🔴 Redis connected');
    });

    _connection.on('error', (error) => {
      logger.error({ error }, 'Redis connection error');
    });

    _connection.on('close', () => {
      logger.warn('Redis connection closed');
    });
  }

  return _connection;
}

/**
 * Gracefully closes the Redis connection.
 * Called during application shutdown AFTER the BullMQ worker has stopped.
 */
export async function closeRedisConnection(): Promise<void> {
  if (_connection) {
    await _connection.quit();
    _connection = null;
    logger.info('Redis connection closed gracefully');
  }
}
