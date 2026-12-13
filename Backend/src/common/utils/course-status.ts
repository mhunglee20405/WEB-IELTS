import { CourseStatus } from 'src/database/schemas/enums';
import { createVnDailyBounds } from './timezone.util';

const datedStatuses = [CourseStatus.ACTIVE, CourseStatus.UPCOMING];

export function courseStatusForStart(startAt?: Date, endOfToday = createVnDailyBounds().deadlineAt) {
  return startAt && new Date(startAt) > endOfToday ? CourseStatus.UPCOMING : CourseStatus.ACTIVE;
}

// Only approved courses transition automatically, at midnight in Vietnam.
export function effectiveCourseStatus(
  course: { status: CourseStatus; startAt?: Date },
  endOfToday = createVnDailyBounds().deadlineAt,
) {
  return course.startAt && datedStatuses.includes(course.status)
    ? courseStatusForStart(course.startAt, endOfToday)
    : course.status;
}

export function courseStatusFilter(
  status: CourseStatus.ACTIVE | CourseStatus.UPCOMING,
  now = new Date(),
) {
  const endOfToday = createVnDailyBounds(now).deadlineAt;
  return {
    $or: [
      { status, startAt: null },
      {
        status: { $in: datedStatuses },
        startAt: status === CourseStatus.UPCOMING ? { $gt: endOfToday } : { $lte: endOfToday },
      },
    ],
  };
}
