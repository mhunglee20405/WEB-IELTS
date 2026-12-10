import * as dotenv from 'dotenv';
import { DynamicModule, Module, Provider } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { MongooseModule } from '@nestjs/mongoose';
import { ConfigModule } from '@nestjs/config';
import {
  EmailDelivery,
  EmailDeliverySchema,
} from 'src/database/schemas/email-delivery.schema';
import { Course, CourseSchema } from 'src/database/schemas/course.schema';
import { Assignment, AssignmentSchema } from 'src/database/schemas/assignment.schema';
import {
  Notification,
  NotificationSchema,
} from 'src/database/schemas/notification.schema';
import { MailModule } from 'src/modules/mail/mail.module';
import { DeadlinesModule } from 'src/modules/deadlines/deadlines.module';
import { NotificationsModule } from 'src/modules/notifications/notifications.module';
import { CoursesModule } from 'src/modules/courses/courses.module';
import { SystemModule } from 'src/modules/system/system.module';
import { QUEUE_DEADLINES, QUEUE_EMAIL, QUEUE_REMINDERS } from './jobs.constants';
import { EmailProcessor } from './processors/email.processor';
import { DeadlineProcessor } from './processors/deadline.processor';
import { AssignmentReminderProcessor } from './processors/assignment-reminder.processor';
import { DeadlineScheduler } from './schedulers/deadline.scheduler';
import { AssignmentReminderScheduler } from './schedulers/assignment-reminder.scheduler';
import { AssignmentReminderService } from './assignment-reminder.service';
import { JobsController } from './jobs.controller';

export type AppRoleMode = 'all' | 'api' | 'worker' | 'backup';

export function normalizeAppRole(rawRole?: string): AppRoleMode {
  const normalized = (rawRole || 'all').trim().toLowerCase();
  if (normalized === 'api' || normalized === 'worker' || normalized === 'backup') {
    return normalized;
  }
  return 'all';
}

export function buildJobsModuleProviders(rawRole?: string): Provider[] {
  let effectiveRawRole = rawRole;
  if (effectiveRawRole === undefined) {
    if (process.env.APP_ROLE === undefined && process.env.NODE_ENV !== 'test') {
      dotenv.config();
    }
    effectiveRawRole = process.env.APP_ROLE;
  }
  const role = normalizeAppRole(effectiveRawRole);
  const baseProviders: Provider[] = [
    DeadlineScheduler,
    AssignmentReminderScheduler,
    AssignmentReminderService,
  ];
  if (role === 'api' || role === 'backup') {
    return baseProviders;
  }
  return [
    EmailProcessor,
    DeadlineProcessor,
    AssignmentReminderProcessor,
    ...baseProviders,
  ];
}

const JOBS_IMPORTS = [
  ConfigModule,
  BullModule.registerQueue(
    { name: QUEUE_EMAIL },
    { name: QUEUE_DEADLINES },
    { name: QUEUE_REMINDERS },
  ),
  MongooseModule.forFeature([
    { name: EmailDelivery.name, schema: EmailDeliverySchema },
    { name: Course.name, schema: CourseSchema },
    { name: Assignment.name, schema: AssignmentSchema },
    { name: Notification.name, schema: NotificationSchema },
  ]),
  MailModule,
  DeadlinesModule,
  NotificationsModule,
  CoursesModule,
  SystemModule,
];

@Module({
  imports: JOBS_IMPORTS,
  controllers: [JobsController],
  providers: buildJobsModuleProviders(),
  exports: [
    BullModule,
    DeadlineScheduler,
    AssignmentReminderScheduler,
    AssignmentReminderService,
  ],
})
export class JobsModule {
  static forWorker(): DynamicModule {
    return {
      module: JobsModule,
      imports: JOBS_IMPORTS,
      controllers: [],
      providers: buildJobsModuleProviders('worker'),
      exports: [
        BullModule,
        DeadlineScheduler,
        AssignmentReminderScheduler,
        AssignmentReminderService,
      ],
    };
  }
}

