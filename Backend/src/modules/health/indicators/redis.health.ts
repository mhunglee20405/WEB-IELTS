import { Injectable, Logger } from '@nestjs/common';
import { HealthIndicator, HealthIndicatorResult, HealthCheckError } from '@nestjs/terminus';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

@Injectable()
export class RedisHealthIndicator extends HealthIndicator {
  private readonly logger = new Logger(RedisHealthIndicator.name);

  constructor(private readonly configService: ConfigService) {
    super();
  }

  async isHealthy(key: string): Promise<HealthIndicatorResult> {
    const nodeEnv = this.configService.get<string>('nodeEnv', 'development');
    const redisRequired = process.env.REDIS_REQUIRED === 'true' || nodeEnv === 'production';
    const host = this.configService.get<string>('redis.host', 'localhost');
    const port = this.configService.get<number>('redis.port', 6379);
    const password = this.configService.get<string>('redis.password', '') || undefined;

    let client: Redis | null = null;
    try {
      client = new Redis({
        host,
        port,
        password,
        connectTimeout: 1500,
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
        retryStrategy: () => null,
        lazyConnect: true,
      });
      client.on('error', () => {
        // Handled explicitly via connect()/ping() try-catch below
      });

      await client.connect();
      const pong = await client.ping();
      await client.quit();

      if (pong === 'PONG') {
        return this.getStatus(key, true);
      }
      throw new Error(`Unexpected Redis response: ${pong}`);
    } catch (err: any) {
      if (client) {
        try {
          client.disconnect();
        } catch {
          // ignore
        }
      }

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
