import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { TranslationsService } from './translations.service';
import { TranslationsController } from './translations.controller';
import { TranslationSubmission } from 'src/database/schemas/translation-submission.schema';
import { Assignment } from 'src/database/schemas/assignment.schema';
import { Course } from 'src/database/schemas/course.schema';
import { StudentAssignment } from 'src/database/schemas/student-assignment.schema';
import { ExamTest } from 'src/database/schemas/exam-test.schema';
import { User, UserDocument } from 'src/database/schemas/user.schema';
import {
  AssignmentStatus,
  ExamSkill,
  ExerciseType,
  PartType,
  StudentAssignmentStatus,
  TranslationSubmissionStatus,
  UserRole,
  UserStatus,
} from 'src/database/schemas/enums';

describe('TranslationsService', () => {
  let service: TranslationsService;
  let controller: TranslationsController;
  let translationModel: any;
  let assignmentModel: any;
  let courseModel: any;
  let studentAssignmentModel: any;

  const studentId = new Types.ObjectId();
  const teacherId = new Types.ObjectId();
  const assignmentId = new Types.ObjectId();
  const studentAssignmentId = new Types.ObjectId();
  const translationId = new Types.ObjectId();
  const courseId = new Types.ObjectId();

  const studentActor = {
    _id: studentId,
    role: UserRole.STUDENT,
    status: UserStatus.ACTIVE,
  } as unknown as UserDocument;

  const teacherActor = {
    _id: teacherId,
    role: UserRole.TEACHER,
    status: UserStatus.ACTIVE,
  } as unknown as UserDocument;

  const sampleReadingAssignment = {
    _id: assignmentId,
    courseId,
    status: AssignmentStatus.PUBLISHED,
    exerciseSnapshot: {
      title: 'Glass History Reading',
      type: ExerciseType.READING,
      passage: 'Glass was first manufactured in Mesopotamia...',
    },
  };

  const sampleStudentAssignment = {
    _id: studentAssignmentId,
    assignmentId,
    studentId,
    status: StudentAssignmentStatus.PASSED,
    isTargetAchieved: true,
    bestScore: 85,
  };

  const VALID_LONG_TRANSLATION =
    'Kính được sản xuất lần đầu tiên tại vùng Lưỡng Hà cổ đại cách đây hàng ngàn năm và dần trở thành vật liệu quan trọng trong kiến trúc hiện đại cũng như công nghệ quang học tiên tiến ngày nay.';

  beforeEach(async () => {
    function MockTranslationInstance(dto: any) {
      Object.assign(this, dto);
      this._id = translationId;
      this.status = dto.status || TranslationSubmissionStatus.SUBMITTED;
      this.save = jest.fn().mockResolvedValue(this);
      this.toObject = jest.fn().mockReturnValue({ ...this });
    }

    translationModel = MockTranslationInstance;
    translationModel.find = jest.fn();
    translationModel.findOne = jest.fn();
    translationModel.findById = jest.fn();
    translationModel.countDocuments = jest.fn();

    assignmentModel = {
      findById: jest.fn(),
    };

    courseModel = {
      findById: jest.fn(),
    };

    studentAssignmentModel = {
      findOne: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [TranslationsController],
      providers: [
        TranslationsService,
        { provide: getModelToken(TranslationSubmission.name), useValue: translationModel },
        { provide: getModelToken(Assignment.name), useValue: assignmentModel },
        { provide: getModelToken(Course.name), useValue: courseModel },
        { provide: getModelToken(StudentAssignment.name), useValue: studentAssignmentModel },
      ],
    }).compile();

    service = module.get<TranslationsService>(TranslationsService);
    controller = module.get<TranslationsController>(TranslationsController);
  });

  describe('submit', () => {
    it('throws ForbiddenException if actor is a teacher', async () => {
      await expect(
        service.submit(
          assignmentId.toHexString(),
          { translatedText: 'Bản dịch thử nghiệm...' },
          teacherActor,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('throws BadRequestException if assignment is not READING', async () => {
      assignmentModel.findById.mockReturnValue({
        select: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            ...sampleReadingAssignment,
            exerciseSnapshot: {
              ...sampleReadingAssignment.exerciseSnapshot,
              type: ExerciseType.LISTENING,
            },
          }),
        }),
      });

      await expect(
        service.submit(
          assignmentId.toHexString(),
          { translatedText: 'Bản dịch thử nghiệm...' },
          studentActor,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('submits translation successfully for student', async () => {
      assignmentModel.findById.mockReturnValue({
        select: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(sampleReadingAssignment),
        }),
      });

      studentAssignmentModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(sampleStudentAssignment),
      });

      translationModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });

      const res = await service.submit(
        assignmentId.toHexString(),
        { translatedText: VALID_LONG_TRANSLATION },
        studentActor,
      );

      expect(res).toBeDefined();
      expect(res.translatedText).toContain('Lưỡng Hà');
      expect(res.status).toBe(TranslationSubmissionStatus.SUBMITTED);
      expect(res.originalPassage).toContain('Mesopotamia');
    });

    it('rejects submit when student has not passed the assignment (403) or word count < minTranslationWords (400)', async () => {
      assignmentModel.findById.mockReturnValue({
        select: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(sampleReadingAssignment),
        }),
      });
      studentAssignmentModel.findOne.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({
          _id: studentAssignmentId,
          assignmentId,
          studentId,
          status: StudentAssignmentStatus.SUBMITTED,
          isTargetAchieved: false,
          bestScore: 50,
        }),
      });

      await expect(
        service.submit(
          assignmentId.toHexString(),
          { translatedText: VALID_LONG_TRANSLATION },
          studentActor,
        ),
      ).rejects.toThrow(ForbiddenException);

      studentAssignmentModel.findOne.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue(sampleStudentAssignment),
      });
      translationModel.findOne.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue(null),
      });

      await expect(
        service.submit(
          assignmentId.toHexString(),
          { translatedText: 'Bản dịch quá ngắn không đủ số từ tối thiểu.' },
          studentActor,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects downgrading or overwriting an already SUBMITTED or REVIEWED translation', async () => {
      assignmentModel.findById.mockReturnValue({
        select: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(sampleReadingAssignment),
        }),
      });
      studentAssignmentModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(sampleStudentAssignment),
      });

      const existingSubmitted = {
        _id: translationId,
        studentAssignmentId,
        assignmentId,
        studentId,
        translatedText: 'Bản dịch đã nộp',
        status: TranslationSubmissionStatus.SUBMITTED,
        save: jest.fn(),
      };
      translationModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(existingSubmitted),
      });

      await expect(
        service.submit(
          assignmentId.toHexString(),
          {
            translatedText: 'Cố tình hoàn tác về draft',
            status: TranslationSubmissionStatus.DRAFT,
          },
          studentActor,
        ),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.submit(
          assignmentId.toHexString(),
          {
            translatedText: VALID_LONG_TRANSLATION,
            status: TranslationSubmissionStatus.SUBMITTED,
          },
          studentActor,
        ),
      ).rejects.toThrow(BadRequestException);

      expect(existingSubmitted.save).not.toHaveBeenCalled();
    });

    it('preserves DRAFT -> DRAFT and DRAFT -> SUBMITTED transitions', async () => {
      assignmentModel.findById.mockReturnValue({
        select: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(sampleReadingAssignment),
        }),
      });
      studentAssignmentModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(sampleStudentAssignment),
      });

      const existingDraft: any = {
        _id: translationId,
        studentAssignmentId,
        assignmentId,
        studentId,
        translatedText: 'Nháp ban đầu',
        status: TranslationSubmissionStatus.DRAFT,
        save: jest.fn().mockImplementation(function (this: any) {
          return Promise.resolve(this);
        }),
        toObject: function () {
          return { ...this };
        },
      };
      translationModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(existingDraft),
      });

      const draftRes = await service.submit(
        assignmentId.toHexString(),
        {
          translatedText: 'Nháp cập nhật mới nhất...',
          status: TranslationSubmissionStatus.DRAFT,
        },
        studentActor,
      );
      expect(draftRes.status).toBe(TranslationSubmissionStatus.DRAFT);

      const submittedRes = await service.submit(
        assignmentId.toHexString(),
        {
          translatedText: VALID_LONG_TRANSLATION,
          status: TranslationSubmissionStatus.SUBMITTED,
        },
        studentActor,
      );
      expect(submittedRes.status).toBe(TranslationSubmissionStatus.SUBMITTED);
      expect(existingDraft.save).toHaveBeenCalledTimes(2);
    });
  });

  describe('review', () => {
    it('allows course teacher to review and comment on student translation', async () => {
      const mockDoc: any = {
        _id: translationId,
        assignmentId,
        studentId,
        translatedText: 'Bản dịch tiếng Việt...',
        status: TranslationSubmissionStatus.SUBMITTED,
        save: jest.fn().mockImplementation(function () {
          return Promise.resolve(this);
        }),
        toObject: function () {
          return { ...this };
        },
      };

      translationModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(mockDoc),
      });

      assignmentModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(sampleReadingAssignment),
      });

      courseModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: courseId,
          teacherId,
        }),
      });

      const res = await service.review(
        translationId.toHexString(),
        { teacherComment: 'Bản dịch rất tốt, văn phong mạch lạc.' },
        teacherActor,
      );

      expect(res.status).toBe(TranslationSubmissionStatus.REVIEWED);
      expect(res.teacherComment).toBe('Bản dịch rất tốt, văn phong mạch lạc.');
      expect(res.reviewedBy).toBe(teacherId.toHexString());
    });

    it('fails closed (403) when teacher reviews a submission without assignmentId or proven test/course ownership', async () => {
      const orphanSubmission: any = {
        _id: translationId,
        studentId,
        testId: new Types.ObjectId(),
        translatedText: 'Exam V2 translation without assignmentId',
        status: TranslationSubmissionStatus.SUBMITTED,
        save: jest.fn(),
      };
      translationModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(orphanSubmission),
      });
      courseModel.find = jest.fn().mockReturnValue({
        select: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([]),
        }),
        exec: jest.fn().mockResolvedValue([]),
      });

      await expect(
        service.review(
          translationId.toHexString(),
          { teacherComment: 'Unauthorized cross-teacher review' },
          teacherActor,
        ),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('findMine', () => {
    it('omits passage before assignment.openAt so passage is not leaked early', async () => {
      const futureOpenAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
      assignmentModel.findById.mockReturnValue({
        select: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            ...sampleReadingAssignment,
            openAt: futureOpenAt,
          }),
        }),
      });
      studentAssignmentModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(sampleStudentAssignment),
      });
      translationModel.findOne.mockReturnValue({
        populate: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(null),
        }),
      });

      const res: any = await service.findMine(assignmentId.toHexString(), studentActor);

      expect(res.passage).toBeUndefined();
      expect(res.originalPassage).toBeUndefined();
    });

    it('omits originalPassage when a submission exists before assignment.openAt', async () => {
      const futureOpenAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
      assignmentModel.findById.mockReturnValue({
        select: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            ...sampleReadingAssignment,
            openAt: futureOpenAt,
          }),
        }),
      });
      studentAssignmentModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(sampleStudentAssignment),
      });
      translationModel.findOne.mockReturnValue({
        populate: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            _id: translationId,
            studentAssignmentId,
            assignmentId,
            studentId,
            translatedText: 'Draft',
            status: TranslationSubmissionStatus.DRAFT,
            toObject: function () {
              return { ...this };
            },
          }),
        }),
      });

      const res: any = await service.findMine(assignmentId.toHexString(), studentActor);

      expect(res.originalPassage).toBeUndefined();
    });

    it('returns passage when now >= assignment.openAt', async () => {
      const pastOpenAt = new Date(Date.now() - 60 * 60 * 1000);
      assignmentModel.findById.mockReturnValue({
        select: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            ...sampleReadingAssignment,
            openAt: pastOpenAt,
          }),
        }),
      });
      studentAssignmentModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(sampleStudentAssignment),
      });
      translationModel.findOne.mockReturnValue({
        populate: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(null),
        }),
      });

      const res: any = await service.findMine(assignmentId.toHexString(), studentActor);

      expect(res.passage).toContain('Mesopotamia');
    });
  });

  describe('TranslationsController.reviewPost', () => {
    it('forwards decision to translationsService.review so needs_revision resets status to DRAFT', async () => {
      const mockDoc: any = {
        _id: translationId,
        assignmentId,
        studentId,
        translatedText: 'Bản dịch cần sửa',
        status: TranslationSubmissionStatus.SUBMITTED,
        save: jest.fn().mockImplementation(function () {
          return Promise.resolve(this);
        }),
        toObject: function () {
          return { ...this };
        },
      };

      translationModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(mockDoc),
      });
      assignmentModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(sampleReadingAssignment),
      });
      courseModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: courseId,
          teacherId,
        }),
      });

      const res = await controller.reviewPost(
        translationId.toHexString(),
        { feedback: 'Cần sửa lại đoạn 2', decision: 'needs_revision' },
        teacherActor,
      );

      expect(res.status).toBe(TranslationSubmissionStatus.DRAFT);
      expect(res.teacherComment).toBe('Cần sửa lại đoạn 2');
    });
  });

  describe('GET /translations/teacher-queue (batched single-call)', () => {
    const adminActor = {
      _id: new Types.ObjectId(),
      role: UserRole.ADMIN,
      status: UserStatus.ACTIVE,
    } as unknown as UserDocument;

    it('rejects student actor with ForbiddenException', async () => {
      await expect(
        (controller as any).getTeacherQueue({}, studentActor),
      ).rejects.toThrow(ForbiddenException);
    });

    it('returns empty paginated result when teacher owns no courses', async () => {
      courseModel.find = jest.fn().mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue([]) }),
          exec: jest.fn().mockResolvedValue([]),
        }),
        exec: jest.fn().mockResolvedValue([]),
      });

      const res = await (controller as any).getTeacherQueue({ page: 1, limit: 50 }, teacherActor);
      expect(res).toEqual({
        items: [],
        total: 0,
        page: 1,
        limit: 50,
        totalPages: 0,
      });
    });

    it('aggregates multi-student Reading translation queue with batched $in queries (zero N+1) and sorts by review priority', async () => {
      const course1Id = new Types.ObjectId();
      const course2Id = new Types.ObjectId();
      const examTestId = new Types.ObjectId();
      const partId = new Types.ObjectId();
      const asg1Id = new Types.ObjectId();
      const asg2Id = new Types.ObjectId();
      const listeningAsgId = new Types.ObjectId();

      const stu1Id = new Types.ObjectId();
      const stu2Id = new Types.ObjectId();
      const stu3Id = new Types.ObjectId();
      const stu4Id = new Types.ObjectId();

      const sa1Id = new Types.ObjectId();
      const sa2Id = new Types.ObjectId();
      const sa3Id = new Types.ObjectId();
      const sa4Id = new Types.ObjectId();

      const trReviewedId = new Types.ObjectId();
      const trDraftId = new Types.ObjectId();
      const trNeedsRevisionId = new Types.ObjectId();
      const trSubmittedId = new Types.ObjectId();

      const makeQueryChain = (data: any) => {
        const chain: any = {
          select: jest.fn().mockImplementation(() => chain),
          lean: jest.fn().mockImplementation(() => chain),
          sort: jest.fn().mockImplementation(() => chain),
          exec: jest.fn().mockResolvedValue(data),
        };
        return chain;
      };

      const batchCourseModel = {
        find: jest.fn().mockReturnValue(
          makeQueryChain([
            { _id: course1Id, code: 'IELTS-R1', title: 'IELTS Reading 6.5', teacherId },
            { _id: course2Id, code: 'IELTS-R2', title: 'IELTS Reading 7.5', teacherId },
          ]),
        ),
      };

      const batchAssignmentModel = {
        find: jest.fn().mockReturnValue(
          makeQueryChain([
            {
              _id: asg1Id,
              courseId: course1Id,
              exerciseId: examTestId,
              examTestId,
              title: 'Assignment 1 — Marine Biology',
              assignedDate: '2026-12-01',
              openAt: new Date('2026-12-01T00:00:00.000Z'),
              deadlineAt: new Date('2026-12-05T16:59:59.000Z'),
              targetScorePercent: 75,
              status: AssignmentStatus.PUBLISHED,
            },
            {
              _id: asg2Id,
              courseId: course2Id,
              exerciseId: new Types.ObjectId(),
              title: 'Assignment 2 — Ancient Glass',
              assignedDate: '2026-12-02',
              openAt: new Date('2026-12-02T00:00:00.000Z'),
              deadlineAt: new Date('2026-12-06T16:59:59.000Z'),
              targetScorePercent: 70,
              status: AssignmentStatus.PUBLISHED,
              exerciseSnapshot: {
                title: 'Ancient Glass Snapshot',
                type: ExerciseType.READING,
                passage: '<p>Glass was crafted in Mesopotamia.</p>',
                sampleTranslationHtml: '<p>Thủy tinh được chế tác tại Lưỡng Hà.</p>',
              },
            },
            {
              _id: listeningAsgId,
              courseId: course1Id,
              exerciseId: new Types.ObjectId(),
              title: 'Listening Only',
              status: AssignmentStatus.PUBLISHED,
              exerciseSnapshot: {
                title: 'Listening Sec 1',
                type: ExerciseType.LISTENING,
              },
            },
          ]),
        ),
      };

      const batchExamTestModel = {
        find: jest.fn().mockReturnValue(
          makeQueryChain([
            {
              _id: examTestId,
              title: 'Cambridge 18 Reading Test 1',
              skill: ExamSkill.READING,
              passScore: 75,
              parts: [
                {
                  _id: partId,
                  ordinal: 1,
                  type: PartType.PASSAGE,
                  title: 'Passage 1: Deep Sea Bioluminescence',
                  contentHtml: '<p>Deep sea organisms emit light.</p>',
                  sampleTranslationHtml: '<p>Sinh vật biển sâu phát sáng.</p>',
                },
              ],
            },
          ]),
        ),
      };

      const batchTranslationModel = {
        find: jest.fn().mockReturnValue(
          makeQueryChain([
            {
              _id: trReviewedId,
              studentAssignmentId: sa1Id,
              assignmentId: asg1Id,
              studentId: stu1Id,
              passageId: partId.toHexString(),
              translatedText: 'Bản dịch đã duyệt',
              status: TranslationSubmissionStatus.REVIEWED,
              submittedAt: new Date('2026-12-03T10:00:00.000Z'),
              reviewedAt: new Date('2026-12-03T12:00:00.000Z'),
              teacherComment: 'Tốt lắm!',
            },
            {
              _id: trDraftId,
              studentAssignmentId: sa2Id,
              assignmentId: asg2Id,
              studentId: stu2Id,
              translatedText: 'Bản nháp đang viết dở',
              status: TranslationSubmissionStatus.DRAFT,
            },
            {
              _id: trNeedsRevisionId,
              studentAssignmentId: sa3Id,
              assignmentId: asg1Id,
              studentId: stu3Id,
              passageId: partId.toHexString(),
              translatedText: 'Bản dịch cần chỉnh sửa',
              status: TranslationSubmissionStatus.DRAFT,
              submittedAt: new Date('2026-12-03T11:00:00.000Z'),
              reviewedAt: new Date('2026-12-03T13:00:00.000Z'),
              teacherComment: 'Cần dịch sát nghĩa câu 2 hơn',
            },
            {
              _id: trSubmittedId,
              studentAssignmentId: sa4Id,
              assignmentId: asg2Id,
              studentId: stu4Id,
              translatedText: 'Bản dịch mới nộp chờ chấm',
              status: TranslationSubmissionStatus.SUBMITTED,
              submittedAt: new Date('2026-12-04T08:30:00.000Z'),
            },
          ]),
        ),
      };

      const batchStudentAssignmentModel = {
        find: jest.fn().mockReturnValue(
          makeQueryChain([
            {
              _id: sa1Id,
              assignmentId: asg1Id,
              studentId: stu1Id,
              effectiveDeadlineAt: new Date('2026-12-05T16:59:59.000Z'),
              status: StudentAssignmentStatus.PASSED,
              bestScore: 90,
              attemptsCount: 2,
              isTargetAchieved: true,
            },
            {
              _id: sa2Id,
              assignmentId: asg2Id,
              studentId: stu2Id,
              effectiveDeadlineAt: new Date('2026-12-06T16:59:59.000Z'),
              status: StudentAssignmentStatus.PASSED,
              bestScore: 80,
              attemptsCount: 1,
              isTargetAchieved: true,
            },
            {
              _id: sa3Id,
              assignmentId: asg1Id,
              studentId: stu3Id,
              effectiveDeadlineAt: new Date('2026-12-05T16:59:59.000Z'),
              status: StudentAssignmentStatus.PASSED,
              bestScore: 78,
              attemptsCount: 3,
              isTargetAchieved: true,
            },
            {
              _id: sa4Id,
              assignmentId: asg2Id,
              studentId: stu4Id,
              effectiveDeadlineAt: new Date('2026-12-06T16:59:59.000Z'),
              status: StudentAssignmentStatus.PASSED,
              bestScore: 88,
              attemptsCount: 1,
              isTargetAchieved: true,
            },
          ]),
        ),
      };

      const batchUserModel = {
        find: jest.fn().mockReturnValue(
          makeQueryChain([
            { _id: stu1Id, fullName: 'Nguyễn Văn A', email: 'a@ielts.local' },
            { _id: stu2Id, fullName: 'Trần Thị B', email: 'b@ielts.local' },
            { _id: stu3Id, fullName: 'Lê Văn C', email: 'c@ielts.local' },
            { _id: stu4Id, fullName: 'Phạm Thị D', email: 'd@ielts.local' },
          ]),
        ),
      };

      const queueModule: TestingModule = await Test.createTestingModule({
        controllers: [TranslationsController],
        providers: [
          TranslationsService,
          { provide: getModelToken(TranslationSubmission.name), useValue: batchTranslationModel },
          { provide: getModelToken(Assignment.name), useValue: batchAssignmentModel },
          { provide: getModelToken(Course.name), useValue: batchCourseModel },
          { provide: getModelToken(StudentAssignment.name), useValue: batchStudentAssignmentModel },
          { provide: getModelToken(ExamTest.name), useValue: batchExamTestModel },
          { provide: getModelToken(User.name), useValue: batchUserModel },
        ],
      }).compile();

      const queueController = queueModule.get<TranslationsController>(TranslationsController);

      const res = await (queueController as any).getTeacherQueue(
        { page: 1, limit: 50 },
        teacherActor,
      );

      // Zero N+1 assertion: each collection queried strictly once!
      expect(batchCourseModel.find).toHaveBeenCalledTimes(1);
      expect(batchAssignmentModel.find).toHaveBeenCalledTimes(1);
      expect(batchExamTestModel.find).toHaveBeenCalledTimes(1);
      expect(batchTranslationModel.find).toHaveBeenCalledTimes(1);
      expect(batchStudentAssignmentModel.find).toHaveBeenCalledTimes(1);
      expect(batchUserModel.find).toHaveBeenCalledTimes(1);

      expect(res.total).toBe(4);
      expect(res.page).toBe(1);
      expect(res.limit).toBe(50);
      expect(res.totalPages).toBe(1);
      expect(res.items).toHaveLength(4);

      // Priority order: submitted -> needs_revision -> draft -> reviewed
      expect(res.items.map((it: any) => it.workspace.status)).toEqual([
        'submitted',
        'needs_revision',
        'draft',
        'reviewed',
      ]);

      // Verify exact summary + workspace contract on top submitted item (stu4 / asg2)
      const first = res.items[0];
      expect(first.summary).toEqual(
        expect.objectContaining({
          studentAssignmentId: sa4Id.toHexString(),
          assignmentId: asg2Id.toHexString(),
          title: 'Assignment 2 — Ancient Glass',
          assignmentTitle: 'Assignment 2 — Ancient Glass',
          openAt: '2026-12-02T00:00:00.000Z',
          dueAt: '2026-12-06T16:59:59.000Z',
          effectiveDueAt: '2026-12-06T16:59:59.000Z',
          timezone: 'Asia/Ho_Chi_Minh',
          attemptsCount: 1,
          passThreshold: 70,
          passed: true,
          answerReviewUnlocked: true,
          penaltyApplied: false,
          courseId: course2Id.toHexString(),
          courseTitle: 'IELTS Reading 7.5',
          studentId: stu4Id.toHexString(),
          studentName: 'Phạm Thị D',
          studentEmail: 'd@ielts.local',
          exerciseType: 'reading',
          assignedDate: '2026-12-02',
          bestScore: 88,
          targetScorePercent: 70,
          attemptCount: 1,
          isTargetAchieved: true,
          translationAvailable: true,
          translationStatus: 'submitted',
        }),
      );
      expect(first.workspace).toEqual(
        expect.objectContaining({
          translationId: trSubmittedId.toHexString(),
          studentAssignmentId: sa4Id.toHexString(),
          assignmentId: asg2Id.toHexString(),
          passageTitle: 'Ancient Glass Snapshot',
          passageHtml: '<p>Glass was crafted in Mesopotamia.</p>',
          sampleTranslationHtml: '<p>Thủy tinh được chế tác tại Lưỡng Hà.</p>',
          sampleTranslationUnlocked: true,
          status: 'submitted',
          draftText: 'Bản dịch mới nộp chờ chấm',
          submittedText: 'Bản dịch mới nộp chờ chấm',
        }),
      );

      // Verify ExamTest passage resolution & feedback on needs_revision item (stu3 / asg1)
      const second = res.items[1];
      expect(second.summary.studentName).toBe('Lê Văn C');
      expect(second.workspace).toEqual(
        expect.objectContaining({
          translationId: trNeedsRevisionId.toHexString(),
          passageId: partId.toHexString(),
          passageTitle: 'Passage 1: Deep Sea Bioluminescence',
          passageHtml: '<p>Deep sea organisms emit light.</p>',
          sampleTranslationHtml: '<p>Sinh vật biển sâu phát sáng.</p>',
          sampleTranslationUnlocked: true,
          status: 'needs_revision',
          teacherFeedback: 'Cần dịch sát nghĩa câu 2 hơn',
        }),
      );

      // Verify admin actor + status filter ('needs_revision') + pagination
      const filteredRes = await (queueController as any).getTeacherQueue(
        { status: 'needs_revision', page: 1, limit: 10 },
        adminActor,
      );
      expect(filteredRes.total).toBe(1);
      expect(filteredRes.items).toHaveLength(1);
      expect(filteredRes.items[0].workspace.translationId).toBe(trNeedsRevisionId.toHexString());
    });
  });

  describe('Task 13: review verdict & immediate sample unlock + bilingual segments', () => {
    it('records verdict APPROVED and NEEDS_REVISION alongside teacherComment and allows resubmission after NEEDS_REVISION with submittedDatesVn backfill', async () => {
      const mockDoc: any = {
        _id: translationId,
        assignmentId,
        studentAssignmentId,
        studentId,
        translatedText: VALID_LONG_TRANSLATION,
        status: TranslationSubmissionStatus.SUBMITTED,
        submittedAt: new Date('2026-12-11T03:00:00.000Z'), // 2026-12-11 VN
        submittedDatesVn: [],
        save: jest.fn().mockImplementation(function (this: any) {
          return Promise.resolve(this);
        }),
        toObject: function () {
          return { ...this };
        },
      };

      translationModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(mockDoc),
      });
      assignmentModel.findById.mockReturnValue({
        select: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            ...sampleReadingAssignment,
            exerciseSnapshot: {
              ...sampleReadingAssignment.exerciseSnapshot,
              passage: '<p>First English paragraph.</p><p>Second English paragraph.</p>',
              sampleTranslationHtml: '<p>Đoạn mẫu 1.</p><p>Đoạn mẫu 2.</p>',
            },
          }),
        }),
        exec: jest.fn().mockResolvedValue(sampleReadingAssignment),
      });
      courseModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({ _id: courseId, teacherId }),
      });

      const needsRev = await service.review(
        translationId.toHexString(),
        { verdict: 'NEEDS_REVISION', teacherComment: 'Xem lại câu 2.' } as any,
        teacherActor,
      );
      expect(needsRev.verdict).toBe('NEEDS_REVISION');
      expect(needsRev.status).toBe(TranslationSubmissionStatus.DRAFT);
      expect(needsRev.sampleTranslationUnlocked).toBe(true);
      expect(needsRev.teacherComment).toBe('Xem lại câu 2.');

      // findMine keeps sampleTranslationUnlocked=true and non-null sampleTranslationHtml during NEEDS_REVISION
      studentAssignmentModel.findOne.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue(sampleStudentAssignment),
      });
      translationModel.findOne.mockReturnValueOnce({
        populate: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(mockDoc),
        }),
      });
      const mineNeedsRev: any = await service.findMine(assignmentId.toHexString(), studentActor);
      expect(mineNeedsRev.sampleTranslationUnlocked).toBe(true);
      expect(mineNeedsRev.sampleTranslationHtml).toContain('Đoạn mẫu 1.');

      // Student can resubmit and immediately gets sampleTranslationHtml unlocked + backfills 2026-12-11
      studentAssignmentModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(sampleStudentAssignment),
      });
      translationModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(mockDoc),
      });
      const resubmitted = await service.submit(
        assignmentId.toHexString(),
        { translatedText: VALID_LONG_TRANSLATION },
        studentActor,
      );
      expect(resubmitted.status).toBe(TranslationSubmissionStatus.SUBMITTED);
      expect(resubmitted.sampleTranslationUnlocked).toBe(true);
      expect(resubmitted.sampleTranslationHtml).toContain('Đoạn mẫu 1.');
      expect(resubmitted.segments.map((s: any) => s.key)).toEqual(['A', 'B']);
      expect(mockDoc.submittedDatesVn).toContain('2026-12-11');

      // Teacher approves with verdict: 'APPROVED'
      const approved = await service.review(
        translationId.toHexString(),
        { verdict: 'APPROVED', teacherComment: 'Đạt chuẩn!' } as any,
        teacherActor,
      );
      expect(approved.verdict).toBe('APPROVED');
      expect(approved.status).toBe(TranslationSubmissionStatus.REVIEWED);
    });

    it('Fix Round 2: unwraps Mongoose-like subdocuments on NEEDS_REVISION with markModified, syncs existing.segments on submit, and filters getTeacherQueue({ queueTab: "reviewed" })', async () => {
      const segSub = { $__internal: true };
      const rawSeg = {
        key: 'A',
        sourceHtml: '<p>A</p>',
        translatedText: 'Old A',
        status: 'SUBMITTED',
        submittedAt: new Date('2026-12-18T05:00:00.000Z'),
        submittedDatesVn: ['2026-12-18'],
      };
      Object.defineProperty(segSub, 'toObject', { enumerable: false, value: () => ({ ...rawSeg }) });
      for (const [k, v] of Object.entries(rawSeg)) {
        Object.defineProperty(segSub, k, { enumerable: false, get: () => v });
      }

      const segDoc: any = {
        _id: translationId,
        assignmentId,
        studentAssignmentId,
        studentId,
        translatedText: VALID_LONG_TRANSLATION,
        status: TranslationSubmissionStatus.SUBMITTED,
        submittedAt: new Date('2026-12-18T05:00:00.000Z'),
        submittedDatesVn: ['2026-12-18'],
        segments: [segSub],
        markModified: jest.fn(),
        save: jest.fn().mockImplementation(function (this: any) { return Promise.resolve(this); }),
        toObject: function () { return { ...this }; },
      };
      translationModel.findById.mockReturnValue({ exec: jest.fn().mockResolvedValue(segDoc) });
      assignmentModel.findById.mockReturnValue({
        select: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            ...sampleReadingAssignment,
            exerciseSnapshot: {
              ...sampleReadingAssignment.exerciseSnapshot,
              passage: '<p>A</p>',
            },
          }),
        }),
        exec: jest.fn().mockResolvedValue(sampleReadingAssignment),
      });
      courseModel.findById.mockReturnValue({ exec: jest.fn().mockResolvedValue({ _id: courseId, teacherId }) });

      await service.review(
        translationId.toHexString(),
        { verdict: 'NEEDS_REVISION', teacherComment: 'Sửa lại.' } as any,
        teacherActor,
      );
      expect(segDoc.markModified).toHaveBeenCalledWith('segments');
      expect(segDoc.segments[0].status).toBe('DRAFT');
      expect(segDoc.segments[0].key).toBe('A');
      expect(segDoc.segments[0].submittedDatesVn).toEqual(['2026-12-18']);
      expect('$__internal' in segDoc.segments[0]).toBe(false);

      // Resubmit updates segDoc.segments[0].translatedText instead of echoing stale "Old A"
      studentAssignmentModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(sampleStudentAssignment),
      });
      translationModel.findOne.mockReturnValue({ exec: jest.fn().mockResolvedValue(segDoc) });
      const resub = await service.submit(
        assignmentId.toHexString(),
        { translatedText: VALID_LONG_TRANSLATION },
        studentActor,
      );
      expect(resub.segments[0].translatedText).toBe(VALID_LONG_TRANSLATION);
      expect(segDoc.segments[0].translatedText).toBe(VALID_LONG_TRANSLATION);

      // Actually execute getTeacherQueue({ queueTab: 'reviewed' })
      const qChain = (data: any) => {
        const c: any = {
          select: jest.fn().mockImplementation(() => c),
          lean: jest.fn().mockImplementation(() => c),
          exec: jest.fn().mockResolvedValue(data),
        };
        return c;
      };
      courseModel.find = jest.fn().mockReturnValue(qChain([{ _id: courseId, code: 'C1', title: 'Course 1', teacherId }]));
      assignmentModel.find = jest.fn().mockReturnValue(
        qChain([{ _id: assignmentId, courseId, title: 'Asg 1', status: AssignmentStatus.PUBLISHED, exerciseSnapshot: { type: ExerciseType.READING, passage: '<p>A</p>' } }]),
      );
      translationModel.find = jest.fn().mockReturnValue(
        qChain([
          { _id: new Types.ObjectId(), assignmentId, studentAssignmentId, studentId, translatedText: 'Pending', status: TranslationSubmissionStatus.SUBMITTED },
          { _id: new Types.ObjectId(), assignmentId, studentAssignmentId, studentId, translatedText: 'Resubmitted', status: TranslationSubmissionStatus.SUBMITTED, reviewedAt: new Date('2026-12-18T07:00:00.000Z'), teacherComment: 'Sửa lại trước đó' },
          { _id: new Types.ObjectId(), assignmentId, studentAssignmentId, studentId, translatedText: 'Needs rev', status: TranslationSubmissionStatus.DRAFT, verdict: 'NEEDS_REVISION', reviewedAt: new Date('2026-12-18T08:00:00.000Z') },
          { _id: new Types.ObjectId(), assignmentId, studentAssignmentId, studentId, translatedText: 'Approved', status: TranslationSubmissionStatus.REVIEWED, verdict: 'APPROVED', reviewedAt: new Date('2026-12-18T09:00:00.000Z') },
        ]),
      );
      studentAssignmentModel.find = jest.fn().mockReturnValue(qChain([sampleStudentAssignment]));

      const reviewedQueue = await service.getTeacherQueue({ queueTab: 'reviewed', page: 1, limit: 20 }, teacherActor);
      expect(reviewedQueue.items.map((it: any) => it.workspace.draftText).sort()).toEqual(['Approved', 'Needs rev']);
      const trQueryFilter = translationModel.find.mock.calls[0][0];
      expect(trQueryFilter.status).toEqual({ $ne: TranslationSubmissionStatus.SUBMITTED });
      expect(Array.isArray(trQueryFilter.$or)).toBe(true);

      const pendingQueue = await service.getTeacherQueue({ queueTab: 'pending', page: 1, limit: 20 }, teacherActor);
      expect(pendingQueue.items.map((it: any) => it.workspace.draftText).sort()).toEqual(['Pending', 'Resubmitted']);
    });

    it('Final Fix Wave (Important #4): submit() evaluates minTranslationWords on reconciled text when immutable SUBMITTED segments exist', async () => {
      assignmentModel.findById.mockReturnValue({
        select: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            ...sampleReadingAssignment,
            exerciseSnapshot: {
              ...sampleReadingAssignment.exerciseSnapshot,
              passage: '<p>Para A.</p><p>Para B.</p>',
              minTranslationWords: 10,
            },
          }),
        }),
      });
      studentAssignmentModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(sampleStudentAssignment),
      });

      // Locked [A] has 9 words; submitting short [B] only -> reconciled >= 10 -> succeeds!
      const lockedLongDoc: any = {
        _id: translationId,
        assignmentId,
        studentAssignmentId,
        studentId,
        translatedText: '[A] Một hai ba bốn năm sáu bảy tám chín',
        status: TranslationSubmissionStatus.DRAFT,
        segments: [
          {
            key: 'A',
            sourceHtml: '<p>Para A.</p>',
            translatedText: 'Một hai ba bốn năm sáu bảy tám chín',
            status: 'SUBMITTED',
            submittedAt: new Date('2026-12-18T05:00:00.000Z'),
            submittedDatesVn: ['2026-12-18'],
          },
          {
            key: 'B',
            sourceHtml: '<p>Para B.</p>',
            translatedText: '',
            status: 'DRAFT',
            submittedDatesVn: [],
          },
        ],
        markModified: jest.fn(),
        save: jest.fn().mockImplementation(function (this: any) { return Promise.resolve(this); }),
        toObject: function () { return { ...this }; },
      };
      translationModel.findOne.mockReturnValueOnce({ exec: jest.fn().mockResolvedValue(lockedLongDoc) });

      const okRes = await service.submit(
        assignmentId.toHexString(),
        { translatedText: '[B] mười', status: TranslationSubmissionStatus.SUBMITTED },
        studentActor,
      );
      expect(okRes.status).toBe(TranslationSubmissionStatus.SUBMITTED);
      expect(okRes.translatedText).toContain('Một hai ba bốn năm sáu bảy tám chín');
      expect(okRes.translatedText).toContain('mười');
      expect(lockedLongDoc.save).toHaveBeenCalledTimes(1);

      // Locked [A] has 2 words; tampering [A] to 15 fake words -> reconciled < 10 -> 400 and no save!
      const lockedShortDoc: any = {
        ...lockedLongDoc,
        segments: [
          {
            key: 'A',
            sourceHtml: '<p>Para A.</p>',
            translatedText: 'Hai từ',
            status: 'SUBMITTED',
            submittedAt: new Date('2026-12-18T05:00:00.000Z'),
            submittedDatesVn: ['2026-12-18'],
          },
          {
            key: 'B',
            sourceHtml: '<p>Para B.</p>',
            translatedText: '',
            status: 'DRAFT',
            submittedDatesVn: [],
          },
        ],
        save: jest.fn(),
      };
      translationModel.findOne.mockReturnValueOnce({ exec: jest.fn().mockResolvedValue(lockedShortDoc) });

      await expect(
        service.submit(
          assignmentId.toHexString(),
          {
            translatedText:
              '[A] giả mạo thêm rất nhiều từ để vượt qua giới hạn tối thiểu mười từ\n\n[B] ngắn',
            status: TranslationSubmissionStatus.SUBMITTED,
          },
          studentActor,
        ),
      ).rejects.toThrow(BadRequestException);
      expect(lockedShortDoc.save).not.toHaveBeenCalled();
    });
  });
});

