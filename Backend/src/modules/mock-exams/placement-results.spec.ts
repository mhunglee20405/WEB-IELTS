import { Types } from 'mongoose';
import { AttemptStatus, ExamSkill } from 'src/database/schemas/enums';
import { placementBand } from './placement-results';

describe('placement band', () => {
  const id = () => new Types.ObjectId();
  const studentId = id(), sessionId = id();
  const session = { listeningTestId: id(), readingTestId: id() };
  const listening = {
    studentId, mockExamSessionId: sessionId, testId: session.listeningTestId,
    skill: ExamSkill.LISTENING, submittedAt: new Date(), status: AttemptStatus.SUBMITTED,
    scorePercent: 75,
  };
  const reading = {
    ...listening, testId: session.readingTestId, skill: ExamSkill.READING,
    status: AttemptStatus.AUTO_SUBMITTED, scorePercent: 85,
  };
  const row = { _id: id(), studentId, sessionId, session, listening, reading };

  it('combines two graded submissions, including a finalized timed submission', () => {
    expect(placementBand(row)).toBe(8);
  });

  it('requires both skills', () => {
    expect(placementBand({ ...row, listening: undefined })).toBeNull();
    expect(placementBand({ ...row, reading: undefined })).toBeNull();
  });

  it.each([
    { studentId: id() }, { mockExamSessionId: id() }, { testId: id() },
    { skill: ExamSkill.LISTENING }, { status: AttemptStatus.IN_PROGRESS },
    { submittedAt: undefined }, { scorePercent: undefined }, { scorePercent: NaN },
  ])('rejects invalid reading attempt %j', patch => {
    expect(placementBand({ ...row, reading: { ...reading, ...patch } })).toBeNull();
  });
});
