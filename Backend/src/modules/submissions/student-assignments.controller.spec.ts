import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { StudentAssignmentsController } from './student-assignments.controller';
import { SubmissionsService } from './submissions.service';
import { TranslationsService } from 'src/modules/translations/translations.service';
import { ExtensionsService } from 'src/modules/extensions/extensions.service';
import { StudentAssignment } from 'src/database/schemas/student-assignment.schema';
import { Assignment } from 'src/database/schemas/assignment.schema';
import { ExamTest } from 'src/database/schemas/exam-test.schema';
import { PassageVocab } from 'src/database/schemas/passage-vocab.schema';
import { Submission } from 'src/database/schemas/submission.schema';
import { TranslationSubmission } from 'src/database/schemas/translation-submission.schema';
import { Course } from 'src/database/schemas/course.schema';
import { UserDocument } from 'src/database/schemas/user.schema';
import {
  StudentAssignmentStatus,
  TranslationSubmissionStatus,
  UserRole,
  UserStatus,
} from 'src/database/schemas/enums';

function createChainableQuery(resolvedValue: any) {
  const query: any = {
    populate: jest.fn().mockImplementation(() => query),
    select: jest.fn().mockImplementation(() => query),
    sort: jest.fn().mockImplementation(() => query),
    lean: jest.fn().mockImplementation(() => query),
    exec: jest.fn().mockResolvedValue(resolvedValue),
  };
  return query;
}

describe('StudentAssignmentsController', () => {
  let controller: StudentAssignmentsController;
  let studentAssignmentModel: any;
  let assignmentModel: any;
  let submissionModel: any;
  let translationModel: any;
  let courseModel: any;
  let examTestModel: any;
  let passageVocabModel: any;
  let submissionsService: any;
  let translationsService: any;
  let extensionsService: any;

  const studentAId = new Types.ObjectId();
  const studentBId = new Types.ObjectId();
  const teacherAId = new Types.ObjectId();
  const teacherBId = new Types.ObjectId();
  const adminId = new Types.ObjectId();
  const courseId = new Types.ObjectId();
  const assignmentId = new Types.ObjectId();
  const saId = new Types.ObjectId();

  const studentA = {
    _id: studentAId,
    role: UserRole.STUDENT,
    status: UserStatus.ACTIVE,
  } as unknown as UserDocument;

  const studentB = {
    _id: studentBId,
    role: UserRole.STUDENT,
    status: UserStatus.ACTIVE,
  } as unknown as UserDocument;

  const teacherA = {
    _id: teacherAId,
    role: UserRole.TEACHER,
    status: UserStatus.ACTIVE,
  } as unknown as UserDocument;

  const teacherB = {
    _id: teacherBId,
    role: UserRole.TEACHER,
    status: UserStatus.ACTIVE,
  } as unknown as UserDocument;

  const adminActor = {
    _id: adminId,
    role: UserRole.ADMIN,
    status: UserStatus.ACTIVE,
  } as unknown as UserDocument;

  const pastOpenAt = new Date(Date.now() - 60 * 60 * 1000);
  const futureOpenAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const futureDeadlineAt = new Date(Date.now() + 48 * 60 * 60 * 1000);

  const sampleAssignment = {
    _id: assignmentId,
    courseId,
    title: 'Reading Passage 1',
    openAt: pastOpenAt,
    deadlineAt: futureDeadlineAt,
    targetScorePercent: 70,
    exerciseSnapshot: {
      title: 'Glass History',
      type: 'reading',
      passage: '<p>Secret passage content</p>',
      questions: [
        {
          questionId: 'q1',
          orderIndex: 1,
          prompt: 'Question 1',
          type: 'true_false_not_given',
          points: 1,
          answerSpecification: { correctKey: 'TRUE' },
          explanation: 'Line 1',
        },
      ],
    },
  };

  beforeEach(async () => {
    function MockTranslationInstance(dto: any) {
      Object.assign(this, dto);
      this._id = new Types.ObjectId();
      this.save = jest.fn().mockResolvedValue(this);
    }

    translationModel = MockTranslationInstance;
    translationModel.findOne = jest.fn().mockReturnValue(createChainableQuery(null));

    studentAssignmentModel = {
      findById: jest.fn(),
    };

    assignmentModel = {
      findById: jest.fn().mockReturnValue(createChainableQuery(sampleAssignment)),
    };

    submissionModel = {
      countDocuments: jest.fn().mockReturnValue(createChainableQuery(1)),
      find: jest.fn().mockReturnValue(createChainableQuery([])),
      findOne: jest.fn().mockReturnValue(createChainableQuery(null)),
    };

    courseModel = {
      findById: jest.fn().mockReturnValue(
        createChainableQuery({ _id: courseId, teacherId: teacherAId }),
      ),
    };

    examTestModel = {
      findById: jest.fn().mockReturnValue(createChainableQuery(null)),
    };

    passageVocabModel = {
      find: jest.fn().mockReturnValue(createChainableQuery([])),
    };

    submissionsService = {
      submit: jest.fn(),
    };

    translationsService = {
      submit: jest.fn().mockResolvedValue({
        id: new Types.ObjectId(),
        status: TranslationSubmissionStatus.SUBMITTED,
        submittedAt: new Date(),
      }),
    };

    extensionsService = {
      create: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [StudentAssignmentsController],
      providers: [
        { provide: getModelToken(StudentAssignment.name), useValue: studentAssignmentModel },
        { provide: getModelToken(Assignment.name), useValue: assignmentModel },
        { provide: getModelToken(Submission.name), useValue: submissionModel },
        { provide: getModelToken(TranslationSubmission.name), useValue: translationModel },
        { provide: getModelToken(Course.name), useValue: courseModel },
        { provide: getModelToken(ExamTest.name), useValue: examTestModel },
        { provide: getModelToken(PassageVocab.name), useValue: passageVocabModel },
        { provide: SubmissionsService, useValue: submissionsService },
        { provide: TranslationsService, useValue: translationsService },
        { provide: ExtensionsService, useValue: extensionsService },
      ],
    }).compile();

    controller = module.get<StudentAssignmentsController>(StudentAssignmentsController);
  });

  describe('GET /:id/submissions (listSubmissions)', () => {
    it('blocks another student from viewing submissions (IDOR)', async () => {
      studentAssignmentModel.findById.mockReturnValue(
        createChainableQuery({ _id: saId, studentId: studentAId, assignmentId }),
      );

      await expect(controller.listSubmissions(saId.toHexString(), studentB)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('blocks a teacher who does not own the course', async () => {
      studentAssignmentModel.findById.mockReturnValue(
        createChainableQuery({ _id: saId, studentId: studentAId, assignmentId }),
      );

      await expect(controller.listSubmissions(saId.toHexString(), teacherB)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('allows owning student, course teacher, and admin', async () => {
      studentAssignmentModel.findById.mockReturnValue(
        createChainableQuery({ _id: saId, studentId: studentAId, assignmentId }),
      );

      await expect(controller.listSubmissions(saId.toHexString(), studentA)).resolves.toEqual([]);
      await expect(controller.listSubmissions(saId.toHexString(), teacherA)).resolves.toEqual([]);
      await expect(controller.listSubmissions(saId.toHexString(), adminActor)).resolves.toEqual([]);
    });
  });

  describe('GET /:id (getDetail)', () => {
    it('blocks another student and unowned teacher (IDOR)', async () => {
      const saDoc = {
        _id: saId,
        studentId: { _id: studentAId, fullName: 'Student A', email: 'a@test.com' },
        assignmentId: {
          ...sampleAssignment,
          courseId: { _id: courseId, code: 'C1', title: 'Course 1', teacherId: teacherAId },
        },
        effectiveDeadlineAt: futureDeadlineAt,
        status: StudentAssignmentStatus.SUBMITTED,
      };
      studentAssignmentModel.findById.mockReturnValue(createChainableQuery(saDoc));

      await expect(controller.getDetail(saId.toHexString(), studentB)).rejects.toThrow(
        ForbiddenException,
      );
      await expect(controller.getDetail(saId.toHexString(), teacherB)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('uses assignment.targetScorePercent instead of hardcoded 70 and computes penaltyApplied from penaltyAppliedAt', async () => {
      const saDoc = {
        _id: saId,
        studentId: { _id: studentAId, fullName: 'Student A', email: 'a@test.com' },
        assignmentId: {
          ...sampleAssignment,
          targetScorePercent: 80,
          courseId: { _id: courseId, code: 'C1', title: 'Course 1', teacherId: teacherAId },
        },
        effectiveDeadlineAt: futureDeadlineAt,
        status: StudentAssignmentStatus.SUBMITTED,
        bestScore: 75,
        isTargetAchieved: false,
        penaltyAppliedAt: new Date('2026-11-20T00:00:00Z'),
      };
      studentAssignmentModel.findById.mockReturnValue(createChainableQuery(saDoc));

      const detail = await controller.getDetail(saId.toHexString(), studentA);

      expect(detail.passed).toBe(false);
      expect(detail.answerReviewUnlocked).toBe(false);
      expect(detail.status).toBe(StudentAssignmentStatus.SUBMITTED);
      expect(detail.penaltyApplied).toBe(true);
    });

    it('treats bestScore >= targetScorePercent (< 70) as passed and penaltyApplied=false when penaltyAppliedAt missing', async () => {
      const saDoc = {
        _id: saId,
        studentId: { _id: studentAId, fullName: 'Student A', email: 'a@test.com' },
        assignmentId: {
          ...sampleAssignment,
          targetScorePercent: 60,
          courseId: { _id: courseId, code: 'C1', title: 'Course 1', teacherId: teacherAId },
        },
        effectiveDeadlineAt: futureDeadlineAt,
        status: StudentAssignmentStatus.SUBMITTED,
        bestScore: 65,
        isTargetAchieved: false,
      };
      studentAssignmentModel.findById.mockReturnValue(createChainableQuery(saDoc));

      const detail = await controller.getDetail(saId.toHexString(), studentA);

      expect(detail.passed).toBe(true);
      expect(detail.status).toBe(StudentAssignmentStatus.PASSED);
      expect(detail.penaltyApplied).toBe(false);
    });
  });

  describe('GET /:id/review (getReview)', () => {
    it('rejects student review when bestScore < custom targetScorePercent (80)', async () => {
      const assignment80 = { ...sampleAssignment, targetScorePercent: 80 };
      studentAssignmentModel.findById.mockReturnValue(
        createChainableQuery({
          _id: saId,
          studentId: studentAId,
          assignmentId: assignment80,
          status: StudentAssignmentStatus.SUBMITTED,
          bestScore: 75,
          isTargetAchieved: false,
        }),
      );
      assignmentModel.findById.mockReturnValue(createChainableQuery(assignment80));

      await expect(controller.getReview(saId.toHexString(), studentA)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('allows student review when bestScore >= custom targetScorePercent (60)', async () => {
      const assignment60 = { ...sampleAssignment, targetScorePercent: 60 };
      studentAssignmentModel.findById.mockReturnValue(
        createChainableQuery({
          _id: saId,
          studentId: studentAId,
          assignmentId: assignment60,
          status: StudentAssignmentStatus.SUBMITTED,
          bestScore: 65,
          isTargetAchieved: false,
        }),
      );
      assignmentModel.findById.mockReturnValue(createChainableQuery(assignment60));

      const res = await controller.getReview(saId.toHexString(), studentA);
      expect(res.passed).toBe(true);
    });

    it('blocks a teacher who does not own the course', async () => {
      studentAssignmentModel.findById.mockReturnValue(
        createChainableQuery({
          _id: saId,
          studentId: studentAId,
          assignmentId: sampleAssignment,
          status: StudentAssignmentStatus.PASSED,
          bestScore: 90,
        }),
      );

      await expect(controller.getReview(saId.toHexString(), teacherB)).rejects.toThrow(
        ForbiddenException,
      );
    });
  });

  describe('GET /:id/translation (getTranslation)', () => {
    it('blocks another student (IDOR)', async () => {
      studentAssignmentModel.findById.mockReturnValue(
        createChainableQuery({ _id: saId, studentId: studentAId, assignmentId }),
      );

      await expect(controller.getTranslation(saId.toHexString(), studentB)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('blocks a teacher who does not own the course', async () => {
      studentAssignmentModel.findById.mockReturnValue(
        createChainableQuery({ _id: saId, studentId: studentAId, assignmentId }),
      );

      await expect(controller.getTranslation(saId.toHexString(), teacherB)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('blocks student before openAt so passageHtml is not leaked', async () => {
      studentAssignmentModel.findById.mockReturnValue(
        createChainableQuery({ _id: saId, studentId: studentAId, assignmentId }),
      );
      assignmentModel.findById.mockReturnValue(
        createChainableQuery({ ...sampleAssignment, openAt: futureOpenAt }),
      );

      await expect(controller.getTranslation(saId.toHexString(), studentA)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('allows course teacher even before openAt', async () => {
      studentAssignmentModel.findById.mockReturnValue(
        createChainableQuery({ _id: saId, studentId: studentAId, assignmentId }),
      );
      assignmentModel.findById.mockReturnValue(
        createChainableQuery({ ...sampleAssignment, openAt: futureOpenAt }),
      );

      const res = await controller.getTranslation(saId.toHexString(), teacherA);
      expect(res.passageHtml).toContain('Secret passage content');
      expect(translationModel.findOne).toHaveBeenCalledWith(
        expect.objectContaining({
          studentId: studentAId,
        }),
      );
    });
  });

  describe('PUT /:id/translation/draft (saveTranslationDraft)', () => {
    it('blocks another student (IDOR)', async () => {
      studentAssignmentModel.findById.mockReturnValue(
        createChainableQuery({ _id: saId, studentId: studentAId, assignmentId }),
      );

      await expect(
        controller.saveTranslationDraft(saId.toHexString(), { translatedText: 'hack' }, studentB),
      ).rejects.toThrow(ForbiddenException);
    });

    it('blocks student before openAt', async () => {
      studentAssignmentModel.findById.mockReturnValue(
        createChainableQuery({ _id: saId, studentId: studentAId, assignmentId }),
      );
      assignmentModel.findById.mockReturnValue(
        createChainableQuery({ ...sampleAssignment, openAt: futureOpenAt }),
      );

      await expect(
        controller.saveTranslationDraft(saId.toHexString(), { translatedText: 'early' }, studentA),
      ).rejects.toThrow(ForbiddenException);
    });

    it('throws BadRequestException when existing translation is SUBMITTED', async () => {
      studentAssignmentModel.findById.mockReturnValue(
        createChainableQuery({
          _id: saId,
          studentId: studentAId,
          assignmentId,
          status: StudentAssignmentStatus.PASSED,
          isTargetAchieved: true,
        }),
      );
      translationModel.findOne.mockReturnValue(
        createChainableQuery({
          _id: new Types.ObjectId(),
          status: TranslationSubmissionStatus.SUBMITTED,
          translatedText: 'Submitted text',
          save: jest.fn(),
        }),
      );

      await expect(
        controller.saveTranslationDraft(saId.toHexString(), { translatedText: 'overwrite' }, studentA),
      ).rejects.toThrow(new BadRequestException('Cannot edit a submitted or reviewed translation'));
    });

    it('throws BadRequestException when existing translation is REVIEWED', async () => {
      studentAssignmentModel.findById.mockReturnValue(
        createChainableQuery({
          _id: saId,
          studentId: studentAId,
          assignmentId,
          status: StudentAssignmentStatus.PASSED,
          isTargetAchieved: true,
        }),
      );
      translationModel.findOne.mockReturnValue(
        createChainableQuery({
          _id: new Types.ObjectId(),
          status: TranslationSubmissionStatus.REVIEWED,
          translatedText: 'Reviewed text',
          save: jest.fn(),
        }),
      );

      await expect(
        controller.saveTranslationDraft(saId.toHexString(), { translatedText: 'overwrite' }, studentA),
      ).rejects.toThrow(new BadRequestException('Cannot edit a submitted or reviewed translation'));
    });

    it('allows saving draft when existing translation is DRAFT and after openAt', async () => {
      const existingDraft = {
        _id: new Types.ObjectId(),
        status: TranslationSubmissionStatus.DRAFT,
        translatedText: 'Old draft',
        save: jest.fn().mockResolvedValue(true),
      };
      studentAssignmentModel.findById.mockReturnValue(
        createChainableQuery({
          _id: saId,
          studentId: studentAId,
          assignmentId,
          status: StudentAssignmentStatus.PASSED,
          isTargetAchieved: true,
        }),
      );
      translationModel.findOne.mockReturnValue(createChainableQuery(existingDraft));

      const res = await controller.saveTranslationDraft(
        saId.toHexString(),
        { translatedText: 'Updated draft' },
        studentA,
      );

      expect(existingDraft.save).toHaveBeenCalled();
      expect(res.draftText).toBe('Updated draft');
    });

    it('blocks saveTranslationDraft when student has NOT passed the assignment (HIGH-01)', async () => {
      studentAssignmentModel.findById.mockReturnValue(
        createChainableQuery({
          _id: saId,
          studentId: studentAId,
          assignmentId,
          status: StudentAssignmentStatus.SUBMITTED,
          bestScore: 50,
          isTargetAchieved: false,
        }),
      );

      await expect(
        controller.saveTranslationDraft(saId.toHexString(), { translatedText: 'not passed' }, studentA),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('POST /:id/translation/submit (submitTranslation)', () => {
    it('blocks another student (IDOR)', async () => {
      studentAssignmentModel.findById.mockReturnValue(
        createChainableQuery({ _id: saId, studentId: studentAId, assignmentId }),
      );

      await expect(
        controller.submitTranslation(saId.toHexString(), { translatedText: 'hack' }, studentB),
      ).rejects.toThrow(ForbiddenException);
      expect(translationsService.submit).not.toHaveBeenCalled();
    });

    it('blocks student before openAt with ForbiddenException', async () => {
      studentAssignmentModel.findById.mockReturnValue(
        createChainableQuery({ _id: saId, studentId: studentAId, assignmentId }),
      );
      assignmentModel.findById.mockReturnValue(
        createChainableQuery({ ...sampleAssignment, openAt: futureOpenAt }),
      );

      await expect(
        controller.submitTranslation(saId.toHexString(), { translatedText: 'early' }, studentA),
      ).rejects.toThrow(ForbiddenException);
      expect(translationsService.submit).not.toHaveBeenCalled();
    });

    it('blocks submitTranslation when not passed (403) or below minTranslationWords (400)', async () => {
      // 1. Not passed -> 403
      studentAssignmentModel.findById.mockReturnValue(
        createChainableQuery({
          _id: saId,
          studentId: studentAId,
          assignmentId,
          status: StudentAssignmentStatus.SUBMITTED,
          bestScore: 60,
          isTargetAchieved: false,
        }),
      );

      await expect(
        controller.submitTranslation(
          saId.toHexString(),
          { translatedText: Array(35).fill('từ').join(' ') },
          studentA,
        ),
      ).rejects.toThrow(ForbiddenException);

      // 2. Passed, but fewer than minTranslationWords (30) -> 400
      studentAssignmentModel.findById.mockReturnValue(
        createChainableQuery({
          _id: saId,
          studentId: studentAId,
          assignmentId,
          status: StudentAssignmentStatus.PASSED,
          bestScore: 85,
          isTargetAchieved: true,
        }),
      );

      await expect(
        controller.submitTranslation(
          saId.toHexString(),
          { translatedText: 'Quá ngắn chỉ có vài từ' },
          studentA,
        ),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('Contextual Vocabulary & ExamTest Metadata Sync', () => {
    it('resolves examTestId, passageId, passages, and passageVocabs on getDetail/getReview/getTranslation when unlocked and hides before openAt', async () => {
      const testId = new Types.ObjectId();
      const part1Id = new Types.ObjectId();
      const part2Id = new Types.ObjectId();
      const vocab1Id = new Types.ObjectId();

      const examTestDoc = {
        _id: testId,
        title: 'Academic Reading Test 1',
        skill: 'READING',
        parts: [
          { _id: part1Id, ordinal: 1, title: 'Passage 1', contentHtml: '<p>Vertical farming text</p>' },
          { _id: part2Id, ordinal: 2, title: 'Passage 2', contentHtml: '<p>Other passage</p>' },
        ],
      };
      examTestModel.findById.mockReturnValue(createChainableQuery(examTestDoc));
      passageVocabModel.find.mockReturnValue(
        createChainableQuery([
          {
            _id: vocab1Id,
            passageId: part1Id.toHexString(),
            testId,
            partNumber: 1,
            word: 'aeroponic',
            partOfSpeech: 'adj',
            meaningVi: 'khí canh',
            order: 0,
          },
        ]),
      );

      const v2Assignment = {
        ...sampleAssignment,
        examTestId: testId,
        exerciseId: testId,
        requiredScope: 'PART',
        requiredPartId: part1Id.toHexString(),
        allowRetake: true,
        strictExamMode: false,
      };

      studentAssignmentModel.findById.mockReturnValue(
        createChainableQuery({
          _id: saId,
          studentId: { _id: studentAId, fullName: 'Student A', email: 'a@test.com' },
          assignmentId: {
            ...v2Assignment,
            courseId: { _id: courseId, code: 'C1', title: 'Course 1', teacherId: teacherAId },
          },
          effectiveDeadlineAt: futureDeadlineAt,
          status: StudentAssignmentStatus.PASSED,
          isTargetAchieved: true,
          bestScore: 90,
        }),
      );
      assignmentModel.findById.mockReturnValue(createChainableQuery(v2Assignment));

      const detail: any = await controller.getDetail(saId.toHexString(), studentA);
      expect(detail.examTestId).toBe(testId.toHexString());
      expect(detail.passageId).toBe(part1Id.toHexString());
      expect(detail.strictExamMode).toBe(false);
      expect(detail.passages).toHaveLength(1);
      expect(detail.passageVocabs).toHaveLength(1);
      expect(detail.passageVocabs[0].word).toBe('aeroponic');

      const review: any = await controller.getReview(saId.toHexString(), studentA);
      expect(review.testId).toBe(testId.toHexString());
      expect(review.passageId).toBe(part1Id.toHexString());
      expect(review.passages).toHaveLength(1);
      expect(review.passageVocabs[0].word).toBe('aeroponic');

      const trans: any = await controller.getTranslation(saId.toHexString(), studentA);
      expect(trans.testId).toBe(testId.toHexString());
      expect(trans.passageId).toBe(part1Id.toHexString());
      expect(trans.passageVocabs[0].word).toBe('aeroponic');

      // Ensure locked pre-openAt assignment hides passages and passageVocabs
      studentAssignmentModel.findById.mockReturnValue(
        createChainableQuery({
          _id: saId,
          studentId: { _id: studentAId, fullName: 'Student A', email: 'a@test.com' },
          assignmentId: {
            ...v2Assignment,
            openAt: futureOpenAt,
            courseId: { _id: courseId, code: 'C1', title: 'Course 1', teacherId: teacherAId },
          },
          effectiveDeadlineAt: futureDeadlineAt,
          status: StudentAssignmentStatus.NOT_STARTED,
        }),
      );
      const lockedDetail: any = await controller.getDetail(saId.toHexString(), studentA);
      expect(lockedDetail.exercise.isLocked).toBe(true);
      expect(lockedDetail.passages).toBeUndefined();
      expect(lockedDetail.passageVocabs).toBeUndefined();

      // DOM-03: strictExamMode && !passed strips passageVocabs on getDetail and blocks getTranslation until passed
      studentAssignmentModel.findById.mockReturnValue(
        createChainableQuery({
          _id: saId,
          studentId: { _id: studentAId, fullName: 'Student A', email: 'a@test.com' },
          assignmentId: {
            ...v2Assignment,
            strictExamMode: true,
            courseId: { _id: courseId, code: 'C1', title: 'Course 1', teacherId: teacherAId },
          },
          effectiveDeadlineAt: futureDeadlineAt,
          status: StudentAssignmentStatus.IN_PROGRESS,
          isTargetAchieved: false,
          bestScore: 40,
        }),
      );
      assignmentModel.findById.mockReturnValue(
        createChainableQuery({ ...v2Assignment, strictExamMode: true }),
      );

      const strictUnpassedDetail: any = await controller.getDetail(saId.toHexString(), studentA);
      expect(strictUnpassedDetail.passed).toBe(false);
      expect(strictUnpassedDetail.passageVocabs).toEqual([]);
      expect(strictUnpassedDetail.passages[0].passageVocabs).toEqual([]);

      await expect(controller.getTranslation(saId.toHexString(), studentA)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('rejects EXCUSED studentAssignment on getDetail and uses gradeObjectiveAnswer in getReview (DOM-05, F-22)', async () => {
      studentAssignmentModel.findById.mockReturnValueOnce(
        createChainableQuery({
          _id: saId,
          studentId: { _id: studentAId, fullName: 'Student A', email: 'a@test.com' },
          assignmentId: {
            ...sampleAssignment,
            courseId: { _id: courseId, code: 'C1', title: 'Course 1', teacherId: teacherAId },
          },
          effectiveDeadlineAt: futureDeadlineAt,
          status: StudentAssignmentStatus.EXCUSED,
        }),
      );
      await expect(controller.getDetail(saId.toHexString(), studentA)).rejects.toThrow(
        ForbiddenException,
      );

      // getReview uses gradeObjectiveAnswer so TFNG shorthand 't' matches 'TRUE'
      const tfngAssignment = {
        ...sampleAssignment,
        exerciseSnapshot: {
          title: 'TFNG Review Parity',
          type: 'reading',
          passScore: 70,
          questions: [
            {
              questionId: 'q-tf',
              type: 'true_false_not_given',
              prompt: 'Is water wet?',
              points: 1,
              answerSpecification: { correctKey: 'TRUE' },
            },
          ],
        },
      };
      studentAssignmentModel.findById.mockReturnValueOnce(
        createChainableQuery({
          _id: saId,
          studentId: studentAId,
          assignmentId: tfngAssignment,
          status: StudentAssignmentStatus.PASSED,
          isTargetAchieved: true,
          bestScore: 100,
        }),
      );
      assignmentModel.findById.mockReturnValueOnce(createChainableQuery(tfngAssignment));
      submissionModel.findOne.mockReturnValueOnce(
        createChainableQuery({
          _id: new Types.ObjectId(),
          scorePercent: 100,
          answers: [{ questionId: 'q-tf', value: 't', awardedPoints: 1 }],
        }),
      );

      const review: any = await controller.getReview(saId.toHexString(), studentA);
      expect(review.items).toHaveLength(1);
      expect(review.items[0].isCorrect).toBe(true);
    });

    it('Fix Round 1 (Critical #3): returns verdict and bilingual segments on GET/PUT/POST /student-assignments/:id/translation*', async () => {
      const multiParaAsg = {
        ...sampleAssignment,
        exerciseSnapshot: {
          ...sampleAssignment.exerciseSnapshot,
          passage: '<p>First paragraph.</p><p>Second paragraph.</p>',
          sampleTranslationHtml: '<p>Đoạn mẫu 1.</p><p>Đoạn mẫu 2.</p>',
          minTranslationWords: 5,
        },
      };
      const existingTr: any = {
        _id: new Types.ObjectId(),
        studentAssignmentId: saId,
        assignmentId,
        studentId: studentAId,
        translatedText: '[A] Bản dịch một.\n\n[B] Bản dịch hai.',
        status: TranslationSubmissionStatus.DRAFT,
        verdict: 'NEEDS_REVISION',
        teacherComment: 'Sửa lại đoạn B.',
        segments: [
          {
            key: 'A',
            sourceHtml: '<p>First paragraph.</p>',
            translatedText: 'Bản dịch một cũ.',
            status: 'DRAFT',
            submittedAt: new Date('2026-12-18T05:00:00.000Z'),
            submittedDatesVn: ['2026-12-18'],
          },
          {
            key: 'B',
            sourceHtml: '<p>Second paragraph.</p>',
            translatedText: 'Bản dịch hai cũ.',
            status: 'DRAFT',
            submittedAt: new Date('2026-12-18T05:00:00.000Z'),
            submittedDatesVn: ['2026-12-18'],
          },
        ],
        markModified: jest.fn(),
        save: jest.fn().mockImplementation(function (this: any) {
          return Promise.resolve(this);
        }),
      };

      studentAssignmentModel.findById.mockReturnValue(
        createChainableQuery({
          _id: saId,
          studentId: studentAId,
          assignmentId: multiParaAsg,
          status: StudentAssignmentStatus.PASSED,
          isTargetAchieved: true,
          bestScore: 90,
        }),
      );
      assignmentModel.findById.mockReturnValue(createChainableQuery(multiParaAsg));
      translationModel.findOne.mockReturnValue(createChainableQuery(existingTr));

      const got: any = await controller.getTranslation(saId.toHexString(), studentA);
      expect(got.verdict).toBe('NEEDS_REVISION');
      expect(got.status).toBe('needs_revision');
      expect(got.sampleTranslationUnlocked).toBe(true);
      expect(got.sampleTranslationHtml).toContain('Đoạn mẫu 1.');
      expect(got.segments.map((s: any) => s.key)).toEqual(['A', 'B']);
      expect(got.segments[0].sampleHtml).toContain('Đoạn mẫu 1.');

      // PUT draft allows editing when verdict === 'NEEDS_REVISION', syncs existing.segments, AND keeps sample unlocked
      const saved: any = await controller.saveTranslationDraft(
        saId.toHexString(),
        { translatedText: '[A] Bản dịch một đã sửa.\n\n[B] Bản dịch hai đã sửa.' },
        studentA,
      );
      expect(saved.verdict).toBe('NEEDS_REVISION');
      expect(saved.segments.map((s: any) => s.key)).toEqual(['A', 'B']);
      expect(saved.segments[0].translatedText).toBe('Bản dịch một đã sửa.');
      expect(saved.segments[1].translatedText).toBe('Bản dịch hai đã sửa.');
      expect(saved.segments[0].submittedDatesVn).toBeUndefined();
      expect(existingTr.markModified).toHaveBeenCalledWith('segments');
      expect(saved.sampleTranslationUnlocked).toBe(true);
      expect(saved.sampleTranslationHtml).toContain('Đoạn mẫu 1.');
      expect(saved.segments[0].sampleHtml).toContain('Đoạn mẫu 1.');

      // POST submit returns segments and immediately unlocks sampleTranslationHtml
      translationsService.submit.mockResolvedValueOnce({
        id: existingTr._id.toHexString(),
        status: TranslationSubmissionStatus.SUBMITTED,
        submittedAt: new Date('2026-12-19T10:00:00.000Z'),
      });
      const submitted: any = await controller.submitTranslation(
        saId.toHexString(),
        { translatedText: '[A] Bản dịch một đã sửa.\n\n[B] Bản dịch hai đã sửa hoàn chỉnh.' },
        studentA,
      );
      expect(submitted.sampleTranslationUnlocked).toBe(true);
      expect(submitted.sampleTranslationHtml).toContain('Đoạn mẫu 1.');
      expect(submitted.segments.map((s: any) => s.key)).toEqual(['A', 'B']);
    });

    it('Fix Round 3 (Important): PUT /student-assignments/:id/translation/draft preserves already-SUBMITTED segment A and syncs top-level draftText', async () => {
      const multiParaAsg = {
        ...sampleAssignment,
        exerciseSnapshot: {
          ...sampleAssignment.exerciseSnapshot,
          passage: '<p>First paragraph.</p><p>Second paragraph.</p>',
          minTranslationWords: 5,
        },
      };
      const existingTr: any = {
        _id: new Types.ObjectId(),
        studentAssignmentId: saId,
        assignmentId,
        studentId: studentAId,
        translatedText: '[A] Bản gốc đoạn A đã nộp.\n\n[B] Nháp B cũ.',
        status: TranslationSubmissionStatus.DRAFT,
        segments: [
          {
            key: 'A',
            sourceHtml: '<p>First paragraph.</p>',
            translatedText: 'Bản gốc đoạn A đã nộp.',
            status: 'SUBMITTED',
            submittedAt: new Date('2026-12-18T05:00:00.000Z'),
            submittedDatesVn: ['2026-12-18'],
          },
          {
            key: 'B',
            sourceHtml: '<p>Second paragraph.</p>',
            translatedText: 'Nháp B cũ.',
            status: 'DRAFT',
            submittedDatesVn: [],
          },
        ],
        markModified: jest.fn(),
        save: jest.fn().mockImplementation(function (this: any) {
          return Promise.resolve(this);
        }),
      };

      studentAssignmentModel.findById.mockReturnValue(
        createChainableQuery({
          _id: saId,
          studentId: studentAId,
          assignmentId: multiParaAsg,
          status: StudentAssignmentStatus.PASSED,
          isTargetAchieved: true,
          bestScore: 90,
        }),
      );
      assignmentModel.findById.mockReturnValue(createChainableQuery(multiParaAsg));
      translationModel.findOne.mockReturnValue(createChainableQuery(existingTr));

      const saved: any = await controller.saveTranslationDraft(
        saId.toHexString(),
        { translatedText: '[A] Tampered A\n\n[B] Updated B' },
        studentA,
      );
      expect(saved.segments.find((s: any) => s.key === 'A').translatedText).toBe(
        'Bản gốc đoạn A đã nộp.',
      );
      expect(saved.segments.find((s: any) => s.key === 'B').translatedText).toBe('Updated B');
      expect(saved.draftText).toContain('Bản gốc đoạn A đã nộp.');
      expect(saved.draftText).not.toContain('Tampered A');
      expect(existingTr.markModified).toHaveBeenCalledWith('segments');
    });

    it('Final Fix Wave (Important #4): submitTranslation checks minTranslationWords against reconciled text with immutable SUBMITTED segments', async () => {
      const multiParaAsg = {
        ...sampleAssignment,
        exerciseSnapshot: {
          ...sampleAssignment.exerciseSnapshot,
          passage: '<p>First paragraph.</p><p>Second paragraph.</p>',
          sampleTranslationHtml: '<p>Đoạn mẫu A.</p><p>Đoạn mẫu B.</p>',
          minTranslationWords: 10,
        },
      };
      studentAssignmentModel.findById.mockReturnValue(
        createChainableQuery({
          _id: saId,
          studentId: studentAId,
          assignmentId: multiParaAsg,
          status: StudentAssignmentStatus.PASSED,
          isTargetAchieved: true,
          bestScore: 90,
        }),
      );
      assignmentModel.findById.mockReturnValue(createChainableQuery(multiParaAsg));

      // Case A: locked [A] carries 9 words; student submits only short [B] -> reconciled has >= 10 words -> succeeds!
      const lockedLongTr: any = {
        _id: new Types.ObjectId(),
        studentAssignmentId: saId,
        assignmentId,
        studentId: studentAId,
        status: TranslationSubmissionStatus.DRAFT,
        segments: [
          {
            key: 'A',
            sourceHtml: '<p>First paragraph.</p>',
            translatedText: 'Một hai ba bốn năm sáu bảy tám chín',
            status: 'SUBMITTED',
            submittedAt: new Date('2026-12-18T05:00:00.000Z'),
            submittedDatesVn: ['2026-12-18'],
          },
          {
            key: 'B',
            sourceHtml: '<p>Second paragraph.</p>',
            translatedText: '',
            status: 'DRAFT',
            submittedDatesVn: [],
          },
        ],
      };
      translationModel.findOne.mockReturnValueOnce(createChainableQuery(lockedLongTr));
      translationsService.submit.mockResolvedValueOnce({
        id: lockedLongTr._id.toHexString(),
        status: TranslationSubmissionStatus.SUBMITTED,
        translatedText: '[A] Một hai ba bốn năm sáu bảy tám chín\n\n[B] mười',
        submittedAt: new Date('2026-12-19T10:00:00.000Z'),
      });
      const ok: any = await controller.submitTranslation(
        saId.toHexString(),
        { translatedText: '[B] mười' },
        studentA,
      );
      expect(ok.sampleTranslationUnlocked).toBe(true);
      expect(ok.draftText).toContain('Một hai ba bốn năm sáu bảy tám chín');

      // Case B: locked [A] has only 2 words; student tampers [A] with 15 fake words -> reconciled < 10 -> 400!
      const lockedShortTr: any = {
        ...lockedLongTr,
        segments: [
          {
            key: 'A',
            sourceHtml: '<p>First paragraph.</p>',
            translatedText: 'Hai từ',
            status: 'SUBMITTED',
            submittedAt: new Date('2026-12-18T05:00:00.000Z'),
            submittedDatesVn: ['2026-12-18'],
          },
          {
            key: 'B',
            sourceHtml: '<p>Second paragraph.</p>',
            translatedText: '',
            status: 'DRAFT',
            submittedDatesVn: [],
          },
        ],
      };
      translationModel.findOne.mockReturnValueOnce(createChainableQuery(lockedShortTr));
      await expect(
        controller.submitTranslation(
          saId.toHexString(),
          {
            translatedText:
              '[A] giả mạo thêm rất nhiều từ để vượt qua giới hạn tối thiểu mười từ\n\n[B] ngắn',
          },
          studentA,
        ),
      ).rejects.toThrow(BadRequestException);
    });
  });
});
