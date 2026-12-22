import { DailyGoalType, ExamSkill, ExamTestPurpose, ExamTestStatus } from 'src/database/schemas/enums';
import { Model, Types } from 'mongoose';
import type { DailyGoal } from 'src/database/schemas/daily-goal.schema';
import type { ExamTestDocument } from 'src/database/schemas/exam-test.schema';
import type { DictationExerciseDocument } from 'src/database/schemas/dictation-exercise.schema';

type Target = Pick<DailyGoal, 'type' | 'examTestId' | 'dictationExerciseId' | 'passageId' | 'eligibleStudentIds'>;

export async function availableGoals<T extends Target>(
  goals: T[], exercises?: Model<DictationExerciseDocument>, tests?: Model<ExamTestDocument>,
) {
  const dictations = goals.flatMap(g => g.dictationExerciseId ? [g.dictationExerciseId] : []);
  const readings = goals.flatMap(g => g.examTestId ? [g.examTestId] : []);
  const [published, passages]: [
    { _id: unknown; publishedAt?: Date; sentences?: unknown[] }[],
    { _id: unknown; publishedAt?: Date; parts: { _id?: Types.ObjectId; ordinal: number; sampleTranslationHtml?: string; contentHtml?: string }[] }[],
  ] = await Promise.all([
    dictations.length && exercises ? exercises.find({
      _id: { $in: dictations }, status: ExamTestStatus.PUBLISHED,
    }).select('_id publishedAt sentences._id').lean().exec() : [],
    readings.length && tests ? tests.find({
      _id: { $in: readings }, status: ExamTestStatus.PUBLISHED,
      skill: ExamSkill.READING, translationEnabled: { $ne: false }, purpose: { $ne: ExamTestPurpose.MOCK_EXAM },
    }).select('parts._id parts.ordinal parts.contentHtml parts.sampleTranslationHtml publishedAt').lean().exec() : [],
  ]);
  const usable = new Map<T, { sentenceCount?: number; passageId?: string; publishedAt?: Date; contentHtml?: string }>();
  for (const goal of goals) {
    if (goal.type === DailyGoalType.DICTATION) {
      const ex = published.find(row => String(row._id) === String(goal.dictationExerciseId));
      if (ex) usable.set(goal, { publishedAt: ex.publishedAt, sentenceCount: ex.sentences?.length });
    } else {
      const test = passages.find(row => String(row._id) === String(goal.examTestId));
      const part = goal.passageId
        ? test?.parts?.find(p => String(p._id) === goal.passageId ||
          String(p.ordinal) === goal.passageId)
        : test?.parts?.[0];
      if (goal.eligibleStudentIds && !part?.sampleTranslationHtml?.replace(/<[^>]*>/g, '').trim()) continue;
      if (part?._id && part.contentHtml?.trim()) {
        usable.set(goal, { passageId: String(part._id), contentHtml: part.contentHtml, publishedAt: test?.publishedAt });
      }
    }
  }
  return usable;
}
