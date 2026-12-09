import { ConfigService } from '@nestjs/config';
import { HealthCheckError } from '@nestjs/terminus';
import Redis from 'ioredis';
import { RedisHealthIndicator } from './redis.health';

jest.mock('ioredis', () => ({
  __esModule: true,
  default: jest.fn(),
}));

describe('RedisHealthIndicator (Persistent Connection)', () => {
  const MockedRedis = Redis as unknown as jest.Mock;

  beforeEach(() => {
    MockedRedis.mockReset();
  });

  it('reuses a single persistent ioredis instance across multiple ready checks and closes on onModuleDestroy', async () => {
    const mockClient: any = {
      status: 'wait',
      on: jest.fn(),
      connect: jest.fn(async () => {
        mockClient.status = 'ready';
      }),
      ping: jest.fn().mockResolvedValue('PONG'),
      quit: jest.fn().mockResolvedValue('OK'),
      disconnect: jest.fn(),
    };
    MockedRedis.mockImplementation(() => mockClient);

    const configService = {
      get: jest.fn((key: string, def?: unknown) => {
        if (key === 'nodeEnv') return 'production';
        if (key === 'redis.url') return 'rediss://default:secret@redis.cloud.internal:6380';
        return def;
      }),
    } as unknown as ConfigService;

    const indicator = new RedisHealthIndicator(configService);

    const res1 = await indicator.isHealthy('redis');
    const res2 = await indicator.isHealthy('redis');
    const res3 = await indicator.isHealthy('redis');

    expect(res1).toEqual({ redis: { status: 'up' } });
    expect(res2).toEqual({ redis: { status: 'up' } });
    expect(res3).toEqual({ redis: { status: 'up' } });

    expect(MockedRedis).toHaveBeenCalledTimes(1);
    expect(MockedRedis).toHaveBeenCalledWith(
      expect.objectContaining({
        host: 'redis.cloud.internal',
        port: 6380,
        username: 'default',
        password: 'secret',
        tls: {},
      }),
    );
    expect(mockClient.connect).toHaveBeenCalledTimes(1);
    expect(mockClient.ping).toHaveBeenCalledTimes(3);
    expect(mockClient.quit).not.toHaveBeenCalled();

    await indicator.onModuleDestroy();
    expect(mockClient.quit).toHaveBeenCalledTimes(1);
  });

  it('throws HealthCheckError in production when ping fails and reports optional_offline in development', async () => {
    const mockClient: any = {
      status: 'wait',
      on: jest.fn(),
      connect: jest.fn().mockRejectedValue(new Error('ECONNREFUSED')),
      ping: jest.fn(),
      quit: jest.fn(),
      disconnect: jest.fn(),
    };
    MockedRedis.mockImplementation(() => mockClient);

    const prodIndicator = new RedisHealthIndicator({
      get: jest.fn((key: string, def?: unknown) => (key === 'nodeEnv' ? 'production' : def)),
    } as unknown as ConfigService);
    await expect(prodIndicator.isHealthy('redis')).rejects.toThrow(HealthCheckError);
    await prodIndicator.onModuleDestroy();

    const devIndicator = new RedisHealthIndicator({
      get: jest.fn((key: string, def?: unknown) => (key === 'nodeEnv' ? 'development' : def)),
    } as unknown as ConfigService);
    const devRes = await devIndicator.isHealthy('redis');
    expect(devRes).toEqual({
      redis: {
        status: 'up',
        mode: 'optional_offline',
        message: 'ECONNREFUSED',
      },
    });
    await devIndicator.onModuleDestroy();
  });
});
