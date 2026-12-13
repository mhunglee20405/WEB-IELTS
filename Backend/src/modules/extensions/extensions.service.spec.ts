import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken, getConnectionToken } from '@nestjs/mongoose';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { ExtensionsService } from './extensions.service';
import { ExtensionRequest } from 'src/database/schemas/extension-request.schema';
import { StudentAssignment } from 'src/database/schemas/student-assignment.schema';
import { Assignment } from 'src/database/schemas/assignment.schema';
import { Course } from 'src/database/schemas/course.schema';
import { PenaltyTransaction } from 'src/database/schemas/penalty-transaction.schema';
import { StudentProfile } from 'src/database/schemas/student-profile.schema';
import { UserDocument } from 'src/database/schemas/user.schema';
import { NotificationsService } from 'src/modules/notifications/notifications.service';
import { AuditService } from 'src/modules/audit/audit.service';
import {
  ExtensionRequestStatus,
  StudentAssignmentStatus,
  UserRole,
  UserStatus,
} from 'src/database/schemas/enums';

describe('ExtensionsService', () => {
  let service: ExtensionsService;
  let extensionModel: any;
  let studentAssignmentModel: any;
  let assignmentModel: any;
  let courseModel: any;
  let connection: any;

  const studentId = new Types.ObjectId();
  const otherStudentId = new Types.ObjectId();
  const teacherId = new Types.ObjectId();
  const assignmentId = new Types.ObjectId();
  const studentAssignmentId = new Types.ObjectId();
  const requestId = new Types.ObjectId();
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

  const futureEffectiveDeadline = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000); // 2 days from now
  const requestedDeadline = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000); // 5 days from now

  const sampleStudentAssignment = {
    _id: studentAssignmentId,
    studentId,
    assignmentId,
    effectiveDeadlineAt: futureEffectiveDeadline,
    status: StudentAssignmentStatus.NOT_STARTED,
    save: jest.fn().mockResolvedValue(true),
  };

  beforeEach(async () => {
    function MockExtensionInstance(dto: any) {
      Object.assign(this, dto);
      this._id = requestId;
      this.status = dto.status || ExtensionRequestStatus.PENDING;
      this.save = jest.fn().mockResolvedValue(this);
      this.toObject = jest.fn().mockReturnValue({ ...this });
    }

    extensionModel = MockExtensionInstance;
    extensionModel.find = jest.fn();
    extensionModel.findOne = jest.fn();
    extensionModel.findOneAndUpdate = jest.fn();
    extensionModel.findById = jest.fn();
    extensionModel.countDocuments = jest.fn();

    studentAssignmentModel = {
      findById: jest.fn(),
    };

    assignmentModel = {
      findById: jest.fn().mockReturnValue({
        session: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue({ courseId, status: 'published' }),
      }),
    };

    courseModel = {
      findById: jest.fn(),
      find: jest.fn(),
    };

    const penaltyModelMock: any = jest.fn().mockImplementation((dto: any) => ({
      ...dto,
      save: jest.fn().mockResolvedValue(true),
    }));
    penaltyModelMock.find = jest.fn().mockReturnValue({
      session: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue([]),
      }),
    });

    const studentProfileModelMock = {
      updateOne: jest.fn().mockResolvedValue(true),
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
        ExtensionsService,
        { provide: getModelToken(ExtensionRequest.name), useValue: extensionModel },
        { provide: getModelToken(StudentAssignment.name), useValue: studentAssignmentModel },
        { provide: getModelToken(Assignment.name), useValue: assignmentModel },
        { provide: getModelToken(Course.name), useValue: courseModel },
        { provide: getModelToken(PenaltyTransaction.name), useValue: penaltyModelMock },
        { provide: getModelToken(StudentProfile.name), useValue: studentProfileModelMock },
        { provide: getConnectionToken(), useValue: connection },
      ],
    }).compile();

    service = module.get<ExtensionsService>(ExtensionsService);
  });

  describe('create & Quota limit', () => {
    it('throws ForbiddenException if student attempts to extend another student assignment', async () => {
      studentAssignmentModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          ...sampleStudentAssignment,
          studentId: otherStudentId, // Belongs to someone else
        }),
      });

      await expect(
        service.create(
          {
            studentAssignmentId: studentAssignmentId.toHexString(),
            requestedDeadlineAt: requestedDeadline.toISOString(),
            reason: 'Xin gia hạn bài tập...',
          },
          studentActor,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('throws BadRequestException if requested deadline is earlier than current effective deadline', async () => {
      studentAssignmentModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(sampleStudentAssignment),
      });

      const earlierDeadline = new Date(futureEffectiveDeadline.getTime() - 1000);

      await expect(
        service.create(
          {
            studentAssignmentId: studentAssignmentId.toHexString(),
            requestedDeadlineAt: earlierDeadline.toISOString(),
            reason: 'Xin gia hạn sớm hơn...',
          },
          studentActor,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('throws BadRequestException if student has reached monthly quota of 3 requests', async () => {
      studentAssignmentModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(sampleStudentAssignment),
      });

      assignmentModel.findById.mockReturnValue({
        session: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue({ status: 'published', courseId }),
      });

      // No pending request
      extensionModel.findOne.mockReturnValue({
        session: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(null),
        }),
      });

      // 3 existing requests already created this month
      extensionModel.countDocuments.mockReturnValue({
        session: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(3),
        }),
      });

      await expect(
        service.create(
          {
            studentAssignmentId: studentAssignmentId.toHexString(),
            requestedDeadlineAt: requestedDeadline.toISOString(),
            reason: 'Xin gia hạn lần thứ 4...',
          },
          studentActor,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('auto-approves extension request when within monthly quota (X < 3), updates effectiveDeadlineAt, reverses active overdue penalties, and notifies course teacher', async () => {
      const createdReversals: any[] = [];
      const penaltyModelMock: any = jest.fn().mockImplementation((dto: any) => {
        createdReversals.push(dto);
        return {
          ...dto,
          _id: new Types.ObjectId(),
          save: jest.fn().mockResolvedValue(true),
        };
      });
      const activePenalty: any = {
        _id: new Types.ObjectId(),
        studentId,
        studentAssignmentId,
        deltaPoints: 1,
        isReversed: false,
        save: jest.fn().mockResolvedValue(true),
      };
      penaltyModelMock.find = jest.fn().mockReturnValue({
        session: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([activePenalty]),
        }),
      });

      const studentProfileUpdateMock = jest.fn().mockResolvedValue(true);
      const notifMock = { create: jest.fn().mockResolvedValue({}) };
      const auditMock = { log: jest.fn().mockResolvedValue({}) };

      const module: TestingModule = await Test.createTestingModule({
        providers: [
          ExtensionsService,
          { provide: getModelToken(ExtensionRequest.name), useValue: extensionModel },
          { provide: getModelToken(StudentAssignment.name), useValue: studentAssignmentModel },
          { provide: getModelToken(Assignment.name), useValue: assignmentModel },
          { provide: getModelToken(Course.name), useValue: courseModel },
          { provide: getModelToken(PenaltyTransaction.name), useValue: penaltyModelMock },
          { provide: getModelToken(StudentProfile.name), useValue: { updateOne: studentProfileUpdateMock } },
          { provide: getConnectionToken(), useValue: connection },
          { provide: NotificationsService, useValue: notifMock },
          { provide: AuditService, useValue: auditMock },
        ],
      }).compile();

      const autoService = module.get<ExtensionsService>(ExtensionsService);

      const overdueSa: any = {
        _id: studentAssignmentId,
        studentId,
        assignmentId,
        effectiveDeadlineAt: futureEffectiveDeadline,
        status: StudentAssignmentStatus.OVERDUE,
        save: jest.fn().mockResolvedValue(true),
      };

      studentAssignmentModel.findById.mockReturnValue({
        session: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(overdueSa),
        }),
        exec: jest.fn().mockResolvedValue(overdueSa),
      });

      assignmentModel.findById.mockReturnValue({
        session: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue({ status: 'published',
          _id: assignmentId,
          courseId,
          title: 'Reading Passage 1 — Urban Microclimates',
        }),
      });

      courseModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: courseId,
          title: 'IELTS 6.5 K12',
          teacherId,
        }),
      });

      // Only 1 existing request in current VN month -> this will be 2/3
      extensionModel.countDocuments.mockReturnValue({
        session: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(1),
        }),
      });

      extensionModel.findOne.mockReturnValue({
        session: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(null),
        }),
      });

      const res = await autoService.create(
        {
          studentAssignmentId: studentAssignmentId.toHexString(),
          requestedDeadlineAt: requestedDeadline.toISOString(),
          reason: 'Bị ốm đột xuất xin dời hạn nộp 3 ngày.',
        },
        { ...studentActor, fullName: 'Khổng Phú Cường' } as unknown as UserDocument,
      );

      expect(res).toBeDefined();
      expect(res.status).toBe(ExtensionRequestStatus.APPROVED);
      expect(res.grantedDueAt).toBe(requestedDeadline.toISOString());
      expect(res.reviewNote).toContain('2/3');
      expect(overdueSa.originalDeadlineAt).toEqual(futureEffectiveDeadline);
      expect(overdueSa.effectiveDeadlineAt).toEqual(requestedDeadline);
      expect(overdueSa.status).toBe(StudentAssignmentStatus.NOT_STARTED);
      expect(overdueSa.save).toHaveBeenCalled();

      // Active overdue penalty reversed
      expect(createdReversals).toHaveLength(1);
      expect(createdReversals[0].deltaPoints).toBe(-1);
      expect(activePenalty.isReversed).toBe(true);

      // Notification sent to teacher (not student manual review wait)
      expect(notifMock.create).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: teacherId.toHexString(),
          title: expect.stringContaining('2/3'),
          body: expect.stringContaining('Khổng Phú Cường'),
          payload: expect.objectContaining({
            targetUrl: `/teacher/assignments/${assignmentId.toHexString()}/results`,
            usedInMonth: 2,
            limitPerMonth: 3,
          }),
        }),
      );
      expect(auditMock.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'EXTENSION_AUTO_APPROVED',
        }),
      );
    });
  });

  describe('review', () => {
    it('approves request and atomically updates effectiveDeadlineAt on StudentAssignment', async () => {
      const mockRequestDoc: any = {
        _id: requestId,
        studentId,
        courseId,
        studentAssignmentId,
        requestedDeadlineAt: requestedDeadline,
        status: ExtensionRequestStatus.PENDING,
        save: jest.fn().mockResolvedValue(true),
        toObject: function () {
          return { ...this };
        },
      };

      extensionModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(mockRequestDoc),
      });

      extensionModel.findOneAndUpdate.mockReturnValue({
        exec: jest.fn().mockImplementation(async () => {
          mockRequestDoc.status = ExtensionRequestStatus.APPROVED;
          mockRequestDoc.reviewedBy = teacherId;
          return mockRequestDoc;
        }),
      });

      courseModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({ _id: courseId, teacherId }),
      });

      const updatedSa: any = {
        _id: studentAssignmentId,
        studentId,
        effectiveDeadlineAt: futureEffectiveDeadline,
        status: StudentAssignmentStatus.OVERDUE,
        save: jest.fn().mockResolvedValue(true),
      };

      studentAssignmentModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(updatedSa),
      });

      const res = await service.review(
        requestId.toHexString(),
        {
          status: ExtensionRequestStatus.APPROVED,
          reviewNote: 'Đồng ý gia hạn.',
        },
        teacherActor,
      );

      expect(mockRequestDoc.status).toBe(ExtensionRequestStatus.APPROVED);
      expect(mockRequestDoc.reviewedBy).toBe(teacherId);
      // StudentAssignment effective deadline was updated to requestedDeadline
      expect(updatedSa.effectiveDeadlineAt).toEqual(requestedDeadline);
      // If assignment was OVERDUE, reverts to NOT_STARTED / SUBMITTED
      expect(updatedSa.status).toBe(StudentAssignmentStatus.NOT_STARTED);
      expect(res.status).toBe(ExtensionRequestStatus.APPROVED);
    });

    it('rejects request and preserves previous effective deadline on StudentAssignment', async () => {
      const mockRequestDoc: any = {
        _id: requestId,
        studentId,
        courseId,
        studentAssignmentId,
        requestedDeadlineAt: requestedDeadline,
        status: ExtensionRequestStatus.PENDING,
        save: jest.fn().mockResolvedValue(true),
        toObject: function () {
          return { ...this };
        },
      };

      extensionModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(mockRequestDoc),
      });

      extensionModel.findOneAndUpdate.mockReturnValue({
        exec: jest.fn().mockImplementation(async () => {
          mockRequestDoc.status = ExtensionRequestStatus.REJECTED;
          mockRequestDoc.reviewedBy = teacherId;
          return mockRequestDoc;
        }),
      });

      courseModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({ _id: courseId, teacherId }),
      });

      const originalDeadline = new Date(futureEffectiveDeadline);
      const updatedSa: any = {
        _id: studentAssignmentId,
        studentId,
        effectiveDeadlineAt: originalDeadline,
        status: StudentAssignmentStatus.NOT_STARTED,
        save: jest.fn().mockResolvedValue(true),
      };

      studentAssignmentModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(updatedSa),
      });

      const res = await service.review(
        requestId.toHexString(),
        {
          status: ExtensionRequestStatus.REJECTED,
          reviewNote: 'Không chấp thuận do lý do không chính đáng.',
        },
        teacherActor,
      );

      expect(mockRequestDoc.status).toBe(ExtensionRequestStatus.REJECTED);
      // Effective deadline is preserved
      expect(updatedSa.effectiveDeadlineAt).toEqual(originalDeadline);
      expect(res.status).toBe(ExtensionRequestStatus.REJECTED);
    });

    it('prevents concurrent double-review via atomic PENDING findOneAndUpdate inside transaction', async () => {
      const mockRequestDoc: any = {
        _id: requestId,
        studentId,
        courseId,
        studentAssignmentId,
        requestedDeadlineAt: requestedDeadline,
        status: ExtensionRequestStatus.PENDING,
        save: jest.fn().mockResolvedValue(true),
        toObject: function () {
          return { ...this };
        },
      };

      extensionModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(mockRequestDoc),
      });
      courseModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({ _id: courseId, teacherId }),
      });
      // Concurrent review already changed status before transaction claimed PENDING lock
      extensionModel.findOneAndUpdate.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });

      const updatedSa: any = {
        _id: studentAssignmentId,
        studentId,
        effectiveDeadlineAt: futureEffectiveDeadline,
        status: StudentAssignmentStatus.OVERDUE,
        save: jest.fn().mockResolvedValue(true),
      };
      studentAssignmentModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(updatedSa),
      });

      await expect(
        service.review(
          requestId.toHexString(),
          { status: ExtensionRequestStatus.APPROVED },
          teacherActor,
        ),
      ).rejects.toThrow(new BadRequestException('Extension request has already been reviewed'));

      expect(updatedSa.save).not.toHaveBeenCalled();
    });

    it('writes actorId (not createdBy) on reversal, persists reversedBy/reversedAt/reversalReason, and logs effectiveStatus/effectiveReviewNote', async () => {
      const createdReversals: any[] = [];
      const penaltyModelMock: any = jest.fn().mockImplementation((dto: any) => {
        createdReversals.push(dto);
        return {
          ...dto,
          _id: new Types.ObjectId(),
          save: jest.fn().mockResolvedValue(true),
        };
      });

      const activePenalty: any = {
        _id: new Types.ObjectId(),
        studentId,
        studentAssignmentId,
        deltaPoints: 1,
        isReversed: false,
        save: jest.fn().mockResolvedValue(true),
      };

      penaltyModelMock.find = jest.fn().mockReturnValue({
        session: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([activePenalty]),
        }),
      });

      const notifMock = { create: jest.fn().mockResolvedValue({}) };
      const auditMock = { log: jest.fn().mockResolvedValue({}) };

      const module: TestingModule = await Test.createTestingModule({
        providers: [
          ExtensionsService,
          { provide: getModelToken(ExtensionRequest.name), useValue: extensionModel },
          { provide: getModelToken(StudentAssignment.name), useValue: studentAssignmentModel },
          { provide: getModelToken(Assignment.name), useValue: assignmentModel },
          { provide: getModelToken(Course.name), useValue: courseModel },
          { provide: getModelToken(PenaltyTransaction.name), useValue: penaltyModelMock },
          { provide: getModelToken(StudentProfile.name), useValue: { updateOne: jest.fn().mockResolvedValue(true) } },
          { provide: getConnectionToken(), useValue: connection },
          { provide: NotificationsService, useValue: notifMock },
          { provide: AuditService, useValue: auditMock },
        ],
      }).compile();

      const fullService = module.get<ExtensionsService>(ExtensionsService);

      const mockRequestDoc: any = {
        _id: requestId,
        studentId,
        courseId,
        studentAssignmentId,
        requestedDeadlineAt: requestedDeadline,
        status: ExtensionRequestStatus.PENDING,
        save: jest.fn().mockResolvedValue(true),
        toObject: function () {
          return { ...this };
        },
      };

      extensionModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(mockRequestDoc),
      });
      extensionModel.findOneAndUpdate.mockReturnValue({
        exec: jest.fn().mockImplementation(async (_f: any, u: any) => ({
          ...mockRequestDoc,
          ...(u?.$set || {}),
          toObject() {
            return { ...this };
          },
        })),
      });
      courseModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({ _id: courseId, teacherId }),
      });
      const updatedSa: any = {
        _id: studentAssignmentId,
        studentId,
        effectiveDeadlineAt: futureEffectiveDeadline,
        status: StudentAssignmentStatus.OVERDUE,
        save: jest.fn().mockResolvedValue(true),
      };
      studentAssignmentModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(updatedSa),
      });

      await fullService.review(
        requestId.toHexString(),
        {
          decision: ExtensionRequestStatus.APPROVED,
          decisionNote: 'Approved via decision alias',
        },
        teacherActor,
      );

      expect(createdReversals).toHaveLength(1);
      expect(createdReversals[0].actorId).toEqual(teacherId);
      expect(createdReversals[0].createdBy).toBeUndefined();

      expect(activePenalty.isReversed).toBe(true);
      expect(activePenalty.reversedBy).toEqual(teacherId);
      expect(activePenalty.reversedAt).toBeInstanceOf(Date);
      expect(activePenalty.reversalReason).toBe(createdReversals[0].reason);
      expect(activePenalty.save).toHaveBeenCalled();

      expect(notifMock.create).toHaveBeenCalledWith(
        expect.objectContaining({
          payload: expect.objectContaining({
            status: ExtensionRequestStatus.APPROVED,
            reviewNote: 'Approved via decision alias',
          }),
        }),
      );
      expect(auditMock.log).toHaveBeenCalledWith(
        expect.objectContaining({
          metadata: expect.objectContaining({
            status: ExtensionRequestStatus.APPROVED,
            reviewNote: 'Approved via decision alias',
          }),
        }),
      );
    });

    it('enforces max 7-day extension horizon & transactional .session(session) in create, and rejects past approvedDeadlineAt in review (HIGH-09)', async () => {
      const sessionSpy = jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          ...sampleStudentAssignment,
          effectiveDeadlineAt: futureEffectiveDeadline,
          save: jest.fn().mockResolvedValue(true),
        }),
      });
      studentAssignmentModel.findById.mockReturnValue({
        session: sessionSpy,
        exec: jest.fn().mockResolvedValue({
          ...sampleStudentAssignment,
          effectiveDeadlineAt: futureEffectiveDeadline,
          save: jest.fn().mockResolvedValue(true),
        }),
      });
      assignmentModel.findById.mockReturnValue({
        session: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue({ status: 'published', _id: assignmentId, courseId }),
      });
      extensionModel.countDocuments.mockReturnValue({
        session: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(0),
        }),
      });

      // 8 days past effectiveDeadlineAt -> must throw BadRequestException
      const eightDaysPastEffective = new Date(
        futureEffectiveDeadline.getTime() + 8 * 24 * 60 * 60 * 1000,
      );
      await expect(
        service.create(
          {
            studentAssignmentId: studentAssignmentId.toHexString(),
            requestedDeadlineAt: eightDaysPastEffective.toISOString(),
            reason: 'Xin gia hạn quá 7 ngày...',
          },
          studentActor,
        ),
      ).rejects.toThrow(BadRequestException);

      // Valid 3-day extension -> loads studentAssignment with .session(session) inside transaction
      await service.create(
        {
          studentAssignmentId: studentAssignmentId.toHexString(),
          requestedDeadlineAt: requestedDeadline.toISOString(),
          reason: 'Xin gia hạn hợp lệ 3 ngày.',
        },
        studentActor,
      );
      expect(sessionSpy).toHaveBeenCalled();

      // Past approvedDeadlineAt in review -> must throw BadRequestException
      extensionModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: requestId,
          studentId,
          courseId,
          studentAssignmentId,
          requestedDeadlineAt: requestedDeadline,
          status: ExtensionRequestStatus.PENDING,
        }),
      });
      courseModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({ _id: courseId, teacherId }),
      });

      await expect(
        service.review(
          requestId.toHexString(),
          {
            status: ExtensionRequestStatus.APPROVED,
            approvedDeadlineAt: new Date(Date.now() - 60_000).toISOString(),
          },
          teacherActor,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('includes totalPages = Math.ceil(total / limit) on ExtensionsService.findMine and findAll', async () => {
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
      extensionModel.find.mockReturnValue(makeChain());
      extensionModel.countDocuments.mockReturnValue({
        exec: jest.fn().mockResolvedValue(25),
      });

      const mineRes: any = await service.findMine(studentActor, { page: 1, limit: 10 });
      expect(mineRes.totalPages).toBe(3);

      courseModel.find = jest.fn().mockReturnValue({
        select: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([{ _id: courseId }]),
        }),
      });
      extensionModel.find.mockReturnValue(makeChain());
      extensionModel.countDocuments.mockReturnValue({
        exec: jest.fn().mockResolvedValue(25),
      });

      const allRes: any = await service.findAll(teacherActor, { page: 1, limit: 10 });
      expect(allRes.totalPages).toBe(3);
    });

    it('clamps StudentProfile.penaltyPointsCache >= 0 when auto-reversing overdue penalties in create (Minor 2)', async () => {
      const activePenalty: any = {
        _id: new Types.ObjectId(),
        studentId,
        studentAssignmentId,
        deltaPoints: 2,
        isReversed: false,
        save: jest.fn().mockResolvedValue(true),
      };
      const penaltyModelMock: any = jest.fn().mockImplementation((dto: any) => ({
        ...dto,
        _id: new Types.ObjectId(),
        save: jest.fn().mockResolvedValue(true),
      }));
      penaltyModelMock.find = jest.fn().mockReturnValue({
        session: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([activePenalty]),
        }),
      });

      let cachedPoints = 1; // Reversing 2 points from 1 would drop to -1 without clamping!
      const findOneAndUpdateMock = jest.fn().mockImplementation((filter: any, update: any) => {
        if (update?.$inc?.penaltyPointsCache) {
          cachedPoints += update.$inc.penaltyPointsCache;
        }
        if (update?.$set?.penaltyPointsCache !== undefined) {
          if (!filter?.penaltyPointsCache || cachedPoints < 0) {
            cachedPoints = update.$set.penaltyPointsCache;
          }
        }
        return {
          exec: jest.fn().mockResolvedValue({ userId: studentId, penaltyPointsCache: cachedPoints }),
        };
      });

      const module: TestingModule = await Test.createTestingModule({
        providers: [
          ExtensionsService,
          { provide: getModelToken(ExtensionRequest.name), useValue: extensionModel },
          { provide: getModelToken(StudentAssignment.name), useValue: studentAssignmentModel },
          { provide: getModelToken(Assignment.name), useValue: assignmentModel },
          { provide: getModelToken(Course.name), useValue: courseModel },
          { provide: getModelToken(PenaltyTransaction.name), useValue: penaltyModelMock },
          {
            provide: getModelToken(StudentProfile.name),
            useValue: {
              updateOne: jest.fn().mockResolvedValue(true),
              findOneAndUpdate: findOneAndUpdateMock,
            },
          },
          { provide: getConnectionToken(), useValue: connection },
        ],
      }).compile();

      const clampService = module.get<ExtensionsService>(ExtensionsService);

      const overdueSa: any = {
        _id: studentAssignmentId,
        studentId,
        assignmentId,
        effectiveDeadlineAt: futureEffectiveDeadline,
        status: StudentAssignmentStatus.OVERDUE,
        save: jest.fn().mockResolvedValue(true),
      };
      studentAssignmentModel.findById.mockReturnValue({
        session: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue(overdueSa) }),
        exec: jest.fn().mockResolvedValue(overdueSa),
      });
      assignmentModel.findById.mockReturnValue({
        session: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue({ status: 'published', _id: assignmentId, courseId, title: 'Task 1' }),
      });
      courseModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({ _id: courseId, teacherId }),
      });
      extensionModel.countDocuments.mockReturnValue({
        session: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue(0) }),
      });

      await clampService.create(
        {
          studentAssignmentId: studentAssignmentId.toHexString(),
          requestedDeadlineAt: requestedDeadline.toISOString(),
          reason: 'Xin gia hạn và hoàn điểm phạt không âm.',
        },
        studentActor,
      );

      expect(cachedPoints).toBe(0);
    });

    it('rejects extension request when studentAssignment is EXCUSED or enrollment is not ACTIVE (DOM-05)', async () => {
      studentAssignmentModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({
          ...sampleStudentAssignment,
          status: StudentAssignmentStatus.EXCUSED,
        }),
      });

      await expect(
        service.create(
          {
            studentAssignmentId: studentAssignmentId.toHexString(),
            requestedDeadlineAt: requestedDeadline.toISOString(),
            reason: 'Excused assignment cannot request extension',
          },
          studentActor,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('acquires write lock via userModel.updateOne and clears penaltyAppliedAt when auto-reversing overdue penalty (JOB-02)', async () => {
      const { User } = await import('src/database/schemas/user.schema');
      const userUpdateOne = jest.fn().mockResolvedValue({ modifiedCount: 1 });
      const activePenaltyDoc: any = {
        _id: new Types.ObjectId(),
        studentId,
        studentAssignmentId,
        deltaPoints: 1,
        isReversed: false,
        save: jest.fn().mockResolvedValue(true),
      };
      const penaltyMock: any = jest.fn().mockImplementation((dto: any) => ({
        ...dto,
        save: jest.fn().mockResolvedValue(true),
      }));
      penaltyMock.find = jest.fn().mockReturnValue({
        session: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([activePenaltyDoc]),
        }),
      });

      const mod: TestingModule = await Test.createTestingModule({
        providers: [
          ExtensionsService,
          { provide: getModelToken(ExtensionRequest.name), useValue: extensionModel },
          { provide: getModelToken(StudentAssignment.name), useValue: studentAssignmentModel },
          { provide: getModelToken(Assignment.name), useValue: assignmentModel },
          { provide: getModelToken(Course.name), useValue: courseModel },
          { provide: getModelToken(PenaltyTransaction.name), useValue: penaltyMock },
          {
            provide: getModelToken(StudentProfile.name),
            useValue: { updateOne: jest.fn().mockResolvedValue(true) },
          },
          { provide: getModelToken(User.name), useValue: { updateOne: userUpdateOne } },
          { provide: getConnectionToken(), useValue: connection },
        ],
      }).compile();

      const lockedService = mod.get<ExtensionsService>(ExtensionsService);
      const overdueSa: any = {
        _id: studentAssignmentId,
        studentId,
        assignmentId,
        effectiveDeadlineAt: futureEffectiveDeadline,
        status: StudentAssignmentStatus.OVERDUE,
        penaltyAppliedAt: new Date('2026-11-20T00:00:00Z'),
        save: jest.fn().mockResolvedValue(true),
      };
      studentAssignmentModel.findById.mockReturnValue({
        session: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue(overdueSa) }),
        exec: jest.fn().mockResolvedValue(overdueSa),
      });
      assignmentModel.findById.mockReturnValue({
        session: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue({ status: 'published', _id: assignmentId, courseId, title: 'Task 1' }),
      });
      courseModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({ _id: courseId, teacherId }),
      });
      extensionModel.countDocuments.mockReturnValue({
        session: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue(0) }),
      });

      await lockedService.create(
        {
          studentAssignmentId: studentAssignmentId.toHexString(),
          requestedDeadlineAt: requestedDeadline.toISOString(),
          reason: 'Gia hạn hợp lệ xóa penaltyAppliedAt.',
        },
        studentActor,
      );

      expect(userUpdateOne).toHaveBeenCalledWith(
        { _id: studentId },
        expect.anything(),
        expect.anything(),
      );
      expect(overdueSa.penaltyAppliedAt).toBeUndefined();
    });
  });
});
