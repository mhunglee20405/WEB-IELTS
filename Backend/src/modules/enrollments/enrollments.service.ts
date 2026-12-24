import { ExamAttempt } from 'src/database/schemas/exam-attempt.schema';
import {
  Injectable,
  ConflictException,
  NotFoundException,
  ForbiddenException,
  UnprocessableEntityException,
  Optional,
  Logger,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Course, CourseDocument } from 'src/database/schemas/course.schema';
import { Enrollment, EnrollmentDocument } from 'src/database/schemas/enrollment.schema';
import { User, UserDocument } from 'src/database/schemas/user.schema';
import { Assignment, AssignmentDocument } from 'src/database/schemas/assignment.schema';
import {
  StudentAssignment,
  StudentAssignmentDocument,
} from 'src/database/schemas/student-assignment.schema';
import {
  AssignmentStatus,
  CourseStatus,
  CourseType,
  AttemptStatus,
  EnrollmentStatus,
  NotificationType,
  StudentAssignmentStatus,
  UserRole,
  UserStatus,
} from 'src/database/schemas/enums';
import { NotificationsService } from 'src/modules/notifications/notifications.service';
import { AuditService } from 'src/modules/audit/audit.service';
import { hasRole, isAdminActor } from 'src/common/utils/role.util';

@Injectable()
export class EnrollmentsService {
  private readonly logger = new Logger(EnrollmentsService.name);

  constructor(
    @InjectModel(Enrollment.name) private enrollmentModel: Model<EnrollmentDocument>,
    @InjectModel(Course.name) private courseModel: Model<CourseDocument>,
    @InjectModel(User.name) private userModel: Model<UserDocument>,
    @Optional() private notificationsService?: NotificationsService,
    @Optional() private auditService?: AuditService,
    @Optional()
    @InjectModel(Assignment.name)
    private assignmentModel?: Model<AssignmentDocument>,
    @Optional()
    @InjectModel(StudentAssignment.name)
    private studentAssignmentModel?: Model<StudentAssignmentDocument>,
    @Optional() @InjectModel(ExamAttempt.name) private attempts?: Model<ExamAttempt>,
  ) {}

  /**
   * Enroll a student into a course.
   * - Admin: can enroll any active student into any non-archived course.
   * - Teacher: can only enroll into courses they teach.
   * - Prevents duplicate active enrollment (unique compound index + atomic transition).
   * - Enforces ONE_TO_ONE courses having at most one active student (partial unique index + pre-check).
   * - Maintains enrollment history on rejoin.
   */
  async enroll(
    courseId: string,
    studentId: string,
    actor: UserDocument,
  ): Promise<EnrollmentDocument> {
    if (!Types.ObjectId.isValid(courseId)) throw new NotFoundException('Course not found');
    if (!Types.ObjectId.isValid(studentId)) throw new NotFoundException('Student not found');

    const courseObjectId = new Types.ObjectId(courseId);
    const studentObjectId = new Types.ObjectId(studentId);

    const [course, student] = await Promise.all([
      this.courseModel.findById(courseObjectId).exec(),
      this.userModel
        .findOne({
          _id: studentObjectId,
          $or: [{ role: UserRole.STUDENT }, { roles: UserRole.STUDENT }],
          status: UserStatus.ACTIVE,
        })
        .exec(),
    ]);

    if (!course) throw new NotFoundException('Course not found');

    // Non-admin ownership check (Authorization must precede domain state validation)
    if (!isAdminActor(actor)) {
      if (
        !hasRole(actor, UserRole.TEACHER) ||
        (course.teacherId as Types.ObjectId).toHexString() !==
          (actor._id as Types.ObjectId).toHexString()
      ) {
        throw new ForbiddenException('You can only enroll students into your own courses');
      }
    }

    if (course.status === CourseStatus.PENDING_APPROVAL) {
      throw new UnprocessableEntityException('Lớp đang chờ duyệt, chưa thể ghi danh học viên.');
    }
    if (course.status === CourseStatus.ARCHIVED) {
      throw new UnprocessableEntityException('Cannot enroll students into an archived course');
    }
    if (!student) {
      throw new UnprocessableEntityException('Student not found or is not an active student');
    }

    const isOneToOne = course.type === CourseType.ONE_TO_ONE;

    // ONE_TO_ONE capacity check before write
    if (isOneToOne) {
      const activeCount = await this.enrollmentModel
        .countDocuments({
          courseId: courseObjectId,
          status: EnrollmentStatus.ACTIVE,
        })
        .exec();
      if (activeCount >= 1) {
        throw new ConflictException('ONE_TO_ONE course already has an active student');
      }
    }

    const now = new Date();
    const historyEntry = {
      status: EnrollmentStatus.ACTIVE,
      changedAt: now,
      actorId: actor._id as Types.ObjectId,
    };

    const existing = await this.enrollmentModel
      .findOne({
        courseId: courseObjectId,
        studentId: studentObjectId,
      })
      .exec();

    try {
      if (existing) {
        if (existing.status === EnrollmentStatus.ACTIVE) {
          throw new ConflictException('Student is already enrolled in this course');
        }

        // Atomic reactivation so concurrent rejoin requests cannot double-activate
        const reactivated = await this.enrollmentModel
          .findOneAndUpdate(
            {
              _id: existing._id,
              status: { $ne: EnrollmentStatus.ACTIVE },
            },
            {
              $set: {
                status: EnrollmentStatus.ACTIVE,
                joinedAt: now,
                ...(isOneToOne ? { isOneToOneActive: true } : {}),
              },
              $unset: { leftAt: '' },
              $push: { history: historyEntry },
            },
            { new: true },
          )
          .exec();

        if (!reactivated) {
          throw new ConflictException('Student is already enrolled in this course');
        }

        await this.backfillStudentAssignmentsOnEnroll(courseObjectId, studentObjectId, now);
        this.dispatchEnrollmentEvents(course, studentId, reactivated._id, actor);
        return reactivated;
      }

      const enrollment = new this.enrollmentModel({
        courseId: courseObjectId,
        studentId: studentObjectId,
        status: EnrollmentStatus.ACTIVE,
        joinedAt: now,
        ...(isOneToOne ? { isOneToOneActive: true } : {}),
        history: [historyEntry],
      });

      const saved = await enrollment.save();
      await this.backfillStudentAssignmentsOnEnroll(courseObjectId, studentObjectId, now);
      this.dispatchEnrollmentEvents(course, studentId, saved._id, actor);
      return saved;
    } catch (error: unknown) {
      if (this.isMongoDuplicateKeyError(error)) {
        const msg = (error as { message?: string }).message || '';
        if (msg.includes('unique_active_one_to_one_course') || msg.includes('isOneToOneActive')) {
          throw new ConflictException('ONE_TO_ONE course already has an active student');
        }
        throw new ConflictException('Student is already enrolled in this course');
      }
      throw error;
    }
  }

  /**
   * Drop (remove) a student from a course.
   * Atomically updates status to DROPPED, sets leftAt, unsets isOneToOneActive, and records history.
   * Never hard-deletes.
   */
  async drop(
    courseId: string,
    studentId: string,
    actor: UserDocument,
  ): Promise<{ message: string; enrollment: EnrollmentDocument }> {
    if (!Types.ObjectId.isValid(courseId)) throw new NotFoundException('Course not found');
    if (!Types.ObjectId.isValid(studentId)) throw new NotFoundException('Student not found');

    const course = await this.courseModel.findById(courseId).exec();
    if (!course) throw new NotFoundException('Course not found');

    // Non-admin ownership check
    if (!isAdminActor(actor)) {
      if (
        !hasRole(actor, UserRole.TEACHER) ||
        (course.teacherId as Types.ObjectId).toHexString() !==
          (actor._id as Types.ObjectId).toHexString()
      ) {
        throw new ForbiddenException('You can only manage students in your own courses');
      }
    }

    const classId = new Types.ObjectId(courseId);
    const memberId = new Types.ObjectId(studentId);
    return this.enrollmentModel.db.transaction(async session => {
      const now = new Date();
      const updated = await this.enrollmentModel.findOneAndUpdate(
        { courseId: classId, studentId: memberId, status: EnrollmentStatus.ACTIVE },
        {
          $set: { status: EnrollmentStatus.DROPPED, leftAt: now },
          $unset: { isOneToOneActive: '' },
          $push: { history: { status: EnrollmentStatus.DROPPED, changedAt: now, actorId: actor._id } },
        },
        { new: true, session },
      ).exec();

      if (!updated) {
        throw new NotFoundException('Active enrollment not found for this student in this course');
      }

      if (this.assignmentModel && this.studentAssignmentModel) {
        const assignments = await this.assignmentModel.find({ courseId: classId }).select('_id').session(session).exec();
        const scope = { studentId: memberId, assignmentId: { $in: assignments.map(a => a._id) } };
        await this.attempts?.updateMany(
          { ...scope, status: AttemptStatus.IN_PROGRESS },
          { $set: { status: AttemptStatus.EXPIRED } },
          { session },
        );
        await this.studentAssignmentModel.updateMany(
          {
            ...scope,
            status: { $in: [
              StudentAssignmentStatus.NOT_STARTED,
              StudentAssignmentStatus.IN_PROGRESS,
              StudentAssignmentStatus.SUBMITTED,
            ] },
          },
          { $set: { status: StudentAssignmentStatus.EXCUSED, excusedByDrop: true } },
          { session },
        ).exec();
      }
      return { message: 'Student removed from course', enrollment: updated };
    });
  }

  async findByStudent(
    studentId: string,
    page: number,
    limit: number,
  ): Promise<{ items: EnrollmentDocument[]; total: number; page: number; limit: number }> {
    const filter = { studentId: new Types.ObjectId(studentId), status: EnrollmentStatus.ACTIVE };

    const [items, total] = await Promise.all([
      this.enrollmentModel
        .find(filter)
        .populate({ path: 'courseId', populate: { path: 'teacherId', select: 'fullName email' } })
        .skip((page - 1) * limit)
        .limit(limit)
        .sort({ joinedAt: -1 })
        .exec(),
      this.enrollmentModel.countDocuments(filter).exec(),
    ]);

    return { items, total, page, limit };
  }

  private async backfillStudentAssignmentsOnEnroll(
    courseObjectId: Types.ObjectId,
    studentObjectId: Types.ObjectId,
    joinedAt: Date,
  ): Promise<void> {
    if (!this.assignmentModel || !this.studentAssignmentModel) {
      return;
    }

    try {
      const asgQuery = this.assignmentModel.find({
        courseId: courseObjectId,
        deadlineAt: { $gt: joinedAt },
        status: {
          $in: [
            AssignmentStatus.PUBLISHED,
            AssignmentStatus.SCHEDULED,
            AssignmentStatus.AVAILABLE,
          ],
        },
      });
      const selAsgQuery =
        typeof (asgQuery as any)?.select === 'function'
          ? (asgQuery as any).select('_id deadlineAt')
          : asgQuery;
      const activeAssignments: any[] =
        typeof (selAsgQuery as any)?.exec === 'function'
          ? await (selAsgQuery as any).exec()
          : await selAsgQuery;

      if (!Array.isArray(activeAssignments) || activeAssignments.length === 0) {
        return;
      }

      const assignmentIds = activeAssignments.map((a) => a._id);
      const saQuery = this.studentAssignmentModel.find({
        studentId: studentObjectId,
        assignmentId: { $in: assignmentIds },
      });
      const selSaQuery =
        typeof (saQuery as any)?.select === 'function'
          ? (saQuery as any).select('assignmentId status')
          : saQuery;
      const existingSAs: any[] =
        typeof (selSaQuery as any)?.exec === 'function'
          ? await (selSaQuery as any).exec()
          : await selSaQuery;

      const existingSet = new Set<string>();
      const excusedAssignmentIds: Types.ObjectId[] = [];
      for (const sa of existingSAs || []) {
        if (sa?.assignmentId) {
          existingSet.add(String(sa.assignmentId));
          if (sa.status === StudentAssignmentStatus.EXCUSED) {
            excusedAssignmentIds.push(sa.assignmentId);
          }
        }
      }

      if (
        excusedAssignmentIds.length > 0 &&
        typeof this.studentAssignmentModel.updateMany === 'function'
      ) {
        const reactivateQuery = this.studentAssignmentModel.updateMany(
          {
            studentId: studentObjectId,
            assignmentId: { $in: excusedAssignmentIds },
            status: StudentAssignmentStatus.EXCUSED,
            excusedByDrop: true,
          },
          [
            { $set: { status: { $cond: [
              { $or: ['$lastSubmittedAt', { $gt: ['$attemptsCount', 0] }] },
              StudentAssignmentStatus.SUBMITTED, StudentAssignmentStatus.NOT_STARTED,
            ] } } },
            { $unset: 'excusedByDrop' },
          ],
        );
        if (typeof (reactivateQuery as any)?.exec === 'function') {
          await (reactivateQuery as any).exec();
        } else {
          await reactivateQuery;
        }
      }

      const missing = activeAssignments.filter((a) => !existingSet.has(String(a._id)));
      if (missing.length > 0 && typeof this.studentAssignmentModel.insertMany === 'function') {
        const toInsert = missing.map((a) => ({
          assignmentId: a._id,
          studentId: studentObjectId,
          originalDeadlineAt: a.deadlineAt,
          effectiveDeadlineAt: a.deadlineAt,
          status: StudentAssignmentStatus.NOT_STARTED,
        }));
        try {
          await this.studentAssignmentModel.insertMany(toInsert, { ordered: false });
        } catch (err: any) {
          if (!this.isMongoDuplicateKeyError(err)) {
            throw err;
          }
        }
      }
    } catch (err: any) {
      this.logger.warn(
        `Failed to backfill StudentAssignments on enroll for student ${studentObjectId.toHexString()} in course ${courseObjectId.toHexString()}: ${err?.message || err}`,
      );
    }
  }

  private isMongoDuplicateKeyError(error: unknown): boolean {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: number }).code === 11000
    );
  }

  private dispatchEnrollmentEvents(
    course: CourseDocument,
    studentId: string,
    enrollmentId: Types.ObjectId,
    actor: UserDocument,
  ) {
    if (this.notificationsService) {
      this.notificationsService
        .create({
          userId: studentId,
          type: NotificationType.COURSE_ENROLLED,
          title: `Ghi danh khóa học: ${course.title}`,
          body: `Bạn đã được thêm vào khóa học ${course.title} (${course.code}).`,
          payload: {
            courseId: course._id.toString(),
            code: course.code,
            title: course.title,
          },
          sendEmail: true,
          emailTemplateKey: 'course-enrolled',
        })
        .catch((err) => this.logger.warn(`Failed to notify enrollment: ${err.message}`));
    }

    if (this.auditService) {
      this.auditService
        .log({
          action: 'STUDENT_ENROLLED',
          entityType: 'Enrollment',
          entityId: enrollmentId,
          actorId: actor._id,
          metadata: {
            courseId: course._id.toString(),
            studentId,
          },
        })
        .catch((err) => this.logger.warn(`Failed to audit enrollment: ${err.message}`));
    }
  }
}
