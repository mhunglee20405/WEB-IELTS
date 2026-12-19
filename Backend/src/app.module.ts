import { ExecutionContext, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ThrottlerGuard, ThrottlerModule, ThrottlerOptions } from '@nestjs/throttler';
import { BullModule } from '@nestjs/bullmq';
import configuration, { validationSchema } from 'src/config/configuration';
import { buildRedisConnectionOptions } from 'src/config/redis.util';
import { RedisThrottlerStorage } from 'src/common/throttler/redis-throttler.storage';
import { DatabaseModule } from 'src/database/database.module';
import { AuthModule } from 'src/modules/auth/auth.module';
import { UsersModule } from 'src/modules/users/users.module';
import { CoursesModule } from 'src/modules/courses/courses.module';
import { EnrollmentsModule } from 'src/modules/enrollments/enrollments.module';
import { LessonsModule } from 'src/modules/lessons/lessons.module';
import { ExercisesModule } from 'src/modules/exercises/exercises.module';
import { AssignmentsModule } from 'src/modules/assignments/assignments.module';
import { SubmissionsModule } from 'src/modules/submissions/submissions.module';
import { TranslationsModule } from 'src/modules/translations/translations.module';
import { DeadlinesModule } from 'src/modules/deadlines/deadlines.module';
import { ExtensionRequestsModule } from 'src/modules/extensions/extensions.module';
import { PenaltyModule } from 'src/modules/penalties/penalties.module';
import { HealthModule } from 'src/modules/health/health.module';
import { AuditModule } from 'src/modules/audit/audit.module';
import { MailModule } from 'src/modules/mail/mail.module';
import { NotificationsModule } from 'src/modules/notifications/notifications.module';
import { JobsModule } from 'src/modules/jobs/jobs.module';
import { ExamTestsModule } from 'src/modules/exam-tests/exam-tests.module';
import { ExamAttemptsModule } from 'src/modules/exam-attempts/exam-attempts.module';
import { ReadingTranslationsModule } from 'src/modules/reading-translations/reading-translations.module';
import { MediaModule } from 'src/modules/media/media.module';
import { DashboardModule } from 'src/modules/dashboard/dashboard.module';
import { SystemModule } from 'src/modules/system/system.module';
import { VocabularyModule } from 'src/modules/vocabulary/vocabulary.module';
import { FeedbacksModule } from 'src/modules/feedbacks/feedbacks.module';
import { StudySessionsModule } from 'src/modules/study-sessions/study-sessions.module';
import { DictationModule } from 'src/modules/dictation/dictation.module';
import { DailyGoalsModule } from 'src/modules/daily-goals/daily-goals.module';
import { MockExamsModule } from 'src/modules/mock-exams/mock-exams.module';

export const THROTTLER_CONFIG: ThrottlerOptions[] = [
  {
    name: 'default',
    ttl: 60000, // 1 minute
    limit: 100,
  },
  {
    name: 'login',
    ttl: 60000,
    limit: 10, // 10 attempts per minute on @Throttle({ login: ... }) routes
    skipIf: (context: ExecutionContext) => {
      const handler = context.getHandler();
      const classRef = context.getClass();
      return (
        Reflect.getMetadata('THROTTLER:LIMITlogin', handler) === undefined &&
        Reflect.getMetadata('THROTTLER:LIMITlogin', classRef) === undefined
      );
    },
  },
];

@Module({
  imports: [
    // Config
    ConfigModule.forRoot({
      isGlobal: true,
      load: [configuration],
      validationSchema,
      envFilePath: ['Backend/.env', '.env', '../Backend/.env'],
    }),

    // Redis & BullMQ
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

    // Distributed Redis-backed rate limiting (safe fallback to memory in unit tests)
    ThrottlerModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        throttlers: THROTTLER_CONFIG,
        storage: new RedisThrottlerStorage(configService),
      }),
    }),

    // Database
    DatabaseModule,

    // Feature modules
    AuthModule,
    UsersModule,
    CoursesModule,
    EnrollmentsModule,
    LessonsModule,
    ExercisesModule,
    AssignmentsModule,
    SubmissionsModule,
    TranslationsModule,
    DeadlinesModule,
    ExtensionRequestsModule,
    PenaltyModule,
    AuditModule,
    MailModule,
    NotificationsModule,
    JobsModule,
    HealthModule,
    ExamTestsModule,
    ExamAttemptsModule,
    ReadingTranslationsModule,
    MediaModule,
    DashboardModule,
    SystemModule,
    VocabularyModule,
    FeedbacksModule,
    StudySessionsModule,
    DictationModule,
    DailyGoalsModule,
    MockExamsModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule { }

