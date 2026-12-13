import type { Lesson, LessonStatus } from "@/lib/api/types";

type LessonTimeSlice = Pick<
  Lesson,
  "status" | "startTime" | "startAt" | "endTime" | "endAt"
>;

/**
 * Computes the live lifecycle status of a lesson based on current wall-clock time.
 * Explicit cancellation and completion take precedence over the schedule.
 */
export function computeLiveLessonStatus(
  lesson: LessonTimeSlice,
  nowMs: number = Date.now(),
): LessonStatus {
  if (lesson.status === "cancelled" || lesson.status === "completed") {
    return lesson.status;
  }

  const startIso = lesson.startTime || lesson.startAt || "";
  const endIso = lesson.endTime || lesson.endAt || "";
  const startMs = Date.parse(startIso);
  const endMs = Date.parse(endIso);

  if (!Number.isNaN(startMs) && !Number.isNaN(endMs)) {
    if (nowMs >= endMs) return "completed";
    if (nowMs >= startMs) return "live";
    return "scheduled";
  }

  return lesson.status ?? "scheduled";
}

/**
 * Returns true if the lesson has already ended (completed) relative to nowMs.
 */
export function isPastLesson(
  lesson: LessonTimeSlice,
  nowMs: number = Date.now(),
): boolean {
  if (lesson.status === "cancelled") {
    const endIso = lesson.endTime || lesson.endAt || "";
    const endMs = Date.parse(endIso);
    return !Number.isNaN(endMs) && nowMs >= endMs;
  }
  return computeLiveLessonStatus(lesson, nowMs) === "completed";
}
