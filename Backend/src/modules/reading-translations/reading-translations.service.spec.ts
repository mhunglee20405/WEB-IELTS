import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { ReadingTranslationsService } from './reading-translations.service';
import { TranslationSubmission } from 'src/database/schemas/translation-submission.schema';
import { ExamTest } from 'src/database/schemas/exam-test.schema';
import { ExamAttempt } from 'src/database/schemas/exam-attempt.schema';
import { Course } from 'src/database/schemas/course.schema';
import { Assignment } from 'src/database/schemas/assignment.schema';
import { StudentAssignment } from 'src/database/schemas/student-assignment.schema';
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
  TranslationSubmissionStatus,
  TranslationVerdict,
  UserRole,
  UserStatus,
} from 'src/database/schemas/enums';

describe('ReadingTranslationsService', () => {
  let service: ReadingTranslationsService;
  let translationModel: any;
  let examTestModel: any;
  let examAttemptModel: any;
  let courseModel: any;
  let assignmentModel: any;
  let studentAssignmentModel: any;
  let enrollmentModel: any;

  const studentAId = new Types.ObjectId();
  const studentBId = new Types.ObjectId();
  const teacherId = new Types.ObjectId();
  const otherTeacherId = new Types.ObjectId();
  const testId = new Types.ObjectId();
  const passage1Id = new Types.ObjectId();
  const passage2Id = new Types.ObjectId();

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

  const teacher = {
    _id: teacherId,
    role: UserRole.TEACHER,
    status: UserStatus.ACTIVE,
  } as unknown as UserDocument;

  const otherTeacher = {
    _id: otherTeacherId,
    role: UserRole.TEACHER,
    status: UserStatus.ACTIVE,
  } as unknown as UserDocument;

  const sampleReadingTest = {
    _id: testId,
    title: 'Reading Test with 2 Passages',
    skill: ExamSkill.READING,
    status: ExamTestStatus.PUBLISHED,
    passScore: 70,
    version: 1,
    translationEnabled: true,
    createdBy: teacherId,
    parts: [
      {
        _id: passage1Id,
        ordinal: 1,
        type: PartType.PASSAGE,
        title: 'Passage 1',
        contentHtml: '<p>Reading text 1</p>',
        questionGroups: [
          {
            _id: new Types.ObjectId(),
            type: ExamQuestionType.TRUE_FALSE_NOT_GIVEN,
            questions: [
              { number: 1, prompt: 'Q1', points: 1, grading: { acceptedKeys: ['TRUE'] } },
            ],
          },
        ],
      },
      {
        _id: passage2Id,
        ordinal: 2,
        type: PartType.PASSAGE,
        title: 'Passage 2',
        contentHtml: '<p>Reading text 2</p>',
        questionGroups: [
          {
            _id: new Types.ObjectId(),
            type: ExamQuestionType.TRUE_FALSE_NOT_GIVEN,
            questions: [
              { number: 2, prompt: 'Q2', points: 1, grading: { acceptedKeys: ['TRUE'] } },
            ],
          },
        ],
      },
    ],
    toObject: () => sampleReadingTest,
  };

  beforeEach(async () => {
    function mockDoc(obj: any) {
      return {
        ...obj,
        _id: obj._id || new Types.ObjectId(),
        save: jest.fn().mockImplementation(function (this: any) {
          return Promise.resolve(this);
        }),
        toObject: jest.fn().mockReturnValue(obj),
      };
    }

    translationModel = jest.fn().mockImplementation((dto) => mockDoc(dto));
    translationModel.findById = jest.fn();
    translationModel.findOne = jest.fn();
    translationModel.find = jest.fn();
    translationModel.countDocuments = jest.fn();

    examTestModel = {
      findById: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue(sampleReadingTest),
      }),
      findOne: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      }),
      find: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue([sampleReadingTest]),
      }),
    };

    examAttemptModel = {
      find: jest.fn(),
    };

    courseModel = {
      find: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue([]) }),
      findById: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue(null) }),
    };

    assignmentModel = {
      find: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue([]) }),
      findOne: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue(null) }),
      findById: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue(null) }),
    };

    studentAssignmentModel = {
      findById: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue(null) }),
    };

    enrollmentModel = {
      find: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue([]) }),
      findOne: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue(null) }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ReadingTranslationsService,
        { provide: getModelToken(TranslationSubmission.name), useValue: translationModel },
        { provide: getModelToken(ExamTest.name), useValue: examTestModel },
        { provide: getModelToken(ExamAttempt.name), useValue: examAttemptModel },
        { provide: getModelToken(Course.name), useValue: courseModel },
        { provide: getModelToken(Assignment.name), useValue: assignmentModel },
        { provide: getModelToken(StudentAssignment.name), useValue: studentAssignmentModel },
        { provide: getModelToken(Enrollment.name), useValue: enrollmentModel },
      ],
    }).compile();

    service = module.get<ReadingTranslationsService>(ReadingTranslationsService);
  });

  describe('getEligibility', () => {
    it('keeps disabled translations locked across eligibility, reading, draft and submission', async () => {
      examTestModel.findById.mockReturnValue({ exec: async () => ({ ...sampleReadingTest, translationEnabled: false }) });
      translationModel.findOne.mockReturnValue({ exec: async () => null });
      const id = testId.toHexString(), part = passage1Id.toHexString();
      const dto = { testId: id, textVi: 'Test' };
      const info = await service.getEligibility(id, undefined, studentA);
      expect(info.passages.map(p => p.unlocked)).toEqual([false, false]);
      await expect(service.getPassageTranslation(part, id, undefined, studentA)).rejects.toThrow(ForbiddenException);
      await expect(service.saveDraft(part, dto, studentA)).rejects.toThrow(ForbiddenException);
      await expect(service.submitTranslation(part, dto, studentA)).rejects.toThrow(ForbiddenException);
    });
    it('returns LOCKED for both passages when student has no passed attempts', async () => {
      examAttemptModel.find.mockReturnValue({
        sort: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([]),
        }),
      });
      translationModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });

      const res = await service.getEligibility(testId.toHexString(), undefined, studentA);
      expect(res.passages[0].unlocked).toBe(false);
      expect(res.passages[0].status).toBe('LOCKED');
      expect(res.passages[1].unlocked).toBe(false);
      expect(res.passages[1].status).toBe('LOCKED');
    });

    it('unlocks ONLY Passage 2 when student passes Passage 2 in PART mode', async () => {
      const passedPartAttempt = {
        _id: new Types.ObjectId(),
        studentId: studentAId,
        testId,
        mode: ExamMode.PART,
        partId: passage2Id.toHexString(),
        status: AttemptStatus.SUBMITTED,
        scopeQuestionIds: ['2'],
        savedAnswers: new Map([['2', 'TRUE']]), // 100% PASS
      };

      examAttemptModel.find.mockReturnValue({
        sort: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([passedPartAttempt]),
        }),
      });
      translationModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });

      const res = await service.getEligibility(testId.toHexString(), undefined, studentA);
      // Passage 1 stays locked
      expect(res.passages[0].unlocked).toBe(false);
      expect(res.passages[0].status).toBe('LOCKED');
      // Passage 2 is unlocked
      expect(res.passages[1].unlocked).toBe(true);
      expect(res.passages[1].status).toBe('DRAFT');
    });

    it('unlocks ALL passages when student passes test in FULL mode', async () => {
      const passedFullAttempt = {
        _id: new Types.ObjectId(),
        studentId: studentAId,
        testId,
        mode: ExamMode.FULL,
        partId: null,
        status: AttemptStatus.SUBMITTED,
        scopeQuestionIds: ['1', '2'],
        savedAnswers: new Map([
          ['1', 'TRUE'],
          ['2', 'TRUE'],
        ]), // 100% PASS
      };

      examAttemptModel.find.mockReturnValue({
        sort: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([passedFullAttempt]),
        }),
      });
      translationModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });

      const res = await service.getEligibility(testId.toHexString(), undefined, studentA);
      expect(res.passages[0].unlocked).toBe(true);
      expect(res.passages[1].unlocked).toBe(true);
    });

    it('uses assignment.targetScorePercent when studentAssignmentId is provided in getEligibility and getPassageTranslation', async () => {
      const saId = new Types.ObjectId();
      const asnId = new Types.ObjectId();
      const customTestId = new Types.ObjectId();
      const customPassageId = new Types.ObjectId();
      const customTest = {
        ...sampleReadingTest,
        _id: customTestId,
        passScore: 70,
        parts: [
          {
            _id: customPassageId,
            ordinal: 1,
            type: PartType.PASSAGE,
            title: 'Passage 1',
            contentHtml: '<p>Text</p>',
            questionGroups: [
              {
                _id: new Types.ObjectId(),
                type: ExamQuestionType.TRUE_FALSE_NOT_GIVEN,
                questions: [
                  { number: 1, prompt: 'Q1', points: 1, grading: { acceptedKeys: ['TRUE'] } },
                  { number: 2, prompt: 'Q2', points: 1, grading: { acceptedKeys: ['TRUE'] } },
                  { number: 3, prompt: 'Q3', points: 1, grading: { acceptedKeys: ['TRUE'] } },
                  { number: 4, prompt: 'Q4', points: 1, grading: { acceptedKeys: ['TRUE'] } },
                ],
              },
            ],
          },
        ],
      };

      examTestModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(customTest),
      });
      // 3/4 = 75% (>= test.passScore 70, < assignment.targetScorePercent 85)
      const attempt75 = {
        _id: new Types.ObjectId(),
        studentId: studentAId,
        testId: customTestId,
        mode: ExamMode.PART,
        partId: customPassageId.toHexString(),
        status: AttemptStatus.SUBMITTED,
        scopeQuestionIds: ['1', '2', '3', '4'],
        savedAnswers: new Map([
          ['1', 'TRUE'],
          ['2', 'TRUE'],
          ['3', 'TRUE'],
          ['4', 'FALSE'],
        ]),
      };
      examAttemptModel.find.mockReturnValue({
        sort: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([attempt75]),
        }),
      });
      translationModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });
      studentAssignmentModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: saId,
          studentId: studentAId,
          assignmentId: asnId,
        }),
      });
      assignmentModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: asnId,
          examTestId: customTestId,
          targetScorePercent: 85,
        }),
      });

      const eligStrict = await service.getEligibility(
        customTestId.toHexString(),
        saId.toHexString(),
        studentA,
      );
      expect(eligStrict.passThresholdPercent).toBe(85);
      expect(eligStrict.passages[0].unlocked).toBe(false);
      expect(eligStrict.passages[0].status).toBe('LOCKED');

      const detailStrict = await service.getPassageTranslation(
        customPassageId.toHexString(),
        customTestId.toHexString(),
        saId.toHexString(),
        studentA,
      );
      expect(detailStrict.unlocked).toBe(false);
      expect(detailStrict.status).toBe('LOCKED');
      expect(detailStrict.passageHtml).toBe('');
      expect(detailStrict.sourceContentHtml).toBe('');

      // Student requesting passage translation for DRAFT test -> 403
      examTestModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({ ...customTest, status: ExamTestStatus.DRAFT }),
      });
      await expect(
        service.getPassageTranslation(
          customPassageId.toHexString(),
          customTestId.toHexString(),
          undefined,
          studentA,
        ),
      ).rejects.toThrow(ForbiddenException);
      examTestModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(customTest),
      });

      await expect(
        service.saveDraft(
          customPassageId.toHexString(),
          {
            testId: customTestId.toHexString(),
            studentAssignmentId: saId.toHexString(),
            textVi: 'Attempt below assignment target',
          },
          studentA,
        ),
      ).rejects.toThrow(ForbiddenException);

      // Lower assignment targetScorePercent (60%) unlocks even when test.passScore is 70%
      assignmentModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: asnId,
          examTestId: customTestId,
          targetScorePercent: 60,
        }),
      });
      const attempt60 = {
        ...attempt75,
        scopeQuestionIds: ['1', '2', '3', '4', '5'],
        savedAnswers: new Map([
          ['1', 'TRUE'],
          ['2', 'TRUE'],
          ['3', 'TRUE'],
          ['4', 'FALSE'],
          ['5', 'FALSE'],
        ]),
      };
      customTest.parts[0].questionGroups[0].questions.push({
        number: 5,
        prompt: 'Q5',
        points: 1,
        grading: { acceptedKeys: ['TRUE'] },
      });
      examAttemptModel.find.mockReturnValue({
        sort: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([attempt60]),
        }),
      });

      const eligRelaxed = await service.getEligibility(
        customTestId.toHexString(),
        saId.toHexString(),
        studentA,
      );
      expect(eligRelaxed.passThresholdPercent).toBe(60);
      expect(eligRelaxed.passages[0].unlocked).toBe(true);
      expect(eligRelaxed.passages[0].status).toBe('DRAFT');
    });
  });

  describe('saveDraft & submitTranslation authorization', () => {
    it('throws 403 TRANSLATION_LOCKED if student attempts to save draft for a locked passage', async () => {
      examAttemptModel.find.mockReturnValue({
        sort: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([]), // no passed attempt
        }),
      });

      await expect(
        service.saveDraft(
          passage1Id.toHexString(),
          {
            testId: testId.toHexString(),
            textVi: 'Bản dịch lậu',
          },
          studentA,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('successfully saves draft and submits translation when passage is unlocked', async () => {
      const passedPartAttempt = {
        _id: new Types.ObjectId(),
        studentId: studentAId,
        testId,
        mode: ExamMode.PART,
        partId: passage1Id.toHexString(),
        status: AttemptStatus.SUBMITTED,
        scopeQuestionIds: ['1'],
        savedAnswers: new Map([['1', 'TRUE']]),
      };

      examAttemptModel.find.mockReturnValue({
        sort: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([passedPartAttempt]),
        }),
      });

      translationModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });

      const draftRes = await service.saveDraft(
        passage1Id.toHexString(),
        {
          testId: testId.toHexString(),
          textVi: 'Bản dịch tiếng Việt hợp lệ',
        },
        studentA,
      );

      expect(draftRes).toBeDefined();
      expect(draftRes.status).toBe('DRAFT');
    });

    it('rejects saveDraft and submitTranslation when translation is already SUBMITTED', async () => {
      const passedPartAttempt = {
        _id: new Types.ObjectId(),
        studentId: studentAId,
        testId,
        mode: ExamMode.PART,
        partId: passage1Id.toHexString(),
        status: AttemptStatus.SUBMITTED,
        scopeQuestionIds: ['1'],
        savedAnswers: new Map([['1', 'TRUE']]),
      };

      examAttemptModel.find.mockReturnValue({
        sort: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([passedPartAttempt]),
        }),
      });

      const submittedDoc = {
        _id: new Types.ObjectId(),
        studentId: studentAId,
        testId,
        passageId: passage1Id.toHexString(),
        translatedText: 'Bản dịch đã nộp',
        status: TranslationSubmissionStatus.SUBMITTED,
        save: jest.fn(),
      };
      translationModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(submittedDoc),
      });

      await expect(
        service.saveDraft(
          passage1Id.toHexString(),
          {
            testId: testId.toHexString(),
            textVi: 'Cố tình ghi đè thành draft',
          },
          studentA,
        ),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.submitTranslation(
          passage1Id.toHexString(),
          {
            testId: testId.toHexString(),
            textVi: 'Cố tình ghi đè bản đã nộp',
          },
          studentA,
        ),
      ).rejects.toThrow(BadRequestException);

      expect(submittedDoc.save).not.toHaveBeenCalled();
    });
  });

  describe('teacher review', () => {
    it('allows teacher to review translation and add feedback', async () => {
      const subDoc = {
        _id: new Types.ObjectId(),
        studentId: studentAId,
        testId,
        passageId: passage1Id.toHexString(),
        translatedText: 'Bản dịch học viên',
        status: TranslationSubmissionStatus.SUBMITTED,
        save: jest.fn().mockImplementation(function (this: any) {
          return Promise.resolve(this);
        }),
      };

      translationModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(subDoc),
      });

      const res = await service.reviewTranslation(
        subDoc._id.toHexString(),
        { teacherComment: 'Rất tốt' },
        teacher,
      );

      expect(res.status).toBe('REVIEWED');
      expect(res.teacherComment).toBe('Rất tốt');
      await expect(service.reviewTranslation(subDoc._id.toHexString(),
        { verdict: TranslationVerdict.NEEDS_REVISION, teacherComment: 'Old tab' }, teacher)).rejects.toMatchObject({ status: 409 });
      expect(subDoc.save).toHaveBeenCalledTimes(1);
    });

    it('rejects reviewing a DRAFT translation with BadRequestException', async () => {
      const subDoc = {
        _id: new Types.ObjectId(),
        studentId: studentAId,
        testId,
        passageId: passage1Id.toHexString(),
        translatedText: 'Nháp chưa nộp',
        status: TranslationSubmissionStatus.DRAFT,
        save: jest.fn(),
      };

      translationModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(subDoc),
      });

      await expect(
        service.reviewTranslation(
          subDoc._id.toHexString(),
          { teacherComment: 'Chưa nộp' },
          teacher,
        ),
      ).rejects.toThrow(
        new BadRequestException('Cannot review a draft translation that has not been submitted'),
      );
    });

    it('rejects teacher who neither owns ExamTest nor teaches a course with an assignment referencing test/student', async () => {
      const subDoc = {
        _id: new Types.ObjectId(),
        studentId: studentAId,
        testId,
        passageId: passage1Id.toHexString(),
        translatedText: 'Bản dịch học viên',
        status: TranslationSubmissionStatus.SUBMITTED,
        save: jest.fn(),
      };

      translationModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(subDoc),
      });
      courseModel.find.mockReturnValue({ exec: jest.fn().mockResolvedValue([]) });

      await expect(
        service.reviewTranslation(
          subDoc._id.toHexString(),
          { teacherComment: 'Unauthorized' },
          otherTeacher,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('allows teacher who owns a course with an assignment referencing that test and enrolled student', async () => {
      const courseId = new Types.ObjectId();
      const subDoc = {
        _id: new Types.ObjectId(),
        studentId: studentAId,
        testId,
        passageId: passage1Id.toHexString(),
        translatedText: 'Bản dịch học viên',
        status: TranslationSubmissionStatus.SUBMITTED,
        save: jest.fn().mockImplementation(function (this: any) {
          return Promise.resolve(this);
        }),
      };

      translationModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(subDoc),
      });
      courseModel.find.mockReturnValue({
        exec: jest.fn().mockResolvedValue([{ _id: courseId, teacherId: otherTeacherId }]),
      });
      assignmentModel.find.mockReturnValue({
        exec: jest.fn().mockResolvedValue([{ _id: new Types.ObjectId(), courseId, examTestId: testId }]),
      });
      enrollmentModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue({ _id: new Types.ObjectId(), courseId, studentId: studentAId }),
      });

      const res = await service.reviewTranslation(
        subDoc._id.toHexString(),
        { teacherComment: 'Duyệt qua khóa học' },
        otherTeacher,
      );

      expect(res.status).toBe('REVIEWED');
    });
  });

  describe('passageId ObjectId validation', () => {
    it('throws NotFoundException instead of CastError when passageId is invalid in getPassageTranslation, saveDraft, submitTranslation', async () => {
      await expect(
        service.getPassageTranslation('invalid-passage-id', undefined, undefined, studentA),
      ).rejects.toThrow(new NotFoundException('Passage not found'));

      await expect(
        service.saveDraft('invalid-passage-id', { textVi: 'test' }, studentA),
      ).rejects.toThrow(new NotFoundException('Passage not found'));

      await expect(
        service.submitTranslation('invalid-passage-id', { textVi: 'test' }, studentA),
      ).rejects.toThrow(new NotFoundException('Passage not found'));

      expect(examTestModel.findOne).not.toHaveBeenCalled();
    });
  });

  describe('findAllForTeacher', () => {
    function setupTranslationFindMock(docs: any[] = []) {
      translationModel.find.mockReturnValue({
        populate: jest.fn().mockReturnValue({
          populate: jest.fn().mockReturnValue({
            sort: jest.fn().mockReturnValue({
              skip: jest.fn().mockReturnValue({
                limit: jest.fn().mockReturnValue({
                  exec: jest.fn().mockResolvedValue(docs),
                }),
              }),
            }),
          }),
        }),
      });
      translationModel.countDocuments.mockReturnValue({
        exec: jest.fn().mockResolvedValue(docs.length),
      });
    }

    it('preserves query.testId filter from DRIFT-04 and restricts teacher to owned/assigned tests', async () => {
      setupTranslationFindMock([]);
      examTestModel.find.mockReturnValue({
        exec: jest.fn().mockResolvedValue([{ _id: testId }]),
      });

      const res = await service.findAllForTeacher({ testId: testId.toHexString() }, teacher);

      expect(res.items).toEqual([]);
      expect(translationModel.find).toHaveBeenCalledWith(
        expect.objectContaining({
          testId,
        }),
      );
      const filterArg = translationModel.find.mock.calls[0][0];
      expect(filterArg.$or).toBeDefined();
    });

    it('returns empty without querying translations if teacher owns no tests and no courses/assignments', async () => {
      examTestModel.find.mockReturnValue({ exec: jest.fn().mockResolvedValue([]) });
      courseModel.find.mockReturnValue({ exec: jest.fn().mockResolvedValue([]) });

      const res = await service.findAllForTeacher({}, teacher);

      expect(res).toEqual({ items: [], total: 0, page: 1, limit: 20, totalPages: 1 });
      expect(translationModel.find).not.toHaveBeenCalled();
    });

    it('rejects invalid courseId and rejects teacher querying unowned courseId', async () => {
      await expect(
        service.findAllForTeacher({ courseId: 'not-valid' }, teacher),
      ).rejects.toThrow(BadRequestException);

      const unownedCourseId = new Types.ObjectId();
      courseModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({ _id: unownedCourseId, teacherId: otherTeacherId }),
      });

      await expect(
        service.findAllForTeacher({ courseId: unownedCourseId.toHexString() }, teacher),
      ).rejects.toThrow(ForbiddenException);
    });

    it('scopes query.courseId by assignments and enrolled students in that course', async () => {
      const courseId = new Types.ObjectId();
      const courseAssignmentId = new Types.ObjectId();
      setupTranslationFindMock([]);

      courseModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({ _id: courseId, teacherId }),
      });
      assignmentModel.find.mockReturnValue({
        exec: jest.fn().mockResolvedValue([
          { _id: courseAssignmentId, courseId, examTestId: testId },
        ]),
      });
      enrollmentModel.find.mockReturnValue({
        exec: jest.fn().mockResolvedValue([{ courseId, studentId: studentAId }]),
      });

      await service.findAllForTeacher({ courseId: courseId.toHexString() }, teacher);

      expect(translationModel.find).toHaveBeenCalledTimes(1);
      const filterArg = translationModel.find.mock.calls[0][0];
      expect(JSON.stringify(filterArg)).toContain(courseAssignmentId.toHexString());
      expect(JSON.stringify(filterArg)).toContain(testId.toHexString());
      expect(JSON.stringify(filterArg)).toContain(studentAId.toHexString());
    });

    it('without courseId, scopes shared assigned tests to enrolled students while keeping authored tests unrestricted by studentId', async () => {
      const courseId = new Types.ObjectId();
      const courseAssignmentId = new Types.ObjectId();
      const sharedTestId = new Types.ObjectId();
      const authoredTestId = new Types.ObjectId();
      setupTranslationFindMock([]);

      examTestModel.find.mockReturnValue({
        exec: jest.fn().mockResolvedValue([{ _id: authoredTestId }]),
      });
      courseModel.find.mockReturnValue({
        exec: jest.fn().mockResolvedValue([{ _id: courseId, teacherId }]),
      });
      assignmentModel.find.mockReturnValue({
        exec: jest.fn().mockResolvedValue([
          { _id: courseAssignmentId, courseId, examTestId: sharedTestId },
        ]),
      });
      enrollmentModel.find.mockReturnValue({
        exec: jest.fn().mockResolvedValue([{ courseId, studentId: studentAId }]),
      });

      await service.findAllForTeacher({}, teacher);

      expect(translationModel.find).toHaveBeenCalledTimes(1);
      const filterArg = translationModel.find.mock.calls[0][0];
      expect(filterArg.$or).toEqual(
        expect.arrayContaining([
          { testId: { $in: [authoredTestId] } },
          { testId: { $in: [sharedTestId] }, studentId: { $in: [studentAId] } },
          { assignmentId: { $in: [courseAssignmentId] } },
        ]),
      );
      expect(filterArg.$or).not.toContainEqual({
        testId: { $in: expect.arrayContaining([sharedTestId]) },
      });
    });

    it('blocks cross-student studentAssignmentId IDOR/E11000 DoS, rejects EXCUSED or mismatched assignment, persists assignmentId for teacher queue, and unlocks via passed StudentAssignment (DOM-01)', async () => {
      const saId = new Types.ObjectId();
      const asnId = new Types.ObjectId();

      // 1. Unlock via passed StudentAssignment even with 0 ExamAttempts
      examAttemptModel.find.mockReturnValue({
        sort: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([]),
        }),
      });
      studentAssignmentModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: saId,
          studentId: studentAId,
          assignmentId: asnId,
          status: StudentAssignmentStatus.PASSED,
          isTargetAchieved: true,
          bestScore: 85,
        }),
      });
      assignmentModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: asnId,
          examTestId: testId,
          targetScorePercent: 70,
        }),
      });
      translationModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });

      // Student B attempting to hijack Student A's studentAssignmentId -> 403 ForbiddenException even with a passed practice attempt
      examAttemptModel.find.mockReturnValueOnce({
        sort: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([
            {
              _id: new Types.ObjectId(),
              studentId: studentBId,
              testId,
              mode: ExamMode.PART,
              partId: passage1Id.toHexString(),
              status: AttemptStatus.SUBMITTED,
              scopeQuestionIds: ['1'],
              savedAnswers: new Map([['1', 'TRUE']]),
            },
          ]),
        }),
      });
      await expect(
        service.saveDraft(
          passage1Id.toHexString(),
          {
            testId: testId.toHexString(),
            studentAssignmentId: saId.toHexString(),
            textVi: 'Hijack attempt causing E11000 DoS on victim',
          },
          studentB,
        ),
      ).rejects.toThrow('You cannot link another student’s assignment');

      // Student A with EXCUSED StudentAssignment -> 403 ForbiddenException
      studentAssignmentModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({
          _id: saId,
          studentId: studentAId,
          assignmentId: asnId,
          status: StudentAssignmentStatus.EXCUSED,
          isTargetAchieved: true,
          bestScore: 90,
        }),
      });
      await expect(
        service.saveDraft(
          passage1Id.toHexString(),
          {
            testId: testId.toHexString(),
            studentAssignmentId: saId.toHexString(),
            textVi: 'Excused homework draft',
          },
          studentA,
        ),
      ).rejects.toThrow(ForbiddenException);

      // Mismatched assignment.examTestId -> rejected
      assignmentModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({
          _id: asnId,
          examTestId: new Types.ObjectId(),
          targetScorePercent: 70,
        }),
      });
      await expect(
        service.saveDraft(
          passage1Id.toHexString(),
          {
            testId: testId.toHexString(),
            studentAssignmentId: saId.toHexString(),
            textVi: 'Wrong test linked to assignment',
          },
          studentA,
        ),
      ).rejects.toThrow(ForbiddenException);

      // Valid Student A saveDraft + submitTranslation unlocks via passed StudentAssignment and saves assignmentId
      const draftRes = await service.saveDraft(
        passage1Id.toHexString(),
        {
          testId: testId.toHexString(),
          studentAssignmentId: saId.toHexString(),
          textVi: 'Bản dịch nháp hợp lệ của học viên A',
        },
        studentA,
      );
      expect(draftRes.status).toBe('DRAFT');
      const createdDraftArg = translationModel.mock.calls[0][0];
      expect(createdDraftArg.assignmentId).toEqual(asnId);
      expect(createdDraftArg.studentAssignmentId).toEqual(saId);

      // Submit also persists assignmentId when upgrading an existing standalone draft
      const existingStandaloneDraft: any = {
        _id: new Types.ObjectId(),
        studentId: studentAId,
        testId,
        passageId: passage1Id.toHexString(),
        translatedText: 'Old standalone draft',
        status: TranslationSubmissionStatus.DRAFT,
        save: jest.fn().mockImplementation(function (this: any) {
          return Promise.resolve(this);
        }),
      };
      translationModel.findOne.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue(existingStandaloneDraft),
      });
      const longText = Array(35).fill('từ').join(' ');
      const submitRes = await service.submitTranslation(
        passage1Id.toHexString(),
        {
          testId: testId.toHexString(),
          studentAssignmentId: saId.toHexString(),
          textVi: longText,
        },
        studentA,
      );
      expect(submitRes.status).toBe('SUBMITTED');
      expect(existingStandaloneDraft.assignmentId).toEqual(asnId);
      expect(existingStandaloneDraft.studentAssignmentId).toEqual(saId);
    });

    it('keeps standalone eligibility locked (< 70%) when student achieved a lower assignment targetScorePercent (50%) with bestScore=60 (AC-11)', async () => {
      const asnId = new Types.ObjectId();
      const saId = new Types.ObjectId();

      examTestModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: testId,
          skill: ExamSkill.READING,
          status: ExamTestStatus.PUBLISHED,
          passScore: 70,
          parts: [
            {
              _id: passage1Id,
              partNumber: 1,
              title: 'Passage 1',
              questionGroups: [
                {
                  type: 'TRUE_FALSE_NOT_GIVEN',
                  questions: [
                    { number: 1, points: 5, grading: { correctAnswers: ['TRUE'] } },
                    { number: 2, points: 5, grading: { correctAnswers: ['FALSE'] } },
                  ],
                },
              ],
            },
          ],
        }),
      });

      // Attempt scored 50% (< 70%), while assignment had targetScorePercent = 50 so StudentAssignment was marked PASSED with bestScore = 60
      examAttemptModel.find.mockReturnValue({
        sort: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([]),
        }),
      });
      assignmentModel.find = jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue([
          {
            _id: asnId,
            examTestId: testId,
            targetScorePercent: 50,
          },
        ]),
      });
      studentAssignmentModel.find = jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue([
          {
            _id: saId,
            studentId: studentAId,
            assignmentId: asnId,
            status: StudentAssignmentStatus.PASSED,
            isTargetAchieved: true,
            bestScore: 60,
          },
        ]),
      });
      translationModel.find = jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue([]),
      });

      const elig = await service.getEligibility(testId.toHexString(), undefined, {
        _id: studentAId,
        role: UserRole.STUDENT,
      } as any);

      expect(elig.passThresholdPercent).toBe(70);
      expect(elig.passages[0].unlocked).toBe(false);
    });
  });

  describe('Task 13: Paragraph A-B-C Segmentation, Immediate Sample Unlock, RETRANSLATION Daily Goal & Teacher Verdict', () => {
    const multiParagraphTestId = new Types.ObjectId();
    const multiParagraphPassageId = new Types.ObjectId();
    const multiParagraphTest = {
      ...sampleReadingTest,
      _id: multiParagraphTestId,
      parts: [
        {
          _id: multiParagraphPassageId,
          ordinal: 1,
          type: PartType.PASSAGE,
          title: 'Passage A-B-C',
          contentHtml:
            '<p>Paragraph alpha about coastal dunes.</p><p>Paragraph beta about mangrove roots.</p><p>Paragraph gamma about tidal lagoons.</p>',
          sampleTranslationHtml:
            '<p>Đoạn A về cồn cát ven biển.</p><p>Đoạn B về rễ rừng ngập mặn.</p><p>Đoạn C về đầm phá thủy triều.</p>',
          minTranslationWords: 10,
          questionGroups: [
            {
              _id: new Types.ObjectId(),
              type: ExamQuestionType.TRUE_FALSE_NOT_GIVEN,
              questions: [
                { number: 1, prompt: 'Q1', points: 1, grading: { acceptedKeys: ['TRUE'] } },
              ],
            },
          ],
        },
      ],
    };

    it('segments passage HTML into A, B, C and unlocks sampleTranslationHtml + segment.sampleHtml immediately on submit without waiting for teacher review', async () => {
      examTestModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(multiParagraphTest),
      });
      examAttemptModel.find.mockReturnValue({
        sort: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([
            {
              _id: new Types.ObjectId(),
              studentId: studentAId,
              testId: multiParagraphTestId,
              mode: ExamMode.PART,
              partId: multiParagraphPassageId.toHexString(),
              status: AttemptStatus.SUBMITTED,
              scopeQuestionIds: ['1'],
              savedAnswers: new Map([['1', 'TRUE']]),
            },
          ]),
        }),
      });
      translationModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });

      const beforeSubmit = await service.getPassageTranslation(
        multiParagraphPassageId.toHexString(),
        multiParagraphTestId.toHexString(),
        undefined,
        studentA,
      );
      expect((beforeSubmit as any).segments.map((s: any) => s.key)).toEqual(['A', 'B', 'C']);
      expect(beforeSubmit.sampleTranslationUnlocked).toBe(false);
      expect(beforeSubmit.sampleTranslationHtml).toBeNull();
      expect((beforeSubmit as any).segments[0].sampleHtml).toBeUndefined();

      const submitRes = await service.submitTranslation(
        multiParagraphPassageId.toHexString(),
        {
          testId: multiParagraphTestId.toHexString(),
          segments: [
            { key: 'A', translatedText: 'Đoạn alpha dịch sang tiếng Việt rất đầy đủ.' },
            { key: 'B', translatedText: 'Đoạn beta dịch về rễ cây ngập mặn tự nhiên.' },
            { key: 'C', translatedText: 'Đoạn gamma dịch về vùng đầm phá ven bờ.' },
          ],
        } as any,
        studentA,
      );

      expect(submitRes.status).toBe('SUBMITTED');
      expect(submitRes.sampleTranslationUnlocked).toBe(true);
      expect(submitRes.sampleTranslationHtml).toContain('Đoạn A về cồn cát ven biển.');
      expect((submitRes as any).segments).toHaveLength(3);
      expect((submitRes as any).segments.map((s: any) => s.status)).toEqual([
        'SUBMITTED',
        'SUBMITTED',
        'SUBMITTED',
      ]);
      expect((submitRes as any).segments[1].sampleHtml).toContain('Đoạn B về rễ rừng ngập mặn.');
    });

    it('allows a previously qualified retranslation student to compare samples before submitting B while C stays editable', async () => {
      const courseId = new Types.ObjectId();
      const dailyGoalModelMock = {
        findOne: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            _id: new Types.ObjectId(),
            courseId,
            type: 'RETRANSLATION',
            status: 'ACTIVE',
            examTestId: multiParagraphTestId,
            passageId: multiParagraphPassageId.toHexString(),
          }),
        }),
      };
      (service as any).dailyGoalModel = dailyGoalModelMock;

      examTestModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(multiParagraphTest),
      });
      // The goal stores eligibility at assignment time.
      examAttemptModel.find.mockReturnValue({
        sort: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([]),
        }),
      });
      enrollmentModel.find.mockReturnValue({
        exec: jest.fn().mockResolvedValue([
          { courseId, studentId: studentAId, status: 'active' },
        ]),
      });
      translationModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });

      const elig = await service.getEligibility(
        multiParagraphTestId.toHexString(),
        undefined,
        studentA,
      );
      expect(elig.passages[0].unlocked).toBe(true);
      expect((elig.passages[0] as any).isRetranslationGoal).toBe(true);

      const opened = await service.getPassageTranslation(
        multiParagraphPassageId.toHexString(),
        multiParagraphTestId.toHexString(),
        undefined,
        studentA,
      );
      expect(opened.unlocked).toBe(true);
      expect((opened as any).isRetranslationGoal).toBe(true);
      expect(dailyGoalModelMock.findOne).toHaveBeenCalledWith(expect.objectContaining({
        eligibleStudentIds: studentAId, startDateVn: { $lte: expect.any(String) }, endDateVn: { $gte: expect.any(String) },
      }));
      expect(opened.sampleTranslationHtml).toBeTruthy();

      // Submit ONLY Paragraph B incrementally
      const incRes = await service.submitTranslation(
        multiParagraphPassageId.toHexString(),
        {
          testId: multiParagraphTestId.toHexString(),
          segmentKey: 'B',
          textVi: 'Bản dịch riêng cho đoạn B về hệ thống rễ rừng ngập mặn.',
        } as any,
        studentA,
      );

      const segA = (incRes as any).segments.find((s: any) => s.key === 'A');
      const segB = (incRes as any).segments.find((s: any) => s.key === 'B');
      const segC = (incRes as any).segments.find((s: any) => s.key === 'C');

      expect(segB.status).toBe('SUBMITTED');
      expect(segB.submittedAt).toBeDefined();
      expect(segB.sampleHtml).toContain('Đoạn B về rễ rừng ngập mặn.');
      expect(segA.status).toBe('DRAFT');
      expect(segA.sampleHtml).toBeTruthy();
      expect(segC.status).toBe('DRAFT');
      expect(segC.sampleHtml).toBeTruthy();
      expect(incRes.status).toBe('DRAFT');
      expect(incRes.sampleTranslationHtml).toBe(opened.sampleTranslationHtml);
    });

    it('backfills submittedDatesVn from legacy submittedAt when resubmitting after NEEDS_REVISION verdict', async () => {
      examTestModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(multiParagraphTest),
      });
      examAttemptModel.find.mockReturnValue({
        sort: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([
            {
              _id: new Types.ObjectId(),
              studentId: studentAId,
              testId: multiParagraphTestId,
              mode: ExamMode.PART,
              partId: multiParagraphPassageId.toHexString(),
              status: AttemptStatus.SUBMITTED,
              scopeQuestionIds: ['1'],
              savedAnswers: new Map([['1', 'TRUE']]),
            },
          ]),
        }),
      });

      const legacySub: any = {
        _id: new Types.ObjectId(),
        studentId: studentAId,
        testId: multiParagraphTestId,
        passageId: multiParagraphPassageId.toHexString(),
        translatedText: 'Old translation submitted yesterday.',
        status: TranslationSubmissionStatus.SUBMITTED,
        submittedAt: new Date('2026-12-10T05:00:00.000Z'), // 2026-12-10 VN
        submittedDatesVn: [],
        save: jest.fn().mockImplementation(function (this: any) {
          return Promise.resolve(this);
        }),
      };
      translationModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(legacySub),
      });

      const reviewRes = await service.reviewTranslation(
        legacySub._id.toHexString(),
        { verdict: 'NEEDS_REVISION', teacherComment: 'Cần dịch sát nghĩa đoạn B hơn.' } as any,
        teacher,
      );
      expect((reviewRes as any).verdict).toBe('NEEDS_REVISION');
      expect(reviewRes.status).toBe('DRAFT');
      expect(legacySub.verdict).toBe('NEEDS_REVISION');

      // Student resubmits now -> legacy date 2026-12-10 must be backfilled into submittedDatesVn
      translationModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(legacySub),
      });
      const resubmitRes = await service.submitTranslation(
        multiParagraphPassageId.toHexString(),
        {
          testId: multiParagraphTestId.toHexString(),
          textVi: 'Bản dịch mới đã chỉnh sửa hoàn chỉnh toàn bộ đoạn văn để đủ độ dài.',
        },
        studentA,
      );
      expect(resubmitRes.status).toBe('SUBMITTED');
      expect(legacySub.submittedDatesVn).toContain('2026-12-10');
      expect(legacySub.submittedDatesVn.length).toBeGreaterThanOrEqual(2);
      expect(legacySub.verdict).toBeUndefined();
    });

    it('Fix Round 1 (Critical #2 & Important #2, #4): blocks overwriting submitted segment A, resets segments on NEEDS_REVISION without premature re-lock, enforces minTranslationWords on final segment, and filters server-side queueTab=reviewed', async () => {
      examTestModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(multiParagraphTest), // minTranslationWords: 10
      });
      examAttemptModel.find.mockReturnValue({
        sort: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([
            {
              _id: new Types.ObjectId(),
              studentId: studentAId,
              testId: multiParagraphTestId,
              mode: ExamMode.PART,
              partId: multiParagraphPassageId.toHexString(),
              status: AttemptStatus.SUBMITTED,
              scopeQuestionIds: ['1'],
              savedAnswers: new Map([['1', 'TRUE']]),
            },
          ]),
        }),
      });

      const subDoc: any = {
        _id: new Types.ObjectId(),
        studentId: studentAId,
        testId: multiParagraphTestId,
        passageId: multiParagraphPassageId.toHexString(),
        translatedText: '[A] Bản gốc đoạn A đã nộp.',
        status: TranslationSubmissionStatus.DRAFT,
        submittedDatesVn: ['2026-12-18'],
        segments: [
          {
            key: 'A',
            sourceHtml: '<p>Paragraph alpha about coastal dunes.</p>',
            translatedText: 'Bản gốc đoạn A đã nộp.',
            status: 'SUBMITTED',
            submittedAt: new Date('2026-12-18T05:00:00.000Z'),
            submittedDatesVn: ['2026-12-18'],
          },
          {
            key: 'B',
            sourceHtml: '<p>Paragraph beta about mangrove roots.</p>',
            translatedText: '',
            status: 'DRAFT',
            submittedDatesVn: [],
          },
          {
            key: 'C',
            sourceHtml: '<p>Paragraph gamma about tidal lagoons.</p>',
            translatedText: '',
            status: 'DRAFT',
            submittedDatesVn: [],
          },
        ],
        save: jest.fn().mockImplementation(function (this: any) {
          return Promise.resolve(this);
        }),
      };
      translationModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(subDoc),
      });

      // 1. Submitting Paragraph B with a tampered dto.segments entry for already-SUBMITTED A must NOT overwrite A!
      await service.submitTranslation(
        multiParagraphPassageId.toHexString(),
        {
          testId: multiParagraphTestId.toHexString(),
          segmentKey: 'B',
          textVi: 'Bản dịch ngắn B',
          segments: [
            { key: 'A', translatedText: 'BỊ GHI ĐÈ TRÁI PHÉP' },
            { key: 'B', translatedText: 'Bản dịch ngắn B' },
          ],
        } as any,
        studentA,
      );
      expect(subDoc.segments.find((s: any) => s.key === 'A').translatedText).toBe(
        'Bản gốc đoạn A đã nộp.',
      );
      expect(subDoc.segments.find((s: any) => s.key === 'A').submittedDatesVn).toEqual([
        '2026-12-18',
      ]);

      // 2. Re-submitting already-SUBMITTED segment A is rejected
      await expect(
        service.submitTranslation(
          multiParagraphPassageId.toHexString(),
          {
            testId: multiParagraphTestId.toHexString(),
            segmentKey: 'A',
            textVi: 'Sửa lậu A',
          } as any,
          studentA,
        ),
      ).rejects.toThrow();

      // 3. Submitting final Paragraph C when total words < minTranslationWords (10) is rejected
      subDoc.segments.find((s: any) => s.key === 'A').translatedText = 'A';
      subDoc.segments.find((s: any) => s.key === 'B').translatedText = 'B';
      await expect(
        service.submitTranslation(
          multiParagraphPassageId.toHexString(),
          {
            testId: multiParagraphTestId.toHexString(),
            segmentKey: 'C',
            textVi: 'C',
          } as any,
          studentA,
        ),
      ).rejects.toThrow(BadRequestException);

      // 4. NEEDS_REVISION resets all segments to DRAFT (preserving submittedDatesVn), so submitting B does NOT prematurely re-lock A & C
      subDoc.status = TranslationSubmissionStatus.SUBMITTED;
      subDoc.segments = subDoc.segments.map((s: any) => ({ ...s, status: 'SUBMITTED' }));
      translationModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(subDoc),
      });
      await service.reviewTranslation(
        subDoc._id.toHexString(),
        { verdict: 'NEEDS_REVISION', teacherComment: 'Dịch lại cả bài.' } as any,
        teacher,
      );
      expect(subDoc.segments.every((s: any) => s.status === 'DRAFT')).toBe(true);
      expect(subDoc.segments.find((s: any) => s.key === 'A').submittedDatesVn).toEqual([
        '2026-12-18',
      ]);

      const afterResubmitB = await service.submitTranslation(
        multiParagraphPassageId.toHexString(),
        {
          testId: multiParagraphTestId.toHexString(),
          segmentKey: 'B',
          textVi: 'Đoạn B đã chỉnh sửa rất đầy đủ chi tiết hơn.',
        } as any,
        studentA,
      );
      expect(afterResubmitB.status).toBe('DRAFT');
      expect((afterResubmitB as any).verdict).toBe('NEEDS_REVISION');
      expect((afterResubmitB as any).segments.find((s: any) => s.key === 'A').status).toBe('DRAFT');
      expect((afterResubmitB as any).segments.find((s: any) => s.key === 'C').status).toBe('DRAFT');

      // 5. Teacher findAllForTeacher with queueTab='reviewed' merges graded $or safely with RBAC scope $or via $and
      examTestModel.find.mockReturnValue({
        exec: jest.fn().mockResolvedValue([{ _id: multiParagraphTestId }]),
      });
      translationModel.find.mockReturnValue({
        populate: jest.fn().mockReturnValue({
          populate: jest.fn().mockReturnValue({
            sort: jest.fn().mockReturnValue({
              skip: jest.fn().mockReturnValue({
                limit: jest.fn().mockReturnValue({
                  exec: jest.fn().mockResolvedValue([]),
                }),
              }),
            }),
          }),
        }),
      });
      translationModel.countDocuments.mockReturnValue({
        exec: jest.fn().mockResolvedValue(0),
      });
      await service.findAllForTeacher({ queueTab: 'reviewed', page: 1, limit: 20 }, teacher);
      const queriedFilter = translationModel.find.mock.calls[0][0];
      expect(queriedFilter.status).toEqual({ $ne: TranslationSubmissionStatus.SUBMITTED });
      expect(Array.isArray(queriedFilter.$and)).toBe(true);
      expect(JSON.stringify(queriedFilter.$and)).toContain('NEEDS_REVISION');
      expect(JSON.stringify(queriedFilter.$and)).toContain('reviewedAt');
      expect(JSON.stringify(queriedFilter.$and)).toContain(multiParagraphTestId.toHexString());
    });

    it('Fix Round 2 (Critical #2 & Important #4): unwraps Mongoose-style subdocuments cleanly on NEEDS_REVISION with markModified and keeps sampleTranslationHtml unlocked during revision', async () => {
      examTestModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(multiParagraphTest),
      });
      examAttemptModel.find.mockReturnValue({
        sort: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([
            {
              _id: new Types.ObjectId(),
              studentId: studentAId,
              testId: multiParagraphTestId,
              mode: ExamMode.PART,
              partId: multiParagraphPassageId.toHexString(),
              status: AttemptStatus.SUBMITTED,
              scopeQuestionIds: ['1'],
              savedAnswers: new Map([['1', 'TRUE']]),
            },
          ]),
        }),
      });

      const makeMongooseLikeSubdoc = (data: Record<string, any>) => {
        const sub = { $__internal: true, _doc: data };
        Object.defineProperty(sub, 'toObject', {
          enumerable: false,
          value: () => ({ ...data }),
        });
        for (const [k, v] of Object.entries(data)) {
          Object.defineProperty(sub, k, {
            enumerable: false,
            get: () => v,
          });
        }
        return sub;
      };

      const rawSegA = {
        key: 'A',
        sourceHtml: '<p>Paragraph alpha about coastal dunes.</p>',
        translatedText: 'Đoạn A cũ.',
        status: 'SUBMITTED',
        submittedAt: new Date('2026-12-18T05:00:00.000Z'),
        submittedDatesVn: ['2026-12-18'],
      };
      const subDoc: any = {
        _id: new Types.ObjectId(),
        studentId: studentAId,
        testId: multiParagraphTestId,
        passageId: multiParagraphPassageId.toHexString(),
        translatedText: '[A] Đoạn A cũ.',
        status: TranslationSubmissionStatus.SUBMITTED,
        submittedAt: new Date('2026-12-18T05:00:00.000Z'),
        submittedDatesVn: ['2026-12-18'],
        segments: [makeMongooseLikeSubdoc(rawSegA)],
        markModified: jest.fn(),
        save: jest.fn().mockImplementation(function (this: any) {
          return Promise.resolve(this);
        }),
      };

      translationModel.findById.mockReturnValue({ exec: jest.fn().mockResolvedValue(subDoc) });
      await service.reviewTranslation(
        subDoc._id.toHexString(),
        { verdict: 'NEEDS_REVISION', teacherComment: 'Dịch lại cho mượt.' } as any,
        teacher,
      );

      expect(subDoc.markModified).toHaveBeenCalledWith('segments');
      expect(subDoc.segments[0]).toEqual({
        key: 'A',
        sourceHtml: '<p>Paragraph alpha about coastal dunes.</p>',
        translatedText: 'Đoạn A cũ.',
        status: 'DRAFT',
        submittedAt: new Date('2026-12-18T05:00:00.000Z'),
        submittedDatesVn: ['2026-12-18'],
      });
      expect('$__internal' in subDoc.segments[0]).toBe(false);

      // GET during NEEDS_REVISION keeps sampleTranslationUnlocked & sampleTranslationHtml true
      translationModel.findOne.mockReturnValue({ exec: jest.fn().mockResolvedValue(subDoc) });
      const openedAfterRev = await service.getPassageTranslation(
        multiParagraphPassageId.toHexString(),
        multiParagraphTestId.toHexString(),
        undefined,
        studentA,
      );
      expect(openedAfterRev.sampleTranslationUnlocked).toBe(true);
      expect(openedAfterRev.sampleTranslationHtml).toContain('Đoạn A về cồn cát ven biển.');
      expect((openedAfterRev as any).segments[0].sampleHtml).toContain('Đoạn A về cồn cát ven biển.');
    });

    it('Fix Round 3 (Important): syncSegmentsFromTranslatedText preserves already-SUBMITTED segment A across saveDraft and full-passage submit', async () => {
      examTestModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(multiParagraphTest),
      });
      examAttemptModel.find.mockReturnValue({
        sort: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([
            {
              _id: new Types.ObjectId(),
              studentId: studentAId,
              testId: multiParagraphTestId,
              mode: ExamMode.PART,
              partId: multiParagraphPassageId.toHexString(),
              status: AttemptStatus.SUBMITTED,
              scopeQuestionIds: ['1'],
              savedAnswers: new Map([['1', 'TRUE']]),
            },
          ]),
        }),
      });

      const subDoc: any = {
        _id: new Types.ObjectId(),
        studentId: studentAId,
        testId: multiParagraphTestId,
        passageId: multiParagraphPassageId.toHexString(),
        translatedText: '[A] Bản gốc đoạn A bất biến.',
        status: TranslationSubmissionStatus.DRAFT,
        submittedDatesVn: ['2026-12-18'],
        segments: [
          {
            key: 'A',
            sourceHtml: '<p>Paragraph alpha about coastal dunes.</p>',
            translatedText: 'Bản gốc đoạn A bất biến.',
            status: 'SUBMITTED',
            submittedAt: new Date('2026-12-18T05:00:00.000Z'),
            submittedDatesVn: ['2026-12-18'],
          },
          {
            key: 'B',
            sourceHtml: '<p>Paragraph beta about mangrove roots.</p>',
            translatedText: 'Nháp B cũ',
            status: 'DRAFT',
            submittedDatesVn: [],
          },
          {
            key: 'C',
            sourceHtml: '<p>Paragraph gamma about tidal lagoons.</p>',
            translatedText: 'Nháp C cũ',
            status: 'DRAFT',
            submittedDatesVn: [],
          },
        ],
        markModified: jest.fn(),
        save: jest.fn().mockImplementation(function (this: any) {
          return Promise.resolve(this);
        }),
      };
      translationModel.findOne.mockReturnValue({ exec: jest.fn().mockResolvedValue(subDoc) });

      // 1. saveDraft with labelled tampered A & updated B preserves A and updates B (and top-level translatedText)
      const draftRes = await service.saveDraft(
        multiParagraphPassageId.toHexString(),
        {
          testId: multiParagraphTestId.toHexString(),
          textVi: '[A] Tampered A\n\n[B] Updated draft B\n\n[C] Updated draft C',
        },
        studentA,
      );
      expect(subDoc.segments.find((s: any) => s.key === 'A').translatedText).toBe(
        'Bản gốc đoạn A bất biến.',
      );
      expect(subDoc.segments.find((s: any) => s.key === 'B').translatedText).toBe(
        'Updated draft B',
      );
      expect(draftRes.textVi).toContain('Bản gốc đoạn A bất biến.');
      expect(draftRes.textVi).not.toContain('Tampered A');

      // 2. Full-passage submit without dto.segments with tampered [A] preserves A & commits B/C
      const submitRes = await service.submitTranslation(
        multiParagraphPassageId.toHexString(),
        {
          testId: multiParagraphTestId.toHexString(),
          textVi: '[A] Tampered A\n\n[B] Final B with enough words.\n\n[C] Final C complete.',
        },
        studentA,
      );
      expect(subDoc.segments.find((s: any) => s.key === 'A').translatedText).toBe(
        'Bản gốc đoạn A bất biến.',
      );
      expect(subDoc.segments.find((s: any) => s.key === 'B').translatedText).toBe(
        'Final B with enough words.',
      );
      expect(submitRes.textVi).toContain('Bản gốc đoạn A bất biến.');
      expect(submitRes.textVi).not.toContain('Tampered A');
    });
  });
});

