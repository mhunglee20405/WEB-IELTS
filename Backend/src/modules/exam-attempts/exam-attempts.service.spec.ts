import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken, getConnectionToken } from '@nestjs/mongoose';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { ExamAttemptsService } from './exam-attempts.service';
import { gradeQuestion } from 'src/common/utils/exam-grading.util';
import { ExamAttempt } from 'src/database/schemas/exam-attempt.schema';
import { ExamTest } from 'src/database/schemas/exam-test.schema';
import { Assignment } from 'src/database/schemas/assignment.schema';
import { StudentAssignment } from 'src/database/schemas/student-assignment.schema';
import { Submission } from 'src/database/schemas/submission.schema';
import { Course } from 'src/database/schemas/course.schema';
import { Enrollment } from 'src/database/schemas/enrollment.schema';
import { UserDocument } from 'src/database/schemas/user.schema';
import {
  ExamSkill,
  ExamMode,
  ExamTestStatus,
  AttemptStatus,
  PartType,
  ExamQuestionType,
  StudentAssignmentStatus,
  EnrollmentStatus,
  UserRole,
  UserStatus,
} from 'src/database/schemas/enums';

describe('ExamAttemptsService', () => {
  let service: ExamAttemptsService;
  let examAttemptModel: any;
  let examTestModel: any;
  let assignmentModel: any;
  let studentAssignmentModel: any;
  let submissionModel: any;
  let courseModel: any;
  let enrollmentModel: any;
  let connection: any;

  const studentId = new Types.ObjectId();
  const otherStudentId = new Types.ObjectId();
  const teacherOwnerId = new Types.ObjectId();
  const otherTeacherId = new Types.ObjectId();
  const testId = new Types.ObjectId();
  const part1Id = new Types.ObjectId();
  const part2Id = new Types.ObjectId();

  const student = {
    _id: studentId,
    role: UserRole.STUDENT,
    status: UserStatus.ACTIVE,
  } as unknown as UserDocument;

  const otherStudent = {
    _id: otherStudentId,
    role: UserRole.STUDENT,
    status: UserStatus.ACTIVE,
  } as unknown as UserDocument;

  const teacherOwner = {
    _id: teacherOwnerId,
    role: UserRole.TEACHER,
    status: UserStatus.ACTIVE,
  } as unknown as UserDocument;

  const otherTeacher = {
    _id: otherTeacherId,
    role: UserRole.TEACHER,
    status: UserStatus.ACTIVE,
  } as unknown as UserDocument;

  const sampleTestDoc = {
    _id: testId,
    title: 'Sample Test',
    skill: ExamSkill.READING,
    status: ExamTestStatus.PUBLISHED,
    allowedModes: [ExamMode.PART, ExamMode.FULL],
    passScore: 70,
    version: 1,
    fullDurationSeconds: 3600,
    createdBy: teacherOwnerId,
    parts: [
      {
        _id: part1Id,
        ordinal: 1,
        type: PartType.PASSAGE,
        title: 'Passage 1',
        durationSeconds: 1200,
        questionGroups: [
          {
            _id: new Types.ObjectId(),
            type: ExamQuestionType.TRUE_FALSE_NOT_GIVEN,
            questions: [
              { number: 1, prompt: 'Q1', points: 1, grading: { acceptedKeys: ['TRUE'] } },
              { number: 2, prompt: 'Q2', points: 1, grading: { acceptedKeys: ['FALSE'] } },
              { number: 3, prompt: 'Q3', points: 1, grading: { acceptedKeys: ['NOT GIVEN'] } },
              { number: 4, prompt: 'Q4', points: 1, grading: { acceptedKeys: ['TRUE'] } },
              { number: 5, prompt: 'Q5', points: 1, grading: { acceptedKeys: ['FALSE'] } },
              { number: 6, prompt: 'Q6', points: 1, grading: { acceptedKeys: ['TRUE'] } },
              { number: 7, prompt: 'Q7', points: 1, grading: { acceptedKeys: ['TRUE'] } },
              { number: 8, prompt: 'Q8', points: 1, grading: { acceptedKeys: ['FALSE'] } },
              { number: 9, prompt: 'Q9', points: 1, grading: { acceptedKeys: ['TRUE'] } },
              { number: 10, prompt: 'Q10', points: 1, grading: { acceptedKeys: ['TRUE'] } },
            ],
          },
        ],
      },
    ],
    toObject: () => sampleTestDoc,
  };

  beforeEach(async () => {
    function mockDoc(obj: any) {
      const id = obj._id || new Types.ObjectId();
      return {
        ...obj,
        _id: id,
        save: jest.fn().mockImplementation(function (this: any) {
          return Promise.resolve(this);
        }),
        toObject: jest.fn().mockReturnValue({ ...obj, _id: id }),
      };
    }

    examAttemptModel = jest.fn().mockImplementation((dto) => mockDoc(dto));
    examAttemptModel.findById = jest.fn();
    examAttemptModel.findOne = jest.fn();
    examAttemptModel.findOneAndUpdate = jest.fn().mockImplementation((filter: any, update: any) => ({
      exec: jest.fn().mockImplementation(async () => {
        const setFields = update?.$set || {};
        const incFields = update?.$inc || {};
        return mockDoc({
          _id: filter?._id || new Types.ObjectId(),
          studentId,
          testId,
          skill: ExamSkill.READING,
          mode: ExamMode.PART,
          partId: part1Id.toHexString(),
          scopeQuestionIds: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'],
          startedAt: new Date(Date.now() - 10000),
          ...setFields,
          answersRevision:
            typeof filter?.answersRevision === 'number' && typeof incFields?.answersRevision === 'number'
              ? filter.answersRevision + incFields.answersRevision
              : setFields.answersRevision ?? 0,
        });
      }),
    }));
    examAttemptModel.find = jest.fn();
    examAttemptModel.countDocuments = jest.fn();

    examTestModel = {
      findById: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue(sampleTestDoc),
      }),
    };

    assignmentModel = {
      findById: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      }),
    };

    studentAssignmentModel = {
      findById: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      }),
      findOne: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      }),
    };

    submissionModel = jest.fn().mockImplementation((dto) => mockDoc(dto));
    submissionModel.countDocuments = jest.fn().mockResolvedValue(0);
    submissionModel.findOne = jest.fn().mockReturnValue({
      exec: jest.fn().mockResolvedValue(null),
    });

    courseModel = {
      findById: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      }),
      find: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue([]),
      }),
    };

    enrollmentModel = {
      findOne: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      }),
    };

    connection = {
      startSession: jest.fn().mockResolvedValue({
        withTransaction: jest.fn().mockImplementation(async (cb: any) => cb()),
        endSession: jest.fn().mockResolvedValue(true),
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ExamAttemptsService,
        { provide: getModelToken(ExamAttempt.name), useValue: examAttemptModel },
        { provide: getModelToken(ExamTest.name), useValue: examTestModel },
        { provide: getModelToken(Assignment.name), useValue: assignmentModel },
        { provide: getModelToken(StudentAssignment.name), useValue: studentAssignmentModel },
        { provide: getModelToken(Submission.name), useValue: submissionModel },
        { provide: getModelToken(Course.name), useValue: courseModel },
        { provide: getModelToken(Enrollment.name), useValue: enrollmentModel },
        { provide: getConnectionToken(), useValue: connection },
      ],
    }).compile();

    service = module.get<ExamAttemptsService>(ExamAttemptsService);
  });

  describe('createAttempt', () => {
    it('creates a PART attempt when valid partId is provided', async () => {
      examAttemptModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });

      const res = await service.createAttempt(
        {
          testId: testId.toHexString(),
          mode: ExamMode.PART,
          partId: part1Id.toHexString(),
        },
        student,
      );

      expect(res).toBeDefined();
      expect(res.mode).toBe(ExamMode.PART);
      expect(res.partId).toBe(part1Id.toHexString());
      expect(res.scopeQuestionIds).toHaveLength(10);
    });

    it('rejects PART attempt without partId with 400', async () => {
      await expect(
        service.createAttempt(
          {
            testId: testId.toHexString(),
            mode: ExamMode.PART,
          },
          student,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects FULL attempt with partId with 400', async () => {
      await expect(
        service.createAttempt(
          {
            testId: testId.toHexString(),
            mode: ExamMode.FULL,
            partId: part1Id.toHexString(),
          },
          student,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('throws 409 Conflict if student already has active IN_PROGRESS attempt', async () => {
      examAttemptModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: new Types.ObjectId(),
          status: AttemptStatus.IN_PROGRESS,
          expiresAt: new Date(Date.now() + 600000),
        }),
      });

      await expect(
        service.createAttempt(
          {
            testId: testId.toHexString(),
            mode: ExamMode.PART,
            partId: part1Id.toHexString(),
          },
          student,
        ),
      ).rejects.toThrow(ConflictException);
    });

    it('scopes idempotencyKey lookup by studentId and does not return another student attempt', async () => {
      examAttemptModel.findOne.mockImplementation((filter: any) => ({
        exec: jest.fn().mockResolvedValue(
          filter.studentId === otherStudentId
            ? {
                _id: new Types.ObjectId(),
                studentId: otherStudentId,
                testId,
                mode: ExamMode.PART,
                partId: part1Id.toHexString(),
                status: AttemptStatus.IN_PROGRESS,
                startedAt: new Date(),
                expiresAt: new Date(Date.now() + 600000),
                scopeQuestionIds: ['1'],
                savedAnswers: new Map(),
              }
            : null,
        ),
      }));

      const res = await service.createAttempt(
        {
          testId: testId.toHexString(),
          mode: ExamMode.PART,
          partId: part1Id.toHexString(),
          idempotencyKey: 'shared-idem-key',
        },
        student,
      );

      expect(examAttemptModel.findOne).toHaveBeenCalledWith({
        idempotencyKey: 'shared-idem-key',
        studentId: student._id,
      });
      expect(res).toBeDefined();
    });

    it('handles MongoDB E11000 on concurrent createAttempt without throwing 500', async () => {
      const existingAttemptDoc = {
        _id: new Types.ObjectId(),
        studentId,
        testId,
        exerciseVersion: 1,
        skill: ExamSkill.READING,
        mode: ExamMode.PART,
        partId: part1Id.toHexString(),
        status: AttemptStatus.IN_PROGRESS,
        startedAt: new Date(),
        expiresAt: new Date(Date.now() + 600000),
        scopeQuestionIds: ['1'],
        savedAnswers: new Map(),
      };

      // Initial checks see null, save hits 11000, recovery finds existing active attempt
      examAttemptModel.findOne
        .mockReturnValueOnce({ exec: jest.fn().mockResolvedValue(null) })
        .mockReturnValueOnce({ exec: jest.fn().mockResolvedValue(existingAttemptDoc) });

      examAttemptModel.mockImplementationOnce((dto: any) => ({
        ...dto,
        save: jest.fn().mockRejectedValue({ code: 11000 }),
      }));

      const res = await service.createAttempt(
        {
          testId: testId.toHexString(),
          mode: ExamMode.PART,
          partId: part1Id.toHexString(),
        },
        student,
      );

      expect(res.attemptId).toBe(existingAttemptDoc._id.toHexString());
    });

    it('resumes only the same homework when the test and part are already active', async () => {
      const assignmentId = new Types.ObjectId();
      const saId = new Types.ObjectId();
      studentAssignmentModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: saId, assignmentId, studentId, attemptsCount: 0,
          status: StudentAssignmentStatus.IN_PROGRESS,
        }),
      });
      assignmentModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: assignmentId, examTestId: testId, status: 'published',
          requiredScope: ExamMode.PART, requiredPartId: part1Id.toHexString(),
          openAt: new Date(Date.now() - 3600000),
          deadlineAt: new Date(Date.now() + 3600000),
        }),
      });
      const dto = {
        testId: testId.toHexString(), studentAssignmentId: saId.toHexString(),
        mode: ExamMode.PART, partId: part1Id.toHexString(),
      };
      const active = {
        ...dto, _id: new Types.ObjectId(), studentId, testId, studentAssignmentId: saId,
        skill: ExamSkill.READING, status: AttemptStatus.IN_PROGRESS,
        startedAt: new Date(), expiresAt: new Date(Date.now() + 600000),
        scopeQuestionIds: ['1'], savedAnswers: new Map(),
      };
      examAttemptModel.findOne.mockReturnValue({ exec: jest.fn().mockResolvedValue(active) });
      const resumed = await service.createAttempt(dto, student);
      expect(resumed.attemptId).toBe(active._id.toHexString());
      active.studentAssignmentId = new Types.ObjectId();
      await expect(service.createAttempt(dto, student)).rejects.toThrow(ConflictException);
    });

    it('rejects createAttempt when assignment allowRetake is false and sa.attemptsCount >= 1', async () => {
      const assignmentId = new Types.ObjectId();
      const saId = new Types.ObjectId();

      studentAssignmentModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: saId,
          assignmentId,
          studentId,
          attemptsCount: 1,
          status: StudentAssignmentStatus.SUBMITTED,
        }),
      });
      assignmentModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: assignmentId,
          exerciseId: testId,
          status: 'published',
          allowRetake: false,
          openAt: new Date(Date.now() - 3600000),
          deadlineAt: new Date(Date.now() + 3600000),
        }),
      });

      await expect(
        service.createAttempt(
          {
            testId: testId.toHexString(),
            studentAssignmentId: saId.toHexString(),
            mode: ExamMode.PART,
            partId: part1Id.toHexString(),
          },
          student,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects createAttempt when sa.attemptsCount >= maxAttempts', async () => {
      const assignmentId = new Types.ObjectId();
      const saId = new Types.ObjectId();

      studentAssignmentModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: saId,
          assignmentId,
          studentId,
          attemptsCount: 2,
          status: StudentAssignmentStatus.SUBMITTED,
        }),
      });
      assignmentModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: assignmentId,
          exerciseId: testId,
          status: 'published',
          allowRetake: true,
          maxAttempts: 2,
          openAt: new Date(Date.now() - 3600000),
          deadlineAt: new Date(Date.now() + 3600000),
        }),
      });

      await expect(
        service.createAttempt(
          {
            testId: testId.toHexString(),
            studentAssignmentId: saId.toHexString(),
            mode: ExamMode.PART,
            partId: part1Id.toHexString(),
          },
          student,
        ),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('saveAnswers & optimistic concurrency', () => {
    it('saves answers and increments answersRevision', async () => {
      const attemptDoc = {
        _id: new Types.ObjectId(),
        studentId,
        status: AttemptStatus.IN_PROGRESS,
        answersRevision: 2,
        scopeQuestionIds: ['1', '2', '3'],
        savedAnswers: new Map([['1', 'TRUE']]),
        expiresAt: new Date(Date.now() + 600000),
        save: jest.fn().mockImplementation(function (this: any) {
          return Promise.resolve(this);
        }),
      };
      examAttemptModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(attemptDoc),
      });

      const res = await service.saveAnswers(
        attemptDoc._id.toHexString(),
        {
          baseRevision: 2,
          answers: [{ questionId: '2', value: 'FALSE' }],
        },
        student,
      );

      expect(res.answersRevision).toBe(3);
      expect(res.savedQuestionIds).toContain('2');
    });

    it('throws 409 Conflict if baseRevision does not match current answersRevision', async () => {
      const attemptDoc = {
        _id: new Types.ObjectId(),
        studentId,
        status: AttemptStatus.IN_PROGRESS,
        answersRevision: 5,
        scopeQuestionIds: ['1'],
        savedAnswers: new Map(),
      };
      examAttemptModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(attemptDoc),
      });

      await expect(
        service.saveAnswers(
          attemptDoc._id.toHexString(),
          {
            baseRevision: 4, // stale revision
            answers: [{ questionId: '1', value: 'TRUE' }],
          },
          student,
        ),
      ).rejects.toThrow(ConflictException);
    });

    it('uses atomic findOneAndUpdate and throws ConflictException when concurrent update returns null', async () => {
      const attemptDoc = {
        _id: new Types.ObjectId(),
        studentId,
        status: AttemptStatus.IN_PROGRESS,
        answersRevision: 2,
        scopeQuestionIds: ['1', '2'],
        savedAnswers: new Map(),
        expiresAt: new Date(Date.now() + 600000),
      };
      examAttemptModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(attemptDoc),
      });
      examAttemptModel.findOneAndUpdate.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });

      await expect(
        service.saveAnswers(
          attemptDoc._id.toHexString(),
          {
            baseRevision: 2,
            answers: [{ questionId: '1', value: 'TRUE' }],
          },
          student,
        ),
      ).rejects.toThrow(ConflictException);

      expect(examAttemptModel.findOneAndUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          _id: attemptDoc._id,
          status: AttemptStatus.IN_PROGRESS,
          answersRevision: 2,
        }),
        expect.objectContaining({
          $inc: { answersRevision: 1 },
        }),
        { new: true },
      );
    });

    it('auto-submits full submission and StudentAssignment when saveAnswers sees expiresAt <= now', async () => {
      const assignmentId = new Types.ObjectId();
      const saId = new Types.ObjectId();
      const saDoc = {
        _id: saId,
        assignmentId,
        studentId,
        attemptsCount: 0,
        bestScore: 0,
        isTargetAchieved: false,
        status: StudentAssignmentStatus.IN_PROGRESS,
        save: jest.fn().mockResolvedValue(true),
      };
      const attemptDoc = {
        _id: new Types.ObjectId(),
        studentId,
        testId,
        assignmentId,
        studentAssignmentId: saId,
        exerciseVersion: 1,
        skill: ExamSkill.READING,
        mode: ExamMode.PART,
        partId: part1Id.toHexString(),
        status: AttemptStatus.IN_PROGRESS,
        answersRevision: 1,
        scopeQuestionIds: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'],
        savedAnswers: new Map([
          ['1', 'TRUE'],
          ['2', 'FALSE'],
          ['3', 'NOT GIVEN'],
          ['4', 'TRUE'],
          ['5', 'FALSE'],
          ['6', 'TRUE'],
          ['7', 'TRUE'],
        ]),
        expiresAt: new Date(Date.now() - 1000), // expired 1s ago (without +10s grace)
      };

      examAttemptModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(attemptDoc),
      });
      studentAssignmentModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(saDoc),
      });
      assignmentModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({ _id: assignmentId, status: 'published', targetScorePercent: 70 }),
      });

      const createdSubs: any[] = [];
      submissionModel.mockImplementation((dto: any) => {
        const doc = { ...dto, _id: new Types.ObjectId(), save: jest.fn().mockResolvedValue(dto) };
        createdSubs.push(doc);
        return doc;
      });

      await expect(
        service.saveAnswers(
          attemptDoc._id.toHexString(),
          {
            baseRevision: 1,
            answers: [{ questionId: '8', value: 'FALSE' }],
          },
          student,
        ),
      ).rejects.toThrow(BadRequestException);

      expect(examAttemptModel.findOneAndUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ _id: attemptDoc._id, status: AttemptStatus.IN_PROGRESS }),
        expect.objectContaining({
          $set: expect.objectContaining({
            status: AttemptStatus.AUTO_SUBMITTED,
            scorePercent: 70,
            passed: true,
          }),
        }),
        expect.anything(),
      );
      expect(createdSubs).toHaveLength(1);
      expect(createdSubs[0].scorePercent).toBe(70);
      expect(saDoc.attemptsCount).toBe(1);
      expect(saDoc.status).toBe(StudentAssignmentStatus.PASSED);
    });
  });

  describe('submitAttempt & 70% PASS Threshold', () => {
    it.each([undefined, new Date(Date.now() + 3600_000)])('refuses timer requests before expiry (%s)', async expiresAt => {
      const attempt = {
        _id: new Types.ObjectId(), studentId, testId, status: AttemptStatus.IN_PROGRESS, expiresAt,
      };
      examAttemptModel.findById.mockReturnValue({ exec: jest.fn().mockResolvedValue(attempt) });
      await expect(service.expireAttempt(String(attempt._id), student))
        .rejects.toMatchObject({ response: { code: 'ATTEMPT_STILL_ACTIVE' } });
      expect(examAttemptModel.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('checks server time down to the final millisecond and preserves the original trigger on retry', async () => {
      jest.useFakeTimers();
      try {
        jest.setSystemTime(1999);
        const attempt = {
          _id: new Types.ObjectId(), studentId, testId,
          skill: ExamSkill.READING, mode: ExamMode.PART, partId: String(part1Id),
          status: AttemptStatus.IN_PROGRESS, startedAt: new Date(1000), expiresAt: new Date(2000),
          scopeQuestionIds: ['1', '2'], savedAnswers: new Map([['1', 'TRUE']]),
        };
        examAttemptModel.findById.mockReturnValue({ exec: jest.fn().mockResolvedValue(attempt) });
        const id = String(attempt._id);
        await expect(service.expireAttempt(id, student)).rejects.toMatchObject({ status: 409 });
        jest.setSystemTime(2000);
        await expect(service.expireAttempt(id, student)).resolves.toMatchObject({ correctCount: 1 });
        expect(attempt).toMatchObject({ status: AttemptStatus.AUTO_SUBMITTED, submissionTrigger: 'TIMER' });
        await service.expireAttempt(id, student);
        await service.submitAttempt(id, { answers: { 2: 'FALSE' } }, student);
        expect(examAttemptModel.findOneAndUpdate).toHaveBeenCalledTimes(1);
      } finally {
        jest.useRealTimers();
      }
    });

    it('grades 6 correct out of 10 (60%): FAILED, does not unlock translation', async () => {
      const attemptDoc = {
        _id: new Types.ObjectId(),
        studentId,
        testId,
        skill: ExamSkill.READING,
        mode: ExamMode.PART,
        partId: part1Id.toHexString(),
        status: AttemptStatus.IN_PROGRESS,
        scopeQuestionIds: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'],
        savedAnswers: new Map([
          ['1', 'TRUE'], // 1
          ['2', 'FALSE'], // 2
          ['3', 'NOT GIVEN'], // 3
          ['4', 'TRUE'], // 4
          ['5', 'FALSE'], // 5
          ['6', 'TRUE'], // 6 (60%)
          ['7', 'WRONG'],
          ['8', 'WRONG'],
          ['9', 'WRONG'],
          ['10', 'WRONG'],
        ]),
        save: jest.fn().mockImplementation(function (this: any) {
          return Promise.resolve(this);
        }),
      };
      examAttemptModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(attemptDoc),
      });

      const res = await service.submitAttempt(attemptDoc._id.toHexString(), {}, student);
      expect(res.correctCount).toBe(6);
      expect(attemptDoc).toMatchObject({ submissionTrigger: 'MANUAL' });
      expect(res.scorePercent).toBe(60);
      expect(res.passed).toBe(false);
      expect(res.answerReviewAvailable).toBe(false);
      expect(res.translation.available).toBe(false);
      expect(res.translation.unlockedPassageIds).toHaveLength(0);
    });

    it('grades 7 correct out of 10 (70%): PASSED, unlocks translation for that passage', async () => {
      const attemptDoc = {
        _id: new Types.ObjectId(),
        studentId,
        testId,
        skill: ExamSkill.READING,
        mode: ExamMode.PART,
        partId: part1Id.toHexString(),
        status: AttemptStatus.IN_PROGRESS,
        scopeQuestionIds: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'],
        savedAnswers: new Map([
          ['1', 'TRUE'], // 1
          ['2', 'FALSE'], // 2
          ['3', 'NOT GIVEN'], // 3
          ['4', 'TRUE'], // 4
          ['5', 'FALSE'], // 5
          ['6', 'TRUE'], // 6
          ['7', 'TRUE'], // 7 (70% exact)
          ['8', 'WRONG'],
          ['9', 'WRONG'],
          ['10', 'WRONG'],
        ]),
        save: jest.fn().mockImplementation(function (this: any) {
          return Promise.resolve(this);
        }),
      };
      examAttemptModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(attemptDoc),
      });

      const res = await service.submitAttempt(attemptDoc._id.toHexString(), {}, student);
      expect(res.correctCount).toBe(7);
      expect(res.scorePercent).toBe(70);
      expect(res.passed).toBe(true);
      expect(res.answerReviewAvailable).toBe(true);
      expect(res.translation.available).toBe(true);
      expect(res.translation.unlockedPassageIds).toEqual([part1Id.toHexString()]);
    });

    it('rejects an old tab submitting an earlier answer revision', async () => {
      const attempt = { _id: new Types.ObjectId(), studentId, testId, answersRevision: 2,
        status: AttemptStatus.IN_PROGRESS, savedAnswers: new Map([['1', 'correct']]) };
      examAttemptModel.findById.mockReturnValue({ exec: async () => attempt });
      examTestModel.findById.mockReturnValue({ exec: async () => ({ _id: testId }) });
      await expect(service.submitAttempt(attempt._id.toHexString(),
        { expectedRevision: 1, answers: { '1': 'old' } }, student)).rejects.toThrow(ConflictException);
      expect(examAttemptModel.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('rejects reads, saves and submissions for a dropped mock exam participant', async () => {
      const attempt = { _id: new Types.ObjectId(), studentId, testId,
        status: AttemptStatus.IN_PROGRESS, mockExamSessionId: new Types.ObjectId() };
      examAttemptModel.findById.mockReturnValue({ exec: async () => attempt });
      examTestModel.findById.mockReturnValue({ exec: async () => ({ _id: testId }) });
      (service as any).mockExamSessionModel = { findById: () => ({ exec: async () => ({ courseId: new Types.ObjectId() }) }) };
      const id = attempt._id.toHexString();
      await expect(service.getAttempt(id, student)).rejects.toThrow(ForbiddenException);
      await expect(service.saveAnswers(id, { baseRevision: 0, answers: { '1': 'a' } }, student)).rejects.toThrow(ForbiddenException);
      await expect(service.submitAttempt(id, {}, student)).rejects.toThrow(ForbiddenException);
      expect(examAttemptModel.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('merges answers and flaggedQuestionIds passed in submit dto before grading', async () => {
      const attemptDoc = {
        answersRevision: 5,
        _id: new Types.ObjectId(),
        studentId,
        testId,
        skill: ExamSkill.READING,
        mode: ExamMode.PART,
        partId: part1Id.toHexString(),
        status: AttemptStatus.IN_PROGRESS,
        scopeQuestionIds: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'],
        savedAnswers: new Map([
          ['1', 'WRONG'],
          ['2', 'WRONG'],
        ]),
        flaggedQuestionIds: [] as string[],
        save: jest.fn().mockImplementation(function (this: any) {
          return Promise.resolve(this);
        }),
      };
      examAttemptModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(attemptDoc),
      });

      const res = await service.submitAttempt(
        attemptDoc._id.toHexString(),
        {
          expectedRevision: 5,
          answers: {
            '1': 'TRUE',
            '2': 'FALSE',
            '3': 'NOT GIVEN',
            '4': 'TRUE',
            '5': 'FALSE',
            '6': 'TRUE',
            '7': 'TRUE',
          },
          flaggedQuestionIds: ['1', '7'],
        },
        student,
      );
      expect(res.correctCount).toBe(7);
      expect(res.scorePercent).toBe(70);
      expect(res.passed).toBe(true);
      expect(attemptDoc.flaggedQuestionIds).toEqual(['1', '7']);
      expect(attemptDoc.savedAnswers.get('1')).toBe('TRUE');
    });

    it('rejects EXPIRED attempts with BadRequestException', async () => {
      const attemptDoc = {
        _id: new Types.ObjectId(),
        studentId,
        testId,
        status: AttemptStatus.EXPIRED,
        scopeQuestionIds: ['1'],
        savedAnswers: new Map(),
      };
      examAttemptModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(attemptDoc),
      });

      await expect(
        service.submitAttempt(attemptDoc._id.toHexString(), {}, student),
      ).rejects.toThrow(BadRequestException);
    });

    it('marks AUTO_SUBMITTED and ignores dto.answers when now > attempt.expiresAt', async () => {
      const attemptDoc = {
        _id: new Types.ObjectId(),
        studentId,
        testId,
        skill: ExamSkill.READING,
        mode: ExamMode.PART,
        partId: part1Id.toHexString(),
        status: AttemptStatus.IN_PROGRESS,
        startedAt: new Date(1000),
        expiresAt: new Date(2000),
        scopeQuestionIds: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'],
        savedAnswers: new Map([['1', 'TRUE']]),
      };
      examAttemptModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(attemptDoc),
      });

      examAttemptModel.findOneAndUpdate.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({ ...attemptDoc, status: AttemptStatus.AUTO_SUBMITTED, submittedAt: new Date(6000) }),
      });
      const res = await service.submitAttempt(
        attemptDoc._id.toHexString(),
        {
          answers: {
            '2': 'FALSE',
            '3': 'NOT GIVEN',
            '4': 'TRUE',
            '5': 'FALSE',
            '6': 'TRUE',
            '7': 'TRUE',
            '8': 'FALSE',
          },
        },
        student,
      );

      expect(res.timeSpentSeconds).toBe(1);
      // Only the previously saved '1' is graded -> 1/10 = 10%
      expect(res.correctCount).toBe(1);
      expect(res.scorePercent).toBe(10);
      expect(examAttemptModel.findOneAndUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ _id: attemptDoc._id, status: AttemptStatus.IN_PROGRESS }),
        expect.objectContaining({
          $set: expect.objectContaining({
            status: AttemptStatus.AUTO_SUBMITTED,
            scorePercent: 10,
            passed: false,
          }),
        }),
        expect.objectContaining({ new: true }),
      );
    });

    it('prevents duplicate Submission on concurrent submitAttempt race when findOneAndUpdate returns null', async () => {
      const saId = new Types.ObjectId();
      const existingSubId = new Types.ObjectId();
      const attemptId = new Types.ObjectId();
      const assignmentId = new Types.ObjectId();
      assignmentModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({ _id: assignmentId, status: 'published' }),
      });
      studentAssignmentModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({ _id: saId, assignmentId, studentId }),
      });
      const inProgressDoc = {
        _id: attemptId,
        studentId,
        testId,
        studentAssignmentId: saId,
        skill: ExamSkill.READING,
        mode: ExamMode.PART,
        partId: part1Id.toHexString(),
        status: AttemptStatus.IN_PROGRESS,
        scopeQuestionIds: ['1', '2'],
        savedAnswers: new Map([['1', 'TRUE']]),
      };
      const finalizedDoc = {
        ...inProgressDoc,
        status: AttemptStatus.SUBMITTED,
        scorePercent: 50,
        passed: false,
        submittedAt: new Date(),
      };

      examAttemptModel.findById
        .mockReturnValueOnce({ exec: jest.fn().mockResolvedValue(inProgressDoc) })
        .mockReturnValueOnce({ exec: jest.fn().mockResolvedValue(finalizedDoc) });

      examAttemptModel.findOneAndUpdate.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });
      submissionModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue({ _id: existingSubId }),
      });

      const createdSubs: any[] = [];
      submissionModel.mockImplementation((dto: any) => {
        createdSubs.push(dto);
        return { ...dto, save: jest.fn() };
      });

      const res = await service.submitAttempt(attemptId.toHexString(), {}, student);

      expect(connection.startSession).toHaveBeenCalled();
      expect(createdSubs).toHaveLength(0);
      expect(res.submissionId).toBe(existingSubId.toHexString());
      expect(res.scorePercent).toBe(50);
    });

    it('evaluates pass against assignment.targetScorePercent (85%), persists scorePercent/passed, and never regresses isTargetAchieved on failed retake', async () => {
      const assignmentId = new Types.ObjectId();
      const saId = new Types.ObjectId();
      const saDoc = {
        _id: saId,
        assignmentId,
        studentId,
        attemptsCount: 1,
        bestScore: 90,
        isTargetAchieved: true,
        status: StudentAssignmentStatus.PASSED,
        passedAt: new Date(Date.now() - 86400000),
        save: jest.fn().mockResolvedValue(true),
      };

      assignmentModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: assignmentId,
          status: 'published',
          targetScorePercent: 85,
        }),
      });
      studentAssignmentModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(saDoc),
      });

      // Attempt 1: 7/10 = 70% (< 85% targetScorePercent -> failed)
      const attempt1Doc = {
        _id: new Types.ObjectId(),
        studentId,
        testId,
        assignmentId,
        studentAssignmentId: saId,
        exerciseVersion: 1,
        skill: ExamSkill.READING,
        mode: ExamMode.PART,
        partId: part1Id.toHexString(),
        status: AttemptStatus.IN_PROGRESS,
        scopeQuestionIds: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'],
        savedAnswers: new Map([
          ['1', 'TRUE'],
          ['2', 'FALSE'],
          ['3', 'NOT GIVEN'],
          ['4', 'TRUE'],
          ['5', 'FALSE'],
          ['6', 'TRUE'],
          ['7', 'TRUE'],
        ]),
      };

      // Pretend student had NOT achieved target before for Attempt 1
      const saFirst = {
        ...saDoc,
        attemptsCount: 0,
        bestScore: 0,
        isTargetAchieved: false,
        status: StudentAssignmentStatus.IN_PROGRESS,
        passedAt: undefined,
        save: jest.fn().mockResolvedValue(true),
      };
      const firstProgress = { exec: jest.fn().mockResolvedValue(saFirst) };
      studentAssignmentModel.findById.mockReturnValueOnce(firstProgress).mockReturnValueOnce(firstProgress);
      examAttemptModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue(attempt1Doc),
      });

      const res1 = await service.submitAttempt(attempt1Doc._id.toHexString(), {}, student);
      expect(res1.scorePercent).toBe(70);
      expect(res1.passed).toBe(false);
      expect(res1.passThresholdPercent).toBe(85);
      expect(saFirst.isTargetAchieved).toBe(false);
      expect(saFirst.status).toBe(StudentAssignmentStatus.SUBMITTED);
      expect(examAttemptModel.findOneAndUpdate).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          $set: expect.objectContaining({
            scorePercent: 70,
            passed: false,
          }),
        }),
        expect.anything(),
      );

      // Attempt 2 (retake after previously passing): scores 50% -> must NOT regress isTargetAchieved/PASSED
      const attempt2Doc = {
        ...attempt1Doc,
        _id: new Types.ObjectId(),
        status: AttemptStatus.IN_PROGRESS,
        submittedAt: undefined,
        scorePercent: undefined,
        passed: undefined,
        savedAnswers: new Map([
          ['1', 'TRUE'],
          ['2', 'FALSE'],
          ['3', 'NOT GIVEN'],
          ['4', 'TRUE'],
          ['5', 'FALSE'],
        ]),
      };
      studentAssignmentModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue(saDoc),
      });
      examAttemptModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue(attempt2Doc),
      });

      const res2 = await service.submitAttempt(attempt2Doc._id.toHexString(), {}, student);
      expect(res2.scorePercent).toBe(50);
      expect(res2.passed).toBe(false);
      expect(saDoc.isTargetAchieved).toBe(true);
      expect(saDoc.status).toBe(StudentAssignmentStatus.PASSED);
      expect(saDoc.bestScore).toBe(90);
    });

    it('serializes null student answers as empty string instead of "null" in Submission', async () => {
      const assignmentId = new Types.ObjectId();
      const saId = new Types.ObjectId();
      const saDoc = {
        _id: saId,
        assignmentId,
        studentId,
        attemptsCount: 0,
        bestScore: 0,
        isTargetAchieved: false,
        status: StudentAssignmentStatus.IN_PROGRESS,
        save: jest.fn().mockResolvedValue(true),
      };
      const attemptDoc = {
        _id: new Types.ObjectId(),
        studentId,
        testId,
        assignmentId,
        studentAssignmentId: saId,
        exerciseVersion: 1,
        skill: ExamSkill.READING,
        mode: ExamMode.PART,
        partId: part1Id.toHexString(),
        status: AttemptStatus.IN_PROGRESS,
        scopeQuestionIds: ['1', '2'],
        savedAnswers: new Map<string, any>([
          ['1', null],
          ['2', ['FALSE']],
        ]),
      };

      examAttemptModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(attemptDoc),
      });
      studentAssignmentModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(saDoc),
      });
      assignmentModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({ _id: assignmentId, status: 'published', targetScorePercent: 70 }),
      });

      const createdSubs: any[] = [];
      submissionModel.mockImplementation((dto: any) => {
        const doc = { ...dto, _id: new Types.ObjectId(), save: jest.fn().mockResolvedValue(dto) };
        createdSubs.push(doc);
        return doc;
      });

      await service.submitAttempt(attemptDoc._id.toHexString(), {}, student);

      expect(createdSubs).toHaveLength(1);
      expect(createdSubs[0].answers[0].value).toBe('');
      expect(createdSubs[0].answers[1].value).toBe('["FALSE"]');
    });
  });

  describe('getResult, getAttempt, and getReview (cheating oracle & teacher ownership)', () => {
    it('getResult throws BadRequestException while attempt is IN_PROGRESS', async () => {
      const attemptDoc = {
        _id: new Types.ObjectId(),
        studentId,
        testId,
        skill: ExamSkill.READING,
        mode: ExamMode.PART,
        partId: part1Id.toHexString(),
        status: AttemptStatus.IN_PROGRESS,
        scopeQuestionIds: ['1', '2'],
        savedAnswers: new Map([['1', 'TRUE']]),
      };
      examAttemptModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(attemptDoc),
      });

      await expect(service.getResult(attemptDoc._id.toHexString(), student)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('blocks unrelated teacher from getAttempt, getResult, and getReview with ForbiddenException', async () => {
      const attemptDoc = {
        _id: new Types.ObjectId(),
        studentId,
        testId,
        skill: ExamSkill.READING,
        mode: ExamMode.PART,
        partId: part1Id.toHexString(),
        status: AttemptStatus.SUBMITTED,
        scopeQuestionIds: ['1'],
        savedAnswers: new Map([['1', 'TRUE']]),
        startedAt: new Date(Date.now() - 60000),
        expiresAt: new Date(Date.now() + 60000),
      };
      examAttemptModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(attemptDoc),
      });

      await expect(service.getAttempt(attemptDoc._id.toHexString(), otherTeacher)).rejects.toThrow(
        ForbiddenException,
      );
      await expect(service.getResult(attemptDoc._id.toHexString(), otherTeacher)).rejects.toThrow(
        ForbiddenException,
      );
      await expect(service.getReview(attemptDoc._id.toHexString(), otherTeacher)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('allows owning teacher or teacher with active enrollment for student', async () => {
      const attemptDoc = {
        _id: new Types.ObjectId(),
        studentId,
        testId,
        skill: ExamSkill.READING,
        mode: ExamMode.PART,
        partId: part1Id.toHexString(),
        status: AttemptStatus.SUBMITTED,
        scopeQuestionIds: ['1'],
        savedAnswers: new Map([['1', 'TRUE']]),
        startedAt: new Date(Date.now() - 60000),
        expiresAt: new Date(Date.now() + 60000),
      };
      examAttemptModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(attemptDoc),
      });

      // Owning teacher (sampleTestDoc.createdBy === teacherOwnerId)
      const ownedRes = await service.getResult(attemptDoc._id.toHexString(), teacherOwner);
      expect(ownedRes.scorePercent).toBe(100);

      // Non-creator teacher who has active enrollment for the student
      const sharedCourseId = new Types.ObjectId();
      courseModel.find.mockReturnValue({
        exec: jest.fn().mockResolvedValue([{ _id: sharedCourseId, teacherId: otherTeacherId }]),
      });
      enrollmentModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          courseId: sharedCourseId,
          studentId,
          status: EnrollmentStatus.ACTIVE,
        }),
      });

      const enrolledTeacherReview = await service.getReview(attemptDoc._id.toHexString(), otherTeacher);
      expect(enrolledTeacherReview.scorePercent).toBe(100);
    });

    it('allows teacher who owns the Course of attempt.assignmentId', async () => {
      const assignmentId = new Types.ObjectId();
      const courseId = new Types.ObjectId();
      const attemptDoc = {
        _id: new Types.ObjectId(),
        studentId,
        testId,
        assignmentId,
        skill: ExamSkill.READING,
        mode: ExamMode.PART,
        partId: part1Id.toHexString(),
        status: AttemptStatus.SUBMITTED,
        scopeQuestionIds: ['1'],
        savedAnswers: new Map([['1', 'TRUE']]),
        startedAt: new Date(Date.now() - 60000),
        expiresAt: new Date(Date.now() + 60000),
      };
      examAttemptModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(attemptDoc),
      });
      assignmentModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({ _id: assignmentId, courseId }),
      });
      courseModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({ _id: courseId, teacherId: otherTeacherId }),
      });

      const attemptRes = await service.getAttempt(attemptDoc._id.toHexString(), otherTeacher);
      expect(attemptRes.attemptId).toBe(attemptDoc._id.toHexString());
    });
  });

  describe('submitAttempt unfinalized AUTO_SUBMITTED & idempotency', () => {
    it('returns idempotently ONLY when AUTO_SUBMITTED already has finalized Submission, and finalizes if Submission is missing', async () => {
      const assignmentId = new Types.ObjectId();
      const saId = new Types.ObjectId();
      const subId = new Types.ObjectId();
      const saDoc = {
        _id: saId,
        assignmentId,
        studentId,
        attemptsCount: 0,
        bestScore: 0,
        isTargetAchieved: false,
        status: StudentAssignmentStatus.IN_PROGRESS,
        save: jest.fn().mockResolvedValue(true),
      };
      const unfinalizedAutoDoc = {
        _id: new Types.ObjectId(),
        studentId,
        testId,
        assignmentId,
        studentAssignmentId: saId,
        exerciseVersion: 1,
        skill: ExamSkill.READING,
        mode: ExamMode.PART,
        partId: part1Id.toHexString(),
        status: AttemptStatus.AUTO_SUBMITTED,
        scopeQuestionIds: ['1', '2'],
        savedAnswers: new Map([['1', 'TRUE'], ['2', 'FALSE']]),
      };

      examAttemptModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(unfinalizedAutoDoc),
      });
      studentAssignmentModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(saDoc),
      });
      submissionModel.findOne.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue(null),
      });

      const createdSubs: any[] = [];
      submissionModel.mockImplementation((dto: any) => {
        const doc = { ...dto, _id: subId, save: jest.fn().mockResolvedValue(dto) };
        createdSubs.push(doc);
        return doc;
      });

      // Unfinalized AUTO_SUBMITTED (no Submission, no submittedAt): finalizes once ignoring late dto.answers
      const res1 = await service.submitAttempt(
        unfinalizedAutoDoc._id.toHexString(),
        { answers: { '1': 'WRONG' } },
        student,
      );
      expect(createdSubs).toHaveLength(1);
      expect(res1.scorePercent).toBe(100);
      expect(saDoc.attemptsCount).toBe(1);

      // Finalized AUTO_SUBMITTED (Submission exists): returns idempotently without creating another Submission
      submissionModel.findOne.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({ _id: subId }),
      });
      const res2 = await service.submitAttempt(
        unfinalizedAutoDoc._id.toHexString(),
        {},
        student,
      );
      expect(createdSubs).toHaveLength(1);
      expect(res2.submissionId).toBe(subId.toHexString());
    });
  });

  describe('findAllForStudent', () => {
    it('returns persisted scorePercent and passed instead of null', async () => {
      const attemptId = new Types.ObjectId();
      const attemptDocs = [
        {
          _id: attemptId,
          testId: { _id: testId, title: 'Sample Test' },
          skill: ExamSkill.READING,
          mode: ExamMode.PART,
          partId: part1Id.toHexString(),
          status: AttemptStatus.SUBMITTED,
          scorePercent: 80,
          passed: true,
          startedAt: new Date(Date.now() - 120000),
          submittedAt: new Date(),
          expiresAt: new Date('2026-12-06T00:00:00.000Z'),
        },
      ];
      const chain = {
        sort: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        limit: jest.fn().mockReturnThis(),
        populate: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue(attemptDocs),
      };
      examAttemptModel.find.mockReturnValue(chain);
      examAttemptModel.countDocuments.mockReturnValue({
        exec: jest.fn().mockResolvedValue(1),
      });

      const res = await service.findAllForStudent(student, {});
      expect(res.items[0].scorePercent).toBe(80);
      expect(res.items[0].passed).toBe(true);
      expect((res.items[0] as any).expiresAt).toBe('2026-12-06T00:00:00.000Z');
    });
  });

  describe('getReview', () => {
    it('blocks student with 403 ANSWER_LOCKED when attempt score < passScore, while allowing owning teacher', async () => {
      const attemptDoc = {
        _id: new Types.ObjectId(),
        studentId,
        testId,
        skill: ExamSkill.READING,
        mode: ExamMode.PART,
        partId: part1Id.toHexString(),
        status: AttemptStatus.SUBMITTED,
        scopeQuestionIds: ['1', '2'],
        savedAnswers: new Map([
          ['1', 'WRONG'],
          ['2', 'WRONG'],
        ]),
      };
      examAttemptModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(attemptDoc),
      });

      await expect(
        service.getReview(attemptDoc._id.toHexString(), student),
      ).rejects.toMatchObject({
        response: expect.objectContaining({
          code: 'ANSWER_LOCKED',
        }),
      });

      const teacherReview = await service.getReview(attemptDoc._id.toHexString(), teacherOwner);
      expect(teacherReview.items).toBeDefined();
      expect(teacherReview.answerReviewAvailable).toBe(true);
    });

    it('throws 403 if attempt is still IN_PROGRESS', async () => {
      const attemptDoc = {
        _id: new Types.ObjectId(),
        studentId,
        testId,
        skill: ExamSkill.READING,
        mode: ExamMode.PART,
        partId: part1Id.toHexString(),
        status: AttemptStatus.IN_PROGRESS,
        scopeQuestionIds: ['1', '2'],
      };
      examAttemptModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(attemptDoc),
      });

      await expect(service.getReview(attemptDoc._id.toHexString(), student)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('returns options and teacher explanation for VOCABULARY and GRAMMAR quizzes', async () => {
      const quizTestId = new Types.ObjectId();
      const quizPartId = new Types.ObjectId();
      const quizTestDoc = {
        _id: quizTestId,
        title: 'Grammar Quiz 01',
        skill: ExamSkill.GRAMMAR,
        status: ExamTestStatus.PUBLISHED,
        passScore: 70,
        createdBy: teacherOwnerId,
        parts: [
          {
            _id: quizPartId,
            ordinal: 1,
            type: PartType.QUIZ,
            title: 'Grammar Quiz',
            questionGroups: [
              {
                _id: new Types.ObjectId(),
                type: ExamQuestionType.MULTIPLE_CHOICE_SINGLE,
                questions: [
                  {
                    number: 1,
                    prompt: 'Despite ________ hard, he failed.',
                    type: ExamQuestionType.MULTIPLE_CHOICE_SINGLE,
                    points: 1,
                    options: [
                      { key: 'A', text: 'working' },
                      { key: 'B', text: 'worked' },
                    ],
                    grading: { acceptedKeys: ['A'] },
                    explanation: 'Despite + V-ing.',
                  },
                ],
              },
            ],
          },
        ],
      };

      examTestModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(quizTestDoc),
      });

      const attemptDoc = {
        _id: new Types.ObjectId(),
        studentId,
        testId: quizTestId,
        skill: ExamSkill.GRAMMAR,
        mode: ExamMode.FULL,
        status: AttemptStatus.SUBMITTED,
        scopeQuestionIds: ['1'],
        savedAnswers: new Map([['1', 'A']]),
      };
      examAttemptModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(attemptDoc),
      });

      const review = await service.getReview(attemptDoc._id.toHexString(), student);
      expect(review.items).toHaveLength(1);
      expect(review.items[0].isCorrect).toBe(true);
      expect(review.items[0].explanation).toBe('Despite + V-ing.');
      expect(review.items[0].options).toHaveLength(2);
      expect((review.questions[0] as any).questionNumber).toBe(1);
      expect((review.questions[0] as any).questionType).toBe(
        ExamQuestionType.MULTIPLE_CHOICE_SINGLE,
      );
      expect((review.questions[0] as any).acceptedAnswers).toEqual(['A']);
      expect((review.questions[0] as any).partNumber).toBe(1);
    });
  });

  describe('CRIT-02 homework spoofing, MED-01 falsy 0/false grading & maxSelections/diagramImageUrl', () => {
    it('blocks createAttempt when assignmentId is passed without StudentAssignment, enrollment is DROPPED, or testId mismatches assignment', async () => {
      const assignmentId = new Types.ObjectId();
      const saId = new Types.ObjectId();
      const courseId = new Types.ObjectId();
      const easyTestId = new Types.ObjectId();

      // 1. assignmentId passed without StudentAssignment -> 403
      assignmentModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: assignmentId,
          courseId,
          status: 'published',
          examTestId: testId,
        }),
      });
      studentAssignmentModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });

      await expect(
        service.createAttempt(
          {
            assignmentId: assignmentId.toHexString(),
            mode: ExamMode.PART,
            partId: part1Id.toHexString(),
          },
          student,
        ),
      ).rejects.toThrow(new ForbiddenException('You are not assigned to this homework'));

      // 2. DROPPED enrollment -> 403
      studentAssignmentModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: saId,
          assignmentId,
          studentId,
          status: StudentAssignmentStatus.NOT_STARTED,
        }),
      });
      enrollmentModel.findOne.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({
          courseId,
          studentId,
          status: EnrollmentStatus.DROPPED,
        }),
      });

      await expect(
        service.createAttempt(
          {
            studentAssignmentId: saId.toHexString(),
            mode: ExamMode.PART,
            partId: part1Id.toHexString(),
          },
          student,
        ),
      ).rejects.toThrow(ForbiddenException);

      // 3. Mismatched testId -> 400 MISMATCHED_ASSIGNMENT_TEST
      enrollmentModel.findOne.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({
          courseId,
          studentId,
          status: EnrollmentStatus.ACTIVE,
        }),
      });

      await expect(
        service.createAttempt(
          {
            testId: easyTestId.toHexString(),
            studentAssignmentId: saId.toHexString(),
            mode: ExamMode.PART,
            partId: part1Id.toHexString(),
          },
          student,
        ),
      ).rejects.toMatchObject({
        response: expect.objectContaining({
          code: 'MISMATCHED_ASSIGNMENT_TEST',
        }),
      });
    });

    it('grades numeric 0 and boolean false answers accurately in gradeQuestion', () => {
      expect(
        gradeQuestion(ExamQuestionType.SHORT_ANSWER, 0, { acceptedKeys: ['0'] }, 1),
      ).toEqual({ isCorrect: true, awardedPoints: 1 });
      expect(
        gradeQuestion(ExamQuestionType.TRUE_FALSE_NOT_GIVEN, false, { acceptedKeys: ['FALSE'] }, 1),
      ).toEqual({ isCorrect: true, awardedPoints: 1 });
    });

    it('exposes computed maxSelections and diagramImageUrl in attempt student parts', async () => {
      const multiTestId = new Types.ObjectId();
      const multiPartId = new Types.ObjectId();
      examTestModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: multiTestId,
          title: 'Listening Map & Multi MCQ',
          skill: ExamSkill.LISTENING,
          status: ExamTestStatus.PUBLISHED,
          allowedModes: [ExamMode.PART, ExamMode.FULL],
          version: 1,
          parts: [
            {
              _id: multiPartId,
              ordinal: 1,
              type: PartType.SECTION,
              title: 'Section 1',
              audioPlaybackUrl: '/audio/s1.wav',
              questionGroups: [
                {
                  _id: new Types.ObjectId(),
                  type: ExamQuestionType.MULTIPLE_CHOICE_MULTIPLE,
                  diagramImageUrl: '/api/v1/media/images/stream/map.png',
                  questions: [
                    {
                      number: 1,
                      prompt: 'Choose THREE letters',
                      type: ExamQuestionType.MULTIPLE_CHOICE_MULTIPLE,
                      points: 1,
                      options: [
                        { key: 'A', text: 'A' },
                        { key: 'B', text: 'B' },
                        { key: 'C', text: 'C' },
                        { key: 'D', text: 'D' },
                      ],
                      grading: { acceptedKeys: ['A', 'B', 'C'] },
                    },
                  ],
                },
              ],
            },
          ],
        }),
      });
      examAttemptModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });

      const created = await service.createAttempt(
        {
          testId: multiTestId.toHexString(),
          mode: ExamMode.PART,
          partId: multiPartId.toHexString(),
        },
        student,
      );

      const grp = created.parts[0].questionGroups[0];
      expect(grp.diagramImageUrl).toBe('/api/v1/media/images/stream/map.png');
      expect(grp.questions[0].maxSelections).toBe(3);
    });

    it('blocks standalone startAttempt on active scheduled/strict assignment, scopes PART getReview, supports durationSeconds===0, applies selectedQuestionGroupIds/customQuestionGroups, and decorates ExamAttemptsController write routes with @Roles(STUDENT) (DOM-02, DOM-03, F-10, F-22)', async () => {
      const { ExamAttemptsController } = await import('./exam-attempts.controller');
      const { ROLES_KEY } = await import('src/common/decorators/roles.decorator');
      expect(Reflect.getMetadata(ROLES_KEY, ExamAttemptsController.prototype.createAttempt)).toEqual([
        UserRole.STUDENT,
      ]);
      expect(Reflect.getMetadata(ROLES_KEY, ExamAttemptsController.prototype.saveAnswers)).toEqual([
        UserRole.STUDENT,
      ]);
      expect(Reflect.getMetadata(ROLES_KEY, ExamAttemptsController.prototype.submitAttempt)).toEqual([
        UserRole.STUDENT,
      ]);

      // 1. Standalone startAttempt blocked by active scheduled/strict assignment
      const strictAsgId = new Types.ObjectId();
      assignmentModel.find = jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue([
          {
            _id: strictAsgId,
            examTestId: testId,
            status: 'scheduled',
            openAt: new Date(Date.now() + 3600_000),
          },
        ]),
      });
      studentAssignmentModel.find = jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue([
          {
            _id: new Types.ObjectId(),
            studentId,
            assignmentId: strictAsgId,
            status: StudentAssignmentStatus.NOT_STARTED,
          },
        ]),
      });

      await expect(
        service.createAttempt({ testId: testId.toHexString(), mode: ExamMode.FULL }, student),
      ).rejects.toMatchObject({
        response: expect.objectContaining({ code: 'EXAM_LOCKED_BY_ACTIVE_ASSIGNMENT' }),
      });

      // Reset standalone lock mocks
      assignmentModel.find.mockReturnValue({ exec: jest.fn().mockResolvedValue([]) });
      studentAssignmentModel.find.mockReturnValue({ exec: jest.fn().mockResolvedValue([]) });

      // 2. PART getReview filters parts to [selectedPart] and exposes referenceParagraph & blankLabel only in review
      const twoPartTestId = new Types.ObjectId();
      const p1Id = new Types.ObjectId();
      const p2Id = new Types.ObjectId();
      const g1Id = new Types.ObjectId();
      const g2Id = new Types.ObjectId();
      const twoPartTest: any = {
        _id: twoPartTestId,
        title: 'Two Part Test',
        skill: ExamSkill.READING,
        status: ExamTestStatus.PUBLISHED,
        allowedModes: [ExamMode.PART, ExamMode.FULL],
        passScore: 70,
        version: 1,
        parts: [
          {
            _id: p1Id,
            ordinal: 1,
            type: PartType.PASSAGE,
            title: 'Part 1',
            durationSeconds: 0,
            contentHtml: '<p>Part 1 HTML</p>',
            questionGroups: [
              {
                _id: g1Id,
                type: ExamQuestionType.SHORT_ANSWER,
                order: 1,
                questions: [
                  {
                    number: 1,
                    prompt: 'Q1',
                    type: ExamQuestionType.SHORT_ANSWER,
                    points: 1,
                    blankLabel: '(1)',
                    referenceParagraph: 'Para A',
                    grading: { acceptedKeys: ['alpha'] },
                  },
                ],
              },
              {
                _id: g2Id,
                type: ExamQuestionType.SHORT_ANSWER,
                order: 2,
                questions: [
                  {
                    number: 2,
                    prompt: 'Q2',
                    type: ExamQuestionType.SHORT_ANSWER,
                    points: 1,
                    grading: { acceptedKeys: ['beta'] },
                  },
                ],
              },
            ],
          },
          {
            _id: p2Id,
            ordinal: 2,
            type: PartType.PASSAGE,
            title: 'Part 2 Secret',
            contentHtml: '<p>Part 2 Secret HTML</p>',
            questionGroups: [],
          },
        ],
      };

      examTestModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(twoPartTest),
      });
      examAttemptModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });

      // Untimed PART attempt (selectedPart.durationSeconds === 0) + selectedQuestionGroupIds
      const scopedAsgId = new Types.ObjectId();
      const scopedSaId = new Types.ObjectId();
      studentAssignmentModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: scopedSaId,
          studentId,
          assignmentId: scopedAsgId,
          status: StudentAssignmentStatus.NOT_STARTED,
          attemptsCount: 0,
        }),
      });
      assignmentModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: scopedAsgId,
          examTestId: twoPartTestId,
          status: 'published',
          openAt: new Date(Date.now() - 3600_000),
          deadlineAt: new Date(Date.now() + 86400_000),
          requiredScope: ExamMode.PART,
          requiredPartId: p1Id.toHexString(),
          selectedQuestionGroupIds: [g1Id.toHexString()],
          durationSecondsOverride: 0,
          allowRetake: true,
        }),
      });

      const playable = await service.createAttempt(
        {
          studentAssignmentId: scopedSaId.toHexString(),
          mode: ExamMode.PART,
          partId: p1Id.toHexString(),
        },
        student,
      );
      expect(playable.durationSeconds).toBe(0);
      expect(playable.remainingSeconds).toBe(0);
      expect(playable.scopeQuestionIds).toEqual(['1']);
      expect(playable.parts).toHaveLength(1);
      expect(playable.parts[0].questionGroups).toHaveLength(1);
      expect(playable.parts[0].questionGroups[0].questions[0].blankLabel).toBe('(1)');
      expect(playable.parts[0].questionGroups[0].questions[0].referenceParagraph).toBeUndefined();

      // Passed PART review only includes p1Id (never p2Id!) and includes referenceParagraph
      const submittedPartAttempt: any = {
        _id: new Types.ObjectId(),
        studentId,
        testId: twoPartTestId,
        assignmentId: scopedAsgId,
        studentAssignmentId: scopedSaId,
        skill: ExamSkill.READING,
        mode: ExamMode.PART,
        partId: p1Id.toHexString(),
        status: AttemptStatus.SUBMITTED,
        scopeQuestionIds: ['1'],
        savedAnswers: new Map([['1', 'alpha']]),
        startedAt: new Date(Date.now() - 60_000),
        submittedAt: new Date(),
      };
      examAttemptModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue(submittedPartAttempt),
      });
      const review: any = await service.getReview(
        submittedPartAttempt._id.toHexString(),
        student,
      );
      expect(review.parts).toHaveLength(1);
      expect(review.parts[0].id).toBe(p1Id.toHexString());
      expect(review.questions[0].blankLabel).toBe('(1)');
      expect(review.questions[0].referenceParagraph).toBe('Para A');
    });

    it('rejects EXCUSED studentAssignment and non-ACTIVE (COMPLETED or missing) enrollment on createAttempt (DOM-05)', async () => {
      const asgId = new Types.ObjectId();
      const saId = new Types.ObjectId();
      const cId = new Types.ObjectId();
      assignmentModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: asgId,
          courseId: cId,
          examTestId: testId,
          status: 'published',
          openAt: new Date(Date.now() - 3600_000),
          deadlineAt: new Date(Date.now() + 86400_000),
        }),
      });

      // 1. EXCUSED StudentAssignment -> 403
      studentAssignmentModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({
          _id: saId,
          assignmentId: asgId,
          studentId,
          status: StudentAssignmentStatus.EXCUSED,
        }),
      });

      await expect(
        service.createAttempt(
          { studentAssignmentId: saId.toHexString(), mode: ExamMode.FULL },
          student,
        ),
      ).rejects.toThrow(ForbiddenException);

      // 2. COMPLETED enrollment -> 403
      studentAssignmentModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({
          _id: saId,
          assignmentId: asgId,
          studentId,
          status: StudentAssignmentStatus.NOT_STARTED,
        }),
      });
      enrollmentModel.findOne.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({
          courseId: cId,
          studentId,
          status: EnrollmentStatus.COMPLETED,
        }),
      });

      await expect(
        service.createAttempt(
          { studentAssignmentId: saId.toHexString(), mode: ExamMode.FULL },
          student,
        ),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('RISE v4 Result Metadata & Shared Options', () => {
    it('returns questionCells (correct/wrong/blank) with zero leaked answer keys on failed attempts and includes partBreakdown.questionNumberRange', async () => {
      const failedAttemptId = new Types.ObjectId();
      const failedAttempt: any = {
        _id: failedAttemptId,
        studentId,
        testId,
        skill: ExamSkill.READING,
        mode: ExamMode.PART,
        partId: part1Id.toHexString(),
        status: AttemptStatus.SUBMITTED,
        scopeQuestionIds: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'],
        savedAnswers: new Map<string, unknown>([
          ['1', 'TRUE'], // correct
          ['2', 'FALSE'], // correct
          ['3', 'NOT GIVEN'], // correct
          ['4', 'TRUE'], // correct
          ['5', 'FALSE'], // correct
          ['6', 'FALSE'], // wrong
          ['7', 'FALSE'], // wrong
          ['8', '   '], // blank whitespace
          ['9', []], // blank array
          // '10' omitted -> blank
        ]),
        startedAt: new Date('2026-12-18T08:00:00.000Z'),
        submittedAt: new Date('2026-12-18T08:15:00.000Z'),
      };

      examAttemptModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue(failedAttempt),
      });

      const res: any = await service.getResult(failedAttemptId.toHexString(), student);

      expect(res.passed).toBe(false);
      expect(res.answerReviewAvailable).toBe(false);
      expect(res.attemptNumber).toBe(1);
      expect(res.previousCorrectCount).toBeNull();
      expect(res.partBreakdown[0].questionNumberRange).toEqual({ start: 1, end: 10 });
      expect(res.questionCells).toHaveLength(10);
      expect(res.questionCells.map((c: any) => c.status)).toEqual([
        'correct',
        'correct',
        'correct',
        'correct',
        'correct',
        'wrong',
        'wrong',
        'blank',
        'blank',
        'blank',
      ]);

      for (const cell of res.questionCells) {
        expect(cell).not.toHaveProperty('correctAnswer');
        expect(cell).not.toHaveProperty('acceptedAnswers');
        expect(cell).not.toHaveProperty('explanation');
      }
    });

    it('computes chronological attemptNumber and previousCorrectCount across prior submitted attempts', async () => {
      const att1Id = new Types.ObjectId();
      const att2Id = new Types.ObjectId();

      const att1: any = {
        _id: att1Id,
        studentId,
        testId,
        skill: ExamSkill.READING,
        mode: ExamMode.PART,
        partId: part1Id.toHexString(),
        status: AttemptStatus.SUBMITTED,
        scopeQuestionIds: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'],
        savedAnswers: new Map([
          ['1', 'TRUE'],
          ['2', 'FALSE'],
          ['3', 'NOT GIVEN'],
          ['4', 'FALSE'],
        ]),
        startedAt: new Date('2026-12-17T08:00:00.000Z'),
        submittedAt: new Date('2026-12-17T08:15:00.000Z'),
      };

      const att2: any = {
        _id: att2Id,
        studentId,
        testId,
        skill: ExamSkill.READING,
        mode: ExamMode.PART,
        partId: part1Id.toHexString(),
        status: AttemptStatus.SUBMITTED,
        scopeQuestionIds: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'],
        savedAnswers: new Map([
          ['1', 'TRUE'],
          ['2', 'FALSE'],
          ['3', 'NOT GIVEN'],
          ['4', 'TRUE'],
          ['5', 'FALSE'],
          ['6', 'TRUE'],
          ['7', 'TRUE'],
        ]),
        startedAt: new Date('2026-12-18T08:00:00.000Z'),
        submittedAt: new Date('2026-12-18T08:15:00.000Z'),
      };

      examAttemptModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue(att2),
      });
      examAttemptModel.find.mockReturnValueOnce({
        sort: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([att1, att2]),
        }),
      });

      const res: any = await service.getResult(att2Id.toHexString(), student);
      expect(res.attemptNumber).toBe(2);
      expect(res.previousCorrectCount).toBe(3);
      expect(res.correctCount).toBe(7);
    });

    it('populates assignmentInfo with effectiveDeadlineAt, retake quota, and canRetake calculation', async () => {
      const asgId = new Types.ObjectId();
      const saId = new Types.ObjectId();
      const attId = new Types.ObjectId();
      const futureDeadline = new Date(Date.now() + 2 * 3600_000);

      const hwAttempt: any = {
        _id: attId,
        studentId,
        testId,
        assignmentId: asgId,
        studentAssignmentId: saId,
        skill: ExamSkill.READING,
        mode: ExamMode.PART,
        partId: part1Id.toHexString(),
        status: AttemptStatus.SUBMITTED,
        scopeQuestionIds: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'],
        savedAnswers: new Map([['1', 'TRUE']]),
        startedAt: new Date(Date.now() - 600_000),
        submittedAt: new Date(),
      };

      examAttemptModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(hwAttempt),
      });
      assignmentModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: asgId,
          status: 'published',
          allowRetake: true,
          maxAttempts: 3,
          deadlineAt: futureDeadline,
          targetScorePercent: 70,
        }),
      });
      studentAssignmentModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({
          _id: saId,
          assignmentId: asgId,
          studentId,
          status: StudentAssignmentStatus.SUBMITTED,
          effectiveDeadlineAt: futureDeadline,
          attemptsCount: 2,
        }),
      });

      const resCanRetake: any = await service.getResult(attId.toHexString(), student);
      expect(resCanRetake.assignmentInfo).toEqual({
        assignmentId: asgId.toHexString(),
        studentAssignmentId: saId.toHexString(),
        effectiveDeadlineAt: futureDeadline.toISOString(),
        allowRetake: true,
        maxAttempts: 3,
        attemptsCount: 2,
        canRetake: true,
      });

      studentAssignmentModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({
          _id: saId,
          assignmentId: asgId,
          studentId,
          status: StudentAssignmentStatus.SUBMITTED,
          effectiveDeadlineAt: futureDeadline,
          attemptsCount: 3,
        }),
      });
      const resExhausted: any = await service.getResult(attId.toHexString(), student);
      expect(resExhausted.assignmentInfo.canRetake).toBe(false);
    });

    it('inherits group.sharedOptions onto review questions when individual question options are omitted', async () => {
      const headingsTestId = new Types.ObjectId();
      const headingsPartId = new Types.ObjectId();
      const sharedHeadings = [
        { key: 'i', text: 'A lesson in where food comes from' },
        { key: 'v', text: 'A hobby moves to the city' },
      ];
      examTestModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: headingsTestId,
          title: 'Urban Beekeeping',
          skill: ExamSkill.READING,
          status: ExamTestStatus.PUBLISHED,
          passScore: 70,
          version: 1,
          createdBy: teacherOwnerId,
          parts: [
            {
              _id: headingsPartId,
              ordinal: 1,
              type: PartType.PASSAGE,
              title: 'Passage 1',
              contentHtml: '<p>Bees on roofs.</p>',
              questionGroups: [
                {
                  _id: new Types.ObjectId(),
                  type: ExamQuestionType.MATCHING_HEADINGS,
                  order: 1,
                  sharedOptions: sharedHeadings,
                  questions: [
                    {
                      number: 1,
                      prompt: 'Paragraph A',
                      type: ExamQuestionType.MATCHING_HEADINGS,
                      points: 1,
                      grading: { acceptedKeys: ['v'] },
                    },
                  ],
                },
              ],
            },
          ],
        }),
      });

      const passedHeadingsAttemptId = new Types.ObjectId();
      examAttemptModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: passedHeadingsAttemptId,
          studentId,
          testId: headingsTestId,
          skill: ExamSkill.READING,
          mode: ExamMode.PART,
          partId: headingsPartId.toHexString(),
          status: AttemptStatus.SUBMITTED,
          scopeQuestionIds: ['1'],
          savedAnswers: new Map([['1', 'v']]),
          startedAt: new Date(Date.now() - 300_000),
          submittedAt: new Date(),
        }),
      });

      const review: any = await service.getReview(passedHeadingsAttemptId.toHexString(), student);
      expect(review.questions[0].options).toEqual(sharedHeadings);
    });

    it('excludes homework attempts from standalone practice attemptNumber/previousCorrectCount, filters 0-question parts, checks openAt + passed retakes in assignmentInfo.canRetake, and avoids NaN questionNumber', async () => {
      const hwSaId = new Types.ObjectId();
      const hwAttempt: any = {
        _id: new Types.ObjectId(),
        studentId,
        testId,
        studentAssignmentId: hwSaId,
        skill: ExamSkill.READING,
        mode: ExamMode.PART,
        partId: part1Id.toHexString(),
        status: AttemptStatus.SUBMITTED,
        scopeQuestionIds: ['1', '2'],
        savedAnswers: new Map([
          ['1', 'TRUE'],
          ['2', 'FALSE'],
        ]),
        startedAt: new Date('2026-12-17T08:00:00.000Z'),
        submittedAt: new Date('2026-12-17T08:10:00.000Z'),
      };

      const standaloneAttemptId = new Types.ObjectId();
      const standaloneAttempt: any = {
        _id: standaloneAttemptId,
        studentId,
        testId,
        studentAssignmentId: undefined,
        skill: ExamSkill.READING,
        mode: ExamMode.PART,
        partId: part1Id.toHexString(),
        status: AttemptStatus.SUBMITTED,
        scopeQuestionIds: ['q-non-numeric'],
        savedAnswers: new Map(),
        startedAt: new Date('2026-12-18T08:00:00.000Z'),
        submittedAt: new Date('2026-12-18T08:10:00.000Z'),
      };

      examAttemptModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue(standaloneAttempt),
      });
      examAttemptModel.find.mockImplementationOnce((filter: any) => {
        expect(filter).toHaveProperty('studentAssignmentId', null);
        return {
          sort: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue([hwAttempt, standaloneAttempt]),
          }),
        };
      });

      const standaloneRes: any = await service.getResult(
        standaloneAttemptId.toHexString(),
        student,
      );
      expect(standaloneRes.attemptNumber).toBe(1);
      expect(standaloneRes.previousCorrectCount).toBeNull();
      expect(Number.isFinite(standaloneRes.questionCells[0].questionNumber)).toBe(true);
      expect(standaloneRes.questionCells[0].questionNumber).toBe(1);

      // 0-question part filtering + passed homework retake + future openAt guard
      const multiPartTestId = new Types.ObjectId();
      const pA = new Types.ObjectId();
      const pB = new Types.ObjectId();
      examTestModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: multiPartTestId,
          title: 'Multi-part Custom Group Test',
          skill: ExamSkill.READING,
          status: ExamTestStatus.PUBLISHED,
          passScore: 70,
          version: 1,
          createdBy: teacherOwnerId,
          parts: [
            { _id: pA, ordinal: 1, type: PartType.PASSAGE, title: 'Passage 1', questionGroups: [] },
            { _id: pB, ordinal: 2, type: PartType.PASSAGE, title: 'Passage 2', questionGroups: [] },
          ],
        }),
      });

      const asgId = new Types.ObjectId();
      const saId = new Types.ObjectId();
      const passedHwAttemptId = new Types.ObjectId();
      const passedHwAttempt: any = {
        _id: passedHwAttemptId,
        studentId,
        testId: multiPartTestId,
        assignmentId: asgId,
        studentAssignmentId: saId,
        skill: ExamSkill.READING,
        mode: ExamMode.FULL,
        partId: null,
        status: AttemptStatus.SUBMITTED,
        scopeQuestionIds: ['1'],
        savedAnswers: new Map([['1', 'TRUE']]),
        startedAt: new Date(Date.now() - 300_000),
        submittedAt: new Date(),
      };

      examAttemptModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(passedHwAttempt),
      });
      studentAssignmentModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: saId,
          assignmentId: asgId,
          studentId,
          status: StudentAssignmentStatus.PASSED,
          effectiveDeadlineAt: new Date(Date.now() + 86400_000),
          attemptsCount: 1,
        }),
      });

      // Passed attempt with allowRetake=true & attemptsCount(1) < maxAttempts(3) -> canRetake: true, 0-question Passage 2 omitted
      assignmentModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({
          _id: asgId,
          status: 'published',
          openAt: new Date(Date.now() - 3600_000),
          deadlineAt: new Date(Date.now() + 86400_000),
          allowRetake: true,
          maxAttempts: 3,
          customQuestionGroups: [
            {
              type: ExamQuestionType.TRUE_FALSE_NOT_GIVEN,
              order: 1,
              questions: [
                {
                  number: 1,
                  prompt: 'Custom Q1',
                  type: ExamQuestionType.TRUE_FALSE_NOT_GIVEN,
                  points: 1,
                  grading: { acceptedKeys: ['TRUE'] },
                },
              ],
            },
          ],
        }),
      });

      const passedRes: any = await service.getResult(
        passedHwAttemptId.toHexString(),
        student,
      );
      expect(passedRes.passed).toBe(true);
      expect(passedRes.partBreakdown).toHaveLength(1);
      expect(passedRes.partBreakdown[0].partId).toBe(pA.toHexString());
      expect(passedRes.assignmentInfo.canRetake).toBe(true);

      // Rescheduled future openAt -> canRetake: false
      assignmentModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({
          _id: asgId,
          status: 'scheduled',
          openAt: new Date(Date.now() + 3600_000),
          deadlineAt: new Date(Date.now() + 86400_000),
          allowRetake: true,
          maxAttempts: 3,
          customQuestionGroups: [
            {
              type: ExamQuestionType.TRUE_FALSE_NOT_GIVEN,
              order: 1,
              questions: [
                {
                  number: 1,
                  prompt: 'Custom Q1',
                  type: ExamQuestionType.TRUE_FALSE_NOT_GIVEN,
                  points: 1,
                  grading: { acceptedKeys: ['TRUE'] },
                },
              ],
            },
          ],
        }),
      });

      const futureOpenRes: any = await service.getResult(
        passedHwAttemptId.toHexString(),
        student,
      );
      expect(futureOpenRes.assignmentInfo.canRetake).toBe(false);
    });
  });

  describe('Task 7: Overdue Late Retakes (Cách A), Wrong-Only Retry, Untimed, Ordinal, MOCK_EXAM & Version Snapshots', () => {
    const build40QTest = (version = 1, keyOverride?: Record<number, string>) => {
      const p1 = new Types.ObjectId();
      const questions = Array.from({ length: 40 }, (_, i) => {
        const num = i + 1;
        const accepted = keyOverride?.[num] ?? (num % 2 === 0 ? 'FALSE' : 'TRUE');
        return {
          number: num,
          prompt: `Q${num}`,
          type: ExamQuestionType.TRUE_FALSE_NOT_GIVEN,
          points: 1,
          grading: { acceptedKeys: [accepted] },
        };
      });
      return {
        _id: new Types.ObjectId(),
        title: `40Q Test v${version}`,
        skill: ExamSkill.READING,
        status: ExamTestStatus.PUBLISHED,
        allowedModes: [ExamMode.PART, ExamMode.FULL],
        passScore: 70,
        version,
        fullDurationSeconds: 3600,
        createdBy: teacherOwnerId,
        parts: [
          {
            _id: p1,
            ordinal: 1,
            type: PartType.PASSAGE,
            title: 'Passage 1',
            durationSeconds: 1200,
            questionGroups: [
              {
                _id: new Types.ObjectId(),
                type: ExamQuestionType.TRUE_FALSE_NOT_GIVEN,
                order: 1,
                questions,
              },
            ],
          },
        ],
      };
    };

    it('Cách A: starts OVERDUE homework with full durationSeconds (unclamped expiresAt), passes on 30/40 without reversing penalty, and sets assignmentInfo.canRetake=true while keeping CLOSED blocked', async () => {
      const test40 = build40QTest(1);
      const asgId = new Types.ObjectId();
      const saId = new Types.ObjectId();
      const pastDeadline = new Date(Date.now() - 2 * 3600_000);
      const penaltyDoc = {
        _id: new Types.ObjectId(),
        studentAssignmentId: saId,
        deltaPoints: 1,
        isReversed: false,
      };
      const saDoc: any = {
        _id: saId,
        assignmentId: asgId,
        studentId,
        status: StudentAssignmentStatus.OVERDUE,
        effectiveDeadlineAt: pastDeadline,
        attemptsCount: 1,
        bestScore: 45,
        isTargetAchieved: false,
        penaltyAppliedAt: new Date(Date.now() - 3600_000),
        save: jest.fn().mockResolvedValue(true),
      };

      examTestModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(test40),
      });
      studentAssignmentModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(saDoc),
      });
      assignmentModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: asgId,
          examTestId: test40._id,
          status: 'published',
          allowRetake: true,
          maxAttempts: 5,
          openAt: new Date(Date.now() - 26 * 3600_000),
          deadlineAt: pastDeadline,
          targetScorePercent: 70,
        }),
      });
      examAttemptModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });
      examAttemptModel.find.mockReturnValue({
        sort: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([
            {
              _id: new Types.ObjectId(),
              studentId,
              studentAssignmentId: saId,
              testId: test40._id,
              mode: ExamMode.FULL,
              partId: null,
              status: AttemptStatus.SUBMITTED,
              passed: false,
              startedAt: new Date(Date.now() - 5 * 3600_000),
              submittedAt: new Date(Date.now() - 4 * 3600_000),
            },
          ]),
        }),
      });

      const beforeStartMs = Date.now();
      const started: any = await service.createAttempt(
        {
          studentAssignmentId: saId.toHexString(),
          mode: ExamMode.FULL,
        },
        student,
      );

      expect(started.isLateAttempt).toBe(true);
      expect(started.durationSeconds).toBe(3600);
      expect(started.attemptOrdinal).toBe(2);
      const expiresMs = Date.parse(started.expiresAt);
      const startedMs = Date.parse(started.startedAt);
      expect(startedMs).toBeGreaterThanOrEqual(beforeStartMs - 1000);
      expect(expiresMs - startedMs).toBe(3600 * 1000);
      expect(expiresMs).toBeGreaterThan(Date.now() + 3500_000);

      // Submit 30/40 (75% >= 70%) -> transitions SA to PASSED and preserves penaltyDoc.isReversed === false
      const answers30: Record<string, string> = {};
      for (let i = 1; i <= 40; i++) {
        answers30[String(i)] = i <= 30 ? (i % 2 === 0 ? 'FALSE' : 'TRUE') : 'NOT GIVEN';
      }
      const createdAttemptDoc: any = {
        _id: new Types.ObjectId(started.attemptId),
        studentId,
        testId: test40._id,
        assignmentId: asgId,
        studentAssignmentId: saId,
        exerciseVersion: 1,
        skill: ExamSkill.READING,
        mode: ExamMode.FULL,
        partId: null,
        status: AttemptStatus.IN_PROGRESS,
        startedAt: new Date(started.startedAt),
        expiresAt: new Date(started.expiresAt),
        durationSeconds: 3600,
        isLateAttempt: true,
        scopeQuestionIds: Array.from({ length: 40 }, (_, i) => String(i + 1)),
        savedAnswers: new Map(),
      };
      examAttemptModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue(createdAttemptDoc),
      });
      examAttemptModel.findOneAndUpdate.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({
          ...createdAttemptDoc,
          status: AttemptStatus.SUBMITTED,
          submittedAt: new Date(),
          scorePercent: 75,
          passed: true,
        }),
      });

      const result: any = await service.submitAttempt(
        started.attemptId,
        { answers: answers30 },
        student,
      );

      expect(result.correctCount).toBe(30);
      expect(result.scorePercent).toBe(75);
      expect(result.passed).toBe(true);
      expect(result.assignmentInfo.canRetake).toBe(true);
      expect(saDoc.status).toBe(StudentAssignmentStatus.PASSED);
      expect(saDoc.isTargetAchieved).toBe(true);
      expect(penaltyDoc.isReversed).toBe(false);

      // CLOSED assignment remains strictly blocked
      assignmentModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({
          _id: asgId,
          examTestId: test40._id,
          status: 'closed',
          allowRetake: true,
          openAt: new Date(Date.now() - 26 * 3600_000),
          deadlineAt: pastDeadline,
        }),
      });
      await expect(
        service.createAttempt(
          { studentAssignmentId: saId.toHexString(), mode: ExamMode.FULL },
          student,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('keeps the assignment deadline on untimed Listening retries', async () => {
      const test = { ...build40QTest(), skill: ExamSkill.LISTENING };
      const assignmentId = new Types.ObjectId();
      const studentAssignmentId = new Types.ObjectId();
      const deadlineAt = new Date(Date.now() + 7200_000);
      examTestModel.findById.mockReturnValue({ exec: jest.fn().mockResolvedValue(test) });
      studentAssignmentModel.findById.mockReturnValue({ exec: jest.fn().mockResolvedValue({
        _id: studentAssignmentId, studentId, assignmentId, attemptsCount: 1,
      }) });
      assignmentModel.findById.mockReturnValue({ exec: jest.fn().mockResolvedValue({
        _id: assignmentId, examTestId: test._id, status: 'published', allowRetake: true,
        durationSecondsOverride: 2400, deadlineAt,
      }) });
      examAttemptModel.findOne.mockReturnValue({ exec: jest.fn().mockResolvedValue(null) });
      examAttemptModel.find.mockReturnValueOnce({
        sort: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue([{
          _id: new Types.ObjectId(), studentAssignmentId, exerciseVersion: 1, passed: false,
          savedAnswers: { '1': 'TRUE' },
        }]) }),
      });
      const retry = await service.createAttempt({
        studentAssignmentId: studentAssignmentId.toHexString(), mode: ExamMode.FULL, untimed: true,
      }, student);
      expect(retry.durationSeconds).toBe(0);
      expect(retry.expiresAt).toBe(deadlineAt.toISOString());
      expect(retry.remainingSeconds).toBeGreaterThan(7100);
      expect(retry.lockedCorrectQuestionIds).toEqual(['1']);
    });

    it.each([undefined, 0, 4200])('Listening auto-carries correct answers on normal retry with limit %s', async (retryDurationSeconds) => {
      const test = { ...build40QTest(), skill: ExamSkill.LISTENING, retryDurationSeconds };
      examTestModel.findById.mockReturnValue({ exec: jest.fn().mockResolvedValue(test) });
      examAttemptModel.findOne.mockReturnValue({ exec: jest.fn().mockResolvedValue(null) });
      const prior = {
        _id: new Types.ObjectId(), exerciseVersion: 1, passed: false,
        savedAnswers: { '1': 'TRUE', '2': 'TRUE' },
      };
      examAttemptModel.find.mockReturnValueOnce({
        sort: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue([prior]) }),
      });
      const retry = await service.createAttempt({
        testId: test._id.toHexString(), mode: ExamMode.FULL,
      }, student);
      expect(retry.lockedCorrectQuestionIds).toEqual(['1']);
      expect(retry.answers).toEqual({ '1': 'TRUE' });
      expect(retry.durationSeconds).toBe(retryDurationSeconds ?? 0);
      expect(Boolean(retry.expiresAt)).toBe(Boolean(retryDurationSeconds));
    });

    it('retryWrongOnly: locks 18/40 correct answers without leaking wrong keys, blocks overwrite in saveAnswers/submit, grades all 40, isolates scope, and resets on version bump', async () => {
      const test40 = build40QTest(1);
      examTestModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(test40),
      });
      examAttemptModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });

      // Prior failed standalone attempt: 1-18 correct, 19-30 wrong, 31-40 blank
      const priorSaved = new Map<string, string>();
      for (let i = 1; i <= 18; i++) {
        priorSaved.set(String(i), i % 2 === 0 ? 'FALSE' : 'TRUE');
      }
      for (let i = 19; i <= 30; i++) {
        priorSaved.set(String(i), 'NOT GIVEN');
      }
      const priorAttemptId = new Types.ObjectId();
      const priorStandalone = {
        _id: priorAttemptId,
        studentId,
        studentAssignmentId: null,
        testId: test40._id,
        exerciseVersion: 1,
        skill: ExamSkill.READING,
        mode: ExamMode.FULL,
        partId: null,
        status: AttemptStatus.SUBMITTED,
        passed: false,
        scorePercent: 45,
        scopeQuestionIds: Array.from({ length: 40 }, (_, i) => String(i + 1)),
        savedAnswers: priorSaved,
        startedAt: new Date(Date.now() - 7200_000),
        submittedAt: new Date(Date.now() - 3600_000),
      };

      examAttemptModel.find.mockReturnValueOnce({
        sort: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([priorStandalone]),
        }),
      });

      const retryAttempt: any = await service.createAttempt(
        {
          testId: test40._id.toHexString(),
          mode: ExamMode.FULL,
          retryWrongOnly: true,
        },
        student,
      );

      expect(retryAttempt.attemptOrdinal).toBe(2);
      expect(retryAttempt.retryFromAttemptId).toBe(priorAttemptId.toHexString());
      expect(retryAttempt.lockedCorrectQuestionIds).toHaveLength(18);
      expect(Object.keys(retryAttempt.savedAnswers)).toHaveLength(18);
      expect(retryAttempt.savedAnswers['1']).toBe('TRUE');
      expect(retryAttempt.savedAnswers['19']).toBeUndefined();
      expect(retryAttempt.savedAnswers['31']).toBeUndefined();

      // Tamper test in saveAnswers: trying to overwrite locked Q1 and answer unlocked Q19
      const inProgressRetry: any = {
        _id: new Types.ObjectId(retryAttempt.attemptId),
        studentId,
        testId: test40._id,
        exerciseVersion: 1,
        skill: ExamSkill.READING,
        mode: ExamMode.FULL,
        partId: null,
        status: AttemptStatus.IN_PROGRESS,
        answersRevision: 0,
        scopeQuestionIds: Array.from({ length: 40 }, (_, i) => String(i + 1)),
        lockedCorrectQuestionIds: retryAttempt.lockedCorrectQuestionIds,
        savedAnswers: new Map(Object.entries(retryAttempt.savedAnswers)),
        expiresAt: new Date(Date.now() + 3600_000),
      };
      examAttemptModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue(inProgressRetry),
      });
      let capturedUpdateSet: any;
      examAttemptModel.findOneAndUpdate.mockImplementationOnce((_filter: any, update: any) => {
        capturedUpdateSet = update.$set;
        return {
          exec: jest.fn().mockResolvedValue({
            ...inProgressRetry,
            savedAnswers: update.$set.savedAnswers,
            answersRevision: 1,
          }),
        };
      });

      await service.saveAnswers(
        retryAttempt.attemptId,
        {
          baseRevision: 0,
          answers: [
            { questionId: '1', value: 'NOT GIVEN' }, // locked -> must be ignored!
            { questionId: '19', value: 'TRUE' }, // unlocked & correct
          ],
        },
        student,
      );
      expect(capturedUpdateSet.savedAnswers.get('1')).toBe('TRUE');
      expect(capturedUpdateSet.savedAnswers.get('19')).toBe('TRUE');

      // Submit grades all 40 questions and ignores locked overwrite attempt on Q1
      inProgressRetry.savedAnswers = capturedUpdateSet.savedAnswers;
      examAttemptModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue(inProgressRetry),
      });
      const submitMerge: Record<string, string> = { '1': 'WRONG' };
      for (let i = 20; i <= 30; i++) {
        submitMerge[String(i)] = i % 2 === 0 ? 'FALSE' : 'TRUE';
      }
      examAttemptModel.findOneAndUpdate.mockImplementationOnce((_f: any, update: any) => ({
        exec: jest.fn().mockResolvedValue({
          ...inProgressRetry,
          ...update.$set,
          status: AttemptStatus.SUBMITTED,
        }),
      }));
      const retryRes: any = await service.submitAttempt(
        retryAttempt.attemptId,
        { answers: submitMerge },
        student,
      );
      // 18 locked + 12 newly right (19..30) = 30/40 = 75%
      expect(retryRes.correctCount).toBe(30);
      expect(retryRes.scorePercent).toBe(75);
      expect(retryRes.passed).toBe(true);

      // Version bump safety: test bumped to v2 -> retryWrongOnly falls back to fresh unlocked attempt
      const test40v2 = build40QTest(2);
      examTestModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue(test40v2),
      });
      examAttemptModel.find.mockReturnValueOnce({
        sort: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([priorStandalone]), // exerciseVersion 1 != 2
        }),
      });
      const freshV2: any = await service.createAttempt(
        {
          testId: test40v2._id.toHexString(),
          mode: ExamMode.FULL,
          retryWrongOnly: true,
        },
        student,
      );
      expect(freshV2.lockedCorrectQuestionIds).toEqual([]);
      expect(freshV2.savedAnswers).toEqual({});
      expect(freshV2.retryFromAttemptId).toBeNull();
      expect(freshV2.exerciseVersion).toBe(2);

      // Scope isolation: standalone retryWrongOnly ignores failed homework attempts
      const hwPrior = {
        ...priorStandalone,
        studentAssignmentId: new Types.ObjectId(),
      };
      examTestModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue(test40),
      });
      examAttemptModel.find.mockImplementationOnce((filter: any) => {
        expect(filter).toHaveProperty('studentAssignmentId', null);
        return {
          sort: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue([hwPrior]),
          }),
        };
      });
      const isolatedAttempt: any = await service.createAttempt(
        {
          testId: test40._id.toHexString(),
          mode: ExamMode.FULL,
          retryWrongOnly: true,
        },
        student,
      );
      expect(isolatedAttempt.lockedCorrectQuestionIds).toEqual([]);
      expect(isolatedAttempt.attemptOrdinal).toBe(1);
    });

    it('supports untimed: true on standalone practice, ignores it on strictExamMode, blocks unlinked MOCK_EXAM, and grades against versionSnapshots', async () => {
      examAttemptModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });
      examAttemptModel.find.mockReturnValue({
        sort: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([]),
        }),
      });

      // 1. untimed: true on standalone practice
      const untimedAttempt: any = await service.createAttempt(
        {
          testId: testId.toHexString(),
          mode: ExamMode.PART,
          partId: part1Id.toHexString(),
          untimed: true,
        },
        student,
      );
      expect(untimedAttempt.durationSeconds).toBe(0);
      expect(untimedAttempt.expiresAt).toBeNull();
      expect(untimedAttempt.attemptOrdinal).toBe(1);

      // 2. untimed: true ignored on strictExamMode assignment
      const strictAsgId = new Types.ObjectId();
      const strictSaId = new Types.ObjectId();
      studentAssignmentModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({
          _id: strictSaId,
          assignmentId: strictAsgId,
          studentId,
          status: StudentAssignmentStatus.NOT_STARTED,
          attemptsCount: 0,
        }),
      });
      assignmentModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({
          _id: strictAsgId,
          examTestId: testId,
          status: 'published',
          strictExamMode: true,
          openAt: new Date(Date.now() - 3600_000),
          deadlineAt: new Date(Date.now() + 86400_000),
        }),
      });
      const strictAttempt: any = await service.createAttempt(
        {
          studentAssignmentId: strictSaId.toHexString(),
          mode: ExamMode.PART,
          partId: part1Id.toHexString(),
          untimed: true,
        },
        student,
      );
      expect(strictAttempt.durationSeconds).toBe(1200);
      expect(strictAttempt.expiresAt).not.toBeNull();

      // 3. Rejects unlinked standalone attempt on MOCK_EXAM
      const mockExamDoc = {
        ...sampleTestDoc,
        _id: new Types.ObjectId(),
        purpose: 'MOCK_EXAM',
      };
      examTestModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue(mockExamDoc),
      });
      await expect(
        service.createAttempt(
          {
            testId: mockExamDoc._id.toHexString(),
            mode: ExamMode.FULL,
          },
          student,
        ),
      ).rejects.toThrow(ForbiddenException);

      // 4. Grades in-flight exerciseVersion === 3 attempt against v3 versionSnapshots (including passScore & title) after publish bumped live to v4
      const snapV3 = build40QTest(3, { 1: 'TRUE' });
      snapV3.passScore = 50;
      snapV3.title = 'Legacy v3 Snapshot Title';
      const liveV4: any = {
        ...build40QTest(4, { 1: 'FALSE' }),
        _id: snapV3._id,
        passScore: 90,
        title: 'Live v4 Title',
        versionSnapshots: [
          {
            version: 3,
            title: snapV3.title,
            passScore: snapV3.passScore,
            parts: snapV3.parts,
          },
        ],
      };
      examTestModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue(liveV4),
      });
      const inFlightV3: any = {
        _id: new Types.ObjectId(),
        studentId,
        testId: liveV4._id,
        exerciseVersion: 3,
        skill: ExamSkill.READING,
        mode: ExamMode.FULL,
        partId: null,
        status: AttemptStatus.IN_PROGRESS,
        scopeQuestionIds: ['1', '2'],
        savedAnswers: new Map([['1', 'TRUE'], ['2', 'TRUE']]), // Q1 TRUE matches v3 (1/2 = 50% -> passes v3 passScore 50, fails v4 passScore 90)
      };
      examAttemptModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue(inFlightV3),
      });
      examAttemptModel.findOneAndUpdate.mockImplementationOnce((_f: any, update: any) => ({
        exec: jest.fn().mockResolvedValue({
          ...inFlightV3,
          ...update.$set,
          status: AttemptStatus.SUBMITTED,
        }),
      }));
      const v3Res: any = await service.submitAttempt(
        inFlightV3._id.toHexString(),
        {},
        student,
      );
      expect(v3Res.correctCount).toBe(1);
      expect(v3Res.scorePercent).toBe(50);
      expect(v3Res.passScore).toBe(50);
      expect(v3Res.passed).toBe(true);
      expect(v3Res.testTitle).toBe('Legacy v3 Snapshot Title');
    });
  });
});

