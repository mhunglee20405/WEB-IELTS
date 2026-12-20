import { EnrollmentStatus } from 'src/database/schemas/enums';
import type { Enrollment } from 'src/database/schemas/enrollment.schema';

/** Membership must cover the entire requested interval, including both endpoints. */
export function enrolledDuring(
  enrollment: Partial<Enrollment> | undefined, start: Date, end = start,
): boolean {
  const from = start.getTime();
  const to = end.getTime();
  if (!enrollment || !Number.isFinite(from) || !Number.isFinite(to) || to < from) return false;

  // History is ordered by write. At the same instant the final recorded transition wins.
  const events = new Map<number, EnrollmentStatus>();
  const joined = enrollment.joinedAt ?? (
    !enrollment.history?.length && enrollment.status === EnrollmentStatus.ACTIVE
      ? enrollment.createdAt : undefined
  );
  if (joined) events.set(new Date(joined).getTime(), EnrollmentStatus.ACTIVE);
  if (enrollment.leftAt) events.set(new Date(enrollment.leftAt).getTime(), EnrollmentStatus.DROPPED);
  for (const entry of enrollment.history ?? []) {
    events.set(new Date(entry.changedAt).getTime(), entry.status);
  }

  let active = false;
  for (const time of [...events.keys()].filter(Number.isFinite).sort((a, b) => a - b)) {
    if (time > to) break;
    if (time > from && !active) return false;
    // Completion retains attendance eligibility. Only an actual departure ends membership.
    const status = events.get(time);
    if (status === EnrollmentStatus.DROPPED) active = false;
    if (status === EnrollmentStatus.ACTIVE) active = true;
    if (time > from && !active) return false;
  }
  return active;
}
