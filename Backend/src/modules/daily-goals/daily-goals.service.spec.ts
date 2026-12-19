import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken, getConnectionToken } from '@nestjs/mongoose';
import { Types } from 'mongoose';
import { DailyGoalsService } from './daily-goals.service';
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
          chain([{ courseId, studentId, status: EnrollmentStatus.ACTIVE }]),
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
        find: jest.fn().mockReturnValue(chain([])),
      };

      const module: TestingModule = await Test.createTestingModule({
        providers: [
          DailyGoalsService,
          { provide: getModelToken(DailyGoal.name), useValue: dailyGoalModel },
          { provide: getModelToken(Course.name), useValue: { find: jest.fn() } },
          { provide: getModelToken(Enrollment.name), useValue: enrollmentModel },
          { provide: getModelToken(DictationExercise.name), useValue: { findById: jest.fn() } },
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
          chain([{ courseId, studentId, status: EnrollmentStatus.ACTIVE }]),
        ),
      };

      const dictationProgressModel = {
        find: jest.fn().mockReturnValue(chain([])), // 0 sentences completed
      };

      const extensionModel = {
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
  });
});
