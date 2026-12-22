import { OPENABLE_STATUSES, canAttemptAssignment, canExtendAssignment, displayScore } from 'src/common/utils/assignment-window';
import { courseStatusFilter, effectiveCourseStatus } from 'src/common/utils/course-status';
import { estimateBandFromPercent } from 'src/common/utils/estimate-band';
import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  Optional,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { UserDocument } from 'src/database/schemas/user.schema';
import {
  StudentAssignment,
  StudentAssignmentDocument,
} from 'src/database/schemas/student-assignment.schema';
import { Assignment, AssignmentDocument } from 'src/database/schemas/assignment.schema';
import { Course, CourseDocument } from 'src/database/schemas/course.schema';
import { Enrollment, EnrollmentDocument } from 'src/database/schemas/enrollment.schema';
import { Lesson, LessonDocument } from 'src/database/schemas/lesson.schema';
import {
  ExtensionRequest,
  ExtensionRequestDocument,
} from 'src/database/schemas/extension-request.schema';
import {
  PenaltyTransaction,
  PenaltyTransactionDocument,
} from 'src/database/schemas/penalty-transaction.schema';
import {
  Notification,
  NotificationDocument,
} from 'src/database/schemas/notification.schema';
import {
  TranslationSubmission,
  TranslationSubmissionDocument,
} from 'src/database/schemas/translation-submission.schema';
import {
  StudentProfile,
  StudentProfileDocument,
} from 'src/database/schemas/student-profile.schema';
import {
  TeacherProfile,
  TeacherProfileDocument,
} from 'src/database/schemas/teacher-profile.schema';
import { Exercise, ExerciseDocument } from 'src/database/schemas/exercise.schema';
import { ExamTest, ExamTestDocument } from 'src/database/schemas/exam-test.schema';
import { ExamAttempt, ExamAttemptDocument } from 'src/database/schemas/exam-attempt.schema';
import {
  StudentStudyDaily,
  StudentStudyDailyDocument,
} from 'src/database/schemas/student-study-daily.schema';
import { User, UserDocument as UserDocSchema } from 'src/database/schemas/user.schema';
import {
  AttemptStatus,
  CourseStatus,
  EnrollmentStatus,
  ExtensionApprovalMode,
  ExtensionRequestStatus,
  LessonStatus,
  StudentAssignmentStatus,
  TranslationSubmissionStatus,
  UserRole,
} from 'src/database/schemas/enums';
import { DailyGoalsService } from 'src/modules/daily-goals/daily-goals.service';
import {
  computeStudyStreaks,
  shiftVnDate,
} from 'src/modules/study-sessions/study-sessions.service';
import { getRuntimeAcademicSettings } from 'src/common/constants';
import {
  createVnDailyBounds,
  formatVnDateTime,
  createVnMonthBounds,
} from 'src/common/utils/timezone.util';
import { leanIfAvailable } from 'src/common/utils/mongoose.util';
import { getEffectiveRoles, hasRole, isAdminActor } from 'src/common/utils/role.util';
import { extractObjectId } from 'src/modules/submissions/submissions.service';

function resolveUserRoles(user: UserDocument): UserRole[] {
  return getEffectiveRoles(user);
}

@Injectable()
export class DashboardService {
  constructor(
    @InjectModel(StudentAssignment.name)
    private readonly studentAssignmentModel: Model<StudentAssignmentDocument>,
    @InjectModel(Assignment.name)
    private readonly assignmentModel: Model<AssignmentDocument>,
    @InjectModel(Course.name)
    private readonly courseModel: Model<CourseDocument>,
    @InjectModel(Enrollment.name)
    private readonly enrollmentModel: Model<EnrollmentDocument>,
    @InjectModel(Lesson.name)
    private readonly lessonModel: Model<LessonDocument>,
    @InjectModel(ExtensionRequest.name)
    private readonly extensionModel: Model<ExtensionRequestDocument>,
    @InjectModel(PenaltyTransaction.name)
    private readonly penaltyModel: Model<PenaltyTransactionDocument>,
    @InjectModel(Notification.name)
    private readonly notificationModel: Model<NotificationDocument>,
    @InjectModel(TranslationSubmission.name)
    private readonly translationModel: Model<TranslationSubmissionDocument>,
    @InjectModel(StudentProfile.name)
    private readonly studentProfileModel: Model<StudentProfileDocument>,
    @InjectModel(TeacherProfile.name)
    private readonly teacherProfileModel: Model<TeacherProfileDocument>,
    @Optional()
    @InjectModel(ExamTest.name)
    private readonly examTestModel?: Model<ExamTestDocument>,
    @Optional()
    @InjectModel(Exercise.name)
    private readonly exerciseModel?: Model<ExerciseDocument>,
    @Optional()
    @InjectModel(ExamAttempt.name)
    private readonly examAttemptModel?: Model<ExamAttemptDocument>,
    @Optional()
    @InjectModel(StudentStudyDaily.name)
    private readonly studyDailyModel?: Model<StudentStudyDailyDocument>,
    @Optional()
    @InjectModel(User.name)
    private readonly userModel?: Model<UserDocSchema>,
    @Optional()
    private readonly dailyGoalsService?: DailyGoalsService,
  ) { }

  private async execQuery<T>(query: any): Promise<T> {
    if (!query) return query;
    return typeof query.exec === 'function' ? await query.exec() : await query;
  }

  private mapLessonSummary(
    l: any,
    courseMeta?: { title?: string; teacherName?: string },
  ) {
    const startIso = l.startAt ? new Date(l.startAt).toISOString() : undefined;
    const endIso = l.endAt ? new Date(l.endAt).toISOString() : undefined;
    const courseTitle =
      courseMeta?.title ||
      (l.courseId && typeof l.courseId === 'object' ? l.courseId.title : undefined);
    const teacherName =
      courseMeta?.teacherName ||
      (l.courseId &&
        typeof l.courseId === 'object' &&
        l.courseId.teacherId &&
        typeof l.courseId.teacherId === 'object'
        ? l.courseId.teacherId.fullName
        : undefined);
    return {
      id: extractObjectId(l._id),
      courseId: extractObjectId(l.courseId),
      ...(courseTitle ? { courseTitle } : {}),
      ...(teacherName ? { teacherName } : {}),
      title: l.title,
      description: l.content || l.description || '',
      content: l.content || '',
      meetUrl: l.meetUrl,
      meetingUrl: l.meetUrl,
      startAt: startIso,
      endAt: endIso,
      startTime: startIso || '',
      endTime: endIso || '',
      type: l.meetUrl ? 'live_meet' : 'workshop',
      status: l.status,
    };
  }

  private async hydrateStudentAssignmentRefs(assignments: any[]): Promise<{
    exerciseMap: Map<string, any>;
    examTestMap: Map<string, any>;
  }> {
    const exerciseMap = new Map<string, any>();
    const examTestMap = new Map<string, any>();
    const exerciseLookupIds = new Set<string>();
    const examTestLookupIds = new Set<string>();

    for (const asg of assignments || []) {
      if (!asg) continue;

      if (
        asg.exerciseId &&
        typeof asg.exerciseId === 'object' &&
        (asg.exerciseId.title || asg.exerciseId.type)
      ) {
        const idStr = extractObjectId(asg.exerciseId);
        if (idStr) exerciseMap.set(idStr, asg.exerciseId);
      } else if (asg.exerciseId != null) {
        const idStr = extractObjectId(asg.exerciseId);
        if (idStr && idStr !== 'undefined' && idStr !== 'null') {
          exerciseLookupIds.add(idStr);
        }
      }

      if (
        asg.examTestId &&
        typeof asg.examTestId === 'object' &&
        (asg.examTestId.title || asg.examTestId.skill)
      ) {
        const idStr = extractObjectId(asg.examTestId);
        if (idStr) examTestMap.set(idStr, asg.examTestId);
      } else if (asg.examTestId != null) {
        const idStr = extractObjectId(asg.examTestId);
        if (idStr && idStr !== 'undefined' && idStr !== 'null') {
          examTestLookupIds.add(idStr);
        }
      }
    }

    const exerciseIdsToFetch = Array.from(exerciseLookupIds).filter(
      (id) => !exerciseMap.has(id),
    );
    if (exerciseIdsToFetch.length > 0 && this.exerciseModel) {
      const objectIds = exerciseIdsToFetch.map((id) =>
        Types.ObjectId.isValid(id) ? new Types.ObjectId(id) : id,
      );
      if (typeof this.exerciseModel.find === 'function') {
        const q = this.exerciseModel.find({ _id: { $in: objectIds } });
        const selected = typeof q?.select === 'function' ? q.select('title type passScore') : q;
        const docs = await this.execQuery<any[]>(leanIfAvailable(selected));
        for (const ex of docs || []) {
          if (ex?._id != null) {
            const exId = extractObjectId(ex._id);
            if (exId) exerciseMap.set(exId, ex);
          }
        }
      }
    }

    // Legacy ExamTest assignments store ExamTest._id in raw exerciseId without examTestId
    for (const id of exerciseLookupIds) {
      if (!exerciseMap.has(id)) {
        examTestLookupIds.add(id);
      }
    }

    const examTestIdsToFetch = Array.from(examTestLookupIds).filter(
      (id) => !examTestMap.has(id),
    );
    if (examTestIdsToFetch.length > 0 && this.examTestModel) {
      const objectIds = examTestIdsToFetch.map((id) =>
        Types.ObjectId.isValid(id) ? new Types.ObjectId(id) : id,
      );
      if (typeof this.examTestModel.find === 'function') {
        const q = this.examTestModel.find({ _id: { $in: objectIds } });
        const selected = typeof q?.select === 'function' ? q.select('title skill passScore') : q;
        const docs = await this.execQuery<any[]>(leanIfAvailable(selected));
        for (const t of docs || []) {
          if (t?._id != null) {
            const tId = extractObjectId(t._id);
            if (tId) examTestMap.set(tId, t);
          }
        }
      }
    }

    return { exerciseMap, examTestMap };
  }

  private async countMonthlyExtensionsUsed(
    studentId: Types.ObjectId,
    now: Date,
  ): Promise<number> {
    const { startOfMonth, endOfMonth } = createVnMonthBounds(now);
    if (typeof (this.extensionModel as any).aggregate === 'function') {
      const agg = (this.extensionModel as any).aggregate([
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
      const rows: any[] = (await this.execQuery<any[]>(agg)) || [];
      return Number(rows[0]?.usedCount ?? 0);
    }
    return this.extensionModel.countDocuments({
      studentId,
      createdAt: { $gte: startOfMonth, $lte: endOfMonth },
      approvalMode: { $ne: ExtensionApprovalMode.MANUAL_REVIEW },
    });
  }

  private async getTeacherScopedData(
    teacher: UserDocument,
    courseIds: Types.ObjectId[],
    includeOverdueCount: boolean,
  ): Promise<{
    pendingExtensionsCount: number;
    pendingTranslationsCount: number;
    overdueStudentsCount: number;
    courseAssignments: any[];
  }> {
    if (courseIds.length === 0) {
      return {
        pendingExtensionsCount: 0,
        pendingTranslationsCount: 0,
        overdueStudentsCount: 0,
        courseAssignments: [],
      };
    }

    const isAdmin = isAdminActor(teacher);
    const authoredQuery = this.examTestModel
      ? this.examTestModel.find(
        isAdmin ? {} : { createdBy: teacher._id },
      )
      : null;
    const selectedAuthoredQuery =
      authoredQuery && typeof (authoredQuery as any).select === 'function'
        ? (authoredQuery as any).select('_id title skill passScore createdBy')
        : authoredQuery;

    const [rawCourseAssignments, authoredTests] = await Promise.all([
      leanIfAvailable(this.assignmentModel.find({ courseId: { $in: courseIds } })).exec(),
      selectedAuthoredQuery
        ? leanIfAvailable(selectedAuthoredQuery).exec()
        : Promise.resolve([]),
    ]);
    const seenAssignmentIds = new Set<string>();
    const courseAssignments = ((rawCourseAssignments as any[]) || []).filter((a: any) => {
      if (!a?._id) return false;
      const key = extractObjectId(a._id);
      if (seenAssignmentIds.has(key)) return false;
      seenAssignmentIds.add(key);
      return true;
    });

    const assignmentIds = courseAssignments.map((a: any) => a._id as Types.ObjectId);
    const usedTestIds = courseAssignments
      .flatMap((a: any) => [a.examTestId, a.exerciseId])
      .filter((id): id is Types.ObjectId => Boolean(id));
    const authoredTestIds: Types.ObjectId[] = (authoredTests as any[]).map(
      (t: any) => t._id as Types.ObjectId,
    );
    const authoredIdSet = new Set(authoredTestIds.map((id) => extractObjectId(id)));
    const sharedUsedTestIds = usedTestIds.filter(
      (id) => !authoredIdSet.has(extractObjectId(id)),
    );

    let enrolledStudentIds: Types.ObjectId[] = [];
    if (sharedUsedTestIds.length > 0 && !isAdmin) {
      const enrollments = await leanIfAvailable(
        this.enrollmentModel.find({
          courseId: { $in: courseIds },
          status: EnrollmentStatus.ACTIVE,
        }),
      ).exec();
      enrolledStudentIds = enrollments.map((e: any) => e.studentId);
    }

    const translationOrConditions: Record<string, any>[] = [];
    if (assignmentIds.length > 0) {
      translationOrConditions.push({ assignmentId: { $in: assignmentIds } });
    }
    if (authoredTestIds.length > 0) {
      translationOrConditions.push({ testId: { $in: authoredTestIds } });
    }
    if (sharedUsedTestIds.length > 0) {
      if (isAdmin) {
        translationOrConditions.push({ testId: { $in: sharedUsedTestIds } });
      } else if (enrolledStudentIds.length > 0) {
        translationOrConditions.push({
          testId: { $in: sharedUsedTestIds },
          studentId: { $in: enrolledStudentIds },
        });
      }
    }

    const [pendingExtensionsCount, pendingTranslationsCount, overdueStudentsCount] =
      await Promise.all([
        this.extensionModel.countDocuments({
          courseId: { $in: courseIds },
          status: ExtensionRequestStatus.PENDING,
        }),
        translationOrConditions.length === 0
          ? Promise.resolve(0)
          : this.translationModel.countDocuments({
            status: TranslationSubmissionStatus.SUBMITTED,
            $or: translationOrConditions,
          }),
        !includeOverdueCount || assignmentIds.length === 0
          ? Promise.resolve(0)
          : this.studentAssignmentModel.countDocuments({
            assignmentId: { $in: assignmentIds },
            status: StudentAssignmentStatus.OVERDUE,
          }),
      ]);

    return {
      pendingExtensionsCount,
      pendingTranslationsCount,
      overdueStudentsCount,
      courseAssignments,
    };
  }

  async getStudentDashboard(student: UserDocument) {
    const now = new Date();
    const todayKey = formatVnDateTime(now).slice(0, 10);
    const nowMs = now.getTime();

    const fetchAssignmentsBranch = async () => {
      const saDocs = await leanIfAvailable(
        this.studentAssignmentModel
          .find({ studentId: student._id })
          .populate({
            path: 'assignmentId',
            populate: [
              { path: 'courseId', select: 'code title' },
              { path: 'examTestId', select: 'title skill passScore' },
            ],
          })
          .sort({ createdAt: -1 }),
      ).exec();

      const validSaDocs = saDocs.filter((sa: any) => sa.assignmentId);
      const refs = await this.hydrateStudentAssignmentRefs(
        validSaDocs.map((sa: any) => sa.assignmentId),
      );
      return { validSaDocs, refs };
    };

    const fetchLessonsAndCoursesBranch = async () => {
      const enrollments = await leanIfAvailable(
        this.enrollmentModel.find({
          studentId: student._id,
          status: EnrollmentStatus.ACTIVE,
        }),
      ).exec();
      const enrolledCourseIds = enrollments.map((e: any) => e.courseId);

      if (enrolledCourseIds.length === 0) {
        return { lessonDocs: [] as any[], enrolledCourses: [] as any[] };
      }

      const courseFindQuery = this.courseModel.find({
        _id: { $in: enrolledCourseIds },
      });
      const coursePopulated =
        typeof (courseFindQuery as any)?.populate === 'function'
          ? (courseFindQuery as any).populate('teacherId', 'fullName')
          : courseFindQuery;
      const courseSelected =
        typeof (coursePopulated as any)?.select === 'function'
          ? (coursePopulated as any).select('title startBand targetBand teacherId status startAt')
          : coursePopulated;

      const lessonCutoff = new Date(nowMs - 30 * 60_000);
      const [lessonDocs, enrolledCourses] = await Promise.all([
        leanIfAvailable(
          this.lessonModel
            .find({
              courseId: { $in: enrolledCourseIds },
              deletedAt: null,
              status: { $ne: LessonStatus.CANCELLED },
              endAt: { $gte: lessonCutoff },
            })
            .sort({ startAt: 1 })
            .limit(10),
        ).exec(),
        this.execQuery<any[]>(leanIfAvailable(courseSelected)),
      ]);

      return {
        lessonDocs: lessonDocs || [],
        enrolledCourses: enrolledCourses || [],
      };
    };

    const fetchCountsAndProfileBranch = () => {
      const { startOfMonth, endOfMonth } = createVnMonthBounds(now);
      const monthPenaltyPromise =
        typeof this.penaltyModel?.find === 'function'
          ? this.execQuery<any[]>(
              leanIfAvailable(
                this.penaltyModel.find({
                  studentId: student._id,
                  deltaPoints: { $gt: 0 },
                  isReversed: false,
                  createdAt: { $gte: startOfMonth, $lte: endOfMonth },
                }),
              ),
            )
          : Promise.resolve([]);
      const studyDailyPromise =
        this.studyDailyModel && typeof this.studyDailyModel.find === 'function'
          ? (() => {
              const q = this.studyDailyModel.find({
                studentId: student._id,
                studySeconds: { $gt: 0 },
              });
              const sel = typeof (q as any)?.select === 'function'
                ? (q as any).select('dateVn studySeconds')
                : q;
              return this.execQuery<any[]>(leanIfAvailable(sel));
            })()
          : Promise.resolve([]);

      return Promise.all([
        this.penaltyModel.countDocuments({
          studentId: student._id,
          deltaPoints: { $gt: 0 },
          isReversed: false,
        }),
        this.countMonthlyExtensionsUsed(student._id as Types.ObjectId, now),
        this.notificationModel.countDocuments({
          userId: student._id,
          isRead: false,
        }),
        typeof this.studentProfileModel?.findOne === 'function'
          ? this.execQuery<any>(
              leanIfAvailable(this.studentProfileModel.findOne({ userId: student._id })),
            )
          : Promise.resolve(null),
        monthPenaltyPromise,
        studyDailyPromise,
      ]);
    };

    const [
      { validSaDocs, refs },
      { lessonDocs, enrolledCourses },
      [
        activePenaltiesCount,
        extensionsUsedThisMonth,
        unreadNotificationsCount,
        studentProfile,
        monthPenaltyDocs,
        studyDailyDocs,
      ],
      todayDailyGoals,
    ] = await Promise.all([
      fetchAssignmentsBranch(),
      fetchLessonsAndCoursesBranch(),
      fetchCountsAndProfileBranch(),
      this.dailyGoalsService
        ? this.dailyGoalsService.getStudentTodayGoals(student, now)
        : Promise.resolve([]),
    ]);

    const submittedAtBySaId = new Map<string, string>();
    const courseIds = new Set(enrolledCourses.map(c => extractObjectId(c._id)));
    const visible = validSaDocs.filter((sa: any) => {
      const { status, courseId } = sa.assignmentId;
      return sa.status !== StudentAssignmentStatus.EXCUSED && OPENABLE_STATUSES.includes(status) &&
        courseId && courseIds.has(extractObjectId(courseId));
    });
    const formattedAssignments = visible.map((sa: any) => {
      const asg = sa.assignmentId;
      const crs = asg.courseId;
      const rawExerciseId = asg.exerciseId != null ? extractObjectId(asg.exerciseId) : '';
      const rawExamTestId = asg.examTestId != null ? extractObjectId(asg.examTestId) : '';
      const exe =
        asg.exerciseId &&
          typeof asg.exerciseId === 'object' &&
          (asg.exerciseId.title || asg.exerciseId.type)
          ? asg.exerciseId
          : rawExerciseId
            ? refs.exerciseMap.get(rawExerciseId)
            : undefined;
      const examTest =
        asg.examTestId &&
          typeof asg.examTestId === 'object' &&
          (asg.examTestId.title || asg.examTestId.skill)
          ? asg.examTestId
          : (rawExamTestId ? refs.examTestMap.get(rawExamTestId) : undefined) ||
          (rawExerciseId ? refs.examTestMap.get(rawExerciseId) : undefined);
      const resolvedExerciseType = String(
        exe?.type ?? examTest?.skill?.toLowerCase() ?? 'reading',
      ).toLowerCase();
      const defaultPassScore = getRuntimeAcademicSettings().passScorePercent;
      const targetScore =
        asg.targetScorePercent ?? exe?.passScore ?? examTest?.passScore ?? defaultPassScore;
      const passed = Boolean(
        sa.isTargetAchieved ||
        sa.status === StudentAssignmentStatus.PASSED ||
        (sa.bestScore !== undefined && sa.bestScore !== null && sa.bestScore >= targetScore),
      );
      const openAt = asg.openAt ? new Date(asg.openAt).toISOString() : new Date().toISOString();
      const dueAt = asg.deadlineAt
        ? new Date(asg.deadlineAt).toISOString()
        : new Date().toISOString();
      const effectiveDueAt = sa.effectiveDeadlineAt
        ? new Date(sa.effectiveDeadlineAt).toISOString()
        : dueAt;

      const attempts = Math.max(sa.attemptsCount ?? 0, sa.lastSubmittedAt ? 1 : 0);
      const saIdStr = extractObjectId(sa._id);
      const rawSubmittedAt = sa.lastSubmittedAt || sa.updatedAt || now;
      submittedAtBySaId.set(saIdStr, new Date(rawSubmittedAt).toISOString());

      return {
        id: saIdStr,
        studentAssignmentId: saIdStr,
        assignmentId: extractObjectId(asg._id),
        courseId: crs ? extractObjectId(crs._id || crs) : '',
        courseTitle: crs?.title || '',
        studentId: extractObjectId(student._id),
        studentName: student.fullName,
        title: asg.title,
        exerciseType: resolvedExerciseType,
        assignedDate: asg.assignedDate || todayKey,
        openAt,
        dueAt,
        effectiveDueAt,
        timezone: 'Asia/Ho_Chi_Minh',
        status: sa.status,
        attemptsCount: attempts,
        allowRetake: asg.allowRetake,
        maxAttempts: asg.maxAttempts,
        canAttempt: canAttemptAssignment(asg, sa.status, attempts, new Date(effectiveDueAt), nowMs),
        canExtend: canExtendAssignment(asg, sa.status, attempts, passed),
        bestScore: displayScore(sa.bestScore),
        passThreshold: targetScore,
        passed,
        answerReviewUnlocked: passed,
        translationAvailable: passed && resolvedExerciseType === 'reading',
        translationStatus: sa.translationStatus || 'not_started',
        penaltyApplied: Boolean(sa.penaltyAppliedAt),
      };
    });

    const courseMetaMap = new Map<string, { title?: string; teacherName?: string }>();
    for (const c of enrolledCourses) {
      if (c?._id != null) {
        courseMetaMap.set(extractObjectId(c._id), {
          title: c.title || undefined,
          teacherName:
            c.teacherId && typeof c.teacherId === 'object'
              ? c.teacherId.fullName || undefined
              : undefined,
        });
      }
    }

    const todayExercises = formattedAssignments.filter(
      (a) => a.assignedDate === todayKey,
    );
    const upcomingDeadlines = formattedAssignments.filter(
      (a) => !a.passed && Date.parse(a.openAt) <= nowMs && nowMs < Date.parse(a.effectiveDueAt),
    );
    const mappedLessons = lessonDocs.map((l: any) =>
      this.mapLessonSummary(l, courseMetaMap.get(extractObjectId(l.courseId))),
    );
    const upcomingLessons = mappedLessons.filter((l: any) => {
      const endMs = l.endAt ? Date.parse(l.endAt) : NaN;
      return !Number.isFinite(endMs) || endMs >= nowMs;
    });

    const gradedAssignments = formattedAssignments.filter((a) => a.bestScore !== null);

    const recentScores = gradedAssignments
      .slice(0, 5)
      .map((a) => ({
        studentAssignmentId: a.studentAssignmentId,
        title: a.title,
        exerciseType: a.exerciseType,
        score: a.bestScore!,
        passThreshold: a.passThreshold,
        passed: a.passed,
        submittedAt: submittedAtBySaId.get(a.studentAssignmentId) || now.toISOString(),
      }));

    // Compute per-skill average scores & estimated IELTS bands across ALL graded assignments
    const skillScoresMap = new Map<string, number[]>();
    for (const item of gradedAssignments) {
      const skill = item.exerciseType;
      if (
        skill === 'reading' ||
        skill === 'listening' ||
        skill === 'vocabulary' ||
        skill === 'grammar'
      ) {
        const list = skillScoresMap.get(skill) ?? [];
        list.push(item.bestScore!);
        skillScoresMap.set(skill, list);
      }
    }
    const skillOrder: Array<'listening' | 'reading' | 'vocabulary' | 'grammar'> = [
      'listening',
      'reading',
      'vocabulary',
      'grammar',
    ];
    const skillAverages = skillOrder
      .filter((skill) => (skillScoresMap.get(skill)?.length ?? 0) > 0)
      .map((skill) => {
        const scores = skillScoresMap.get(skill)!;
        const averageScore = Math.round(
          scores.reduce((sum, s) => sum + s, 0) / scores.length,
        );
        return {
          skill,
          averageScore,
          estimatedBand: estimateBandFromPercent(averageScore),
          gradedCount: scores.length,
        };
      });

    // Resolve authoritative Band Journey from active enrolled course + StudentProfile + graded scores
    const primaryCourse =
      enrolledCourses.find((c: any) => effectiveCourseStatus(c) === CourseStatus.ACTIVE) ??
      enrolledCourses[0];
    const overallGradedBand =
      gradedAssignments.length > 0
        ? estimateBandFromPercent(
          gradedAssignments.reduce((sum, a) => sum + a.bestScore!, 0) /
          gradedAssignments.length,
        )
        : null;
    const entryBand =
      typeof studentProfile?.entryBand === 'number'
        ? studentProfile.entryBand
        : typeof primaryCourse?.startBand === 'number'
          ? primaryCourse.startBand
          : typeof studentProfile?.currentBand === 'number'
            ? studentProfile.currentBand
            : 5.0;
    const currentBand =
      typeof studentProfile?.currentBand === 'number'
        ? studentProfile.currentBand
        : overallGradedBand ?? entryBand;
    const targetBand =
      typeof studentProfile?.targetBand === 'number'
        ? studentProfile.targetBand
        : typeof primaryCourse?.targetBand === 'number'
          ? primaryCourse.targetBand
          : Number(Math.min(9.0, currentBand + 1.0).toFixed(1));

    const bandJourney = {
      entryBand,
      currentBand,
      targetBand,
      ...(primaryCourse?.title ? { courseTitle: primaryCourse.title } : {}),
    };

    const roadmapEntryBand =
      typeof studentProfile?.entryBand === 'number'
        ? studentProfile.entryBand
        : typeof primaryCourse?.startBand === 'number'
          ? primaryCourse.startBand
          : null;
    const roadmapCurrentBand =
      typeof studentProfile?.currentBand === 'number'
        ? studentProfile.currentBand
        : overallGradedBand ?? roadmapEntryBand;
    const roadmapTargetBand =
      typeof studentProfile?.targetBand === 'number'
        ? studentProfile.targetBand
        : typeof primaryCourse?.targetBand === 'number'
          ? primaryCourse.targetBand
          : null;
    const listeningBand =
      skillAverages.find((s) => s.skill === 'listening')?.estimatedBand ?? null;
    const readingBand =
      skillAverages.find((s) => s.skill === 'reading')?.estimatedBand ?? null;

    const bandRoadmap = {
      entryBand: roadmapEntryBand,
      currentBand: roadmapCurrentBand,
      targetBand: roadmapTargetBand,
      listeningBand,
      readingBand,
    };

    const studyPoints = ((studyDailyDocs as any[]) || [])
      .filter(
        (d) => typeof d?.dateVn === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.dateVn),
      )
      .map((d) => ({
        dateVn: d.dateVn as string,
        studySeconds: Math.max(0, Number(d.studySeconds ?? 0)),
      }));
    const activeStudyDateSet = new Set(
      studyPoints.filter((p) => p.studySeconds > 0).map((p) => p.dateVn),
    );
    const goalDates = await this.dailyGoalsService?.completedStudyDays?.(student._id as Types.ObjectId, todayKey);
    goalDates?.forEach(date => activeStudyDateSet.add(date));
    const { currentStreakDays, longestStreakDays: recordStreakDays } = computeStudyStreaks(
      studyPoints,
      todayKey,
      goalDates,
    );
    const streakSummary = {
      currentStreakDays,
      recordStreakDays,
      totalStudyDays: activeStudyDateSet.size,
    };

    const dueTodayCount = formattedAssignments.filter((a) => {
      if (a.passed) return false;
      const openMs = Date.parse(a.openAt);
      const dueMs = Date.parse(a.effectiveDueAt);
      if (!Number.isFinite(dueMs) || dueMs < nowMs) return false;
      if (Number.isFinite(openMs) && openMs > nowMs) return false;
      return formatVnDateTime(new Date(dueMs)).slice(0, 10) === todayKey;
    }).length;

    const maxExtensionsPerMonth = getRuntimeAcademicSettings().maxExtensionsPerMonth;
    const remainingExtensionQuota = Math.max(0, maxExtensionsPerMonth - extensionsUsedThisMonth);

    const activeMonthPenaltyPoints = Math.max(
      0,
      ((monthPenaltyDocs as any[]) || []).reduce((sum, p) => {
        if (p?.isReversed) return sum;
        const pts = Number(p?.deltaPoints ?? 0);
        return pts > 0 ? sum + pts : sum;
      }, 0),
    );

    const firstLesson =
      mappedLessons.find((l: any) => {
        const endMs = l.endAt ? Date.parse(l.endAt) : NaN;
        return !Number.isFinite(endMs) || nowMs <= endMs + 30 * 60_000;
      }) ?? null;
    const nextLesson = firstLesson
      ? (() => {
          const startMs = firstLesson.startAt ? Date.parse(firstLesson.startAt) : NaN;
          const endMs = firstLesson.endAt ? Date.parse(firstLesson.endAt) : NaN;
          const meetUnlocked =
            Number.isFinite(startMs) &&
            Number.isFinite(endMs) &&
            nowMs >= startMs - 15 * 60_000 &&
            nowMs <= endMs + 30 * 60_000;
          return {
            ...firstLesson,
            meetUnlocked,
            upcomingAfter: upcomingLessons.filter((l: any) => l.id !== firstLesson.id),
          };
        })()
      : null;

    return {
      todayExercises,
      upcomingDeadlines,
      upcomingLessons,
      recentScores,
      bandJourney,
      bandRoadmap,
      skillAverages,
      streakSummary,
      dueTodayCount,
      remainingExtensionQuota,
      activeMonthPenaltyPoints,
      nextLesson,
      todayDailyGoals,
      activePenaltiesCount,
      extensionsUsedThisMonth,
      maxExtensionsPerMonth,
      unreadNotificationsCount,
    };
  }

  private async findTeacherAssignableCourses(teacher: UserDocument, now = new Date()) {
    const rawCourses =
      (await leanIfAvailable(
        this.courseModel.find({
          ...(isAdminActor(teacher) ? {} : { teacherId: teacher._id }),
          status: { $in: [CourseStatus.ACTIVE, CourseStatus.UPCOMING] },
        }),
      ).exec()) || [];

    const endOfToday = createVnDailyBounds(now).deadlineAt;
    const seenCourseIds = new Set<string>();
    const courses: any[] = [];
    let activeCoursesCount = 0;

    for (const c of rawCourses as any[]) {
      if (!c?._id) continue;
      const idKey = extractObjectId(c._id);
      if (seenCourseIds.has(idKey)) continue;
      seenCourseIds.add(idKey);

      const effStatus = c.status
        ? effectiveCourseStatus(c, endOfToday)
        : CourseStatus.ACTIVE;
      if (effStatus !== CourseStatus.ACTIVE && effStatus !== CourseStatus.UPCOMING) {
        continue;
      }
      courses.push(c);
      if (effStatus === CourseStatus.ACTIVE) {
        activeCoursesCount += 1;
      }
    }

    return { courses, activeCoursesCount };
  }

  async getTeacherDashboard(teacher: UserDocument) {
    const now = new Date();

    const [{ courses, activeCoursesCount }, unreadNotificationsCount] = await Promise.all([
      this.findTeacherAssignableCourses(teacher, now),
      this.notificationModel.countDocuments({
        userId: teacher._id,
        isRead: false,
      }),
    ]);
    const courseIds = courses.map((c: any) => c._id as Types.ObjectId);

    if (courseIds.length === 0) {
      return {
        activeCoursesCount: 0,
        pendingExtensionsCount: 0,
        pendingTranslationsCount: 0,
        overdueStudentsCount: 0,
        unreadNotificationsCount,
        recentAssignments: [],
        upcomingLessons: [],
        atRiskStudents: [],
        unscheduledNextWeekCourses: [],
        classBandOverview: [],
      };
    }

    const [scopedCounts, lessonDocs, activeEnrollments, allCourseLessons] = await Promise.all([
      this.getTeacherScopedData(teacher, courseIds, true),
      leanIfAvailable(
        this.lessonModel
          .find({
            courseId: { $in: courseIds },
            deletedAt: null,
            status: { $ne: LessonStatus.CANCELLED },
            endAt: { $gte: now },
          })
          .sort({ startAt: 1 })
          .limit(10),
      ).exec(),
      typeof this.enrollmentModel?.find === 'function'
        ? (() => {
            const q = this.enrollmentModel.find({
              courseId: { $in: courseIds },
              status: EnrollmentStatus.ACTIVE,
            });
            const pop =
              typeof (q as any)?.populate === 'function'
                ? (q as any).populate('studentId', 'fullName email')
                : q;
            return this.execQuery<any[]>(leanIfAvailable(pop));
          })()
        : Promise.resolve([]),
      typeof this.lessonModel?.find === 'function'
        ? (() => {
            const q = this.lessonModel.find({
              courseId: { $in: courseIds },
              deletedAt: null,
              status: { $ne: LessonStatus.CANCELLED },
            });
            const sel =
              typeof (q as any)?.select === 'function'
                ? (q as any).select('courseId status deletedAt absentStudentIds')
                : q;
            return this.execQuery<any[]>(leanIfAvailable(sel));
          })()
        : Promise.resolve([]),
    ]);

    const courseTitleMap = new Map<string, string>();
    for (const c of courses as any[]) {
      if (c?._id != null) {
        courseTitleMap.set(extractObjectId(c._id), c.title || '');
      }
    }

    const recentAssignmentsDocs = [...scopedCounts.courseAssignments]
      .sort((a: any, b: any) => {
        const aTime = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const bTime = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        return bTime - aTime;
      })
      .slice(0, 10);

    const refs = await this.hydrateStudentAssignmentRefs(recentAssignmentsDocs);
    const allowedSkills = new Set(['reading', 'listening', 'vocabulary', 'grammar']);

    const nowMs = now.getTime();
    const recentAssignments = recentAssignmentsDocs.map((a: any) => {
      const openMs = a.openAt ? new Date(a.openAt).getTime() : 0;
      const dueMs = a.deadlineAt ? new Date(a.deadlineAt).getTime() : 0;
      let effectiveStatus = a.status;
      if (openMs && dueMs) {
        if (nowMs < openMs) {
          effectiveStatus = 'scheduled';
        } else if (nowMs >= openMs && nowMs < dueMs) {
          effectiveStatus = 'available';
        } else {
          effectiveStatus = 'expired';
        }
      }

      const rawExerciseId = a.exerciseId != null ? extractObjectId(a.exerciseId) : '';
      const rawExamTestId = a.examTestId != null ? extractObjectId(a.examTestId) : '';
      const exe =
        a.exerciseId &&
          typeof a.exerciseId === 'object' &&
          (a.exerciseId.title || a.exerciseId.type)
          ? a.exerciseId
          : rawExerciseId
            ? refs.exerciseMap.get(rawExerciseId)
            : undefined;
      const examTest =
        a.examTestId &&
          typeof a.examTestId === 'object' &&
          (a.examTestId.title || a.examTestId.skill)
          ? a.examTestId
          : (rawExamTestId ? refs.examTestMap.get(rawExamTestId) : undefined) ||
          (rawExerciseId ? refs.examTestMap.get(rawExerciseId) : undefined);
      const candidateSkill = String(
        exe?.type ?? examTest?.skill?.toLowerCase() ?? a.exerciseSnapshot?.type ?? 'reading',
      ).toLowerCase();
      const resolvedExerciseType = allowedSkills.has(candidateSkill) ? candidateSkill : 'reading';
      const courseIdStr = a.courseId != null ? extractObjectId(a.courseId) : '';
      const courseTitle =
        (a.courseId && typeof a.courseId === 'object' ? a.courseId.title : undefined) ||
        courseTitleMap.get(courseIdStr) ||
        '';

      return {
        id: extractObjectId(a._id),
        courseId: courseIdStr,
        courseTitle,
        title: a.title,
        exerciseId: rawExerciseId || rawExamTestId,
        exerciseType: resolvedExerciseType,
        assignedDate: a.assignedDate || formatVnDateTime(a.openAt).slice(0, 10),
        openAt: a.openAt ? new Date(a.openAt).toISOString() : '',
        dueAt: a.deadlineAt ? new Date(a.deadlineAt).toISOString() : '',
        status: effectiveStatus,
      };
    });

    const upcomingLessons = lessonDocs.map((l: any) =>
      this.mapLessonSummary(l, {
        title: courseTitleMap.get(extractObjectId(l.courseId)),
        teacherName: teacher.fullName,
      }),
    );

    const { atRiskStudents, unscheduledNextWeekCourses, classBandOverview } =
      await this.buildTeacherInsights({
        courses,
        courseTitleMap,
        courseAssignments: scopedCounts.courseAssignments,
        activeEnrollments: activeEnrollments || [],
        allCourseLessons: allCourseLessons || [],
        now,
      });

    return {
      activeCoursesCount,
      pendingExtensionsCount: scopedCounts.pendingExtensionsCount,
      pendingTranslationsCount: scopedCounts.pendingTranslationsCount,
      overdueStudentsCount: scopedCounts.overdueStudentsCount,
      unreadNotificationsCount,
      recentAssignments,
      upcomingLessons,
      atRiskStudents,
      unscheduledNextWeekCourses,
      classBandOverview,
    };
  }

  private async buildTeacherInsights(params: {
    courses: any[];
    courseTitleMap: Map<string, string>;
    courseAssignments: any[];
    activeEnrollments: any[];
    allCourseLessons: any[];
    now: Date;
  }) {
    const {
      courses,
      courseTitleMap,
      courseAssignments,
      activeEnrollments,
      allCourseLessons,
      now,
    } = params;
    const nowMs = now.getTime();
    const todayVn = formatVnDateTime(now).slice(0, 10);
    const [ty, tm, td] = todayVn.split('-').map(Number);
    const todayUtcDay = new Date(Date.UTC(ty, tm - 1, td)).getUTCDay();
    const daysUntilNextMonday = todayUtcDay === 0 ? 1 : 8 - todayUtcDay;
    const nextWeekStartKey = shiftVnDate(todayVn, daysUntilNextMonday);
    const nextWeekEndKey = shiftVnDate(nextWeekStartKey, 6);
    const fmtShort = (key: string) => `${key.slice(8, 10)}/${key.slice(5, 7)}`;
    const weekLabel = `${fmtShort(nextWeekStartKey)} - ${fmtShort(nextWeekEndKey)}`;

    const scheduledCourseIdsNextWeek = new Set<string>();
    const assignmentToCourseMap = new Map<string, string>();
    const assignmentIds: Types.ObjectId[] = [];
    for (const asg of courseAssignments || []) {
      if (asg?.status === 'archived' || asg?.status === 'draft') continue;
      const asgId = extractObjectId(asg?._id);
      const cid = extractObjectId(asg?.courseId);
      if (asgId && cid) {
        assignmentToCourseMap.set(asgId, cid);
      }
      if (asg?._id) {
        assignmentIds.push(asg._id as Types.ObjectId);
      }
      const dateKey =
        typeof asg?.assignedDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(asg.assignedDate)
          ? asg.assignedDate
          : asg?.openAt
            ? formatVnDateTime(new Date(asg.openAt)).slice(0, 10)
            : '';
      if (cid && dateKey >= nextWeekStartKey && dateKey <= nextWeekEndKey) {
        scheduledCourseIdsNextWeek.add(cid);
      }
    }

    const unscheduledNextWeekCourses: Array<{
      courseId: string;
      courseTitle: string;
      weekLabel: string;
    }> = [];
    for (const c of courses) {
      const cid = extractObjectId(c?._id);
      if (!cid) continue;
      if (c?.startAt && formatVnDateTime(new Date(c.startAt)).slice(0, 10) > nextWeekEndKey) {
        continue;
      }
      if (!scheduledCourseIdsNextWeek.has(cid)) {
        unscheduledNextWeekCourses.push({
          courseId: cid,
          courseTitle: courseTitleMap.get(cid) || c?.title || '',
          weekLabel,
        });
      }
    }

    const studentNameMap = new Map<string, string>();
    const studentIdsByCourse = new Map<string, Set<string>>();
    const enrolledPairs: Array<{ studentId: string; courseId: string }> = [];
    const seenPair = new Set<string>();
    const studentObjectIdMap = new Map<string, Types.ObjectId>();

    for (const enr of activeEnrollments) {
      const cid = extractObjectId(enr?.courseId);
      const sid = extractObjectId(enr?.studentId);
      if (!cid || !sid || !courseTitleMap.has(cid)) continue;
      if (enr?.studentId && typeof enr.studentId === 'object' && enr.studentId.fullName) {
        studentNameMap.set(sid, String(enr.studentId.fullName));
      }
      if (!studentObjectIdMap.has(sid) && Types.ObjectId.isValid(sid)) {
        studentObjectIdMap.set(sid, new Types.ObjectId(sid));
      }
      const cSet = studentIdsByCourse.get(cid) ?? new Set<string>();
      cSet.add(sid);
      studentIdsByCourse.set(cid, cSet);

      const pairKey = `${cid}:${sid}`;
      if (!seenPair.has(pairKey)) {
        seenPair.add(pairKey);
        enrolledPairs.push({ studentId: sid, courseId: cid });
      }
    }

    const studentObjectIds = Array.from(studentObjectIdMap.values());
    const missingNameIds = Array.from(studentObjectIdMap.entries())
      .filter(([sid]) => !studentNameMap.has(sid))
      .map(([, oid]) => oid);

    const { startOfMonth, endOfMonth } = createVnMonthBounds(now);
    const maxExtensionsPerMonth = getRuntimeAcademicSettings().maxExtensionsPerMonth;

    const [
      profiles,
      monthExtensions,
      studentAssignmentDocs,
      fetchedUsers,
    ] =
      studentObjectIds.length === 0
        ? [[], [], [], []]
        : await Promise.all([
            typeof this.studentProfileModel?.find === 'function'
              ? this.execQuery<any[]>(
                  leanIfAvailable(
                    this.studentProfileModel.find({ userId: { $in: studentObjectIds } }),
                  ),
                )
              : Promise.resolve([]),
            typeof this.extensionModel?.find === 'function'
              ? this.execQuery<any[]>(
                  leanIfAvailable(
                    this.extensionModel.find({
                      studentId: { $in: studentObjectIds },
                      createdAt: { $gte: startOfMonth, $lte: endOfMonth },
                    }),
                  ),
                )
              : Promise.resolve([]),
            assignmentIds.length > 0 && typeof this.studentAssignmentModel?.find === 'function'
              ? this.execQuery<any[]>(
                  leanIfAvailable(
                    this.studentAssignmentModel.find({
                      assignmentId: { $in: assignmentIds },
                      studentId: { $in: studentObjectIds },
                    }),
                  ),
                )
              : Promise.resolve([]),
            missingNameIds.length > 0 &&
            this.userModel &&
            typeof this.userModel.find === 'function'
              ? (() => {
                  const q = this.userModel.find({ _id: { $in: missingNameIds } });
                  const sel =
                    typeof (q as any)?.select === 'function'
                      ? (q as any).select('fullName')
                      : q;
                  return this.execQuery<any[]>(leanIfAvailable(sel));
                })()
              : Promise.resolve([]),
          ]);

    const saToCourseMap = new Map<string, string>();
    const dueSoonCountMap = new Map<string, number>();
    const studentAssignmentIds: Types.ObjectId[] = [];
    for (const sa of studentAssignmentDocs || []) {
      const sid = extractObjectId(sa?.studentId);
      const asgId = extractObjectId(sa?.assignmentId);
      const saId = extractObjectId(sa?._id);
      const cid = asgId ? assignmentToCourseMap.get(asgId) : undefined;
      if (saId && cid) {
        saToCourseMap.set(saId, cid);
        if (Types.ObjectId.isValid(saId)) {
          studentAssignmentIds.push(new Types.ObjectId(saId));
        }
      }
      if (!sid || !cid) continue;
      if (
        sa?.status === StudentAssignmentStatus.EXCUSED ||
        sa?.status === StudentAssignmentStatus.PASSED ||
        sa?.isTargetAchieved
      ) {
        continue;
      }
      const dueMs = sa?.effectiveDeadlineAt ? new Date(sa.effectiveDeadlineAt).getTime() : NaN;
      if (!sa.lastSubmittedAt && !sa.attemptsCount && sa.status !== StudentAssignmentStatus.SUBMITTED &&
          Number.isFinite(dueMs) && dueMs >= nowMs && dueMs <= nowMs + 24 * 3600_000) {
        const key = `${cid}:${sid}`;
        dueSoonCountMap.set(key, (dueSoonCountMap.get(key) ?? 0) + 1);
      }
    }

    const attemptScopeClauses: Record<string, unknown>[] = [];
    if (assignmentIds.length > 0) {
      attemptScopeClauses.push({ assignmentId: { $in: assignmentIds } });
    }
    if (studentAssignmentIds.length > 0) {
      attemptScopeClauses.push({ studentAssignmentId: { $in: studentAssignmentIds } });
    }

    const failedAttempts =
      studentObjectIds.length > 0 &&
      attemptScopeClauses.length > 0 &&
      this.examAttemptModel &&
      typeof this.examAttemptModel.find === 'function'
        ? await this.execQuery<any[]>(
            leanIfAvailable(
              this.examAttemptModel.find({
                studentId: { $in: studentObjectIds },
                status: {
                  $in: [
                    AttemptStatus.SUBMITTED,
                    AttemptStatus.AUTO_SUBMITTED,
                    AttemptStatus.EXPIRED,
                  ],
                },
                passed: false,
                $or: attemptScopeClauses,
              }),
            ),
          )
        : [];

    for (const u of fetchedUsers || []) {
      const uid = extractObjectId(u?._id);
      if (uid && u?.fullName) {
        studentNameMap.set(uid, String(u.fullName));
      }
    }

    const profileMap = new Map<string, any>();
    for (const p of profiles || []) {
      const uid = extractObjectId(p?.userId);
      if (uid) profileMap.set(uid, p);
    }

    const extensionsUsedMap = new Map<string, number>();
    for (const ext of monthExtensions || []) {
      const sid = extractObjectId(ext?.studentId);
      if (sid) extensionsUsedMap.set(sid, (extensionsUsedMap.get(sid) ?? 0) + 1);
    }

    const repeatedFailMap = new Map<string, number>();
    const failuresPerAssignment = new Map<string, number>();
    for (const att of failedAttempts || []) {
      if (att?.passed !== false) continue;
      const sid = extractObjectId(att?.studentId);
      if (!sid) continue;
      const asgId = att?.assignmentId ? extractObjectId(att.assignmentId) : '';
      const saId = att?.studentAssignmentId ? extractObjectId(att.studentAssignmentId) : '';
      const cid =
        (asgId ? assignmentToCourseMap.get(asgId) : undefined) ||
        (saId ? saToCourseMap.get(saId) : undefined);
      if (!cid) continue;
      const key = `${cid}:${sid}`;
      const task = key + ':' + (asgId || saId);
      const count = (failuresPerAssignment.get(task) ?? 0) + 1;
      failuresPerAssignment.set(task, count);
      repeatedFailMap.set(key, Math.max(count, repeatedFailMap.get(key) ?? 0));
    }

    const absenceCountMap = new Map<string, number>();
    for (const lesson of allCourseLessons || []) {
      if (lesson?.deletedAt || lesson?.status === LessonStatus.CANCELLED) continue;
      const cid = extractObjectId(lesson?.courseId);
      if (!cid) continue;
      const absentList =
        (lesson as { absentStudentIds?: unknown[] }).absentStudentIds ?? [];
      for (const rawId of absentList) {
        const sid = extractObjectId(rawId);
        if (!sid) continue;
        const key = `${cid}:${sid}`;
        absenceCountMap.set(key, (absenceCountMap.get(key) ?? 0) + 1);
      }
    }

    type AtRiskFlag = 'OUT_OF_EXTENSIONS' | 'REPEATED_FAIL' | 'HIGH_ABSENCE' | 'DUE_SOON';
    const flagPriority: Record<AtRiskFlag, number> = {
      OUT_OF_EXTENSIONS: 0,
      HIGH_ABSENCE: 1,
      REPEATED_FAIL: 2,
      DUE_SOON: 3,
    };

    const atRiskStudents: Array<{
      studentId: string;
      fullName: string;
      courseId: string;
      courseTitle: string;
      flag: AtRiskFlag;
      detailLabel: string;
    }> = [];

    for (const { studentId, courseId } of enrolledPairs) {
      const fullName = studentNameMap.get(studentId) || 'Học viên';
      const courseTitle = courseTitleMap.get(courseId) || '';
      const pairKey = `${courseId}:${studentId}`;

      const extUsed = extensionsUsedMap.get(studentId) ?? 0;
      if (maxExtensionsPerMonth > 0 && extUsed >= maxExtensionsPerMonth) {
        atRiskStudents.push({
          studentId,
          fullName,
          courseId,
          courseTitle,
          flag: 'OUT_OF_EXTENSIONS',
          detailLabel: `${extUsed}/${maxExtensionsPerMonth} lần gia hạn tháng này`,
        });
      }

      const failCount = repeatedFailMap.get(pairKey) ?? 0;
      if (failCount >= 3) {
        atRiskStudents.push({
          studentId,
          fullName,
          courseId,
          courseTitle,
          flag: 'REPEATED_FAIL',
          detailLabel: `${failCount} lần làm chưa đạt`,
        });
      }

      const absenceCount = absenceCountMap.get(pairKey) ?? 0;
      if (absenceCount >= 3) {
        atRiskStudents.push({
          studentId,
          fullName,
          courseId,
          courseTitle,
          flag: 'HIGH_ABSENCE',
          detailLabel: `Vắng ${absenceCount} buổi`,
        });
      }

      const dueSoonCount = dueSoonCountMap.get(pairKey) ?? 0;
      if (dueSoonCount > 0) {
        atRiskStudents.push({
          studentId,
          fullName,
          courseId,
          courseTitle,
          flag: 'DUE_SOON',
          detailLabel:
            dueSoonCount === 1
              ? '1 bài sắp đến hạn trong 24h'
              : `${dueSoonCount} bài sắp đến hạn trong 24h`,
        });
      }
    }

    atRiskStudents.sort((a, b) => flagPriority[a.flag] - flagPriority[b.flag]);
    const cappedAtRisk = atRiskStudents.slice(0, 50);

    const avgOrNull = (vals: number[]): number | null =>
      vals.length === 0
        ? null
        : Math.round((vals.reduce((s, v) => s + v, 0) / vals.length) * 10) / 10;

    const classBandOverview = courses.map((c: any) => {
      const cid = extractObjectId(c?._id);
      const sids = Array.from(studentIdsByCourse.get(cid) ?? []);
      const entryVals: number[] = [];
      const currentVals: number[] = [];
      const targetVals: number[] = [];
      const bucketCounts: Record<string, number> = {
        '< 5.0': 0,
        '5.0 - 5.5': 0,
        '6.0 - 6.5': 0,
        '7.0 - 7.5': 0,
        '8.0+': 0,
      };

      for (const sid of sids) {
        const p = profileMap.get(sid);
        if (typeof p?.entryBand === 'number') entryVals.push(p.entryBand);
        if (typeof p?.currentBand === 'number') {
          currentVals.push(p.currentBand);
          if (p.currentBand < 5.0) bucketCounts['< 5.0'] += 1;
          else if (p.currentBand < 6.0) bucketCounts['5.0 - 5.5'] += 1;
          else if (p.currentBand < 7.0) bucketCounts['6.0 - 6.5'] += 1;
          else if (p.currentBand < 8.0) bucketCounts['7.0 - 7.5'] += 1;
          else bucketCounts['8.0+'] += 1;
        }
        if (typeof p?.targetBand === 'number') targetVals.push(p.targetBand);
      }

      const entryAvg =
        entryVals.length > 0
          ? avgOrNull(entryVals)
          : typeof c?.startBand === 'number'
            ? c.startBand
            : null;
      const currentAvg = avgOrNull(currentVals);
      const targetAvg =
        targetVals.length > 0
          ? avgOrNull(targetVals)
          : typeof c?.targetBand === 'number'
            ? c.targetBand
            : null;

      return {
        courseId: cid,
        courseTitle: courseTitleMap.get(cid) || c?.title || '',
        entryAvg,
        currentAvg,
        targetAvg,
        buckets: Object.entries(bucketCounts).map(([bandLabel, count]) => ({
          bandLabel,
          count,
        })),
      };
    });

    return {
      atRiskStudents: cappedAtRisk,
      unscheduledNextWeekCourses,
      classBandOverview,
    };
  }

  async getStudentProfile(student: UserDocument) {
    const now = new Date();

    const [profile, enrolledCoursesCount, activePenaltiesCount, extensionsUsedThisMonth] =
      await Promise.all([
        leanIfAvailable(this.studentProfileModel.findOne({ userId: student._id })).exec(),
        this.enrollmentModel.countDocuments({
          studentId: student._id,
          status: EnrollmentStatus.ACTIVE,
        }),
        this.penaltyModel.countDocuments({
          studentId: student._id,
          deltaPoints: { $gt: 0 },
          isReversed: false,
        }),
        this.countMonthlyExtensionsUsed(student._id as Types.ObjectId, now),
      ]);

    return {
      user: {
        id: extractObjectId(student._id),
        email: student.email,
        fullName: student.fullName,
        roles: resolveUserRoles(student),
        role: student.role,
        status: student.status,
        timezone: 'Asia/Ho_Chi_Minh',
      },
      targetBand: profile?.targetBand ?? 7.0,
      entryBand: profile?.entryBand ?? null,
      currentBand: profile?.currentBand ?? null,
      enrolledCoursesCount,
      activePenaltiesCount,
      extensionsUsedThisMonth,
      maxExtensionsPerMonth: getRuntimeAcademicSettings().maxExtensionsPerMonth,
    };
  }

  async getTeacherProfile(teacher: UserDocument) {
    const { courses, activeCoursesCount } = await this.findTeacherAssignableCourses(
      teacher,
      new Date(),
    );
    const courseIds = courses.map((c: any) => c._id as Types.ObjectId);
    const scopedCounts = await this.getTeacherScopedData(teacher, courseIds, false);

    return {
      user: {
        id: extractObjectId(teacher._id),
        email: teacher.email,
        fullName: teacher.fullName,
        roles: resolveUserRoles(teacher),
        role: teacher.role,
        status: teacher.status,
        timezone: 'Asia/Ho_Chi_Minh',
      },
      specialization: 'IELTS Academic Reading & Listening',
      activeCoursesCount,
      pendingExtensionsCount: scopedCounts.pendingExtensionsCount,
      pendingTranslationsCount: scopedCounts.pendingTranslationsCount,
    };
  }

  async getPenaltySummary(studentId: string, actor?: UserDocument) {
    return this.getStudentPenalties(studentId, actor);
  }

  async getStudentPenalties(studentId: string, actor?: UserDocument) {
    if (!Types.ObjectId.isValid(studentId)) {
      throw new NotFoundException('Student not found');
    }

    const studentObjectId = new Types.ObjectId(studentId);
    const penaltyFilter: Record<string, any> = { studentId: studentObjectId };

    if (actor && !isAdminActor(actor)) {
      if (hasRole(actor, UserRole.TEACHER)) {
        const isSelfStudent =
          hasRole(actor, UserRole.STUDENT) && extractObjectId(actor._id) === studentId;
        if (!isSelfStudent) {
          const teacherCourses = await leanIfAvailable(
            this.courseModel.find({ teacherId: actor._id }),
          ).exec();
          const teacherCourseIds = teacherCourses.map((c: any) => c._id);
          if (teacherCourseIds.length === 0) {
            throw new ForbiddenException("You do not have access to this student's penalties");
          }
          const enrollment = await leanIfAvailable(
            this.enrollmentModel.findOne({
              courseId: { $in: teacherCourseIds },
              studentId: studentObjectId,
              status: EnrollmentStatus.ACTIVE,
            }),
          ).exec();
          if (!enrollment) {
            throw new ForbiddenException("You do not have access to this student's penalties");
          }

          let scopedSaIds: Types.ObjectId[] = [];
          if (typeof this.assignmentModel?.find === 'function') {
            const teacherAssignments =
              (await this.execQuery<any[]>(
                leanIfAvailable(this.assignmentModel.find({ courseId: { $in: teacherCourseIds } })),
              )) || [];
            const assignmentIds = teacherAssignments.map((a: any) => a._id);
            if (assignmentIds.length > 0 && typeof this.studentAssignmentModel?.find === 'function') {
              const scopedSaDocs =
                (await this.execQuery<any[]>(
                  leanIfAvailable(
                    this.studentAssignmentModel.find({
                      studentId: studentObjectId,
                      assignmentId: { $in: assignmentIds },
                    }),
                  ),
                )) || [];
              scopedSaIds = scopedSaDocs.map((sa: any) => sa._id);
            }
          }

          penaltyFilter.$or = [
            { studentAssignmentId: { $in: scopedSaIds } },
            { actorId: actor._id },
          ];
        }
      } else if (hasRole(actor, UserRole.STUDENT)) {
        if (extractObjectId(actor._id) !== studentId) {
          throw new ForbiddenException("You do not have access to this student's penalties");
        }
      } else {
        throw new ForbiddenException("You do not have access to this student's penalties");
      }
    }

    const penalties = await leanIfAvailable(
      this.penaltyModel.find(penaltyFilter).sort({ createdAt: -1 }),
    ).exec();

    const active = penalties.filter((p: any) => !p.isReversed && p.deltaPoints > 0);
    const totalPoints = Math.max(
      0,
      penalties.reduce((sum: number, p: any) => sum + p.deltaPoints, 0),
    );

    const records = penalties.map((p: any) => {
      const isReversed = Boolean(p.isReversed || p.deltaPoints < 0 || p.reversedTransactionId);
      const createdIso = p.createdAt ? new Date(p.createdAt).toISOString() : undefined;
      const reversedIso = p.reversedAt
        ? new Date(p.reversedAt).toISOString()
        : isReversed && p.updatedAt
          ? new Date(p.updatedAt).toISOString()
          : undefined;
      return {
        id: extractObjectId(p._id),
        studentId: extractObjectId(p.studentId),
        studentAssignmentId: p.studentAssignmentId ? extractObjectId(p.studentAssignmentId) : undefined,
        points: Math.abs(p.deltaPoints ?? 1),
        deltaPoints: p.deltaPoints,
        reason: p.reason,
        reversed: isReversed,
        isReversed,
        createdAt: createdIso,
        occurredAt: createdIso,
        reversedAt: reversedIso,
        reversalReason: p.reversalReason,
      };
    });

    return {
      totalPoints,
      totalActivePoints: totalPoints,
      activePenaltiesCount: active.length,
      records,
      items: records,
    };
  }
}
