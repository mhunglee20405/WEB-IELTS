import { lockGoalPenalties } from 'src/common/utils/goal-penalty-lock';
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
import { DailyGoal, DailyGoalDocument } from 'src/database/schemas/daily-goal.schema';
import { User, UserDocument } from 'src/database/schemas/user.schema';
import {
  DailyGoalStatus,
  EnrollmentStatus,
  ExtensionApprovalMode,
  ExtensionRequestStatus,
  NotificationType,
  StudentAssignmentStatus,
  UserRole,
} from 'src/database/schemas/enums';
import {
  CreateDayExtensionRequestDto,
  CreateExtensionRequestDto,
  ReviewBatchExtensionDto,
} from './dto/create-extension-request.dto';
import { ReviewExtensionRequestDto } from './dto/review-extension-request.dto';
import { ExtensionQueryDto } from './dto/extension-query.dto';
import { getRuntimeAcademicSettings } from 'src/common/constants';
import {
  createVnDailyBounds,
  formatVnDateTime,
  createVnMonthBounds,
  isValidCalendarDateVn,
} from 'src/common/utils/timezone.util';
import { shiftVnDate } from 'src/modules/study-sessions/study-sessions.service';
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
    @Optional()
    @InjectModel(DailyGoal.name)
    private dailyGoalModel?: Model<DailyGoalDocument>,
  ) {}

  private async execOptional<T>(query: any): Promise<T> {
    if (!query) return query;
    return typeof query.exec === 'function' ? await query.exec() : await query;
  }

  private async countDistinctAutoQuotas(
    studentId: Types.ObjectId,
    startOfMonth: Date,
    endOfMonth: Date,
    session?: any,
  ): Promise<number> {
    if (typeof (this.extensionModel as any).aggregate === 'function') {
      const pipeline = (this.extensionModel as any).aggregate([
        {
          $match: {
            studentId,
            createdAt: { $gte: startOfMonth, $lte: endOfMonth },
            status: ExtensionRequestStatus.APPROVED,
            approvalMode: { $ne: ExtensionApprovalMode.MANUAL_REVIEW },
          },
        },
        {
          $group: {
            _id: { $ifNull: ['$batchGroupId', { $toString: '$_id' }] },
          },
        },
        { $count: 'usedCount' },
      ]);
      const bound =
        session && typeof pipeline?.session === 'function'
          ? pipeline.session(session)
          : pipeline;
      const rows: any[] = (await this.execOptional<any[]>(bound)) || [];
      return Number(rows[0]?.usedCount ?? 0);
    }

    const countQuery = this.extensionModel.countDocuments({
      studentId,
      createdAt: { $gte: startOfMonth, $lte: endOfMonth },
      approvalMode: { $ne: ExtensionApprovalMode.MANUAL_REVIEW },
    });
    const bound =
      session && typeof (countQuery as any)?.session === 'function'
        ? (countQuery as any).session(session)
        : countQuery;
    return Number((await this.execOptional<number>(bound)) ?? 0);
  }

  private async acquireStudentWriteLock(studentId: Types.ObjectId, now: Date, session: any) {
    if (this.userModel && typeof this.userModel.updateOne === 'function') {
      const userLockQuery = this.userModel.updateOne(
        { _id: studentId },
        { $set: { updatedAt: now } },
        { session },
      );
      await this.execOptional(userLockQuery);
    } else if (this.studentProfileModel && typeof this.studentProfileModel.updateOne === 'function') {
      await this.studentProfileModel.updateOne(
        { userId: studentId },
        { $set: { 'metadata.lastExtensionQuotaCheckAt': now } },
        { session },
      );
    }
  }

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
    let usedInMonth = 0;
    let isManualReview = false;
    const trimmedReason = (dto.reason ?? '').trim();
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

        // Post-deadline / OVERDUE items must ALWAYS go through teacher MANUAL_REVIEW:
        // do not consume auto-quota, do not shift deadline, and do not reverse active +1 penalties.
        isManualReview =
          txEffective.getTime() <= now.getTime() ||
          txSa.status === StudentAssignmentStatus.OVERDUE;

        if (isManualReview) {
          if (!trimmedReason) {
            throw new BadRequestException(
              'Vui lòng nhập lý do khi gửi yêu cầu gia hạn bài đã quá hạn để giáo viên xét duyệt.',
            );
          }

          if (typeof this.extensionModel.findOne === 'function') {
            const pendingQ = this.extensionModel.findOne({
              studentAssignmentId: txSa._id,
              status: ExtensionRequestStatus.PENDING,
            });
            const boundPendingQ =
              pendingQ && typeof (pendingQ as any).session === 'function'
                ? (pendingQ as any).session(session)
                : pendingQ;
            const existingPending = await this.execOptional<any>(boundPendingQ);
            if (existingPending) {
              throw new ConflictException(
                'Bài tập này đã có yêu cầu gia hạn đang chờ giảng viên xét duyệt.',
              );
            }
          }

          const requestDoc = new this.extensionModel({
            studentAssignmentId: txSa._id,
            studentId: student._id,
            courseId: assignment.courseId,
            approvalMode: ExtensionApprovalMode.MANUAL_REVIEW,
            reason: trimmedReason,
            requestedDeadlineAt: requestedDate,
            status: ExtensionRequestStatus.PENDING,
          });

          try {
            createdRequest = await requestDoc.save({ session });
          } catch (err: any) {
            if (err?.code === 11000) {
              throw new ConflictException(
                'Bài tập này đã có yêu cầu gia hạn đang chờ giảng viên xét duyệt.',
              );
            }
            throw err;
          }
          return;
        }

        // Document-level write lock on guaranteed-existing User document (fallback to StudentProfile) to serialize concurrent quota checks
        await this.acquireStudentWriteLock(student._id as Types.ObjectId, now, session);

        // Check monthly auto-quota inside transaction (deduplicated by batchGroupId)
        const usedCount = await this.countDistinctAutoQuotas(
          student._id as Types.ObjectId,
          startOfMonth,
          endOfMonth,
          session,
        );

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
          approvalMode: ExtensionApprovalMode.AUTO_QUOTA,
          reason: trimmedReason,
          requestedDeadlineAt: requestedDate,
          grantedDeadlineAt: requestedDate,
          status: ExtensionRequestStatus.APPROVED,
          reviewedAt: now,
          reviewNote: autoReviewNote,
        });

        createdRequest = await requestDoc.save({ session });

        // Immediately advance effective deadline on pre-deadline StudentAssignment
        if (!txSa.originalDeadlineAt) {
          txSa.originalDeadlineAt = txSa.effectiveDeadlineAt;
        }
        txSa.individualDeadlineAt = requestedDate;
        txSa.extendedDeadlineAt = requestedDate;
        txSa.effectiveDeadlineAt = requestedDate;
        await this.exams?.syncDeadlines(current, new Map([[String(txSa._id), requestedDate]]), session);

        if (typeof (txSa as any).save === 'function') {
          await txSa.save({ session });
        }
      });
    } catch (err: any) {
      if (err?.code === 11000) {
        throw new ConflictException(
          'Bài tập này đã có yêu cầu gia hạn đang chờ giảng viên xét duyệt.',
        );
      }
      throw err;
    } finally {
      await session.endSession();
    }

    const finalCreated = createdRequest!;

    // Notify course teacher
    if (this.notificationsService && course?.teacherId) {
      const studentDisplayName =
        (student as any).fullName ||
        (student as any).name ||
        (student as any).email ||
        'Học viên';
      const assignmentTitle = assignment.title || 'Bài tập';
      const assignmentIdStr = assignment._id ? extractObjectId(assignment._id) : '';
      const targetUrl = isManualReview
        ? '/teacher/extensions'
        : assignmentIdStr
          ? `/teacher/assignments/${assignmentIdStr}/results`
          : '/teacher/assignments';

      this.notificationsService
        .create({
          userId: extractObjectId(course.teacherId),
          type: NotificationType.EXTENSION_REVIEWED,
          title: isManualReview
            ? 'Học viên gửi yêu cầu gia hạn bài đã quá hạn (chờ duyệt)'
            : `Học viên tự gia hạn bài tập (${usedInMonth}/${maxPerMonth} lượt tháng)`,
          body: isManualReview
            ? `${studentDisplayName} xin gia hạn bài đã quá hạn "${assignmentTitle}" đến ${formatVnDateTime(requestedDate)}. Lý do: "${trimmedReason}"`
            : `${studentDisplayName} đã gia hạn bài "${assignmentTitle}" đến ${formatVnDateTime(requestedDate)}. Lý do: "${trimmedReason}"`,
          payload: {
            requestId: extractObjectId(finalCreated._id),
            studentAssignmentId: extractObjectId(studentAssignment._id),
            assignmentId: assignmentIdStr || undefined,
            courseId: extractObjectId(assignment.courseId),
            approvalMode: isManualReview
              ? ExtensionApprovalMode.MANUAL_REVIEW
              : ExtensionApprovalMode.AUTO_QUOTA,
            status: isManualReview
              ? ExtensionRequestStatus.PENDING
              : ExtensionRequestStatus.APPROVED,
            ...(isManualReview ? {} : { usedInMonth, limitPerMonth: maxPerMonth }),
            reason: trimmedReason,
            targetUrl,
          },
        })
        .catch((err) =>
          this.logger.warn(
            `Failed to notify teacher of ${isManualReview ? 'manual' : 'auto-approved'} extension: ${err.message}`,
          ),
        );
    }

    if (this.auditService) {
      this.auditService
        .log({
          action: isManualReview ? 'EXTENSION_MANUAL_REQUESTED' : 'EXTENSION_AUTO_APPROVED',
          entityType: 'ExtensionRequest',
          entityId: finalCreated._id,
          actorId: student._id,
          metadata: {
            approvalMode: isManualReview
              ? ExtensionApprovalMode.MANUAL_REVIEW
              : ExtensionApprovalMode.AUTO_QUOTA,
            status: isManualReview
              ? ExtensionRequestStatus.PENDING
              : ExtensionRequestStatus.APPROVED,
            ...(isManualReview ? {} : { usedInMonth, limitPerMonth: maxPerMonth }),
            requestedDeadlineAt: requestedDate,
            studentAssignmentId: studentAssignment._id,
          },
        })
        .catch((err) =>
          this.logger.warn(
            `Failed to audit ${isManualReview ? 'manual' : 'auto-approved'} extension: ${err.message}`,
          ),
        );
    }

    return this.formatRequest(finalCreated, finalStudentAssignment);
  }

  async getQuota(student: UserDocument) {
    if (!hasRole(student, UserRole.STUDENT)) {
      throw new ForbiddenException('Only students have extension request quotas');
    }

    const now = new Date();
    const { startOfMonth, endOfMonth } = createVnMonthBounds(now);

    const count = await this.countDistinctAutoQuotas(
      student._id as Types.ObjectId,
      startOfMonth,
      endOfMonth,
    );

    const maxLimit = getRuntimeAcademicSettings().maxExtensionsPerMonth;

    return {
      month: formatVnDateTime(now).slice(0, 7),
      used: count,
      limit: maxLimit,
      remaining: Math.max(0, maxLimit - count),
      resetAtVn: formatVnDateTime(endOfMonth),
    };
  }

  async getExtendableDays(student: UserDocument, referenceDate: Date = new Date()) {
    if (!hasRole(student, UserRole.STUDENT)) {
      throw new ForbiddenException('Only students can view extendable days');
    }

    const todayVn = formatVnDateTime(referenceDate).slice(0, 10);
    const maxGoalHorizonVn = shiftVnDate(todayVn, 14);

    const hasEnrollmentModel = Boolean(
      this.enrollmentModel && typeof this.enrollmentModel.find === 'function',
    );
    let activeCourseIds: Types.ObjectId[] = [];
    if (hasEnrollmentModel) {
      const enrQuery = this.enrollmentModel!.find({
        studentId: student._id,
        status: EnrollmentStatus.ACTIVE,
      });
      const enrollments: any[] =
        (await this.execOptional<any[]>(
          typeof (enrQuery as any)?.select === 'function'
            ? (enrQuery as any).select('courseId')
            : enrQuery,
        )) || [];
      activeCourseIds = enrollments.map((e) => e.courseId).filter(Boolean);
    }

    if (activeCourseIds.length === 0) {
      return [];
    }

    const activeCourseIdSet = new Set(activeCourseIds.map((id) => extractObjectId(id)));
    const courseQuery = this.courseModel.find({ _id: { $in: activeCourseIds } });
    const courses: any[] =
      (await this.execOptional<any[]>(
        typeof (courseQuery as any)?.select === 'function'
          ? (courseQuery as any).select('_id title teacherId')
          : courseQuery,
      )) || [];
    const courseTitleMap = new Map<string, string>();
    for (const c of courses) {
      courseTitleMap.set(extractObjectId(c._id), c.title || '');
    }

    const [studentAssignments, dailyGoals, existingRequests] = await Promise.all([
      typeof this.studentAssignmentModel.find === 'function'
        ? this.execOptional<any[]>(
            this.studentAssignmentModel.find({
              studentId: student._id,
              status: {
                $nin: [
                  StudentAssignmentStatus.PASSED,
                  StudentAssignmentStatus.COMPLETED,
                  StudentAssignmentStatus.EXCUSED,
                ],
              },
              isTargetAchieved: { $ne: true },
              effectiveDeadlineAt: { $gt: referenceDate },
            }),
          )
        : Promise.resolve([]),
      this.dailyGoalModel && typeof this.dailyGoalModel.find === 'function'
        ? this.execOptional<any[]>(
            this.dailyGoalModel.find({
              $or: [{ eligibleStudentIds: { $exists: false } }, { eligibleStudentIds: student._id }],
              courseId: { $in: activeCourseIds },
              status: DailyGoalStatus.ACTIVE,
              penaltyOnMiss: true,
              endDateVn: { $gte: todayVn },
            }),
          )
        : Promise.resolve([]),
      typeof this.extensionModel.find === 'function'
        ? this.execOptional<any[]>(
            this.extensionModel.find({
              studentId: student._id,
              status: {
                $in: [ExtensionRequestStatus.PENDING, ExtensionRequestStatus.APPROVED],
              },
            }),
          )
        : Promise.resolve([]),
    ]);

    const pendingSaIds = new Set<string>();
    const blockedGoalDates = new Set<string>();
    for (const req of existingRequests || []) {
      if (req?.studentAssignmentId && req.status === ExtensionRequestStatus.PENDING) {
        pendingSaIds.add(extractObjectId(req.studentAssignmentId));
      }
      if (req?.dailyGoalId && req.targetDateVn) {
        blockedGoalDates.add(`${extractObjectId(req.dailyGoalId)}:${req.targetDateVn}`);
      }
    }

    const assignmentIds = (studentAssignments || [])
      .map((sa) => sa.assignmentId)
      .filter(Boolean);
    const assignmentMap = new Map<string, any>();
    if (assignmentIds.length > 0 && typeof this.assignmentModel.find === 'function') {
      const assignments: any[] =
        (await this.execOptional<any[]>(
          this.assignmentModel.find({ _id: { $in: assignmentIds } }),
        )) || [];
      for (const a of assignments) {
        assignmentMap.set(extractObjectId(a._id), a);
      }
    }

    const dayMap = new Map<
      string,
      {
        dateVn: string;
        homeworkItems: Array<{
          studentAssignmentId: string;
          assignmentId: string;
          courseId: string;
          courseTitle: string;
          title: string;
          effectiveDeadlineAt: string;
        }>;
        dailyGoalItems: Array<{
          dailyGoalId: string;
          courseId: string;
          courseTitle: string;
          title: string;
          type: string;
        }>;
      }
    >();

    const ensureDay = (dateVn: string) => {
      let bucket = dayMap.get(dateVn);
      if (!bucket) {
        bucket = { dateVn, homeworkItems: [], dailyGoalItems: [] };
        dayMap.set(dateVn, bucket);
      }
      return bucket;
    };

    for (const sa of studentAssignments || []) {
      if (new Date(sa.effectiveDeadlineAt).getTime() <= referenceDate.getTime()) continue;
      const saIdStr = extractObjectId(sa._id);
      if (pendingSaIds.has(saIdStr)) continue;
      const asg = assignmentMap.get(extractObjectId(sa.assignmentId));
      if (!asg) continue;
      const cid = extractObjectId(asg.courseId);
      if (!activeCourseIdSet.has(cid)) continue;
      if (
        !canExtendAssignment(
          asg,
          sa.status,
          sa.attemptsCount ?? (sa.lastSubmittedAt ? 1 : 0),
          Boolean(sa.isTargetAchieved),
        )
      ) {
        continue;
      }
      const dateVn = formatVnDateTime(sa.effectiveDeadlineAt).slice(0, 10);
      if (dateVn < todayVn) continue;

      ensureDay(dateVn).homeworkItems.push({
        studentAssignmentId: saIdStr,
        assignmentId: extractObjectId(asg._id),
        courseId: cid,
        courseTitle: courseTitleMap.get(cid) || '',
        title: asg.title || 'Bài tập',
        effectiveDeadlineAt: new Date(sa.effectiveDeadlineAt).toISOString(),
      });
    }

    const hwDates = Array.from(dayMap.keys());
    for (const goal of dailyGoals || []) {
      const cid = extractObjectId(goal.courseId);
      if (!activeCourseIdSet.has(cid)) continue;
      const goalIdStr = extractObjectId(goal._id);
      const startDate = goal.startDateVn > todayVn ? goal.startDateVn : todayVn;
      const endDate = goal.endDateVn < maxGoalHorizonVn ? goal.endDateVn : maxGoalHorizonVn;

      const candidateDates = new Set<string>();
      for (let d = startDate; d <= endDate; d = shiftVnDate(d, 1)) {
        candidateDates.add(d);
      }
      for (const hwDate of hwDates) {
        if (hwDate >= startDate && hwDate <= goal.endDateVn) {
          candidateDates.add(hwDate);
        }
      }

      for (const dateVn of candidateDates) {
        if (blockedGoalDates.has(`${goalIdStr}:${dateVn}`)) continue;
        ensureDay(dateVn).dailyGoalItems.push({
          dailyGoalId: goalIdStr,
          courseId: cid,
          courseTitle: courseTitleMap.get(cid) || '',
          title: goal.title || 'Mục tiêu hằng ngày',
          type: goal.type,
        });
      }
    }

    return Array.from(dayMap.values())
      .filter((day) => day.homeworkItems.length > 0 || day.dailyGoalItems.length > 0)
      .sort((a, b) => a.dateVn.localeCompare(b.dateVn));
  }

  async requestFullDay(
    dto: CreateDayExtensionRequestDto,
    student: UserDocument,
    referenceDate: Date = new Date(),
  ) {
    if (!hasRole(student, UserRole.STUDENT)) {
      throw new ForbiddenException('Only students can request full-day extensions');
    }

    if (!isValidCalendarDateVn(dto.dateVn)) {
      throw new BadRequestException('Ngày gia hạn (dateVn) không hợp lệ (định dạng YYYY-MM-DD).');
    }
    const todayVn = formatVnDateTime(referenceDate).slice(0, 10);
    if (dto.dateVn < todayVn) {
      throw new BadRequestException(
        'Chỉ có thể xin gia hạn cho ngày hôm nay hoặc các ngày sắp tới.',
      );
    }
    if (!Number.isInteger(dto.extendDays) || dto.extendDays < 1 || dto.extendDays > 7) {
      throw new BadRequestException('Số ngày gia hạn phải từ 1 đến 7 ngày.');
    }

    const now = referenceDate;
    const { startOfMonth, endOfMonth } = createVnMonthBounds(now);
    const dayBounds = createVnDailyBounds(dto.dateVn);
    const maxPerMonth = getRuntimeAcademicSettings().maxExtensionsPerMonth;
    const trimmedReason = (dto.reason ?? '').trim();
    const batchGroupId = new Types.ObjectId().toHexString();

    const hasEnrollmentModel = Boolean(
      this.enrollmentModel && typeof this.enrollmentModel.find === 'function',
    );
    let activeCourseIds: Types.ObjectId[] = [];
    if (hasEnrollmentModel) {
      const enrQuery = this.enrollmentModel!.find({
        studentId: student._id,
        status: EnrollmentStatus.ACTIVE,
      });
      const enrollments: any[] =
        (await this.execOptional<any[]>(
          typeof (enrQuery as any)?.select === 'function'
            ? (enrQuery as any).select('courseId')
            : enrQuery,
        )) || [];
      activeCourseIds = enrollments.map((e) => e.courseId).filter(Boolean);
      if (activeCourseIds.length === 0) {
        throw new BadRequestException(
          'Bạn không có khóa học đang hoạt động nào để gia hạn.',
        );
      }
    }

    const activeCourseIdSet = new Set(activeCourseIds.map((id) => extractObjectId(id)));
    const teacherByCourseId = new Map<string, string>();
    if (activeCourseIds.length > 0 && typeof this.courseModel.find === 'function') {
      const cq = this.courseModel.find({ _id: { $in: activeCourseIds } });
      const courses: any[] =
        (await this.execOptional<any[]>(
          typeof (cq as any)?.select === 'function'
            ? (cq as any).select('_id title teacherId')
            : cq,
        )) || [];
      for (const c of courses) {
        if (c?.teacherId) {
          teacherByCourseId.set(extractObjectId(c._id), extractObjectId(c.teacherId));
        }
      }
    }

    let approvalMode: ExtensionApprovalMode = ExtensionApprovalMode.AUTO_QUOTA;
    let finalStatus: ExtensionRequestStatus = ExtensionRequestStatus.APPROVED;
    let updatedAssignmentsCount = 0;
    let waivedDailyGoalsCount = 0;
    let remainingAutoQuota = maxPerMonth;
    const touchedCourseIds = new Set<string>();

    const session = await this.connection.startSession();
    try {
      await session.withTransaction(async () => {
        updatedAssignmentsCount = 0;
        waivedDailyGoalsCount = 0;
        touchedCourseIds.clear();

        await this.acquireStudentWriteLock(student._id as Types.ObjectId, now, session);

        const usedAutoQuotas = await this.countDistinctAutoQuotas(
          student._id as Types.ObjectId,
          startOfMonth,
          endOfMonth,
          session,
        );

        approvalMode =
          usedAutoQuotas < maxPerMonth && !dto.requestManualReview
            ? ExtensionApprovalMode.AUTO_QUOTA
            : ExtensionApprovalMode.MANUAL_REVIEW;

        if (approvalMode === ExtensionApprovalMode.MANUAL_REVIEW) {
          if (!trimmedReason) {
            throw new BadRequestException(
              'Vui lòng nhập lý do khi gửi yêu cầu gia hạn chờ giáo viên duyệt.',
            );
          }
          if (trimmedReason.length > 500) {
            throw new BadRequestException('Lý do gia hạn tối đa 500 ký tự.');
          }
        }

        finalStatus =
          approvalMode === ExtensionApprovalMode.AUTO_QUOTA
            ? ExtensionRequestStatus.APPROVED
            : ExtensionRequestStatus.PENDING;

        // Fetch StudentAssignments due on dto.dateVn (strictly excluding already-overdue!)
        let dayAssignments: any[] = [];
        if (typeof this.studentAssignmentModel.find === 'function') {
          const saQ = this.studentAssignmentModel.find({
            studentId: student._id,
            status: {
              $nin: [
                StudentAssignmentStatus.PASSED,
                StudentAssignmentStatus.COMPLETED,
                StudentAssignmentStatus.EXCUSED,
              ],
            },
            isTargetAchieved: { $ne: true },
            effectiveDeadlineAt: {
              $gte: dayBounds.openAt,
              $lte: dayBounds.deadlineAt,
              $gt: now,
            },
          });
          const boundSa =
            typeof (saQ as any)?.session === 'function' ? (saQ as any).session(session) : saQ;
          dayAssignments = (await this.execOptional<any[]>(boundSa)) || [];
        }

        // Guard against mocks that don't evaluate query filters: re-check non-overdue & day bounds in memory
        dayAssignments = dayAssignments.filter((sa) => {
          const dueMs = new Date(sa.effectiveDeadlineAt).getTime();
          if (dueMs <= now.getTime()) return false;
          if (dueMs < dayBounds.openAt.getTime() || dueMs > dayBounds.deadlineAt.getTime()) {
            return false;
          }
          if (
            sa.isTargetAchieved ||
            sa.status === StudentAssignmentStatus.PASSED ||
            sa.status === StudentAssignmentStatus.COMPLETED ||
            sa.status === StudentAssignmentStatus.EXCUSED
          ) {
            return false;
          }
          return true;
        });

        // Existing pending/approved requests for deduplication
        const existingReqs: any[] =
          typeof this.extensionModel.find === 'function'
            ? (await this.execOptional<any[]>(
                (() => {
                  const q = this.extensionModel.find({
                    studentId: student._id,
                    status: {
                      $in: [ExtensionRequestStatus.PENDING, ExtensionRequestStatus.APPROVED],
                    },
                  });
                  return typeof (q as any)?.session === 'function'
                    ? (q as any).session(session)
                    : q;
                })(),
              )) || []
            : [];

        const pendingSaIds = new Set<string>();
        const blockedGoalIds = new Set<string>();
        for (const r of existingReqs) {
          if (r?.studentAssignmentId && r.status === ExtensionRequestStatus.PENDING) {
            pendingSaIds.add(extractObjectId(r.studentAssignmentId));
          }
          if (r?.dailyGoalId && r.targetDateVn === dto.dateVn) {
            blockedGoalIds.add(extractObjectId(r.dailyGoalId));
          }
        }

        const assignmentMap = new Map<string, any>();
        if (dayAssignments.length > 0 && typeof this.assignmentModel.find === 'function') {
          const asgQ = this.assignmentModel.find({
            _id: { $in: dayAssignments.map((sa) => sa.assignmentId) },
          });
          const boundAsg =
            typeof (asgQ as any)?.session === 'function' ? (asgQ as any).session(session) : asgQ;
          const asgs: any[] = (await this.execOptional<any[]>(boundAsg)) || [];
          for (const a of asgs) {
            assignmentMap.set(extractObjectId(a._id), a);
          }
        }

        const eligibleAssignments: Array<{ sa: any; asg: any }> = [];
        for (const sa of dayAssignments) {
          if (pendingSaIds.has(extractObjectId(sa._id))) continue;
          const asg = assignmentMap.get(extractObjectId(sa.assignmentId));
          if (!asg) continue;
          const cid = extractObjectId(asg.courseId);
          if (hasEnrollmentModel && !activeCourseIdSet.has(cid)) continue;
          if (
            !canExtendAssignment(
              asg,
              sa.status,
              sa.attemptsCount ?? (sa.lastSubmittedAt ? 1 : 0),
              Boolean(sa.isTargetAchieved),
            )
          ) {
            continue;
          }
          eligibleAssignments.push({ sa, asg });
        }

        // Fetch active penaltyOnMiss DailyGoals covering dto.dateVn
        let eligibleGoals: any[] = [];
        if (
          this.dailyGoalModel &&
          typeof this.dailyGoalModel.find === 'function' &&
          activeCourseIds.length > 0
        ) {
          const gq = this.dailyGoalModel.find({
            $or: [{ eligibleStudentIds: { $exists: false } }, { eligibleStudentIds: student._id }],
            courseId: { $in: activeCourseIds },
            status: DailyGoalStatus.ACTIVE,
            penaltyOnMiss: true,
            startDateVn: { $lte: dto.dateVn },
            endDateVn: { $gte: dto.dateVn },
          });
          const boundG =
            typeof (gq as any)?.session === 'function' ? (gq as any).session(session) : gq;
          const rawGoals: any[] = (await this.execOptional<any[]>(boundG)) || [];
          eligibleGoals = rawGoals.filter(
            (g) =>
              g.status === DailyGoalStatus.ACTIVE &&
              g.penaltyOnMiss !== false &&
              g.startDateVn <= dto.dateVn &&
              g.endDateVn >= dto.dateVn &&
              !blockedGoalIds.has(extractObjectId(g._id)),
          );
        }

        if (eligibleAssignments.length === 0 && eligibleGoals.length === 0) {
          throw new BadRequestException(
            'Không có bài tập chưa quá hạn hoặc mục tiêu hằng ngày nào đủ điều kiện gia hạn trong ngày đã chọn.',
          );
        }

        const autoNote =
          approvalMode === ExtensionApprovalMode.AUTO_QUOTA
            ? `Hệ thống tự động duyệt gia hạn cả ngày ${dto.dateVn} (+${dto.extendDays} ngày, ${usedAutoQuotas + 1}/${maxPerMonth} lượt trong tháng)`
            : undefined;

        for (const { sa, asg } of eligibleAssignments) {
          const oldDeadline = new Date(sa.effectiveDeadlineAt);
          const newDeadline = new Date(oldDeadline.getTime() + dto.extendDays * 86_400_000);
          const cid = extractObjectId(asg.courseId);
          touchedCourseIds.add(cid);

          const reqDoc = new this.extensionModel({
            studentAssignmentId: sa._id,
            studentId: student._id,
            courseId: asg.courseId,
            batchGroupId,
            targetDateVn: dto.dateVn,
            approvalMode,
            reason: trimmedReason,
            requestedDeadlineAt: newDeadline,
            ...(approvalMode === ExtensionApprovalMode.AUTO_QUOTA
              ? {
                  grantedDeadlineAt: newDeadline,
                  reviewedAt: now,
                  reviewNote: autoNote,
                }
              : {}),
            status: finalStatus,
          });
          await reqDoc.save({ session });

          if (approvalMode === ExtensionApprovalMode.AUTO_QUOTA) {
            if (!sa.originalDeadlineAt) {
              sa.originalDeadlineAt = oldDeadline;
            }
            sa.individualDeadlineAt = newDeadline;
            sa.extendedDeadlineAt = newDeadline;
            sa.effectiveDeadlineAt = newDeadline;
            await this.exams?.syncDeadlines(
              asg,
              new Map([[String(sa._id), newDeadline]]),
              session,
            );
            await sa.save({ session });
          }

          updatedAssignmentsCount += 1;
        }

        const goalWaiveDeadline = new Date(
          dayBounds.deadlineAt.getTime() + dto.extendDays * 86_400_000,
        );
        for (const goal of eligibleGoals) {
          const cid = extractObjectId(goal.courseId);
          touchedCourseIds.add(cid);

          // Omit studentAssignmentId completely so partial unique index ignores DailyGoal-only rows
          const reqDoc = new this.extensionModel({
            dailyGoalId: goal._id,
            studentId: student._id,
            courseId: goal.courseId,
            batchGroupId,
            targetDateVn: dto.dateVn,
            approvalMode,
            reason: trimmedReason,
            requestedDeadlineAt: goalWaiveDeadline,
            ...(approvalMode === ExtensionApprovalMode.AUTO_QUOTA
              ? {
                  grantedDeadlineAt: goalWaiveDeadline,
                  reviewedAt: now,
                  reviewNote: autoNote,
                }
              : {}),
            status: finalStatus,
          });
          await reqDoc.save({ session });
          waivedDailyGoalsCount += 1;
        }

        remainingAutoQuota =
          approvalMode === ExtensionApprovalMode.AUTO_QUOTA
            ? Math.max(0, maxPerMonth - (usedAutoQuotas + 1))
            : Math.max(0, maxPerMonth - usedAutoQuotas);
      });
    } finally {
      await session.endSession();
    }

    if (this.notificationsService) {
      const notifiedTeachers = new Set<string>();
      const studentDisplayName =
        (student as any).fullName ||
        (student as any).name ||
        (student as any).email ||
        'Học viên';

      for (const cid of touchedCourseIds) {
        const tId = teacherByCourseId.get(cid);
        if (!tId || notifiedTeachers.has(tId)) continue;
        notifiedTeachers.add(tId);

        const isPending =
          (finalStatus as ExtensionRequestStatus) === ExtensionRequestStatus.PENDING;
        this.notificationsService
          .create({
            userId: tId,
            type: NotificationType.EXTENSION_REVIEWED,
            title: isPending
              ? `Yêu cầu gia hạn cả ngày cần duyệt (${dto.dateVn})`
              : `Học viên tự gia hạn cả ngày ${dto.dateVn}`,
            body: isPending
              ? `${studentDisplayName} gửi yêu cầu gia hạn ngày ${dto.dateVn} (+${dto.extendDays} ngày) cho ${updatedAssignmentsCount} bài tập và ${waivedDailyGoalsCount} mục tiêu hằng ngày. Lý do: "${trimmedReason}"`
              : `${studentDisplayName} đã tự gia hạn ngày ${dto.dateVn} (+${dto.extendDays} ngày) cho ${updatedAssignmentsCount} bài tập và ${waivedDailyGoalsCount} mục tiêu hằng ngày.`,
            payload: {
              batchGroupId,
              targetDateVn: dto.dateVn,
              approvalMode,
              status: finalStatus,
              courseId: cid,
              updatedAssignmentsCount,
              waivedDailyGoalsCount,
              targetUrl: '/teacher/extensions',
            },
          })
          .catch((err) =>
            this.logger.warn(`Failed to notify teacher of full-day extension: ${err.message}`),
          );
      }
    }

    return {
      approvalMode,
      status: finalStatus,
      batchGroupId,
      updatedAssignmentsCount,
      waivedDailyGoalsCount,
      remainingAutoQuota,
    };
  }

  private async reverseGoalPenalties(
    request: ExtensionRequestDocument, actor: UserDocument, session: import('mongoose').ClientSession,
  ) {
    if (!request.targetDateVn || (!request.dailyGoalId && !request.courseId)) return;
    await lockGoalPenalties(this.studentProfileModel, request.studentId, session);
    const dailyGoalId = request.dailyGoalId ?? {
      $in: await this.dailyGoalModel!.distinct('_id', { courseId: request.courseId }).session(session),
    };
    const scope = {
      studentId: request.studentId, dailyGoalId, targetDateVn: request.targetDateVn,
    };
    const active = await this.penaltyModel.find({
      ...scope, deltaPoints: { $gt: 0 }, isReversed: { $ne: true },
    }).session(session).exec();
    for (const penalty of active) {
      if (penalty.isReversed) continue;
      const reason = 'Miễn mục tiêu ngày ' + request.targetDateVn;
      await new this.penaltyModel({
        ...scope, dailyGoalId: penalty.dailyGoalId, reason, actorId: actor._id, deltaPoints: -penalty.deltaPoints,
        reversedTransactionId: penalty._id, idempotencyKey: 'penalty:reversal:goal:' + penalty._id,
      }).save({ session });
      penalty.isReversed = true;
      penalty.reversedBy = actor._id as Types.ObjectId;
      penalty.reversedAt = new Date();
      penalty.reversalReason = reason;
      await penalty.save({ session });
      await this.decrementAndClampPenaltyCache(request.studentId, penalty.deltaPoints, session);
    }
  }

  private reviewItem(doc: any, deadline?: Date) {
    return [extractObjectId(doc._id), new Date(doc.requestedDeadlineAt).getTime(),
      deadline ? new Date(deadline).getTime() : ''].join(':');
  }

  async reviewBatch(
    batchGroupId: string,
    dto: ReviewBatchExtensionDto,
    actor: UserDocument,
  ) {
    if (!isAdminActor(actor) && !hasRole(actor, UserRole.TEACHER)) {
      throw new ForbiddenException('Students cannot review extension requests');
    }
    if (!batchGroupId || !batchGroupId.trim()) {
      throw new BadRequestException('Invalid batchGroupId');
    }

    const effectiveStatus = dto.status;
    const reviewNote = dto.reviewNote?.trim();
    const now = new Date();
    let reviewedCount = 0;
    let updatedAssignmentsCount = 0;
    let waivedDailyGoalsCount = 0;
    let studentIdStr = "";

    const session = await this.connection.startSession();
    try {
      await session.withTransaction(async () => {
        reviewedCount = 0;
        updatedAssignmentsCount = 0;
        waivedDailyGoalsCount = 0;

        const batchDocs = await this.execOptional<any[]>(
          this.extensionModel.find({ batchGroupId: batchGroupId.trim() }, null, { session }),
        );
        if (!batchDocs?.length) throw new NotFoundException('Không tìm thấy nhóm đơn');
        let scopedDocs = batchDocs;
        if (!isAdminActor(actor)) {
          const courses = await this.execOptional<any[]>(
            this.courseModel.find({ _id: { $in: batchDocs.map(d => d.courseId) } }, null, { session })
              .select('_id teacherId'),
          );
          const allowed = new Set(courses.filter(c => extractObjectId(c.teacherId) === extractObjectId(actor._id))
            .map(c => extractObjectId(c._id)));
          scopedDocs = batchDocs.filter(d => allowed.has(extractObjectId(d.courseId)));
          if (!scopedDocs.length) throw new ForbiddenException('Bạn không phụ trách các lớp này');
        }
        const pendingDocs = scopedDocs.filter(d => d.status === ExtensionRequestStatus.PENDING);
        if (!pendingDocs.length) throw new ConflictException('Extension batch has already been reviewed');
        studentIdStr = extractObjectId(pendingDocs[0].studentId);
        const expected = new Set(dto.expectedItems);
        const stale = () => new ConflictException('Nhóm đơn đã thay đổi. Hãy tải lại và kiểm tra trước khi duyệt.');
        if (!dto.expectedItems || expected.size !== pendingDocs.length) throw stale();

        for (const doc of pendingDocs) {
          const sa = doc.studentAssignmentId
            ? await this.studentAssignmentModel.findById(doc.studentAssignmentId).session(session).exec()
            : null;
          if (!expected.has(this.reviewItem(doc, sa?.effectiveDeadlineAt))) throw stale();
          const updateFields: Record<string, any> = {
            status: effectiveStatus,
            reviewedBy: actor._id as Types.ObjectId,
            reviewedAt: now,
          };
          if (reviewNote) {
            updateFields.reviewNote = reviewNote;
          }
          if (effectiveStatus === ExtensionRequestStatus.APPROVED) {
            updateFields.grantedDeadlineAt = doc.requestedDeadlineAt;
          }

          const updQuery = this.extensionModel.findOneAndUpdate(
            { _id: doc._id, status: ExtensionRequestStatus.PENDING },
            { $set: updateFields },
            { new: true, session },
          );
          const updated = await this.execOptional<any>(updQuery);
          if (!updated) throw stale();

          reviewedCount += 1;

          if (updated.studentAssignmentId) {
            if (effectiveStatus === ExtensionRequestStatus.APPROVED) {
              if (!sa) {
                throw new NotFoundException('Student assignment not found');
              }
              const asgQ = this.assignmentModel?.findById?.(sa.assignmentId);
              const boundAsg =
                asgQ && typeof (asgQ as any)?.session === 'function'
                  ? (asgQ as any).session(session)
                  : asgQ;
              const asg = boundAsg ? await this.execOptional<any>(boundAsg) : null;
              if (asg) {
                this.assertExtendable(asg, sa);
              }
              const newDeadline = new Date(updated.requestedDeadlineAt);
              if (!Number.isFinite(newDeadline.getTime()) || newDeadline.getTime() <= Date.now() ||
                  newDeadline.getTime() <= new Date(sa.effectiveDeadlineAt).getTime()) {
                throw new BadRequestException('Hạn mới phải muộn hơn hạn hiện tại');
              }
              if (!sa.originalDeadlineAt) {
                sa.originalDeadlineAt = sa.effectiveDeadlineAt;
              }
              sa.individualDeadlineAt = newDeadline;
              sa.extendedDeadlineAt = newDeadline;
              sa.effectiveDeadlineAt = newDeadline;
              if (asg) {
                await this.exams?.syncDeadlines(
                  asg,
                  new Map([[String(sa._id), newDeadline]]),
                  session,
                );
              }
              if (sa.status === StudentAssignmentStatus.OVERDUE) {
                sa.status = sa.lastSubmittedAt
                  ? StudentAssignmentStatus.SUBMITTED
                  : StudentAssignmentStatus.NOT_STARTED;
              }

              // Reverse any active overdue penalties for this studentAssignment (matching single-item review())
              if (this.penaltyModel && typeof this.penaltyModel.find === 'function') {
                const penQ = this.penaltyModel.find({
                  studentAssignmentId: sa._id,
                  deltaPoints: { $gt: 0 },
                  isReversed: { $ne: true },
                });
                const boundPen =
                  typeof (penQ as any)?.session === 'function'
                    ? (penQ as any).session(session)
                    : penQ;
                const activePenalties: any[] = (await this.execOptional<any[]>(boundPen)) || [];
                for (const activePenalty of activePenalties) {
                  const reversalReason = `Automatic penalty reversal upon approved extension request #${extractObjectId(updated._id)}`;
                  const reversal = new this.penaltyModel({
                    studentId: sa.studentId,
                    studentAssignmentId: sa._id,
                    deltaPoints: -activePenalty.deltaPoints,
                    reason: reversalReason,
                    reversedTransactionId: activePenalty._id,
                    actorId: actor._id,
                    idempotencyKey: `penalty:reversal:extension:${updated._id}:${activePenalty._id}`,
                  });
                  await reversal.save({ session });

                  activePenalty.isReversed = true;
                  activePenalty.reversedBy = actor._id as Types.ObjectId;
                  activePenalty.reversedAt = now;
                  activePenalty.reversalReason = reversalReason;
                  await activePenalty.save({ session });

                  await this.decrementAndClampPenaltyCache(
                    sa.studentId,
                    activePenalty.deltaPoints,
                    session,
                  );
                }
                if (activePenalties.length > 0) {
                  sa.penaltyAppliedAt = undefined;
                }
              }

              await sa.save({ session });
              updatedAssignmentsCount += 1;
            }
          } else if (updated.targetDateVn && effectiveStatus === ExtensionRequestStatus.APPROVED) {
            await this.reverseGoalPenalties(updated, actor, session);
            waivedDailyGoalsCount += 1;
          }
        }

        if (reviewedCount === 0) {
          throw new ConflictException('Extension batch has already been reviewed');
        }
      });
    } finally {
      await session.endSession();
    }

    if (this.notificationsService && reviewedCount > 0) {
      const isApproved = effectiveStatus === ExtensionRequestStatus.APPROVED;
      this.notificationsService
        .create({
          userId: studentIdStr,
          type: NotificationType.EXTENSION_REVIEWED,
          title: isApproved
            ? 'Yêu cầu gia hạn cả ngày đã được duyệt'
            : 'Yêu cầu gia hạn cả ngày đã bị từ chối',
          body: reviewNote
            ? `Giáo viên đã nhận xét: "${reviewNote}"`
            : isApproved
              ? 'Các mục do giáo viên vừa xét đã được duyệt. Xem chi tiết từng mục trong lịch sử.'
              : 'Các mục do giáo viên vừa xét đã bị từ chối. Xem chi tiết từng mục trong lịch sử.',
          payload: {
            batchGroupId,
            status: effectiveStatus,
            reviewNote,
            updatedAssignmentsCount,
            waivedDailyGoalsCount,
          },
          sendEmail: true,
          emailTemplateKey: 'extension-reviewed',
        })
        .catch((err) =>
          this.logger.warn(`Failed to notify student of batch extension review: ${err.message}`),
        );
    }

    return {
      batchGroupId,
      status: effectiveStatus,
      reviewedCount,
      updatedAssignmentsCount,
      waivedDailyGoalsCount,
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
        .sort({ createdAt: -1, _id: -1 })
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
        .sort({ createdAt: -1, _id: -1 })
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

    const effectiveStatus = dto.status ?? dto.decision;
    if (!effectiveStatus || ![ExtensionRequestStatus.APPROVED, ExtensionRequestStatus.REJECTED].includes(effectiveStatus) ||
        (dto.status && dto.decision && dto.status !== dto.decision)) {
      throw new BadRequestException('Cần chọn duyệt hoặc từ chối, không được gửi quyết định mâu thuẫn');
    }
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
      requestDoc.studentAssignmentId &&
      (!approvedDeadline || isNaN(new Date(approvedDeadline).getTime()) ||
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

        if (!updatedRequestDoc.studentAssignmentId) {
          if (effectiveStatus === ExtensionRequestStatus.APPROVED) {
            await this.reverseGoalPenalties(updatedRequestDoc, actor, session);
          }
          return;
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
          studentAssignment.extendedDeadlineAt = approvedDeadline;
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

          if (activePenalties.length > 0) {
            studentAssignment.penaltyAppliedAt = undefined;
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
            ...(finalRequestDoc.studentAssignmentId
              ? { studentAssignmentId: extractObjectId(finalRequestDoc.studentAssignmentId) }
              : {}),
            ...(finalRequestDoc.dailyGoalId
              ? { dailyGoalId: extractObjectId(finalRequestDoc.dailyGoalId) }
              : {}),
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
      (raw.dailyGoalId ? 'Mục tiêu hằng ngày' : 'Assignment');

    return {
      id: extractObjectId(raw._id),
      studentId: extractObjectId(raw.studentId),
      student: raw.studentId && typeof raw.studentId === 'object' ? raw.studentId : undefined,
      studentName: raw.student?.fullName || raw.studentId?.fullName || undefined,
      courseId: extractObjectId(raw.courseId),
      course: raw.courseId && typeof raw.courseId === 'object' ? raw.courseId : undefined,
      courseTitle: raw.course?.title || raw.courseId?.title || undefined,
      ...(raw.studentAssignmentId
        ? { studentAssignmentId: extractObjectId(raw.studentAssignmentId) }
        : {}),
      ...(raw.dailyGoalId ? { dailyGoalId: extractObjectId(raw.dailyGoalId) } : {}),
      ...(raw.batchGroupId ? {
        batchGroupId: raw.batchGroupId,
        reviewItem: this.reviewItem(raw, studentAssignment?.effectiveDeadlineAt),
      } : {}),
      ...(raw.targetDateVn ? { targetDateVn: raw.targetDateVn } : {}),
      approvalMode: raw.approvalMode || ExtensionApprovalMode.AUTO_QUOTA,
      assignmentTitle,
      studentAssignment:
        studentAssignment && typeof studentAssignment === 'object' ? studentAssignment : undefined,
      reason: raw.reason,
      requestedDeadlineAt: raw.requestedDeadlineAt,
      requestedDeadlineAtVn: formatVnDateTime(raw.requestedDeadlineAt),
      requestedDueAt: raw.requestedDeadlineAt ? new Date(raw.requestedDeadlineAt).toISOString() : undefined,
      currentDueAt: studentAssignment?.effectiveDeadlineAt
        ? new Date(studentAssignment.effectiveDeadlineAt).toISOString()
        : studentAssignment?.originalDeadlineAt
          ? new Date(studentAssignment.originalDeadlineAt).toISOString()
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
