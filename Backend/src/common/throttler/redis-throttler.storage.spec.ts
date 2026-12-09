import { ConfigService } from '@nestjs/config';
import { RedisThrottlerStorage } from './redis-throttler.storage';

describe('RedisThrottlerStorage', () => {
  const makeConfig = (overrides: Record<string, any> = {}): ConfigService =>
    ({
      get: jest.fn((key: string, def?: any) =>
        overrides[key] !== undefined ? overrides[key] : def,
      ),
    }) as unknown as ConfigService;

  it('increments distributed counters atomically via Redis eval and enforces block threshold', async () => {
    const fakeRedis: any = {
      status: 'ready',
      eval: jest
        .fn()
        .mockResolvedValueOnce([1, 59500, 0, 0])
        .mockResolvedValueOnce([11, 58000, 1, 60000]),
      quit: jest.fn().mockResolvedValue('OK'),
      disconnect: jest.fn(),
    };

    const storage = new RedisThrottlerStorage(
      makeConfig({ 'redis.keyPrefix': 'ielts:prod:', nodeEnv: 'production' }),
      fakeRedis,
    );

    const first = await storage.increment('ip-1', 60000, 10, 60000, 'login');
    expect(first).toEqual({
      totalHits: 1,
      timeToExpire: 60,
      isBlocked: false,
      timeToBlockExpire: 0,
    });
    expect(fakeRedis.eval).toHaveBeenCalledWith(
      expect.any(String),
      2,
      'ielts:prod:throttle:login:ip-1:hits',
      'ielts:prod:throttle:login:ip-1:block',
      '60000',
      '10',
      '60000',
    );

    const blocked = await storage.increment('ip-1', 60000, 10, 60000, 'login');
    expect(blocked).toEqual({
      totalHits: 11,
      timeToExpire: 58,
      isBlocked: true,
      timeToBlockExpire: 60,
    });

    await storage.onApplicationShutdown();
    expect(fakeRedis.quit).toHaveBeenCalled();
  });

  it('falls back safely to in-memory storage when Redis eval fails or is unavailable', async () => {
    const brokenRedis: any = {
      status: 'end',
      eval: jest.fn().mockRejectedValue(new Error('ECONNREFUSED')),
      quit: jest.fn().mockResolvedValue('OK'),
      disconnect: jest.fn(),
    };

    const storage = new RedisThrottlerStorage(
      makeConfig({ nodeEnv: 'test' }),
      brokenRedis,
    );

    const res1 = await storage.increment('ip-local', 60000, 2, 0, 'default');
    const res2 = await storage.increment('ip-local', 60000, 2, 0, 'default');
    const res3 = await storage.increment('ip-local', 60000, 2, 0, 'default');

    expect(res1.isBlocked).toBe(false);
    expect(res2.isBlocked).toBe(false);
    expect(res3.isBlocked).toBe(true);

    await storage.onApplicationShutdown();
  });
});
