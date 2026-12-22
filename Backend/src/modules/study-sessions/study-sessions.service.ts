import { DailyGoalsService } from '../daily-goals/daily-goals.service';
import {
  Injectable,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { formatVnDateTime } from 'src/common/utils/timezone.util';
import { leanIfAvailable } from 'src/common/utils/mongoose.util';
import { getEffectiveRoles } from 'src/common/utils/role.util';
import { Course, CourseDocument } from 'src/database/schemas/course.schema';
import {
  Enrollment,
  EnrollmentDocument,
} from 'src/database/schemas/enrollment.schema';
import { Lesson, LessonDocument } from 'src/database/schemas/lesson.schema';
import {
  EnrollmentStatus,
  LessonStatus,
  UserRole,
} from 'src/database/schemas/enums';
import {
  StudentProfile,
  StudentProfileDocument,
} from 'src/database/schemas/student-profile.schema';
import {
  StudentStudyDaily,
  StudentStudyDailyDocument,
} from 'src/database/schemas/student-study-daily.schema';
import {
  MockExamParticipation,
  MockExamParticipationDocument,
} from 'src/database/schemas/mock-exam-participation.schema';
import { UserDocument } from 'src/database/schemas/user.schema';
import {
  StudentStudyDetailQueryDto,
  StudyHeartbeatDto,
  TeacherStudySummaryQueryDto,
} from './dto/study-session.dto';

const MIN_HEARTBEAT_GAP_SECONDS = 15;
const MAX_HEARTBEAT_CREDIT_SECONDS = 90;
const DEFAULT_DETAIL_DAYS = 14;
const MAX_DETAIL_DAYS = 365;

function userHasAnyRole(
  user: UserDocument | null | undefined,
  ...allowed: UserRole[]
): boolean {
  const effectiveRoles = getEffectiveRoles(user);
  return effectiveRoles.some((r) => allowed.includes(r));
}

export function computeStudyStreaks(
  dailyPoints: DailyStudyPoint[],
  todayVn: string,
  goalDates: Set<string> = new Set(),
): { currentStreakDays: number; longestStreakDays: number } {
  const activeDates = Array.from(
    new Set(
      [...goalDates, ...dailyPoints
        .filter((p) => p.studySeconds > 0 && /^\d{4}-\d{2}-\d{2}$/.test(p.dateVn))
        .map((p) => p.dateVn)],
    ),
  ).sort();

  if (activeDates.length === 0) {
    return { currentStreakDays: 0, longestStreakDays: 0 };
  }

  const activeSet = new Set(activeDates);

  let currentStreakDays = 0;
  let cursor = activeSet.has(todayVn) ? todayVn : shiftVnDate(todayVn, -1);
  while (activeSet.has(cursor) && currentStreakDays < 1000) {
    currentStreakDays += 1;
    cursor = shiftVnDate(cursor, -1);
  }

  let longestStreakDays = 1;
  let run = 1;
  for (let i = 1; i < activeDates.length; i += 1) {
    if (shiftVnDate(activeDates[i - 1], 1) === activeDates[i]) {
      run += 1;
      if (run > longestStreakDays) {
        longestStreakDays = run;
      }
    } else {
      run = 1;
    }
  }

  return { currentStreakDays, longestStreakDays };
}

function extractObjectId(ref: unknown): string {
  if (!ref) return '';
  if (ref instanceof Types.ObjectId) return ref.toHexString();
  if (typeof ref === 'object' && ref !== null) {
    if (
      'toHexString' in ref &&
      typeof (ref as { toHexString?: unknown }).toHexString === 'function'
    ) {
      return (ref as { toHexString: () => string }).toHexString();
    }
    if ('_id' in ref) {
      return extractObjectId((ref as { _id: unknown })._id);
    }
  }
  return String(ref);
}

export function getVnDateString(date: Date): string {
  return formatVnDateTime(date).slice(0, 10);
}

export function shiftVnDate(dateVn: string, deltaDays: number): string {
  const [y, m, d] = dateVn.split('-').map(Number);
  const shifted = new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0));
  return formatVnDateTime(shifted).slice(0, 10);
}

export function computeStudyIntensity(studySeconds: number): 0 | 1 | 2 | 3 {
  if (studySeconds >= 2700) return 3;
  if (studySeconds >= 900) return 2;
  if (studySeconds >= 1) return 1;
  return 0;
}

function toIsoStringOrNull(value: unknown): string | null {
  if (!value) return null;
  const parsed = value instanceof Date ? value : new Date(value as string | number);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

export interface HeartbeatResult {
  accepted: boolean;
  creditedSeconds: number;
  todayStudySeconds: number;
  totalStudySeconds: number;
}

export interface DailyStudyPoint {
  dateVn: string;
  studySeconds: number;
}

export interface StudentStudyDetailResult {
  totalStudySeconds: number;
  todayStudySeconds: number;
  last7DaysStudySeconds: number;
  currentStreakDays: number;
  longestStreakDays: number;
  lastActiveAt: string | null;
  dailyBreakdown: DailyStudyPoint[];
}

export interface TeacherStudySummaryItem {
  studentId: string;
  totalStudySeconds: number;
  last7DaysStudySeconds: number;
  lastActiveAt: string | null;
}

export interface StudyHeatmapDayCell {
  dateVn: string;
  studySeconds: number;
  intensity: 0 | 1 | 2 | 3;
  hasMockExam: boolean;
  hasCancelledLesson: boolean;
  isToday: boolean;
}

export interface StudyStreakHeatmapResponse {
  month: string;
  currentStreakDays: number;
  recordStreakDays: number;
  totalStudyDays: number;
  monthStudyDays: number;
  days: StudyHeatmapDayCell[];
}

@Injectable()
export class StudySessionsService {
  constructor(
    @InjectModel(StudentStudyDaily.name)
    private readonly studyDailyModel: Model<StudentStudyDailyDocument>,
    @InjectModel(StudentProfile.name)
    private readonly studentProfileModel: Model<StudentProfileDocument>,
    @InjectModel(Course.name)
    private readonly courseModel: Model<CourseDocument>,
    @InjectModel(Enrollment.name)
    private readonly enrollmentModel: Model<EnrollmentDocument>,
    @Optional()
    @InjectModel(Lesson.name)
    private readonly lessonModel?: Model<LessonDocument>,
    @Optional()
    @InjectModel(MockExamParticipation.name)
    private readonly mockExamParticipationModel?: Model<MockExamParticipationDocument>,
    @Optional() private readonly goals?: DailyGoalsService,
  ) {}

  /**
   * Record an active student study heartbeat with server-side anti-inflation clamping:
   * - Rejects beats arriving < 15s after lastStudyHeartbeatAt without incrementing totals.
   * - Credits min(deltaSeconds, floor(elapsedSeconds), 90) atomically to StudentProfile and StudentStudyDaily.
   */
  async heartbeat(
    dto: StudyHeartbeatDto,
    student: UserDocument,
  ): Promise<HeartbeatResult> {
    if (
      (student?.role || Array.isArray((student as { roles?: unknown })?.roles)) &&
      !userHasAnyRole(student, UserRole.STUDENT)
    ) {
      throw new ForbiddenException('Only students can record study heartbeats');
    }

    const studentIdStr = extractObjectId(
      student?._id ?? (student as { id?: unknown })?.id,
    );
    if (!Types.ObjectId.isValid(studentIdStr)) {
      throw new BadRequestException('Invalid student identity');
    }

    if (!Number.isFinite(dto?.deltaSeconds) || dto.deltaSeconds < 1) {
      throw new BadRequestException('deltaSeconds must be at least 1');
    }

    const studentObjectId = new Types.ObjectId(studentIdStr);
    const now = new Date();
    const dateVn = getVnDateString(now);

    const profile = await this.studentProfileModel
      .findOne({ userId: studentObjectId })
      .exec();

    const currentTotalStudySeconds = profile?.totalStudySeconds ?? 0;
    const lastHeartbeatAt = profile?.lastStudyHeartbeatAt
      ? new Date(profile.lastStudyHeartbeatAt)
      : null;
    const elapsedSeconds = lastHeartbeatAt
      ? (now.getTime() - lastHeartbeatAt.getTime()) / 1000
      : null;

    if (elapsedSeconds !== null && elapsedSeconds < MIN_HEARTBEAT_GAP_SECONDS) {
      const daily = await this.studyDailyModel
        .findOne({ studentId: studentObjectId, dateVn })
        .exec();
      return {
        accepted: false,
        creditedSeconds: 0,
        todayStudySeconds: daily?.studySeconds ?? 0,
        totalStudySeconds: currentTotalStudySeconds,
      };
    }

    const requestedSeconds = Math.floor(dto.deltaSeconds);
    const elapsedCap =
      elapsedSeconds !== null ? Math.floor(elapsedSeconds) : requestedSeconds;
    const creditedSeconds = Math.max(
      1,
      Math.min(requestedSeconds, elapsedCap, MAX_HEARTBEAT_CREDIT_SECONDS),
    );

    const cutoffDate = new Date(now.getTime() - MIN_HEARTBEAT_GAP_SECONDS * 1000);
    const atomicFilter = {
      userId: studentObjectId,
      $or: [
        { lastStudyHeartbeatAt: { $lte: cutoffDate } },
        { lastStudyHeartbeatAt: { $exists: false } },
        { lastStudyHeartbeatAt: null },
      ],
    };

    let updatedProfile: StudentProfileDocument | null = null;
    try {
      updatedProfile = await this.studentProfileModel
        .findOneAndUpdate(
          atomicFilter,
          {
            $inc: { totalStudySeconds: creditedSeconds },
            $set: { lastStudyHeartbeatAt: now },
          },
          { upsert: !profile, new: true },
        )
        .exec();
    } catch (err: any) {
      // Concurrent first-beat upsert race on unique userId index -> treat as deduplicated beat
      if (err?.code !== 11000) {
        throw err;
      }
    }

    if (!updatedProfile) {
      const [latestProfile, daily] = await Promise.all([
        this.studentProfileModel.findOne({ userId: studentObjectId }).exec(),
        this.studyDailyModel
          .findOne({ studentId: studentObjectId, dateVn })
          .exec(),
      ]);
      return {
        accepted: false,
        creditedSeconds: 0,
        todayStudySeconds: daily?.studySeconds ?? 0,
        totalStudySeconds:
          latestProfile?.totalStudySeconds ?? currentTotalStudySeconds,
      };
    }

    const updatedDaily = await this.studyDailyModel
      .findOneAndUpdate(
        { studentId: studentObjectId, dateVn },
        {
          $inc: { studySeconds: creditedSeconds, heartbeatCount: 1 },
          $set: { lastHeartbeatAt: now },
        },
        { upsert: true, new: true },
      )
      .exec();

    return {
      accepted: true,
      creditedSeconds,
      todayStudySeconds: updatedDaily?.studySeconds ?? creditedSeconds,
      totalStudySeconds:
        updatedProfile.totalStudySeconds ??
        currentTotalStudySeconds + creditedSeconds,
    };
  }

  /**
   * Return study-time totals, streaks, and configurable VN calendar breakdown (default 14d, up to 365d).
   */
  async getMySummary(
    student: UserDocument,
    query?: StudentStudyDetailQueryDto,
  ): Promise<StudentStudyDetailResult> {
    if (
      (student?.role || Array.isArray((student as { roles?: unknown })?.roles)) &&
      !userHasAnyRole(student, UserRole.STUDENT, UserRole.ADMIN)
    ) {
      throw new ForbiddenException(
        'Only students can view personal study summary',
      );
    }

    const studentIdStr = extractObjectId(
      student?._id ?? (student as { id?: unknown })?.id,
    );
    if (!Types.ObjectId.isValid(studentIdStr)) {
      throw new BadRequestException('Invalid student identity');
    }

    const days = Math.min(
      MAX_DETAIL_DAYS,
      Math.max(7, Number(query?.days) || DEFAULT_DETAIL_DAYS),
    );

    return this.buildStudentDetail(new Types.ObjectId(studentIdStr), days);
  }

  /**
   * Return study-time summary items across active enrolled students scoped by actor role.
   */
  async getTeacherSummary(
    query: TeacherStudySummaryQueryDto,
    actor: UserDocument,
  ): Promise<{ items: TeacherStudySummaryItem[] }> {
    if (!userHasAnyRole(actor, UserRole.TEACHER, UserRole.ADMIN)) {
      throw new ForbiddenException('Insufficient permissions');
    }

    const isAdmin = userHasAnyRole(actor, UserRole.ADMIN);
    const actorIdStr = extractObjectId(
      actor._id ?? (actor as { id?: unknown }).id,
    );

    let studentObjectIds: Types.ObjectId[] = [];
    let profiles: StudentProfileDocument[] | null = null;

    if (!isAdmin) {
      if (!Types.ObjectId.isValid(actorIdStr)) {
        throw new BadRequestException('Invalid teacher identity');
      }

      const courseIds = await this.resolveTeacherCourseIds(
        actorIdStr,
        query?.courseId,
      );
      if (courseIds.length === 0) {
        return { items: [] };
      }

      studentObjectIds = await this.getActiveStudentIdsForCourses(courseIds);
    } else if (query?.courseId) {
      if (!Types.ObjectId.isValid(query.courseId)) {
        throw new BadRequestException('Invalid course ID');
      }
      const courseObjectId = new Types.ObjectId(query.courseId);
      const course = await this.courseModel.findById(courseObjectId).exec();
      if (!course) {
        throw new NotFoundException('Course not found');
      }
      studentObjectIds = await this.getActiveStudentIdsForCourses([
        courseObjectId,
      ]);
    } else {
      profiles = await this.studentProfileModel.find({}).exec();
      studentObjectIds = this.dedupeObjectIds(
        (profiles || []).map((p) => p.userId),
      );
    }

    if (studentObjectIds.length === 0) {
      return { items: [] };
    }

    const now = new Date();
    const todayVn = getVnDateString(now);
    const last7StartVn = shiftVnDate(todayVn, -6);

    const [loadedProfiles, dailyDocs] = await Promise.all([
      profiles
        ? Promise.resolve(profiles)
        : this.studentProfileModel
            .find({ userId: { $in: studentObjectIds } })
            .exec(),
      this.studyDailyModel
        .find({
          studentId: { $in: studentObjectIds },
          dateVn: { $gte: last7StartVn, $lte: todayVn },
        })
        .exec(),
    ]);

    const profileMap = new Map<string, StudentProfileDocument>();
    for (const profile of loadedProfiles || []) {
      const sid = extractObjectId(profile.userId);
      if (sid) {
        profileMap.set(sid, profile);
      }
    }

    const last7Map = new Map<string, number>();
    for (const doc of dailyDocs || []) {
      if (doc.dateVn < last7StartVn || doc.dateVn > todayVn) continue;
      const sid = extractObjectId(doc.studentId);
      if (!sid) continue;
      last7Map.set(sid, (last7Map.get(sid) ?? 0) + (doc.studySeconds ?? 0));
    }

    const items: TeacherStudySummaryItem[] = studentObjectIds.map((id) => {
      const studentId = id.toHexString();
      const profile = profileMap.get(studentId);
      return {
        studentId,
        totalStudySeconds: profile?.totalStudySeconds ?? 0,
        last7DaysStudySeconds: last7Map.get(studentId) ?? 0,
        lastActiveAt: toIsoStringOrNull(profile?.lastStudyHeartbeatAt),
      };
    });

    return { items };
  }

  /**
   * Return detailed daily breakdown for a student, verifying teacher ownership via active enrollment.
   */
  async getStudentDetail(
    studentId: string,
    query: StudentStudyDetailQueryDto,
    actor: UserDocument,
  ): Promise<StudentStudyDetailResult> {
    if (!Types.ObjectId.isValid(studentId)) {
      throw new BadRequestException('Invalid student ID');
    }

    if (!userHasAnyRole(actor, UserRole.TEACHER, UserRole.ADMIN)) {
      throw new ForbiddenException('Insufficient permissions');
    }

    const studentObjectId = new Types.ObjectId(studentId);

    if (!userHasAnyRole(actor, UserRole.ADMIN)) {
      const actorIdStr = extractObjectId(
        actor._id ?? (actor as { id?: unknown }).id,
      );
      if (!Types.ObjectId.isValid(actorIdStr)) {
        throw new BadRequestException('Invalid teacher identity');
      }

      const teacherCourses = await this.courseModel
        .find({ teacherId: new Types.ObjectId(actorIdStr) })
        .exec();
      const teacherCourseIds = this.dedupeObjectIds(
        (teacherCourses || []).map((c) => c._id),
      );
      if (teacherCourseIds.length === 0) {
        throw new ForbiddenException(
          'You can only view study details for students enrolled in your courses',
        );
      }

      const enrollment = await this.enrollmentModel
        .findOne({
          courseId: { $in: teacherCourseIds },
          studentId: studentObjectId,
          status: EnrollmentStatus.ACTIVE,
        })
        .exec();

      if (!enrollment) {
        throw new ForbiddenException(
          'You can only view study details for students enrolled in your courses',
        );
      }
    }

    const days = Math.min(
      MAX_DETAIL_DAYS,
      Math.max(7, Number(query?.days) || DEFAULT_DETAIL_DAYS),
    );
    return this.buildStudentDetail(studentObjectId, days);
  }

  private async resolveTeacherCourseIds(
    teacherIdStr: string,
    courseId?: string,
  ): Promise<Types.ObjectId[]> {
    if (courseId) {
      if (!Types.ObjectId.isValid(courseId)) {
        throw new BadRequestException('Invalid course ID');
      }
      const course = await this.courseModel
        .findById(new Types.ObjectId(courseId))
        .exec();
      if (!course) {
        throw new NotFoundException('Course not found');
      }
      if (extractObjectId(course.teacherId) !== teacherIdStr) {
        throw new ForbiddenException(
          'You can only view study time for students in your own courses',
        );
      }
      return [new Types.ObjectId(extractObjectId(course._id))];
    }

    const courses = await this.courseModel
      .find({ teacherId: new Types.ObjectId(teacherIdStr) })
      .exec();
    return this.dedupeObjectIds((courses || []).map((c) => c._id));
  }

  private async getActiveStudentIdsForCourses(
    courseIds: Types.ObjectId[],
  ): Promise<Types.ObjectId[]> {
    const enrollments = await this.enrollmentModel
      .find({
        courseId: { $in: courseIds },
        status: EnrollmentStatus.ACTIVE,
      })
      .exec();
    return this.dedupeObjectIds((enrollments || []).map((e) => e.studentId));
  }

  private dedupeObjectIds(refs: unknown[]): Types.ObjectId[] {
    const unique: Types.ObjectId[] = [];
    const seen = new Set<string>();
    for (const ref of refs) {
      const idStr = extractObjectId(ref);
      if (idStr && Types.ObjectId.isValid(idStr) && !seen.has(idStr)) {
        seen.add(idStr);
        unique.push(new Types.ObjectId(idStr));
      }
    }
    return unique;
  }

  private async buildStudentDetail(
    studentObjectId: Types.ObjectId,
    days: number,
  ): Promise<StudentStudyDetailResult> {
    const now = new Date();
    const todayVn = getVnDateString(now);
    const windowStartVn = shiftVnDate(todayVn, -(days - 1));
    const last7StartVn = shiftVnDate(todayVn, -6);

    const [profile, dailyDocs] = await Promise.all([
      this.studentProfileModel.findOne({ userId: studentObjectId }).exec(),
      this.studyDailyModel
        .find({
          studentId: studentObjectId,
          dateVn: { $gte: windowStartVn, $lte: todayVn },
        })
        .sort({ dateVn: 1 })
        .exec(),
    ]);

    const sortedDocs = (dailyDocs || [])
      .filter((doc) => doc.dateVn >= windowStartVn && doc.dateVn <= todayVn)
      .sort((a, b) => a.dateVn.localeCompare(b.dateVn));

    let todayStudySeconds = 0;
    let last7DaysStudySeconds = 0;

    const dailyBreakdown: DailyStudyPoint[] = sortedDocs.map((doc) => {
      const studySeconds = doc.studySeconds ?? 0;
      if (doc.dateVn === todayVn) {
        todayStudySeconds += studySeconds;
      }
      if (doc.dateVn >= last7StartVn) {
        last7DaysStudySeconds += studySeconds;
      }
      return {
        dateVn: doc.dateVn,
        studySeconds,
      };
    });

    const { currentStreakDays, longestStreakDays } = computeStudyStreaks(
      dailyBreakdown,
      todayVn,
      await this.goals?.completedStudyDays(studentObjectId, todayVn, windowStartVn),
    );

    return {
      totalStudySeconds: profile?.totalStudySeconds ?? 0,
      todayStudySeconds,
      last7DaysStudySeconds,
      currentStreakDays,
      longestStreakDays,
      lastActiveAt: toIsoStringOrNull(profile?.lastStudyHeartbeatAt),
      dailyBreakdown,
    };
  }

  /**
   * Return monthly study streak heatmap calendar in Asia/Ho_Chi_Minh (+07:00).
   */
  async getStreakHeatmap(
    studentId: string | Types.ObjectId,
    month?: string,
    referenceNow: Date = new Date(),
  ): Promise<StudyStreakHeatmapResponse> {
    const studentIdStr = extractObjectId(studentId);
    if (!Types.ObjectId.isValid(studentIdStr)) {
      throw new BadRequestException('Invalid student identity');
    }

    const todayVn = getVnDateString(referenceNow);
    const resolvedMonth = (month && month.trim()) || todayVn.slice(0, 7);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(resolvedMonth)) {
      throw new BadRequestException('month must be in YYYY-MM format');
    }

    const [yearStr, monthStr] = resolvedMonth.split('-');
    const year = Number(yearStr);
    const monthNum = Number(monthStr);
    const daysInMonth = new Date(Date.UTC(year, monthNum, 0)).getUTCDate();
    const monthStartUtc = new Date(Date.UTC(year, monthNum - 1, 1, 0, 0, 0, 0) - 7 * 3600_000);
    const monthEndUtc = new Date(
      Date.UTC(year, monthNum - 1, daysInMonth, 23, 59, 59, 999) - 7 * 3600_000,
    );

    const studentObjectId = new Types.ObjectId(studentIdStr);
    const execSafe = async <T>(query: any): Promise<T> => {
      if (!query) return query;
      return typeof query.exec === 'function' ? await query.exec() : await query;
    };

    const rawDailyQuery = this.studyDailyModel.find({ studentId: studentObjectId });
    const selectedDailyQuery =
      typeof (rawDailyQuery as any)?.select === 'function'
        ? (rawDailyQuery as any).select('dateVn studySeconds')
        : rawDailyQuery;
    const sortedDailyQuery =
      typeof (selectedDailyQuery as any)?.sort === 'function'
        ? (selectedDailyQuery as any).sort({ dateVn: 1 })
        : selectedDailyQuery;

    const rawEnrollmentsQuery = this.enrollmentModel.find({
      studentId: studentObjectId,
      status: EnrollmentStatus.ACTIVE,
    });
    const selectedEnrollmentsQuery =
      typeof (rawEnrollmentsQuery as any)?.select === 'function'
        ? (rawEnrollmentsQuery as any).select('courseId')
        : rawEnrollmentsQuery;

    const [dailyDocs, enrollments] = await Promise.all([
      execSafe<Array<{ dateVn?: string; studySeconds?: number }>>(
        leanIfAvailable(sortedDailyQuery),
      ),
      execSafe<Array<{ courseId?: unknown }>>(leanIfAvailable(selectedEnrollmentsQuery)),
    ]);

    const secondsByDate = new Map<string, number>();
    const allPoints: DailyStudyPoint[] = [];
    for (const doc of dailyDocs || []) {
      const dateVn = typeof doc?.dateVn === 'string' ? doc.dateVn : '';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateVn)) continue;
      const secs = Math.max(0, Number(doc?.studySeconds ?? 0));
      secondsByDate.set(dateVn, (secondsByDate.get(dateVn) ?? 0) + secs);
    }
    for (const [dateVn, studySeconds] of secondsByDate.entries()) {
      allPoints.push({ dateVn, studySeconds });
    }

    const goalDates = await this.goals?.completedStudyDays(studentObjectId, todayVn) ?? new Set<string>();
    const totalStudyDays = new Set([...goalDates, ...allPoints.filter(p => p.studySeconds > 0).map(p => p.dateVn)]).size;
    const { currentStreakDays, longestStreakDays: recordStreakDays } = computeStudyStreaks(
      allPoints,
      todayVn,
      goalDates,
    );

    const enrolledCourseIds = this.dedupeObjectIds(
      (enrollments || []).map((e) => e.courseId),
    );
    const cancelledDateSet = new Set<string>();
    if (
      enrolledCourseIds.length > 0 &&
      this.lessonModel &&
      typeof this.lessonModel.find === 'function'
    ) {
      const lessonQuery = this.lessonModel.find({
        courseId: { $in: enrolledCourseIds },
        status: LessonStatus.CANCELLED,
        deletedAt: null,
        startAt: { $gte: monthStartUtc, $lte: monthEndUtc },
      });
      const selectedLessonQuery =
        typeof (lessonQuery as any)?.select === 'function'
          ? (lessonQuery as any).select('startAt status deletedAt')
          : lessonQuery;
      const cancelledLessons = await execSafe<Array<{ startAt?: Date | string; status?: string; deletedAt?: Date | null }>>(
        leanIfAvailable(selectedLessonQuery),
      );
      for (const lesson of cancelledLessons || []) {
        if (lesson?.status && lesson.status !== LessonStatus.CANCELLED) continue;
        if (lesson?.deletedAt) continue;
        if (!lesson?.startAt) continue;
        const parsed = new Date(lesson.startAt);
        if (!Number.isNaN(parsed.getTime())) {
          cancelledDateSet.add(getVnDateString(parsed));
        }
      }
    }

    const mockExamDateSet = new Set<string>();
    if (
      this.mockExamParticipationModel &&
      typeof this.mockExamParticipationModel.find === 'function'
    ) {
      const mockQuery = this.mockExamParticipationModel.find({
        studentId: studentObjectId,
        $or: [
          { startedAt: { $gte: monthStartUtc, $lte: monthEndUtc } },
          { completedAt: { $gte: monthStartUtc, $lte: monthEndUtc } },
        ],
      });
      const selectedMockQuery =
        typeof (mockQuery as any)?.select === 'function'
          ? (mockQuery as any).select('startedAt completedAt')
          : mockQuery;
      const mockParticipations = await execSafe<
        Array<{ startedAt?: Date | string; completedAt?: Date | string | null }>
      >(leanIfAvailable(selectedMockQuery));
      for (const p of mockParticipations || []) {
        if (p?.startedAt) {
          const d = new Date(p.startedAt);
          if (!Number.isNaN(d.getTime())) mockExamDateSet.add(getVnDateString(d));
        }
        if (p?.completedAt) {
          const d = new Date(p.completedAt);
          if (!Number.isNaN(d.getTime())) mockExamDateSet.add(getVnDateString(d));
        }
      }
    }

    const days: StudyHeatmapDayCell[] = [];
    let monthStudyDays = 0;
    for (let day = 1; day <= daysInMonth; day += 1) {
      const dateVn = `${resolvedMonth}-${String(day).padStart(2, '0')}`;
      const studySeconds = secondsByDate.get(dateVn) ?? 0;
      if (studySeconds > 0 || goalDates.has(dateVn)) {
        monthStudyDays += 1;
      }
      days.push({
        dateVn,
        studySeconds,
        intensity: !studySeconds && goalDates.has(dateVn) ? 1 : computeStudyIntensity(studySeconds),
        hasMockExam: mockExamDateSet.has(dateVn),
        hasCancelledLesson: cancelledDateSet.has(dateVn),
        isToday: dateVn === todayVn,
      });
    }

    return {
      month: resolvedMonth,
      currentStreakDays,
      recordStreakDays,
      totalStudyDays,
      monthStudyDays,
      days,
    };
  }
}
