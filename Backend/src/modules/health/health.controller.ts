import { Controller, Get } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import {
  HealthCheck,
  HealthCheckService,
  MongooseHealthIndicator,
  MemoryHealthIndicator,
} from '@nestjs/terminus';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { ConfigService } from '@nestjs/config';
import { RedisHealthIndicator } from './indicators/redis.health';

const APP_VERSION = process.env.npm_package_version || '0.1.0';

@ApiTags('Health')
@SkipThrottle()
@Controller('health')
export class HealthController {
  private readonly heapThresholdBytes: number;

  constructor(
    private health: HealthCheckService,
    private mongooseHealth: MongooseHealthIndicator,
    private memoryHealth: MemoryHealthIndicator,
    private redisHealth: RedisHealthIndicator,
    private configService: ConfigService,
  ) {
    const thresholdMb = this.configService.get<number>('health.heapThresholdMb', 320);
    this.heapThresholdBytes = thresholdMb * 1024 * 1024;
  }

  @Get('live')
  @ApiOperation({
    summary: 'Liveness probe (verifies process event-loop responsiveness, independent of transient heap)',
  })
  @HealthCheck()
  async live() {
    const res = await this.health.check([
      () => Promise.resolve({ process: { status: 'up' } }),
    ]);
    return {
      ...res,
      version: APP_VERSION,
      timestamp: new Date().toISOString(),
    };
  }

  @Get('ready')
  @ApiOperation({
    summary: 'Readiness probe (verifies critical external dependencies: MongoDB & Redis readiness)',
  })
  @HealthCheck()
  async ready() {
    const res = await this.health.check([
      () => this.mongooseHealth.pingCheck('mongodb'),
      () => this.redisHealth.isHealthy('redis'),
    ]);
    return {
      ...res,
      version: APP_VERSION,
      timestamp: new Date().toISOString(),
    };
  }

  @Get('worker')
  @ApiOperation({ summary: 'Check for a completed deadline job in the current release within 130 seconds' })
  @HealthCheck()
  worker() {
    return this.health.check([() => this.redisHealth.worker()]);
  }

  @Get('memory')
  @ApiOperation({
    summary: 'Heap and memory health monitoring (isolated from liveness to prevent cascading pod termination)',
  })
  @HealthCheck()
  memory() {
    return this.health.check([
      () => this.memoryHealth.checkHeap('memory_heap', this.heapThresholdBytes),
    ]);
  }
}
