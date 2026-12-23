import { ClientSession, Connection, Types } from 'mongoose';
import { estimateBandFromPercent } from 'src/common/utils/estimate-band';
import { AttemptStatus, ExamSkill, MockExamMilestoneType, MockExamPhase } from 'src/database/schemas/enums';

type Answers = {
  scopeQuestionIds?: string[];
  savedAnswers?: Map<string, unknown> | Record<string, unknown>;
};

export function hasPlacementAnswer({ scopeQuestionIds, savedAnswers }: Answers): boolean {
  const filled = (value: unknown) => typeof value === 'string' && value.trim().length > 0;
  return !!scopeQuestionIds?.some(id => {
    const value = savedAnswers instanceof Map ? savedAnswers.get(id) : savedAnswers?.[id];
    return Array.isArray(value) ? value.some(filled) : filled(value);
  });
}

type Leg = Answers & {
  studentId: Types.ObjectId;
  mockExamSessionId: Types.ObjectId;
  skill: ExamSkill;
  status: AttemptStatus;
  submittedAt?: Date;
  testId: Types.ObjectId;
  scorePercent?: number;
};

type Placement = {
  _id: Types.ObjectId;
  studentId: Types.ObjectId;
  sessionId: Types.ObjectId;
  session: { listeningTestId: Types.ObjectId; readingTestId: Types.ObjectId };
  listening?: Leg;
  reading?: Leg;
};

export function placementBand(row: Placement): number | null {
  function score(leg: Leg | undefined, skill: ExamSkill, testId: Types.ObjectId) {
    if (!leg?.submittedAt || !hasPlacementAnswer(leg) || !testId || leg.skill !== skill ||
      !row.studentId.equals(leg.studentId) || !row.sessionId.equals(leg.mockExamSessionId) ||
      !testId.equals(leg.testId) ||
      ![AttemptStatus.SUBMITTED, AttemptStatus.AUTO_SUBMITTED].includes(leg.status) ||
      typeof leg.scorePercent !== 'number' || !Number.isFinite(leg.scorePercent) ||
      leg.scorePercent < 0 || leg.scorePercent > 100) return null;
    return estimateBandFromPercent(leg.scorePercent);
  }
  const listening = score(row.listening, ExamSkill.LISTENING, row.session.listeningTestId);
  const reading = score(row.reading, ExamSkill.READING, row.session.readingTestId);
  return listening === null || reading === null ? null : Math.round(listening + reading) / 2;
}

// Verify historical records against both graded attempts. Never trust a legacy profile number alone.
export async function placementResults(db: Connection, studentIds: Types.ObjectId[], session?: ClientSession) {
  const byStudent = new Map<string, number>();
  const latestParticipation = new Map<string, string>();
  const byParticipation = new Map<string, number>();
  if (!studentIds.length || !db) return { byStudent, byParticipation, latestParticipation };
  const leg = (name: string) => [
    { $lookup: { from: 'exam_attempts', localField: name + 'AttemptId', foreignField: '_id',
      as: name, pipeline: [{ $project: { studentId: 1, mockExamSessionId: 1, skill: 1,
        testId: 1, status: 1, scorePercent: 1, submittedAt: 1, scopeQuestionIds: 1, savedAnswers: 1 } }] } },
    { $unwind: '$' + name },
  ];
  const rows = await db.collection('mock_exam_participations').aggregate<Placement>([
    { $match: { studentId: { $in: studentIds }, phase: MockExamPhase.SUBMITTED } },
    { $lookup: { from: 'mock_exam_sessions', localField: 'sessionId', foreignField: '_id', as: 'session' } },
    { $unwind: '$session' },
    { $match: { 'session.milestoneType': MockExamMilestoneType.PLACEMENT } },
    ...leg('listening'), ...leg('reading'),
    { $sort: { 'reading.submittedAt': -1, _id: -1 } },
  ], { session }).toArray();
  for (const row of rows) {
    const band = placementBand(row);
    if (band === null) continue;
    const id = String(row.studentId);
    if (!byStudent.has(id)) {
      byStudent.set(id, band);
      latestParticipation.set(id, String(row._id));
    }
    byParticipation.set(String(row._id), band);
  }
  return { byStudent, byParticipation, latestParticipation };
}
