import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken, getConnectionToken } from '@nestjs/mongoose';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { PenaltiesService } from './penalties.service';
import { PenaltyTransaction } from 'src/database/schemas/penalty-transaction.schema';
import { StudentProfile } from 'src/database/schemas/student-profile.schema';
import { StudentAssignment } from 'src/database/schemas/student-assignment.schema';
import { Course } from 'src/database/schemas/course.schema';
import { Enrollment } from 'src/database/schemas/enrollment.schema';
import { UserDocument } from 'src/database/schemas/user.schema';
import { UserRole, UserStatus } from 'src/database/schemas/enums';

describe('PenaltiesService', () => {
  let service: PenaltiesService;
  let penaltyModel: any;
  let studentProfileModel: any;
  let studentAssignmentModel: any;
  let courseModel: any;
  let enrollmentModel: any;
  let connection: any;

  const studentId = new Types.ObjectId();
  const teacherId = new Types.ObjectId();
  const transactionId = new Types.ObjectId();
  const studentAssignmentId = new Types.ObjectId();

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

  beforeEach(async () => {
    function MockPenaltyInstance(dto: any) {
      Object.assign(this, dto);
      this._id = new Types.ObjectId();
      this.save = jest.fn().mockResolvedValue(this);
      this.toObject = jest.fn().mockReturnValue({ ...this });
    }

    penaltyModel = MockPenaltyInstance;
    penaltyModel.find = jest.fn();
    penaltyModel.findOne = jest.fn();
    penaltyModel.findOneAndUpdate = jest.fn();
    penaltyModel.findById = jest.fn();
    penaltyModel.countDocuments = jest.fn();
    penaltyModel.aggregate = jest.fn();

    studentProfileModel = {
      findOne: jest.fn(),
      findOneAndUpdate: jest.fn(),
    };

    studentAssignmentModel = {
      findById: jest.fn(),
    };

    courseModel = {
      find: jest.fn(),
      findById: jest.fn(),
    };

    enrollmentModel = {
      find: jest.fn(),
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
        PenaltiesService,
        { provide: getModelToken(PenaltyTransaction.name), useValue: penaltyModel },
        { provide: getModelToken(StudentProfile.name), useValue: studentProfileModel },
        { provide: getModelToken(StudentAssignment.name), useValue: studentAssignmentModel },
        { provide: getModelToken(Course.name), useValue: courseModel },
        { provide: getModelToken(Enrollment.name), useValue: enrollmentModel },
        { provide: getConnectionToken(), useValue: connection },
      ],
    }).compile();

    service = module.get<PenaltiesService>(PenaltiesService);
  });

  describe('getMine', () => {
    it('calculates total penalty points from ledger aggregation', async () => {
      penaltyModel.find.mockReturnValue({
        populate: jest.fn().mockReturnValue({
          skip: jest.fn().mockReturnValue({
            limit: jest.fn().mockReturnValue({
              sort: jest.fn().mockReturnValue({
                exec: jest.fn().mockResolvedValue([]),
              }),
            }),
          }),
        }),
      });

      penaltyModel.countDocuments.mockReturnValue({
        exec: jest.fn().mockResolvedValue(2),
      });

      // Total 2 penalty points from sum of deltaPoints
      penaltyModel.aggregate.mockResolvedValue([{ _id: null, totalPoints: 2 }]);

      const res = await service.getMine(studentActor, {});

      expect(res.totalPoints).toBe(2);
      expect((res as any).totalVnd).toBeUndefined();
    });
  });

  describe('findAll', () => {
    it('returns formatted penalty items and records for Admin with empty list', async () => {
      const adminActor = {
        _id: new Types.ObjectId(),
        role: UserRole.ADMIN,
        status: UserStatus.ACTIVE,
      } as unknown as UserDocument;

      penaltyModel.find.mockReturnValue({
        populate: jest.fn().mockReturnValue({
          skip: jest.fn().mockReturnValue({
            limit: jest.fn().mockReturnValue({
              sort: jest.fn().mockReturnValue({
                exec: jest.fn().mockResolvedValue([]),
              }),
            }),
          }),
        }),
      });

      penaltyModel.countDocuments.mockReturnValue({
        exec: jest.fn().mockResolvedValue(0),
      });

      const res = await service.findAll(adminActor, { status: 'all', page: 1, limit: 20 });

      expect(res.items).toEqual([]);
      expect(res.records).toEqual([]);
      expect(res.total).toBe(0);
    });

    it('filters active penalties for Admin when status=active', async () => {
      const adminActor = {
        _id: new Types.ObjectId(),
        role: UserRole.ADMIN,
        status: UserStatus.ACTIVE,
      } as unknown as UserDocument;

      const mockDoc: any = {
        _id: transactionId,
        studentId: { _id: studentId, fullName: 'Nguyen Van A', email: 'a@test.com' },
        studentAssignmentId: {
          _id: studentAssignmentId,
          assignmentId: { _id: new Types.ObjectId(), title: 'IELTS Reading Test 1' },
        },
        deltaPoints: 1,
        reason: 'Overdue deadline',
        isReversed: false,
        createdAt: new Date('2026-11-18T10:00:00.000Z'),
        toObject: function () {
          return this;
        },
      };

      penaltyModel.find.mockReturnValue({
        populate: jest.fn().mockReturnValue({
          skip: jest.fn().mockReturnValue({
            limit: jest.fn().mockReturnValue({
              sort: jest.fn().mockReturnValue({
                exec: jest.fn().mockResolvedValue([mockDoc]),
              }),
            }),
          }),
        }),
      });

      penaltyModel.countDocuments.mockReturnValue({
        exec: jest.fn().mockResolvedValue(1),
      });

      const res = await service.findAll(adminActor, { status: 'active' });

      expect(res.items.length).toBe(1);
      expect(res.items[0].points).toBe(1);
      expect(res.items[0].reversed).toBe(false);
      expect(res.items[0].studentName).toBe('Nguyen Van A');
      expect(res.items[0].assignmentTitle).toBe('IELTS Reading Test 1');
      expect(res.records).toBe(res.items);
    });

    it('rejects Teacher filtering by studentId not enrolled in teacher courses', async () => {
      const courseId = new Types.ObjectId();
      const otherStudentId = new Types.ObjectId();

      courseModel.find.mockReturnValue({
        select: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([{ _id: courseId }]),
        }),
      });
      enrollmentModel.find.mockReturnValue({
        select: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([{ studentId }]),
        }),
      });

      await expect(
        service.findAll(teacherActor, { studentId: otherStudentId.toHexString() }),
      ).rejects.toThrow(
        new ForbiddenException("You do not have access to this student's penalties"),
      );
    });

    it('allows Teacher filtering by studentId enrolled in teacher courses', async () => {
      const courseId = new Types.ObjectId();

      courseModel.find.mockReturnValue({
        select: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([{ _id: courseId }]),
        }),
      });
      enrollmentModel.find.mockReturnValue({
        select: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([{ studentId }]),
        }),
      });
      penaltyModel.find.mockReturnValue({
        populate: jest.fn().mockReturnValue({
          skip: jest.fn().mockReturnValue({
            limit: jest.fn().mockReturnValue({
              sort: jest.fn().mockReturnValue({
                exec: jest.fn().mockResolvedValue([]),
              }),
            }),
          }),
        }),
      });
      penaltyModel.countDocuments.mockReturnValue({
        exec: jest.fn().mockResolvedValue(0),
      });

      const res = await service.findAll(teacherActor, {
        studentId: studentId.toHexString(),
      });

      expect(res.items).toEqual([]);
      expect(penaltyModel.find).toHaveBeenCalledWith(
        expect.objectContaining({
          studentId,
        }),
      );
    });
  });

  describe('reverse', () => {
    it('creates compensating transaction (-1 pt) and updates profile penaltyPointsCache', async () => {
      const originalPenaltyDoc: any = {
        _id: transactionId,
        studentId,
        studentAssignmentId,
        deltaPoints: 1, // Original penalty
        reason: 'Overdue assignment',
        save: jest.fn().mockResolvedValue(true),
      };

      penaltyModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(originalPenaltyDoc),
      });

      penaltyModel.findOne.mockReturnValue({
        session: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(null),
        }),
        exec: jest.fn().mockResolvedValue(null), // Has not been reversed yet
      });

      penaltyModel.findOneAndUpdate.mockReturnValue({
        exec: jest.fn().mockResolvedValue({ ...originalPenaltyDoc, isReversed: true }),
      });

      studentAssignmentModel.findById.mockReturnValue({
        populate: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            assignmentId: { courseId: new Types.ObjectId() },
          }),
        }),
      });

      courseModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({ teacherId }),
      });

      const profileDoc: any = {
        userId: studentId,
        penaltyPointsCache: 0,
        save: jest.fn().mockResolvedValue(true),
      };

      studentProfileModel.findOneAndUpdate.mockReturnValue({
        exec: jest.fn().mockResolvedValue(profileDoc),
      });
      studentProfileModel.findOne.mockReturnValue({
        session: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(profileDoc),
        }),
      });

      const res = await service.reverse(
        transactionId.toHexString(),
        { reason: 'Đã bổ sung giấy xin phép khám bệnh.' },
        teacherActor,
      );

      expect(res).toBeDefined();
      expect(res.deltaPoints).toBe(-1);
      expect(res.reversedTransactionId).toBe(transactionId.toHexString());
      expect(studentProfileModel.findOneAndUpdate).toHaveBeenCalledWith(
        { userId: studentId },
        { $inc: { penaltyPointsCache: -1 } },
        expect.objectContaining({ new: true }),
      );
    });

    it('fails closed (403) if teacher reverses penalty whose studentAssignment/course cannot be resolved, and reverses full deltaPoints (-3)', async () => {
      const multiPointPenalty: any = {
        _id: transactionId,
        studentId,
        studentAssignmentId,
        deltaPoints: 3,
        reason: 'Custom multi-point penalty',
      };
      penaltyModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(multiPointPenalty),
      });

      // Missing studentAssignment -> Teacher MUST get ForbiddenException (fail-closed!)
      studentAssignmentModel.findById.mockReturnValueOnce({
        populate: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(null),
        }),
      });

      await expect(
        service.reverse(transactionId.toHexString(), { reason: 'Orphan SA' }, teacherActor),
      ).rejects.toThrow(ForbiddenException);

      // Owned course -> reverses -3 points and clamps cache >= 0
      studentAssignmentModel.findById.mockReturnValueOnce({
        populate: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            assignmentId: { courseId: new Types.ObjectId() },
          }),
        }),
      });
      courseModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({ teacherId }),
      });
      penaltyModel.findOne.mockReturnValue({
        session: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue(null) }),
      });
      penaltyModel.findOneAndUpdate.mockReturnValue({
        exec: jest.fn().mockResolvedValue({ ...multiPointPenalty, isReversed: true }),
      });
      studentProfileModel.findOneAndUpdate
        .mockReturnValueOnce({ exec: jest.fn().mockResolvedValue({ penaltyPointsCache: -1 }) })
        .mockReturnValueOnce({ exec: jest.fn().mockResolvedValue({ penaltyPointsCache: 0 }) });

      const reversed = await service.reverse(
        transactionId.toHexString(),
        { reason: 'Valid full reversal' },
        teacherActor,
      );
      expect(reversed.deltaPoints).toBe(-3);
      expect(studentProfileModel.findOneAndUpdate).toHaveBeenCalledWith(
        { userId: studentId },
        { $inc: { penaltyPointsCache: -3 } },
        expect.objectContaining({ new: true }),
      );
      expect(studentProfileModel.findOneAndUpdate).toHaveBeenCalledWith(
        { userId: studentId, penaltyPointsCache: { $lt: 0 } },
        { $set: { penaltyPointsCache: 0 } },
        expect.objectContaining({ new: true }),
      );
    });

    it('rejects reversal if the penalty transaction was already reversed inside transaction', async () => {
      const originalPenaltyDoc: any = {
        _id: transactionId,
        studentId,
        studentAssignmentId,
        deltaPoints: 1,
      };

      penaltyModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(originalPenaltyDoc),
      });

      studentAssignmentModel.findById.mockReturnValue({
        populate: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            assignmentId: { courseId: new Types.ObjectId() },
          }),
        }),
      });

      courseModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({ teacherId }),
      });

      let insideTransaction = false;
      connection.startSession.mockResolvedValue({
        withTransaction: jest.fn().mockImplementation(async (cb: any) => {
          insideTransaction = true;
          try {
            return await cb();
          } finally {
            insideTransaction = false;
          }
        }),
        endSession: jest.fn().mockResolvedValue(true),
      });

      let findOneCalledInsideTx = false;
      const sessionSpy = jest.fn().mockImplementation(() => {
        findOneCalledInsideTx = insideTransaction;
        return {
          exec: jest.fn().mockResolvedValue({ _id: new Types.ObjectId(), reversedTransactionId: transactionId }),
        };
      });
      penaltyModel.findOne.mockReturnValue({
        session: sessionSpy,
        exec: jest.fn().mockImplementation(() => {
          findOneCalledInsideTx = insideTransaction;
          return Promise.resolve({ _id: new Types.ObjectId(), reversedTransactionId: transactionId });
        }),
      });

      await expect(
        service.reverse(
          transactionId.toHexString(),
          { reason: 'Thử reverse lần 2...' },
          teacherActor,
        ),
      ).rejects.toThrow(BadRequestException);

      expect(findOneCalledInsideTx).toBe(true);
      expect(sessionSpy).toHaveBeenCalled();
    });

    it('catches MongoDB E11000 duplicate key error on concurrent reversal and throws ConflictException', async () => {
      const originalPenaltyDoc: any = {
        _id: transactionId,
        studentId,
        studentAssignmentId,
        deltaPoints: 1,
        save: jest.fn().mockResolvedValue(true),
      };

      penaltyModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(originalPenaltyDoc),
      });
      penaltyModel.findOne.mockReturnValue({
        session: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(null),
        }),
      });
      penaltyModel.findOneAndUpdate.mockReturnValue({
        exec: jest.fn().mockResolvedValue({ ...originalPenaltyDoc, isReversed: true }),
      });
      studentAssignmentModel.findById.mockReturnValue({
        populate: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            assignmentId: { courseId: new Types.ObjectId() },
          }),
        }),
      });
      courseModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({ teacherId }),
      });

      const dupErr = Object.assign(new Error('E11000 duplicate key error'), { code: 11000 });
      const origModel = penaltyModel;
      const raceModel: any = jest.fn().mockImplementation((dto: any) => ({
        ...dto,
        _id: new Types.ObjectId(),
        save: jest.fn().mockRejectedValue(dupErr),
      }));
      Object.assign(raceModel, origModel);
      (service as any).penaltyModel = raceModel;

      await expect(
        service.reverse(
          transactionId.toHexString(),
          { reason: 'Concurrent duplicate reversal test' },
          teacherActor,
        ),
      ).rejects.toThrow(new ConflictException('Penalty transaction has already been reversed'));
    });

    it('includes totalPages = Math.ceil(total / limit) on PenaltiesService.getMine and findAll', async () => {
      const makeChain = () => {
        const q: any = {
          populate: jest.fn().mockImplementation(() => q),
          skip: jest.fn().mockImplementation(() => q),
          limit: jest.fn().mockImplementation(() => q),
          sort: jest.fn().mockImplementation(() => q),
          exec: jest.fn().mockResolvedValue([]),
        };
        return q;
      };

      penaltyModel.find.mockReturnValue(makeChain());
      penaltyModel.countDocuments.mockReturnValue({
        exec: jest.fn().mockResolvedValue(21),
      });
      penaltyModel.aggregate.mockResolvedValue([{ totalPoints: 2 }]);

      const mineRes: any = await service.getMine(studentActor, { page: 1, limit: 10 });
      expect(mineRes.totalPages).toBe(3);

      courseModel.find.mockReturnValue({
        select: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([]),
        }),
      });
      enrollmentModel.find.mockReturnValue({
        select: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([]),
        }),
      });
      penaltyModel.find.mockReturnValue(makeChain());
      penaltyModel.countDocuments.mockReturnValue({
        exec: jest.fn().mockResolvedValue(21),
      });

      const allRes: any = await service.findAll(teacherActor, { page: 1, limit: 10 });
      expect(allRes.totalPages).toBe(3);
    });

    it('scopes teacher penalties to assignments in teacher courses (+ teacher manual penalties) and honors query.courseId for Admin', async () => {
      const { Assignment } = await import('src/database/schemas/assignment.schema');
      const teacherCourseId = new Types.ObjectId();
      const adminFilterCourseId = new Types.ObjectId();
      const teacherAsgId = new Types.ObjectId();
      const adminAsgId = new Types.ObjectId();
      const teacherSaId = new Types.ObjectId();
      const adminSaId = new Types.ObjectId();

      const assignmentModelMock = {
        find: jest.fn().mockImplementation((q: any) => ({
          select: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue(
              String(q?.courseId) === String(adminFilterCourseId) ||
                q?.courseId?.$in?.some((id: any) => String(id) === String(adminFilterCourseId))
                ? [{ _id: adminAsgId }]
                : [{ _id: teacherAsgId }],
            ),
          }),
        })),
      };
      studentAssignmentModel.find = jest.fn().mockImplementation((q: any) => ({
        select: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(
            q?.assignmentId?.$in?.some((id: any) => String(id) === String(adminAsgId))
              ? [{ _id: adminSaId }]
              : [{ _id: teacherSaId }],
          ),
        }),
      }));

      const scopedModule: TestingModule = await Test.createTestingModule({
        providers: [
          PenaltiesService,
          { provide: getModelToken(PenaltyTransaction.name), useValue: penaltyModel },
          { provide: getModelToken(StudentProfile.name), useValue: studentProfileModel },
          { provide: getModelToken(StudentAssignment.name), useValue: studentAssignmentModel },
          { provide: getModelToken(Assignment.name), useValue: assignmentModelMock },
          { provide: getModelToken(Course.name), useValue: courseModel },
          { provide: getModelToken(Enrollment.name), useValue: enrollmentModel },
          { provide: getConnectionToken(), useValue: connection },
        ],
      }).compile();
      const scopedService = scopedModule.get<PenaltiesService>(PenaltiesService);

      const makeChain = () => {
        const q: any = {
          populate: jest.fn().mockImplementation(() => q),
          skip: jest.fn().mockImplementation(() => q),
          limit: jest.fn().mockImplementation(() => q),
          sort: jest.fn().mockImplementation(() => q),
          exec: jest.fn().mockResolvedValue([]),
        };
        return q;
      };

      // 1. Admin filtering by query.courseId scopes studentAssignmentId to that course's assignments
      const adminActor: any = {
        _id: new Types.ObjectId(),
        role: UserRole.ADMIN,
        status: UserStatus.ACTIVE,
      };
      penaltyModel.find.mockReturnValue(makeChain());
      penaltyModel.countDocuments.mockReturnValue({ exec: jest.fn().mockResolvedValue(0) });

      await scopedService.findAll(adminActor, {
        courseId: adminFilterCourseId.toHexString(),
      });
      expect(penaltyModel.find).toHaveBeenLastCalledWith(
        expect.objectContaining({
          studentAssignmentId: { $in: [adminSaId] },
        }),
      );

      // 2. Teacher findAll scopes to teacher's course assignments OR manual penalties created by that teacher
      courseModel.find.mockReturnValue({
        select: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([{ _id: teacherCourseId }]),
        }),
      });
      enrollmentModel.find.mockReturnValue({
        select: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([{ studentId }]),
        }),
      });
      penaltyModel.find.mockReturnValue(makeChain());

      await scopedService.findAll(teacherActor, { page: 1, limit: 10 });
      const teacherFilter = penaltyModel.find.mock.calls[penaltyModel.find.mock.calls.length - 1][0];
      expect(JSON.stringify(teacherFilter)).toContain(teacherSaId.toHexString());
      expect(JSON.stringify(teacherFilter)).toContain(teacherId.toHexString());
    });

    it('clears studentAssignment.penaltyAppliedAt when reversing a penalty (JOB-02)', async () => {
      const originalPenaltyDoc: any = {
        _id: transactionId,
        studentId,
        studentAssignmentId,
        deltaPoints: 1,
        reason: 'Overdue assignment',
      };
      penaltyModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(originalPenaltyDoc),
      });
      penaltyModel.findOne.mockReturnValue({
        session: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue(null) }),
      });
      penaltyModel.findOneAndUpdate.mockReturnValue({
        exec: jest.fn().mockResolvedValue({ ...originalPenaltyDoc, isReversed: true }),
      });
      studentAssignmentModel.findById.mockReturnValue({
        populate: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            assignmentId: { courseId: new Types.ObjectId() },
          }),
        }),
      });
      studentAssignmentModel.updateOne = jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue({ modifiedCount: 1 }),
      });
      courseModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({ teacherId }),
      });
      studentProfileModel.findOneAndUpdate.mockReturnValue({
        exec: jest.fn().mockResolvedValue({ penaltyPointsCache: 0 }),
      });

      await service.reverse(
        transactionId.toHexString(),
        { reason: 'Hủy phạt trễ hạn và xóa penaltyAppliedAt' },
        teacherActor,
      );

      expect(studentAssignmentModel.updateOne).toHaveBeenCalledWith(
        { _id: studentAssignmentId },
        { $unset: { penaltyAppliedAt: '' } },
        expect.anything(),
      );
    });
  });

  describe('getStudentMonthlySummary (Task 5)', () => {
    it('counts only transactions inside createVnMonthBounds(month), excludes reversed from activeMonthPoints, computes nextResetDateVn=01/01/2027 for 2026-12, and distinguishes ABSENT from CANCELLED per course', async () => {
      const { Lesson } = await import('src/database/schemas/lesson.schema');
      const { EnrollmentStatus, LessonStatus } = await import('src/database/schemas/enums');

      const courseId = new Types.ObjectId();
      const decActiveTxId = new Types.ObjectId();
      const decReversedTxId = new Types.ObjectId();
      const decReversalCompId = new Types.ObjectId();
      const novTxId = new Types.ObjectId();
      const sa1Id = new Types.ObjectId();
      const sa2Id = new Types.ObjectId();

      const presentLessonId = new Types.ObjectId();
      const absentLessonId = new Types.ObjectId();
      const cancelledLessonId = new Types.ObjectId();
      const futureLessonId = new Types.ObjectId();

      const penaltyDocs = [
        {
          _id: decActiveTxId,
          studentId,
          studentAssignmentId: {
            _id: sa1Id,
            assignmentId: {
              _id: new Types.ObjectId(),
              title: 'Reading Passage 2',
              courseId: { _id: courseId, code: 'I65', title: 'IELTS 6.5' },
            },
          },
          deltaPoints: 1,
          reason: 'Assignment overdue beyond effective deadline',
          isReversed: false,
          createdAt: new Date('2026-12-01T00:00:00.000Z'), // 07:00 VN on 2026-12-01
          toObject: function () {
            return this;
          },
        },
        {
          _id: decReversedTxId,
          studentId,
          studentAssignmentId: {
            _id: sa2Id,
            assignmentId: {
              _id: new Types.ObjectId(),
              title: 'Listening Section 1',
              courseId: { _id: courseId, code: 'I65', title: 'IELTS 6.5' },
            },
          },
          deltaPoints: 1,
          reason: 'Overdue deadline',
          isReversed: true,
          reversedAt: new Date('2026-12-10T05:00:00.000Z'),
          reversedBy: { _id: teacherId, fullName: 'Cô Lan', email: 'lan@test.com' },
          reversalReason: 'Học viên có giấy phép ốm',
          createdAt: new Date('2026-12-09T10:00:00.000Z'),
          toObject: function () {
            return this;
          },
        },
        {
          _id: decReversalCompId,
          studentId,
          studentAssignmentId: sa2Id,
          deltaPoints: -1,
          reason: '[REVERSAL] Học viên có giấy phép ốm',
          reversedTransactionId: decReversedTxId,
          createdAt: new Date('2026-12-10T05:00:00.000Z'),
          toObject: function () {
            return this;
          },
        },
        {
          _id: novTxId,
          studentId,
          studentAssignmentId: sa1Id,
          deltaPoints: 1,
          reason: 'November penalty',
          isReversed: false,
          // 2026-11-30T16:59:59.999Z === 2026-11-30T23:59:59.999+07:00 (still November in VN!)
          createdAt: new Date('2026-11-30T16:59:59.999Z'),
          toObject: function () {
            return this;
          },
        },
      ];

      penaltyModel.find.mockReturnValue({
        populate: jest.fn().mockReturnValue({
          sort: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue(penaltyDocs),
          }),
        }),
      });

      enrollmentModel.find.mockReturnValue({
        select: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([
            { courseId, status: EnrollmentStatus.ACTIVE, joinedAt: new Date(Date.now() - 11 * 86400_000) },
          ]),
        }),
      });

      courseModel.find.mockReturnValue({
        select: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([
            { _id: courseId, code: 'I65', title: 'IELTS 6.5' },
          ]),
        }),
      });

      const nowMs = Date.now();
      const lessonModelMock = {
        find: jest.fn().mockReturnValue({
          select: jest.fn().mockReturnValue({
            sort: jest.fn().mockReturnValue({
              exec: jest.fn().mockResolvedValue([
                {
                  _id: new Types.ObjectId(), courseId, status: LessonStatus.COMPLETED,
                  startAt: new Date(nowMs - 12 * 86400_000), endAt: new Date(nowMs - 12 * 86400_000 + 5400_000),
                  absentStudentIds: [],
                },
                {
                  _id: presentLessonId,
                  courseId,
                  title: 'Buổi 1',
                  startAt: new Date(nowMs - 10 * 86400_000),
                  endAt: new Date(nowMs - 10 * 86400_000 + 5400_000),
                  status: LessonStatus.COMPLETED,
                  absentStudentIds: [],
                  deletedAt: null,
                },
                {
                  _id: absentLessonId,
                  courseId,
                  title: 'Buổi 2',
                  startAt: new Date(nowMs - 7 * 86400_000),
                  endAt: new Date(nowMs - 7 * 86400_000 + 5400_000),
                  status: LessonStatus.SCHEDULED, // past endAt counts as completed
                  absentStudentIds: [studentId],
                  deletedAt: null,
                },
                {
                  _id: cancelledLessonId,
                  courseId,
                  title: 'Buổi 3',
                  startAt: new Date(nowMs - 5 * 86400_000),
                  endAt: new Date(nowMs - 5 * 86400_000 + 5400_000),
                  status: LessonStatus.CANCELLED,
                  absentStudentIds: [studentId], // must NEVER count as absence
                  deletedAt: null,
                },
                {
                  _id: futureLessonId,
                  courseId,
                  title: 'Buổi 4 (tương lai)',
                  startAt: new Date(nowMs + 2 * 86400_000),
                  endAt: new Date(nowMs + 2 * 86400_000 + 5400_000),
                  status: LessonStatus.SCHEDULED,
                  absentStudentIds: [],
                  deletedAt: null,
                },
              ]),
            }),
          }),
        }),
      };

      const summaryModule: TestingModule = await Test.createTestingModule({
        providers: [
          PenaltiesService,
          { provide: getModelToken(PenaltyTransaction.name), useValue: penaltyModel },
          { provide: getModelToken(StudentProfile.name), useValue: studentProfileModel },
          { provide: getModelToken(StudentAssignment.name), useValue: studentAssignmentModel },
          { provide: getModelToken(Course.name), useValue: courseModel },
          { provide: getModelToken(Enrollment.name), useValue: enrollmentModel },
          { provide: getModelToken(Lesson.name), useValue: lessonModelMock },
          { provide: getConnectionToken(), useValue: connection },
        ],
      }).compile();
      const summaryService = summaryModule.get<PenaltiesService>(PenaltiesService);

      const summary = await (summaryService as any).getStudentMonthlySummary(
        studentActor,
        '2026-12',
      );

      expect(summary.month).toBe('2026-12');
      expect(summary.nextResetDateVn).toBe('01/01/2027');
      expect(summary.activeMonthPoints).toBe(1);
      expect(summary.monthlyRecordedCount).toBe(2);
      expect(summary.monthlyReversedCount).toBe(1);
      expect(summary.transactions).toHaveLength(2);
      expect(summary.transactions.find((t: any) => t.id === decReversedTxId.toHexString())).toMatchObject({
        reversed: true,
        reversedByName: 'Cô Lan',
        reversalReason: 'Học viên có giấy phép ốm',
        studentAssignmentId: sa2Id.toHexString(),
        assignmentTitle: 'Listening Section 1',
      });

      expect(summary.courseAttendance).toHaveLength(1);
      expect(summary.courseAttendance[0]).toMatchObject({
        courseId: courseId.toHexString(),
        courseTitle: 'IELTS 6.5',
        completedLessonsCount: 2,
        attendedCount: 1,
        absentCount: 1,
        cancelledCount: 1,
      });
      const states = summary.courseAttendance[0].recentSessions.map((s: any) => ({
        lessonId: s.lessonId,
        state: s.state,
      }));
      expect(states).toContainEqual({ lessonId: presentLessonId.toHexString(), state: 'PRESENT' });
      expect(states).toContainEqual({ lessonId: absentLessonId.toHexString(), state: 'ABSENT' });
      expect(states).toContainEqual({ lessonId: cancelledLessonId.toHexString(), state: 'CANCELLED' });
      expect(states.find((s: any) => s.lessonId === futureLessonId.toHexString())).toBeUndefined();
    });

    it('rejects invalid month format with BadRequestException and non-student with ForbiddenException', async () => {
      await expect(
        (service as any).getStudentMonthlySummary(studentActor, '2026-13'),
      ).rejects.toThrow(BadRequestException);
      await expect(
        (service as any).getStudentMonthlySummary(teacherActor, '2026-12'),
      ).rejects.toThrow(ForbiddenException);
    });
  });
});

