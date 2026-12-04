import { NestFactory } from '@nestjs/core';
import { Logger, ValidationPipe } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { ConfigService } from '@nestjs/config';
import helmet from 'helmet';
import * as cookieParser from 'cookie-parser';
import { AppModule } from './app.module';
import { GlobalExceptionFilter } from './common/filters/global-exception.filter';
import { TransformInterceptor } from './common/interceptors/transform.interceptor';

import { CorrelationIdMiddleware } from './common/middleware/correlation-id.middleware';
import { applyDnsServersOverride } from './database/dns-resolver';

// Early DNS override if environment variable is set
applyDnsServersOverride();

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.enableShutdownHooks();
  const configService = app.get(ConfigService);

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
    origin: (origin, callback) => {
      // Allow requests with no origin (mobile apps, server-to-server, curl)
      if (!origin) return callback(null, true);
      if (
        origin.startsWith('http://localhost:') ||
        origin.startsWith('http://127.0.0.1:') ||
        configuredOrigins.includes(origin)
      ) {
        return callback(null, true);
      }
      return callback(new Error('CORS origin denied'), false);
    },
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

  // Request size limit (55MB for audio, 15MB for image binary uploads, 10MB for standard API payloads)
  app.use((req: any, res: any, next: any) => {
    const contentLength = req.headers['content-length']
      ? parseInt(req.headers['content-length'], 10)
      : 0;
    const url = typeof req.originalUrl === 'string' ? req.originalUrl : '';
    const isAudioUpload = url.includes('/media/audio/upload');
    const isImageUpload = url.includes('/media/images/upload');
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

  // Swagger / OpenAPI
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

  const port = configService.get<number>('port', 3000);
  await app.listen(port, '0.0.0.0');

  const logger = new Logger('Bootstrap');
  logger.log(`🚀 IELTS LMS Backend running on http://0.0.0.0:${port}`);
  logger.log(`📚 Swagger docs: http://localhost:${port}/${apiPrefix}/docs`);
}

bootstrap();

