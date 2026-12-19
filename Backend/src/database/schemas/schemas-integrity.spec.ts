import { model, Schema, Types } from 'mongoose';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DatabaseModule } from '../database.module';
import { AssignmentSchema } from './assignment.schema';
import { CourseSchema } from './course.schema';
import { DailyGoalSchema } from './daily-goal.schema';
import { MockExamSessionSchema } from './mock-exam-session.schema';
import { MockExamParticipationSchema } from './mock-exam-participation.schema';
import { AuditLogSchema } from './audit-log.schema';
import { SCRIPT_MODEL_DEFINITIONS } from '../scripts/script-models.util';
import { EmailDeliverySchema } from './email-delivery.schema';
import { FeedbackCategory, FeedbackStatus, NotificationType } from './enums';
import { ExamAttemptSchema } from './exam-attempt.schema';
import { ExamTestSchema } from './exam-test.schema';
import { ExtensionRequestSchema } from './extension-request.schema';
import { FeedbackSchema } from './feedback.schema';
import { LessonSchema } from './lesson.schema';
import { NotificationSchema } from './notification.schema';
import { PenaltyTransactionSchema } from './penalty-transaction.schema';
import { StudentProfileSchema } from './student-profile.schema';
import { StudentStudyDailySchema } from './student-study-daily.schema';
import { SubmissionSchema } from './submission.schema';
import { TranslationSubmissionSchema } from './translation-submission.schema';
import { PassageVocabSchema } from './passage-vocab.schema';
import { UserVocabNotebookSchema } from './user-vocab-notebook.schema';
import { UserSchema } from './user.schema';

type IndexEntry = [Record<string, unknown>, Record<string, unknown>];

function findIndex(
  schema: Schema,
  expectedKeys: Record<string, unknown>,
): IndexEntry | undefined {
  const expectedEntries = Object.entries(expectedKeys);
  return (schema.indexes() as IndexEntry[]).find(([keys]) => {
    const actualEntries = Object.entries(keys);
    return (
      actualEntries.length === expectedEntries.length &&
      expectedEntries.every(([k, v], i) => actualEntries[i][0] === k && actualEntries[i][1] === v)
    );
  });
}

describe('MongoDB Schema & Index Integrity', () => {
  describe('TranslationSubmissionSchema', () => {
    it('replaces compound unique sparse indexes with partialFilterExpression unique indexes', () => {
      const indexes = TranslationSubmissionSchema.indexes() as IndexEntry[];
      const compoundUniqueSparse = indexes.filter(
        ([keys, opts]) => Object.keys(keys).length > 1 && opts.unique === true && opts.sparse === true,
      );
      expect(compoundUniqueSparse).toEqual([]);

      const assignmentPassageIdx = findIndex(TranslationSubmissionSchema, {
        studentAssignmentId: 1,
        passageId: 1,
      });
      expect(assignmentPassageIdx).toBeDefined();
      expect(assignmentPassageIdx![1]).toMatchObject({
        unique: true,
        partialFilterExpression: {
          studentAssignmentId: { $type: 'objectId' },
        },
      });
      expect(assignmentPassageIdx![1].sparse).toBeUndefined();

      // MongoDB partialFilterExpression does NOT support { $exists: false } (error code 67)
      for (const [, opts] of indexes) {
        if (opts.partialFilterExpression) {
          expect(JSON.stringify(opts.partialFilterExpression)).not.toContain('"$exists":false');
        }
      }

      const standalonePassageIdx = findIndex(TranslationSubmissionSchema, {
        studentId: 1,
        testId: 1,
        passageId: 1,
      });
      expect(standalonePassageIdx).toBeDefined();
      expect(standalonePassageIdx![1]).toMatchObject({
        unique: true,
        partialFilterExpression: {
          testId: { $type: 'objectId' },
          passageId: { $type: 'string' },
        },
      });
      expect(standalonePassageIdx![1].sparse).toBeUndefined();

      expect(findIndex(TranslationSubmissionSchema, { studentId: 1, status: 1 })).toBeDefined();
      expect(TranslationSubmissionSchema.path('submittedDatesVn')).toBeDefined();
    });
  });

  describe('ExamAttemptSchema', () => {
    it('defines scorePercent (Number), passed (Boolean), and partial unique IN_PROGRESS index', () => {
      const scorePercentPath = ExamAttemptSchema.path('scorePercent');
      expect(scorePercentPath).toBeDefined();
      expect(scorePercentPath.instance).toBe('Number');

      const passedPath = ExamAttemptSchema.path('passed');
      expect(passedPath).toBeDefined();
      expect(passedPath.instance).toBe('Boolean');

      const activeAttemptIdx = findIndex(ExamAttemptSchema, {
        studentId: 1,
        testId: 1,
        mode: 1,
        partId: 1,
      });
      expect(activeAttemptIdx).toBeDefined();
      expect(activeAttemptIdx![1]).toMatchObject({
        unique: true,
        partialFilterExpression: { status: 'IN_PROGRESS' },
      });

      expect(findIndex(ExamAttemptSchema, { studentId: 1, status: 1 })).toBeDefined();
      expect(findIndex(ExamAttemptSchema, { testId: 1, studentId: 1 })).toBeDefined();
      const idempotencyIdx = findIndex(ExamAttemptSchema, { idempotencyKey: 1 });
      expect(idempotencyIdx).toBeDefined();
      expect(idempotencyIdx![1]).toMatchObject({ unique: true, sparse: true });
    });
  });

  describe('AssignmentSchema', () => {
    it('defines optional examTestId referencing ExamTest, makes exerciseId optional when examTestId is present, and scopes idempotencyKey index to assignedBy (DB-03, F-15)', () => {
      const examTestIdPath = AssignmentSchema.path('examTestId');
      expect(examTestIdPath).toBeDefined();
      expect(examTestIdPath.options.ref).toBe('ExamTest');
      expect(examTestIdPath.isRequired).toBeFalsy();

      const exerciseIdPath = AssignmentSchema.path('exerciseId');
      expect(exerciseIdPath).toBeDefined();
      expect(exerciseIdPath.options.ref).toBe('Exercise');

      const TempAssignment = model('TempAssignmentValidationCheck', AssignmentSchema);
      const withExamTestOnly = new TempAssignment({
        courseId: new Types.ObjectId(),
        examTestId: new Types.ObjectId(),
        exerciseVersion: 1,
        assignedBy: new Types.ObjectId(),
        openAt: new Date(),
        deadlineAt: new Date(Date.now() + 3600_000),
      });
      expect(withExamTestOnly.validateSync()).toBeUndefined();

      const withNeither = new TempAssignment({
        courseId: new Types.ObjectId(),
        exerciseVersion: 1,
        assignedBy: new Types.ObjectId(),
        openAt: new Date(),
        deadlineAt: new Date(Date.now() + 3600_000),
      });
      const err = withNeither.validateSync();
      expect(err?.errors?.exerciseId).toBeDefined();

      const scopedIdemIdx = findIndex(AssignmentSchema, { assignedBy: 1, idempotencyKey: 1 });
      expect(scopedIdemIdx).toBeDefined();
      expect(scopedIdemIdx![1]).toMatchObject({ unique: true });
    });
  });

  describe('Redundant single-field prefix index removal', () => {
    it('NotificationSchema drops userId single-field index and preserves covering compound indexes', () => {
      expect(findIndex(NotificationSchema, { userId: 1 })).toBeUndefined();
      expect(NotificationSchema.path('userId').options.index).toBeUndefined();

      expect(findIndex(NotificationSchema, { userId: 1, createdAt: -1 })).toBeDefined();
      expect(findIndex(NotificationSchema, { userId: 1, isRead: 1 })).toBeDefined();
      expect(findIndex(NotificationSchema, { type: 1 })).toBeDefined();
      const idempotencyIdx = findIndex(NotificationSchema, { idempotencyKey: 1 });
      expect(idempotencyIdx).toBeDefined();
      expect(idempotencyIdx![1]).toMatchObject({ unique: true, sparse: true });
    });

    it('ExtensionRequestSchema drops studentAssignmentId/studentId/courseId single-field indexes and preserves compound indexes', () => {
      expect(findIndex(ExtensionRequestSchema, { studentAssignmentId: 1 })).toBeUndefined();
      expect(findIndex(ExtensionRequestSchema, { studentId: 1 })).toBeUndefined();
      expect(findIndex(ExtensionRequestSchema, { courseId: 1 })).toBeUndefined();
      expect(ExtensionRequestSchema.path('studentAssignmentId').options.index).toBeUndefined();
      expect(ExtensionRequestSchema.path('studentId').options.index).toBeUndefined();
      expect(ExtensionRequestSchema.path('courseId').options.index).toBeUndefined();

      expect(findIndex(ExtensionRequestSchema, { studentId: 1, createdAt: 1 })).toBeDefined();
      expect(findIndex(ExtensionRequestSchema, { courseId: 1, status: 1 })).toBeDefined();
      expect(findIndex(ExtensionRequestSchema, { status: 1 })).toBeDefined();
      const pendingIdx = findIndex(ExtensionRequestSchema, { studentAssignmentId: 1, status: 1 });
      expect(pendingIdx).toBeDefined();
      expect(pendingIdx![1]).toMatchObject({
        unique: true,
        partialFilterExpression: {
          status: 'pending',
          studentAssignmentId: { $type: 'objectId' },
        },
        name: 'unique_pending_per_student_assignment',
      });
      expect(ExtensionRequestSchema.path('studentAssignmentId').isRequired).toBeFalsy();
      expect(ExtensionRequestSchema.path('dailyGoalId')).toBeDefined();
      expect(ExtensionRequestSchema.path('batchGroupId')).toBeDefined();
      expect(ExtensionRequestSchema.path('targetDateVn')).toBeDefined();
      expect(ExtensionRequestSchema.path('approvalMode')).toBeDefined();
    });

    it('DailyGoalSchema defines daily_goals collection, valid indexes without compound unique sparse, and is registered in SCRIPT_MODEL_DEFINITIONS (30 collections)', () => {
      expect(DailyGoalSchema.get('collection')).toBe('daily_goals');
      expect(DailyGoalSchema.get('timestamps')).toBe(true);

      const indexes = DailyGoalSchema.indexes() as IndexEntry[];
      const compoundUniqueSparse = indexes.filter(
        ([keys, opts]) => Object.keys(keys).length > 1 && opts.unique === true && opts.sparse === true,
      );
      expect(compoundUniqueSparse).toEqual([]);
      for (const [, opts] of indexes) {
        if (opts.partialFilterExpression) {
          expect(JSON.stringify(opts.partialFilterExpression)).not.toContain('"$exists":false');
        }
      }

      expect(SCRIPT_MODEL_DEFINITIONS.length).toBe(30);
      expect(SCRIPT_MODEL_DEFINITIONS.some((m) => m.collection === 'daily_goals')).toBe(true);
    });

    it('MockExamSessionSchema & MockExamParticipationSchema define valid collections, unique { sessionId: 1, studentId: 1 }, no compound unique sparse, no $exists:false, and ExamAttemptSchema links mockExamSessionId', () => {
      expect(MockExamSessionSchema.get('collection')).toBe('mock_exam_sessions');
      expect(MockExamSessionSchema.get('timestamps')).toBe(true);
      expect(MockExamParticipationSchema.get('collection')).toBe('mock_exam_participations');
      expect(MockExamParticipationSchema.get('timestamps')).toBe(true);

      for (const schema of [MockExamSessionSchema, MockExamParticipationSchema]) {
        const indexes = schema.indexes() as IndexEntry[];
        const compoundUniqueSparse = indexes.filter(
          ([keys, opts]) => Object.keys(keys).length > 1 && opts.unique === true && opts.sparse === true,
        );
        expect(compoundUniqueSparse).toEqual([]);
        for (const [, opts] of indexes) {
          if (opts.partialFilterExpression) {
            expect(JSON.stringify(opts.partialFilterExpression)).not.toContain('"$exists":false');
          }
        }
      }

      const uniqueParticipantIdx = findIndex(MockExamParticipationSchema, {
        sessionId: 1,
        studentId: 1,
      });
      expect(uniqueParticipantIdx).toBeDefined();
      expect(uniqueParticipantIdx![1]).toMatchObject({ unique: true });
      expect(uniqueParticipantIdx![1].sparse).toBeUndefined();

      expect(ExamAttemptSchema.path('mockExamSessionId')).toBeDefined();
      expect(ExamAttemptSchema.path('mockExamSessionId').options.ref).toBe('MockExamSession');
      expect(findIndex(ExamAttemptSchema, { mockExamSessionId: 1, studentId: 1 })).toBeDefined();

      expect(SCRIPT_MODEL_DEFINITIONS.some((m) => m.collection === 'mock_exam_sessions')).toBe(true);
      expect(SCRIPT_MODEL_DEFINITIONS.some((m) => m.collection === 'mock_exam_participations')).toBe(true);
    });

    it('PenaltyTransactionSchema drops studentId single-field index and preserves covering compound index', () => {
      expect(findIndex(PenaltyTransactionSchema, { studentId: 1 })).toBeUndefined();
      expect(PenaltyTransactionSchema.path('studentId').options.index).toBeUndefined();

      expect(findIndex(PenaltyTransactionSchema, { studentId: 1, createdAt: -1 })).toBeDefined();
      expect(findIndex(PenaltyTransactionSchema, { studentAssignmentId: 1 })).toBeDefined();
      expect(findIndex(PenaltyTransactionSchema, { isReversed: 1 })).toBeDefined();
      const idempotencyIdx = findIndex(PenaltyTransactionSchema, { idempotencyKey: 1 });
      expect(idempotencyIdx).toBeDefined();
      expect(idempotencyIdx![1]).toMatchObject({ unique: true });
      const reversedIdx = findIndex(PenaltyTransactionSchema, { reversedTransactionId: 1 });
      expect(reversedIdx).toBeDefined();
      expect(reversedIdx![1]).toMatchObject({ unique: true, sparse: true });
    });

    it('AuditLogSchema drops action/entityType single-field indexes and preserves covering compound indexes', () => {
      expect(findIndex(AuditLogSchema, { action: 1 })).toBeUndefined();
      expect(findIndex(AuditLogSchema, { entityType: 1 })).toBeUndefined();
      expect(AuditLogSchema.path('action').options.index).toBeUndefined();
      expect(AuditLogSchema.path('entityType').options.index).toBeUndefined();

      expect(findIndex(AuditLogSchema, { actorId: 1, createdAt: -1 })).toBeDefined();
      expect(findIndex(AuditLogSchema, { entityType: 1, entityId: 1, createdAt: -1 })).toBeDefined();
      expect(findIndex(AuditLogSchema, { action: 1, createdAt: -1 })).toBeDefined();
    });

    it('EmailDeliverySchema drops status single-field index and preserves covering compound index', () => {
      expect(findIndex(EmailDeliverySchema, { status: 1 })).toBeUndefined();
      expect(EmailDeliverySchema.path('status').options.index).toBeUndefined();

      expect(findIndex(EmailDeliverySchema, { status: 1, createdAt: -1 })).toBeDefined();
      const idempotencyIdx = findIndex(EmailDeliverySchema, { idempotencyKey: 1 });
      expect(idempotencyIdx).toBeDefined();
      expect(idempotencyIdx![1]).toMatchObject({ unique: true });
    });

    it('PassageVocabSchema and UserVocabNotebookSchema enforce MongoDB-valid unique deduplication and drop redundant single-field prefix indexes (DB-03)', () => {
      expect(PassageVocabSchema.path('passageId').options.index).toBeUndefined();
      expect(PassageVocabSchema.path('testId').options.index).toBeUndefined();
      expect(UserVocabNotebookSchema.path('userId').options.index).toBeUndefined();

      const passageUniqueIdx = findIndex(PassageVocabSchema, {
        passageId: 1,
        normalizedWord: 1,
      });
      expect(passageUniqueIdx).toBeDefined();
      expect(passageUniqueIdx![1]).toMatchObject({ unique: true });

      const userPassageIdx = findIndex(UserVocabNotebookSchema, {
        userId: 1,
        passageId: 1,
        normalizedWord: 1,
      });
      expect(userPassageIdx).toBeDefined();
      expect(userPassageIdx![1]).toMatchObject({ unique: true });
      expect(userPassageIdx![1].sparse).toBeUndefined();
      expect(userPassageIdx![1].partialFilterExpression).toBeUndefined();

      // Must NOT use unsupported $exists: false partialFilterExpression (MongoDB error 67)
      const userStandaloneIdx = findIndex(UserVocabNotebookSchema, {
        userId: 1,
        normalizedWord: 1,
      });
      expect(userStandaloneIdx).toBeUndefined();
    });
  });

  describe('Phase 12 Enums', () => {
    it('defines FeedbackCategory, FeedbackStatus, and NotificationType.ASSIGNMENT_SCHEDULE_REMINDER', () => {
      expect(FeedbackCategory).toEqual({
        CONTENT: 'CONTENT',
        SYSTEM_BUG: 'SYSTEM_BUG',
        TEACHING: 'TEACHING',
        FEATURE_REQUEST: 'FEATURE_REQUEST',
        OTHER: 'OTHER',
      });

      expect(FeedbackStatus).toEqual({
        NEW: 'NEW',
        REVIEWED: 'REVIEWED',
        RESOLVED: 'RESOLVED',
      });

      expect(NotificationType.ASSIGNMENT_SCHEDULE_REMINDER).toBe(
        'assignment_schedule_reminder',
      );
    });
  });

  describe('FeedbackSchema', () => {
    it('defines feedback fields, indexes, and enforces absolute DB-layer anonymity', () => {
      expect(FeedbackSchema.get('collection')).toBe('feedbacks');
      expect(FeedbackSchema.get('timestamps')).toBe(true);

      const categoryPath = FeedbackSchema.path('category');
      expect(categoryPath).toBeDefined();
      expect(categoryPath.instance).toBe('String');
      expect(categoryPath.isRequired).toBe(true);
      expect(categoryPath.options.enum).toEqual(Object.values(FeedbackCategory));

      const ratingPath = FeedbackSchema.path('rating');
      expect(ratingPath).toBeDefined();
      expect(ratingPath.instance).toBe('Number');
      expect(ratingPath.options.min).toBe(1);
      expect(ratingPath.options.max).toBe(5);

      const contentPath = FeedbackSchema.path('content');
      expect(contentPath).toBeDefined();
      expect(contentPath.instance).toBe('String');
      expect(contentPath.isRequired).toBe(true);
      expect(contentPath.options.trim).toBe(true);

      const statusPath = FeedbackSchema.path('status');
      expect(statusPath).toBeDefined();
      expect(statusPath.instance).toBe('String');
      expect(statusPath.options.enum).toEqual(Object.values(FeedbackStatus));
      expect(statusPath.options.default).toBe(FeedbackStatus.NEW);

      const adminNotePath = FeedbackSchema.path('adminNote');
      expect(adminNotePath).toBeDefined();
      expect(adminNotePath.instance).toBe('String');
      expect(adminNotePath.options.trim).toBe(true);

      const reviewedByPath = FeedbackSchema.path('reviewedBy');
      expect(reviewedByPath).toBeDefined();
      expect(reviewedByPath.options.ref).toBe('User');
      expect(reviewedByPath.isRequired).toBeFalsy();

      const reviewedAtPath = FeedbackSchema.path('reviewedAt');
      expect(reviewedAtPath).toBeDefined();
      expect(reviewedAtPath.instance).toBe('Date');

      expect(findIndex(FeedbackSchema, { status: 1, createdAt: -1 })).toBeDefined();
      expect(findIndex(FeedbackSchema, { category: 1, createdAt: -1 })).toBeDefined();

      // Absolute anonymity: PII / identity paths must NOT exist on FeedbackSchema
      for (const forbiddenField of [
        'studentId',
        'email',
        'fullName',
        'ipAddress',
        'userAgent',
      ]) {
        expect(FeedbackSchema.path(forbiddenField)).toBeUndefined();
      }
    });
  });

  describe('StudentStudyDailySchema', () => {
    it('defines daily study fields and unique/lookup indexes', () => {
      expect(StudentStudyDailySchema.get('collection')).toBe('student_study_daily');
      expect(StudentStudyDailySchema.get('timestamps')).toBe(true);

      const studentIdPath = StudentStudyDailySchema.path('studentId');
      expect(studentIdPath).toBeDefined();
      expect(studentIdPath.options.ref).toBe('User');
      expect(studentIdPath.isRequired).toBe(true);

      const dateVnPath = StudentStudyDailySchema.path('dateVn');
      expect(dateVnPath).toBeDefined();
      expect(dateVnPath.instance).toBe('String');
      expect(dateVnPath.isRequired).toBe(true);

      const studySecondsPath = StudentStudyDailySchema.path('studySeconds');
      expect(studySecondsPath).toBeDefined();
      expect(studySecondsPath.instance).toBe('Number');
      expect(studySecondsPath.isRequired).toBe(true);
      expect(studySecondsPath.options.default).toBe(0);
      expect(studySecondsPath.options.min).toBe(0);

      const heartbeatCountPath = StudentStudyDailySchema.path('heartbeatCount');
      expect(heartbeatCountPath).toBeDefined();
      expect(heartbeatCountPath.instance).toBe('Number');
      expect(heartbeatCountPath.options.default).toBe(0);
      expect(heartbeatCountPath.options.min).toBe(0);

      const lastHeartbeatAtPath = StudentStudyDailySchema.path('lastHeartbeatAt');
      expect(lastHeartbeatAtPath).toBeDefined();
      expect(lastHeartbeatAtPath.instance).toBe('Date');
      expect(lastHeartbeatAtPath.isRequired).toBe(true);

      const studentDateIdx = findIndex(StudentStudyDailySchema, {
        studentId: 1,
        dateVn: 1,
      });
      expect(studentDateIdx).toBeDefined();
      expect(studentDateIdx![1]).toMatchObject({ unique: true });

      expect(findIndex(StudentStudyDailySchema, { dateVn: 1 })).toBeDefined();
    });
  });

  describe('StudentProfileSchema', () => {
    it('defines totalStudySeconds (Number, default 0) and lastStudyHeartbeatAt (Date)', () => {
      const totalStudySecondsPath = StudentProfileSchema.path('totalStudySeconds');
      expect(totalStudySecondsPath).toBeDefined();
      expect(totalStudySecondsPath.instance).toBe('Number');
      expect(totalStudySecondsPath.options.default).toBe(0);
      expect(totalStudySecondsPath.options.min).toBe(0);

      const lastStudyHeartbeatAtPath = StudentProfileSchema.path(
        'lastStudyHeartbeatAt',
      );
      expect(lastStudyHeartbeatAtPath).toBeDefined();
      expect(lastStudyHeartbeatAtPath.instance).toBe('Date');
    });
  });

  describe('UserSchema', () => {
    it('defines mustChangePassword (Boolean, default false)', () => {
      const mustChangePasswordPath = UserSchema.path('mustChangePassword');
      expect(mustChangePasswordPath).toBeDefined();
      expect(mustChangePasswordPath.instance).toBe('Boolean');
      expect(mustChangePasswordPath.options.default).toBe(false);
    });
  });

  describe('High-Impact Compound & Partial Indexes (Sprint 0 Remediation)', () => {
    it('defines ExamTestSchema index on parts._id', () => {
      expect(findIndex(ExamTestSchema, { 'parts._id': 1 })).toBeDefined();
    });

    it('defines SubmissionSchema indexes on examAttemptId and (assignmentId, submittedAt: -1)', () => {
      expect(findIndex(SubmissionSchema, { examAttemptId: 1 })).toBeDefined();
      expect(findIndex(SubmissionSchema, { assignmentId: 1, submittedAt: -1 })).toBeDefined();
    });

    it('defines TranslationSubmissionSchema indexes on (assignmentId, submittedAt: -1) and (testId, status, submittedAt: -1)', () => {
      expect(
        findIndex(TranslationSubmissionSchema, { assignmentId: 1, submittedAt: -1 }),
      ).toBeDefined();
      expect(
        findIndex(TranslationSubmissionSchema, { testId: 1, status: 1, submittedAt: -1 }),
      ).toBeDefined();
    });

    it('defines LessonSchema partial unique index on (courseId, scheduleSlotKey)', () => {
      const slotIdx = findIndex(LessonSchema, { courseId: 1, scheduleSlotKey: 1 });
      expect(slotIdx).toBeDefined();
      expect(slotIdx![1]).toMatchObject({
        unique: true,
        partialFilterExpression: { scheduleSlotKey: { $type: 'string' } },
        name: 'unique_course_schedule_slot_key',
      });
    });
  });

  describe('DatabaseModule.onApplicationBootstrap', () => {
    it('runs non-destructive createIndexes() in production without crashing on per-model index conflict or calling syncIndexes', async () => {
      const syncIndexesA = jest.fn();
      const syncIndexesB = jest.fn();
      const modelA = {
        modelName: 'User',
        createIndexes: jest.fn().mockResolvedValue(undefined),
        syncIndexes: syncIndexesA,
      };
      const modelB = {
        modelName: 'Lesson',
        createIndexes: jest.fn().mockRejectedValue(new Error('IndexOptionsConflict')),
        syncIndexes: syncIndexesB,
      };

      const mockConnection = { models: { User: modelA, Lesson: modelB } } as any;
      const mockConfig = {
        get: jest.fn((key: string) => (key === 'nodeEnv' ? 'production' : undefined)),
      } as unknown as ConfigService;

      const dbModule = new DatabaseModule(mockConnection, mockConfig);
      const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      try {
        await expect(dbModule.onApplicationBootstrap()).resolves.toBeUndefined();
        expect(warnSpy).toHaveBeenCalled();
      } finally {
        warnSpy.mockRestore();
      }

      expect(modelA.createIndexes).toHaveBeenCalledTimes(1);
      expect(modelB.createIndexes).toHaveBeenCalledTimes(1);
      expect(syncIndexesA).not.toHaveBeenCalled();
      expect(syncIndexesB).not.toHaveBeenCalled();
    });

    it('skips index creation safely when nodeEnv is test or connection lacks models', async () => {
      const createIndexes = jest.fn();
      const mockConnection = { models: { User: { modelName: 'User', createIndexes } } } as any;
      const testConfig = {
        get: jest.fn((key: string) => (key === 'nodeEnv' ? 'test' : undefined)),
      } as unknown as ConfigService;

      const dbModule = new DatabaseModule(mockConnection, testConfig);
      await expect(dbModule.onApplicationBootstrap()).resolves.toBeUndefined();
      expect(createIndexes).not.toHaveBeenCalled();
    });

    it('enforces 0.5 IELTS band increments on StudentProfileSchema and CourseSchema (DB-03)', () => {
      const TempStudentProfile = model('TempStudentProfileBandCheck', StudentProfileSchema);
      const badProfile = new TempStudentProfile({
        userId: new Types.ObjectId(),
        entryBand: 5.3,
        currentBand: 6.3,
        targetBand: 7.5,
      });
      expect(badProfile.validateSync()?.errors?.entryBand).toBeDefined();
      expect(badProfile.validateSync()?.errors?.currentBand).toBeDefined();

      const goodProfile = new TempStudentProfile({
        userId: new Types.ObjectId(),
        entryBand: 5.5,
        currentBand: 6.5,
        targetBand: 7.5,
      });
      expect(goodProfile.validateSync()).toBeUndefined();

      const TempCourse = model('TempCourseBandCheck', CourseSchema);
      const badCourse = new TempCourse({
        code: 'C-01',
        title: 'Course 1',
        startBand: 5.0,
        targetBand: 6.7,
        type: 'group',
        teacherId: new Types.ObjectId(),
        createdBy: new Types.ObjectId(),
      });
      expect(badCourse.validateSync()?.errors?.targetBand).toBeDefined();
    });
  });
});
