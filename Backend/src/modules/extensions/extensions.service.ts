import { ExamAttemptsService } from '../exam-attempts/exam-attempts.service';
import { canExtendAssignment } from 'src/common/utils/assignment-window';
import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  ConflictException,
  Optional,
  Logger,
} from '@nestjs/common';
import { InjectModel, InjectConnection } from '@nestjs/mongoose';
import { Model, Connection, Types } from 'mongoose';
import {
  ExtensionRequest,
  ExtensionRequestDocument,
} from 'src/database/schemas/extension-request.schema';
import {
  StudentAssignment,
  StudentAssignmentDocument,
} from 'src/database/schemas/student-assignment.schema';
import { Assignment, AssignmentDocument } from 'src/database/schemas/assignment.schema';
import { Course, CourseDocument } from 'src/database/schemas/course.schema';
import {
  PenaltyTransaction,
  PenaltyTransactionDocument,
} from 'src/database/schemas/penalty-transaction.schema';
import {
  StudentProfile,
  StudentProfileDocument,
} from 'src/database/schemas/student-profile.schema';
import { Enrollment, EnrollmentDocument } from 'src/database/schemas/enrollment.schema';
import { User, UserDocument } from 'src/database/schemas/user.schema';
import {
  EnrollmentStatus,
  ExtensionRequestStatus,
  NotificationType,
  StudentAssignmentStatus,
  UserRole,
} from 'src/database/schemas/enums';
import { CreateExtensionRequestDto } from './dto/create-extension-request.dto';
import { ReviewExtensionRequestDto } from './dto/review-extension-request.dto';
import { ExtensionQueryDto } from './dto/extension-query.dto';
import { getRuntimeAcademicSettings } from 'src/common/constants';
import {
  formatVnDateTime,
  createVnMonthBounds,
} from 'src/common/utils/timezone.util';
import { NotificationsService } from 'src/modules/notifications/notifications.service';
import { hasRole, isAdminActor } from 'src/common/utils/role.util';
import { AuditService } from 'src/modules/audit/audit.service';

export function extractObjectId(ref: unknown): string {
  if (ref instanceof Types.ObjectId) {
    return ref.toHexString();
  }
  if (ref && typeof ref === 'object' && '_id' in ref) {
    const id = (ref as { _id: unknown })._id;
    return id instanceof Types.ObjectId ? id.toHexString() : String(id);
  }
  return String(ref);
}

@Injectable()
export class ExtensionsService {
  private readonly logger = new Logger(ExtensionsService.name);

  constructor(
    @InjectModel(ExtensionRequest.name)
    private extensionModel: Model<ExtensionRequestDocument>,
    @InjectModel(StudentAssignment.name)
    private studentAssignmentModel: Model<StudentAssignmentDocument>,
    @InjectModel(Assignment.name) private assignmentModel: Model<AssignmentDocument>,
    @InjectModel(Course.name) private courseModel: Model<CourseDocument>,
    @InjectModel(PenaltyTransaction.name)
    private penaltyModel: Model<PenaltyTransactionDocument>,
    @InjectModel(StudentProfile.name)
    private studentProfileModel: Model<StudentProfileDocument>,
    @InjectConnection() private connection: Connection,
    @Optional() private notificationsService?: NotificationsService,
    @Optional() private auditService?: AuditService,
    @Optional()
    @InjectModel(Enrollment.name)
    private enrollmentModel?: Model<EnrollmentDocument>,
    @Optional()
    @InjectModel(User.name)
    private userModel?: Model<UserDocument>,
    @Optional() private exams?: ExamAttemptsService,
  ) {}

  private assertExtendable(assignment: AssignmentDocument, sa: StudentAssignmentDocument) {
    if (!canExtendAssignment(assignment, sa.status, sa.attemptsCount ?? (sa.lastSubmittedAt ? 1 : 0),
      Boolean(sa.isTargetAchieved))) {
      throw new BadRequestException('Bài tập đã thu hồi, đã hoàn thành hoặc không còn lượt làm');
    }
  }

  private async decrementAndClampPenaltyCache(
    studentId: Types.ObjectId,
    deltaPointsToSubtract: number,
    session: any,
  ): Promise<void> {
    const reversalDelta = -Math.abs(deltaPointsToSubtract);
    if (typeof this.studentProfileModel.findOneAndUpdate === 'function') {
      const decQuery = this.studentProfileModel.findOneAndUpdate(
        { userId: studentId },
        { $inc: { penaltyPointsCache: reversalDelta } },
        { new: true, session },
      );
      const updatedProfile =
        typeof (decQuery as any)?.exec === 'function'
          ? await (decQuery as any).exec()
          : await decQuery;
      if (updatedProfile && updatedProfile.penaltyPointsCache < 0) {
        const clampQuery = this.studentProfileModel.findOneAndUpdate(
          { userId: studentId, penaltyPointsCache: { $lt: 0 } },
          { $set: { penaltyPointsCache: 0 } },
          { new: true, session },
        );
        if (typeof (clampQuery as any)?.exec === 'function') {
          await (clampQuery as any).exec();
        } else {
          await clampQuery;
        }
      }
      return;
    }

    await this.studentProfileModel.updateOne(
      { userId: studentId },
      { $inc: { penaltyPointsCache: reversalDelta } },
      { session },
    );
    await this.studentProfileModel.updateOne(
      { userId: studentId, penaltyPointsCache: { $lt: 0 } },
      { $set: { penaltyPointsCache: 0 } },
      { session },
    );
  }

  async create(dto: CreateExtensionRequestDto, student: UserDocument) {
    if (!hasRole(student, UserRole.STUDENT)) {
      throw new ForbiddenException('Only students can submit extension requests');
    }

    if (!Types.ObjectId.isValid(dto.studentAssignmentId)) {
      throw new BadRequestException('Invalid studentAssignmentId');
    }

    const studentAssignment = await this.studentAssignmentModel
      .findById(dto.studentAssignmentId)
      .exec();

    if (!studentAssignment) {
      throw new NotFoundException('Student assignment not found');
    }

    if (extractObjectId(studentAssignment.studentId) !== extractObjectId(student._id)) {
      throw new ForbiddenException('You can only request extensions for your own assignments');
    }

    if (studentAssignment.status === StudentAssignmentStatus.EXCUSED) {
      throw new ForbiddenException('Cannot request extension for an excused assignment');
    }

    if (studentAssignment.status === StudentAssignmentStatus.PASSED) {
      throw new BadRequestException('Cannot request extension for an already passed assignment');
    }

    const requestedDate = new Date(dto.requestedDeadlineAt);
    if (isNaN(requestedDate.getTime())) {
      throw new BadRequestException('Invalid requestedDeadlineAt date string');
    }

    const currentEffective = new Date(studentAssignment.effectiveDeadlineAt);
    if (requestedDate.getTime() <= currentEffective.getTime()) {
      throw new BadRequestException('Requested deadline must be later than current effective deadline');
    }

    const maxExtensionHorizonMs = currentEffective.getTime() + 7 * 24 * 60 * 60 * 1000;
    if (requestedDate.getTime() > maxExtensionHorizonMs) {
      throw new BadRequestException(
        'Requested deadline cannot exceed 7 days past the current effective deadline',
      );
    }

    if (requestedDate.getTime() <= Date.now()) {
      throw new BadRequestException('Requested deadline must be in the future');
    }

    const assignment = await this.assignmentModel.findById(studentAssignment.assignmentId).exec();
    if (!assignment) {
      throw new NotFoundException('Associated assignment not found');
    }

    if (
      assignment.courseId &&
      this.enrollmentModel &&
      typeof this.enrollmentModel.findOne === 'function'
    ) {
      const enrQuery = this.enrollmentModel.findOne({
        courseId: assignment.courseId,
        studentId: student._id,
      });
      const enrollment = enrQuery
        ? await (typeof (enrQuery as any).exec === 'function' ? (enrQuery as any).exec() : enrQuery)
        : undefined;
      if (enrollment !== undefined && (!enrollment || enrollment.status !== EnrollmentStatus.ACTIVE)) {
        throw new ForbiddenException('Active course enrollment is required to request an extension');
      }
    }

    const courseQuery = this.courseModel.findById(assignment.courseId);
    const course = courseQuery
      ? typeof (courseQuery as any).exec === 'function'
        ? await (courseQuery as any).exec()
        : await courseQuery
      : null;

    // Atomic quota enforcement in Asia/Ho_Chi_Minh month bounds (configured requests / calendar month)
    const now = new Date();
    const { startOfMonth, endOfMonth } = createVnMonthBounds(now);
    const maxPerMonth = getRuntimeAcademicSettings().maxExtensionsPerMonth;

    let createdRequest: ExtensionRequestDocument;
    let finalStudentAssignment: StudentAssignmentDocument = studentAssignment;
    let usedInMonth = 1;
    const session = await this.connection.startSession();

    try {
      await session.withTransaction(async () => {
        const saQuery = this.studentAssignmentModel.findById(dto.studentAssignmentId);
        const boundSaQuery =
          session && typeof (saQuery as any)?.session === 'function'
            ? (saQuery as any).session(session)
            : saQuery;
        const txSa =
          typeof (boundSaQuery as any)?.exec === 'function'
            ? await (boundSaQuery as any).exec()
            : await boundSaQuery;

        if (!txSa) {
          throw new NotFoundException('Student assignment not found');
        }
        if (extractObjectId(txSa.studentId) !== extractObjectId(student._id)) {
          throw new ForbiddenException('You can only request extensions for your own assignments');
        }
        if (txSa.status === StudentAssignmentStatus.EXCUSED) {
          throw new ForbiddenException('Cannot request extension for an excused assignment');
        }
        if (txSa.status === StudentAssignmentStatus.PASSED) {
          throw new BadRequestException('Cannot request extension for an already passed assignment');
        }
        const current = await this.assignmentModel.findById(txSa.assignmentId).session(session).exec();
        if (!current) throw new NotFoundException('Assignment not found');
        this.assertExtendable(current, txSa);
        const txEffective = new Date(txSa.effectiveDeadlineAt);
        if (requestedDate.getTime() <= txEffective.getTime()) {
          throw new BadRequestException(
            'Requested deadline must be later than current effective deadline',
          );
        }
        if (requestedDate.getTime() > txEffective.getTime() + 7 * 24 * 60 * 60 * 1000) {
          throw new BadRequestException(
            'Requested deadline cannot exceed 7 days past the current effective deadline',
          );
        }
        finalStudentAssignment = txSa;

        // Document-level write lock on guaranteed-existing User document (fallback to StudentProfile) to serialize concurrent quota checks
        if (this.userModel && typeof this.userModel.updateOne === 'function') {
          const userLockQuery = this.userModel.updateOne(
            { _id: student._id },
            { $set: { updatedAt: now } },
            { session },
          );
          if (typeof (userLockQuery as any)?.exec === 'function') {
            await (userLockQuery as any).exec();
          } else {
            await userLockQuery;
          }
        } else {
          await this.studentProfileModel.updateOne(
            { userId: student._id },
            { $set: { 'metadata.lastExtensionQuotaCheckAt': now } },
            { session },
          );
        }

        // Check monthly quota inside transaction
        const usedCount = await this.extensionModel
          .countDocuments({
            studentId: student._id,
            createdAt: { $gte: startOfMonth, $lte: endOfMonth },
          })
          .session(session)
          .exec();

        if (usedCount >= maxPerMonth) {
          throw new BadRequestException(
            maxPerMonth === 0
              ? 'Hệ thống hiện đang tạm khóa chức năng xin gia hạn bài tập'
              : `Bạn đã sử dụng hết ${usedCount}/${maxPerMonth} lượt xin gia hạn trong tháng này (reset vào ngày 01 tháng sau)`,
          );
        }

        usedInMonth = usedCount + 1;
        const autoReviewNote = `Hệ thống tự động duyệt (${usedInMonth}/${maxPerMonth} lượt trong tháng)`;

        const requestDoc = new this.extensionModel({
          studentAssignmentId: txSa._id,
          studentId: student._id,
          courseId: assignment.courseId,
          reason: dto.reason,
          requestedDeadlineAt: requestedDate,
          grantedDeadlineAt: requestedDate,
          status: ExtensionRequestStatus.APPROVED,
          reviewedAt: now,
          reviewNote: autoReviewNote,
        });

        createdRequest = await requestDoc.save({ session });

        // Immediately advance effective deadline on StudentAssignment
        if (!txSa.originalDeadlineAt) {
          txSa.originalDeadlineAt = txSa.effectiveDeadlineAt;
        }
        txSa.individualDeadlineAt = requestedDate;
        txSa.effectiveDeadlineAt = requestedDate;
        await this.exams?.syncDeadlines(current, new Map([[String(txSa._id), requestedDate]]), session);

        // If assignment was previously marked OVERDUE, revert to appropriate active status
        if (txSa.status === StudentAssignmentStatus.OVERDUE) {
          txSa.status = txSa.lastSubmittedAt
            ? StudentAssignmentStatus.SUBMITTED
            : StudentAssignmentStatus.NOT_STARTED;
        }

        // Reverse any active overdue penalties for this studentAssignment
        const activePenalties = await this.penaltyModel
          .find({
            studentAssignmentId: txSa._id,
            deltaPoints: { $gt: 0 },
            isReversed: { $ne: true },
          })
          .session(session)
          .exec();

        for (const activePenalty of activePenalties) {
          const reversalReason = `Automatic penalty reversal upon auto-approved extension request #${extractObjectId(createdRequest._id)}`;
          const reversal = new this.penaltyModel({
            studentId: txSa.studentId,
            studentAssignmentId: txSa._id,
            deltaPoints: -activePenalty.deltaPoints,
            reason: reversalReason,
            reversedTransactionId: activePenalty._id,
            actorId: student._id,
            idempotencyKey: `penalty:reversal:extension:${createdRequest._id}:${activePenalty._id}`,
          });
          await reversal.save({ session });

          activePenalty.isReversed = true;
          activePenalty.reversedBy = student._id as Types.ObjectId;
          activePenalty.reversedAt = now;
          activePenalty.reversalReason = reversalReason;
          await activePenalty.save({ session });

          await this.decrementAndClampPenaltyCache(
            txSa.studentId,
            activePenalty.deltaPoints,
            session,
          );
        }

        if (activePenalties.length > 0) {
          txSa.penaltyAppliedAt = undefined;
        }

        if (typeof (txSa as any).save === 'function') {
          await txSa.save({ session });
        }
      });
    } finally {
      await session.endSession();
    }

    const finalCreated = createdRequest!;

    // Notify course teacher (system auto-approved, teacher only receives informational notification)
    if (this.notificationsService && course?.teacherId) {
      const studentDisplayName =
        (student as any).fullName ||
        (student as any).name ||
        (student as any).email ||
        'Học viên';
      const assignmentTitle = assignment.title || 'Bài tập';
      const assignmentIdStr = assignment._id ? extractObjectId(assignment._id) : '';
      const targetUrl = assignmentIdStr
        ? `/teacher/assignments/${assignmentIdStr}/results`
        : '/teacher/assignments';

      this.notificationsService
        .create({
          userId: extractObjectId(course.teacherId),
          type: NotificationType.EXTENSION_REVIEWED,
          title: `Học viên tự gia hạn bài tập (${usedInMonth}/${maxPerMonth} lượt tháng)`,
          body: `${studentDisplayName} đã gia hạn bài "${assignmentTitle}" đến ${formatVnDateTime(requestedDate)}. Lý do: "${dto.reason}"`,
          payload: {
            requestId: extractObjectId(finalCreated._id),
            studentAssignmentId: extractObjectId(studentAssignment._id),
            assignmentId: assignmentIdStr || undefined,
            courseId: extractObjectId(assignment.courseId),
            status: ExtensionRequestStatus.APPROVED,
            usedInMonth,
            limitPerMonth: maxPerMonth,
            reason: dto.reason,
            targetUrl,
          },
        })
        .catch((err) =>
          this.logger.warn(`Failed to notify teacher of auto-approved extension: ${err.message}`),
        );
    }

    if (this.auditService) {
      this.auditService
        .log({
          action: 'EXTENSION_AUTO_APPROVED',
          entityType: 'ExtensionRequest',
          entityId: finalCreated._id,
          actorId: student._id,
          metadata: {
            status: ExtensionRequestStatus.APPROVED,
            usedInMonth,
            limitPerMonth: maxPerMonth,
            requestedDeadlineAt: requestedDate,
            studentAssignmentId: studentAssignment._id,
          },
        })
        .catch((err) =>
          this.logger.warn(`Failed to audit auto-approved extension: ${err.message}`),
        );
    }

    return this.formatRequest(finalCreated, finalStudentAssignment);
  }

  async getQuota(student: UserDocument) {
    if (!hasRole(student, UserRole.STUDENT)) {
      throw new ForbiddenException('Only students have extension request quotas');
    }

    const { startOfMonth, endOfMonth } = createVnMonthBounds(new Date());

    const count = await this.extensionModel
      .countDocuments({
        studentId: student._id,
        createdAt: { $gte: startOfMonth, $lte: endOfMonth },
      })
      .exec();

    const maxLimit = getRuntimeAcademicSettings().maxExtensionsPerMonth;

    return {
      month: formatVnDateTime(new Date()).slice(0, 7),
      used: count,
      limit: maxLimit,
      remaining: Math.max(0, maxLimit - count),
      resetAtVn: formatVnDateTime(endOfMonth),
    };
  }

  async findMine(student: UserDocument, query: ExtensionQueryDto) {
    if (!hasRole(student, UserRole.STUDENT)) {
      throw new ForbiddenException('Only students can view their personal extension requests');
    }

    const page = Math.max(1, query.page || 1);
    const limit = Math.min(100, Math.max(1, query.limit || 20));

    const filter: Record<string, any> = { studentId: student._id };
    if (query.status) {
      filter.status = query.status;
    }

    const [docs, total] = await Promise.all([
      this.extensionModel
        .find(filter)
        .populate('courseId', 'code title')
        .populate({
          path: 'studentAssignmentId',
          select: 'effectiveDeadlineAt originalDeadlineAt status',
          populate: { path: 'assignmentId', select: 'title' },
        })
        .populate('reviewedBy', 'fullName email')
        .skip((page - 1) * limit)
        .limit(limit)
        .sort({ createdAt: -1 })
        .exec(),
      this.extensionModel.countDocuments(filter).exec(),
    ]);

    return {
      items: docs.map((d) => this.formatRequest(d)),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async cancel(id: string, student: UserDocument) {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('Extension request not found');
    }

    const requestDoc = await this.extensionModel.findById(id).exec();
    if (!requestDoc) {
      throw new NotFoundException('Extension request not found');
    }

    if (extractObjectId(requestDoc.studentId) !== extractObjectId(student._id)) {
      throw new ForbiddenException('You can only cancel your own extension requests');
    }

    if (requestDoc.status !== ExtensionRequestStatus.PENDING) {
      throw new BadRequestException('Only pending extension requests can be cancelled');
    }

    requestDoc.status = ExtensionRequestStatus.CANCELLED;
    await requestDoc.save();

    return this.formatRequest(requestDoc);
  }

  async findAll(actor: UserDocument, query: ExtensionQueryDto) {
    const page = Math.max(1, query.page || 1);
    const limit = Math.min(100, Math.max(1, query.limit || 20));

    const filter: Record<string, any> = {};

    if (isAdminActor(actor)) {
      if (query.courseId) {
        if (!Types.ObjectId.isValid(query.courseId)) {
          throw new BadRequestException('Invalid courseId');
        }
        filter.courseId = new Types.ObjectId(query.courseId);
      }
    } else if (hasRole(actor, UserRole.TEACHER)) {
      const teacherCourses = await this.courseModel
        .find({ teacherId: actor._id })
        .select('_id')
        .exec();
      const teacherCourseIds = teacherCourses.map((c) => c._id);

      if (query.courseId) {
        if (!Types.ObjectId.isValid(query.courseId)) {
          throw new BadRequestException('Invalid courseId');
        }
        if (!teacherCourseIds.some((id) => id.toHexString() === query.courseId)) {
          throw new ForbiddenException('You do not teach this course');
        }
        filter.courseId = new Types.ObjectId(query.courseId);
      } else {
        filter.courseId = { $in: teacherCourseIds };
      }
    } else {
      throw new ForbiddenException('Students must view their extension requests via /extension-requests/mine');
    }

    if (query.status) {
      filter.status = query.status;
    }
    if (query.studentId && Types.ObjectId.isValid(query.studentId)) {
      filter.studentId = new Types.ObjectId(query.studentId);
    }

    const [docs, total] = await Promise.all([
      this.extensionModel
        .find(filter)
        .populate('studentId', 'name fullName email avatar')
        .populate('courseId', 'code title')
        .populate({
          path: 'studentAssignmentId',
          select: 'effectiveDeadlineAt originalDeadlineAt status',
          populate: { path: 'assignmentId', select: 'title' },
        })
        .populate('reviewedBy', 'fullName email')
        .skip((page - 1) * limit)
        .limit(limit)
        .sort({ createdAt: -1 })
        .exec(),
      this.extensionModel.countDocuments(filter).exec(),
    ]);

    return {
      items: docs.map((d) => this.formatRequest(d)),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async findById(id: string, actor: UserDocument) {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('Extension request not found');
    }

    const requestDoc = await this.extensionModel
      .findById(id)
      .populate('studentId', 'name fullName email avatar')
      .populate('courseId', 'code title teacherId')
      .populate({
        path: 'studentAssignmentId',
        select: 'effectiveDeadlineAt originalDeadlineAt status',
        populate: { path: 'assignmentId', select: 'title' },
      })
      .populate('reviewedBy', 'fullName email')
      .exec();

    if (!requestDoc) {
      throw new NotFoundException('Extension request not found');
    }

    if (!isAdminActor(actor)) {
      if (hasRole(actor, UserRole.TEACHER)) {
        const course: any = requestDoc.courseId;
        const isTeacher = extractObjectId(course?.teacherId) === extractObjectId(actor._id);
        if (!isTeacher) {
          if (
            hasRole(actor, UserRole.STUDENT) &&
            extractObjectId(requestDoc.studentId) === extractObjectId(actor._id)
          ) {
            return this.formatRequest(requestDoc);
          }
          throw new ForbiddenException('You do not teach this course');
        }
      } else if (hasRole(actor, UserRole.STUDENT)) {
        if (extractObjectId(requestDoc.studentId) !== extractObjectId(actor._id)) {
          throw new ForbiddenException('You can only view your own extension requests');
        }
      } else {
        throw new ForbiddenException('Access denied');
      }
    }

    return this.formatRequest(requestDoc);
  }

  async review(id: string, dto: ReviewExtensionRequestDto, actor: UserDocument) {
    if (!isAdminActor(actor) && !hasRole(actor, UserRole.TEACHER)) {
      throw new ForbiddenException('Students cannot review extension requests');
    }

    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('Extension request not found');
    }

    const requestDoc = await this.extensionModel.findById(id).exec();
    if (!requestDoc) {
      throw new NotFoundException('Extension request not found');
    }

    const course = await this.courseModel.findById(requestDoc.courseId).exec();
    if (!isAdminActor(actor)) {
      const isTeacher = extractObjectId(course?.teacherId) === extractObjectId(actor._id);
      if (!isTeacher) {
        throw new ForbiddenException('You do not teach this course');
      }
    }

    const effectiveStatus = (dto.status || dto.decision || ExtensionRequestStatus.APPROVED) as ExtensionRequestStatus;
    const effectiveReviewNote = dto.reviewNote || dto.decisionNote;
    const now = new Date();
    const approvedDeadline =
      effectiveStatus === ExtensionRequestStatus.APPROVED
        ? dto.approvedDeadlineAt
          ? new Date(dto.approvedDeadlineAt)
          : requestDoc.requestedDeadlineAt
        : undefined;

    if (
      effectiveStatus === ExtensionRequestStatus.APPROVED &&
      approvedDeadline &&
      (isNaN(new Date(approvedDeadline).getTime()) ||
        new Date(approvedDeadline).getTime() <= now.getTime())
    ) {
      throw new BadRequestException('approvedDeadlineAt must be a future timestamp');
    }

    let updatedRequestDoc: ExtensionRequestDocument | null = null;
    let studentAssignment: StudentAssignmentDocument | null = null;

    const session = await this.connection.startSession();
    try {
      await session.withTransaction(async () => {
        const updatePayload: Record<string, any> = {
          status: effectiveStatus,
          reviewedBy: actor._id as Types.ObjectId,
          reviewedAt: now,
        };
        if (effectiveReviewNote) {
          updatePayload.reviewNote = effectiveReviewNote;
        }
        if (approvedDeadline) {
          updatePayload.grantedDeadlineAt = approvedDeadline;
        }

        const updateQuery = this.extensionModel.findOneAndUpdate(
          { _id: requestDoc._id, status: ExtensionRequestStatus.PENDING },
          { $set: updatePayload },
          { new: true, session },
        );
        updatedRequestDoc =
          typeof (updateQuery as any)?.exec === 'function'
            ? await (updateQuery as any).exec()
            : await updateQuery;

        if (!updatedRequestDoc) {
          throw new BadRequestException('Extension request has already been reviewed');
        }

        const saQuery = this.studentAssignmentModel.findById(updatedRequestDoc.studentAssignmentId);
        const boundSaQuery =
          typeof (saQuery as any)?.session === 'function'
            ? (saQuery as any).session(session)
            : saQuery;
        studentAssignment =
          typeof (boundSaQuery as any)?.exec === 'function'
            ? await (boundSaQuery as any).exec()
            : await boundSaQuery;

        if (!studentAssignment) {
          throw new NotFoundException('Student assignment not found');
        }

        if (effectiveStatus === ExtensionRequestStatus.APPROVED && approvedDeadline) {
          if (!studentAssignment.originalDeadlineAt) {
            studentAssignment.originalDeadlineAt = studentAssignment.effectiveDeadlineAt;
          }

          const current = await this.assignmentModel.findById(studentAssignment.assignmentId).session(session).exec();
          if (!current) throw new NotFoundException('Assignment not found');
          this.assertExtendable(current, studentAssignment);
          if (approvedDeadline <= studentAssignment.effectiveDeadlineAt) {
            throw new BadRequestException('Hạn mới phải muộn hơn hạn hiện tại');
          }
          studentAssignment.individualDeadlineAt = approvedDeadline;
          studentAssignment.effectiveDeadlineAt = approvedDeadline;
          await this.exams?.syncDeadlines(current, new Map([[String(studentAssignment._id), approvedDeadline]]), session);

          // If assignment was previously marked OVERDUE, revert to appropriate in-progress status
          if (studentAssignment.status === StudentAssignmentStatus.OVERDUE) {
            studentAssignment.status = studentAssignment.lastSubmittedAt
              ? StudentAssignmentStatus.SUBMITTED
              : StudentAssignmentStatus.NOT_STARTED;
          }

          // Reverse any active overdue penalties for this studentAssignment
          const activePenalties = await this.penaltyModel
            .find({
              studentAssignmentId: studentAssignment._id,
              deltaPoints: { $gt: 0 },
              isReversed: { $ne: true },
            })
            .session(session)
            .exec();

          for (const activePenalty of activePenalties) {
            const reversalReason = `Automatic penalty reversal upon approved extension request #${extractObjectId(updatedRequestDoc._id)}`;
            const reversal = new this.penaltyModel({
              studentId: studentAssignment.studentId,
              studentAssignmentId: studentAssignment._id,
              deltaPoints: -activePenalty.deltaPoints,
              reason: reversalReason,
              reversedTransactionId: activePenalty._id,
              actorId: actor._id,
              idempotencyKey: `penalty:reversal:extension:${updatedRequestDoc._id}:${activePenalty._id}`,
            });
            await reversal.save({ session });

            activePenalty.isReversed = true;
            activePenalty.reversedBy = actor._id as Types.ObjectId;
            activePenalty.reversedAt = now;
            activePenalty.reversalReason = reversal.reason;
            await activePenalty.save({ session });

            await this.decrementAndClampPenaltyCache(
              studentAssignment.studentId,
              activePenalty.deltaPoints,
              session,
            );
          }

          await studentAssignment.save({ session });
        }
      });
    } finally {
      await session.endSession();
    }

    const finalRequestDoc = updatedRequestDoc!;

    // Post-transaction notifications and audit logging
    if (this.notificationsService) {
      const isApproved = effectiveStatus === ExtensionRequestStatus.APPROVED;
      const notifType = NotificationType.EXTENSION_REVIEWED;
      const notifTitle = isApproved
        ? 'Yêu cầu xin gia hạn bài tập đã được duyệt'
        : 'Yêu cầu xin gia hạn bài tập đã bị từ chối';
      const notifBody = effectiveReviewNote
        ? `Giáo viên đã nhận xét: "${effectiveReviewNote}"`
        : isApproved
          ? 'Hạn nộp mới của bạn đã được cập nhật thành công.'
          : 'Yêu cầu gia hạn của bạn không được phê duyệt. Vui lòng nộp bài sớm.';

      this.notificationsService
        .create({
          userId: extractObjectId(finalRequestDoc.studentId),
          type: notifType,
          title: notifTitle,
          body: notifBody,
          payload: {
            requestId: extractObjectId(finalRequestDoc._id),
            studentAssignmentId: extractObjectId(finalRequestDoc.studentAssignmentId),
            status: effectiveStatus,
            reviewNote: effectiveReviewNote,
          },
          sendEmail: true,
          emailTemplateKey: 'extension-reviewed',
        })
        .catch((err) => this.logger.warn(`Failed to dispatch extension review notification: ${err.message}`));
    }

    if (this.auditService) {
      this.auditService
        .log({
          action: 'EXTENSION_REQUEST_REVIEWED',
          entityType: 'ExtensionRequest',
          entityId: finalRequestDoc._id,
          actorId: actor._id,
          metadata: {
            status: effectiveStatus,
            reviewNote: effectiveReviewNote,
            studentAssignmentId: finalRequestDoc.studentAssignmentId,
          },
        })
        .catch((err) => this.logger.warn(`Failed to audit extension review: ${err.message}`));
    }

    return this.formatRequest(finalRequestDoc, studentAssignment);
  }

  private formatRequest(doc: ExtensionRequestDocument, sa?: any) {
    const raw = typeof doc.toObject === 'function' ? doc.toObject() : doc;
    const studentAssignment = sa || raw.studentAssignmentId;
    const assignmentTitle =
      studentAssignment?.assignmentId?.title ||
      studentAssignment?.title ||
      raw.assignmentTitle ||
      'Assignment';

    return {
      id: extractObjectId(raw._id),
      studentId: extractObjectId(raw.studentId),
      student: raw.studentId && typeof raw.studentId === 'object' ? raw.studentId : undefined,
      studentName: raw.student?.fullName || raw.studentId?.fullName || undefined,
      courseId: extractObjectId(raw.courseId),
      course: raw.courseId && typeof raw.courseId === 'object' ? raw.courseId : undefined,
      courseTitle: raw.course?.title || raw.courseId?.title || undefined,
      studentAssignmentId: extractObjectId(raw.studentAssignmentId),
      assignmentTitle,
      studentAssignment:
        studentAssignment && typeof studentAssignment === 'object' ? studentAssignment : undefined,
      reason: raw.reason,
      requestedDeadlineAt: raw.requestedDeadlineAt,
      requestedDeadlineAtVn: formatVnDateTime(raw.requestedDeadlineAt),
      requestedDueAt: raw.requestedDeadlineAt ? new Date(raw.requestedDeadlineAt).toISOString() : undefined,
      currentDueAt: studentAssignment?.originalDeadlineAt
        ? new Date(studentAssignment.originalDeadlineAt).toISOString()
        : studentAssignment?.effectiveDeadlineAt
          ? new Date(studentAssignment.effectiveDeadlineAt).toISOString()
          : (raw.requestedDeadlineAt ? new Date(raw.requestedDeadlineAt).toISOString() : new Date().toISOString()),
      originalDueAt: studentAssignment?.originalDeadlineAt
        ? new Date(studentAssignment.originalDeadlineAt).toISOString()
        : studentAssignment?.effectiveDeadlineAt
          ? new Date(studentAssignment.effectiveDeadlineAt).toISOString()
          : undefined,
      grantedDueAt: raw.grantedDeadlineAt ? new Date(raw.grantedDeadlineAt).toISOString() : undefined,
      status: raw.status,
      reviewedBy: raw.reviewedBy ? extractObjectId(raw.reviewedBy) : undefined,
      reviewedAt: raw.reviewedAt ? new Date(raw.reviewedAt).toISOString() : undefined,
      decidedAt: raw.reviewedAt ? new Date(raw.reviewedAt).toISOString() : undefined,
      reviewedAtVn: raw.reviewedAt ? formatVnDateTime(raw.reviewedAt) : undefined,
      reviewNote: raw.reviewNote,
      decisionNote: raw.reviewNote,
      createdAt: raw.createdAt ? new Date(raw.createdAt).toISOString() : undefined,
      createdAtVn: raw.createdAt ? formatVnDateTime(raw.createdAt) : undefined,
      updatedAt: raw.updatedAt,
    };
  }
}
