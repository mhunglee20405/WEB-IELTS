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

    it('auto-approves pre-deadline extension request when within monthly quota (X < 3), updates effectiveDeadlineAt, and notifies course teacher', async () => {
      const notifMock = { create: jest.fn().mockResolvedValue({}) };
      const auditMock = { log: jest.fn().mockResolvedValue({}) };

      const module: TestingModule = await Test.createTestingModule({
        providers: [
          ExtensionsService,
          { provide: getModelToken(ExtensionRequest.name), useValue: extensionModel },
          { provide: getModelToken(StudentAssignment.name), useValue: studentAssignmentModel },
          { provide: getModelToken(Assignment.name), useValue: assignmentModel },
          { provide: getModelToken(Course.name), useValue: courseModel },
          { provide: getModelToken(PenaltyTransaction.name), useValue: { find: jest.fn() } },
          { provide: getModelToken(StudentProfile.name), useValue: { updateOne: jest.fn().mockResolvedValue(true) } },
          { provide: getConnectionToken(), useValue: connection },
          { provide: NotificationsService, useValue: notifMock },
          { provide: AuditService, useValue: auditMock },
        ],
      }).compile();

      const autoService = module.get<ExtensionsService>(ExtensionsService);

      const preDeadlineSa: any = {
        _id: studentAssignmentId,
        studentId,
        assignmentId,
        effectiveDeadlineAt: futureEffectiveDeadline,
        status: StudentAssignmentStatus.NOT_STARTED,
        save: jest.fn().mockResolvedValue(true),
      };

      studentAssignmentModel.findById.mockReturnValue({
        session: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(preDeadlineSa),
        }),
        exec: jest.fn().mockResolvedValue(preDeadlineSa),
      });

      assignmentModel.findById.mockReturnValue({
        session: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue({
          status: 'published',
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

      const res = await autoService.create(
        {
          studentAssignmentId: studentAssignmentId.toHexString(),
          requestedDeadlineAt: requestedDeadline.toISOString(),
          reason: 'Bị ốm đột xuất xin dời hạn nộp 3 ngày.',
        },
        { ...studentActor, fullName: 'Khổng Phú Cường' } as unknown as UserDocument,
      );

      expect(res).toBeDefined();
      expect(res.approvalMode).toBe('AUTO_QUOTA');
      expect(res.status).toBe(ExtensionRequestStatus.APPROVED);
      expect(res.grantedDueAt).toBe(requestedDeadline.toISOString());
      expect(res.reviewNote).toContain('2/3');
      expect(preDeadlineSa.originalDeadlineAt).toEqual(futureEffectiveDeadline);
      expect(preDeadlineSa.effectiveDeadlineAt).toEqual(requestedDeadline);
      expect(preDeadlineSa.save).toHaveBeenCalled();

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

    it('forces MANUAL_REVIEW (PENDING, 0 auto-quota consumed, penalty kept active) for overdue items until teacher explicitly approves', async () => {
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

      const manualService = module.get<ExtensionsService>(ExtensionsService);
      const pastDeadline = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const nextDue = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
      const overdueSa: any = {
        _id: studentAssignmentId,
        studentId,
        assignmentId,
        effectiveDeadlineAt: pastDeadline,
        status: StudentAssignmentStatus.OVERDUE,
        penaltyAppliedAt: new Date(Date.now() - 12 * 60 * 60 * 1000),
        save: jest.fn().mockResolvedValue(true),
      };

      studentAssignmentModel.findById.mockReturnValue({
        session: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue(overdueSa) }),
        exec: jest.fn().mockResolvedValue(overdueSa),
      });
      assignmentModel.findById.mockReturnValue({
        session: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue({
          status: 'published',
          _id: assignmentId,
          courseId,
          title: 'Reading Passage Overdue',
        }),
      });
      courseModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({ _id: courseId, title: 'IELTS 6.5', teacherId }),
      });

      const createdRes = await manualService.create(
        {
          studentAssignmentId: studentAssignmentId.toHexString(),
          requestedDeadlineAt: nextDue.toISOString(),
          reason: 'Em bị ốm phải nằm viện nên nộp muộn, xin cô xét duyệt.',
        },
        { ...studentActor, fullName: 'Khổng Phú Cường' } as unknown as UserDocument,
      );

      expect(createdRes.approvalMode).toBe('MANUAL_REVIEW');
      expect(createdRes.status).toBe(ExtensionRequestStatus.PENDING);
      expect(createdRes.grantedDueAt).toBeUndefined();
      // Auto-quota NOT checked or consumed
      expect(extensionModel.countDocuments).not.toHaveBeenCalled();
      // Deadline, status, penalty, and penaltyAppliedAt remain untouched until teacher approves
      expect(overdueSa.effectiveDeadlineAt).toEqual(pastDeadline);
      expect(overdueSa.status).toBe(StudentAssignmentStatus.OVERDUE);
      expect(overdueSa.penaltyAppliedAt).toBeDefined();
      expect(createdReversals).toHaveLength(0);
      expect(activePenalty.isReversed).toBe(false);
      expect(notifMock.create).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: teacherId.toHexString(),
          payload: expect.objectContaining({
            approvalMode: 'MANUAL_REVIEW',
            status: ExtensionRequestStatus.PENDING,
            targetUrl: '/teacher/extensions',
          }),
        }),
      );
      expect(auditMock.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'EXTENSION_MANUAL_REQUESTED' }),
      );

      // Duplicate overdue request while PENDING -> 409 ConflictException (both findOne pre-check and Mongo 11000 fallback)
      extensionModel.findOne.mockReturnValueOnce({
        session: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({ _id: requestId, status: ExtensionRequestStatus.PENDING }),
        }),
      });
      await expect(
        manualService.create(
          {
            studentAssignmentId: studentAssignmentId.toHexString(),
            requestedDeadlineAt: nextDue.toISOString(),
            reason: 'Gửi trùng lần 2 khi yêu cầu đầu đang chờ duyệt.',
          },
          studentActor,
        ),
      ).rejects.toThrow(ConflictException);

      // Race fallback: findOne returns null, save throws Mongo duplicate key 11000 -> translated to 409 ConflictException
      extensionModel.findOne.mockReturnValueOnce({
        session: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue(null) }),
      });
      const origExtModel = (manualService as any).extensionModel;
      const dupSaveErr: any = Object.assign(new Error('E11000 duplicate key error'), { code: 11000 });
      (manualService as any).extensionModel = Object.assign(
        function (this: any, dto: any) {
          Object.assign(this, dto);
          this.save = jest.fn().mockRejectedValue(dupSaveErr);
        },
        { findOne: origExtModel.findOne, findById: origExtModel.findById, findOneAndUpdate: origExtModel.findOneAndUpdate },
      );
      await expect(
        manualService.create(
          {
            studentAssignmentId: studentAssignmentId.toHexString(),
            requestedDeadlineAt: nextDue.toISOString(),
            reason: 'Race condition gặp Mongo 11000 phải trả 409.',
          },
          studentActor,
        ),
      ).rejects.toThrow(ConflictException);
      (manualService as any).extensionModel = origExtModel;

      // Now teacher explicitly approves the pending manual request -> shifts deadline, reverses +1 penalty, clears penaltyAppliedAt
      const pendingDoc: any = {
        _id: requestId,
        studentId,
        courseId,
        studentAssignmentId,
        approvalMode: 'MANUAL_REVIEW',
        requestedDeadlineAt: nextDue,
        status: ExtensionRequestStatus.PENDING,
        toObject: function () { return { ...this }; },
      };
      extensionModel.findById.mockReturnValue({ exec: jest.fn().mockResolvedValue(pendingDoc) });
      extensionModel.findOneAndUpdate.mockReturnValue({
        exec: jest.fn().mockImplementation(async () => {
          pendingDoc.status = ExtensionRequestStatus.APPROVED;
          pendingDoc.reviewedBy = teacherId;
          pendingDoc.grantedDeadlineAt = nextDue;
          return pendingDoc;
        }),
      });

      const reviewed = await manualService.review(
        requestId.toHexString(),
        { status: ExtensionRequestStatus.APPROVED, reviewNote: 'Chấp nhận lý do chính đáng.' },
        teacherActor,
      );
      expect(reviewed.status).toBe(ExtensionRequestStatus.APPROVED);
      expect(overdueSa.effectiveDeadlineAt).toEqual(nextDue);
      expect(overdueSa.status).toBe(StudentAssignmentStatus.NOT_STARTED);
      expect(overdueSa.penaltyAppliedAt).toBeUndefined();
      expect(createdReversals).toHaveLength(1);
      expect(createdReversals[0].deltaPoints).toBe(-1);
      expect(activePenalty.isReversed).toBe(true);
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
      const pendingDoc: any = {
        _id: requestId,
        studentId,
        courseId,
        studentAssignmentId,
        approvalMode: 'MANUAL_REVIEW',
        requestedDeadlineAt: requestedDeadline,
        status: ExtensionRequestStatus.PENDING,
        toObject: function () { return { ...this }; },
      };
      extensionModel.findById.mockReturnValue({ exec: jest.fn().mockResolvedValue(pendingDoc) });
      extensionModel.findOneAndUpdate.mockReturnValue({
        exec: jest.fn().mockImplementation(async () => {
          pendingDoc.status = ExtensionRequestStatus.APPROVED;
          pendingDoc.reviewedBy = teacherId;
          pendingDoc.grantedDeadlineAt = requestedDeadline;
          return pendingDoc;
        }),
      });

      await clampService.review(
        requestId.toHexString(),
        { status: ExtensionRequestStatus.APPROVED, reviewNote: 'Hoàn điểm phạt không âm.' },
        teacherActor,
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

    it('acquires write lock via userModel.updateOne on pre-deadline auto-quota create and clears penaltyAppliedAt on teacher review approval (JOB-02)', async () => {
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
      const preDeadlineSa: any = {
        _id: studentAssignmentId,
        studentId,
        assignmentId,
        effectiveDeadlineAt: futureEffectiveDeadline,
        status: StudentAssignmentStatus.NOT_STARTED,
        save: jest.fn().mockResolvedValue(true),
      };
      studentAssignmentModel.findById.mockReturnValue({
        session: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue(preDeadlineSa) }),
        exec: jest.fn().mockResolvedValue(preDeadlineSa),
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
          reason: 'Gia hạn trước hạn sử dụng write lock.',
        },
        studentActor,
      );

      expect(userUpdateOne).toHaveBeenCalledWith(
        { _id: studentId },
        expect.anything(),
        expect.anything(),
      );

      // Now verify teacher review approval clears penaltyAppliedAt on overdue assignment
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
      const pendingDoc: any = {
        _id: requestId,
        studentId,
        courseId,
        studentAssignmentId,
        approvalMode: 'MANUAL_REVIEW',
        requestedDeadlineAt: requestedDeadline,
        status: ExtensionRequestStatus.PENDING,
        toObject: function () { return { ...this }; },
      };
      extensionModel.findById.mockReturnValue({ exec: jest.fn().mockResolvedValue(pendingDoc) });
      extensionModel.findOneAndUpdate.mockReturnValue({
        exec: jest.fn().mockImplementation(async () => {
          pendingDoc.status = ExtensionRequestStatus.APPROVED;
          pendingDoc.reviewedBy = teacherId;
          pendingDoc.grantedDeadlineAt = requestedDeadline;
          return pendingDoc;
        }),
      });

      await lockedService.review(
        requestId.toHexString(),
        { status: ExtensionRequestStatus.APPROVED, reviewNote: 'GV duyệt và xóa penaltyAppliedAt.' },
        teacherActor,
      );
      expect(overdueSa.penaltyAppliedAt).toBeUndefined();
    });
  });

  describe('Parallel Full-Day + Manual Review Extensions (Review Focus #4)', () => {
    it('requestFullDay shifts only non-overdue assignments on dateVn, waives active DailyGoal without studentAssignmentId, and consumes 1 monthly auto-quota (1/3)', async () => {
      const { DailyGoal } = await import('src/database/schemas/daily-goal.schema');
      const { Enrollment } = await import('src/database/schemas/enrollment.schema');
      const { ExamAttemptsService } = await import('../exam-attempts/exam-attempts.service');
      const { formatVnDateTime, createVnDailyBounds } = await import('src/common/utils/timezone.util');

      const now = new Date('2026-12-20T05:00:00.000Z'); // 12:00 VN on 2026-12-20
      jest.useFakeTimers();
      jest.setSystemTime(now);

      try {
        const todayVn = formatVnDateTime(now).slice(0, 10);
        const dayBounds = createVnDailyBounds(todayVn);
        const goalId = new Types.ObjectId();
        const asg1Id = new Types.ObjectId();
        const asg2Id = new Types.ObjectId();
        const asgOverdueId = new Types.ObjectId();
        const sa1Id = new Types.ObjectId();
        const sa2Id = new Types.ObjectId();
        const saOverdueId = new Types.ObjectId();

        const overdueDeadline = new Date(now.getTime() - 2 * 3600_000); // 10:00 VN (already overdue!)
        const upcoming1Deadline = new Date(now.getTime() + 4 * 3600_000); // 16:00 VN
        const upcoming2Deadline = new Date(dayBounds.deadlineAt.getTime() - 60_000); // 23:59 VN

        const savedRequests: any[] = [];
        const extModel: any = function (this: any, dto: any) {
          Object.assign(this, dto);
          this._id = new Types.ObjectId();
          this.save = jest.fn().mockImplementation(async () => {
            savedRequests.push({ ...this });
            return this;
          });
          this.toObject = function () {
            return { ...this };
          };
        };
        extModel.find = jest.fn().mockReturnValue({
          session: jest.fn().mockReturnThis(),
          select: jest.fn().mockReturnThis(),
          lean: jest.fn().mockReturnThis(),
          exec: jest.fn().mockResolvedValue([]),
        });
        extModel.aggregate = jest.fn().mockReturnValue({
          session: jest.fn().mockReturnThis(),
          exec: jest.fn().mockResolvedValue([]), // 0 used quotas
        });
        extModel.countDocuments = jest.fn().mockReturnValue({
          session: jest.fn().mockReturnThis(),
          exec: jest.fn().mockResolvedValue(0),
        });

        const saOverdue: any = {
          _id: saOverdueId,
          studentId,
          assignmentId: asgOverdueId,
          effectiveDeadlineAt: overdueDeadline,
          status: StudentAssignmentStatus.NOT_STARTED,
          save: jest.fn().mockResolvedValue(true),
        };
        const sa1: any = {
          _id: sa1Id,
          studentId,
          assignmentId: asg1Id,
          effectiveDeadlineAt: upcoming1Deadline,
          status: StudentAssignmentStatus.NOT_STARTED,
          save: jest.fn().mockResolvedValue(true),
        };
        const sa2: any = {
          _id: sa2Id,
          studentId,
          assignmentId: asg2Id,
          effectiveDeadlineAt: upcoming2Deadline,
          status: StudentAssignmentStatus.IN_PROGRESS,
          save: jest.fn().mockResolvedValue(true),
        };

        const saModelMock = {
          find: jest.fn().mockReturnValue({
            session: jest.fn().mockReturnThis(),
            exec: jest.fn().mockResolvedValue([saOverdue, sa1, sa2]),
          }),
          findById: jest.fn(),
        };
        const asgModelMock = {
          find: jest.fn().mockReturnValue({
            session: jest.fn().mockReturnThis(),
            exec: jest.fn().mockResolvedValue([
              { _id: asgOverdueId, courseId, title: 'Overdue Task', status: 'published', allowRetake: true },
              { _id: asg1Id, courseId, title: 'Task 1', status: 'published', allowRetake: true },
              { _id: asg2Id, courseId, title: 'Task 2', status: 'published', allowRetake: true },
            ]),
          }),
          findById: jest.fn(),
        };
        const courseModelMock = {
          find: jest.fn().mockReturnValue({
            select: jest.fn().mockReturnThis(),
            lean: jest.fn().mockReturnThis(),
            exec: jest.fn().mockResolvedValue([{ _id: courseId, title: 'IELTS 6.5', teacherId }]),
          }),
          findById: jest.fn(),
        };
        const dailyGoalModelMock = {
          find: jest.fn().mockReturnValue({
            session: jest.fn().mockReturnThis(),
            exec: jest.fn().mockResolvedValue([
              {
                _id: goalId,
                courseId,
                title: 'Daily Dictation',
                type: 'DICTATION',
                startDateVn: todayVn,
                endDateVn: todayVn,
                penaltyOnMiss: true,
                status: 'ACTIVE',
              },
            ]),
          }),
        };
        const enrollmentModelMock = {
          find: jest.fn().mockReturnValue({
            select: jest.fn().mockReturnThis(),
            lean: jest.fn().mockReturnThis(),
            exec: jest.fn().mockResolvedValue([{ courseId, studentId, status: 'active' }]),
          }),
        };
        const syncDeadlines = jest.fn().mockResolvedValue(undefined);
        const notifMock = { create: jest.fn().mockResolvedValue({}) };

        const mod: TestingModule = await Test.createTestingModule({
          providers: [
            ExtensionsService,
            { provide: getModelToken(ExtensionRequest.name), useValue: extModel },
            { provide: getModelToken(StudentAssignment.name), useValue: saModelMock },
            { provide: getModelToken(Assignment.name), useValue: asgModelMock },
            { provide: getModelToken(Course.name), useValue: courseModelMock },
            { provide: getModelToken(PenaltyTransaction.name), useValue: {
              find: jest.fn().mockReturnValue({ session: jest.fn().mockReturnThis(), exec: jest.fn().mockResolvedValue([]) }),
            } },
            { provide: getModelToken(StudentProfile.name), useValue: { updateOne: jest.fn().mockResolvedValue(true) } },
            { provide: getModelToken(Enrollment.name), useValue: enrollmentModelMock },
            { provide: getModelToken(DailyGoal.name), useValue: dailyGoalModelMock },
            { provide: ExamAttemptsService, useValue: { syncDeadlines } },
            { provide: NotificationsService, useValue: notifMock },
            { provide: getConnectionToken(), useValue: connection },
          ],
        }).compile();

        const dayService = mod.get<ExtensionsService>(ExtensionsService);
        const result = await dayService.requestFullDay(
          { dateVn: todayVn, extendDays: 2 },
          studentActor,
        );

        expect(result.approvalMode).toBe('AUTO_QUOTA');
        expect(result.status).toBe('approved');
        expect(result.updatedAssignmentsCount).toBe(2);
        expect(result.waivedDailyGoalsCount).toBe(1);
        expect(result.remainingAutoQuota).toBe(2);
        expect(typeof result.batchGroupId).toBe('string');

        // Overdue assignment was NOT shifted!
        expect(saOverdue.effectiveDeadlineAt.getTime()).toBe(overdueDeadline.getTime());
        expect(saOverdue.save).not.toHaveBeenCalled();

        // 2 non-overdue assignments shifted by +2 days
        expect(sa1.effectiveDeadlineAt.getTime()).toBe(upcoming1Deadline.getTime() + 2 * 86_400_000);
        expect(sa1.extendedDeadlineAt.getTime()).toBe(upcoming1Deadline.getTime() + 2 * 86_400_000);
        expect(sa2.effectiveDeadlineAt.getTime()).toBe(upcoming2Deadline.getTime() + 2 * 86_400_000);
        expect(sa1.save).toHaveBeenCalledTimes(1);
        expect(sa2.save).toHaveBeenCalledTimes(1);
        expect(syncDeadlines).toHaveBeenCalledTimes(2);

        // All 3 records share the same batchGroupId; DailyGoal record omits studentAssignmentId
        expect(savedRequests).toHaveLength(3);
        expect(new Set(savedRequests.map((r) => r.batchGroupId)).size).toBe(1);
        const goalReq = savedRequests.find((r) => r.dailyGoalId);
        expect(goalReq).toBeDefined();
        expect('studentAssignmentId' in goalReq).toBe(false);
        expect(goalReq.targetDateVn).toBe(todayVn);
        expect(goalReq.status).toBe(ExtensionRequestStatus.APPROVED);
      } finally {
        jest.useRealTimers();
      }
    });

    it('creates PENDING MANUAL_REVIEW batch without E11000 when 3/3 auto-quotas used, requires reason, and teacher approves via reviewBatch', async () => {
      const { DailyGoal } = await import('src/database/schemas/daily-goal.schema');
      const { Enrollment } = await import('src/database/schemas/enrollment.schema');
      const { formatVnDateTime } = await import('src/common/utils/timezone.util');

      const now = new Date('2026-12-20T05:00:00.000Z');
      jest.useFakeTimers();
      jest.setSystemTime(now);

      try {
        const todayVn = formatVnDateTime(now).slice(0, 10);
        const goalId1 = new Types.ObjectId();
        const goalId2 = new Types.ObjectId();
        const savedDocs: any[] = [];

        const extModel: any = function (this: any, dto: any) {
          Object.assign(this, dto);
          this._id = new Types.ObjectId();
          this.save = jest.fn().mockImplementation(async () => {
            savedDocs.push(this);
            return this;
          });
          this.toObject = function () {
            return { ...this };
          };
        };
        extModel.aggregate = jest.fn().mockReturnValue({
          session: jest.fn().mockReturnThis(),
          exec: jest.fn().mockResolvedValue([{ usedCount: 3 }]), // 3/3 auto-quotas already used!
        });
        extModel.countDocuments = jest.fn().mockReturnValue({
          session: jest.fn().mockReturnThis(),
          exec: jest.fn().mockResolvedValue(3),
        });
        extModel.find = jest.fn().mockImplementation((filter: any) => ({
          session: jest.fn().mockReturnThis(),
          select: jest.fn().mockReturnThis(),
          lean: jest.fn().mockReturnThis(),
          exec: jest.fn().mockImplementation(async () => {
            if (filter?.batchGroupId) {
              return savedDocs.filter(
                (d) =>
                  d.batchGroupId === filter.batchGroupId &&
                  (!filter.status || d.status === filter.status),
              );
            }
            return [];
          }),
        }));
        extModel.findOneAndUpdate = jest.fn().mockImplementation((filter: any, upd: any) => ({
          exec: jest.fn().mockImplementation(async () => {
            const doc = savedDocs.find(
              (d) => String(d._id) === String(filter._id) && d.status === filter.status,
            );
            if (!doc) return null;
            Object.assign(doc, upd.$set || {});
            return doc;
          }),
        }));

        const dailyGoalModelMock = {
          find: jest.fn().mockReturnValue({
            session: jest.fn().mockReturnThis(),
            exec: jest.fn().mockResolvedValue([
              {
                _id: goalId1,
                courseId,
                title: 'Dictation Goal',
                type: 'DICTATION',
                startDateVn: todayVn,
                endDateVn: todayVn,
                penaltyOnMiss: true,
                status: 'ACTIVE',
              },
              {
                _id: goalId2,
                courseId,
                title: 'Retranslation Goal',
                type: 'RETRANSLATION',
                startDateVn: todayVn,
                endDateVn: todayVn,
                penaltyOnMiss: true,
                status: 'ACTIVE',
              },
            ]),
          }),
        };
        const courseModelMock = {
          find: jest.fn().mockReturnValue({
            select: jest.fn().mockReturnThis(),
            lean: jest.fn().mockReturnThis(),
            exec: jest.fn().mockResolvedValue([{ _id: courseId, title: 'IELTS 6.5', teacherId }]),
          }),
        };
        const enrollmentModelMock = {
          find: jest.fn().mockReturnValue({
            select: jest.fn().mockReturnThis(),
            lean: jest.fn().mockReturnThis(),
            exec: jest.fn().mockResolvedValue([{ courseId, studentId, status: 'active' }]),
          }),
        };
        const notifMock = { create: jest.fn().mockResolvedValue({}) };

        const mod: TestingModule = await Test.createTestingModule({
          providers: [
            ExtensionsService,
            { provide: getModelToken(ExtensionRequest.name), useValue: extModel },
            { provide: getModelToken(StudentAssignment.name), useValue: { find: jest.fn().mockReturnValue({ session: jest.fn().mockReturnThis(), exec: jest.fn().mockResolvedValue([]) }) } },
            { provide: getModelToken(Assignment.name), useValue: { find: jest.fn() } },
            { provide: getModelToken(Course.name), useValue: courseModelMock },
            { provide: getModelToken(PenaltyTransaction.name), useValue: {
              find: jest.fn().mockReturnValue({ session: jest.fn().mockReturnThis(), exec: jest.fn().mockResolvedValue([]) }),
            } },
            { provide: getModelToken(StudentProfile.name), useValue: { updateOne: jest.fn().mockResolvedValue(true) } },
            { provide: getModelToken(Enrollment.name), useValue: enrollmentModelMock },
            { provide: getModelToken(DailyGoal.name), useValue: dailyGoalModelMock },
            { provide: NotificationsService, useValue: notifMock },
            { provide: getConnectionToken(), useValue: connection },
          ],
        }).compile();

        const manualService = mod.get<ExtensionsService>(ExtensionsService);

        // Missing reason -> BadRequestException
        await expect(
          manualService.requestFullDay({ dateVn: todayVn, extendDays: 1 }, studentActor),
        ).rejects.toThrow(BadRequestException);

        // With reason -> creates 2 PENDING MANUAL_REVIEW docs under 1 batchGroupId with NO studentAssignmentId
        const reqRes = await manualService.requestFullDay(
          { dateVn: todayVn, extendDays: 1, reason: 'Em bị sốt cần nghỉ học 1 ngày.' },
          studentActor,
        );

        expect(reqRes.approvalMode).toBe('MANUAL_REVIEW');
        expect(reqRes.status).toBe('pending');
        expect(reqRes.waivedDailyGoalsCount).toBe(2);
        expect(reqRes.remainingAutoQuota).toBe(0);
        expect(savedDocs).toHaveLength(2);
        expect(savedDocs.every((d) => d.batchGroupId === reqRes.batchGroupId)).toBe(true);
        expect(savedDocs.every((d) => !('studentAssignmentId' in d))).toBe(true);
        expect(notifMock.create).toHaveBeenCalledWith(
          expect.objectContaining({ userId: teacherId.toHexString() }),
        );

        // Teacher approves entire batch
        const expectedItems = savedDocs.map(row =>
          [String(row._id), new Date(row.requestedDeadlineAt).getTime(), ''].join(':'));
        const reviewRes = await manualService.reviewBatch(
          reqRes.batchGroupId,
          { expectedItems, status: ExtensionRequestStatus.APPROVED, reviewNote: 'Đồng ý gia hạn.' },
          teacherActor,
        );

        expect(reviewRes.status).toBe('approved');
        expect(reviewRes.reviewedCount).toBe(2);
        expect(reviewRes.waivedDailyGoalsCount).toBe(2);
        expect(savedDocs.every((d) => d.status === ExtensionRequestStatus.APPROVED)).toBe(true);

        // Re-reviewing already-processed batch -> ConflictException (Important #1)
        await expect(
          manualService.reviewBatch(
            reqRes.batchGroupId,
            { expectedItems, status: ExtensionRequestStatus.APPROVED },
            teacherActor,
          ),
        ).rejects.toThrow(ConflictException);
      } finally {
        jest.useRealTimers();
      }
    });

    it('Fix Important #1, #2, #3: reverses overdue penalty on reviewBatch approve, keeps counters 0 on reject, blocks 0 active enrollments, and rejects impossible date 2026-02-31', async () => {
      const { DailyGoal } = await import('src/database/schemas/daily-goal.schema');
      const { Enrollment } = await import('src/database/schemas/enrollment.schema');
      const batchId = 'batch-overdue-test';
      const batchAsgId = new Types.ObjectId();
      const batchSaId = new Types.ObjectId();
      const batchGoalId = new Types.ObjectId();
      const now = new Date('2026-12-20T05:00:00.000Z');
      const futureDue = new Date(Math.max(Date.now(), now.getTime()) + 2 * 86400_000);

      const pendingSaReq: any = {
        _id: new Types.ObjectId(),
        studentId,
        courseId,
        studentAssignmentId: batchSaId,
        batchGroupId: batchId,
        requestedDeadlineAt: futureDue,
        status: ExtensionRequestStatus.PENDING,
      };
      const pendingGoalReq: any = {
        _id: new Types.ObjectId(),
        studentId,
        courseId,
        dailyGoalId: batchGoalId,
        batchGroupId: batchId,
        targetDateVn: '2026-12-20',
        requestedDeadlineAt: futureDue,
        status: ExtensionRequestStatus.PENDING,
      };
      const docs = [pendingSaReq, pendingGoalReq];

      const activePenalty: any = {
        _id: new Types.ObjectId(),
        studentId,
        studentAssignmentId: batchSaId,
        deltaPoints: 1,
        isReversed: false,
        save: jest.fn().mockResolvedValue(true),
      };
      const reversals: any[] = [];
      const penaltyModelMock: any = jest.fn().mockImplementation((dto: any) => {
        reversals.push(dto);
        return { ...dto, _id: new Types.ObjectId(), save: jest.fn().mockResolvedValue(true) };
      });
      penaltyModelMock.find = jest.fn().mockReturnValue({
        session: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([activePenalty]),
        }),
      });

      const overdueSa: any = {
        _id: batchSaId,
        studentId,
        assignmentId: batchAsgId,
        effectiveDeadlineAt: new Date('2026-12-20T04:00:00.000Z'),
        status: StudentAssignmentStatus.OVERDUE,
        penaltyAppliedAt: new Date('2026-12-20T04:30:00.000Z'),
        save: jest.fn().mockResolvedValue(true),
      };

      const extModel: any = {
        find: jest.fn().mockImplementation((filter: any) => ({
          exec: jest.fn().mockResolvedValue(
            docs.filter((d) => !filter?.batchGroupId || d.batchGroupId === filter.batchGroupId),
          ),
        })),
        findOneAndUpdate: jest.fn().mockImplementation((filter: any, upd: any) => ({
          exec: jest.fn().mockImplementation(async () => {
            const doc = docs.find(
              (d) => String(d._id) === String(filter._id) && d.status === filter.status,
            );
            if (!doc) return null;
            Object.assign(doc, upd.$set || {});
            return doc;
          }),
        })),
      };
      const profileUpdateOne = jest.fn().mockResolvedValue({ modifiedCount: 1 });
      const courseModelMock = {
        find: jest.fn().mockReturnValue({
          select: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue([{ _id: courseId, teacherId }]),
          }),
        }),
      };
      const enrollmentModelEmpty = {
        find: jest.fn().mockReturnValue({
          select: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue([]), // 0 active enrollments!
          }),
        }),
      };

      const mod: TestingModule = await Test.createTestingModule({
        providers: [
          ExtensionsService,
          { provide: getModelToken(ExtensionRequest.name), useValue: extModel },
          { provide: getModelToken(StudentAssignment.name), useValue: { findById: jest.fn().mockReturnValue({ session: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue(overdueSa) }) }) } },
          { provide: getModelToken(Assignment.name), useValue: { findById: jest.fn().mockReturnValue({ session: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue({ _id: batchAsgId, courseId, status: 'published', allowRetake: true }) }) }) } },
          { provide: getModelToken(Course.name), useValue: courseModelMock },
          { provide: getModelToken(PenaltyTransaction.name), useValue: penaltyModelMock },
          { provide: getModelToken(StudentProfile.name), useValue: { updateOne: profileUpdateOne } },
          { provide: getModelToken(Enrollment.name), useValue: enrollmentModelEmpty },
          { provide: getModelToken(DailyGoal.name), useValue: { find: jest.fn() } },
          { provide: getConnectionToken(), useValue: connection },
        ],
      }).compile();

      const svc = mod.get<ExtensionsService>(ExtensionsService);

      // Important #3: impossible calendar date rejected
      await expect(
        svc.requestFullDay({ dateVn: '2026-02-31', extendDays: 1 }, studentActor, now),
      ).rejects.toThrow(BadRequestException);

      // Important #2: 0 active enrollments rejected even if leftover assignments exist
      await expect(
        svc.requestFullDay({ dateVn: '2026-12-20', extendDays: 1 }, studentActor, now),
      ).rejects.toThrow(BadRequestException);

      // Important #1a: Approve reverses active overdue penalty and updates counters
      const expectedItems = () => docs.map(row => [
        String(row._id), row.requestedDeadlineAt.getTime(),
        row.studentAssignmentId ? overdueSa.effectiveDeadlineAt.getTime() : '',
      ].join(':'));
      const approved = await svc.reviewBatch(
        batchId,
        { expectedItems: expectedItems(), status: ExtensionRequestStatus.APPROVED, reviewNote: 'OK' },
        teacherActor,
      );
      expect(approved.updatedAssignmentsCount).toBe(1);
      expect(approved.waivedDailyGoalsCount).toBe(1);
      expect(overdueSa.status).toBe(StudentAssignmentStatus.NOT_STARTED);
      expect(overdueSa.penaltyAppliedAt).toBeUndefined();
      expect(activePenalty.isReversed).toBe(true);
      expect(reversals).toHaveLength(1);
      expect(reversals[0].deltaPoints).toBe(-1);

      // Important #1b: Reject keeps updatedAssignmentsCount and waivedDailyGoalsCount at 0
      pendingSaReq.status = ExtensionRequestStatus.PENDING;
      pendingGoalReq.status = ExtensionRequestStatus.PENDING;
      const rejected = await svc.reviewBatch(
        batchId,
        { expectedItems: expectedItems(), status: ExtensionRequestStatus.REJECTED, reviewNote: 'No' },
        teacherActor,
      );
      expect(rejected.reviewedCount).toBe(2);
      expect(rejected.updatedAssignmentsCount).toBe(0);
      expect(rejected.waivedDailyGoalsCount).toBe(0);
    });
  });
});
