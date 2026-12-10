import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger, OnApplicationBootstrap, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Job } from 'bullmq';
import { SystemService } from 'src/modules/system/system.service';
import { AssignmentReminderService } from '../assignment-reminder.service';
import { JOB_CHECK_TEACHER_SCHEDULE, QUEUE_REMINDERS } from '../jobs.constants';

@Processor(QUEUE_REMINDERS, {
  concurrency: 1,
})
export class AssignmentReminderProcessor extends WorkerHost implements OnApplicationBootstrap {
  private readonly logger = new Logger(AssignmentReminderProcessor.name);

  constructor(
    private readonly assignmentReminderService: AssignmentReminderService,
    @Optional() private readonly systemService?: SystemService,
    @Optional() private readonly configService?: ConfigService,
  ) {
    super();
  }

  async onApplicationBootstrap(): Promise<void> {
    const role = (this.configService?.get<string>('appRole', 'all') || 'all').toLowerCase();
    if (role === 'api' || role === 'backup') {
      const workerInstance =
        (this as any)._worker ??
        (Object.prototype.hasOwnProperty.call(this, 'worker') ? (this as any).worker : undefined);
      await workerInstance?.close?.();
    }
  }

  async process(job: Job<any, any, string>): Promise<any> {
    if (job.name !== JOB_CHECK_TEACHER_SCHEDULE) {
      this.logger.debug(`Ignoring unknown job ${job.name} in queue ${QUEUE_REMINDERS}`);
      return { ignored: true };
    }

    this.logger.log(`[JOB ${job.id}] Executing teacher assignment schedule reminder check...`);

    try {
      await this.systemService?.getAcademicSettings().catch(() => undefined);
      const result = await this.assignmentReminderService.checkAndRemindTeachers();

      this.logger.log(
        `[JOB ${job.id}] Schedule reminder check complete: checked=${result.checkedCourses}, reminded=${result.remindedCount}, skipped=${result.skippedAlreadyReminded}, isoWeek=${result.isoWeek}`,
      );

      return result;
    } catch (err: any) {
      this.logger.error(
        `[JOB ${job.id}] Teacher schedule reminder check failed: ${err.message}`,
        err.stack,
      );
      throw err;
    }
  }
}
