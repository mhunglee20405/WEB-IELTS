import { lockGoalPenalties } from 'src/common/utils/goal-penalty-lock';
import { enrolledDuring } from 'src/common/utils/enrollment-window';
import { availableGoals } from '../daily-goals/goal-content';
import { DictationExercise, DictationExerciseDocument } from 'src/database/schemas/dictation-exercise.schema';
import { ExamTest, ExamTestDocument } from 'src/database/schemas/exam-test.schema';
import { Enrollment } from 'src/database/schemas/enrollment.schema';
import { DailyGoal, DailyGoalDocument } from 'src/database/schemas/daily-goal.schema';
import {
  DictationProgress,
  DictationProgressDocument,
} from 'src/database/schemas/dictation-progress.schema';
import {
  TranslationSubmission,
  TranslationSubmissionDocument,
} from 'src/database/schemas/translation-submission.schema';
import {
  ExtensionRequest,
  ExtensionRequestDocument,
} from 'src/database/schemas/extension-request.schema';
import { ExamAttemptsService } from '../exam-attempts/exam-attempts.service';
import {
  goalTarget,
  countCompletedDictationSentencesOnDate,
  countCompletedRetranslationParagraphsOnDate,
} from '../daily-goals/daily-goals.service';
import { shiftVnDate } from '../study-sessions/study-sessions.service';
import { courseStatusFilter, effectiveCourseStatus } from 'src/common/utils/course-status';
import { OPENABLE_STATUSES } from 'src/common/utils/assignment-window';
import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  Optional,
  Logger,
} from '@nestjs/common';
import { InjectModel, InjectConnection } from '@nestjs/mongoose';
import { Model, Connection, Types } from 'mongoose';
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
import { UserDocument } from 'src/database/schemas/user.schema';
import {
  CourseStatus,
  DailyGoalStatus,
  DailyGoalType,
  EnrollmentStatus,
  ExtensionRequestStatus,
  NotificationType,
  StudentAssignmentStatus,
  UserRole,
} from 'src/database/schemas/enums';
import { getRuntimeAcademicSettings } from 'src/common/constants';
import { createVnDailyBounds, formatVnDateTime } from 'src/common/utils/timezone.util';
import { hasRole, isAdminActor } from 'src/common/utils/role.util';
import { ProcessOverdueDto } from './dto/process-overdue.dto';
import { NotificationsService } from 'src/modules/notifications/notifications.service';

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

/**
 * Centralized deadline evaluation logic:
 * - Completed/PASSED assignments are never overdue.
 * - Excused assignments are never overdue.
 * - Returns true only if referenceDate is strictly greater than effectiveDeadlineAt.
 */
export function isAssignmentOverdue(
  studentAssignment: { effectiveDeadlineAt: Date; status: StudentAssignmentStatus },
  referenceDate: Date = new Date(),
): boolean {
  if (
    studentAssignment.status === StudentAssignmentStatus.PASSED ||
    studentAssignment.status === StudentAssignmentStatus.EXCUSED
  ) {
    return false;
  }
  const deadlineMs = new Date(studentAssignment.effectiveDeadlineAt).getTime();
  const refMs = new Date(referenceDate).getTime();
  return refMs > deadlineMs;
}

@Injectable()
export class DeadlinesService {
  private readonly logger = new Logger(DeadlinesService.name);

  constructor(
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
    @Optional() private attempts?: ExamAttemptsService,
    @Optional() @InjectModel(Enrollment.name) private enrollments?: Model<Enrollment>,
    @Optional() @InjectModel(DailyGoal.name) private dailyGoalModel?: Model<DailyGoalDocument>,
    @Optional()
    @InjectModel(DictationProgress.name)
    private dictationProgressModel?: Model<DictationProgressDocument>,
    @Optional()
    @InjectModel(TranslationSubmission.name)
    private translationModel?: Model<TranslationSubmissionDocument>,
    @Optional()
    @InjectModel(ExtensionRequest.name)
    private extensionModel?: Model<ExtensionRequestDocument>,
    @Optional() @InjectModel(DictationExercise.name) private exercises?: Model<DictationExerciseDocument>,
    @Optional() @InjectModel(ExamTest.name) private tests?: Model<ExamTestDocument>,
  ) { }

  private async execOptional<T>(query: any): Promise<T | undefined> {
    if (!query) return undefined;
    const selected =
      typeof query.select === 'function'
        ? query.select('_id status startAt courseId')
        : query;
    return typeof selected?.exec === 'function' ? await selected.exec() : await selected;
  }

  /**
   * Idempotent batch overdue processor:
   * - Scans due assignments where effectiveDeadlineAt < referenceDate
   * - Marks status as OVERDUE
   * - Generates deterministic +1 penalty with idempotencyKey
   * - Re-running on same assignments will not double charge
   */
  async processOverdueAssignments(
    dto: ProcessOverdueDto = {},
    actor?: UserDocument,
    referenceDate: Date = new Date(),
  ) {
    if (process.env.PAUSE_PENALTIES === 'true') {
      return {
        message: 'Deadline assessments paused', evaluatedCount: 0, processedCount: 0,
        newPenaltiesCount: 0, missedDailyGoalsPenaltiesCount: 0, referenceDateVn: formatVnDateTime(referenceDate),
      };
    }
    const limit = Math.min(500, Math.max(1, dto.limit || 100));
    const filter: Record<string, any> = {
      status: {
        $in: [
          StudentAssignmentStatus.NOT_STARTED,
          StudentAssignmentStatus.IN_PROGRESS,
          StudentAssignmentStatus.SUBMITTED,
        ],
      },
      isTargetAchieved: { $ne: true },
      effectiveDeadlineAt: { $lt: referenceDate },
    };

    const openedAssignment = {
      status: { $in: OPENABLE_STATUSES },
      openAt: { $lte: referenceDate },
    };

    const openingStartByCourseId = new Map<string, Date>();
    const registerCourseOpeningStarts = (courses?: any[]) => {
      for (const c of courses || []) {
        if (!c?._id || c.startAt == null) continue;
        const parsed = new Date(c.startAt);
        if (!Number.isNaN(parsed.getTime())) {
          openingStartByCourseId.set(
            extractObjectId(c._id),
            createVnDailyBounds(parsed).openAt,
          );
        }
      }
    };
    let scopedAssignments: any[] | undefined;

    if (actor && !isAdminActor(actor)) {
      if (!hasRole(actor, UserRole.TEACHER)) {
        throw new ForbiddenException('Students cannot manage overdue assignments');
      }
      const teacherCourses =
        (await this.execOptional<any[]>(this.courseModel.find({ teacherId: actor._id }))) || [];
      registerCourseOpeningStarts(teacherCourses);
      const allTeacherCourseIds = teacherCourses.map((c) => c._id);

      const endOfToday = createVnDailyBounds(referenceDate).deadlineAt;
      let activeCourseIds = teacherCourses
        .filter((c) => !c.status || effectiveCourseStatus(c, endOfToday) === CourseStatus.ACTIVE)
        .map((c) => c._id);

      if (dto.courseId) {
        if (!allTeacherCourseIds.some((id) => extractObjectId(id) === dto.courseId)) {
          throw new ForbiddenException('You do not teach this course');
        }
        activeCourseIds = activeCourseIds.filter((id) => extractObjectId(id) === dto.courseId);
      }

      const assignments =
        activeCourseIds.length > 0
          ? (await this.execOptional<any[]>(
            this.assignmentModel.find({
              courseId: { $in: activeCourseIds },
              ...openedAssignment,
            }),
          )) || []
          : [];
      scopedAssignments = assignments;
      filter.assignmentId = { $in: assignments.map((a) => a._id) };
    } else if (dto.courseId) {
      if (!Types.ObjectId.isValid(dto.courseId)) {
        throw new BadRequestException('Invalid courseId');
      }
      const targetCourseOid = new Types.ObjectId(dto.courseId);
      const activeCourses = await this.execOptional<any[]>(
        this.courseModel.find({ _id: targetCourseOid, ...courseStatusFilter(CourseStatus.ACTIVE, referenceDate) }),
      );
      registerCourseOpeningStarts(activeCourses);
      const effectiveCourseIds =
        activeCourses !== undefined ? activeCourses.map((c) => c._id) : [targetCourseOid];

      const assignments =
        effectiveCourseIds.length > 0
          ? (await this.execOptional<any[]>(
            this.assignmentModel.find({
              courseId:
                effectiveCourseIds.length === 1
                  ? effectiveCourseIds[0]
                  : { $in: effectiveCourseIds },
              ...openedAssignment,
            }),
          )) || []
          : [];
      scopedAssignments = assignments;
      filter.assignmentId = { $in: assignments.map((a) => a._id) };
    } else {
      const activeCourses = await this.execOptional<any[]>(
        this.courseModel?.find?.(courseStatusFilter(CourseStatus.ACTIVE, referenceDate)),
      );
      registerCourseOpeningStarts(activeCourses);
      const activeCourseIds = activeCourses !== undefined ? activeCourses.map((c) => c._id) : null;
      if (activeCourseIds !== null && activeCourseIds.length === 0) {
        return {
          message: 'Overdue deadline processing completed',
          evaluatedCount: 0,
          processedCount: 0,
          newPenaltiesCount: 0,
          referenceDateVn: formatVnDateTime(referenceDate),
        };
      }
      const publishedAssignments = await this.execOptional<any[]>(
        this.assignmentModel?.find?.({
          ...(activeCourseIds !== null ? { courseId: { $in: activeCourseIds } } : {}),
          ...openedAssignment,
        }),
      );
      if (publishedAssignments !== undefined) {
        if (publishedAssignments.length === 0) {
          const dailyGoalResult = await this.processMissedDailyGoals(dto, actor, referenceDate);
          return {
            message: 'Overdue deadline processing completed',
            evaluatedCount: 0,
            processedCount: 0,
            newPenaltiesCount: 0,
            missedDailyGoalsPenaltiesCount: dailyGoalResult.newPenaltiesCount,
            referenceDateVn: formatVnDateTime(referenceDate),
          };
        }
        scopedAssignments = publishedAssignments;
        filter.assignmentId = { $in: publishedAssignments.map((a) => a._id) };
      }
    }

    // H-01: Map each assignment to its parent course's opening business day start (00:00:00.000+07:00).
    // Pre-opening deadlines (effectiveDeadlineAt < openingStart) are NEVER retroactively penalized,
    // and pushing $gte: openingStart into the DB query prevents exempt rows from starving .limit(limit).
    const openingStartByAssignmentId = new Map<string, Date>();
    const preOpeningFinalizeClauses: Array<Record<string, any>> = [];
    if (scopedAssignments && scopedAssignments.length > 0 && openingStartByCourseId.size > 0) {
      const undatedAssignmentIds: any[] = [];
      const datedBuckets = new Map<number, { openingStart: Date; assignmentIds: any[] }>();

      for (const asg of scopedAssignments) {
        if (!asg?._id) continue;
        const cKey = asg.courseId != null ? extractObjectId(asg.courseId) : '';
        const openingStart = cKey ? openingStartByCourseId.get(cKey) : undefined;
        if (!openingStart) {
          undatedAssignmentIds.push(asg._id);
          continue;
        }
        openingStartByAssignmentId.set(extractObjectId(asg._id), openingStart);
        const ms = openingStart.getTime();
        const existingBucket = datedBuckets.get(ms);
        if (existingBucket) {
          existingBucket.assignmentIds.push(asg._id);
        } else {
          datedBuckets.set(ms, { openingStart, assignmentIds: [asg._id] });
        }
      }

      if (datedBuckets.size > 0) {
        const chargeableClauses: Array<Record<string, any>> = [];
        if (undatedAssignmentIds.length > 0) {
          chargeableClauses.push({
            assignmentId: { $in: undatedAssignmentIds },
            effectiveDeadlineAt: { $lt: referenceDate },
          });
        }
        for (const { openingStart, assignmentIds } of datedBuckets.values()) {
          if (openingStart.getTime() < referenceDate.getTime()) {
            chargeableClauses.push({
              assignmentId: { $in: assignmentIds },
              effectiveDeadlineAt: { $gte: openingStart, $lt: referenceDate },
            });
          }
          const preOpenCutoff =
            referenceDate.getTime() < openingStart.getTime() ? referenceDate : openingStart;
          preOpeningFinalizeClauses.push({
            assignmentId: { $in: assignmentIds },
            effectiveDeadlineAt: { $lt: preOpenCutoff },
          });
        }

        if (chargeableClauses.length === 0) {
          filter.assignmentId = { $in: [] };
        } else if (chargeableClauses.length === 1) {
          filter.assignmentId = chargeableClauses[0].assignmentId;
          filter.effectiveDeadlineAt = chargeableClauses[0].effectiveDeadlineAt;
        } else {
          delete filter.assignmentId;
          delete filter.effectiveDeadlineAt;
          filter.$or = chargeableClauses;
        }
      }
    }

    // Finalize saved IN_PROGRESS CBT attempts for due pre-opening assignments without marking OVERDUE or charging penalties.
    if (this.attempts && preOpeningFinalizeClauses.length > 0) {
      const preOpenFilter: Record<string, any> = {
        status: StudentAssignmentStatus.IN_PROGRESS,
        isTargetAchieved: { $ne: true },
        ...(preOpeningFinalizeClauses.length === 1
          ? preOpeningFinalizeClauses[0]
          : { $or: preOpeningFinalizeClauses }),
      };
      const duePreOpenInProgress = await this.studentAssignmentModel
        .find(preOpenFilter)
        .sort({ effectiveDeadlineAt: 1 })
        .limit(limit)
        .exec();
      for (const preSa of duePreOpenInProgress) {
        try {
          await this.attempts.finalizeDueAttempts(preSa._id as Types.ObjectId);
        } catch (error) {
          this.logger.error('Could not finalize pre-opening CBT attempt for ' + preSa._id, error);
        }
      }
    }

    const { status, isTargetAchieved, ...dueScope } = filter;
    const latePass = { status: StudentAssignmentStatus.PASSED, latePassPending: true };
    const overdueList = await this.studentAssignmentModel
      .find({ ...dueScope, $and: [{ $or: [{ status, isTargetAchieved }, latePass] }] })
      .sort({ effectiveDeadlineAt: 1 })
      .limit(limit)
      .exec();

    // Old drops could leave failed submissions in SUBMITTED. Check membership
    // for the whole batch before grading or charging anyone.
    const inactive = new Set<string>();
    if (this.enrollments && overdueList.length) {
      const assignments = await this.assignmentModel.find({
        _id: { $in: overdueList.map(row => row.assignmentId) },
      }).select('courseId').lean().exec();
      const courses = new Map(assignments.map(row => [String(row._id), String(row.courseId)]));
      const memberships = await this.enrollments.find({
        courseId: { $in: assignments.map(row => row.courseId) },
        studentId: { $in: overdueList.map(row => row.studentId) },
        status: EnrollmentStatus.ACTIVE,
      }).select('courseId studentId').lean().exec();
      const active = new Set(memberships.map(row => row.courseId + '/' + row.studentId));
      const stale = overdueList.filter(row => !active.has(courses.get(String(row.assignmentId)) + '/' + row.studentId));
      if (stale.length) {
        await this.studentAssignmentModel.updateMany(
          { ...filter, _id: { $in: stale.map(row => row._id) } },
          { $set: { status: StudentAssignmentStatus.EXCUSED, excusedByDrop: true } },
        );
        const passed = stale.filter(row => row.latePassPending).map(row => row._id);
        if (passed.length) {
          await this.studentAssignmentModel.updateMany(
            { _id: { $in: passed }, ...latePass }, { $unset: { latePassPending: 1 } },
          );
        }
        for (const row of stale) inactive.add(String(row._id));
      }
    }

    let processedCount = 0;
    let newPenaltiesCount = 0;

    for (const sa of overdueList) {
      if (inactive.has(String(sa._id))) continue;
      // Grade saved work first. The conditional lock below skips newly passed rows.
      try {
        await this.attempts?.finalizeDueAttempts(sa._id as Types.ObjectId);
      } catch (error) {
        this.logger.error('Could not grade overdue CBT for ' + sa._id, error);
        continue;
      }
      const asgOpeningStart =
        sa.assignmentId != null
          ? openingStartByAssignmentId.get(extractObjectId(sa.assignmentId))
          : undefined;
      if (
        asgOpeningStart &&
        new Date(sa.effectiveDeadlineAt).getTime() < asgOpeningStart.getTime()
      ) {
        continue;
      }

      const idempotencyKey = `penalty:overdue:${sa._id}`;
      let wasProcessed = false;
      let penaltyKey: string | undefined;

      const session = await this.connection.startSession();
      try {
        await session.withTransaction(async () => {
          wasProcessed = false;
          penaltyKey = undefined;
          const assessPass = sa.status === StudentAssignmentStatus.PASSED && sa.latePassPending;
          const configuredPenaltyPoints = getRuntimeAcademicSettings().overduePenaltyPoints;
          const updateResult = this.studentAssignmentModel.findOneAndUpdate(
            {
              _id: sa._id,
              ...(assessPass ? latePass : { status, isTargetAchieved }),
              effectiveDeadlineAt: asgOpeningStart
                ? { $gte: asgOpeningStart, $lt: referenceDate }
                : { $lt: referenceDate },
            },
            {
              $set: {
                ...(assessPass ? { latePassPending: false } : { status: StudentAssignmentStatus.OVERDUE }),
              },
            },
            { new: true, session },
          );
          const lockedSa =
            typeof (updateResult as any)?.exec === 'function'
              ? await (updateResult as any).exec()
              : await updateResult;

          if (!lockedSa) {
            // Student concurrently passed, was excused, already marked overdue, or received an extension
            return;
          }

          wasProcessed = true;

          // Check net sum(deltaPoints) > 0 or manual teacher/admin waiver so manually forgiven penalties are never re-charged,
          // while extension-driven reversals (penalty:reversal:extension:*) still allow charging if the new extended deadline is missed.
          let hasActiveNetPenalty = false;
          let resolvedIdempotencyKey = idempotencyKey;

          if (typeof (this.penaltyModel as any).aggregate === 'function') {
            const aggPipeline = (this.penaltyModel as any).aggregate([
              { $match: { studentAssignmentId: lockedSa._id } },
              {
                $group: {
                  _id: null,
                  netPoints: { $sum: '$deltaPoints' },
                  chargeCount: {
                    $sum: { $cond: [{ $gt: ['$deltaPoints', 0] }, 1, 0] },
                  },
                  manualWaiverCount: {
                    $sum: {
                      $cond: [
                        {
                          $and: [
                            { $lt: ['$deltaPoints', 0] },
                            {
                              $not: [
                                {
                                  $regexMatch: {
                                    input: { $ifNull: ['$idempotencyKey', ''] },
                                    regex: '^penalty:reversal:extension:',
                                  },
                                },
                              ],
                            },
                          ],
                        },
                        1,
                        0,
                      ],
                    },
                  },
                },
              },
            ]);
            const boundAgg =
              session && typeof aggPipeline?.session === 'function'
                ? aggPipeline.session(session)
                : aggPipeline;
            const aggRows: any[] =
              (typeof boundAgg?.exec === 'function' ? await boundAgg.exec() : await boundAgg) || [];
            const netPoints = Number(aggRows[0]?.netPoints ?? 0);
            const chargeCount = Number(aggRows[0]?.chargeCount ?? 0);
            const manualWaiverCount = Number(aggRows[0]?.manualWaiverCount ?? 0);
            hasActiveNetPenalty = netPoints > 0 || manualWaiverCount > 0;
            if (!hasActiveNetPenalty && chargeCount > 0) {
              resolvedIdempotencyKey = `${idempotencyKey}:${chargeCount + 1}`;
            }
          } else {
            const existingPenalty = await this.penaltyModel
              .findOne({
                $or: [
                  { idempotencyKey },
                  { studentAssignmentId: lockedSa._id, deltaPoints: { $gt: 0 }, isReversed: { $ne: true } },
                ],
              })
              .session(session)
              .exec();
            hasActiveNetPenalty = Boolean(existingPenalty);
          }

          if (!hasActiveNetPenalty && configuredPenaltyPoints > 0) {
            const penalty = new this.penaltyModel({
              studentId: lockedSa.studentId,
              studentAssignmentId: lockedSa._id,
              deltaPoints: configuredPenaltyPoints,
              reason: 'Trễ deadline',
              idempotencyKey: resolvedIdempotencyKey,
            });
            await penalty.save({ session });

            await this.studentProfileModel.updateOne(
              { userId: lockedSa.studentId },
              { $inc: { penaltyPointsCache: configuredPenaltyPoints } },
              { session },
            );
            await this.studentAssignmentModel.updateOne(
              { _id: lockedSa._id }, { $set: { penaltyAppliedAt: referenceDate } }, { session },
            );
            penaltyKey = resolvedIdempotencyKey;
          }
        });
        if (wasProcessed) {
          processedCount++;
        }
        if (penaltyKey) {
          newPenaltiesCount++;
          if (this.notificationsService) {
            // Dispatch notification to student asynchronously after commit
            this.notificationsService
              .create({
                userId: sa.studentId.toString(),
                type: NotificationType.OVERDUE,
                title: 'Cảnh báo: Bài tập đã quá hạn',
                body: `Bài tập của bạn đã quá hạn nộp. Hệ thống đã ghi nhận +${getRuntimeAcademicSettings().overduePenaltyPoints} điểm phạt.`,
                payload: {
                  studentAssignmentId: sa._id.toString(),
                  effectiveDeadlineAt: sa.effectiveDeadlineAt.toISOString(),
                },
                sendEmail: true,
                emailTemplateKey: 'assignment-overdue',
                idempotencyKey: `notif:${penaltyKey}`,
              })
              .catch((err) => this.logger.warn(`Failed to notify overdue assignment: ${err.message}`));
          }
        }
      } catch (err: any) {
        if (err.code === 11000) {
          // Idempotency collision: already charged in concurrent run
          processedCount++;
        } else {
          throw err;
        }
      } finally {
        await session.endSession();
      }
    }

    const dailyGoalResult = await this.processMissedDailyGoals(dto, actor, referenceDate);

    return {
      message: 'Overdue deadline processing completed',
      evaluatedCount: overdueList.length,
      processedCount,
      newPenaltiesCount,
      missedDailyGoalsPenaltiesCount: dailyGoalResult.newPenaltiesCount,
      referenceDateVn: formatVnDateTime(referenceDate),
    };
  }

  async processMissedDailyGoals(
    dto: ProcessOverdueDto = {},
    actor?: UserDocument,
    referenceDate: Date = new Date(),
  ) {
    if (process.env.PAUSE_PENALTIES === 'true' || !this.dailyGoalModel || !this.enrollments) {
      return { evaluatedCount: 0, newPenaltiesCount: 0 };
    }

    const todayVn = formatVnDateTime(referenceDate).slice(0, 10);
    const yesterdayVn = shiftVnDate(todayVn, -1);
    const lookbackStartVn = shiftVnDate(todayVn, -7);

    const courseFilter: Record<string, any> = {};
    if (actor && !isAdminActor(actor)) {
      if (!hasRole(actor, UserRole.TEACHER)) {
        throw new ForbiddenException('Students cannot manage overdue daily goals');
      }
      courseFilter.teacherId = actor._id;
    }
    if (dto.courseId) {
      if (!Types.ObjectId.isValid(dto.courseId)) {
        throw new BadRequestException('Invalid courseId');
      }
      courseFilter._id = new Types.ObjectId(dto.courseId);
    }

    const rawCourses = (await this.execOptional<any[]>(this.courseModel.find(courseFilter))) || [];
    const endOfToday = createVnDailyBounds(referenceDate).deadlineAt;
    const activeCourses = rawCourses.filter(
      (c) => !c.status || effectiveCourseStatus(c, endOfToday) === CourseStatus.ACTIVE,
    );
    if (activeCourses.length === 0) {
      return { evaluatedCount: 0, newPenaltiesCount: 0 };
    }

    const courseById = new Map<string, any>();
    for (const c of activeCourses) {
      courseById.set(extractObjectId(c._id), c);
    }
    const activeCourseIds = activeCourses.map((c) => c._id);

    const goalQuery = this.dailyGoalModel.find({
      courseId: { $in: activeCourseIds },
      status: DailyGoalStatus.ACTIVE,
      penaltyOnMiss: true,
      startDateVn: { $lt: todayVn },
      endDateVn: { $gte: lookbackStartVn },
    });
    const goalLean = typeof (goalQuery as any)?.lean === 'function' ? (goalQuery as any).lean() : goalQuery;
    const goals: any[] =
      (typeof (goalLean as any)?.exec === 'function'
        ? await (goalLean as any).exec()
        : await goalLean) || [];

    if (goals.length === 0) {
      return { evaluatedCount: 0, newPenaltiesCount: 0 };
    }

    const enrollmentQuery = this.enrollments.find({
      courseId: { $in: activeCourseIds },
      status: EnrollmentStatus.ACTIVE,
    });
    const enrollmentLean =
      typeof (enrollmentQuery as any)?.lean === 'function'
        ? (enrollmentQuery as any).lean()
        : enrollmentQuery;
    const activeEnrollments: any[] =
      (typeof (enrollmentLean as any)?.exec === 'function'
        ? await (enrollmentLean as any).exec()
        : await enrollmentLean) || [];

    const content = await availableGoals(goals, this.exercises, this.tests);
    const memberships = new Map(activeEnrollments.map(e => [
      extractObjectId(e.courseId) + '/' + extractObjectId(e.studentId), e,
    ]));
    const uniqueStudentIdMap = new Map<string, Types.ObjectId>();
    const studentsByCourseId = new Map<string, Types.ObjectId[]>();
    for (const enr of activeEnrollments) {
      if (!enr?.courseId || !enr?.studentId) continue;
      const cid = extractObjectId(enr.courseId);
      const sid = extractObjectId(enr.studentId);
      if (sid && !uniqueStudentIdMap.has(sid)) {
        uniqueStudentIdMap.set(sid, enr.studentId);
      }
      const list = studentsByCourseId.get(cid) ?? [];
      list.push(enr.studentId);
      studentsByCourseId.set(cid, list);
    }
    const uniqueActiveStudentIds = Array.from(uniqueStudentIdMap.values());
    if (uniqueActiveStudentIds.length === 0) {
      return { evaluatedCount: 0, newPenaltiesCount: 0 };
    }

    const dictationIds = Array.from(
      new Set(
        goals
          .filter((g) => g.type === DailyGoalType.DICTATION && g.dictationExerciseId)
          .map((g) => extractObjectId(g.dictationExerciseId)),
      ),
    );
    const examTestIds = Array.from(
      new Set(
        goals
          .filter((g) => g.type === DailyGoalType.RETRANSLATION && g.examTestId)
          .map((g) => extractObjectId(g.examTestId)),
      ),
    );

    const execLean = async (q: any) => {
      if (!q) return [];
      const ln = typeof q.lean === 'function' ? q.lean() : q;
      return (typeof ln?.exec === 'function' ? await ln.exec() : await ln) || [];
    };

    const [dictationProgressDocs, translationDocs, approvedWaivers] = await Promise.all([
      dictationIds.length > 0 && this.dictationProgressModel
        ? execLean(
            this.dictationProgressModel.find({
              studentId: { $in: uniqueActiveStudentIds },
              exerciseId: { $in: dictationIds.map((id) => new Types.ObjectId(id)) },
            }),
          )
        : Promise.resolve([]),
      examTestIds.length > 0 && this.translationModel
        ? execLean(
            this.translationModel.find({
              studentId: { $in: uniqueActiveStudentIds },
              testId: { $in: examTestIds.map((id) => new Types.ObjectId(id)) },
            }),
          )
        : Promise.resolve([]),
      this.extensionModel
        ? execLean(
            this.extensionModel.find({
              courseId: { $in: activeCourseIds },
              studentId: { $in: uniqueActiveStudentIds },
              status: { $in: [ExtensionRequestStatus.APPROVED, ExtensionRequestStatus.PENDING] },
              targetDateVn: { $gte: lookbackStartVn, $lte: yesterdayVn },
            }),
          )
        : Promise.resolve([]),
    ]);

    const progressMap = new Map<string, any>();
    for (const p of dictationProgressDocs || []) {
      progressMap.set(`${extractObjectId(p.studentId)}:${extractObjectId(p.exerciseId)}`, p);
    }

    const translationMap = new Map<string, any[]>();
    for (const sub of translationDocs || []) {
      const key = `${extractObjectId(sub.studentId)}:${extractObjectId(sub.testId)}`;
      const list = translationMap.get(key) ?? [];
      list.push(sub);
      translationMap.set(key, list);
    }

    const waivedGoalKeySet = new Set<string>();
    const waivedCourseKeySet = new Set<string>();
    for (const ext of approvedWaivers || []) {
      const sId = extractObjectId(ext.studentId);
      if (!ext.targetDateVn) continue;
      if (ext.dailyGoalId) {
        waivedGoalKeySet.add(`${sId}:${extractObjectId(ext.dailyGoalId)}:${ext.targetDateVn}`);
      } else if (!ext.studentAssignmentId && ext.courseId) {
        waivedCourseKeySet.add(`${sId}:${extractObjectId(ext.courseId)}:${ext.targetDateVn}`);
      }
    }

    // A missed daily goal costs one point. Respect the global penalty pause.
    const penaltyPoints = getRuntimeAcademicSettings().overduePenaltyPoints === 0 ? 0 : 1;
    if (penaltyPoints <= 0) return { evaluatedCount: 0, newPenaltiesCount: 0 };
    let evaluatedCount = 0;
    let newPenaltiesCount = 0;

    for (const goal of goals) {
      const source = content.get(goal);
      if (!source || goal.status !== DailyGoalStatus.ACTIVE || !goal.penaltyOnMiss) continue;
      const cid = extractObjectId(goal.courseId);
      const course = courseById.get(cid);
      if (!course) continue;
      const students = studentsByCourseId.get(cid) ?? [];
      if (students.length === 0) continue;

      const courseStartDateVn =
        course.startAt != null && !Number.isNaN(new Date(course.startAt).getTime())
          ? formatVnDateTime(new Date(course.startAt)).slice(0, 10)
          : undefined;

      let startDate = goal.startDateVn > lookbackStartVn ? goal.startDateVn : lookbackStartVn;
      if (courseStartDateVn && courseStartDateVn > startDate) {
        startDate = courseStartDateVn;
      }
      const endDate = goal.endDateVn < yesterdayVn ? goal.endDateVn : yesterdayVn;
      if (startDate > endDate) continue;

      const goalIdStr = extractObjectId(goal._id);


      for (let dateVn = startDate; dateVn <= endDate; dateVn = shiftVnDate(dateVn, 1)) {
        if (dateVn >= todayVn) continue;
        if (courseStartDateVn && dateVn < courseStartDateVn) continue;

        const start = new Date(dateVn + 'T00:00:00+07:00');
        const end = new Date(start.getTime() + 86400000 - 1);
        if (source.publishedAt && source.publishedAt > start) continue;
        for (const studentId of students) {
          if (!enrolledDuring(memberships.get(cid + '/' + extractObjectId(studentId)), start, end)) continue;
          const studentIdStr = extractObjectId(studentId);
          if (goal.type === DailyGoalType.RETRANSLATION && goal.eligibleStudentIds &&
            !goal.eligibleStudentIds.some((id: unknown) => extractObjectId(id) === studentIdStr)) continue;
          evaluatedCount += 1;
          if (
            waivedGoalKeySet.has(`${studentIdStr}:${goalIdStr}:${dateVn}`) ||
            waivedCourseKeySet.has(`${studentIdStr}:${cid}:${dateVn}`)
          ) {
            continue;
          }

          let completedCount = 0;
          let targetCount = goal.dailyTargetCount;
          if (goal.type === DailyGoalType.DICTATION && goal.dictationExerciseId) {
            const prog = progressMap.get(
              `${studentIdStr}:${extractObjectId(goal.dictationExerciseId)}`,
            );
            targetCount = goalTarget(goal, source, dateVn, prog);
            completedCount = countCompletedDictationSentencesOnDate(prog, dateVn);
          } else if (goal.type === DailyGoalType.RETRANSLATION && goal.examTestId) {
            const subs = (
              translationMap.get(`${studentIdStr}:${extractObjectId(goal.examTestId)}`) ?? []
            ).filter((s) => !goal.passageId || String(s?.passageId || '') === goal.passageId);
            targetCount = goalTarget(goal, source, dateVn, subs[0]);
            completedCount = countCompletedRetranslationParagraphsOnDate(subs, dateVn);
          }

          if (completedCount >= targetCount) continue;

          const idempotencyKey = `daily_goal:${goalIdStr}:${studentIdStr}:${dateVn}`;
          const session = await this.connection.startSession();
          let charged = false;
          try {
            await session.withTransaction(async () => {
              charged = false;
              const existingQ = this.penaltyModel.findOne({ idempotencyKey });
              const boundExisting =
                typeof (existingQ as any)?.session === 'function'
                  ? (existingQ as any).session(session)
                  : existingQ;
              const existing =
                typeof (boundExisting as any)?.exec === 'function'
                  ? await (boundExisting as any).exec()
                  : await boundExisting;
              if (existing) return;

              // Serialize with the waiver transaction, then re-read its decision in this snapshot.
              await lockGoalPenalties(this.studentProfileModel, studentId, session);
              const waived = await this.extensionModel?.exists({
                studentId, targetDateVn: dateVn, status: { $in: [ExtensionRequestStatus.APPROVED, ExtensionRequestStatus.PENDING] },
                $or: [
                  { dailyGoalId: goal._id },
                  { courseId: goal.courseId, dailyGoalId: null, studentAssignmentId: null },
                ],
              }).session(session);
              if (waived) return;
              const penalty = new this.penaltyModel({
                studentId,
                dailyGoalId: goal._id,
                targetDateVn: dateVn,
                deltaPoints: penaltyPoints,
                reason: `Chưa hoàn thành mục tiêu hằng ngày "${goal.title}" ngày ${dateVn}`,
                idempotencyKey,
              });
              await penalty.save({ session });

              await this.studentProfileModel.updateOne(
                { userId: studentId },
                { $inc: { penaltyPointsCache: penaltyPoints } },
                { session },
              );
              charged = true;
            });
            if (charged) {
              newPenaltiesCount += 1;
            }
          } catch (err: any) {
            if (err?.code !== 11000) {
              throw err;
            }
          } finally {
            await session.endSession();
          }
        }
      }
    }

    return { evaluatedCount, newPenaltiesCount };
  }

  async getOverdueAssignments(
    courseId?: string,
    actor?: UserDocument,
    page = 1,
    limit = 20,
  ) {
    const pageNum = Math.max(1, page);
    const limitNum = Math.min(100, Math.max(1, limit));

    const filter: Record<string, any> = {
      status: StudentAssignmentStatus.OVERDUE,
    };

    if (actor && !isAdminActor(actor)) {
      if (!hasRole(actor, UserRole.TEACHER)) {
        throw new ForbiddenException('Students cannot manage overdue assignments');
      }
      const teacherCourses = await this.courseModel
        .find({ teacherId: actor._id })
        .select('_id')
        .exec();
      const teacherCourseIds = teacherCourses.map((c) => c._id);

      if (courseId) {
        if (!teacherCourseIds.some((id) => id.toHexString() === courseId)) {
          throw new ForbiddenException('You do not teach this course');
        }
        const assignments = await this.assignmentModel
          .find({ courseId: new Types.ObjectId(courseId) })
          .select('_id')
          .exec();
        filter.assignmentId = { $in: assignments.map((a) => a._id) };
      } else {
        const assignments = await this.assignmentModel
          .find({ courseId: { $in: teacherCourseIds } })
          .select('_id')
          .exec();
        filter.assignmentId = { $in: assignments.map((a) => a._id) };
      }
    } else if (courseId) {
      if (!Types.ObjectId.isValid(courseId)) {
        throw new BadRequestException('Invalid courseId');
      }
      const assignments = await this.assignmentModel
        .find({ courseId: new Types.ObjectId(courseId) })
        .select('_id')
        .exec();
      filter.assignmentId = { $in: assignments.map((a) => a._id) };
    }

    const [docs, total] = await Promise.all([
      this.studentAssignmentModel
        .find(filter)
        .populate('studentId', 'name fullName email avatar')
        .populate({
          path: 'assignmentId',
          select: 'title courseId deadlineAt',
          populate: { path: 'courseId', select: 'code title' },
        })
        .skip((pageNum - 1) * limitNum)
        .limit(limitNum)
        .sort({ effectiveDeadlineAt: -1 })
        .exec(),
      this.studentAssignmentModel.countDocuments(filter).exec(),
    ]);

    const items = docs.map((doc: any) => ({
      id: extractObjectId(doc._id),
      student: doc.studentId,
      assignment: doc.assignmentId,
      originalDeadlineAt: doc.originalDeadlineAt,
      originalDeadlineAtVn: doc.originalDeadlineAt
        ? formatVnDateTime(doc.originalDeadlineAt)
        : undefined,
      effectiveDeadlineAt: doc.effectiveDeadlineAt,
      effectiveDeadlineAtVn: formatVnDateTime(doc.effectiveDeadlineAt),
      status: doc.status,
      bestScore: doc.bestScore,
      lastSubmittedAt: doc.lastSubmittedAt,
    }));

    return {
      items,
      total,
      page: pageNum,
      limit: limitNum,
    };
  }
}

