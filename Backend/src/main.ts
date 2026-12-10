import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { INestApplication, Logger, ValidationPipe } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { ConfigService } from '@nestjs/config';
import { json, urlencoded } from 'express';
import helmet from 'helmet';
import * as cookieParser from 'cookie-parser';
import { AppModule } from './app.module';
import { GlobalExceptionFilter } from './common/filters/global-exception.filter';
import { TransformInterceptor } from './common/interceptors/transform.interceptor';
import { CorrelationIdMiddleware } from './common/middleware/correlation-id.middleware';
import { JsonConsoleLogger } from './common/logger/json.logger';
import { applyDnsServersOverride } from './database/dns-resolver';

export function buildCorsOriginValidator(
  configuredOrigins: string[],
  nodeEnv: string,
): (origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) => void {
  const normalizedOrigins = configuredOrigins.map((o) => o.trim()).filter(Boolean);
  const isProduction = nodeEnv === 'production';

  return (origin, callback) => {
    // Allow requests with no origin (mobile apps, server-to-server, curl)
    if (!origin) return callback(null, true);
    if (normalizedOrigins.includes(origin)) {
      return callback(null, true);
    }
    if (
      !isProduction &&
      (origin.startsWith('http://localhost:') || origin.startsWith('http://127.0.0.1:'))
    ) {
      return callback(null, true);
    }
    return callback(null, false);
  };
}

export function resolveListenHost(envHost?: string): string | undefined {
  const trimmed = (envHost || '').trim();
  return trimmed ? trimmed : undefined;
}

export function configureApp(app: INestApplication): { apiPrefix: string; nodeEnv: string } {
  const configService = app.get(ConfigService);
  const nodeEnv = configService.get<string>('nodeEnv', 'development');

  // Trust reverse proxy hops (2 hops in production behind Cloudflare + Edge/Next.js proxy; 1 in dev)
  const trustProxyHops = configService.get<number>(
    'trustProxyHops',
    nodeEnv === 'production' ? 2 : 1,
  );
  const httpAdapter = app.getHttpAdapter()?.getInstance?.();
  if (typeof httpAdapter?.set === 'function') {
    httpAdapter.set('trust proxy', trustProxyHops);
  }

  // Request size limit (55MB for audio, 15MB for image binary uploads, 10MB for non-JSON streams)
  app.use((req: any, res: any, next: any) => {
    const contentLength = req.headers['content-length']
      ? parseInt(req.headers['content-length'], 10)
      : 0;
    const reqPath =
      typeof req.path === 'string' && req.path
        ? req.path
        : typeof req.originalUrl === 'string'
          ? req.originalUrl.split('?')[0]
          : '';
    const isAudioUpload = /\/media\/audio\/upload(?:\/|$)/.test(reqPath);
    const isImageUpload = /\/media\/images\/upload(?:\/|$)/.test(reqPath);
    const maxBytes = isAudioUpload
      ? 55 * 1024 * 1024
      : isImageUpload
        ? 15 * 1024 * 1024
        : 10 * 1024 * 1024;
    if (contentLength > maxBytes) {
      res.status(413).json({ statusCode: 413, message: 'Payload too large' });
      return;
    }
    next();
  });

  // Explicit 2MB body parser limits for JSON and URL-encoded payloads
  app.use(json({ limit: '2mb' }));
  app.use(urlencoded({ extended: true, limit: '2mb' }));

  // Correlation ID tracking
  app.use(new CorrelationIdMiddleware().use);

  // Security (allow cross-origin audio/media resource playback from Vercel/localhost frontend)
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );
  app.use(cookieParser());

  // CORS
  const configuredOrigins = configService.get<string[]>('cors.allowedOrigins', [
    'http://localhost:3000',
  ]);
  app.enableCors({
    origin: buildCorsOriginValidator(configuredOrigins, nodeEnv),
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'Idempotency-Key',
      'idempotency-key',
      'X-Correlation-Id',
      'x-correlation-id',
      'X-Request-Id',
      'x-request-id',
    ],
  });

  // Global prefix
  const apiPrefix = configService.get<string>('apiPrefix', 'api/v1');
  app.setGlobalPrefix(apiPrefix);

  // Global pipes — DTO validation
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );

  // Global filters
  app.useGlobalFilters(new GlobalExceptionFilter());

  // Global interceptors
  app.useGlobalInterceptors(new TransformInterceptor());

  // Swagger / OpenAPI (disabled in production)
  if (nodeEnv !== 'production') {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('IELTS LMS API')
      .setDescription('IELTS Learning Management System — Backend REST API')
      .setVersion('1.0')
      .addBearerAuth()
      .addServer(`http://localhost:${configService.get<number>('port', 3000)}`, 'Local Dev')
      .build();

    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup(`${apiPrefix}/docs`, app, document, {
      swaggerOptions: { persistAuthorization: true },
    });
  }

  return { apiPrefix, nodeEnv };
}

export async function bootstrap() {
  applyDnsServersOverride();

  const isProd = process.env.NODE_ENV === 'production';
  const app = await NestFactory.create(AppModule, {
    bodyParser: false,
    ...(isProd ? { logger: new JsonConsoleLogger() } : {}),
  });
  app.enableShutdownHooks();

  const { apiPrefix, nodeEnv } = configureApp(app);
  const configService = app.get(ConfigService);

  const port = configService.get<number>('port', 3000);
  const host = resolveListenHost(configService.get<string>('host') || process.env.HOST);
  if (host) {
    await app.listen(port, host);
  } else {
    // Omitting host binds dual-stack IPv6 (::) + IPv4 (0.0.0.0), required for *.railway.internal IPv6 WireGuard
    await app.listen(port);
  }

  const logger = new Logger('Bootstrap');
  logger.log(`IELTS LMS Backend running on ${host || '[::]'}:${port}`);
  if (nodeEnv !== 'production') {
    logger.log(`Swagger docs: http://localhost:${port}/${apiPrefix}/docs`);
  }
}

if (require.main === module) {
  void bootstrap();
}
