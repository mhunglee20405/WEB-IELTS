import { BadRequestException } from '@nestjs/common';
import { AssignmentStatus, StudentAssignmentStatus } from 'src/database/schemas/enums';
import { createVnDailyAssignmentBounds, formatVnDateTime } from './timezone.util';

export const OPENABLE_STATUSES = [
  AssignmentStatus.PUBLISHED, AssignmentStatus.AVAILABLE, AssignmentStatus.SCHEDULED,
];

export function isBeforeOpening(assignment: { openAt?: Date | string; status?: string }, nowMs: number) {
  return assignment.openAt
    ? nowMs < new Date(assignment.openAt).getTime()
    : assignment.status?.toLowerCase() === AssignmentStatus.SCHEDULED;
}

interface ScheduleInput {
  assignedDate?: string;
  targetDate?: string;
  openAt?: string;
  deadlineAt?: string;
  dueAt?: string;
}

export function resolveAssignmentWindow(
  input: ScheduleInput,
  current?: { openAt: Date; deadlineAt: Date },
) {
  const { assignedDate, targetDate, openAt, deadlineAt, dueAt } = input;
  for (const [field, day] of Object.entries({ assignedDate, targetDate })) {
    if (day == null) continue;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) {
      throw new BadRequestException(`${field} must be in YYYY-MM-DD format`);
    }
    const parsed = new Date(day + 'T00:00:00Z');
    if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== day) {
      throw new BadRequestException('Ngày giao bài không hợp lệ (YYYY-MM-DD)');
    }
  }
  if (assignedDate && targetDate && assignedDate !== targetDate) {
    throw new BadRequestException('assignedDate and targetDate must match');
  }
  if (deadlineAt && dueAt && Date.parse(deadlineAt) !== Date.parse(dueAt)) {
    throw new BadRequestException('deadlineAt and dueAt must match');
  }

  const date = assignedDate ?? targetDate;
  const deadline = deadlineAt ?? dueAt;
  const defaults = current && !date ? current : createVnDailyAssignmentBounds(date ?? openAt ?? deadline);
  const start = openAt ? new Date(openAt) : defaults.openAt;
  const end = deadline ? new Date(deadline) : defaults.deadlineAt;
  if (!(start.getTime() < end.getTime())) {
    throw new BadRequestException('openAt must be strictly earlier than deadlineAt');
  }
  const day = formatVnDateTime(start).slice(0, 10);
  if (date && date !== day) {
    throw new BadRequestException('Ngày giao bài phải khớp với giờ mở bài theo giờ Việt Nam');
  }
  return { openAt: start, deadlineAt: end, availableAt: start, dueAt: end, assignedDate: day };
}

export function canAttemptAssignment(
  assignment: { status: AssignmentStatus; openAt: Date; allowRetake?: boolean; maxAttempts?: number },
  status: StudentAssignmentStatus,
  attempts: number,
  dueAt: Date,
  nowMs: number,
): boolean {
  if (!OPENABLE_STATUSES.includes(assignment.status) || isBeforeOpening(assignment, nowMs) ||
      !(nowMs < new Date(dueAt).getTime())) return false;
  if ([StudentAssignmentStatus.COMPLETED, StudentAssignmentStatus.EXCUSED, StudentAssignmentStatus.OVERDUE].includes(status)) return false;
  return hasAttemptsLeft(assignment, status, attempts);
}

export function hasAttemptsLeft(
  assignment: { allowRetake?: boolean; maxAttempts?: number },
  status: StudentAssignmentStatus,
  attempts: number,
) {
  if (assignment.maxAttempts != null && attempts >= assignment.maxAttempts) return false;
  const submitted = attempts > 0 || status === StudentAssignmentStatus.SUBMITTED || status === StudentAssignmentStatus.PASSED;
  return !submitted || Boolean(assignment.allowRetake);
}

export function canExtendAssignment(
  assignment: { status: AssignmentStatus; allowRetake?: boolean; maxAttempts?: number },
  status: StudentAssignmentStatus,
  attempts: number,
  passed: boolean,
): boolean {
  return OPENABLE_STATUSES.includes(assignment.status) && !passed &&
    ![StudentAssignmentStatus.EXCUSED, StudentAssignmentStatus.COMPLETED, StudentAssignmentStatus.PASSED].includes(status) &&
    hasAttemptsLeft(assignment, status, attempts);
}

// Keep the exact percentage for grading. Round only when sending a score to the client.
export function displayScore(score?: number | null) {
  return score == null ? null : Math.round(score * 100) / 100;
}
