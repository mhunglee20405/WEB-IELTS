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
import { UserDocument } from 'src/database/schemas/user.schema';
import {
  AssignmentStatus,
  ExerciseType,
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
});

