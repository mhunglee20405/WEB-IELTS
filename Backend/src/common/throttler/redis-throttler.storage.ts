import { Injectable, OnApplicationShutdown, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ThrottlerStorage, ThrottlerStorageService } from '@nestjs/throttler';
import type { ThrottlerStorageRecord } from '@nestjs/throttler/dist/throttler-storage-record.interface';
import Redis from 'ioredis';
import { buildRedisConnectionOptions } from 'src/config/redis.util';

const THROTTLE_INCREMENT_LUA = `
local hitsKey = KEYS[1]
local blockKey = KEYS[2]
local ttlMs = tonumber(ARGV[1])
local limit = tonumber(ARGV[2])
local blockDurationMs = tonumber(ARGV[3])

if blockDurationMs > 0 then
  local existingBlockTtl = redis.call('PTTL', blockKey)
  if existingBlockTtl > 0 then
    local currentHits = tonumber(redis.call('GET', hitsKey) or limit + 1)
    local hitsTtl = redis.call('PTTL', hitsKey)
    if hitsTtl < 0 then hitsTtl = ttlMs end
    return { currentHits, hitsTtl, 1, existingBlockTtl }
  end
end

local hits = redis.call('INCR', hitsKey)
if hits == 1 then
  redis.call('PEXPIRE', hitsKey, ttlMs)
end
local hitsTtl = redis.call('PTTL', hitsKey)
if hitsTtl < 0 then
  redis.call('PEXPIRE', hitsKey, ttlMs)
  hitsTtl = ttlMs
end

local isBlocked = 0
local blockTtl = 0
if hits > limit then
  isBlocked = 1
  if blockDurationMs > 0 then
    redis.call('SET', blockKey, '1', 'PX', blockDurationMs)
    blockTtl = blockDurationMs
  else
    blockTtl = hitsTtl
  end
end

return { hits, hitsTtl, isBlocked, blockTtl }
`;

@Injectable()
export class RedisThrottlerStorage implements ThrottlerStorage, OnApplicationShutdown {
  private redisClient: Redis | null = null;
  private readonly ownsClient: boolean;
  private readonly fallbackStorage = new ThrottlerStorageService();

  constructor(
    @Optional() private readonly configService?: ConfigService,
    injectedRedisClient?: Redis,
  ) {
    if (injectedRedisClient) {
      this.redisClient = injectedRedisClient;
      this.ownsClient = false;
    } else {
      this.ownsClient = true;
    }
  }

  private getOrCreateRedis(): Redis | null {
    if (this.redisClient) {
      return this.redisClient;
    }
    const nodeEnv = this.configService?.get<string>('nodeEnv') || process.env.NODE_ENV;
    if (nodeEnv === 'test') {
      return null;
    }
    const opts = buildRedisConnectionOptions(this.configService);
    const client = new Redis({
      ...opts,
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      connectTimeout: 2000,
    });
    client.on('error', () => undefined);
    this.redisClient = client;
    return client;
  }

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerStorageRecord> {
    const client = this.getOrCreateRedis();
    if (!client) {
      return this.fallbackStorage.increment(key, ttl, limit, blockDuration, throttlerName);
    }

    try {
      if (client.status === 'wait') {
        await client.connect();
      }
      const prefix =
        this.configService?.get<string>('redis.keyPrefix', 'ielts:prod:') || 'ielts:prod:';
      const baseKey = `${prefix}throttle:${throttlerName}:${key}`;
      const raw = (await client.eval(
        THROTTLE_INCREMENT_LUA,
        2,
        `${baseKey}:hits`,
        `${baseKey}:block`,
        String(Math.max(1, ttl)),
        String(Math.max(1, limit)),
        String(Math.max(0, blockDuration)),
      )) as [number, number, number, number];

      const totalHits = Number(raw[0] ?? 1);
      const timeToExpire = Math.max(1, Math.ceil(Number(raw[1] ?? ttl) / 1000));
      const isBlocked = Number(raw[2] ?? 0) === 1;
      const timeToBlockExpire = isBlocked
        ? Math.max(1, Math.ceil(Number(raw[3] ?? ttl) / 1000))
        : 0;

      return {
        totalHits,
        timeToExpire,
        isBlocked,
        timeToBlockExpire,
      };
    } catch {
      return this.fallbackStorage.increment(key, ttl, limit, blockDuration, throttlerName);
    }
  }

  async onApplicationShutdown(): Promise<void> {
    this.fallbackStorage.onApplicationShutdown();
    if (this.redisClient) {
      const client = this.redisClient;
      this.redisClient = null;
      try {
        await client.quit();
      } catch {
        client.disconnect();
      }
    }
  }
}
