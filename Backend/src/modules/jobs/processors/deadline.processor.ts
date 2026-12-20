import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger, OnApplicationBootstrap, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue, Job } from 'bullmq';
import { Model } from 'mongoose';
import { DeadlinesService } from 'src/modules/deadlines/deadlines.service';
import { SystemService } from 'src/modules/system/system.service';
import {
  EmailDelivery,
  EmailDeliveryDocument,
} from 'src/database/schemas/email-delivery.schema';
import { EmailDeliveryStatus } from 'src/database/schemas/enums';
import { deadlineHeartbeatKey, JOB_PROCESS_OVERDUE, JOB_SEND_EMAIL, QUEUE_DEADLINES, QUEUE_EMAIL } from '../jobs.constants';

@Processor(QUEUE_DEADLINES, {
  concurrency: 1, // Single-worker concurrency to prevent overlapping local queue batches
})
export class DeadlineProcessor extends WorkerHost implements OnApplicationBootstrap {
  private readonly logger = new Logger(DeadlineProcessor.name);

  constructor(
    private deadlinesService: DeadlinesService,
    @InjectModel(EmailDelivery.name)
    private emailDeliveryModel: Model<EmailDeliveryDocument>,
    @InjectQueue(QUEUE_EMAIL)
    private emailQueue: Queue,
    @Optional()
    private readonly systemService?: SystemService,
    @Optional()
    private readonly configService?: ConfigService,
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
    if (job.name !== JOB_PROCESS_OVERDUE) {
      this.logger.debug(`Ignoring unknown job ${job.name} in queue ${QUEUE_DEADLINES}`);
      return { ignored: true };
    }

    this.logger.log(`[JOB ${job.id}] Executing scheduled overdue assignments check...`);

    try {
      await this.systemService?.getAcademicSettings().catch(() => undefined);
      const result = await this.deadlinesService.processOverdueAssignments({ limit: 200 });

      this.logger.log(
        `[JOB ${job.id}] Overdue batch check complete: processed=${result.processedCount}, newPenalties=${result.newPenaltiesCount}`,
      );

      // Durable Outbox Sweep: dispatch any pending QUEUED email delivery records
      const sweptCount = await this.sweepOutbox();
      const redis = await this.emailQueue.client;
      const prefix = this.configService?.get<string>('redis.keyPrefix');
      await redis.set(deadlineHeartbeatKey(prefix), String(Date.now()), { EX: 130 });

      return {
        ...result,
        sweptOutboxCount: sweptCount,
      };
    } catch (err: any) {
      this.logger.error(`[JOB ${job.id}] Overdue processing failed: ${err.message}`, err.stack);
      throw err;
    }
  }

  /**
   * Sweeps pending email delivery outbox documents that were not previously enqueued
   * (e.g. if Redis was restarting or network temporarily dropped during creation).
   */
  private async sweepOutbox(): Promise<number> {
    try {
      const OUTBOX_STALE_MS = 5 * 60 * 1000;
      const nowMs = Date.now();
      const cutoff = new Date(nowMs - OUTBOX_STALE_MS);

      if (typeof (this.emailDeliveryModel as any).updateMany === 'function') {
        const resetStuckQuery = (this.emailDeliveryModel as any).updateMany(
          { status: EmailDeliveryStatus.SENDING, updatedAt: { $lt: cutoff } },
          { $set: { status: EmailDeliveryStatus.QUEUED } },
        );
        if (typeof resetStuckQuery?.exec === 'function') {
          await resetStuckQuery.exec();
        } else {
          await resetStuckQuery;
        }
      }

      const pending = await this.emailDeliveryModel
        .find({ status: EmailDeliveryStatus.QUEUED, createdAt: { $lt: cutoff } })
        .limit(50)
        .exec();

      let count = 0;
      for (const delivery of pending) {
        try {
          const deliveryIdStr = delivery._id.toString();
          const recoveryJobId = `outbox-recovery_${deliveryIdStr}_${nowMs}`;
          await this.emailQueue.add(
            JOB_SEND_EMAIL,
            { deliveryId: deliveryIdStr },
            {
              jobId: recoveryJobId,
              attempts: 3,
              backoff: { type: 'exponential', delay: 1000 },
            },
          );
          count++;
        } catch (queueErr: any) {
          this.logger.warn(
            `Failed to enqueue outbox delivery ${delivery._id}: ${queueErr.message}`,
          );
        }
      }

      if (count > 0) {
        this.logger.log(`Outbox sweeper dispatched ${count} queued email deliveries to BullMQ`);
      }
      return count;
    } catch (err: any) {
      this.logger.warn(`Error during outbox sweep: ${err.message}`);
      return 0;
    }
  }
}
