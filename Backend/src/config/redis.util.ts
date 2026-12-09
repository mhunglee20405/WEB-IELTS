import { ConfigService } from '@nestjs/config';

export interface RedisConnectionOptions {
  host: string;
  port: number;
  username?: string;
  password?: string;
  db?: number;
  family?: number;
  tls?: Record<string, unknown>;
}

function isRailwayInternalHost(host: string): boolean {
  return host.trim().toLowerCase().endsWith('.railway.internal');
}

/**
 * Builds shared Redis connection options supporting both managed cloud URLs
 * (`redis://` and `rediss://` with TLS) and discrete host/port/password vars.
 */
export function buildRedisConnectionOptions(
  configService?: Pick<ConfigService, 'get'>,
): RedisConnectionOptions {
  const rawUrl = (
    configService?.get<string>('redis.url', '') ??
    configService?.get<string>('REDIS_URL', '') ??
    ''
  ).trim();

  if (rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol === 'redis:' || parsed.protocol === 'rediss:') {
        const host = parsed.hostname.replace(/^\[|\]$/g, '') || 'localhost';
        const port = parsed.port ? parseInt(parsed.port, 10) : 6379;
        const result: RedisConnectionOptions = {
          host,
          port: Number.isFinite(port) && port > 0 ? port : 6379,
        };

        if (parsed.username) {
          result.username = decodeURIComponent(parsed.username);
        }
        if (parsed.password) {
          result.password = decodeURIComponent(parsed.password);
        }
        if (/^\/\d+$/.test(parsed.pathname)) {
          result.db = parseInt(parsed.pathname.slice(1), 10);
        }
        if (parsed.protocol === 'rediss:') {
          result.tls = {};
        }
        if (isRailwayInternalHost(host)) {
          result.family = 0;
        }

        return result;
      }
    } catch {
      // Fall back to discrete host/port/password configuration below
    }
  }

  const host =
    configService?.get<string>('redis.host', 'localhost') ?? 'localhost';
  const rawPort = configService?.get<number>('redis.port', 6379) ?? 6379;
  const port = Number(rawPort) || 6379;
  const password =
    configService?.get<string>('redis.password', '') || undefined;

  return {
    host,
    port,
    ...(password ? { password } : {}),
    ...(isRailwayInternalHost(host) ? { family: 0 } : {}),
  };
}
