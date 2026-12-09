import { INestApplicationContext, Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { JsonConsoleLogger } from 'src/common/logger/json.logger';
import { applyDnsServersOverride } from 'src/database/dns-resolver';
import { WorkerModule } from './worker.module';

export async function bootstrapWorker(): Promise<INestApplicationContext> {
  process.env.APP_ROLE = process.env.APP_ROLE || 'worker';
  const logger = new Logger('BootstrapWorker');
  applyDnsServersOverride(process.env.MONGODB_DNS_SERVERS);

  const isProd = process.env.NODE_ENV === 'production';
  const app = await NestFactory.createApplicationContext(WorkerModule, {
    ...(isProd ? { logger: new JsonConsoleLogger() } : {}),
  });
  app.enableShutdownHooks();

  logger.log(
    `IELTS LMS Background Worker started (APP_ROLE=${process.env.APP_ROLE}, NODE_ENV=${process.env.NODE_ENV || 'development'})`,
  );
  return app;
}

if (require.main === module) {
  void bootstrapWorker();
}
