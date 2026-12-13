import type { StudentAssignmentSummary } from "../api/types";

export function canAttemptAssignment(item: StudentAssignmentSummary, now: number): boolean {
  if (item.canAttempt === false || now < Date.parse(item.openAt) || now >= Date.parse(item.effectiveDueAt)) return false;
  if (["excused", "overdue", "completed"].includes(item.status)) return false;
  return hasAttemptsLeft(item);
}

export function canExtendAssignment(item: StudentAssignmentSummary): boolean {
  return item.canExtend !== false && !item.passed && !["passed", "completed", "excused"].includes(item.status) &&
    hasAttemptsLeft(item);
}

function hasAttemptsLeft(item: StudentAssignmentSummary): boolean {
  if (item.maxAttempts != null && item.attemptsCount >= item.maxAttempts) return false;
  return item.allowRetake !== false ||
    (item.attemptsCount === 0 && item.status !== "submitted" && !item.passed);
}
