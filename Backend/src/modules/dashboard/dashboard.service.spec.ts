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
import { ExamAttempt } from 'src/database/schemas/exam-attempt.schema';
import { StudentStudyDaily } from 'src/database/schemas/student-study-daily.schema';
import { UserDocument } from 'src/database/schemas/user.schema';
import {
  AttemptStatus,
  ExamSkill,
  ExtensionRequestStatus,
  LessonStatus,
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
  let examAttemptModel: any;
  let studyDailyModel: any;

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
      find: jest.fn().mockReturnValue(chain([])),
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
      find: jest.fn().mockReturnValue(chain([])),
    };
    teacherProfileModel = {
      findOne: jest.fn().mockReturnValue(chain(null)),
    };
    examTestModel = {
      find: jest.fn().mockReturnValue(chain([])),
    };
    examAttemptModel = {
      find: jest.fn().mockReturnValue(chain([])),
    };
    studyDailyModel = {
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
        { provide: getModelToken(ExamAttempt.name), useValue: examAttemptModel },
        { provide: getModelToken(StudentStudyDaily.name), useValue: studyDailyModel },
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
            startAt: new Date(Date.now() + 3_600_000),
            endAt: new Date(Date.now() + 9_000_000),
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
        entryBand: null,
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

    it('returns bandRoadmap, streakSummary, dueTodayCount, remainingExtensionQuota, activeMonthPenaltyPoints, todayDailyGoals=[] and enforces meetUnlocked strictly within [startAt - 15m, endAt + 30m]', async () => {
      const lessonStart = new Date('2026-12-19T12:00:00.000Z');
      const lessonEnd = new Date('2026-12-19T13:30:00.000Z');
      const nextLessonId = new Types.ObjectId();
      const laterLessonId = new Types.ObjectId();

      courseModel.find.mockReturnValue(
        chain([
          {
            _id: courseId,
            title: 'IELTS Intensive 7.0',
            startBand: 4.5,
            targetBand: 7.0,
            status: 'active',
            teacherId: { _id: teacherId, fullName: 'Cô Mai' },
          },
        ]),
      );
      studentProfileModel.findOne.mockReturnValue(
        chain({ userId: studentId, entryBand: 5.0, currentBand: 6.0, targetBand: 7.5 }),
      );
      studyDailyModel.find.mockReturnValue(
        chain([
          { dateVn: '2026-12-18', studySeconds: 1800 },
          { dateVn: '2026-12-19', studySeconds: 1200 },
        ]),
      );
      extensionModel.countDocuments.mockResolvedValue(1);
      penaltyModel.find.mockReturnValue(
        chain([
          { deltaPoints: 2, isReversed: false },
          { deltaPoints: 1, isReversed: true },
        ]),
      );
      lessonModel.find.mockReturnValue(
        chain([
          {
            _id: nextLessonId,
            courseId,
            title: 'Live Reading Review',
            startAt: lessonStart,
            endAt: lessonEnd,
            meetUrl: 'https://meet.google.com/aaa-bbbb-ccc',
            status: LessonStatus.SCHEDULED,
          },
          {
            _id: laterLessonId,
            courseId,
            title: 'Follow-up Workshop',
            startAt: new Date('2026-12-21T12:00:00.000Z'),
            endAt: new Date('2026-12-21T13:30:00.000Z'),
            status: LessonStatus.SCHEDULED,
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
              title: 'Reading Due Today',
              openAt: new Date('2026-12-18T23:00:00.000Z'),
              deadlineAt: new Date('2026-12-19T16:00:00.000Z'), // 23:00 VN on 2026-12-19
              courseId: { _id: courseId, code: 'C1', title: 'IELTS Intensive 7.0' },
              exerciseId: { _id: new Types.ObjectId(), title: 'R1', type: 'reading' },
            },
            status: StudentAssignmentStatus.SUBMITTED,
            bestScore: 80,
            isTargetAchieved: true,
          },
          {
            _id: new Types.ObjectId(),
            assignmentId: {
              status: 'published',
              _id: new Types.ObjectId(),
              title: 'Listening Unpassed Due Today',
              openAt: new Date('2026-12-18T23:00:00.000Z'),
              deadlineAt: new Date('2026-12-19T16:00:00.000Z'),
              courseId: { _id: courseId, code: 'C1', title: 'IELTS Intensive 7.0' },
              exerciseId: { _id: new Types.ObjectId(), title: 'L1', type: 'listening' },
            },
            status: StudentAssignmentStatus.SUBMITTED,
            bestScore: 60,
            isTargetAchieved: false,
          },
        ]),
      );

      jest.useFakeTimers();
      try {
        // 16 minutes before startAt -> meetUnlocked = false
        jest.setSystemTime(new Date(lessonStart.getTime() - 16 * 60_000));
        const beforeRes: any = await service.getStudentDashboard(studentActor);
        expect(beforeRes.bandRoadmap).toEqual({
          entryBand: null,
          currentBand: 6.0,
          targetBand: 7.5,
          listeningBand: 6.5,
          readingBand: 7.5,
        });
        expect(beforeRes.streakSummary).toEqual({
          currentStreakDays: 2,
          recordStreakDays: 2,
          totalStudyDays: 2,
        });
        expect(beforeRes.dueTodayCount).toBe(1);
        expect(beforeRes.remainingExtensionQuota).toBe(2);
        expect(beforeRes.activeMonthPenaltyPoints).toBe(2);
        expect(beforeRes.todayDailyGoals).toEqual([]);
        expect(beforeRes.nextLesson.id).toBe(nextLessonId.toHexString());
        expect(beforeRes.nextLesson.meetUnlocked).toBe(false);
        expect(beforeRes.nextLesson.upcomingAfter).toHaveLength(1);
        expect(beforeRes.nextLesson.upcomingAfter[0].id).toBe(laterLessonId.toHexString());

        // Exactly 15 minutes before startAt -> meetUnlocked = true
        jest.setSystemTime(new Date(lessonStart.getTime() - 15 * 60_000));
        const atStartWindow: any = await service.getStudentDashboard(studentActor);
        expect(atStartWindow.nextLesson.meetUnlocked).toBe(true);

        // Exactly 30 minutes after endAt -> lessonModel.find cutoff includes it and meetUnlocked = true
        const endPlus30 = new Date(lessonEnd.getTime() + 30 * 60_000);
        jest.setSystemTime(endPlus30);
        const atEndWindow: any = await service.getStudentDashboard(studentActor);
        const lessonFilter = lessonModel.find.mock.calls[lessonModel.find.mock.calls.length - 1][0];
        expect(lessonFilter.endAt).toEqual({ $gte: new Date(endPlus30.getTime() - 30 * 60_000) });
        expect(atEndWindow.nextLesson.id).toBe(nextLessonId.toHexString());
        expect(atEndWindow.nextLesson.meetUnlocked).toBe(true);
        expect(atEndWindow.upcomingLessons.map((l: any) => l.id)).toEqual([laterLessonId.toHexString()]);
        expect(atEndWindow.nextLesson.upcomingAfter.map((l: any) => l.id)).toEqual([laterLessonId.toHexString()]);

        // 31 minutes after endAt -> ended lesson leaves post-end window, advancing to laterLesson
        jest.setSystemTime(new Date(lessonEnd.getTime() + 31 * 60_000));
        const afterEndWindow: any = await service.getStudentDashboard(studentActor);
        expect(afterEndWindow.nextLesson.id).toBe(laterLessonId.toHexString());
        expect(afterEndWindow.nextLesson.meetUnlocked).toBe(false);
        expect(afterEndWindow.nextLesson.upcomingAfter).toEqual([]);
      } finally {
        jest.useRealTimers();
      }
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

    it('populates atRiskStudents (OUT_OF_EXTENSIONS, REPEATED_FAIL, HIGH_ABSENCE, DUE_SOON), unscheduledNextWeekCourses, and classBandOverview', async () => {
      jest.useFakeTimers().setSystemTime(new Date('2026-12-19T08:00:00.000Z')); // Sat 2026-12-19 15:00 VN
      try {
        const course2Id = new Types.ObjectId();
        const studentA = new Types.ObjectId();
        const studentB = new Types.ObjectId();
        const nextWeekAsgId = new Types.ObjectId();
        const dueSoonAsgId = new Types.ObjectId();
        const dueSoonSaId = new Types.ObjectId();

        courseModel.find.mockReturnValue(
          chain([
            { _id: courseId, title: 'Class A', status: 'active', startBand: 5.0, targetBand: 6.5 },
            { _id: course2Id, title: 'Class B', status: 'active', startBand: 5.5, targetBand: 7.0 },
          ]),
        );
        enrollmentModel.find.mockReturnValue(
          chain([
            {
              courseId,
              studentId: { _id: studentA, fullName: 'Nguyen Van A', email: 'a@test.com' },
              status: 'active',
            },
            {
              courseId: course2Id,
              studentId: { _id: studentB, fullName: 'Tran Thi B', email: 'b@test.com' },
              status: 'active',
            },
          ]),
        );
        studentProfileModel.find.mockReturnValue(
          chain([
            { userId: studentA, entryBand: 5.0, currentBand: 5.5, targetBand: 6.5 },
            { userId: studentB, entryBand: 6.0, currentBand: 6.5, targetBand: 7.5 },
          ]),
        );
        assignmentModel.find.mockReturnValue(
          chain([
            {
              _id: dueSoonAsgId,
              courseId,
              title: 'Today Homework',
              assignedDate: '2026-12-19',
              openAt: new Date('2026-12-18T23:00:00.000Z'),
              deadlineAt: new Date('2026-12-19T23:00:00.000Z'),
              status: 'published',
            },
            {
              // Next week Mon 2026-12-21..Sun 2026-12-27 -> scheduled for Class B ONLY
              _id: nextWeekAsgId,
              courseId: course2Id,
              title: 'Next Week Homework',
              assignedDate: '2026-12-22',
              openAt: new Date('2026-12-21T23:00:00.000Z'),
              deadlineAt: new Date('2026-12-22T23:00:00.000Z'),
              status: 'scheduled',
            },
          ]),
        );
        // Student A has 3/3 extensions in Dec 2026
        extensionModel.find.mockReturnValue(
          chain([
            { studentId: studentA, courseId, createdAt: new Date('2026-12-02T01:00:00.000Z') },
            { studentId: studentA, courseId, createdAt: new Date('2026-12-05T01:00:00.000Z') },
            { studentId: studentA, courseId, createdAt: new Date('2026-12-10T01:00:00.000Z') },
          ]),
        );
        // Student A has 3 failed attempts in Class A
        examAttemptModel.find.mockReturnValue(
          chain([
            { studentId: studentA, assignmentId: dueSoonAsgId, status: AttemptStatus.SUBMITTED, passed: false },
            { studentId: studentA, assignmentId: dueSoonAsgId, status: AttemptStatus.SUBMITTED, passed: false },
            { studentId: studentA, assignmentId: dueSoonAsgId, status: AttemptStatus.EXPIRED, passed: false },
          ]),
        );
        // Student A has 3 absences in Class A (defensive absentStudentIds read)
        lessonModel.find.mockReturnValue(
          chain([
            { _id: new Types.ObjectId(), courseId, status: LessonStatus.COMPLETED, deletedAt: null, absentStudentIds: [studentA] },
            { _id: new Types.ObjectId(), courseId, status: LessonStatus.COMPLETED, deletedAt: null, absentStudentIds: [studentA] },
            { _id: new Types.ObjectId(), courseId, status: LessonStatus.COMPLETED, deletedAt: null, absentStudentIds: [studentA] },
            { _id: new Types.ObjectId(), courseId, status: LessonStatus.CANCELLED, deletedAt: null, absentStudentIds: [studentA] },
          ]),
        );
        // Student A has 1 unpassed assignment due within next 24h
        studentAssignmentModel.find.mockReturnValue(
          chain([
            {
              _id: dueSoonSaId,
              assignmentId: dueSoonAsgId,
              studentId: studentA,
              status: StudentAssignmentStatus.NOT_STARTED,
              isTargetAchieved: false,
              effectiveDeadlineAt: new Date('2026-12-19T20:00:00.000Z'), // 12h from now
            },
          ]),
        );

        const dash: any = await service.getTeacherDashboard(teacherActor);

        expect(examAttemptModel.find).toHaveBeenCalledWith(
          expect.objectContaining({
            $or: [
              { assignmentId: { $in: [dueSoonAsgId, nextWeekAsgId] } },
              { studentAssignmentId: { $in: [dueSoonSaId] } },
            ],
          }),
        );

        expect(dash.atRiskStudents).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              studentId: studentA.toHexString(),
              fullName: 'Nguyen Van A',
              courseId: courseId.toHexString(),
              courseTitle: 'Class A',
              flag: 'OUT_OF_EXTENSIONS',
            }),
            expect.objectContaining({
              studentId: studentA.toHexString(),
              courseId: courseId.toHexString(),
              flag: 'REPEATED_FAIL',
            }),
            expect.objectContaining({
              studentId: studentA.toHexString(),
              courseId: courseId.toHexString(),
              flag: 'HIGH_ABSENCE',
            }),
            expect.objectContaining({
              studentId: studentA.toHexString(),
              courseId: courseId.toHexString(),
              flag: 'DUE_SOON',
            }),
          ]),
        );
        expect(dash.unscheduledNextWeekCourses).toEqual([
          {
            courseId: courseId.toHexString(),
            courseTitle: 'Class A',
            weekLabel: '21/12 - 27/12',
          },
        ]);
        expect(dash.classBandOverview).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              courseId: courseId.toHexString(),
              courseTitle: 'Class A',
              entryAvg: null,
              currentAvg: 5.5,
              targetAvg: 6.5,
            }),
            expect.objectContaining({
              courseId: course2Id.toHexString(),
              courseTitle: 'Class B',
              entryAvg: null,
              currentAvg: 6.5,
              targetAvg: 7.5,
            }),
          ]),
        );
      } finally {
        jest.useRealTimers();
      }
    });

    it('excludes draft/archived assignments and prevents cross-teacher or standalone failed attempts from triggering REPEATED_FAIL or DUE_SOON', async () => {
      jest.useFakeTimers().setSystemTime(new Date('2026-12-19T08:00:00.000Z'));
      try {
        const studentA = new Types.ObjectId();
        const publishedAsgId = new Types.ObjectId();
        const draftAsgId = new Types.ObjectId();
        const archivedAsgId = new Types.ObjectId();
        const otherTeacherAsgId = new Types.ObjectId();
        const publishedSaId = new Types.ObjectId();

        courseModel.find.mockReturnValue(
          chain([{ _id: courseId, title: 'Class A', status: 'active', startBand: 5.0, targetBand: 6.5 }]),
        );
        enrollmentModel.find.mockReturnValue(
          chain([
            {
              courseId,
              studentId: { _id: studentA, fullName: 'Nguyen Van A', email: 'a@test.com' },
              status: 'active',
            },
          ]),
        );
        assignmentModel.find.mockReturnValue(
          chain([
            {
              _id: publishedAsgId,
              courseId,
              title: 'Published Future Assignment',
              assignedDate: '2026-12-22',
              openAt: new Date('2026-12-21T23:00:00.000Z'),
              deadlineAt: new Date('2026-12-22T23:00:00.000Z'),
              status: 'published',
            },
            {
              _id: draftAsgId,
              courseId,
              title: 'Draft Due Soon',
              assignedDate: '2026-12-19',
              openAt: new Date('2026-12-18T23:00:00.000Z'),
              deadlineAt: new Date('2026-12-19T20:00:00.000Z'),
              status: 'draft',
            },
            {
              _id: archivedAsgId,
              courseId,
              title: 'Archived Due Soon',
              assignedDate: '2026-12-19',
              openAt: new Date('2026-12-18T23:00:00.000Z'),
              deadlineAt: new Date('2026-12-19T20:00:00.000Z'),
              status: 'archived',
            },
          ]),
        );
        studentAssignmentModel.find.mockReturnValue(
          chain([
            {
              _id: publishedSaId,
              assignmentId: publishedAsgId,
              studentId: studentA,
              status: StudentAssignmentStatus.NOT_STARTED,
              effectiveDeadlineAt: new Date('2026-12-22T23:00:00.000Z'),
            },
            {
              _id: new Types.ObjectId(),
              assignmentId: draftAsgId,
              studentId: studentA,
              status: StudentAssignmentStatus.NOT_STARTED,
              effectiveDeadlineAt: new Date('2026-12-19T20:00:00.000Z'),
            },
            {
              _id: new Types.ObjectId(),
              assignmentId: archivedAsgId,
              studentId: studentA,
              status: StudentAssignmentStatus.NOT_STARTED,
              effectiveDeadlineAt: new Date('2026-12-19T20:00:00.000Z'),
            },
          ]),
        );
        // Simulate DB returning unrelated failed attempts (standalone, other teacher, draft, archived)
        examAttemptModel.find.mockReturnValue(
          chain([
            { studentId: studentA, status: AttemptStatus.SUBMITTED, passed: false }, // standalone
            { studentId: studentA, assignmentId: otherTeacherAsgId, status: AttemptStatus.SUBMITTED, passed: false },
            { studentId: studentA, assignmentId: draftAsgId, status: AttemptStatus.SUBMITTED, passed: false },
            { studentId: studentA, assignmentId: archivedAsgId, status: AttemptStatus.SUBMITTED, passed: false },
          ]),
        );

        const dash: any = await service.getTeacherDashboard(teacherActor);

        expect(studentAssignmentModel.find).toHaveBeenCalledWith({
          assignmentId: { $in: [publishedAsgId] },
          studentId: { $in: [studentA] },
        });
        expect(examAttemptModel.find).toHaveBeenCalledWith(
          expect.objectContaining({
            $or: [
              { assignmentId: { $in: [publishedAsgId] } },
              { studentAssignmentId: { $in: [publishedSaId] } },
            ],
          }),
        );
        expect(dash.atRiskStudents).toEqual([]);
      } finally {
        jest.useRealTimers();
      }
    });
  });
});
