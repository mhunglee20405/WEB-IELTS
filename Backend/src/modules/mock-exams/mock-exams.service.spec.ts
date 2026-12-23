import { StudentProfile } from 'src/database/schemas/student-profile.schema';
import { Test, TestingModule } from '@nestjs/testing';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { MockExamsService } from './mock-exams.service';
import { ExamAttemptsService } from '../exam-attempts/exam-attempts.service';
import { MockExamSession } from 'src/database/schemas/mock-exam-session.schema';
import { MockExamParticipation } from 'src/database/schemas/mock-exam-participation.schema';
import { ExamAttempt } from 'src/database/schemas/exam-attempt.schema';
import { ExamTest } from 'src/database/schemas/exam-test.schema';
import { Assignment } from 'src/database/schemas/assignment.schema';
import { StudentAssignment } from 'src/database/schemas/student-assignment.schema';
import { Submission } from 'src/database/schemas/submission.schema';
import { Course } from 'src/database/schemas/course.schema';
import { Enrollment } from 'src/database/schemas/enrollment.schema';
import { User } from 'src/database/schemas/user.schema';
import {
  AttemptStatus,
  EnrollmentStatus,
  ExamMode,
  ExamQuestionType,
  ExamSkill,
  ExamTestPurpose,
  ExamTestStatus,
  MockExamMilestoneType,
  MockExamPhase,
  MockExamSessionStatus,
  PartType,
  UserRole,
  UserStatus,
} from 'src/database/schemas/enums';
import { UserDocument } from 'src/database/schemas/user.schema';

function makeExecQuery<T>(value: T) {
  const obj: any = {
    exec: jest.fn().mockResolvedValue(value),
    sort: jest.fn().mockImplementation(() => obj),
    select: jest.fn().mockImplementation(() => obj),
    populate: jest.fn().mockImplementation(() => obj),
    lean: jest.fn().mockImplementation(() => obj),
    session: jest.fn().mockImplementation(() => obj),
  };
  return obj;
}

function buildFortyQuestionTest(
  id: Types.ObjectId,
  skill: ExamSkill,
  title: string,
  teacherId: Types.ObjectId,
) {
  const partId = new Types.ObjectId();
  const questions = Array.from({ length: 40 }, (_, i) => ({
    number: i + 1,
    prompt: `${skill} Q${i + 1}`,
    type: ExamQuestionType.MULTIPLE_CHOICE_SINGLE,
    points: 1,
    options: [
      { key: 'A', text: 'Option A' },
      { key: 'B', text: 'Option B' },
    ],
    grading: { acceptedKeys: ['A'], caseSensitive: false },
    explanation: `Giải thích câu ${i + 1}`,
  }));
  return {
    _id: id,
    title,
    skill,
    status: ExamTestStatus.PUBLISHED,
    purpose: ExamTestPurpose.MOCK_EXAM,
    allowedModes: [ExamMode.FULL],
    passScore: 70,
    version: 1,
    fullDurationSeconds: skill === ExamSkill.LISTENING ? 1800 : 3600,
    createdBy: teacherId,
    parts: [
      {
        _id: partId,
        ordinal: 1,
        type: skill === ExamSkill.LISTENING ? PartType.SECTION : PartType.PASSAGE,
        title: `${skill} Part 1`,
        contentHtml: `<p>${skill} passage</p>`,
        transcript: skill === ExamSkill.LISTENING ? 'Sample transcript' : undefined,
        questionGroups: [
          {
            _id: new Types.ObjectId(),
            order: 1,
            type: ExamQuestionType.MULTIPLE_CHOICE_SINGLE,
            questions,
          },
        ],
      },
    ],
    toObject() {
      return { ...this };
    },
  };
}

describe('MockExamsService & Review Focus #5 (answersUnlockAt Fence)', () => {
  const teacherId = new Types.ObjectId();
  const courseId = new Types.ObjectId();
  const studentAId = new Types.ObjectId();
  const studentBId = new Types.ObjectId();
  const studentCId = new Types.ObjectId();
  const listeningTestId = new Types.ObjectId();
  const readingTestId = new Types.ObjectId();
  const placementSessionId = new Types.ObjectId();
  const periodicSessionId = new Types.ObjectId();

  const teacher = {
    _id: teacherId,
    role: UserRole.TEACHER,
    roles: [UserRole.TEACHER],
    status: UserStatus.ACTIVE,
    fullName: 'GV Minh',
  } as unknown as UserDocument;

  const studentA = {
    _id: studentAId,
    role: UserRole.STUDENT,
    roles: [UserRole.STUDENT],
    status: UserStatus.ACTIVE,
    fullName: 'Nguyen Van A',
    email: 'a@example.com',
  } as unknown as UserDocument;

  let listeningTest: any;
  let readingTest: any;
  let sessionStore: any[];
  let participationStore: any[];
  let attemptStore: any[];
  let updateProfile: jest.Mock;
  let enrollmentStore: any[];
  let userStore: any[];
  let courseDoc: any;

  let service: MockExamsService;
  let attemptsService: ExamAttemptsService;

  const wrapDoc = (store: any[], data: any) => {
    const doc: any = {
      ...data,
      _id: data._id || new Types.ObjectId(),
      toObject() {
        return { ...this };
      },
      save: jest.fn().mockImplementation(async () => {
        const idx = store.findIndex((item) => String(item._id) === String(doc._id));
        if (idx >= 0) store[idx] = doc;
        else store.push(doc);
        return doc;
      }),
    };
    return doc;
  };

  const matchFilter = (doc: any, filter: Record<string, any> = {}): boolean => {
    return Object.entries(filter).every(([key, cond]) => {
      if (key === '$or' && Array.isArray(cond)) {
        return cond.some((sub) => matchFilter(doc, sub));
      }
      if (key === '$and' && Array.isArray(cond)) {
        return cond.every((sub) => matchFilter(doc, sub));
      }
      const val = doc[key];
      if (cond && typeof cond === 'object' && !(cond instanceof Types.ObjectId) && !(cond instanceof Date)) {
        if ('$in' in cond) {
          return cond.$in.some((x: any) => String(x) === String(val));
        }
        if ('$ne' in cond) {
          return String(val) !== String(cond.$ne);
        }
        if ('$gt' in cond) {
          return val != null && new Date(val).getTime() > new Date(cond.$gt).getTime();
        }
        if ('$gte' in cond) {
          return val != null && new Date(val).getTime() >= new Date(cond.$gte).getTime();
        }
        if ('$lte' in cond) {
          return val != null && new Date(val).getTime() <= new Date(cond.$lte).getTime();
        }
        if ('$exists' in cond) {
          return cond.$exists ? val !== undefined : val === undefined;
        }
      }
      if (cond === null) {
        return val === null || val === undefined;
      }
      if (val instanceof Types.ObjectId || cond instanceof Types.ObjectId) {
        return String(val) === String(cond);
      }
      return val === cond;
    });
  };

  const buildModelMock = (storeRef: () => any[]) => {
    const model: any = jest.fn().mockImplementation((data: any) => wrapDoc(storeRef(), data));
    model.find = jest.fn().mockImplementation((filter: any) =>
      makeExecQuery(storeRef().filter((d) => matchFilter(d, filter))),
    );
    model.findOne = jest.fn().mockImplementation((filter: any) =>
      makeExecQuery(storeRef().find((d) => matchFilter(d, filter)) ?? null),
    );
    model.findById = jest.fn().mockImplementation((id: any) =>
      makeExecQuery(storeRef().find((d) => String(d._id) === String(id)) ?? null),
    );
    model.findOneAndUpdate = jest.fn().mockImplementation((filter: any, update: any) => {
      const idx = storeRef().findIndex((d) => matchFilter(d, filter));
      if (idx === -1) return makeExecQuery(null);
      const target = storeRef()[idx];
      if (update.$set) Object.assign(target, update.$set);
      if (update.$inc) {
        for (const [k, v] of Object.entries(update.$inc)) {
          target[k] = (target[k] ?? 0) + Number(v);
        }
      }
      if (update.$unset) {
        for (const k of Object.keys(update.$unset)) delete target[k];
      }
      return makeExecQuery(target);
    });
    model.countDocuments = jest.fn().mockImplementation((filter: any) =>
      makeExecQuery(storeRef().filter((d) => matchFilter(d, filter)).length),
    );
    return model;
  };

  beforeEach(async () => {
    jest.useRealTimers();
    listeningTest = buildFortyQuestionTest(
      listeningTestId,
      ExamSkill.LISTENING,
      'Mock Listening 01',
      teacherId,
    );
    readingTest = buildFortyQuestionTest(
      readingTestId,
      ExamSkill.READING,
      'Mock Reading 01',
      teacherId,
    );
    courseDoc = {
      _id: courseId,
      title: 'IELTS Intensive 6.5',
      code: 'IELTS-65',
      teacherId,
      status: 'active',
    };
    sessionStore = [];
    participationStore = [];
    attemptStore = [];
    enrollmentStore = [
      { courseId, studentId: studentAId, status: EnrollmentStatus.ACTIVE },
      { courseId, studentId: studentBId, status: EnrollmentStatus.ACTIVE },
      { courseId, studentId: studentCId, status: EnrollmentStatus.ACTIVE },
    ];
    userStore = [
      { _id: studentAId, fullName: 'Nguyen Van A', email: 'a@example.com' },
      { _id: studentBId, fullName: 'Tran Thi B', email: 'b@example.com' },
      { _id: studentCId, fullName: 'Le Van C', email: 'c@example.com' },
    ];

    const sessionModel = buildModelMock(() => sessionStore);
    const participationModel = buildModelMock(() => participationStore);
    const attemptModel = buildModelMock(() => attemptStore);
    const testModel = buildModelMock(() => [listeningTest, readingTest]);
    const courseModel = buildModelMock(() => [courseDoc]);
    const enrollmentModel = buildModelMock(() => enrollmentStore);
    const userModel = buildModelMock(() => userStore);
    const emptyModel = buildModelMock(() => []);

    updateProfile = jest.fn(() => ({ exec: async () => ({}) }));
    const db = { collection: () => ({ aggregate: () => ({
      toArray: async () => participationStore.map(p => ({
        ...p,
        session: sessionStore.find(s => String(s._id) === String(p.sessionId)),
        listening: attemptStore.find(a => String(a._id) === String(p.listeningAttemptId)),
        reading: attemptStore.find(a => String(a._id) === String(p.readingAttemptId)),
      })),
    }) }) };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MockExamsService,
        ExamAttemptsService,
        { provide: getModelToken(MockExamSession.name), useValue: sessionModel },
        { provide: getModelToken(MockExamParticipation.name), useValue: participationModel },
        { provide: getModelToken(ExamAttempt.name), useValue: attemptModel },
        { provide: getModelToken(ExamTest.name), useValue: testModel },
        { provide: getModelToken(Assignment.name), useValue: emptyModel },
        { provide: getModelToken(StudentAssignment.name), useValue: emptyModel },
        { provide: getModelToken(Submission.name), useValue: emptyModel },
        { provide: getModelToken(Course.name), useValue: courseModel },
        { provide: getModelToken(Enrollment.name), useValue: enrollmentModel },
        { provide: getModelToken(User.name), useValue: userModel },
        { provide: getConnectionToken(), useValue: db },
        { provide: getModelToken(StudentProfile.name), useValue: { updateOne: updateProfile } },
      ],
    }).compile();

    service = module.get<MockExamsService>(MockExamsService);
    attemptsService = module.get<ExamAttemptsService>(ExamAttemptsService);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('throws 403 PLACEMENT_REQUIRED with placementSessionId when starting PERIODIC mock exam before completing course PLACEMENT', async () => {
    sessionStore.push(
      wrapDoc(sessionStore, {
        _id: placementSessionId,
        title: 'Test đầu vào IELTS',
        courseId,
        createdBy: teacherId,
        milestoneType: MockExamMilestoneType.PLACEMENT,
        milestoneOrder: 0,
        listeningTestId,
        readingTestId,
        listeningDurationSeconds: 1800,
        readingDurationSeconds: 3600,
        opensAt: null,
        closesAt: null,
        requiresPlacement: false,
        status: MockExamSessionStatus.LIVE,
      }),
      wrapDoc(sessionStore, {
        _id: periodicSessionId,
        title: 'Thi thử định kỳ 1',
        courseId,
        createdBy: teacherId,
        milestoneType: MockExamMilestoneType.PERIODIC,
        milestoneOrder: 1,
        listeningTestId,
        readingTestId,
        listeningDurationSeconds: 1800,
        readingDurationSeconds: 3600,
        opensAt: new Date(Date.now() - 3600_000),
        closesAt: new Date(Date.now() + 3600_000),
        requiresPlacement: true,
        status: MockExamSessionStatus.LIVE,
      }),
    );

    try {
      await service.startSession(periodicSessionId.toHexString(), studentA);
      fail('Expected ForbiddenException PLACEMENT_REQUIRED');
    } catch (err: any) {
      expect(err).toBeInstanceOf(ForbiddenException);
      const res = err.getResponse();
      expect(res.code).toBe('PLACEMENT_REQUIRED');
      expect(res.placementSessionId).toBe(placementSessionId.toHexString());
    }
  });

  it('rejects start before opensAt (MOCK_EXAM_NOT_OPEN) and after closesAt (MOCK_EXAM_CLOSED)', async () => {
    const futureId = new Types.ObjectId();
    const closedId = new Types.ObjectId();
    sessionStore.push(
      wrapDoc(sessionStore, {
        _id: futureId,
        title: 'Thi thử chưa mở',
        courseId,
        createdBy: teacherId,
        milestoneType: MockExamMilestoneType.PERIODIC,
        milestoneOrder: 1,
        listeningTestId,
        readingTestId,
        listeningDurationSeconds: 1800,
        readingDurationSeconds: 3600,
        opensAt: new Date(Date.now() + 3600_000),
        closesAt: new Date(Date.now() + 7200_000),
        requiresPlacement: false,
        status: MockExamSessionStatus.SCHEDULED,
      }),
      wrapDoc(sessionStore, {
        _id: closedId,
        title: 'Thi thử đã đóng',
        courseId,
        createdBy: teacherId,
        milestoneType: MockExamMilestoneType.PERIODIC,
        milestoneOrder: 2,
        listeningTestId,
        readingTestId,
        listeningDurationSeconds: 1800,
        readingDurationSeconds: 3600,
        opensAt: new Date(Date.now() - 7200_000),
        closesAt: new Date(Date.now() - 3600_000),
        requiresPlacement: false,
        status: MockExamSessionStatus.CLOSED,
      }),
    );

    await expect(service.startSession(futureId.toHexString(), studentA)).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'MOCK_EXAM_NOT_OPEN' }),
    });
    await expect(service.startSession(closedId.toHexString(), studentA)).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'MOCK_EXAM_CLOSED' }),
    });
  });

  it('keeps blank placement legs incomplete and retries only the expired leg', async () => {
    sessionStore.push(wrapDoc(sessionStore, {
      _id: placementSessionId, courseId, listeningTestId, readingTestId,
      milestoneType: MockExamMilestoneType.PLACEMENT, status: MockExamSessionStatus.LIVE,
    }));
    const id = String(placementSessionId);
    const start = () => service.startSession(id, studentA);
    const submit = (attemptId: string, answers: Record<string, string>) =>
      attemptsService.submitAttempt(attemptId, { answers }, studentA);
    const first = await start();
    await expect(submit(first.attempt.attemptId, {})).rejects.toMatchObject({ response: { code: 'PLACEMENT_BLANK' } });
    expect(attemptStore[0].status).toBe(AttemptStatus.IN_PROGRESS);
    attemptStore[0].expiresAt = new Date(Date.now() - 5000);
    const retry = await start();
    expect(retry.attempt.attemptId).not.toBe(first.attempt.attemptId);
    expect(attemptStore[0].status).toBe(AttemptStatus.EXPIRED);
    await submit(retry.attempt.attemptId, { '1': 'B' });
    const reading = await service.advanceToReading(id, studentA);
    await expect(submit(reading.attempt.attemptId, { '1': '  ' })).rejects.toMatchObject({ response: { code: 'PLACEMENT_BLANK' } });
    attemptStore[2].expiresAt = new Date(Date.now() - 5000);
    await expect(submit(reading.attempt.attemptId, { '1': 'A' })).rejects.toMatchObject({ response: { code: 'PLACEMENT_BLANK_EXPIRED' } });
    await expect(attemptsService.getAttempt(reading.attempt.attemptId, studentA))
      .rejects.toMatchObject({ response: { code: 'PLACEMENT_BLANK_EXPIRED' } });
    await expect(submit(reading.attempt.attemptId, {}))
      .rejects.toMatchObject({ response: { code: 'PLACEMENT_BLANK_EXPIRED' } });
    expect(updateProfile).not.toHaveBeenCalled();
    const resumed = await start();
    expect(resumed.participation?.phase).toBe(MockExamPhase.READING);
    expect(resumed.participation?.listeningAttemptId).toBe(retry.attempt.attemptId);
    expect(resumed.attempt.attemptId).not.toBe(reading.attempt.attemptId);
    await submit(resumed.attempt.attemptId, { '1': 'A' });
    expect(updateProfile).toHaveBeenCalledTimes(1);
  });

  it('runs full 90-min L (1800s) -> R (3600s) flow, computes listeningBand/readingBand/overallBand, resumes active leg, and throws 409 when resubmitting start after completion', async () => {
    sessionStore.push(
      wrapDoc(sessionStore, {
        _id: placementSessionId,
        title: 'Test đầu vào',
        courseId,
        createdBy: teacherId,
        milestoneType: MockExamMilestoneType.PLACEMENT,
        milestoneOrder: 0,
        listeningTestId,
        readingTestId,
        listeningDurationSeconds: 1800,
        readingDurationSeconds: 3600,
        opensAt: null,
        closesAt: null,
        requiresPlacement: false,
        status: MockExamSessionStatus.LIVE,
      }),
    );

    const started = await service.startSession(placementSessionId.toHexString(), studentA);
    expect(started.participation?.phase).toBe(MockExamPhase.LISTENING);
    expect(started.attempt.durationSeconds).toBe(1800);
    expect(started.attempt.skill).toBe(ExamSkill.LISTENING);
    expect(started.attempt.mockExamSessionId).toBe(placementSessionId.toHexString());

    // Calling start again while LISTENING resumes the exact same attempt
    const resumedListening = await service.startSession(placementSessionId.toHexString(), studentA);
    expect(resumedListening.attempt.attemptId).toBe(started.attempt.attemptId);

    // Cannot advance to Reading before submitting Listening
    await expect(
      service.advanceToReading(placementSessionId.toHexString(), studentA),
    ).rejects.toBeInstanceOf(BadRequestException);

    // Submit Listening with 30/40 correct (75% -> Band 7.5)
    const listeningAnswers: Record<string, string> = {};
    for (let i = 1; i <= 40; i += 1) listeningAnswers[String(i)] = i <= 30 ? 'A' : 'B';
    await attemptsService.submitAttempt(
      started.attempt.attemptId,
      { answers: listeningAnswers },
      studentA,
    );

    expect(updateProfile).not.toHaveBeenCalled();
    // Advance to 60-min Reading leg
    const readingLeg = await service.advanceToReading(placementSessionId.toHexString(), studentA);
    expect(readingLeg.participation?.phase).toBe(MockExamPhase.READING);
    expect(readingLeg.attempt.durationSeconds).toBe(3600);
    expect(readingLeg.attempt.skill).toBe(ExamSkill.READING);
    expect(readingLeg.attempt.mockExamSessionId).toBe(placementSessionId.toHexString());

    // Submit Reading with 34/40 correct (85% -> Band 8.0) -> overallBand = 8.0 (avg 7.75 rounded to 0.5)
    const readingAnswers: Record<string, string> = {};
    for (let i = 1; i <= 40; i += 1) readingAnswers[String(i)] = i <= 34 ? 'A' : 'B';
    await attemptsService.submitAttempt(
      readingLeg.attempt.attemptId,
      { answers: readingAnswers },
      studentA,
    );

    const p = participationStore[0];
    expect(p.phase).toBe(MockExamPhase.SUBMITTED);
    expect(p.listeningCorrectCount).toBe(30);
    expect(p.readingCorrectCount).toBe(34);
    expect(p.listeningBand).toBe(7.5);
    expect(p.readingBand).toBe(8.0);
    expect(p.overallBand).toBe(8.0);
    expect(updateProfile).toHaveBeenCalledTimes(1);
    expect(updateProfile).toHaveBeenCalledWith(
      { userId: studentAId },
      { $set: { entryBand: 8, entryBandSessionId: placementSessionId } },
      expect.objectContaining({ upsert: true }),
    );
    expect(p.completedAt).toBeDefined();

    // Calling start again after submission throws 409 MOCK_EXAM_ALREADY_SUBMITTED
    await expect(
      service.startSession(placementSessionId.toHexString(), studentA),
    ).rejects.toThrow(ConflictException);
  });

  it('Review Focus #5: locks answers before answersUnlockAt even for 35/40 (Band 8.0), and unlocks after answersUnlockAt even for 18/40 (Band 5.0)', async () => {
    const unlockAt = new Date('2026-12-20T12:00:00.000Z');
    const sessionDoc = wrapDoc(sessionStore, {
      _id: periodicSessionId,
      title: 'Thi thử khóa đáp án',
      courseId,
      createdBy: teacherId,
      milestoneType: MockExamMilestoneType.PERIODIC,
      milestoneOrder: 1,
      listeningTestId,
      readingTestId,
      listeningDurationSeconds: 1800,
      readingDurationSeconds: 3600,
      opensAt: new Date('2026-12-19T00:00:00.000Z'),
      closesAt: new Date('2026-12-20T10:00:00.000Z'),
      answersUnlockAt: unlockAt,
      requiresPlacement: false,
      status: MockExamSessionStatus.LIVE,
    });
    sessionStore.push(sessionDoc);

    // High-score attempt (35/40 = 87.5% -> Band 8.0, passed = true) BEFORE unlockAt
    jest.useFakeTimers().setSystemTime(new Date('2026-12-19T09:00:00.000Z'));
    const highAttempt = wrapDoc(attemptStore, {
      studentId: studentAId,
      testId: readingTestId,
      exerciseVersion: 1,
      mockExamSessionId: periodicSessionId,
      skill: ExamSkill.READING,
      mode: ExamMode.FULL,
      partId: null,
      status: AttemptStatus.SUBMITTED,
      startedAt: new Date('2026-12-19T08:00:00.000Z'),
      submittedAt: new Date('2026-12-19T08:50:00.000Z'),
      scopeQuestionIds: Array.from({ length: 40 }, (_, i) => String(i + 1)),
      savedAnswers: new Map(
        Array.from({ length: 40 }, (_, i) => [String(i + 1), i < 35 ? 'A' : 'B']),
      ),
      scorePercent: 87.5,
      passed: true,
    });
    attemptStore.push(highAttempt);

    const highResultLocked = await attemptsService.getResult(
      highAttempt._id.toHexString(),
      studentA,
    );
    expect(highResultLocked.passed).toBe(true);
    expect(highResultLocked.ieltsBandEstimate).toBe(8.0);
    expect(highResultLocked.answerReviewAvailable).toBe(false);
    expect(highResultLocked.canViewAnswers).toBe(false);

    await expect(
      attemptsService.getReview(highAttempt._id.toHexString(), studentA),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'ANSWER_LOCKED' }),
    });

    // Low-score attempt (18/40 = 45% -> Band 5.5/5.0, passed = false) AFTER unlockAt
    jest.useFakeTimers().setSystemTime(new Date('2026-12-20T12:01:00.000Z'));
    const lowAttempt = wrapDoc(attemptStore, {
      studentId: studentAId,
      testId: listeningTestId,
      exerciseVersion: 1,
      mockExamSessionId: periodicSessionId,
      skill: ExamSkill.LISTENING,
      mode: ExamMode.FULL,
      partId: null,
      status: AttemptStatus.SUBMITTED,
      startedAt: new Date('2026-12-19T07:00:00.000Z'),
      submittedAt: new Date('2026-12-19T07:28:00.000Z'),
      scopeQuestionIds: Array.from({ length: 40 }, (_, i) => String(i + 1)),
      savedAnswers: new Map(
        Array.from({ length: 40 }, (_, i) => [String(i + 1), i < 18 ? 'A' : 'B']),
      ),
      scorePercent: 45,
      passed: false,
    });
    attemptStore.push(lowAttempt);

    const lowResultUnlocked = await attemptsService.getResult(
      lowAttempt._id.toHexString(),
      studentA,
    );
    expect(lowResultUnlocked.passed).toBe(false);
    expect(lowResultUnlocked.answerReviewAvailable).toBe(true);
    expect(lowResultUnlocked.canViewAnswers).toBe(true);

    const lowReview = await attemptsService.getReview(lowAttempt._id.toHexString(), studentA);
    expect(lowReview.answerReviewAvailable).toBe(true);
    expect(lowReview.items).toHaveLength(40);
  });

  it('getMonitor returns exact submittedCount, inProgressCount, notStartedCount across enrolled students', async () => {
    sessionStore.push(
      wrapDoc(sessionStore, {
        _id: periodicSessionId,
        title: 'Thi thử tháng 12',
        courseId,
        createdBy: teacherId,
        milestoneType: MockExamMilestoneType.PERIODIC,
        milestoneOrder: 1,
        listeningTestId,
        readingTestId,
        listeningDurationSeconds: 1800,
        readingDurationSeconds: 3600,
        opensAt: new Date(Date.now() - 3600_000),
        closesAt: new Date(Date.now() + 3600_000),
        requiresPlacement: false,
        status: MockExamSessionStatus.LIVE,
      }),
    );
    participationStore.push(
      wrapDoc(participationStore, {
        sessionId: periodicSessionId,
        studentId: studentAId,
        phase: MockExamPhase.SUBMITTED,
        startedAt: new Date(Date.now() - 3000_000),
        completedAt: new Date(Date.now() - 300_000),
        listeningBand: 7.0,
        readingBand: 7.5,
        overallBand: 7.5,
      }),
      wrapDoc(participationStore, {
        sessionId: periodicSessionId,
        studentId: studentBId,
        phase: MockExamPhase.READING,
        startedAt: new Date(Date.now() - 1800_000),
      }),
      // studentC has NOT started
    );

    const monitor = await service.getMonitor(periodicSessionId.toHexString(), teacher);
    expect(monitor.enrolledCount).toBe(3);
    expect(monitor.submittedCount).toBe(1);
    expect(monitor.inProgressCount).toBe(1);
    expect(monitor.notStartedCount).toBe(1);
    expect(monitor.averageOverallBand).toBe(7.5);
    expect(monitor.students).toHaveLength(3);
    expect(monitor.students.find((s) => s.studentId === studentCId.toHexString())?.phase).toBe(
      'NOT_STARTED',
    );
  });

  it('Critical #1: createMockExamLegAttempt never hijacks unrelated active IN_PROGRESS attempt and auto-finalizes expired one', async () => {
    const unrelatedAttempt = wrapDoc(attemptStore, {
      studentId: studentAId,
      testId: listeningTestId,
      exerciseVersion: 1,
      mockExamSessionId: undefined,
      skill: ExamSkill.LISTENING,
      mode: ExamMode.FULL,
      partId: null,
      status: AttemptStatus.IN_PROGRESS,
      startedAt: new Date(Date.now() - 60_000),
      expiresAt: new Date(Date.now() + 1800_000),
      scopeQuestionIds: ['1'],
      savedAnswers: new Map([['1', 'A']]),
    });
    attemptStore.push(unrelatedAttempt);

    await expect(
      attemptsService.createMockExamLegAttempt({
        sessionId: periodicSessionId,
        student: studentA,
        test: listeningTest,
        durationSeconds: 1800,
      }),
    ).rejects.toMatchObject({
      response: expect.objectContaining({
        code: 'ATTEMPT_ALREADY_IN_PROGRESS',
        attemptId: unrelatedAttempt._id.toHexString(),
      }),
    });
    // Must NEVER overwrite unrelated attempt's mockExamSessionId
    expect(unrelatedAttempt.mockExamSessionId).toBeUndefined();

    // If the unrelated attempt is expired, auto-finalize it and create a fresh mock leg attempt
    unrelatedAttempt.expiresAt = new Date(Date.now() - 5_000);
    const fresh = await attemptsService.createMockExamLegAttempt({
      sessionId: periodicSessionId,
      student: studentA,
      test: listeningTest,
      durationSeconds: 1800,
    });
    expect(unrelatedAttempt.status).toBe(AttemptStatus.AUTO_SUBMITTED);
    expect(unrelatedAttempt.mockExamSessionId).toBeUndefined();
    expect(fresh.attemptId).not.toBe(unrelatedAttempt._id.toHexString());
    expect(fresh.mockExamSessionId).toBe(periodicSessionId.toHexString());
  });

  it('Important #3: concurrent startSession E11000 race re-reads winner participation instead of throwing 500', async () => {
    sessionStore.push(
      wrapDoc(sessionStore, {
        _id: placementSessionId,
        title: 'Test đầu vào',
        courseId,
        createdBy: teacherId,
        milestoneType: MockExamMilestoneType.PLACEMENT,
        milestoneOrder: 0,
        listeningTestId,
        readingTestId,
        listeningDurationSeconds: 1800,
        readingDurationSeconds: 3600,
        opensAt: null,
        closesAt: null,
        requiresPlacement: false,
        status: MockExamSessionStatus.LIVE,
      }),
    );

    const winnerListeningAtt = wrapDoc(attemptStore, {
      studentId: studentAId,
      testId: listeningTestId,
      exerciseVersion: 1,
      mockExamSessionId: placementSessionId,
      skill: ExamSkill.LISTENING,
      mode: ExamMode.FULL,
      partId: null,
      status: AttemptStatus.IN_PROGRESS,
      startedAt: new Date(Date.now() - 10_000),
      expiresAt: new Date(Date.now() + 1800_000),
      scopeQuestionIds: Array.from({ length: 40 }, (_, i) => String(i + 1)),
      savedAnswers: new Map(),
    });
    const winnerParticipation = wrapDoc(participationStore, {
      sessionId: placementSessionId,
      studentId: studentAId,
      listeningAttemptId: winnerListeningAtt._id,
      phase: MockExamPhase.LISTENING,
      startedAt: new Date(Date.now() - 10_000),
    });

    const pModel = (service as any).participationModel;
    const origImpl = pModel.getMockImplementation();
    pModel.findOne.mockImplementationOnce(() => makeExecQuery(null));
    pModel.mockImplementationOnce((data: any) => ({
      ...data,
      save: jest.fn().mockImplementation(async () => {
        attemptStore.push(winnerListeningAtt);
        participationStore.push(winnerParticipation);
        const dupErr: any = new Error('E11000 duplicate key error');
        dupErr.code = 11000;
        throw dupErr;
      }),
    }));
    pModel.findOne.mockImplementationOnce(() => makeExecQuery(winnerParticipation));

    const res = await service.startSession(placementSessionId.toHexString(), studentA);
    pModel.mockImplementation(origImpl);
    expect(res.attempt.attemptId).toBe(winnerListeningAtt._id.toHexString());
    expect(res.participation?.id).toBe(winnerParticipation._id.toHexString());
  });

  it('Important #5: createSession rejects DRAFT/ARCHIVED tests, and advanceToReading auto-finalizes an expired Listening attempt', async () => {
    const draftStatus = listeningTest.status;
    listeningTest.status = ExamTestStatus.DRAFT;
    await expect(
      service.createSession(
        {
          title: 'Invalid Draft Mock',
          courseId: courseId.toHexString(),
          milestoneType: MockExamMilestoneType.PERIODIC,
          listeningTestId: listeningTestId.toHexString(),
          readingTestId: readingTestId.toHexString(),
        },
        teacher,
      ),
    ).rejects.toThrow(BadRequestException);
    listeningTest.status = draftStatus;

    sessionStore.push(
      wrapDoc(sessionStore, {
        _id: placementSessionId,
        title: 'Test đầu vào',
        courseId,
        createdBy: teacherId,
        milestoneType: MockExamMilestoneType.PLACEMENT,
        milestoneOrder: 0,
        listeningTestId,
        readingTestId,
        listeningDurationSeconds: 1800,
        readingDurationSeconds: 3600,
        opensAt: null,
        closesAt: null,
        requiresPlacement: false,
        status: MockExamSessionStatus.LIVE,
      }),
    );

    const expiredListeningAtt = wrapDoc(attemptStore, {
      studentId: studentAId,
      testId: listeningTestId,
      exerciseVersion: 1,
      mockExamSessionId: placementSessionId,
      skill: ExamSkill.LISTENING,
      mode: ExamMode.FULL,
      partId: null,
      status: AttemptStatus.IN_PROGRESS,
      startedAt: new Date(Date.now() - 2000_000),
      expiresAt: new Date(Date.now() - 10_000),
      scopeQuestionIds: Array.from({ length: 40 }, (_, i) => String(i + 1)),
      savedAnswers: new Map(
        Array.from({ length: 40 }, (_, i) => [String(i + 1), i < 20 ? 'A' : 'B']),
      ),
    });
    attemptStore.push(expiredListeningAtt);
    participationStore.push(
      wrapDoc(participationStore, {
        sessionId: placementSessionId,
        studentId: studentAId,
        listeningAttemptId: expiredListeningAtt._id,
        phase: MockExamPhase.LISTENING,
        startedAt: new Date(Date.now() - 2000_000),
      }),
    );

    const advanced = await service.advanceToReading(placementSessionId.toHexString(), studentA);
    expect(expiredListeningAtt.status).toBe(AttemptStatus.AUTO_SUBMITTED);
    expect(advanced.participation?.phase).toBe(MockExamPhase.READING);
    expect(advanced.participation?.listeningCorrectCount).toBe(20);
    expect(advanced.attempt.skill).toBe(ExamSkill.READING);
  });

  it('Important #4: non-mock submitAttempt does not query mockExamParticipationModel', async () => {
    const pModel = (service as any).participationModel;
    pModel.findOne.mockClear();

    const standaloneAtt = wrapDoc(attemptStore, {
      studentId: studentAId,
      testId: readingTestId,
      exerciseVersion: 1,
      mockExamSessionId: undefined,
      skill: ExamSkill.READING,
      mode: ExamMode.FULL,
      partId: null,
      status: AttemptStatus.IN_PROGRESS,
      startedAt: new Date(Date.now() - 60_000),
      expiresAt: new Date(Date.now() + 3600_000),
      scopeQuestionIds: ['1'],
      savedAnswers: new Map([['1', 'A']]),
    });
    attemptStore.push(standaloneAtt);

    await attemptsService.submitAttempt(
      standaloneAtt._id.toHexString(),
      { answers: { '1': 'A' } },
      studentA,
    );
    expect(pModel.findOne).not.toHaveBeenCalled();
  });
});
