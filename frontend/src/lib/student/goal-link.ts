import type { DailyGoalStudentTodayItem } from "../api/types";

export function getDailyGoalHref(goal: DailyGoalStudentTodayItem): string {
  const isDictation =
    goal.type === "DICTATION" || (!goal.type && goal.skill === "listening");
  if (isDictation) {
    return goal.dictationExerciseId
      ? `/student/dictation/${encodeURIComponent(goal.dictationExerciseId)}`
      : "/student/dictation";
  }
  if (goal.examTestId && goal.passageId) {
    return `/student/reading/${encodeURIComponent(goal.examTestId)}/translate/${encodeURIComponent(goal.passageId)}${goal.activeParagraphOrdinal ? `?paragraph=${goal.activeParagraphOrdinal}` : ""}`;
  }
  return "/student/practice";
}
