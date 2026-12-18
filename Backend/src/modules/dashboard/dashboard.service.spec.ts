import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Types } from 'mongoose';
import { DashboardService } from './dashboard.service';
import { DashboardController } from './dashboard.controller';
import { StudentAssignment } from 'src/database/schemas/student-assignment.schema';
import { Assignment } from 'src/database/schemas/assignment.schema';
import { Course } from 'src/database/schemas/course.schema';
import { Enrollment } from 'src/database/schemas/enrollment.schema';
import { Lesson } from 'src/database/schemas/lesson.schema';
import { ExtensionRequest } from 'src/database/schemas/extension-request.schema';
import { PenaltyTransaction } from 'src/database/schemas/penalty-transaction.schema';
import { Notification } from 'src/database/schemas/notification.schema';
import { TranslationSubmission } from 'src/database/schemas/translation-submission.schema';
import { StudentProfile } from 'src/database/schemas/student-profile.schema';
import { TeacherProfile } from 'src/database/schemas/teacher-profile.schema';
import { ExamTest } from 'src/database/schemas/exam-test.schema';
import { UserDocument } from 'src/database/schemas/user.schema';
import {
  ExamSkill,
  ExtensionRequestStatus,
  StudentAssignmentStatus,
  TranslationSubmissionStatus,
  UserRole,
  UserStatus,
} from 'src/database/schemas/enums';
import { createVnMonthBounds } from 'src/common/utils/timezone.util';

function chain(val: any) {
  const q: any = {
    populate: jest.fn().mockImplementation(() => q),
    select: jest.fn().mockImplementation(() => q),
    sort: jest.fn().mockImplementation(() => q),
    limit: jest.fn().mockImplementation(() => q),
    exec: jest.fn().mockResolvedValue(val),
  };
  return q;
}

describe('DashboardService & DashboardController', () => {
  let service: DashboardService;
  let controller: DashboardController;
  let studentAssignmentModel: any;
  let assignmentModel: any;
  let courseModel: any;
  let enrollmentModel: any;
  let lessonModel: any;
  let extensionModel: any;
  let penaltyModel: any;
  let notificationModel: any;
  let translationModel: any;
  let studentProfileModel: any;
  let teacherProfileModel: any;
  let examTestModel: any;

  const studentId = new Types.ObjectId();
  const teacherId = new Types.ObjectId();
  const adminId = new Types.ObjectId();
  const courseId = new Types.ObjectId();
  const assignmentId = new Types.ObjectId();
  const testId = new Types.ObjectId();

  const studentActor = {
    _id: studentId,
    role: UserRole.STUDENT,
    status: UserStatus.ACTIVE,
    fullName: 'Student One',
    email: 's1@test.com',
  } as unknown as UserDocument;

  const teacherActor = {
    _id: teacherId,
    role: UserRole.TEACHER,
    status: UserStatus.ACTIVE,
    fullName: 'Teacher One',
    email: 't1@test.com',
  } as unknown as UserDocument;

  const adminActor = {
    _id: adminId,
    role: UserRole.ADMIN,
    status: UserStatus.ACTIVE,
    fullName: 'Admin One',
    email: 'admin@test.com',
  } as unknown as UserDocument;

  beforeEach(async () => {
    studentAssignmentModel = {
      find: jest.fn().mockReturnValue(chain([])),
      countDocuments: jest.fn().mockResolvedValue(0),
    };
    assignmentModel = {
      find: jest.fn().mockReturnValue(chain([])),
    };
    courseModel = {
      find: jest.fn().mockReturnValue(chain([])),
      countDocuments: jest.fn().mockResolvedValue(0),
    };
    enrollmentModel = {
      find: jest.fn().mockReturnValue(chain([])),
      findOne: jest.fn().mockReturnValue(chain(null)),
      countDocuments: jest.fn().mockResolvedValue(0),
    };
    lessonModel = {
      find: jest.fn().mockReturnValue(chain([])),
    };
    extensionModel = {
      countDocuments: jest.fn().mockResolvedValue(0),
    };
    penaltyModel = {
      find: jest.fn().mockReturnValue(chain([])),
      countDocuments: jest.fn().mockResolvedValue(0),
    };
    notificationModel = {
      countDocuments: jest.fn().mockResolvedValue(0),
    };
    translationModel = {
      countDocuments: jest.fn().mockResolvedValue(0),
    };
    studentProfileModel = {
      findOne: jest.fn().mockReturnValue(chain({ targetBand: 7.5 })),
    };
    teacherProfileModel = {
      findOne: jest.fn().mockReturnValue(chain(null)),
    };
    examTestModel = {
      find: jest.fn().mockReturnValue(chain([])),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [DashboardController],
      providers: [
        DashboardService,
        { provide: getModelToken(StudentAssignment.name), useValue: studentAssignmentModel },
        { provide: getModelToken(Assignment.name), useValue: assignmentModel },
        { provide: getModelToken(Course.name), useValue: courseModel },
        { provide: getModelToken(Enrollment.name), useValue: enrollmentModel },
        { provide: getModelToken(Lesson.name), useValue: lessonModel },
        { provide: getModelToken(ExtensionRequest.name), useValue: extensionModel },
        { provide: getModelToken(PenaltyTransaction.name), useValue: penaltyModel },
        { provide: getModelToken(Notification.name), useValue: notificationModel },
        { provide: getModelToken(TranslationSubmission.name), useValue: translationModel },
        { provide: getModelToken(StudentProfile.name), useValue: studentProfileModel },
        { provide: getModelToken(TeacherProfile.name), useValue: teacherProfileModel },
        { provide: getModelToken(ExamTest.name), useValue: examTestModel },
      ],
    }).compile();

    service = module.get<DashboardService>(DashboardService);
    controller = module.get<DashboardController>(DashboardController);
  });

  describe('getStudentPenalties', () => {
    it('rejects teacher when student is not enrolled in any of teacher courses', async () => {
      courseModel.find.mockReturnValue(chain([{ _id: courseId }]));
      enrollmentModel.findOne.mockReturnValue(chain(null));

      await expect(
        controller.getStudentPenalties(studentId.toHexString(), teacherActor),
      ).rejects.toThrow(ForbiddenException);
    });

    it('allows teacher when student is actively enrolled in one of teacher courses', async () => {
      courseModel.find.mockReturnValue(chain([{ _id: courseId }]));
      enrollmentModel.findOne.mockReturnValue(chain({ _id: new Types.ObjectId(), studentId }));
      penaltyModel.find.mockReturnValue(chain([]));

      const res = await controller.getStudentPenalties(studentId.toHexString(), teacherActor);
      expect(res.totalPoints).toBe(0);
    });

    it('allows admin to view any student penalties', async () => {
      penaltyModel.find.mockReturnValue(chain([]));

      const res = await controller.getStudentPenalties(studentId.toHexString(), adminActor);
      expect(res.records).toEqual([]);
      expect(courseModel.find).not.toHaveBeenCalled();
    });

    it('throws NotFoundException for invalid studentId', async () => {
      await expect(
        controller.getStudentPenalties('invalid-id', adminActor),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('getStudentDashboard', () => {
    beforeEach(() => {
      enrollmentModel.find.mockReturnValue(chain([{ courseId }]));
      courseModel.find.mockReturnValue(chain([{ _id: courseId }]));
    });
    it('does not query lessons when student has 0 active enrollments', async () => {
      enrollmentModel.find.mockReturnValue(chain([]));

      const res = await service.getStudentDashboard(studentActor);

      expect(res.upcomingLessons).toEqual([]);
      expect(lessonModel.find).not.toHaveBeenCalled();
    });

    it('maps penaltyApplied from penaltyAppliedAt, submittedAt from lastSubmittedAt, and respects targetScorePercent', async () => {
      const submittedDate = new Date('2026-11-10T08:30:00.000Z');
      const penaltyDate = new Date('2026-11-12T00:00:00.000Z');
      studentAssignmentModel.find.mockReturnValue(
        chain([
          {
            _id: new Types.ObjectId(),
            assignmentId: {
              status: 'published',
              _id: assignmentId,
              title: 'Reading 1',
              openAt: new Date('2026-11-09T23:00:00.000Z'),
              deadlineAt: new Date(Date.now() + 3600000),
              targetScorePercent: 80,
              courseId: { _id: courseId, code: 'C1', title: 'Course 1' },
              exerciseId: { _id: new Types.ObjectId(), title: 'Ex1', type: 'reading' },
            },
            status: StudentAssignmentStatus.SUBMITTED,
            bestScore: 75,
            isTargetAchieved: false,
            lastSubmittedAt: submittedDate,
            penaltyAppliedAt: penaltyDate,
          },
        ]),
      );

      const res = await service.getStudentDashboard(studentActor);

      expect(res.upcomingDeadlines[0].passed).toBe(false);
      expect(res.upcomingDeadlines[0].penaltyApplied).toBe(true);
      expect(res.recentScores[0].submittedAt).toBe(submittedDate.toISOString());
    });

    it('counts monthly extensions using VN month bounds across ALL statuses (not only APPROVED)', async () => {
      jest.useFakeTimers().setSystemTime(new Date('2026-11-30T17:30:00.000Z')); // 2026-12-01 00:30 VN
      try {
        const expectedBounds = createVnMonthBounds(new Date());
        extensionModel.countDocuments.mockResolvedValue(2);

        const res = await service.getStudentDashboard(studentActor);

        expect(res.extensionsUsedThisMonth).toBe(2);
        const queryArg = extensionModel.countDocuments.mock.calls[0][0];
        expect(queryArg.status).toBeUndefined();
        expect(queryArg.createdAt.$gte).toEqual(expectedBounds.startOfMonth);
        expect(queryArg.createdAt.$lte ?? queryArg.createdAt.$lt).toBeDefined();
      } finally {
        jest.useRealTimers();
      }
    });

    it('hydrates ExamTest from examTestId for Listening assignments without defaulting to reading', async () => {
      const listeningTestId = new Types.ObjectId();
      const saQuery = chain([
        {
          _id: new Types.ObjectId(),
          assignmentId: {
            status: 'published',
            _id: assignmentId,
            title: 'Listening Assignment',
            openAt: new Date('2026-11-09T23:00:00.000Z'),
            deadlineAt: new Date(Date.now() + 3600000),
            courseId: { _id: courseId, code: 'C1', title: 'Course 1' },
            examTestId: {
              _id: listeningTestId,
              title: 'Listening Test 1',
              skill: ExamSkill.LISTENING,
              passScore: 70,
            },
          },
          status: StudentAssignmentStatus.PASSED,
          bestScore: 90,
          isTargetAchieved: true,
        },
      ]);
      studentAssignmentModel.find.mockReturnValue(saQuery);

      const res = await service.getStudentDashboard(studentActor);

      expect(res.todayExercises[0].exerciseType).toBe('listening');
      expect(res.todayExercises[0].translationAvailable).toBe(false);
    });

    it('hydrates legacy ExamTest stored in raw exerciseId without letting populate(exerciseId) erase it, enabling translationAvailable for passed Reading ExamTests', async () => {
      const legacyReadingTestId = new Types.ObjectId();
      const saQuery = chain([
        {
          _id: new Types.ObjectId(),
          assignmentId: {
            status: 'published',
            _id: assignmentId,
            title: 'Legacy Reading ExamTest',
            openAt: new Date('2026-11-09T23:00:00.000Z'),
            deadlineAt: new Date(Date.now() + 3600000),
            courseId: { _id: courseId, code: 'C1', title: 'Course 1' },
            exerciseId: legacyReadingTestId,
          },
          status: StudentAssignmentStatus.PASSED,
          bestScore: 85,
          isTargetAchieved: true,
        },
      ]);
      studentAssignmentModel.find.mockReturnValue(saQuery);
      examTestModel.find.mockReturnValue(
        chain([
          {
            _id: legacyReadingTestId,
            title: 'Reading Test Legacy',
            skill: ExamSkill.READING,
            passScore: 70,
          },
        ]),
      );

      const res = await service.getStudentDashboard(studentActor);

      const populateArg = saQuery.populate.mock.calls[0]?.[0];
      expect(populateArg?.populate).not.toEqual(
        expect.arrayContaining([expect.objectContaining({ path: 'exerciseId' })]),
      );
      expect(res.todayExercises[0].exerciseType).toBe('reading');
      expect(res.todayExercises[0].translationAvailable).toBe(true);
    });

    it('respects targetScorePercent ?? exe?.passScore ?? examTest?.passScore ?? 70 when computing passed and translationAvailable', async () => {
      const readingTestId = new Types.ObjectId();
      const listeningTestId = new Types.ObjectId();
      studentAssignmentModel.find.mockReturnValue(
        chain([
          {
            _id: new Types.ObjectId(),
            assignmentId: {
              status: 'published',
              _id: new Types.ObjectId(),
              title: 'Reading Custom Pass 60',
              openAt: new Date('2026-11-09T23:00:00.000Z'),
              deadlineAt: new Date(Date.now() + 3600000),
              courseId: { _id: courseId, code: 'C1', title: 'Course 1' },
              examTestId: readingTestId,
            },
            status: StudentAssignmentStatus.SUBMITTED,
            bestScore: 65,
            isTargetAchieved: false,
          },
          {
            _id: new Types.ObjectId(),
            assignmentId: {
              status: 'published',
              _id: new Types.ObjectId(),
              title: 'Listening Custom Pass 80',
              openAt: new Date('2026-11-09T23:00:00.000Z'),
              deadlineAt: new Date(Date.now() + 3600000),
              courseId: { _id: courseId, code: 'C1', title: 'Course 1' },
              exerciseId: listeningTestId,
            },
            status: StudentAssignmentStatus.SUBMITTED,
            bestScore: 75,
            isTargetAchieved: false,
          },
        ]),
      );
      examTestModel.find.mockReturnValue(
        chain([
          {
            _id: readingTestId,
            title: 'Reading 60',
            skill: ExamSkill.READING,
            passScore: 60,
          },
          {
            _id: listeningTestId,
            title: 'Listening 80',
            skill: ExamSkill.LISTENING,
            passScore: 80,
          },
        ]),
      );

      const res = await service.getStudentDashboard(studentActor);

      expect(res.todayExercises[0].exerciseType).toBe('reading');
      expect(res.todayExercises[0].passed).toBe(true);
      expect(res.todayExercises[0].translationAvailable).toBe(true);

      expect(res.todayExercises[1].exerciseType).toBe('listening');
      expect(res.todayExercises[1].passed).toBe(false);
      expect(res.todayExercises[1].translationAvailable).toBe(false);
    });

    it('returns real bandJourney, skillAverages across all graded work, and courseTitle/teacherName on upcomingLessons', async () => {
      enrollmentModel.find.mockReturnValue(chain([{ courseId }]));
      courseModel.find.mockReturnValue(
        chain([
          {
            _id: courseId,
            title: 'IELTS Intensive 6.5',
            startBand: 5.0,
            targetBand: 6.5,
            status: 'active',
            teacherId: { _id: teacherId, fullName: 'Thầy Hoàng Nam' },
          },
        ]),
      );
      studentProfileModel.findOne.mockReturnValue(
        chain({ userId: studentId, currentBand: 5.5, targetBand: 6.5 }),
      );
      lessonModel.find.mockReturnValue(
        chain([
          {
            _id: new Types.ObjectId(),
            courseId,
            title: 'Buổi chữa đề Reading Passage 2',
            startAt: new Date('2026-12-07T12:30:00.000Z'),
            endAt: new Date('2026-12-07T14:00:00.000Z'),
            meetUrl: 'https://meet.google.com/abc-defg-hij',
            status: 'scheduled',
          },
        ]),
      );
      studentAssignmentModel.find.mockReturnValue(
        chain([
          {
            _id: new Types.ObjectId(),
            assignmentId: {
              status: 'published',
              _id: assignmentId,
              title: 'Reading 1',
              openAt: new Date('2026-11-09T23:00:00.000Z'),
              deadlineAt: new Date(Date.now() + 3600000),
              courseId: { _id: courseId, code: 'C1', title: 'IELTS Intensive 6.5' },
              exerciseId: { _id: new Types.ObjectId(), title: 'R1', type: 'reading' },
            },
            status: StudentAssignmentStatus.PASSED,
            bestScore: 80,
            isTargetAchieved: true,
          },
          {
            _id: new Types.ObjectId(),
            assignmentId: {
              status: 'published',
              _id: new Types.ObjectId(),
              title: 'Listening 1',
              openAt: new Date('2026-11-09T23:00:00.000Z'),
              deadlineAt: new Date(Date.now() + 3600000),
              courseId: { _id: courseId, code: 'C1', title: 'IELTS Intensive 6.5' },
              exerciseId: { _id: new Types.ObjectId(), title: 'L1', type: 'listening' },
            },
            status: StudentAssignmentStatus.SUBMITTED,
            bestScore: 60,
            isTargetAchieved: false,
          },
        ]),
      );

      const res = await service.getStudentDashboard(studentActor);

      expect(res.bandJourney).toEqual({
        entryBand: 5.0,
        currentBand: 5.5,
        targetBand: 6.5,
        courseTitle: 'IELTS Intensive 6.5',
      });
      expect(res.skillAverages).toEqual([
        { skill: 'listening', averageScore: 60, estimatedBand: 6.5, gradedCount: 1 },
        { skill: 'reading', averageScore: 80, estimatedBand: 7.5, gradedCount: 1 },
      ]);
      expect(res.upcomingLessons[0].courseTitle).toBe('IELTS Intensive 6.5');
      expect(res.upcomingLessons[0].teacherName).toBe('Thầy Hoàng Nam');
    });
  });

  describe('getStudentProfile', () => {
    it('counts monthly extensions using VN month bounds across ALL statuses', async () => {
      jest.useFakeTimers().setSystemTime(new Date('2026-11-30T17:30:00.000Z'));
      try {
        const expectedBounds = createVnMonthBounds(new Date());
        extensionModel.countDocuments.mockResolvedValue(3);

        const res = await service.getStudentProfile(studentActor);

        expect(res.extensionsUsedThisMonth).toBe(3);
        const queryArg = extensionModel.countDocuments.mock.calls[0][0];
        expect(queryArg.status).toBeUndefined();
        expect(queryArg.createdAt.$gte).toEqual(expectedBounds.startOfMonth);
      } finally {
        jest.useRealTimers();
      }
    });
  });

  describe('getTeacherDashboard & getTeacherProfile', () => {
    it('returns zero counts and empty arrays without unscoped DB queries when teacher has 0 courses', async () => {
      courseModel.find.mockReturnValue(chain([]));

      const dash = await service.getTeacherDashboard(teacherActor);
      expect(dash.activeCoursesCount).toBe(0);
      expect(dash.pendingExtensionsCount).toBe(0);
      expect(dash.pendingTranslationsCount).toBe(0);
      expect(dash.overdueStudentsCount).toBe(0);
      expect(dash.recentAssignments).toEqual([]);
      expect(dash.upcomingLessons).toEqual([]);
      expect(extensionModel.countDocuments).not.toHaveBeenCalled();
      expect(translationModel.countDocuments).not.toHaveBeenCalled();
      expect(studentAssignmentModel.countDocuments).not.toHaveBeenCalled();
      expect(assignmentModel.find).not.toHaveBeenCalled();
      expect(lessonModel.find).not.toHaveBeenCalled();

      const prof = await service.getTeacherProfile(teacherActor);
      expect(prof.activeCoursesCount).toBe(0);
      expect(prof.pendingExtensionsCount).toBe(0);
      expect(prof.pendingTranslationsCount).toBe(0);
      expect(extensionModel.countDocuments).not.toHaveBeenCalled();
      expect(translationModel.countDocuments).not.toHaveBeenCalled();
    });

    it('scopes extensions, overdue students, and pending translations to teacher courses and tests', async () => {
      courseModel.find.mockReturnValue(chain([{ _id: courseId }]));
      assignmentModel.find.mockReturnValue(
        chain([
          {
            _id: assignmentId,
            courseId,
            exerciseId: new Types.ObjectId(),
            examTestId: testId,
            title: 'A1',
            openAt: new Date(),
            deadlineAt: new Date(Date.now() + 86400000),
          },
        ]),
      );
      examTestModel.find.mockReturnValue(chain([{ _id: testId }]));
      extensionModel.countDocuments.mockResolvedValue(4);
      studentAssignmentModel.countDocuments.mockResolvedValue(2);
      translationModel.countDocuments.mockResolvedValue(5);

      const dash = await service.getTeacherDashboard(teacherActor);
      expect(dash.pendingExtensionsCount).toBe(4);
      expect(dash.overdueStudentsCount).toBe(2);
      expect(dash.pendingTranslationsCount).toBe(5);

      expect(extensionModel.countDocuments).toHaveBeenCalledWith({
        courseId: { $in: [courseId] },
        status: ExtensionRequestStatus.PENDING,
      });
      expect(studentAssignmentModel.countDocuments).toHaveBeenCalledWith({
        assignmentId: { $in: [assignmentId] },
        status: StudentAssignmentStatus.OVERDUE,
      });
      const translationFilter = translationModel.countDocuments.mock.calls[0][0];
      expect(translationFilter.status).toBe(TranslationSubmissionStatus.SUBMITTED);
      expect(translationFilter.$or).toBeDefined();
      expect(JSON.stringify(translationFilter.$or)).toContain(assignmentId.toHexString());
      expect(JSON.stringify(translationFilter.$or)).toContain(testId.toHexString());

      extensionModel.countDocuments.mockClear();
      translationModel.countDocuments.mockClear();
      const prof = await service.getTeacherProfile(teacherActor);
      expect(prof.pendingExtensionsCount).toBe(4);
      expect(prof.pendingTranslationsCount).toBe(5);
      expect(extensionModel.countDocuments).toHaveBeenCalledWith({
        courseId: { $in: [courseId] },
        status: ExtensionRequestStatus.PENDING,
      });
    });

    it('scopes non-authored shared usedTestIds to teacherEnrolledStudentIds while keeping authoredTestIds unscoped by studentId', async () => {
      const sharedTestId = new Types.ObjectId();
      const authoredTestId = new Types.ObjectId();
      const enrolledStudentId = new Types.ObjectId();

      courseModel.find.mockReturnValue(chain([{ _id: courseId }]));
      assignmentModel.find.mockReturnValue(
        chain([
          {
            _id: assignmentId,
            courseId,
            examTestId: sharedTestId,
            title: 'Shared Reading',
            openAt: new Date(),
            deadlineAt: new Date(Date.now() + 86400000),
          },
        ]),
      );
      examTestModel.find.mockReturnValue(chain([{ _id: authoredTestId }]));
      enrollmentModel.find.mockReturnValue(
        chain([{ courseId, studentId: enrolledStudentId }]),
      );
      translationModel.countDocuments.mockResolvedValue(3);

      const dash = await service.getTeacherDashboard(teacherActor);
      expect(dash.pendingTranslationsCount).toBe(3);

      const translationFilter = translationModel.countDocuments.mock.calls[0][0];
      expect(translationFilter.$or).toEqual(
        expect.arrayContaining([
          { assignmentId: { $in: [assignmentId] } },
          { testId: { $in: [authoredTestId] } },
          { testId: { $in: [sharedTestId] }, studentId: { $in: [enrolledStudentId] } },
        ]),
      );
      expect(translationFilter.$or).not.toContainEqual({
        testId: { $in: expect.arrayContaining([sharedTestId]) },
      });
    });

    it('resolves actual skill exerciseType (not requiredScope FULL/PART) and courseTitle in getTeacherDashboard, and projects ExamTest queries with .select()', async () => {
      const listeningTestId = new Types.ObjectId();
      courseModel.find.mockReturnValue(
        chain([{ _id: courseId, code: 'IELTS-65', title: 'IELTS Intensive 6.5' }]),
      );
      assignmentModel.find.mockReturnValue(
        chain([
          {
            _id: assignmentId,
            courseId,
            examTestId: listeningTestId,
            requiredScope: 'FULL',
            title: 'Listening Section 1-4 Homework',
            openAt: new Date(Date.now() - 3600_000),
            deadlineAt: new Date(Date.now() + 86400_000),
            createdAt: new Date(),
          },
        ]),
      );

      const scopedExamQuery = chain([{ _id: listeningTestId }]);
      const hydrateExamQuery = chain([
        {
          _id: listeningTestId,
          title: 'Cambridge 18 Listening Test 2',
          skill: ExamSkill.LISTENING,
          passScore: 70,
        },
      ]);
      examTestModel.find
        .mockReturnValueOnce(scopedExamQuery)
        .mockReturnValueOnce(hydrateExamQuery);

      const dash = await service.getTeacherDashboard(teacherActor);

      expect(scopedExamQuery.select).toHaveBeenCalled();
      expect(hydrateExamQuery.select).toHaveBeenCalled();
      expect(dash.recentAssignments).toHaveLength(1);
      expect(dash.recentAssignments[0].exerciseType).toBe('listening');
      expect((dash.recentAssignments[0] as any).courseTitle).toBe('IELTS Intensive 6.5');
    });

    it('scopes teacher getStudentPenalties / getPenaltySummary to assignments in teacher courses plus manual penalties by that teacher', async () => {
      const ownAsgId = new Types.ObjectId();
      const ownSaId = new Types.ObjectId();
      courseModel.find.mockReturnValue(chain([{ _id: courseId }]));
      enrollmentModel.findOne.mockReturnValue(chain({ _id: new Types.ObjectId(), studentId }));
      assignmentModel.find.mockReturnValue(chain([{ _id: ownAsgId, courseId }]));
      studentAssignmentModel.find.mockReturnValue(chain([{ _id: ownSaId, assignmentId: ownAsgId }]));
      penaltyModel.find.mockReturnValue(
        chain([
          {
            _id: new Types.ObjectId(),
            studentId,
            studentAssignmentId: ownSaId,
            deltaPoints: 1,
            reason: 'Own course overdue',
            isReversed: false,
          },
        ]),
      );

      const summary = await (service as any).getPenaltySummary(
        studentId.toHexString(),
        teacherActor,
      );
      expect(summary.totalPoints).toBe(1);
      const queryArg = penaltyModel.find.mock.calls[penaltyModel.find.mock.calls.length - 1][0];
      expect(queryArg.$or).toEqual([
        { studentAssignmentId: { $in: [ownSaId] } },
        { actorId: teacherId },
      ]);
    });

    it('includes recentAssignments and upcomingLessons from UPCOMING courses on getTeacherDashboard while counting only ACTIVE courses in activeCoursesCount', async () => {
      const upcomingCourseId = new Types.ObjectId();
      const upcomingAsgId = new Types.ObjectId();
      const futureStart = new Date(Date.now() + 14 * 86_400_000);

      courseModel.find.mockImplementation((filter: any) => {
        // Real MongoDB filter check: if filter restricts startAt <= endOfToday (courseStatusFilter(ACTIVE)), UPCOMING course is dropped!
        const filterJson = JSON.stringify(filter ?? {});
        const dropsUpcoming = filterJson.includes('"$lte"');
        const docs = dropsUpcoming
          ? [{ _id: courseId, title: 'Active Class', status: 'active' }]
          : [
              { _id: courseId, title: 'Active Class', status: 'active' },
              {
                _id: upcomingCourseId,
                title: 'Upcoming Class',
                status: 'upcoming',
                startAt: futureStart,
              },
            ];
        return chain(docs);
      });

      assignmentModel.find.mockImplementation((filter: any) => {
        const ids: string[] = (filter?.courseId?.$in ?? []).map((x: any) => String(x));
        const docs = ids.includes(upcomingCourseId.toHexString())
          ? [
              {
                _id: upcomingAsgId,
                courseId: upcomingCourseId,
                exerciseId: new Types.ObjectId(),
                title: 'Pre-Opening Orientation Homework',
                openAt: new Date(Date.now() + 3 * 86_400_000),
                deadlineAt: new Date(Date.now() + 5 * 86_400_000),
                status: 'scheduled',
                createdAt: new Date(),
              },
            ]
          : [];
        return chain(docs);
      });

      const dash = await service.getTeacherDashboard(teacherActor);
      expect(dash.activeCoursesCount).toBe(1);
      expect(dash.recentAssignments).toHaveLength(1);
      expect(dash.recentAssignments[0].title).toBe('Pre-Opening Orientation Homework');
      expect((dash.recentAssignments[0] as any).courseTitle).toBe('Upcoming Class');

      extensionModel.countDocuments.mockImplementation(async (filter: any) => {
        const courseIds: string[] = (filter?.courseId?.$in ?? []).map((x: any) => String(x));
        const asgIds: string[] = (filter?.assignmentId?.$in ?? []).map((x: any) => String(x));
        return courseIds.includes(upcomingCourseId.toHexString()) ||
          asgIds.includes(upcomingAsgId.toHexString())
          ? 2
          : 0;
      });
      const prof = await service.getTeacherProfile(teacherActor);
      expect(prof.activeCoursesCount).toBe(1);
      expect(prof.pendingExtensionsCount).toBe(2);
    });
  });
});
