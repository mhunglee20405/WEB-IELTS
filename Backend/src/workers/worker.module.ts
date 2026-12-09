import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { BullModule } from '@nestjs/bullmq';
import configuration, { validationSchema } from 'src/config/configuration';
import { buildRedisConnectionOptions } from 'src/config/redis.util';
import { DatabaseModule } from 'src/database/database.module';
import { JobsModule } from 'src/modules/jobs/jobs.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [configuration],
      validationSchema,
      envFilePath: ['Backend/.env', '.env', '../Backend/.env'],
    }),
    BullModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const keyPrefix = configService.get<string>('redis.keyPrefix', 'ielts:customer:');
        return {
          prefix: `${keyPrefix}bull`,
          connection: {
            ...buildRedisConnectionOptions(configService),
            maxRetriesPerRequest: null,
          },
          defaultJobOptions: {
            attempts: 3,
            backoff: {
              type: 'exponential',
              delay: 1000,
            },
            removeOnComplete: 100,
            removeOnFail: 500,
          },
        };
      },
    }),
    DatabaseModule,
    JobsModule.forWorker(),
  ],
})
export class WorkerModule {}
