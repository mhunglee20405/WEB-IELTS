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
import {
  CourseStatus,
  EnrollmentStatus,
  ExtensionRequestStatus,
  LessonStatus,
  StudentAssignmentStatus,
  TranslationSubmissionStatus,
  UserRole,
} from 'src/database/schemas/enums';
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
    return this.extensionModel.countDocuments({
      studentId,
      createdAt: { $gte: startOfMonth, $lte: endOfMonth },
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

      const [lessonDocs, enrolledCourses] = await Promise.all([
        leanIfAvailable(
          this.lessonModel
            .find({
              courseId: { $in: enrolledCourseIds },
              deletedAt: null,
              status: { $ne: LessonStatus.CANCELLED },
              endAt: { $gte: now },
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

    const fetchCountsAndProfileBranch = () =>
      Promise.all([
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
      ]);

    const [
      { validSaDocs, refs },
      { lessonDocs, enrolledCourses },
      [activePenaltiesCount, extensionsUsedThisMonth, unreadNotificationsCount, studentProfile],
    ] = await Promise.all([
      fetchAssignmentsBranch(),
      fetchLessonsAndCoursesBranch(),
      fetchCountsAndProfileBranch(),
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
    const upcomingLessons = lessonDocs.map((l: any) =>
      this.mapLessonSummary(l, courseMetaMap.get(extractObjectId(l.courseId))),
    );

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
      typeof primaryCourse?.startBand === 'number'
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

    return {
      todayExercises,
      upcomingDeadlines,
      upcomingLessons,
      recentScores,
      bandJourney,
      skillAverages,
      activePenaltiesCount,
      extensionsUsedThisMonth,
      maxExtensionsPerMonth: getRuntimeAcademicSettings().maxExtensionsPerMonth,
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
      };
    }

    const [scopedCounts, lessonDocs] = await Promise.all([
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

    return {
      activeCoursesCount,
      pendingExtensionsCount: scopedCounts.pendingExtensionsCount,
      pendingTranslationsCount: scopedCounts.pendingTranslationsCount,
      overdueStudentsCount: scopedCounts.overdueStudentsCount,
      unreadNotificationsCount,
      recentAssignments,
      upcomingLessons,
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
