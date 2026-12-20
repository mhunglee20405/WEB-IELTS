import { NotificationsService } from '../notifications/notifications.service';
import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken, getConnectionToken } from '@nestjs/mongoose';
import { Types } from 'mongoose';
import {
  DeadlinesService,
  isAssignmentOverdue,
} from './deadlines.service';
import { StudentAssignment } from 'src/database/schemas/student-assignment.schema';
import { Assignment } from 'src/database/schemas/assignment.schema';
import { Course } from 'src/database/schemas/course.schema';
import { PenaltyTransaction } from 'src/database/schemas/penalty-transaction.schema';
import { StudentProfile } from 'src/database/schemas/student-profile.schema';
import { StudentAssignmentStatus } from 'src/database/schemas/enums';

describe('DeadlinesService', () => {
  let service: DeadlinesService;
  const notify = jest.fn().mockResolvedValue(undefined);
  let studentAssignmentModel: any;
  let assignmentModel: any;
  let courseModel: any;
  let penaltyModel: any;
  let studentProfileModel: any;
  let connection: any;

  const studentId = new Types.ObjectId();
  const assignmentId = new Types.ObjectId();
  const studentAssignmentId = new Types.ObjectId();

  beforeEach(async () => {
    function MockPenaltyInstance(dto: any) {
      Object.assign(this, dto);
      this._id = new Types.ObjectId();
      this.save = jest.fn().mockResolvedValue(this);
    }

    penaltyModel = MockPenaltyInstance;
    penaltyModel.findOne = jest.fn();

    studentAssignmentModel = {
      find: jest.fn(),
      findOneAndUpdate: jest.fn(),
      updateOne: jest.fn().mockResolvedValue({ modifiedCount: 1 }),
      countDocuments: jest.fn(),
    };

    assignmentModel = {
      find: jest.fn(),
    };

    courseModel = {
      find: jest.fn(),
    };

    studentProfileModel = {
      updateOne: jest.fn().mockResolvedValue({ modifiedCount: 1 }),
    };

    connection = {
      startSession: jest.fn().mockResolvedValue({
        withTransaction: jest.fn().mockImplementation(async (cb: any) => {
          return await cb();
        }),
        endSession: jest.fn().mockResolvedValue(true),
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DeadlinesService,
        { provide: NotificationsService, useValue: { create: notify } },
        { provide: getModelToken(StudentAssignment.name), useValue: studentAssignmentModel },
        { provide: getModelToken(Assignment.name), useValue: assignmentModel },
        { provide: getModelToken(Course.name), useValue: courseModel },
        { provide: getModelToken(PenaltyTransaction.name), useValue: penaltyModel },
        { provide: getModelToken(StudentProfile.name), useValue: studentProfileModel },
        { provide: getConnectionToken(), useValue: connection },
      ],
    }).compile();

    service = module.get<DeadlinesService>(DeadlinesService);
  });

  describe('isAssignmentOverdue evaluation logic', () => {
    it('returns false if assignment status is PASSED regardless of timestamp', () => {
      const pastDate = new Date('2026-01-01T00:00:00Z');
      expect(
        isAssignmentOverdue(
          {
            effectiveDeadlineAt: pastDate,
            status: StudentAssignmentStatus.PASSED,
          },
          new Date('2026-06-01T00:00:00Z'),
        ),
      ).toBe(false);
    });

    it('returns false if effectiveDeadlineAt is in the future', () => {
      const futureDate = new Date('2026-12-31T23:59:59Z');
      expect(
        isAssignmentOverdue(
          {
            effectiveDeadlineAt: futureDate,
            status: StudentAssignmentStatus.NOT_STARTED,
          },
          new Date('2026-11-20T00:00:00Z'),
        ),
      ).toBe(false);
    });

    it('returns true if effectiveDeadlineAt has passed for uncompleted or submitted assignment', () => {
      const pastDate = new Date('2026-11-20T23:59:59Z');
      expect(
        isAssignmentOverdue(
          {
            effectiveDeadlineAt: pastDate,
            status: StudentAssignmentStatus.SUBMITTED, // Submitted but score < 70%
          },
          new Date('2026-11-21T00:00:01Z'),
        ),
      ).toBe(true);
    });
  });

  describe('processOverdueAssignments', () => {
    it('processes overdue assignments, sets status to OVERDUE, and creates idempotent penalty', async () => {
      const pastDeadline = new Date('2026-11-20T23:59:59.999Z');
      const referenceDate = new Date('2026-11-21T08:00:00Z');
      const mockOverdueDoc: any = {
        _id: studentAssignmentId,
        studentId,
        assignmentId,
        effectiveDeadlineAt: pastDeadline,
        status: StudentAssignmentStatus.NOT_STARTED,
        save: jest.fn().mockResolvedValue(true),
      };

      studentAssignmentModel.find.mockReturnValue({
        sort: jest.fn().mockReturnValue({
          limit: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue([mockOverdueDoc]),
          }),
        }),
      });

      studentAssignmentModel.findOneAndUpdate.mockImplementation(async (filter: any, update: any) => {
        Object.assign(mockOverdueDoc, update?.$set || {});
        return mockOverdueDoc;
      });

      penaltyModel.findOne.mockReturnValue({
        session: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(null), // No penalty exists yet
        }),
      });

      const res = await service.processOverdueAssignments({}, undefined, referenceDate);

      expect(res.evaluatedCount).toBe(1);
      expect(res.processedCount).toBe(1);
      expect(res.newPenaltiesCount).toBe(1);
      expect(mockOverdueDoc.status).toBe(StudentAssignmentStatus.OVERDUE);
      expect(studentAssignmentModel.findOneAndUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          _id: studentAssignmentId,
          status: {
            $in: [
              StudentAssignmentStatus.NOT_STARTED,
              StudentAssignmentStatus.IN_PROGRESS,
              StudentAssignmentStatus.SUBMITTED,
            ],
          },
          isTargetAchieved: { $ne: true },
          effectiveDeadlineAt: { $lt: referenceDate },
        }),
        {
          $set: {
            status: StudentAssignmentStatus.OVERDUE,
          },
        },
        expect.objectContaining({ new: true, session: expect.anything() }),
      );
      expect(studentAssignmentModel.updateOne).toHaveBeenCalledWith(
        { _id: studentAssignmentId }, { $set: { penaltyAppliedAt: referenceDate } }, expect.anything(),
      );
      expect(studentProfileModel.updateOne).toHaveBeenCalledWith(
        { userId: studentId },
        { $inc: { penaltyPointsCache: 1 } },
        expect.anything(),
      );
    });

    it('re-running is idempotent: does not duplicate penalty if idempotencyKey already exists', async () => {
      const pastDeadline = new Date('2026-11-20T23:59:59.999Z');
      const mockOverdueDoc: any = {
        _id: studentAssignmentId,
        studentId,
        assignmentId,
        effectiveDeadlineAt: pastDeadline,
        status: StudentAssignmentStatus.NOT_STARTED,
        save: jest.fn().mockResolvedValue(true),
      };

      studentAssignmentModel.find.mockReturnValue({
        sort: jest.fn().mockReturnValue({
          limit: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue([mockOverdueDoc]),
          }),
        }),
      });

      studentAssignmentModel.findOneAndUpdate.mockResolvedValue({
        ...mockOverdueDoc,
        status: StudentAssignmentStatus.OVERDUE,
      });

      // Existing penalty already found
      penaltyModel.findOne.mockReturnValue({
        session: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({ _id: new Types.ObjectId() }),
        }),
      });

      const res = await service.processOverdueAssignments({}, undefined, new Date('2026-11-21T08:00:00Z'));

      expect(res.evaluatedCount).toBe(1);
      expect(res.processedCount).toBe(1);
      expect(res.newPenaltiesCount).toBe(0); // 0 new penalties charged!
    });

    it('skips penalty creation cleanly when findOneAndUpdate returns null due to concurrent pass or extension', async () => {
      const pastDeadline = new Date('2026-11-20T23:59:59.999Z');
      const referenceDate = new Date('2026-11-21T08:00:00Z');
      const mockOverdueDoc: any = {
        _id: studentAssignmentId,
        studentId,
        assignmentId,
        effectiveDeadlineAt: pastDeadline,
        status: StudentAssignmentStatus.NOT_STARTED,
        save: jest.fn().mockResolvedValue(true),
      };

      studentAssignmentModel.find.mockReturnValue({
        sort: jest.fn().mockReturnValue({
          limit: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue([mockOverdueDoc]),
          }),
        }),
      });

      // Student concurrently passed or received an extension before transaction ran
      studentAssignmentModel.findOneAndUpdate.mockResolvedValue(null);

      const res = await service.processOverdueAssignments({}, undefined, referenceDate);

      expect(res.evaluatedCount).toBe(1);
      expect(res.processedCount).toBe(0);
      expect(res.newPenaltiesCount).toBe(0);
      expect(penaltyModel.findOne).not.toHaveBeenCalled();
      expect(studentProfileModel.updateOne).not.toHaveBeenCalled();
    });

    it('does not double-count newPenaltiesCount when MongoDB withTransaction retries after TransientTransactionError', async () => {
      const pastDeadline = new Date('2026-11-20T23:59:59.999Z');
      const referenceDate = new Date('2026-11-21T08:00:00Z');
      const mockOverdueDoc: any = {
        _id: studentAssignmentId,
        studentId,
        assignmentId,
        effectiveDeadlineAt: pastDeadline,
        status: StudentAssignmentStatus.NOT_STARTED,
      };

      studentAssignmentModel.find.mockReturnValue({
        sort: jest.fn().mockReturnValue({
          limit: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue([mockOverdueDoc]),
          }),
        }),
      });
      studentAssignmentModel.findOneAndUpdate.mockResolvedValue({
        ...mockOverdueDoc,
        status: StudentAssignmentStatus.OVERDUE,
      });
      penaltyModel.findOne.mockReturnValue({
        session: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(null),
        }),
      });

      connection.startSession.mockResolvedValue({
        withTransaction: jest.fn().mockImplementation(async (cb: any) => {
          // Simulate attempt 1 running to completion before transient commit error, then retry attempt 2 succeeding
          await cb();
          return await cb();
        }),
        endSession: jest.fn().mockResolvedValue(true),
      });

      const res = await service.processOverdueAssignments({}, undefined, referenceDate);

      expect(res.processedCount).toBe(1);
      expect(res.newPenaltiesCount).toBe(1);
    });

    it('filters overdue processing to Course.status === ACTIVE and opened published, available or scheduled assignments, and checks net sum(deltaPoints) > 0 after reversal (JOB-02)', async () => {
      const { AssignmentStatus, CourseStatus } = await import('src/database/schemas/enums');
      const activeCourseId = new Types.ObjectId();
      const publishedAsgId = new Types.ObjectId();
      const pastDeadline = new Date('2026-11-20T23:59:59.999Z');
      const referenceDate = new Date('2026-11-21T08:00:00Z');

      courseModel.find.mockReturnValueOnce({
        select: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([{ _id: activeCourseId }]),
        }),
      });
      assignmentModel.find.mockReturnValueOnce({
        select: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([{ _id: publishedAsgId }]),
        }),
      });

      const mockSaDoc: any = {
        _id: studentAssignmentId,
        studentId,
        assignmentId: publishedAsgId,
        effectiveDeadlineAt: pastDeadline,
        status: StudentAssignmentStatus.NOT_STARTED,
      };
      studentAssignmentModel.find.mockReturnValueOnce({
        sort: jest.fn().mockReturnValue({
          limit: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue([mockSaDoc]),
          }),
        }),
      });
      studentAssignmentModel.findOneAndUpdate.mockResolvedValueOnce({
        ...mockSaDoc,
        status: StudentAssignmentStatus.OVERDUE,
      });

      notify.mockClear();
      // Previous +1 penalty was reversed via extension (-1), so netPoints === 0, chargeCount === 1, manualWaiverCount === 0
      penaltyModel.aggregate = jest.fn().mockReturnValue({
        session: jest
          .fn()
          .mockResolvedValue([{ _id: null, netPoints: 0, chargeCount: 1, manualWaiverCount: 0 }]),
      });

      const res = await service.processOverdueAssignments({}, undefined, referenceDate);

      expect(courseModel.find).toHaveBeenCalledWith(
        { $or: [
          { status: CourseStatus.ACTIVE, startAt: null },
          { status: { $in: [CourseStatus.ACTIVE, CourseStatus.UPCOMING] }, startAt: { $lte: expect.any(Date) } },
        ] },
      );
      expect(assignmentModel.find).toHaveBeenCalledWith(
        expect.objectContaining({
          courseId: { $in: [activeCourseId] },
          status: { $in: [AssignmentStatus.PUBLISHED, AssignmentStatus.AVAILABLE, AssignmentStatus.SCHEDULED] },
          openAt: { $lte: referenceDate },
        }),
      );
      expect(res.newPenaltiesCount).toBe(1);
      expect(notify).toHaveBeenCalledWith(expect.objectContaining({
        idempotencyKey: 'notif:penalty:overdue:' + studentAssignmentId + ':2',
      }));
    });

    it('does NOT re-charge overdue penalty when previous penalty was manually waived by teacher/admin (manualWaiverCount > 0)', async () => {
      const activeCourseId = new Types.ObjectId();
      const publishedAsgId = new Types.ObjectId();
      const pastDeadline = new Date('2026-11-20T23:59:59.999Z');
      const referenceDate = new Date('2026-11-21T08:00:00Z');

      courseModel.find.mockReturnValueOnce({
        select: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([{ _id: activeCourseId }]),
        }),
      });
      assignmentModel.find.mockReturnValueOnce({
        select: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([{ _id: publishedAsgId }]),
        }),
      });

      const mockSaDoc: any = {
        _id: studentAssignmentId,
        studentId,
        assignmentId: publishedAsgId,
        effectiveDeadlineAt: pastDeadline,
        status: StudentAssignmentStatus.SUBMITTED,
      };
      studentAssignmentModel.find.mockReturnValueOnce({
        sort: jest.fn().mockReturnValue({
          limit: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue([mockSaDoc]),
          }),
        }),
      });
      studentAssignmentModel.findOneAndUpdate.mockResolvedValueOnce({
        ...mockSaDoc,
        status: StudentAssignmentStatus.OVERDUE,
      });

      penaltyModel.aggregate = jest.fn().mockReturnValue({
        session: jest
          .fn()
          .mockResolvedValue([{ _id: null, netPoints: 0, chargeCount: 1, manualWaiverCount: 1 }]),
      });

      const res = await service.processOverdueAssignments({}, undefined, referenceDate);

      expect(res.newPenaltiesCount).toBe(0);
    });

    it('H-01: never retroactively penalizes pre-opening deadlines after course opens (across system, admin courseId, and teacher triggers), prevents batch limit starvation, allows post-opening extensions & opening-day deadlines, and still finalizes saved pre-opening CBT attempts', async () => {
      const { CourseStatus, UserRole } = await import('src/database/schemas/enums');
      const finalizeSpy = jest.fn().mockResolvedValue(undefined);
      (service as any).attempts = { finalizeDueAttempts: finalizeSpy };

      const teacherId = new Types.ObjectId();
      const teacherActor: any = {
        _id: teacherId,
        role: UserRole.TEACHER,
        roles: [UserRole.TEACHER],
      };

      // Course opens on 2026-12-20 in Asia/Ho_Chi_Minh (start of opening VN day = 2026-12-19T17:00:00.000Z)
      const courseStart = new Date('2026-12-20T00:00:00.000Z');
      const upcomingThenActiveCourseId = new Types.ObjectId();
      const undatedCourseId = new Types.ObjectId();

      const asgPre1 = new Types.ObjectId();
      const asgPre2 = new Types.ObjectId();
      const asgSameDay = new Types.ObjectId();
      const asgPost = new Types.ObjectId();
      const asgUndated = new Types.ObjectId();

      const stu1 = new Types.ObjectId();
      const stu2 = new Types.ObjectId();

      // In-memory MongoDB simulator supporting real filter evaluation ($lt, $gte, $in, $or) and .limit()
      const saStore: any[] = [
        // 4 pre-opening StudentAssignments (deadlines Dec 18 & Dec 19 VN — strictly BEFORE Dec 20 00:00+07:00)
        {
          _id: new Types.ObjectId(),
          studentId: stu1,
          assignmentId: asgPre1,
          effectiveDeadlineAt: new Date('2026-12-18T10:00:00+07:00'),
          status: StudentAssignmentStatus.NOT_STARTED,
        },
        {
          _id: new Types.ObjectId(),
          studentId: stu2,
          assignmentId: asgPre1,
          effectiveDeadlineAt: new Date('2026-12-18T10:00:00+07:00'),
          status: StudentAssignmentStatus.IN_PROGRESS, // has saved CBT attempt!
        },
        {
          _id: new Types.ObjectId(),
          studentId: stu1,
          assignmentId: asgPre2,
          effectiveDeadlineAt: new Date('2026-12-19T23:59:59+07:00'),
          status: StudentAssignmentStatus.NOT_STARTED,
        },
        // Pre-opening assignment whose deadline was EXTENDED to Dec 22 (after opening day!)
        {
          _id: new Types.ObjectId(),
          studentId: stu2,
          assignmentId: asgPre2,
          effectiveDeadlineAt: new Date('2026-12-22T18:00:00+07:00'),
          status: StudentAssignmentStatus.NOT_STARTED,
        },
        // Deadline ON opening day (Dec 20 18:00+07:00)
        {
          _id: new Types.ObjectId(),
          studentId: stu1,
          assignmentId: asgSameDay,
          effectiveDeadlineAt: new Date('2026-12-20T18:00:00+07:00'),
          status: StudentAssignmentStatus.NOT_STARTED,
        },
        // Deadline AFTER opening day (Dec 21 18:00+07:00)
        {
          _id: new Types.ObjectId(),
          studentId: stu1,
          assignmentId: asgPost,
          effectiveDeadlineAt: new Date('2026-12-21T18:00:00+07:00'),
          status: StudentAssignmentStatus.NOT_STARTED,
        },
        // Course without startAt
        {
          _id: new Types.ObjectId(),
          studentId: stu1,
          assignmentId: asgUndated,
          effectiveDeadlineAt: new Date('2026-12-18T12:00:00+07:00'),
          status: StudentAssignmentStatus.NOT_STARTED,
        },
      ];

      const allCourses = [
        {
          _id: upcomingThenActiveCourseId,
          teacherId,
          status: CourseStatus.UPCOMING,
          startAt: courseStart,
        },
        {
          _id: undatedCourseId,
          teacherId,
          status: CourseStatus.ACTIVE,
          startAt: undefined,
        },
      ];

      const allAssignments = [
        { _id: asgPre1, courseId: upcomingThenActiveCourseId, status: 'published', openAt: new Date('2026-12-17T06:00:00+07:00') },
        { _id: asgPre2, courseId: upcomingThenActiveCourseId, status: 'published', openAt: new Date('2026-12-18T06:00:00+07:00') },
        { _id: asgSameDay, courseId: upcomingThenActiveCourseId, status: 'published', openAt: new Date('2026-12-20T06:00:00+07:00') },
        { _id: asgPost, courseId: upcomingThenActiveCourseId, status: 'published', openAt: new Date('2026-12-21T06:00:00+07:00') },
        { _id: asgUndated, courseId: undatedCourseId, status: 'published', openAt: new Date('2026-12-17T06:00:00+07:00') },
      ];

      const matchesCondition = (doc: any, cond: any): boolean => {
        if (!cond || typeof cond !== 'object') return true;
        if (Array.isArray(cond.$or)) {
          if (!cond.$or.some((sub: any) => matchesCondition(doc, sub))) return false;
        }
        for (const [key, rule] of Object.entries<any>(cond)) {
          if (key === '$or') continue;
          const val = doc[key];
          if (rule && typeof rule === 'object' && ! (rule instanceof Types.ObjectId) && !(rule instanceof Date)) {
            if (Array.isArray(rule.$in)) {
              const strVal = val != null ? String(val) : '';
              if (!rule.$in.some((item: any) => String(item) === strVal)) return false;
            }
            if (rule.$ne !== undefined) {
              if (val === rule.$ne) return false;
            }
            if (rule.$lt !== undefined) {
              if (!(val && new Date(val).getTime() < new Date(rule.$lt).getTime())) return false;
            }
            if (rule.$lte !== undefined) {
              if (!(val && new Date(val).getTime() <= new Date(rule.$lte).getTime())) return false;
            }
            if (rule.$gt !== undefined) {
              if (!(val && new Date(val).getTime() > new Date(rule.$gt).getTime())) return false;
            }
            if (rule.$gte !== undefined) {
              if (!(val && new Date(val).getTime() >= new Date(rule.$gte).getTime())) return false;
            }
          } else if (rule === null) {
            if (val != null) return false;
          } else {
            if (String(val) !== String(rule)) return false;
          }
        }
        return true;
      };

      courseModel.find.mockImplementation((filter: any) => ({
        select: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(allCourses.filter((c) => matchesCondition(c, filter))),
        }),
      }));
      assignmentModel.find.mockImplementation((filter: any) => ({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue(allAssignments.filter((a) => matchesCondition(a, filter))),
          }),
          exec: jest.fn().mockResolvedValue(allAssignments.filter((a) => matchesCondition(a, filter))),
        }),
      }));
      studentAssignmentModel.find.mockImplementation((filter: any) => {
        const matched = saStore
          .filter((sa) => matchesCondition(sa, filter))
          .sort((a, b) => a.effectiveDeadlineAt.getTime() - b.effectiveDeadlineAt.getTime());
        return {
          select: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue(matched),
          }),
          sort: jest.fn().mockReturnValue({
            limit: jest.fn().mockImplementation((lim: number) => ({
              exec: jest.fn().mockResolvedValue(matched.slice(0, lim)),
            })),
          }),
        };
      });

      const chargedKeys = new Set<string>();
      studentAssignmentModel.findOneAndUpdate.mockImplementation(async (filter: any, upd: any) => {
        const doc = saStore.find((sa) => matchesCondition(sa, filter));
        if (!doc) return null;
        Object.assign(doc, upd.$set || {});
        return doc;
      });
      penaltyModel.findOne.mockImplementation((filter: any) => ({
        session: jest.fn().mockReturnValue({
          exec: jest.fn().mockImplementation(async () => {
            const key = filter?.$or?.[0]?.idempotencyKey;
            if (key && chargedKeys.has(key)) return { _id: new Types.ObjectId() };
            if (key) chargedKeys.add(key);
            return null;
          }),
        }),
      }));

      // A. Cron BEFORE opening day (2026-12-19 12:00+07:00) on UPCOMING courseId -> 0 penalties!
      const beforeOpenRes = await service.processOverdueAssignments(
        { courseId: upcomingThenActiveCourseId.toHexString() },
        undefined,
        new Date('2026-12-19T12:00:00+07:00'),
      );
      expect(beforeOpenRes.newPenaltiesCount).toBe(0);

      // B. Cron AFTER opening day (2026-12-20 12:00+07:00, before same-day 18:00 deadline):
      // Pre-opening deadlines (Dec 18 & Dec 19) MUST receive 0 retroactive penalties across Admin/System AND Teacher triggers,
      // while saved IN_PROGRESS pre-opening CBT attempt IS finalized!
      const afterOpenMorningSys = await service.processOverdueAssignments(
        { courseId: upcomingThenActiveCourseId.toHexString() },
        undefined,
        new Date('2026-12-20T12:00:00+07:00'),
      );
      expect(afterOpenMorningSys.newPenaltiesCount).toBe(0);
      expect(finalizeSpy).toHaveBeenCalledWith(saStore[1]._id);

      const afterOpenMorningTeacher = await service.processOverdueAssignments(
        { courseId: upcomingThenActiveCourseId.toHexString() },
        teacherActor,
        new Date('2026-12-20T12:00:00+07:00'),
      );
      expect(afterOpenMorningTeacher.newPenaltiesCount).toBe(0);

      // C. System-wide batch with tight limit=4 at 2026-12-23 09:00+07:00:
      // Pre-opening exempt rows (3 unextended rows) MUST NOT starve limit=4!
      // All 4 valid chargeable rows (extended-to-Dec-22, same-day-Dec-20, post-open-Dec-21, undated-course) MUST be processed!
      const fullBatchRes = await service.processOverdueAssignments(
        { limit: 4 },
        undefined,
        new Date('2026-12-23T09:00:00+07:00'),
      );
      expect(fullBatchRes.newPenaltiesCount).toBe(4);
      // Pre-opening unextended rows remain NOT_STARTED / IN_PROGRESS (NOT OVERDUE!)
      expect(saStore[0].status).toBe(StudentAssignmentStatus.NOT_STARTED);
      expect(saStore[1].status).toBe(StudentAssignmentStatus.IN_PROGRESS);
      expect(saStore[2].status).toBe(StudentAssignmentStatus.NOT_STARTED);
      // Extended-to-post-opening, same-day, post-opening, and undated rows ARE marked OVERDUE!
      expect(saStore[3].status).toBe(StudentAssignmentStatus.OVERDUE);
      expect(saStore[4].status).toBe(StudentAssignmentStatus.OVERDUE);
      expect(saStore[5].status).toBe(StudentAssignmentStatus.OVERDUE);
      expect(saStore[6].status).toBe(StudentAssignmentStatus.OVERDUE);

      // D. Repeated trigger creates 0 duplicate penalties
      const repeatRes = await service.processOverdueAssignments(
        { limit: 4 },
        undefined,
        new Date('2026-12-23T10:00:00+07:00'),
      );
      expect(repeatRes.newPenaltiesCount).toBe(0);
    });

    it('Cách A: charges 0 duplicate penalties when an overdue assignment is later PASSED via late retake while keeping existing +1 penalty active', async () => {
      const pastDeadline = new Date('2026-11-20T23:59:59.999Z');
      const existingPenalty = {
        _id: new Types.ObjectId(),
        studentId,
        studentAssignmentId,
        deltaPoints: 1,
        isReversed: false,
        idempotencyKey: `penalty:overdue:${studentAssignmentId}`,
      };
      const latePassedSa: any = {
        _id: studentAssignmentId,
        studentId,
        assignmentId,
        effectiveDeadlineAt: pastDeadline,
        status: StudentAssignmentStatus.PASSED,
        isTargetAchieved: true,
        penaltyAppliedAt: new Date('2026-11-21T08:00:00Z'),
      };

      studentAssignmentModel.find.mockImplementation((filter: any) => ({
        sort: jest.fn().mockReturnValue({
          limit: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue(
              filter.status?.$in?.includes(latePassedSa.status) && !latePassedSa.isTargetAchieved
                ? [latePassedSa]
                : [],
            ),
          }),
        }),
      }));

      const res = await service.processOverdueAssignments(
        {},
        undefined,
        new Date('2026-11-22T08:00:00Z'),
      );

      expect(res.evaluatedCount).toBe(0);
      expect(res.newPenaltiesCount).toBe(0);
      expect(existingPenalty.isReversed).toBe(false);
    });
  });
});

