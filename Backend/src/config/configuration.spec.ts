import { ConfigService } from '@nestjs/config';
import configuration, { validationSchema } from './configuration';
import { buildRedisConnectionOptions } from './redis.util';
import { HealthController } from 'src/modules/health/health.controller';

describe('Boot Configuration & Redis Connection Helper (Group 1)', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  describe('validationSchema', () => {
    const baseValidEnv = {
      MONGODB_URI: 'mongodb://localhost:27017/ielts_lms_test',
      JWT_ACCESS_SECRET: 'a'.repeat(32),
      JWT_REFRESH_SECRET: 'b'.repeat(32),
    };

    it('boots cleanly when SMTP variables are omitted or empty strings', () => {
      const omittedResult = validationSchema.validate(baseValidEnv, {
        allowUnknown: true,
      });
      expect(omittedResult.error).toBeUndefined();

      const emptyResult = validationSchema.validate(
        {
          ...baseValidEnv,
          SMTP_HOST: '',
          SMTP_USER: '',
          SMTP_PASS: '',
          MAIL_FROM_ADDRESS: '',
        },
        { allowUnknown: true },
      );
      expect(emptyResult.error).toBeUndefined();
    });

    it('rejects malformed non-empty MAIL_FROM_ADDRESS while accepting valid email', () => {
      const invalidMail = validationSchema.validate(
        {
          ...baseValidEnv,
          MAIL_FROM_ADDRESS: 'not-an-email',
        },
        { allowUnknown: true },
      );
      expect(invalidMail.error).toBeDefined();

      const validMail = validationSchema.validate(
        {
          ...baseValidEnv,
          MAIL_FROM_ADDRESS: 'noreply@ielts.local',
        },
        { allowUnknown: true },
      );
      expect(validMail.error).toBeUndefined();
    });

    it('applies defaults for FRONTEND_URL and HEALTH_HEAP_THRESHOLD_MB (320) and allows REDIS_URL / PUBLIC_API_URL', () => {
      const { error, value } = validationSchema.validate(
        {
          ...baseValidEnv,
          REDIS_URL: '',
          PUBLIC_API_URL: '',
        },
        { allowUnknown: false },
      );
      expect(error).toBeUndefined();
      expect(value.FRONTEND_URL).toBe('http://localhost:3000');
      expect(value.HEALTH_HEAP_THRESHOLD_MB).toBe(320);
      expect(value.APP_ROLE).toBe('all');
    });

    it('validates APP_ROLE enum and enforces S3 credentials when STORAGE_TYPE=s3', () => {
      const badRole = validationSchema.validate(
        { ...baseValidEnv, APP_ROLE: 'unknown-role' },
        { allowUnknown: true },
      );
      expect(badRole.error).toBeDefined();

      const workerRole = validationSchema.validate(
        { ...baseValidEnv, APP_ROLE: 'worker' },
        { allowUnknown: true },
      );
      expect(workerRole.error).toBeUndefined();

      const backupRole = validationSchema.validate(
        { ...baseValidEnv, APP_ROLE: 'backup' },
        { allowUnknown: true },
      );
      expect(backupRole.error).toBeUndefined();

      const missingS3Creds = validationSchema.validate(
        { ...baseValidEnv, STORAGE_TYPE: 's3' },
        { allowUnknown: true },
      );
      expect(missingS3Creds.error).toBeDefined();

      const missingR2Endpoint = validationSchema.validate(
        {
          ...baseValidEnv,
          STORAGE_TYPE: 's3',
          S3_REGION: 'auto',
          S3_BUCKET: 'rise-ielts-prod-media',
          S3_ACCESS_KEY_ID: 'key123',
          S3_SECRET_ACCESS_KEY: 'secret456',
          S3_ENDPOINT: '',
        },
        { allowUnknown: true },
      );
      expect(missingR2Endpoint.error).toBeDefined();

      const validR2 = validationSchema.validate(
        {
          ...baseValidEnv,
          STORAGE_TYPE: 's3',
          S3_ENDPOINT: 'https://acc.r2.cloudflarestorage.com',
          S3_BUCKET: 'rise-ielts-prod-media',
          S3_ACCESS_KEY_ID: 'key123',
          S3_SECRET_ACCESS_KEY: 'secret456',
        },
        { allowUnknown: true },
      );
      expect(validR2.error).toBeUndefined();
    });
  });

  describe('configuration() factory', () => {
    it('exports redis.url, frontendUrl, publicApiUrl, and health.heapThresholdMb=320 by default', () => {
      delete process.env.REDIS_URL;
      delete process.env.FRONTEND_URL;
      delete process.env.PUBLIC_API_URL;
      delete process.env.HEALTH_HEAP_THRESHOLD_MB;

      const cfg = configuration();
      expect(cfg.redis.url).toBe('');
      expect(cfg.frontendUrl).toBe('http://localhost:3000');
      expect(cfg.publicApiUrl).toBe('');
      expect(cfg.health.heapThresholdMb).toBe(320);
    });

    it('reads REDIS_URL, FRONTEND_URL, PUBLIC_API_URL, and HEALTH_HEAP_THRESHOLD_MB from process.env', () => {
      process.env.REDIS_URL = 'rediss://default:pass@redis.example.com:6379';
      process.env.FRONTEND_URL = 'https://app.ielts.example.com';
      process.env.PUBLIC_API_URL = 'https://api.ielts.example.com';
      process.env.HEALTH_HEAP_THRESHOLD_MB = '300';

      const cfg = configuration();
      expect(cfg.redis.url).toBe('rediss://default:pass@redis.example.com:6379');
      expect(cfg.frontendUrl).toBe('https://app.ielts.example.com');
      expect(cfg.publicApiUrl).toBe('https://api.ielts.example.com');
      expect(cfg.health.heapThresholdMb).toBe(300);
    });
  });

  describe('buildRedisConnectionOptions', () => {
    const makeConfig = (values: Record<string, unknown>) =>
      ({
        get: jest.fn((key: string, defaultValue?: unknown) =>
          values[key] !== undefined ? values[key] : defaultValue,
        ),
      }) as unknown as ConfigService;

    it('uses individual host, port, and password when redis.url is empty', () => {
      const cfg = makeConfig({
        'redis.url': '',
        'redis.host': '10.0.0.5',
        'redis.port': 6380,
        'redis.password': 'secret123',
      });

      expect(buildRedisConnectionOptions(cfg)).toEqual({
        host: '10.0.0.5',
        port: 6380,
        password: 'secret123',
      });
    });

    it('parses redis:// URL without TLS and extracts host, port, password, and db', () => {
      const cfg = makeConfig({
        'redis.url': 'redis://:my%40pass@cache.internal:6381/2',
      });

      const opts = buildRedisConnectionOptions(cfg);
      expect(opts).toEqual({
        host: 'cache.internal',
        port: 6381,
        password: 'my@pass',
        db: 2,
      });
      expect(opts.tls).toBeUndefined();
    });

    it('parses rediss:// URL with tls: {} and username/password for managed cloud Redis', () => {
      const cfg = makeConfig({
        'redis.url': 'rediss://default:cloud%3Apass@upstash.redis.io:6379',
      });

      const opts = buildRedisConnectionOptions(cfg);
      expect(opts).toEqual({
        host: 'upstash.redis.io',
        port: 6379,
        username: 'default',
        password: 'cloud:pass',
        tls: {},
      });
    });

    it('sets family: 0 (IPv4/IPv6 dual-stack) for Railway private network hosts (*.railway.internal)', () => {
      const cfg = makeConfig({
        'redis.url': 'redis://default:rwpass@redis.railway.internal:6379',
      });
      expect(buildRedisConnectionOptions(cfg)).toEqual({
        host: 'redis.railway.internal',
        port: 6379,
        username: 'default',
        password: 'rwpass',
        family: 0,
      });

      const discreteCfg = makeConfig({
        'redis.url': '',
        'redis.host': 'cache.railway.internal',
        'redis.port': 6379,
        'redis.password': 'pw',
      });
      expect(buildRedisConnectionOptions(discreteCfg)).toEqual({
        host: 'cache.railway.internal',
        port: 6379,
        password: 'pw',
        family: 0,
      });
    });
  });

  describe('HealthController heap threshold', () => {
    it('defaults heap check threshold to 320MB (below 384MB V8 ceiling)', async () => {
      const checkHeap = jest.fn().mockResolvedValue({ memory_heap: { status: 'up' } });
      const healthCheck = {
        check: jest.fn(async (indicators: Array<() => Promise<unknown>>) => {
          for (const fn of indicators) {
            await fn();
          }
          return { status: 'ok' };
        }),
      };
      const configService = {
        get: jest.fn((_key: string, def?: unknown) => def),
      } as unknown as ConfigService;

      const controller = new HealthController(
        healthCheck as any,
        {} as any,
        { checkHeap } as any,
        {} as any,
        configService,
      );

      await controller.memory();
      expect(checkHeap).toHaveBeenCalledWith('memory_heap', 320 * 1024 * 1024);
    });

    it('decorates HealthController with @SkipThrottle() so health probes are never rate-limited (M1)', () => {
      const metaKeys = Reflect.getMetadataKeys(HealthController);
      const hasSkipThrottle = metaKeys.some(
        (k) => String(k).includes('THROTTLER:SKIP') && Boolean(Reflect.getMetadata(k, HealthController)),
      );
      expect(hasSkipThrottle).toBe(true);
    });
  });
});
