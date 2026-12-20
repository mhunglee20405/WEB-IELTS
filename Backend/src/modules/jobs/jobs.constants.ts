import configuration from 'src/config/configuration';

// Check only the worker running the same release as this API instance.
export function deadlineHeartbeatKey(prefix = configuration().redis.keyPrefix) {
  return prefix + 'deadline-success:' + (process.env.RELEASE_SHA || 'local');
}

export const QUEUE_EMAIL = 'email-delivery';
export const QUEUE_DEADLINES = 'deadline-processing';
export const QUEUE_REMINDERS = 'reminder-processing';

export const JOB_SEND_EMAIL = 'send-email';
export const JOB_PROCESS_OVERDUE = 'process-overdue';
export const JOB_CHECK_TEACHER_SCHEDULE = 'check-teacher-schedule';

