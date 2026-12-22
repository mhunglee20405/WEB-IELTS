import { NotificationsService } from 'src/modules/notifications/notifications.service';
import { NotificationType } from 'src/database/schemas/enums';
import { enrolledDuring } from 'src/common/utils/enrollment-window';
import { canAttemptAssignment } from 'src/common/utils/assignment-window';
import { DailyGoal, DailyGoalDocument } from 'src/database/schemas/daily-goal.schema';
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
import { Lesson, LessonDocument } from 'src/database/schemas/lesson.schema';
import { User, UserDocument } from 'src/database/schemas/user.schema';
import { CourseStatus, EnrollmentStatus, LessonStatus, UserRole } from 'src/database/schemas/enums';
import { ReversePenaltyDto } from './dto/reverse-penalty.dto';
import { PenaltyQueryDto } from './dto/penalty-query.dto';
import { createVnMonthBounds, formatVnDateTime } from 'src/common/utils/timezone.util';
import { hasRole, isAdminActor } from 'src/common/utils/role.util';
import { AuditService } from 'src/modules/audit/audit.service';

export interface CourseAttendanceSession {
  lessonId: string;
  title: string;
  dateVn: string;
  state: 'PRESENT' | 'ABSENT' | 'CANCELLED';
}

export interface CourseAttendanceSummary {
  courseId: string;
  courseTitle: string;
  attendedCount: number;
  completedLessonsCount: number;
  absentCount: number;
  cancelledCount: number;
  recentSessions: CourseAttendanceSession[];
}

export interface StudentPenaltyAndAttendanceSummary {
  month: string;
  activeMonthPoints: number;
  monthlyRecordedCount: number;
  monthlyReversedCount: number;
  nextResetDateVn: string;
  transactions: ReturnType<PenaltiesService['formatTransaction']>[];
  courseAttendance: CourseAttendanceSummary[];
}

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
    @Optional()
    @InjectModel(Lesson.name)
    private lessonModel?: Model<LessonDocument>,
    @Optional() @InjectModel(DailyGoal.name) private goalModel?: Model<DailyGoalDocument>,
    @Optional() private notifications?: NotificationsService,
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

  private async courseScope(courseIds: Types.ObjectId[], assignments: Types.ObjectId[]) {
    const assignmentScope = { studentAssignmentId: { $in: assignments } };
    if (!this.goalModel) return [assignmentScope];
    const goals = await this.goalModel.find({ courseId: { $in: courseIds } }).distinct('_id').exec();
    return [assignmentScope, { dailyGoalId: { $in: goals } }];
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
          { path: 'dailyGoalId', select: 'title courseId', populate: { path: 'courseId', select: 'title code' } },
          {
            path: 'studentAssignmentId',
            select: 'effectiveDeadlineAt assignmentId attemptsCount status',
            populate: {
              path: 'assignmentId',
              select: 'title courseId openAt status maxAttempts allowRetake',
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

  async getStudentMonthlySummary(
    student: UserDocument,
    monthParam?: string,
  ): Promise<StudentPenaltyAndAttendanceSummary> {
    if (!hasRole(student, UserRole.STUDENT)) {
      throw new ForbiddenException('Only students can view their monthly penalty summary');
    }

    const now = new Date();
    const month = monthParam?.trim() || formatVnDateTime(now).slice(0, 7);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      throw new BadRequestException('month must be formatted as YYYY-MM');
    }

    const [yearNum, monthNum] = month.split('-').map(Number);
    const { startOfMonth, endOfMonth } = createVnMonthBounds(`${month}-01T00:00:00+07:00`);
    const nextYear = monthNum === 12 ? yearNum + 1 : yearNum;
    const nextMonth = monthNum === 12 ? 1 : monthNum + 1;
    const nextResetDateVn = `01/${String(nextMonth).padStart(2, '0')}/${nextYear}`;

    const rawPenaltyQuery = this.penaltyModel
      .find({
        studentId: student._id,
        deltaPoints: { $gt: 0 },
        createdAt: { $gte: startOfMonth, $lte: endOfMonth },
      })
      .populate([
        { path: 'dailyGoalId', select: 'title courseId', populate: { path: 'courseId', select: 'title code' } },
        {
          path: 'studentAssignmentId',
          select: 'effectiveDeadlineAt assignmentId attemptsCount status',
          populate: {
            path: 'assignmentId',
            select: 'title courseId openAt status maxAttempts allowRetake',
            populate: { path: 'courseId', select: 'title code' },
          },
        },
        { path: 'actorId', select: 'fullName email' },
        { path: 'reversedBy', select: 'fullName email' },
      ]);
    const sortedPenaltyQuery =
      typeof (rawPenaltyQuery as any)?.sort === 'function'
        ? (rawPenaltyQuery as any).sort({ createdAt: -1 })
        : rawPenaltyQuery;
    const rawDocs: PenaltyTransactionDocument[] =
      (await this.execOptionalQuery(sortedPenaltyQuery)) || [];

    const startMs = startOfMonth.getTime();
    const endMs = endOfMonth.getTime();
    const primaryDocs = rawDocs.filter((doc: any) => {
      const pts = Number(doc?.deltaPoints ?? 0);
      if (pts <= 0) return false;
      const createdAtVal = doc?.createdAt;
      if (!createdAtVal) return false;
      const createdMs =
        createdAtVal instanceof Date ? createdAtVal.getTime() : Date.parse(String(createdAtVal));
      return Number.isFinite(createdMs) && createdMs >= startMs && createdMs <= endMs;
    });

    const transactions = primaryDocs.map((doc) => this.formatTransaction(doc));
    const monthlyRecordedCount = transactions.length;
    const monthlyReversedCount = transactions.filter((t) => t.reversed).length;
    const activeMonthPoints = transactions
      .filter((t) => !t.reversed)
      .reduce((sum, t) => sum + Math.max(0, Number(t.deltaPoints ?? t.points ?? 0)), 0);

    const studentIdStr = extractObjectId(student._id);
    const courseAttendance: CourseAttendanceSummary[] = [];

    const enrollmentQuery = this.enrollmentModel.find({
      studentId: student._id,
      status: { $in: [EnrollmentStatus.ACTIVE, EnrollmentStatus.COMPLETED] },
    });
    const enrollmentSelected =
      typeof (enrollmentQuery as any)?.select === 'function'
        ? (enrollmentQuery as any).select('courseId status history joinedAt leftAt createdAt')
        : enrollmentQuery;
    const enrollments: any[] = (await this.execOptionalQuery(enrollmentSelected.lean?.() ?? enrollmentSelected)) || [];

    const memberships = new Map(enrollments.map(e => [extractObjectId(e.courseId), e]));
    const courseIdMap = new Map<string, Types.ObjectId>();
    for (const enr of enrollments) {
      const cid = enr?.courseId ? extractObjectId(enr.courseId) : '';
      if (cid && Types.ObjectId.isValid(cid)) {
        courseIdMap.set(cid, new Types.ObjectId(cid));
      }
    }
    const courseIds = Array.from(courseIdMap.values());

    if (courseIds.length > 0) {
      const courseQuery = this.courseModel.find({
        _id: { $in: courseIds },
        status: { $ne: CourseStatus.DRAFT },
      });
      const courseSelected =
        typeof (courseQuery as any)?.select === 'function'
          ? (courseQuery as any).select('_id title code status')
          : courseQuery;
      const courseDocs: any[] = (await this.execOptionalQuery(courseSelected)) || [];

      const lessonsByCourse = new Map<string, any[]>();
      if (this.lessonModel && typeof this.lessonModel.find === 'function') {
        const lessonQuery = this.lessonModel.find({
          courseId: { $in: courseDocs.map((c) => c._id) },
          deletedAt: null,
        });
        const lessonSelected =
          typeof (lessonQuery as any)?.select === 'function'
            ? (lessonQuery as any).select('_id courseId title startAt endAt status absentStudentIds deletedAt')
            : lessonQuery;
        const lessonSorted =
          typeof (lessonSelected as any)?.sort === 'function'
            ? (lessonSelected as any).sort({ startAt: -1 })
            : lessonSelected;
        const lessonDocs: any[] = (await this.execOptionalQuery(lessonSorted)) || [];

        const nowMs = now.getTime();
        for (const lesson of lessonDocs) {
          if (lesson?.deletedAt) continue;
          const cid = lesson?.courseId ? extractObjectId(lesson.courseId) : '';
          if (!cid || !enrolledDuring(memberships.get(cid), new Date(lesson.startAt))) continue;
          const endMsVal =
            lesson?.endAt instanceof Date
              ? lesson.endAt.getTime()
              : lesson?.endAt
                ? Date.parse(String(lesson.endAt))
                : NaN;
          const isEligible =
            lesson?.status === LessonStatus.CANCELLED ||
            lesson?.status === LessonStatus.COMPLETED ||
            (Number.isFinite(endMsVal) && endMsVal <= nowMs);
          if (!isEligible) continue;
          const list = lessonsByCourse.get(cid) ?? [];
          list.push(lesson);
          lessonsByCourse.set(cid, list);
        }
      }

      for (const course of courseDocs) {
        const cid = extractObjectId(course._id);
        const courseTitle = String(course.title || course.code || '');
        const lessons = (lessonsByCourse.get(cid) ?? []).sort((a, b) => {
          const aMs = a?.startAt instanceof Date ? a.startAt.getTime() : Date.parse(String(a?.startAt ?? ''));
          const bMs = b?.startAt instanceof Date ? b.startAt.getTime() : Date.parse(String(b?.startAt ?? ''));
          return (Number.isFinite(bMs) ? bMs : 0) - (Number.isFinite(aMs) ? aMs : 0);
        });

        let attendedCount = 0;
        let completedLessonsCount = 0;
        let absentCount = 0;
        let cancelledCount = 0;
        const recentSessions: CourseAttendanceSession[] = [];

        for (const lesson of lessons) {
          const lid = extractObjectId(lesson._id);
          const dateVn = lesson?.startAt ? formatVnDateTime(lesson.startAt).slice(0, 10) : '';
          let state: CourseAttendanceSession['state'];

          if (lesson?.status === LessonStatus.CANCELLED) {
            cancelledCount += 1;
            state = 'CANCELLED';
          } else {
            completedLessonsCount += 1;
            const absentIds = new Set<string>(
              ((lesson as { absentStudentIds?: unknown[] }).absentStudentIds ?? [])
                .filter(Boolean)
                .map(extractObjectId),
            );
            if (absentIds.has(studentIdStr)) {
              absentCount += 1;
              state = 'ABSENT';
            } else {
              attendedCount += 1;
              state = 'PRESENT';
            }
          }

          if (recentSessions.length < 10) {
            recentSessions.push({
              lessonId: lid,
              title: String(lesson?.title ?? 'Buổi học'),
              dateVn,
              state,
            });
          }
        }

        courseAttendance.push({
          courseId: cid,
          courseTitle,
          attendedCount,
          completedLessonsCount,
          absentCount,
          cancelledCount,
          recentSessions,
        });
      }
    }

    return {
      month,
      activeMonthPoints,
      monthlyRecordedCount,
      monthlyReversedCount,
      nextResetDateVn,
      transactions,
      courseAttendance,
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
          const scope = await this.courseScope([new Types.ObjectId(query.courseId)], courseSaIds);
          if (scope.length === 1) Object.assign(filter, scope[0]);
          else andConditions.push({ $or: scope });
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
          const scope = await this.courseScope(targetCourseIds, scopedSaIds);
          if (scope.length === 1) Object.assign(filter, scope[0]);
          else andConditions.push({ $or: scope });
        } else {
          andConditions.push({
            $or: [...await this.courseScope(targetCourseIds, scopedSaIds), { actorId: actor._id }],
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
          { path: 'dailyGoalId', select: 'title courseId', populate: { path: 'courseId', select: 'title code' } },
          { path: 'studentId', select: 'name fullName email avatar' },
          {
            path: 'studentAssignmentId',
            select: 'effectiveDeadlineAt assignmentId attemptsCount status',
            populate: {
              path: 'assignmentId',
              select: 'title courseId openAt status maxAttempts allowRetake',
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
      const goal = original.dailyGoalId ? await this.goalModel?.findById(original.dailyGoalId).exec() : null;
      const courseId = assignment?.courseId ?? goal?.courseId;
      const course = courseId
        ? await this.courseModel.findById(courseId).exec()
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
          dailyGoalId: original.dailyGoalId,
          targetDateVn: original.targetDateVn,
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

    await this.notifications?.create({
      userId: extractObjectId(original.studentId),
      type: NotificationType.OTHER,
      title: 'Đã hoàn tác điểm phạt',
      body: 'Lý do: ' + dto.reason.trim(),
      payload: { penaltyId: extractObjectId(original._id), href: '/student/penalties' },
      idempotencyKey: 'penalty-reversed:' + extractObjectId(original._id),
    }).catch(err => this.logger.warn('Cannot notify penalty reversal: ' + err.message));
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
    const goal: any = raw.dailyGoalId;
    const courseObj = assignmentObj?.courseId ?? goal?.courseId;
    const actorObj: any = raw.actorId && typeof raw.actorId === 'object' ? raw.actorId : null;
    const reversedByObj: any =
      raw.reversedBy && typeof raw.reversedBy === 'object' ? raw.reversedBy : null;

    const studentName = studentObj?.fullName || studentObj?.name || studentObj?.email;
    const assignmentTitle = assignmentObj?.title || goal?.title || (goal ? 'Mục tiêu hằng ngày' : 'Bài tập');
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
      dailyGoalId: goal ? extractObjectId(goal) : undefined,
      targetDateVn: raw.targetDateVn,
      canAttempt: Boolean(assignmentObj?.status && canAttemptAssignment(
        assignmentObj, studentAssignmentObj.status, studentAssignmentObj.attemptsCount ?? 0,
        studentAssignmentObj.effectiveDeadlineAt, Date.now(),
      )),
      studentAssignmentId: raw.studentAssignmentId ? extractObjectId(raw.studentAssignmentId) : '',
      studentAssignment: studentAssignmentObj || undefined,
      assignmentId: assignmentObj
        ? extractObjectId(assignmentObj._id)
        : raw.studentAssignmentId
          ? extractObjectId(raw.studentAssignmentId)
          : '',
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
      reversedByName: isReversed ? reversedByName : undefined,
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

