import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken, getConnectionToken } from '@nestjs/mongoose';
import { Types } from 'mongoose';
import {
  DailyGoalsService,
  goalTarget,
  countCompletedRetranslationParagraphsOnDate,
} from './daily-goals.service';
import { DailyGoal } from 'src/database/schemas/daily-goal.schema';
import { Course } from 'src/database/schemas/course.schema';
import { Enrollment } from 'src/database/schemas/enrollment.schema';
import { DictationExercise } from 'src/database/schemas/dictation-exercise.schema';
import { DictationProgress } from 'src/database/schemas/dictation-progress.schema';
import { ExamTest } from 'src/database/schemas/exam-test.schema';
import { TranslationSubmission } from 'src/database/schemas/translation-submission.schema';
import { ExtensionRequest } from 'src/database/schemas/extension-request.schema';
import { DeadlinesService } from 'src/modules/deadlines/deadlines.service';
import { StudentAssignment } from 'src/database/schemas/student-assignment.schema';
import { Assignment } from 'src/database/schemas/assignment.schema';
import { PenaltyTransaction } from 'src/database/schemas/penalty-transaction.schema';
import { StudentProfile } from 'src/database/schemas/student-profile.schema';
import { UserDocument } from 'src/database/schemas/user.schema';
import {
  CourseStatus,
  DailyGoalStatus,
  DailyGoalType,
  EnrollmentStatus,
  ExtensionRequestStatus,
  UserRole,
} from 'src/database/schemas/enums';

function chain<T>(result: T) {
  const q: any = {
    select: jest.fn().mockImplementation(() => q),
    populate: jest.fn().mockImplementation(() => q),
    sort: jest.fn().mockImplementation(() => q),
    lean: jest.fn().mockImplementation(() => q),
    session: jest.fn().mockImplementation(() => q),
    exec: jest.fn().mockResolvedValue(result),
  };
  return q;
}

describe('DailyGoalsService & DeadlinesService missed DailyGoal penalties', () => {
  const studentId = new Types.ObjectId();
  const teacherId = new Types.ObjectId();
  const courseId = new Types.ObjectId();
  const dictationExerciseId = new Types.ObjectId();
  const examTestId = new Types.ObjectId();
  const dictationGoalId = new Types.ObjectId();
  const retranslationGoalId = new Types.ObjectId();

  const studentActor = {
    _id: studentId,
    role: UserRole.STUDENT,
    roles: [UserRole.STUDENT],
  } as unknown as UserDocument;

  describe('DailyGoalsService.getStudentTodayGoals', () => {
    it('counts only dictation sentences completed within todayVn and calculates active paragraph ordinal for RETRANSLATION', async () => {
      // 2026-12-20 12:00 VN
      const now = new Date('2026-12-20T05:00:00.000Z');

      const dailyGoalModel = {
        find: jest.fn().mockReturnValue(
          chain([
            {
              _id: dictationGoalId,
              courseId: { _id: courseId, title: 'IELTS 6.5' },
              type: DailyGoalType.DICTATION,
              title: 'Chép chính tả mỗi ngày',
              dictationExerciseId,
              dailyTargetCount: 3,
              startDateVn: '2026-12-18',
              endDateVn: '2026-12-25',
              penaltyOnMiss: true,
              status: DailyGoalStatus.ACTIVE,
            },
            {
              _id: retranslationGoalId,
              courseId: { _id: courseId, title: 'IELTS 6.5' },
              type: DailyGoalType.RETRANSLATION,
              title: 'Dịch ngược mỗi ngày',
              examTestId,
              passageId: 'passage-1',
              dailyTargetCount: 1,
              startDateVn: '2026-12-18', // Day index 2 on 2026-12-20 -> ordinal 3 of 3 paragraphs
              endDateVn: '2026-12-25',
              penaltyOnMiss: true,
              status: DailyGoalStatus.ACTIVE,
            },
          ]),
        ),
      };

      const enrollmentModel = {
        find: jest.fn().mockReturnValue(
          chain([{ courseId, studentId, status: EnrollmentStatus.ACTIVE, joinedAt: new Date('2026-12-16T00:00:00Z') }]),
        ),
      };

      const dictationProgressModel = {
        find: jest.fn().mockReturnValue(
          chain([
            {
              studentId,
              exerciseId: dictationExerciseId,
              sentenceStats: [
                // Completed yesterday (2026-12-19 23:00 VN = 16:00Z) -> MUST NOT count today!
                { sentenceId: 's1', sentenceIndex: 0, completed: true, completedAt: new Date('2026-12-19T16:00:00.000Z') },
                // Completed today (2026-12-20 01:00 VN = 2026-12-19T18:00:00Z) -> counts!
                { sentenceId: 's2', sentenceIndex: 1, completed: true, completedAt: new Date('2026-12-19T18:00:00.000Z') },
                // Completed today (2026-12-20 10:00 VN = 2026-12-20T03:00:00Z) -> counts!
                { sentenceId: 's3', sentenceIndex: 2, completed: true, completedAt: new Date('2026-12-20T03:00:00.000Z') },
              ],
            },
          ]),
        ),
      };

      const examTestModel = {
        find: jest.fn().mockReturnValue(
          chain([
            {
              _id: examTestId,
              parts: [
                {
                  _id: 'passage-1',
                  ordinal: 1,
                  contentHtml: '<p>Paragraph A</p><p>Paragraph B</p><p>Paragraph C</p>',
                },
              ],
            },
          ]),
        ),
      };

      const translationModel = {
        find: jest.fn().mockReturnValue(chain([])),
      };

      const extensionModel = {
        exists: jest.fn().mockReturnValue({ session: jest.fn().mockResolvedValue(null) }),
        find: jest.fn().mockReturnValue(chain([])),
      };

      const module: TestingModule = await Test.createTestingModule({
        providers: [
          DailyGoalsService,
          { provide: getModelToken(DailyGoal.name), useValue: dailyGoalModel },
          { provide: getModelToken(Course.name), useValue: { find: jest.fn() } },
          { provide: getModelToken(Enrollment.name), useValue: enrollmentModel },
          { provide: getModelToken(DictationExercise.name), useValue: { find: jest.fn().mockReturnValue(chain([{ _id: dictationExerciseId }])) } },
          { provide: getModelToken(DictationProgress.name), useValue: dictationProgressModel },
          { provide: getModelToken(ExamTest.name), useValue: examTestModel },
          { provide: getModelToken(TranslationSubmission.name), useValue: translationModel },
          { provide: getModelToken(ExtensionRequest.name), useValue: extensionModel },
        ],
      }).compile();

      const service = module.get<DailyGoalsService>(DailyGoalsService);
      const goals = await service.getStudentTodayGoals(studentActor, now);

      expect(goals).toHaveLength(2);
      const dictationGoal = goals.find((g) => g.id === dictationGoalId.toHexString())!;
      expect(dictationGoal.progressValue).toBe(2);
      expect(dictationGoal.targetValue).toBe(3);
      expect(dictationGoal.completed).toBe(false);
      expect(dictationGoal.skill).toBe('listening');

      const retranslationGoal = goals.find((g) => g.id === retranslationGoalId.toHexString()) as any;
      expect(retranslationGoal.activeParagraphOrdinal).toBe(3);
      expect(retranslationGoal.totalParagraphs).toBe(3);
      expect(retranslationGoal.skill).toBe('reading');
      expect(retranslationGoal.completed).toBe(false);
    });
  });

  describe('DeadlinesService missed DailyGoal penalties', () => {
    it('charges +1 idempotent penalty for missed yesterday penaltyOnMiss goal, skips waived date and pre-course.startAt date', async () => {
      // Reference time: 2026-12-20 08:00 VN -> yesterday = 2026-12-19, 2 days ago = 2026-12-18
      const referenceDate = new Date('2026-12-20T01:00:00.000Z');
      const createdPenalties: any[] = [];
      const createdKeys = new Set<string>();

      const penaltyModelMock: any = function (this: any, dto: any) {
        Object.assign(this, dto);
        this._id = new Types.ObjectId();
        this.save = jest.fn().mockImplementation(async () => {
          if (createdKeys.has(dto.idempotencyKey)) {
            const err: any = new Error('Duplicate key');
            err.code = 11000;
            throw err;
          }
          createdKeys.add(dto.idempotencyKey);
          createdPenalties.push(dto);
          return this;
        });
      };
      penaltyModelMock.findOne = jest.fn().mockImplementation((filter: any) =>
        chain(createdKeys.has(filter?.idempotencyKey) ? { _id: new Types.ObjectId() } : null),
      );

      const studentProfileModel = {
        updateOne: jest.fn().mockResolvedValue({ modifiedCount: 1 }),
      };

      const missedGoalId = new Types.ObjectId();
      const waivedGoalId = new Types.ObjectId();
      const courseStartAt = new Date('2026-12-19T00:00:00.000Z'); // Opened 2026-12-19 VN (2026-12-18 must NOT be charged!)

      const dailyGoalModel = {
        find: jest.fn().mockReturnValue(
          chain([
            {
              _id: missedGoalId,
              courseId,
              type: DailyGoalType.DICTATION,
              title: 'Dictation Missed',
              dictationExerciseId,
              dailyTargetCount: 2,
              startDateVn: '2026-12-18',
              endDateVn: '2026-12-25',
              penaltyOnMiss: true,
              status: DailyGoalStatus.ACTIVE,
            },
            {
              _id: waivedGoalId,
              courseId,
              type: DailyGoalType.DICTATION,
              title: 'Dictation Waived',
              dictationExerciseId,
              dailyTargetCount: 2,
              startDateVn: '2026-12-19',
              endDateVn: '2026-12-25',
              penaltyOnMiss: true,
              status: DailyGoalStatus.ACTIVE,
            },
          ]),
        ),
      };

      const courseModel = {
        find: jest.fn().mockReturnValue(
          chain([
            {
              _id: courseId,
              teacherId,
              status: CourseStatus.ACTIVE,
              startAt: courseStartAt,
            },
          ]),
        ),
      };

      const enrollmentModel = {
        find: jest.fn().mockReturnValue(
          chain([{ courseId, studentId, status: EnrollmentStatus.ACTIVE, joinedAt: new Date('2026-12-16T00:00:00Z') }]),
        ),
      };

      const dictationProgressModel = {
        find: jest.fn().mockReturnValue(chain([])), // 0 sentences completed
      };

      const extensionModel = {
        exists: jest.fn().mockReturnValue({ session: jest.fn().mockResolvedValue(null) }),
        find: jest.fn().mockReturnValue(
          chain([
            {
              _id: new Types.ObjectId(),
              studentId,
              courseId,
              dailyGoalId: waivedGoalId,
              targetDateVn: '2026-12-19',
              status: ExtensionRequestStatus.APPROVED,
            },
          ]),
        ),
      };

      const connection = {
        startSession: jest.fn().mockResolvedValue({
          withTransaction: jest.fn().mockImplementation(async (cb: any) => cb()),
          endSession: jest.fn().mockResolvedValue(true),
        }),
      };

      const module: TestingModule = await Test.createTestingModule({
        providers: [
          DeadlinesService,
          { provide: getModelToken(DictationExercise.name), useValue: {
            find: jest.fn().mockReturnValue(chain([{ _id: dictationExerciseId }])),
          } },
          { provide: getModelToken(ExamTest.name), useValue: {
            find: jest.fn().mockReturnValue(chain([{ _id: examTestId, parts: [{ _id: 'p1', contentHtml: 'Reading' }] }])),
          } },
          { provide: getModelToken(StudentAssignment.name), useValue: { find: jest.fn().mockReturnValue(chain([])) } },
          { provide: getModelToken(Assignment.name), useValue: { find: jest.fn().mockReturnValue(chain([])) } },
          { provide: getModelToken(Course.name), useValue: courseModel },
          { provide: getModelToken(PenaltyTransaction.name), useValue: penaltyModelMock },
          { provide: getModelToken(StudentProfile.name), useValue: studentProfileModel },
          { provide: getModelToken(Enrollment.name), useValue: enrollmentModel },
          { provide: getModelToken(DailyGoal.name), useValue: dailyGoalModel },
          { provide: getModelToken(DictationProgress.name), useValue: dictationProgressModel },
          { provide: getModelToken(TranslationSubmission.name), useValue: { find: jest.fn().mockReturnValue(chain([])) } },
          { provide: getModelToken(ExtensionRequest.name), useValue: extensionModel },
          { provide: getConnectionToken(), useValue: connection },
        ],
      }).compile();

      const deadlinesService = module.get<DeadlinesService>(DeadlinesService);
      const res = await deadlinesService.processMissedDailyGoals({}, undefined, referenceDate);

      expect(res.newPenaltiesCount).toBe(1);
      expect(createdPenalties).toHaveLength(1);
      expect(createdPenalties[0].deltaPoints).toBe(1);
      expect(createdPenalties[0].idempotencyKey).toBe(
        `daily_goal:${missedGoalId.toHexString()}:${studentId.toHexString()}:2026-12-19`,
      );
      expect(studentProfileModel.updateOne).toHaveBeenCalledWith(
        { userId: studentId },
        { $inc: { penaltyPointsCache: 1 } },
        expect.anything(),
      );

      // Re-running is idempotent -> 0 new penalties
      const repeat = await deadlinesService.processMissedDailyGoals({}, undefined, referenceDate);
      expect(repeat.newPenaltiesCount).toBe(0);
      expect(createdPenalties).toHaveLength(1);
    });

    it('Fix #1, #2, #3, #5: runs missed DailyGoal checks even with 0 published assignments, ignores assignment-level extensions, uses submittedDatesVn (never updatedAt), and scopes queries', async () => {
      // Reference: 2026-12-20 08:00 VN -> yesterday = 2026-12-19, dayBefore = 2026-12-18
      const referenceDate = new Date('2026-12-20T01:00:00.000Z');
      const goalRetransId = new Types.ObjectId();
      const goalMissedId = new Types.ObjectId();
      const createdPenalties: any[] = [];
      const createdKeys = new Set<string>();

      const penaltyModelMock: any = function (this: any, dto: any) {
        Object.assign(this, dto);
        this._id = new Types.ObjectId();
        this.save = jest.fn().mockImplementation(async () => {
          createdKeys.add(dto.idempotencyKey);
          createdPenalties.push(dto);
          return this;
        });
      };
      penaltyModelMock.findOne = jest.fn().mockImplementation((filter: any) =>
        chain(createdKeys.has(filter?.idempotencyKey) ? { _id: new Types.ObjectId() } : null),
      );

      const dailyGoalModel = {
        find: jest.fn().mockReturnValue(
          chain([
            {
              _id: goalRetransId,
              courseId,
              type: DailyGoalType.RETRANSLATION,
              title: 'Retranslation Multi-day',
              examTestId,
              passageId: 'p1',
              dailyTargetCount: 1,
              startDateVn: '2026-12-18',
              endDateVn: '2026-12-25',
              penaltyOnMiss: true,
              status: DailyGoalStatus.ACTIVE,
            },
            {
              _id: goalMissedId,
              courseId,
              type: DailyGoalType.DICTATION,
              title: 'Dictation With Assignment Extension Only',
              dictationExerciseId,
              dailyTargetCount: 1,
              startDateVn: '2026-12-19',
              endDateVn: '2026-12-25',
              penaltyOnMiss: true,
              status: DailyGoalStatus.ACTIVE,
            },
          ]),
        ),
      };

      const dictationProgressModel = {
        find: jest.fn().mockReturnValue(chain([])),
      };
      const translationModel = {
        find: jest.fn().mockReturnValue(
          chain([
            {
              studentId,
              testId: examTestId,
              passageId: 'p1',
              status: 'reviewed',
              translatedText: 'Day 1 and Day 2 translation.',
              // Overwritten submittedAt to Day 2 (2026-12-19), updatedAt mutated on Day 3 (2026-12-20)
              submittedAt: new Date('2026-12-19T10:00:00.000Z'),
              submittedDatesVn: ['2026-12-18', '2026-12-19'],
              updatedAt: new Date('2026-12-20T00:30:00.000Z'),
            },
          ]),
        ),
      };
      // Critical #2: Extension row carries studentAssignmentId -> MUST NOT waive DailyGoal!
      const extensionModel = {
        exists: jest.fn().mockReturnValue({ session: jest.fn().mockResolvedValue(null) }),
        find: jest.fn().mockReturnValue(
          chain([
            {
              _id: new Types.ObjectId(),
              studentId,
              courseId,
              studentAssignmentId: new Types.ObjectId(),
              targetDateVn: '2026-12-19',
              status: ExtensionRequestStatus.APPROVED,
            },
          ]),
        ),
      };
      const courseModel = {
        find: jest.fn().mockReturnValue(
          chain([{ _id: courseId, teacherId, status: CourseStatus.ACTIVE }]),
        ),
      };
      const enrollmentModel = {
        find: jest.fn().mockReturnValue(
          chain([{ courseId, studentId, status: EnrollmentStatus.ACTIVE, joinedAt: new Date('2026-12-16T00:00:00Z') }]),
        ),
      };
      const connection = {
        startSession: jest.fn().mockResolvedValue({
          withTransaction: jest.fn().mockImplementation(async (cb: any) => cb()),
          endSession: jest.fn().mockResolvedValue(true),
        }),
      };

      const module: TestingModule = await Test.createTestingModule({
        providers: [
          DeadlinesService,
          { provide: getModelToken(DictationExercise.name), useValue: {
            find: jest.fn().mockReturnValue(chain([{ _id: dictationExerciseId }])),
          } },
          { provide: getModelToken(ExamTest.name), useValue: {
            find: jest.fn().mockReturnValue(chain([{ _id: examTestId, parts: [{ _id: 'p1', contentHtml: 'Reading' }] }])),
          } },
          { provide: getModelToken(StudentAssignment.name), useValue: { find: jest.fn().mockReturnValue(chain([])) } },
          // Critical #1: 0 published assignments!
          { provide: getModelToken(Assignment.name), useValue: { find: jest.fn().mockReturnValue(chain([])) } },
          { provide: getModelToken(Course.name), useValue: courseModel },
          { provide: getModelToken(PenaltyTransaction.name), useValue: penaltyModelMock },
          { provide: getModelToken(StudentProfile.name), useValue: { updateOne: jest.fn().mockResolvedValue({}) } },
          { provide: getModelToken(Enrollment.name), useValue: enrollmentModel },
          { provide: getModelToken(DailyGoal.name), useValue: dailyGoalModel },
          { provide: getModelToken(DictationProgress.name), useValue: dictationProgressModel },
          { provide: getModelToken(TranslationSubmission.name), useValue: translationModel },
          { provide: getModelToken(ExtensionRequest.name), useValue: extensionModel },
          { provide: getConnectionToken(), useValue: connection },
        ],
      }).compile();

      const deadlinesService = module.get<DeadlinesService>(DeadlinesService);
      const res: any = await deadlinesService.processOverdueAssignments({}, undefined, referenceDate);

      // Retranslation goal was satisfied on BOTH 2026-12-18 and 2026-12-19 via submittedDatesVn (0 penalties)
      // Dictation goal was NOT waived by assignment-level extension -> 1 penalty on 2026-12-19!
      expect(res.missedDailyGoalsPenaltiesCount).toBe(1);
      expect(createdPenalties).toHaveLength(1);
      expect(createdPenalties[0].idempotencyKey).toBe(
        `daily_goal:${goalMissedId.toHexString()}:${studentId.toHexString()}:2026-12-19`,
      );

      // Important #5: verify scoped queries
      expect(dailyGoalModel.find).toHaveBeenCalledWith(
        expect.objectContaining({
          endDateVn: { $gte: '2026-12-13' },
        }),
      );
      expect(dictationProgressModel.find).toHaveBeenCalledWith(
        expect.objectContaining({
          studentId: { $in: [studentId] },
        }),
      );
      expect(translationModel.find).toHaveBeenCalledWith(
        expect.objectContaining({
          studentId: { $in: [studentId] },
        }),
      );
    });

    it('Fix #3 & #2 & #3(dates): ignores updatedAt-only grading timestamp, ignores assignment-level waiver in getStudentTodayGoals, and rejects impossible calendar date 2026-02-31', async () => {
      const now = new Date('2026-12-20T05:00:00.000Z'); // todayVn = 2026-12-20
      const { BadRequestException } = await import('@nestjs/common');

      const dailyGoalModel = {
        find: jest.fn().mockReturnValue(
          chain([
            {
              _id: retranslationGoalId,
              courseId: { _id: courseId, title: 'IELTS 6.5' },
              type: DailyGoalType.RETRANSLATION,
              title: 'Retranslation Today',
              examTestId,
              passageId: 'p1',
              dailyTargetCount: 1,
              startDateVn: '2026-12-19',
              endDateVn: '2026-12-25',
              penaltyOnMiss: true,
              status: DailyGoalStatus.ACTIVE,
            },
          ]),
        ),
      };
      const translationModel = {
        find: jest.fn().mockReturnValue(
          chain([
            {
              studentId,
              testId: examTestId,
              passageId: 'p1',
              status: 'reviewed',
              translatedText: 'Submitted yesterday, graded today.',
              submittedAt: new Date('2026-12-19T10:00:00.000Z'),
              submittedDatesVn: ['2026-12-19'],
              // Teacher graded today -> updatedAt is 2026-12-20!
              updatedAt: new Date('2026-12-20T04:00:00.000Z'),
            },
          ]),
        ),
      };
      const extensionModel = {
        exists: jest.fn().mockReturnValue({ session: jest.fn().mockResolvedValue(null) }),
        find: jest.fn().mockReturnValue(
          chain([
            {
              _id: new Types.ObjectId(),
              studentId,
              courseId,
              studentAssignmentId: new Types.ObjectId(),
              targetDateVn: '2026-12-20',
              status: ExtensionRequestStatus.APPROVED,
            },
          ]),
        ),
      };

      const module: TestingModule = await Test.createTestingModule({
        providers: [
          DailyGoalsService,
          { provide: getModelToken(DailyGoal.name), useValue: dailyGoalModel },
          { provide: getModelToken(Course.name), useValue: { find: jest.fn() } },
          { provide: getModelToken(Enrollment.name), useValue: { find: jest.fn().mockReturnValue(chain([{ courseId, studentId, status: EnrollmentStatus.ACTIVE, joinedAt: new Date('2026-12-16T00:00:00Z') }])) } },
          { provide: getModelToken(DictationExercise.name), useValue: { find: jest.fn().mockReturnValue(chain([{ _id: dictationExerciseId }])) } },
          { provide: getModelToken(DictationProgress.name), useValue: { find: jest.fn().mockReturnValue(chain([])) } },
          { provide: getModelToken(ExamTest.name), useValue: { find: jest.fn().mockReturnValue(chain([{ _id: examTestId, parts: [{ _id: 'p1', contentHtml: '<p>One</p>' }] }])) } },
          { provide: getModelToken(TranslationSubmission.name), useValue: translationModel },
          { provide: getModelToken(ExtensionRequest.name), useValue: extensionModel },
        ],
      }).compile();

      const service = module.get<DailyGoalsService>(DailyGoalsService);
      const goals = await service.getStudentTodayGoals(studentActor, now);
      expect(goals[0].progressValue).toBe(0);
      expect(goals[0].completed).toBe(false);
      expect(goals[0].waivedToday).toBe(false);

      await expect(
        service.create(
          {
            courseId: courseId.toHexString(),
            type: DailyGoalType.DICTATION,
            title: 'Invalid Date Goal',
            dictationExerciseId: dictationExerciseId.toHexString(),
            dailyTargetCount: 1,
            startDateVn: '2026-02-31',
            endDateVn: '2026-03-05',
          },
          { _id: teacherId, role: UserRole.TEACHER, roles: [UserRole.TEACHER] } as unknown as UserDocument,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('Fix Round 1 (Critical #1): counts multi-day incremental A->B->C submissions strictly per segment and preserves Day 1 credit across NEEDS_REVISION', () => {
      const completedSub = {
        status: 'submitted',
        translatedText: '[A] Đoạn một.\n\n[B] Đoạn hai.\n\n[C] Đoạn ba.',
        submittedAt: new Date('2026-12-20T05:00:00.000Z'),
        submittedDatesVn: ['2026-12-18', '2026-12-19', '2026-12-20'],
        segments: [
          {
            key: 'A',
            status: 'SUBMITTED',
            submittedAt: new Date('2026-12-18T05:00:00.000Z'),
            submittedDatesVn: ['2026-12-18'],
          },
          {
            key: 'B',
            status: 'SUBMITTED',
            submittedAt: new Date('2026-12-19T05:00:00.000Z'),
            submittedDatesVn: ['2026-12-19'],
          },
          {
            key: 'C',
            status: 'SUBMITTED',
            submittedAt: new Date('2026-12-20T05:00:00.000Z'),
            submittedDatesVn: ['2026-12-20'],
          },
        ],
      };

      expect(countCompletedRetranslationParagraphsOnDate([completedSub], '2026-12-18')).toBe(1);
      expect(countCompletedRetranslationParagraphsOnDate([completedSub], '2026-12-19')).toBe(1);
      expect(countCompletedRetranslationParagraphsOnDate([completedSub], '2026-12-20')).toBe(1);
      expect(countCompletedRetranslationParagraphsOnDate([completedSub], '2026-12-21')).toBe(0);

      // Even after NEEDS_REVISION resets segment statuses to DRAFT while keeping submittedDatesVn, Day 1 credit stays 1!
      const revisedSub = {
        ...completedSub,
        status: 'draft',
        verdict: 'NEEDS_REVISION',
        segments: completedSub.segments.map((s) => ({ ...s, status: 'DRAFT' })),
      };
      expect(countCompletedRetranslationParagraphsOnDate([revisedSub], '2026-12-18')).toBe(1);
      expect(countCompletedRetranslationParagraphsOnDate([revisedSub], '2026-12-19')).toBe(1);
      expect(countCompletedRetranslationParagraphsOnDate([revisedSub], '2026-12-20')).toBe(1);
    });
  });
});

it('caps the final day, counts unique correct sentences and stops once 80% are done', () => {
  const goal = { type: DailyGoalType.DICTATION, untilFinished: true, startDateVn: '2026-12-18', dailyTargetCount: 5 };
  const record = { correctByDate: {
    '2026-12-17': ['old'], '2026-12-18': ['a','b','c','d','e'],
    '2026-12-19': ['e','f','g','h'],
  } };
  expect(goalTarget(goal, { sentenceCount: 10 }, '2026-12-19', record)).toBe(3);
  expect(goalTarget(goal, { sentenceCount: 10 }, '2026-12-20', record)).toBe(0);
  expect(goalTarget({ ...goal, untilFinished: false }, { sentenceCount: 10 }, '2026-12-20', record)).toBe(5);
});
