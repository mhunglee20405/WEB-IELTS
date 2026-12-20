import { deadlineHeartbeatKey } from '../../jobs/jobs.constants';
import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { HealthIndicator, HealthIndicatorResult, HealthCheckError } from '@nestjs/terminus';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { buildRedisConnectionOptions } from 'src/config/redis.util';

@Injectable()
export class RedisHealthIndicator extends HealthIndicator implements OnModuleDestroy {
  private readonly logger = new Logger(RedisHealthIndicator.name);
  private client: Redis | null = null;

  constructor(private readonly configService: ConfigService) {
    super();
  }

  private getOrCreateClient(): Redis {
    if (!this.client) {
      const isTestEnv =
        (this.configService.get<string>('nodeEnv') || process.env.NODE_ENV) === 'test';
      this.client = new Redis({
        ...buildRedisConnectionOptions(this.configService),
        connectTimeout: 1500,
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
        retryStrategy: isTestEnv ? () => null : (times: number) => Math.min(times * 500, 5000),
        lazyConnect: true,
      });
      if (typeof this.client.on === 'function') {
        this.client.on('error', () => {
          // Handled via connect()/ping() try-catch in isHealthy()
        });
      }
    }
    return this.client;
  }

  async onModuleDestroy(): Promise<void> {
    if (!this.client) {
      return;
    }
    const current = this.client;
    this.client = null;
    try {
      if (current.status === 'ready') {
        await current.quit();
      } else {
        current.disconnect();
      }
    } catch {
      try {
        current.disconnect();
      } catch {
        // ignore on shutdown
      }
    }
  }

  async worker(): Promise<HealthIndicatorResult> {
    const client = this.getOrCreateClient();
    try {
      if (client.status === 'wait' || client.status === 'end') await client.connect();
      const completedAt = await client.get(deadlineHeartbeatKey(this.configService.get<string>('redis.keyPrefix')));
      if (completedAt) {
        return this.getStatus('worker', true, {
          completedAt: new Date(Number(completedAt)).toISOString(),
          penaltiesPaused: process.env.PAUSE_PENALTIES === 'true',
        });
      }
    } catch {
      this.logger.warn('Cannot verify deadline worker heartbeat');
    }
    throw new HealthCheckError('No recent deadline job', this.getStatus('worker', false));
  }

  async isHealthy(key: string): Promise<HealthIndicatorResult> {
    const nodeEnv = this.configService.get<string>('nodeEnv', 'development');
    const redisRequired = process.env.REDIS_REQUIRED === 'true' || nodeEnv === 'production';

    const client = this.getOrCreateClient();
    try {
      if (client.status === 'wait' || client.status === 'end') {
        await client.connect();
      }
      const pong = await client.ping();

      if (pong === 'PONG') {
        return this.getStatus(key, true);
      }
      throw new Error(`Unexpected Redis response: ${pong}`);
    } catch (err: any) {
      if (!redisRequired) {
        this.logger.debug(
          `Redis optional in ${nodeEnv} mode (offline: ${err.message}); reporting degraded-ready.`,
        );
        return this.getStatus(key, true, {
          mode: 'optional_offline',
          message: err.message,
        });
      }

      this.logger.warn(`Redis readiness check failed: ${err.message}`);
      throw new HealthCheckError(
        'Redis ping failed',
        this.getStatus(key, false, { message: err.message }),
      );
    }
  }
}
