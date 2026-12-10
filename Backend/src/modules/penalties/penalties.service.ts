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
  PenaltyTransaction,
  PenaltyTransactionDocument,
} from 'src/database/schemas/penalty-transaction.schema';
import {
  StudentProfile,
  StudentProfileDocument,
} from 'src/database/schemas/student-profile.schema';
import {
  StudentAssignment,
  StudentAssignmentDocument,
} from 'src/database/schemas/student-assignment.schema';
import { Assignment, AssignmentDocument } from 'src/database/schemas/assignment.schema';
import { Course, CourseDocument } from 'src/database/schemas/course.schema';
import { Enrollment, EnrollmentDocument } from 'src/database/schemas/enrollment.schema';
import { User, UserDocument } from 'src/database/schemas/user.schema';
import { EnrollmentStatus, UserRole } from 'src/database/schemas/enums';
import { ReversePenaltyDto } from './dto/reverse-penalty.dto';
import { PenaltyQueryDto } from './dto/penalty-query.dto';
import { formatVnDateTime } from 'src/common/utils/timezone.util';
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
export class PenaltiesService {
  private readonly logger = new Logger(PenaltiesService.name);

  constructor(
    @InjectModel(PenaltyTransaction.name)
    private penaltyModel: Model<PenaltyTransactionDocument>,
    @InjectModel(StudentProfile.name)
    private studentProfileModel: Model<StudentProfileDocument>,
    @InjectModel(StudentAssignment.name)
    private studentAssignmentModel: Model<StudentAssignmentDocument>,
    @InjectModel(Course.name) private courseModel: Model<CourseDocument>,
    @InjectModel(Enrollment.name) private enrollmentModel: Model<EnrollmentDocument>,
    @InjectConnection() private connection: Connection,
    @Optional() private auditService?: AuditService,
    @Optional() @InjectModel(User.name) private userModel?: Model<UserDocument>,
    @Optional()
    @InjectModel(Assignment.name)
    private assignmentModel?: Model<AssignmentDocument>,
  ) {}

  private async execOptionalQuery<T>(query: any): Promise<T> {
    if (!query) return query;
    return typeof query.exec === 'function' ? await query.exec() : await query;
  }

  private async resolveStudentAssignmentIdsForCourses(
    courseIds: Types.ObjectId[],
  ): Promise<Types.ObjectId[] | null> {
    if (
      !this.assignmentModel ||
      typeof this.assignmentModel.find !== 'function' ||
      !this.studentAssignmentModel ||
      typeof this.studentAssignmentModel.find !== 'function'
    ) {
      return null;
    }
    if (courseIds.length === 0) {
      return [];
    }
    const asgQuery = this.assignmentModel.find({ courseId: { $in: courseIds } });
    const asgSelected = typeof asgQuery?.select === 'function' ? asgQuery.select('_id') : asgQuery;
    const assignments: any[] = (await this.execOptionalQuery(asgSelected)) || [];
    if (assignments.length === 0) {
      return [];
    }
    const assignmentIds = assignments.map((a) => a._id);
    const saQuery = this.studentAssignmentModel.find({ assignmentId: { $in: assignmentIds } });
    const saSelected = typeof saQuery?.select === 'function' ? saQuery.select('_id') : saQuery;
    const saDocs: any[] = (await this.execOptionalQuery(saSelected)) || [];
    return saDocs.map((sa) => sa._id);
  }

  async getMine(student: UserDocument, query: PenaltyQueryDto) {
    if (!hasRole(student, UserRole.STUDENT)) {
      throw new ForbiddenException('Only students can view their personal penalty ledger');
    }

    const page = Math.max(1, query.page || 1);
    const limit = Math.min(100, Math.max(1, query.limit || 20));

    const [docs, total, aggResult] = await Promise.all([
      this.penaltyModel
        .find({ studentId: student._id })
        .populate([
          {
            path: 'studentAssignmentId',
            select: 'effectiveDeadlineAt assignmentId',
            populate: {
              path: 'assignmentId',
              select: 'title courseId',
              populate: { path: 'courseId', select: 'title code' },
            },
          },
          { path: 'reversedBy', select: 'fullName email' },
        ])
        .skip((page - 1) * limit)
        .limit(limit)
        .sort({ createdAt: -1 })
        .exec(),
      this.penaltyModel.countDocuments({ studentId: student._id }).exec(),
      this.penaltyModel.aggregate([
        { $match: { studentId: student._id } },
        { $group: { _id: null, totalPoints: { $sum: '$deltaPoints' } } },
      ]),
    ]);

    const totalPoints = aggResult.length > 0 ? Math.max(0, aggResult[0].totalPoints) : 0;
    const formattedDocs = docs.map((d) => this.formatTransaction(d));

    return {
      totalPoints,
      totalActivePoints: totalPoints,
      items: formattedDocs,
      records: formattedDocs,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async findAll(actor: UserDocument, query: PenaltyQueryDto) {
    const page = Math.max(1, query.page || 1);
    const limit = Math.min(100, Math.max(1, query.limit || 20));

    const filter: Record<string, any> = {};

    // Only audit primary penalty charges (+1); reversals are compensating audit records
    filter.deltaPoints = { $gt: 0 };

    if (query.status === 'active') {
      filter.isReversed = { $ne: true };
    } else if (query.status === 'reversed') {
      filter.isReversed = true;
    }

    const andConditions: Record<string, any>[] = [];

    if (isAdminActor(actor)) {
      if (query.studentId) {
        if (!Types.ObjectId.isValid(query.studentId)) {
          throw new BadRequestException('Invalid studentId');
        }
        filter.studentId = new Types.ObjectId(query.studentId);
      }
      if (query.courseId) {
        if (!Types.ObjectId.isValid(query.courseId)) {
          throw new BadRequestException('Invalid courseId');
        }
        const courseSaIds = await this.resolveStudentAssignmentIdsForCourses([
          new Types.ObjectId(query.courseId),
        ]);
        if (courseSaIds !== null) {
          filter.studentAssignmentId = { $in: courseSaIds };
        }
      }
    } else if (hasRole(actor, UserRole.TEACHER)) {
      const teacherCourses = await this.courseModel
        .find({ teacherId: actor._id })
        .select('_id')
        .exec();
      const teacherCourseIds = teacherCourses.map((c) => c._id);

      let studentIds: Types.ObjectId[];
      let targetCourseIds: Types.ObjectId[] = teacherCourseIds;
      if (query.courseId) {
        if (!Types.ObjectId.isValid(query.courseId)) {
          throw new BadRequestException('Invalid courseId');
        }
        if (!teacherCourseIds.some((id) => extractObjectId(id) === query.courseId)) {
          throw new ForbiddenException('You do not teach this course');
        }
        const targetCourseOid = new Types.ObjectId(query.courseId);
        targetCourseIds = [targetCourseOid];
        const enrollments = await this.enrollmentModel
          .find({ courseId: targetCourseOid, status: EnrollmentStatus.ACTIVE })
          .select('studentId')
          .exec();
        studentIds = enrollments.map((e) => e.studentId);
      } else {
        const enrollments = await this.enrollmentModel
          .find({ courseId: { $in: teacherCourseIds }, status: EnrollmentStatus.ACTIVE })
          .select('studentId')
          .exec();
        studentIds = enrollments.map((e) => e.studentId);
      }

      if (query.studentId) {
        if (!Types.ObjectId.isValid(query.studentId)) {
          throw new BadRequestException('Invalid studentId');
        }
        if (!studentIds.some((id) => extractObjectId(id) === query.studentId)) {
          throw new ForbiddenException("You do not have access to this student's penalties");
        }
        filter.studentId = new Types.ObjectId(query.studentId);
      } else {
        filter.studentId = { $in: studentIds };
      }

      const scopedSaIds = await this.resolveStudentAssignmentIdsForCourses(targetCourseIds);
      if (scopedSaIds !== null) {
        if (query.courseId) {
          filter.studentAssignmentId = { $in: scopedSaIds };
        } else {
          andConditions.push({
            $or: [{ studentAssignmentId: { $in: scopedSaIds } }, { actorId: actor._id }],
          });
        }
      }
    } else {
      throw new ForbiddenException('Students must view their penalty ledger via /penalties/mine');
    }

    if (query.search && query.search.trim()) {
      const term = query.search.trim();
      const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      let matchedStudentIds: Types.ObjectId[] = [];
      if (this.userModel) {
        const matchedUsers = await this.userModel
          .find({ $or: [{ fullName: regex }, { email: regex }] })
          .select('_id')
          .exec();
        matchedStudentIds = matchedUsers.map((u) => u._id as Types.ObjectId);
      }

      if (matchedStudentIds.length > 0) {
        andConditions.push({
          $or: [{ reason: regex }, { studentId: { $in: matchedStudentIds } }],
        });
      } else {
        filter.reason = regex;
      }
    }

    if (andConditions.length === 1 && !filter.$or) {
      Object.assign(filter, andConditions[0]);
    } else if (andConditions.length > 0) {
      filter.$and = andConditions;
    }

    const [docs, total] = await Promise.all([
      this.penaltyModel
        .find(filter)
        .populate([
          { path: 'studentId', select: 'name fullName email avatar' },
          {
            path: 'studentAssignmentId',
            select: 'effectiveDeadlineAt assignmentId',
            populate: {
              path: 'assignmentId',
              select: 'title courseId',
              populate: { path: 'courseId', select: 'title code' },
            },
          },
          { path: 'actorId', select: 'fullName email' },
          { path: 'reversedBy', select: 'fullName email' },
        ])
        .skip((page - 1) * limit)
        .limit(limit)
        .sort({ createdAt: -1 })
        .exec(),
      this.penaltyModel.countDocuments(filter).exec(),
    ]);

    const items = docs.map((d) => this.formatTransaction(d));

    return {
      items,
      records: items,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async reverse(transactionId: string, dto: ReversePenaltyDto, actor: UserDocument) {
    if (!isAdminActor(actor) && !hasRole(actor, UserRole.TEACHER)) {
      throw new ForbiddenException('Students cannot reverse penalties');
    }

    if (!Types.ObjectId.isValid(transactionId)) {
      throw new NotFoundException('Penalty transaction not found');
    }

    const original = await this.penaltyModel.findById(transactionId).exec();
    if (!original) {
      throw new NotFoundException('Penalty transaction not found');
    }

    if (original.deltaPoints <= 0) {
      throw new BadRequestException('Cannot reverse a transaction that is not a penalty charge (+1)');
    }

    // Non-admin teacher check (fail-closed)
    if (!isAdminActor(actor)) {
      const studentAssignment = original.studentAssignmentId
        ? await this.studentAssignmentModel
            .findById(original.studentAssignmentId)
            .populate('assignmentId', 'courseId')
            .exec()
        : null;

      const assignment: any = studentAssignment?.assignmentId;
      const course = assignment?.courseId
        ? await this.courseModel.findById(assignment.courseId).exec()
        : null;
      const isTeacher =
        Boolean(course) && extractObjectId(course?.teacherId) === extractObjectId(actor._id);
      if (!isTeacher) {
        throw new ForbiddenException('You do not teach this course');
      }
    }

    const idempotencyKey = `reverse:${original._id}`;
    let reversalDoc: PenaltyTransactionDocument;

    const session = await this.connection.startSession();
    try {
      await session.withTransaction(async () => {
        const existingQuery = this.penaltyModel.findOne({ reversedTransactionId: original._id });
        const boundExistingQuery =
          typeof (existingQuery as any)?.session === 'function'
            ? (existingQuery as any).session(session)
            : existingQuery;
        const existingReversal =
          typeof (boundExistingQuery as any)?.exec === 'function'
            ? await (boundExistingQuery as any).exec()
            : await boundExistingQuery;

        if (existingReversal) {
          throw new BadRequestException('This penalty transaction has already been reversed');
        }

        const now = new Date();
        if (typeof this.penaltyModel.findOneAndUpdate === 'function') {
          const updateQuery = this.penaltyModel.findOneAndUpdate(
            { _id: original._id, isReversed: { $ne: true } },
            {
              $set: {
                isReversed: true,
                reversedBy: actor._id,
                reversedAt: now,
                reversalReason: dto.reason,
              },
            },
            { new: true, session },
          );
          const lockedOriginal =
            typeof (updateQuery as any)?.exec === 'function'
              ? await (updateQuery as any).exec()
              : await updateQuery;
          if (!lockedOriginal) {
            throw new BadRequestException('This penalty transaction has already been reversed');
          }
        } else {
          original.isReversed = true;
          original.reversedBy = actor._id;
          original.reversedAt = now;
          original.reversalReason = dto.reason;
          await original.save({ session });
        }

        const reversalDelta = -Math.abs(original.deltaPoints);
        reversalDoc = new this.penaltyModel({
          studentId: original.studentId,
          studentAssignmentId: original.studentAssignmentId,
          deltaPoints: reversalDelta,
          reason: `[REVERSAL] ${dto.reason}`,
          idempotencyKey,
          actorId: actor._id,
          reversedTransactionId: original._id,
        });

        await reversalDoc.save({ session });

        if (
          original.studentAssignmentId &&
          this.studentAssignmentModel &&
          typeof this.studentAssignmentModel.updateOne === 'function'
        ) {
          const clearPenaltyQuery = this.studentAssignmentModel.updateOne(
            { _id: original.studentAssignmentId },
            { $unset: { penaltyAppliedAt: '' } },
            { session },
          );
          if (typeof (clearPenaltyQuery as any)?.exec === 'function') {
            await (clearPenaltyQuery as any).exec();
          } else {
            await clearPenaltyQuery;
          }
        }

        // Atomically decrement cached penalty points in profile and clamp >= 0
        if (typeof this.studentProfileModel.findOneAndUpdate === 'function') {
          const decQuery = this.studentProfileModel.findOneAndUpdate(
            { userId: original.studentId },
            { $inc: { penaltyPointsCache: reversalDelta } },
            { new: true, session },
          );
          const updatedProfile =
            typeof (decQuery as any)?.exec === 'function'
              ? await (decQuery as any).exec()
              : await decQuery;
          if (updatedProfile && updatedProfile.penaltyPointsCache < 0) {
            const clampQuery = this.studentProfileModel.findOneAndUpdate(
              { userId: original.studentId, penaltyPointsCache: { $lt: 0 } },
              { $set: { penaltyPointsCache: 0 } },
              { new: true, session },
            );
            if (typeof (clampQuery as any)?.exec === 'function') {
              await (clampQuery as any).exec();
            } else {
              await clampQuery;
            }
          }
        } else {
          const profile = await this.studentProfileModel
            .findOne({ userId: original.studentId })
            .session(session)
            .exec();
          if (profile) {
            profile.penaltyPointsCache = Math.max(
              0,
              (profile.penaltyPointsCache || 0) + reversalDelta,
            );
            await profile.save({ session });
          }
        }
      });
    } catch (err: any) {
      if (err?.code === 11000) {
        throw new ConflictException('Penalty transaction has already been reversed');
      }
      throw err;
    } finally {
      await session.endSession();
    }

    if (this.auditService) {
      this.auditService
        .log({
          action: 'PENALTY_REVERSED',
          entityType: 'PenaltyTransaction',
          entityId: original._id,
          actorId: actor._id,
          metadata: {
            reason: dto.reason,
            originalPenaltyId: original._id.toString(),
            studentId: original.studentId.toString(),
          },
        })
        .catch((err) => this.logger.warn(`Failed to audit penalty reversal: ${err.message}`));
    }

    return this.formatTransaction(reversalDoc!);
  }

  formatTransaction(doc: PenaltyTransactionDocument) {
    const raw = typeof doc.toObject === 'function' ? doc.toObject() : doc;

    const studentObj: any =
      raw.studentId && typeof raw.studentId === 'object' ? raw.studentId : null;
    const studentAssignmentObj: any =
      raw.studentAssignmentId && typeof raw.studentAssignmentId === 'object'
        ? raw.studentAssignmentId
        : null;
    const assignmentObj: any =
      studentAssignmentObj?.assignmentId && typeof studentAssignmentObj.assignmentId === 'object'
        ? studentAssignmentObj.assignmentId
        : null;
    const courseObj: any =
      assignmentObj?.courseId && typeof assignmentObj.courseId === 'object'
        ? assignmentObj.courseId
        : null;
    const actorObj: any = raw.actorId && typeof raw.actorId === 'object' ? raw.actorId : null;
    const reversedByObj: any =
      raw.reversedBy && typeof raw.reversedBy === 'object' ? raw.reversedBy : null;

    const studentName = studentObj?.fullName || studentObj?.name || studentObj?.email;
    const assignmentTitle = assignmentObj?.title || 'Bài tập';
    const courseTitle = courseObj
      ? `${courseObj.code ? courseObj.code + ' — ' : ''}${courseObj.title || ''}`
      : undefined;

    const isReversed = Boolean(
      raw.isReversed || raw.deltaPoints < 0 || raw.reversedTransactionId,
    );
    const reversedByName =
      reversedByObj?.fullName ||
      reversedByObj?.name ||
      reversedByObj?.email ||
      (raw.deltaPoints < 0 && actorObj ? (actorObj.fullName || actorObj.email) : undefined) ||
      (isReversed ? 'Quản trị viên' : undefined);

    const reversalReason =
      raw.reversalReason ||
      (typeof raw.reason === 'string' && raw.reason.startsWith('[REVERSAL] ')
        ? raw.reason.replace('[REVERSAL] ', '')
        : undefined);

    const occurredAt = raw.createdAt
      ? new Date(raw.createdAt).toISOString()
      : new Date().toISOString();

    const reversedAt = raw.reversedAt
      ? new Date(raw.reversedAt).toISOString()
      : isReversed && raw.updatedAt
        ? new Date(raw.updatedAt).toISOString()
        : undefined;

    return {
      id: extractObjectId(raw._id),
      studentId: extractObjectId(raw.studentId),
      studentName,
      student: studentObj || undefined,
      studentAssignmentId: extractObjectId(raw.studentAssignmentId),
      studentAssignment: studentAssignmentObj || undefined,
      assignmentId: assignmentObj ? extractObjectId(assignmentObj._id) : extractObjectId(raw.studentAssignmentId),
      assignmentTitle,
      courseTitle,
      deltaPoints: raw.deltaPoints,
      points: Math.abs(raw.deltaPoints ?? 1),
      reason:
        typeof raw.reason === 'string' &&
        (raw.reason.startsWith('Assignment overdue beyond effective deadline') ||
          raw.reason.toLowerCase().includes('overdue'))
          ? 'Trễ deadline'
          : raw.reason,
      occurredAt,
      reversed: isReversed,
      isReversed,
      reversedAt,
      reversedBy: isReversed ? reversedByName : undefined,
      reversalReason,
      idempotencyKey: raw.idempotencyKey,
      actorId: raw.actorId ? extractObjectId(raw.actorId) : undefined,
      actor: actorObj || undefined,
      reversedTransactionId: raw.reversedTransactionId
        ? extractObjectId(raw.reversedTransactionId)
        : undefined,
      createdAt: raw.createdAt,
      createdAtVn: raw.createdAt ? formatVnDateTime(raw.createdAt) : undefined,
      updatedAt: raw.updatedAt,
    };
  }
}

