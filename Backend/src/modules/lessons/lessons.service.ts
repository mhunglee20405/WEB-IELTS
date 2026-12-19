import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  UnprocessableEntityException,
  Optional,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Lesson, LessonDocument } from 'src/database/schemas/lesson.schema';
import { Course, CourseDocument } from 'src/database/schemas/course.schema';
import { Enrollment, EnrollmentDocument } from 'src/database/schemas/enrollment.schema';
import { User, UserDocument } from 'src/database/schemas/user.schema';
import { Assignment, AssignmentDocument } from 'src/database/schemas/assignment.schema';
import {
  StudentAssignment,
  StudentAssignmentDocument,
} from 'src/database/schemas/student-assignment.schema';
import {
  MockExamSession,
  MockExamSessionDocument,
} from 'src/database/schemas/mock-exam-session.schema';
import {
  AssignmentStatus,
  CourseStatus,
  EnrollmentStatus,
  LessonStatus,
  LessonType,
  MockExamSessionStatus,
  StudentAssignmentStatus,
  UserRole,
} from 'src/database/schemas/enums';
import { TIMEZONE_VN } from 'src/common/constants';
import { createVnMonthBounds, formatVnDateTime } from 'src/common/utils/timezone.util';
import { hasRole, isAdminActor } from 'src/common/utils/role.util';
import { CoursesService, extractObjectId } from '../courses/courses.service';
import { CreateLessonDto } from './dto/create-lesson.dto';
import { UpdateLessonDto } from './dto/update-lesson.dto';
import { LessonQueryDto } from './dto/lesson-query.dto';
import {
  CalendarFeedQueryDto,
  CancelLessonDto,
  UpdateLessonAttendanceDto,
} from './dto/lesson-attendance.dto';

export interface LessonResponse {
  id: string;
  courseId: unknown;
  courseTitle?: string;
  teacherName?: string;
  title: string;
  startAt: Date;
  endAt: Date;
  startTime: string;
  endTime: string;
  startAtVn: string;
  endAtVn: string;
  timezone: string;
  meetUrl?: string;
  content?: string;
  description?: string;
  type: string;
  status: LessonStatus;
  absentStudentIds?: string[];
  attendanceUpdatedAt?: Date;
  attendanceUpdatedBy?: string;
  cancelReason?: string;
  makeupForLessonId?: string;
  isMakeup?: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface CancelLessonResponse extends LessonResponse {
  makeupLesson?: LessonResponse | null;
}

export interface LessonAttendanceStudent {
  studentId: string;
  fullName: string;
  isAbsent: boolean;
}

export interface LessonAttendanceSummary {
  lessonId: string;
  courseId: string;
  title: string;
  status: LessonStatus;
  presentCount: number;
  absentCount: number;
  attendanceUpdatedAt?: string | null;
  attendanceUpdatedBy?: string | null;
  students: LessonAttendanceStudent[];
}

export interface UnifiedCalendarEvent {
  id: string;
  kind: 'LESSON' | 'ASSIGNMENT_DEADLINE' | 'MOCK_EXAM';
  startAt: string;
  endAt?: string;
  courseId?: string;
  courseTitle?: string;
  title: string;
  status: string;
  meetUrl?: string | null;
  meetUnlocked?: boolean;
  isMakeup?: boolean;
  attendanceState?: 'PRESENT' | 'ABSENT' | 'CANCELLED' | 'UPCOMING';
  ctaHref?: string;
  ctaLabel?: string;
}

export interface UnifiedCalendarFeedResponse {
  from: string;
  to: string;
  events: UnifiedCalendarEvent[];
}

function toIdString(ref: unknown): string {
  if (!ref) return '';
  if (typeof ref === 'string') return ref;
  if (ref instanceof Types.ObjectId) return ref.toHexString();
  if (typeof ref === 'object' && '_id' in ref) {
    return toIdString((ref as { _id: unknown })._id);
  }
  return String(ref);
}

const MEET_UNLOCK_BEFORE_MS = 15 * 60_000;
const MEET_UNLOCK_AFTER_MS = 30 * 60_000;

export interface PaginatedLessons {
  items: LessonResponse[];
  total: number;
  page: number;
  limit: number;
}

/**
 * Compute real-time lesson lifecycle status from timestamps.
 * Explicit cancellation and completion take precedence over the schedule.
 */
export function computeEffectiveLessonStatus(
  persistedStatus: LessonStatus | string | undefined,
  startAt: Date | string | undefined,
  endAt: Date | string | undefined,
  now: Date = new Date(),
): LessonStatus {
  if (persistedStatus === LessonStatus.CANCELLED || persistedStatus === LessonStatus.COMPLETED) {
    return persistedStatus;
  }

  const startMs = startAt instanceof Date ? startAt.getTime() : Date.parse(String(startAt ?? ''));
  const endMs = endAt instanceof Date ? endAt.getTime() : Date.parse(String(endAt ?? ''));

  if (!Number.isNaN(startMs) && !Number.isNaN(endMs)) {
    const nowMs = now.getTime();
    if (nowMs >= endMs) {
      return LessonStatus.COMPLETED;
    }
    if (nowMs >= startMs) {
      return LessonStatus.LIVE;
    }
    return LessonStatus.SCHEDULED;
  }

  return (persistedStatus as LessonStatus) ?? LessonStatus.SCHEDULED;
}

@Injectable()
export class LessonsService {
  constructor(
    @InjectModel(Lesson.name) private lessonModel: Model<LessonDocument>,
    @InjectModel(Course.name) private courseModel: Model<CourseDocument>,
    @InjectModel(Enrollment.name) private enrollmentModel: Model<EnrollmentDocument>,
    private readonly coursesService: CoursesService,
    @Optional() @InjectModel(User.name) private userModel?: Model<UserDocument>,
    @Optional() @InjectModel(Assignment.name) private assignmentModel?: Model<AssignmentDocument>,
    @Optional()
    @InjectModel(StudentAssignment.name)
    private studentAssignmentModel?: Model<StudentAssignmentDocument>,
    @Optional()
    @InjectModel(MockExamSession.name)
    private mockExamSessionModel?: Model<MockExamSessionDocument>,
  ) {}

  async create(
    courseId: string,
    dto: CreateLessonDto,
    actor: UserDocument,
  ): Promise<LessonResponse> {
    if (!Types.ObjectId.isValid(courseId)) throw new NotFoundException('Course not found');

    const course = await this.courseModel.findById(courseId).exec();
    if (!course) throw new NotFoundException('Course not found');

    if (!isAdminActor(actor)) {
      if (!hasRole(actor, UserRole.TEACHER)) {
        throw new ForbiddenException('Students cannot manage lessons');
      }
      this.coursesService.assertTeacherOwns(course, extractObjectId(actor._id));
    }

    if (course.status === CourseStatus.ARCHIVED) {
      throw new UnprocessableEntityException('Cannot create lessons in an archived course');
    }

    const rawStart = dto.startAt || dto.startTime;
    const rawEnd = dto.endAt || dto.endTime;
    if (!rawStart || !rawEnd) {
      throw new BadRequestException('startAt (or startTime) and endAt (or endTime) are required');
    }
    const startAt = new Date(rawStart);
    const endAt = new Date(rawEnd);
    this.validateTimeRange(startAt, endAt);

    const lesson = new this.lessonModel({
      courseId: new Types.ObjectId(courseId),
      title: dto.title,
      startAt,
      endAt,
      meetUrl: dto.meetUrl,
      content: dto.content || dto.description,
      type: dto.type ?? (dto.meetUrl ? LessonType.LIVE_MEET : LessonType.WORKSHOP),
      status: dto.status ?? LessonStatus.SCHEDULED,
    });

    const saved = await lesson.save();
    return this.mapLesson(saved);
  }

  async findByCourse(
    courseId: string,
    actor: UserDocument,
    query: LessonQueryDto,
  ): Promise<PaginatedLessons> {
    await this.coursesService.verifyCourseAccess(courseId, actor);

    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const filter = this.buildFilter({ ...query, courseId });

    const [docs, total] = await Promise.all([
      this.lessonModel
        .find(filter)
        .skip((page - 1) * limit)
        .limit(limit)
        .sort({ startAt: 1 })
        .exec(),
      this.lessonModel.countDocuments(filter).exec(),
    ]);

    return {
      items: docs.map((d) => this.mapLesson(d)),
      total,
      page,
      limit,
    };
  }

  async findMine(actor: UserDocument, query: LessonQueryDto): Promise<PaginatedLessons> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;

    let allowedCourseIds: Types.ObjectId[] | null = null;

    if (!isAdminActor(actor)) {
      const courseIdMap = new Map<string, Types.ObjectId>();
      if (hasRole(actor, UserRole.TEACHER)) {
        const courses = await this.courseModel
          .find({ teacherId: actor._id })
          .select('_id')
          .exec();
        for (const c of courses) {
          const cid = c._id as Types.ObjectId;
          courseIdMap.set(cid.toHexString(), cid);
        }
      }
      if (hasRole(actor, UserRole.STUDENT)) {
        const enrollments = await this.enrollmentModel
          .find({ studentId: actor._id, status: EnrollmentStatus.ACTIVE })
          .select('courseId')
          .exec();
        for (const e of enrollments) {
          const cid = e.courseId as Types.ObjectId;
          courseIdMap.set(cid.toHexString(), cid);
        }
      }
      allowedCourseIds = Array.from(courseIdMap.values());
    }

    if (allowedCourseIds !== null && query.courseId) {
      const requestedAllowed = allowedCourseIds.some(
        (id) => id.toHexString() === query.courseId,
      );
      if (!requestedAllowed) {
        throw new ForbiddenException('You do not have access to lessons for this course');
      }
    }

    const filter = this.buildFilter(query);
    if (!query.courseId && allowedCourseIds !== null) {
      filter['courseId'] = { $in: allowedCourseIds };
    }

    const [docs, total] = await Promise.all([
      this.lessonModel
        .find(filter)
        .populate('courseId', 'code title teacherId')
        .skip((page - 1) * limit)
        .limit(limit)
        .sort({ startAt: 1 })
        .exec(),
      this.lessonModel.countDocuments(filter).exec(),
    ]);

    return {
      items: docs.map((d) => this.mapLesson(d)),
      total,
      page,
      limit,
    };
  }

  async findById(id: string, actor: UserDocument): Promise<LessonResponse> {
    if (!Types.ObjectId.isValid(id)) throw new NotFoundException('Lesson not found');

    const lesson = await this.lessonModel
      .findById(id)
      .populate('courseId', 'code title teacherId')
      .exec();
    if (!lesson || lesson.deletedAt) throw new NotFoundException('Lesson not found');

    const courseId = extractObjectId(lesson.courseId);
    await this.coursesService.verifyCourseAccess(courseId, actor);

    return this.mapLesson(lesson);
  }

  async update(
    id: string,
    dto: UpdateLessonDto,
    actor: UserDocument,
  ): Promise<LessonResponse> {
    if (!Types.ObjectId.isValid(id)) throw new NotFoundException('Lesson not found');

    const lesson = await this.lessonModel.findById(id).exec();
    if (!lesson || lesson.deletedAt) throw new NotFoundException('Lesson not found');

    const course = await this.courseModel.findById(lesson.courseId).exec();
    if (!course) throw new NotFoundException('Course not found');

    if (!isAdminActor(actor)) {
      if (!hasRole(actor, UserRole.TEACHER)) {
        throw new ForbiddenException('Students cannot manage lessons');
      }
      this.coursesService.assertTeacherOwns(course, extractObjectId(actor._id));
    }

    if (dto.status === LessonStatus.CANCELLED &&
        computeEffectiveLessonStatus(lesson.status, lesson.startAt, lesson.endAt) === LessonStatus.COMPLETED) {
      throw new UnprocessableEntityException('Cannot cancel a completed lesson');
    }

    const rawStart = dto.startAt || dto.startTime;
    const rawEnd = dto.endAt || dto.endTime;
    const startAt = rawStart ? new Date(rawStart) : lesson.startAt;
    const endAt = rawEnd ? new Date(rawEnd) : lesson.endAt;
    this.validateTimeRange(startAt, endAt);

    const updatePayload: Record<string, unknown> = {};
    if (dto.title !== undefined) updatePayload['title'] = dto.title;
    if (rawStart) updatePayload['startAt'] = startAt;
    if (rawEnd) updatePayload['endAt'] = endAt;
    if (dto.meetUrl !== undefined) updatePayload['meetUrl'] = dto.meetUrl;
    if (dto.type !== undefined) updatePayload['type'] = dto.type;
    if (dto.content !== undefined || dto.description !== undefined) {
      updatePayload['content'] = dto.content ?? dto.description;
    }
    if (dto.status !== undefined) updatePayload['status'] = dto.status;
    if (dto.status === LessonStatus.CANCELLED) {
      updatePayload['absentStudentIds'] = [];
    }
    if (dto.cancelReason !== undefined) {
      updatePayload['cancelReason'] = dto.cancelReason.trim();
    }
    updatePayload['isManuallyEdited'] = true;

    const updated = await this.lessonModel
      .findByIdAndUpdate(id, { $set: updatePayload }, { new: true })
      .exec();

    return this.mapLesson(updated!);
  }

  async cancel(
    id: string,
    actor: UserDocument,
    dto?: CancelLessonDto,
  ): Promise<CancelLessonResponse> {
    return this.cancelLesson(id, dto, actor);
  }

  async cancelLesson(
    id: string,
    dto: CancelLessonDto | undefined,
    actor: UserDocument,
  ): Promise<CancelLessonResponse> {
    if (!Types.ObjectId.isValid(id)) throw new NotFoundException('Lesson not found');

    const lesson = await this.lessonModel.findById(id).exec();
    if (!lesson || lesson.deletedAt) throw new NotFoundException('Lesson not found');

    const course = await this.courseModel.findById(lesson.courseId).exec();
    if (!course) throw new NotFoundException('Course not found');

    if (!isAdminActor(actor)) {
      if (!hasRole(actor, UserRole.TEACHER)) {
        throw new ForbiddenException('Students cannot manage lessons');
      }
      this.coursesService.assertTeacherOwns(course, extractObjectId(actor._id));
    }

    if (lesson.status === LessonStatus.CANCELLED) {
      throw new UnprocessableEntityException('Buổi học này đã được báo nghỉ trước đó.');
    }

    if (
      computeEffectiveLessonStatus(lesson.status, lesson.startAt, lesson.endAt) ===
      LessonStatus.COMPLETED
    ) {
      throw new UnprocessableEntityException('Cannot cancel a completed lesson');
    }

    const hasMakeupStart = Boolean(dto?.makeupStartAt);
    const hasMakeupEnd = Boolean(dto?.makeupEndAt);
    if (hasMakeupStart !== hasMakeupEnd) {
      throw new BadRequestException(
        'Both makeupStartAt and makeupEndAt are required to schedule a makeup lesson',
      );
    }

    let makeupStart: Date | null = null;
    let makeupEnd: Date | null = null;
    if (hasMakeupStart && hasMakeupEnd) {
      makeupStart = new Date(dto!.makeupStartAt!);
      makeupEnd = new Date(dto!.makeupEndAt!);
      this.validateTimeRange(makeupStart, makeupEnd);
      if (course.status === CourseStatus.ARCHIVED) {
        throw new UnprocessableEntityException(
          'Cannot create makeup lesson in an archived course',
        );
      }
    }

    const updatePayload: Record<string, unknown> = {
      status: LessonStatus.CANCELLED,
      absentStudentIds: [],
      isManuallyEdited: true,
    };
    if (typeof dto?.reason === 'string' && dto.reason.trim()) {
      updatePayload['cancelReason'] = dto.reason.trim();
    }

    const updated = await this.lessonModel
      .findByIdAndUpdate(id, { $set: updatePayload }, { new: true })
      .exec();

    let makeupLesson: LessonResponse | null = null;
    if (makeupStart && makeupEnd) {
      const makeupDoc = new this.lessonModel({
        courseId: lesson.courseId,
        title: dto?.makeupTitle?.trim() || `Học bù: ${lesson.title}`,
        startAt: makeupStart,
        endAt: makeupEnd,
        meetUrl: lesson.meetUrl,
        content: lesson.content,
        type: lesson.type ?? (lesson.meetUrl ? LessonType.LIVE_MEET : LessonType.WORKSHOP),
        status: LessonStatus.SCHEDULED,
        isAutoGenerated: false,
        isManuallyEdited: true,
        makeupForLessonId: lesson._id,
      });
      const savedMakeup = await makeupDoc.save();
      makeupLesson = this.mapLesson(savedMakeup);
    }

    return {
      ...this.mapLesson(updated!),
      makeupLesson,
    };
  }

  async getAttendance(id: string, actor: UserDocument): Promise<LessonAttendanceSummary> {
    const { lesson } = await this.assertLessonManagerAccess(id, actor);
    const roster = await this.loadActiveCourseRoster(lesson.courseId);
    const effectiveStatus = computeEffectiveLessonStatus(
      lesson.status,
      lesson.startAt,
      lesson.endAt,
    );
    const absentSet = new Set<string>(
      effectiveStatus === LessonStatus.CANCELLED
        ? []
        : ((lesson as { absentStudentIds?: unknown[] }).absentStudentIds ?? [])
            .map(toIdString)
            .filter(Boolean),
    );

    const students = roster.map((student) => ({
      studentId: student.studentId,
      fullName: student.fullName,
      isAbsent: absentSet.has(student.studentId),
    }));
    const absentCount = students.filter((s) => s.isAbsent).length;

    return {
      lessonId: toIdString(lesson._id),
      courseId: toIdString(lesson.courseId),
      title: lesson.title,
      status: effectiveStatus,
      presentCount: students.length - absentCount,
      absentCount,
      attendanceUpdatedAt: lesson.attendanceUpdatedAt
        ? new Date(lesson.attendanceUpdatedAt).toISOString()
        : null,
      attendanceUpdatedBy: lesson.attendanceUpdatedBy
        ? toIdString(lesson.attendanceUpdatedBy)
        : null,
      students,
    };
  }

  async updateAttendance(
    id: string,
    dto: UpdateLessonAttendanceDto,
    actor: UserDocument,
  ): Promise<LessonAttendanceSummary> {
    const { lesson } = await this.assertLessonManagerAccess(id, actor);
    if (lesson.status === LessonStatus.CANCELLED) {
      throw new UnprocessableEntityException(
        'Cannot record attendance for a cancelled lesson',
      );
    }

    const roster = await this.loadActiveCourseRoster(lesson.courseId);
    const enrolledIds = new Set(roster.map((s) => s.studentId));
    const uniqueAbsentIds: string[] = [];
    const seen = new Set<string>();

    for (const rawId of dto?.absentStudentIds ?? []) {
      if (typeof rawId !== 'string' || !Types.ObjectId.isValid(rawId)) {
        throw new BadRequestException('Invalid studentId in absentStudentIds');
      }
      const normalized = new Types.ObjectId(rawId).toHexString();
      if (!enrolledIds.has(normalized)) {
        throw new BadRequestException(
          'One or more student IDs are not enrolled in this course',
        );
      }
      if (!seen.has(normalized)) {
        seen.add(normalized);
        uniqueAbsentIds.push(normalized);
      }
    }

    const now = new Date();
    const absentObjectIds = uniqueAbsentIds.map((sid) => new Types.ObjectId(sid));
    await this.lessonModel
      .findByIdAndUpdate(
        id,
        {
          $set: {
            absentStudentIds: absentObjectIds,
            attendanceUpdatedAt: now,
            attendanceUpdatedBy: actor._id,
            isManuallyEdited: true,
          },
        },
        { new: true },
      )
      .exec();

    const students = roster.map((student) => ({
      studentId: student.studentId,
      fullName: student.fullName,
      isAbsent: seen.has(student.studentId),
    }));
    const absentCount = students.filter((s) => s.isAbsent).length;

    return {
      lessonId: toIdString(lesson._id),
      courseId: toIdString(lesson.courseId),
      title: lesson.title,
      status: computeEffectiveLessonStatus(lesson.status, lesson.startAt, lesson.endAt, now),
      presentCount: students.length - absentCount,
      absentCount,
      attendanceUpdatedAt: now.toISOString(),
      attendanceUpdatedBy: toIdString(actor._id),
      students,
    };
  }

  async getCalendarFeed(
    actor: UserDocument,
    query: CalendarFeedQueryDto,
  ): Promise<UnifiedCalendarFeedResponse> {
    const now = new Date();
    const nowMs = now.getTime();
    const defaultBounds = createVnMonthBounds(now);
    const fromDate = query.from ? new Date(query.from) : defaultBounds.startOfMonth;
    const toDate = query.to ? new Date(query.to) : defaultBounds.endOfMonth;
    if (Number.isNaN(fromDate.getTime()) || Number.isNaN(toDate.getTime())) {
      throw new BadRequestException('Invalid from or to date');
    }
    if (fromDate > toDate) {
      throw new BadRequestException('from date must be before or equal to to date');
    }
    if (query.courseId && !Types.ObjectId.isValid(query.courseId)) {
      throw new BadRequestException('Invalid courseId');
    }

    const isAdmin = isAdminActor(actor);
    const isTeacher = hasRole(actor, UserRole.TEACHER);
    const isStudent = hasRole(actor, UserRole.STUDENT);
    const actorId = toIdString(actor._id);

    const allowedCourseIdsMap = new Map<string, Types.ObjectId>();
    const courseTitleMap = new Map<string, string>();
    const teacherCourseIdSet = new Set<string>();

    const recordCourses = (courses: Array<{ _id?: unknown; title?: string; code?: string }>) => {
      for (const c of courses || []) {
        const cid = toIdString(c?._id);
        if (!cid) continue;
        allowedCourseIdsMap.set(cid, new Types.ObjectId(cid));
        courseTitleMap.set(cid, c?.title || c?.code || '');
      }
    };

    if (isAdmin) {
      const courseFilter: Record<string, unknown> = { status: { $ne: CourseStatus.ARCHIVED } };
      if (query.courseId) courseFilter['_id'] = new Types.ObjectId(query.courseId);
      const courses = (await this.execQuery<any[]>(
        this.selectIfAvailable(this.courseModel.find(courseFilter), '_id title code status'),
      )) ?? [];
      recordCourses(courses);
    } else {
      if (isTeacher) {
        const teacherCourses = (await this.execQuery<any[]>(
          this.selectIfAvailable(
            this.courseModel.find({
              teacherId: actor._id,
              status: { $ne: CourseStatus.ARCHIVED },
            }),
            '_id title code status',
          ),
        )) ?? [];
        for (const c of teacherCourses) {
          const cid = toIdString(c?._id);
          if (cid) teacherCourseIdSet.add(cid);
        }
        recordCourses(teacherCourses);
      }

      if (isStudent) {
        const enrollments = (await this.execQuery<any[]>(
          this.selectIfAvailable(
            this.enrollmentModel.find({
              studentId: actor._id,
              status: { $in: [EnrollmentStatus.ACTIVE, EnrollmentStatus.COMPLETED] },
            }),
            'courseId',
          ),
        )) ?? [];
        const enrolledIds = enrollments
          .map((e) => toIdString(e?.courseId))
          .filter((id) => Types.ObjectId.isValid(id))
          .map((id) => new Types.ObjectId(id));
        if (enrolledIds.length > 0) {
          const studentCourses = (await this.execQuery<any[]>(
            this.selectIfAvailable(
              this.courseModel.find({
                _id: { $in: enrolledIds },
                status: {
                  $in: [CourseStatus.ACTIVE, CourseStatus.UPCOMING, CourseStatus.COMPLETED],
                },
              }),
              '_id title code status',
            ),
          )) ?? [];
          recordCourses(studentCourses);
        }
      }

      if (query.courseId && !allowedCourseIdsMap.has(query.courseId)) {
        throw new ForbiddenException('You do not have access to this course calendar');
      }
    }

    const targetCourseIds = query.courseId
      ? allowedCourseIdsMap.has(query.courseId)
        ? [allowedCourseIdsMap.get(query.courseId)!]
        : []
      : Array.from(allowedCourseIdsMap.values());

    if (targetCourseIds.length === 0) {
      return {
        from: fromDate.toISOString(),
        to: toDate.toISOString(),
        events: [],
      };
    }

    const lessonQuery = this.lessonModel.find({
      deletedAt: null,
      courseId: { $in: targetCourseIds },
      startAt: { $lte: toDate },
      endAt: { $gte: fromDate },
    });
    const lessonDocs =
      (await this.execQuery<any[]>(
        typeof (lessonQuery as any)?.sort === 'function'
          ? (lessonQuery as any).sort({ startAt: 1 })
          : lessonQuery,
      )) ?? [];

    const events: UnifiedCalendarEvent[] = [];

    for (const lesson of lessonDocs) {
      if (lesson?.deletedAt) continue;
      const lid = toIdString(lesson?._id);
      const cid = toIdString(lesson?.courseId);
      if (!lid || !cid) continue;
      const startDate = lesson.startAt instanceof Date ? lesson.startAt : new Date(lesson.startAt);
      const endDate = lesson.endAt instanceof Date ? lesson.endAt : new Date(lesson.endAt);
      const startMs = startDate.getTime();
      const endMs = endDate.getTime();
      if (Number.isNaN(startMs) || Number.isNaN(endMs)) continue;
      if (startMs > toDate.getTime() || endMs < fromDate.getTime()) continue;

      const effectiveStatus = computeEffectiveLessonStatus(
        lesson.status,
        startDate,
        endDate,
        now,
      );
      const meetUrl = typeof lesson.meetUrl === 'string' && lesson.meetUrl.trim() ? lesson.meetUrl.trim() : null;
      const meetUnlocked =
        effectiveStatus !== LessonStatus.CANCELLED &&
        Boolean(meetUrl) &&
        nowMs >= startMs - MEET_UNLOCK_BEFORE_MS &&
        nowMs <= endMs + MEET_UNLOCK_AFTER_MS;

      const absentSet = new Set<string>(
        ((lesson as { absentStudentIds?: unknown[] }).absentStudentIds ?? [])
          .map(toIdString)
          .filter(Boolean),
      );
      const managesCourse = isAdmin || teacherCourseIdSet.has(cid);

      let attendanceState: UnifiedCalendarEvent['attendanceState'];
      if (effectiveStatus === LessonStatus.CANCELLED) {
        attendanceState = 'CANCELLED';
      } else if (effectiveStatus === LessonStatus.COMPLETED) {
        if (isStudent && !managesCourse) {
          attendanceState = absentSet.has(actorId) ? 'ABSENT' : 'PRESENT';
        }
      } else {
        attendanceState = 'UPCOMING';
      }

      let ctaHref: string | undefined;
      let ctaLabel: string | undefined;
      if (meetUnlocked && meetUrl) {
        ctaHref = meetUrl;
        ctaLabel = 'Vào lớp';
      } else if (managesCourse && effectiveStatus !== LessonStatus.CANCELLED) {
        ctaHref = `/courses/${cid}`;
        ctaLabel = effectiveStatus === LessonStatus.COMPLETED ? 'Điểm danh' : 'Quản lý buổi';
      } else {
        ctaHref = `/courses/${cid}`;
        ctaLabel = 'Xem lớp';
      }

      events.push({
        id: `lesson:${lid}`,
        kind: 'LESSON',
        startAt: startDate.toISOString(),
        endAt: endDate.toISOString(),
        courseId: cid,
        courseTitle: courseTitleMap.get(cid),
        title: String(lesson.title ?? ''),
        status: effectiveStatus,
        meetUrl,
        meetUnlocked,
        isMakeup: Boolean(lesson.makeupForLessonId),
        ...(attendanceState ? { attendanceState } : {}),
        ...(ctaHref ? { ctaHref } : {}),
        ...(ctaLabel ? { ctaLabel } : {}),
      });
    }

    if (this.assignmentModel && typeof this.assignmentModel.find === 'function') {
      const assignmentDocs =
        (await this.execQuery<any[]>(
          this.selectIfAvailable(
            this.assignmentModel.find({
              courseId: { $in: targetCourseIds },
              status: {
                $in: [
                  AssignmentStatus.SCHEDULED,
                  AssignmentStatus.PUBLISHED,
                  AssignmentStatus.AVAILABLE,
                ],
              },
            }),
            '_id courseId title status deadlineAt',
          ),
        )) ?? [];

      const saByAssignmentId = new Map<string, any>();
      if (
        isStudent &&
        !isAdmin &&
        assignmentDocs.length > 0 &&
        this.studentAssignmentModel &&
        typeof this.studentAssignmentModel.find === 'function'
      ) {
        const asgIds = assignmentDocs
          .map((a) => toIdString(a?._id))
          .filter((id) => Types.ObjectId.isValid(id))
          .map((id) => new Types.ObjectId(id));
        const saDocs =
          (await this.execQuery<any[]>(
            this.selectIfAvailable(
              this.studentAssignmentModel.find({
                studentId: actor._id,
                assignmentId: { $in: asgIds },
              }),
              '_id assignmentId status effectiveDeadlineAt',
            ),
          )) ?? [];
        for (const sa of saDocs) {
          const aid = toIdString(sa?.assignmentId);
          if (aid) saByAssignmentId.set(aid, sa);
        }
      }

      const fromMs = fromDate.getTime();
      const toMs = toDate.getTime();

      for (const asg of assignmentDocs) {
        const aid = toIdString(asg?._id);
        const cid = toIdString(asg?.courseId);
        if (!aid || !cid) continue;

        const managesCourse = isAdmin || teacherCourseIdSet.has(cid);
        const sa = !managesCourse ? saByAssignmentId.get(aid) : undefined;
        if (sa && sa.status === StudentAssignmentStatus.EXCUSED) continue;

        const rawDue = sa?.effectiveDeadlineAt ?? asg?.deadlineAt;
        if (!rawDue) continue;
        const dueDate = rawDue instanceof Date ? rawDue : new Date(rawDue);
        const dueMs = dueDate.getTime();
        if (Number.isNaN(dueMs) || dueMs < fromMs || dueMs > toMs) continue;

        const saId = sa ? toIdString(sa._id) : '';
        const statusStr = String(sa?.status ?? asg?.status ?? AssignmentStatus.PUBLISHED);
        let ctaHref = `/courses/${cid}`;
        let ctaLabel = 'Xem lớp';
        if (managesCourse) {
          ctaHref = `/teacher/assignments/${aid}`;
          ctaLabel = 'Xem bài giao';
        } else if (saId) {
          ctaHref = `/assignments/${saId}`;
          ctaLabel =
            sa.status === StudentAssignmentStatus.PASSED ||
            sa.status === StudentAssignmentStatus.COMPLETED
              ? 'Xem kết quả'
              : 'Làm bài';
        }

        events.push({
          id: `assignment:${aid}`,
          kind: 'ASSIGNMENT_DEADLINE',
          startAt: dueDate.toISOString(),
          courseId: cid,
          courseTitle: courseTitleMap.get(cid),
          title: String(asg.title ?? 'Bài tập'),
          status: statusStr,
          ctaHref,
          ctaLabel,
        });
      }
    }

    if (
      this.mockExamSessionModel &&
      typeof this.mockExamSessionModel.find === 'function'
    ) {
      const mockSessions =
        (await this.execQuery<any[]>(
          this.selectIfAvailable(
            this.mockExamSessionModel.find({
              courseId: { $in: targetCourseIds },
              status: { $ne: MockExamSessionStatus.ARCHIVED },
              opensAt: { $ne: null, $lte: toDate },
            }),
            '_id courseId title opensAt closesAt status milestoneType',
          ),
        )) ?? [];

      const fromMs = fromDate.getTime();
      const toMs = toDate.getTime();

      for (const session of mockSessions) {
        const sid = toIdString(session?._id);
        const cid = toIdString(session?.courseId);
        if (!sid || !cid || !session?.opensAt) continue;
        const openDate =
          session.opensAt instanceof Date ? session.opensAt : new Date(session.opensAt);
        const closeDate = session.closesAt
          ? session.closesAt instanceof Date
            ? session.closesAt
            : new Date(session.closesAt)
          : null;
        const openMs = openDate.getTime();
        const closeMs = closeDate ? closeDate.getTime() : openMs;
        if (Number.isNaN(openMs) || Number.isNaN(closeMs)) continue;
        if (openMs > toMs || closeMs < fromMs) continue;

        const managesCourse = isAdmin || teacherCourseIdSet.has(cid);
        const statusStr =
          closeDate && nowMs >= closeMs
            ? MockExamSessionStatus.CLOSED
            : nowMs < openMs
              ? MockExamSessionStatus.SCHEDULED
              : MockExamSessionStatus.LIVE;

        events.push({
          id: `mock_exam:${sid}`,
          kind: 'MOCK_EXAM',
          startAt: openDate.toISOString(),
          ...(closeDate ? { endAt: closeDate.toISOString() } : {}),
          courseId: cid,
          courseTitle: courseTitleMap.get(cid),
          title: String(session.title ?? 'Đề thi thử'),
          status: statusStr,
          ctaHref: managesCourse ? '/teacher/mock-exams' : '/student/practice?tab=mock',
          ctaLabel: managesCourse ? 'Giám sát thi thử' : 'Vào phòng thi',
        });
      }
    }

    events.sort((a, b) => {
      const diff = Date.parse(a.startAt) - Date.parse(b.startAt);
      if (diff !== 0) return diff;
      if (a.kind !== b.kind) return a.kind.localeCompare(b.kind);
      return a.title.localeCompare(b.title);
    });

    return {
      from: fromDate.toISOString(),
      to: toDate.toISOString(),
      events,
    };
  }

  async remove(id: string, actor: UserDocument): Promise<{ deleted: true; id: string }> {
    if (!Types.ObjectId.isValid(id)) throw new NotFoundException('Lesson not found');

    const lesson = await this.lessonModel.findById(id).exec();
    if (!lesson || lesson.deletedAt) throw new NotFoundException('Lesson not found');

    const course = await this.courseModel.findById(lesson.courseId).exec();
    if (!course) throw new NotFoundException('Course not found');

    if (!isAdminActor(actor)) {
      if (!hasRole(actor, UserRole.TEACHER)) {
        throw new ForbiddenException('Students cannot manage lessons');
      }
      this.coursesService.assertTeacherOwns(course, extractObjectId(actor._id));
    }

    const slotKey = (lesson as any).scheduleSlotKey;
    if (slotKey && typeof (this.courseModel as any).updateOne === 'function') {
      const upd = (this.courseModel as any).updateOne(
        { _id: lesson.courseId },
        { $addToSet: { deletedScheduleSlotKeys: slotKey } },
      );
      if (typeof upd?.exec === 'function') {
        await upd.exec();
      } else {
        await upd;
      }
    }

    const completed = computeEffectiveLessonStatus(
      lesson.status, lesson.startAt, lesson.endAt,
    ) === LessonStatus.COMPLETED;
    await this.lessonModel.findByIdAndUpdate(id, { $set: {
      deletedAt: new Date(),
      deletedBy: actor._id,
      isManuallyEdited: true,
      status: completed ? LessonStatus.COMPLETED : LessonStatus.CANCELLED,
    } }).exec();
    return { deleted: true, id };
  }

  // ── Helpers ──────────────────────────────────────────────────────────────

  private async execQuery<T>(query: any): Promise<T> {
    if (!query) return query;
    return typeof query.exec === 'function' ? await query.exec() : await query;
  }

  private selectIfAvailable<T>(query: T, fields: string): T {
    if (query && typeof (query as any).select === 'function') {
      return (query as any).select(fields);
    }
    return query;
  }

  private async assertLessonManagerAccess(
    id: string,
    actor: UserDocument,
  ): Promise<{ lesson: LessonDocument; course: CourseDocument }> {
    if (!Types.ObjectId.isValid(id)) throw new NotFoundException('Lesson not found');

    const lesson = await this.lessonModel.findById(id).exec();
    if (!lesson || lesson.deletedAt) throw new NotFoundException('Lesson not found');

    const course = await this.courseModel.findById(lesson.courseId).exec();
    if (!course) throw new NotFoundException('Course not found');

    if (!isAdminActor(actor)) {
      if (!hasRole(actor, UserRole.TEACHER)) {
        throw new ForbiddenException('Students cannot manage lessons');
      }
      this.coursesService.assertTeacherOwns(course, extractObjectId(actor._id));
    }

    return { lesson, course };
  }

  private async loadActiveCourseRoster(
    courseId: Types.ObjectId,
  ): Promise<Array<{ studentId: string; fullName: string }>> {
    const baseQuery = this.enrollmentModel.find({
      courseId,
      status: EnrollmentStatus.ACTIVE,
    });
    const docs =
      (await this.execQuery<any[]>(
        typeof (baseQuery as any)?.populate === 'function'
          ? (baseQuery as any).populate('studentId', 'fullName email')
          : baseQuery,
      )) ?? [];

    const nameMap = new Map<string, string>();
    const missingIds: Types.ObjectId[] = [];

    for (const enr of docs) {
      const ref = enr?.studentId;
      const sid = toIdString(ref);
      if (!sid) continue;
      if (ref && typeof ref === 'object' && ('fullName' in ref || 'email' in ref)) {
        const userObj = ref as { fullName?: string; email?: string };
        nameMap.set(sid, userObj.fullName || userObj.email || 'Học viên');
      } else {
        if (!nameMap.has(sid)) {
          nameMap.set(sid, 'Học viên');
          if (Types.ObjectId.isValid(sid)) missingIds.push(new Types.ObjectId(sid));
        }
      }
    }

    if (missingIds.length > 0 && this.userModel && typeof this.userModel.find === 'function') {
      const users =
        (await this.execQuery<any[]>(
          this.selectIfAvailable(
            this.userModel.find({ _id: { $in: missingIds } }),
            '_id fullName email',
          ),
        )) ?? [];
      for (const u of users) {
        const sid = toIdString(u?._id);
        if (sid) nameMap.set(sid, u.fullName || u.email || 'Học viên');
      }
    }

    return Array.from(nameMap.entries())
      .map(([studentId, fullName]) => ({ studentId, fullName }))
      .sort((a, b) => a.fullName.localeCompare(b.fullName, 'vi'));
  }

  private validateTimeRange(startAt: Date, endAt: Date): void {
    if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime())) {
      throw new BadRequestException('Invalid startAt or endAt date');
    }
    if (startAt >= endAt) {
      throw new BadRequestException('startAt must be strictly before endAt');
    }
  }

  private buildFilter(query: LessonQueryDto): Record<string, unknown> {
    const filter: Record<string, unknown> = { deletedAt: null };

    if (query.courseId) {
      filter['courseId'] = new Types.ObjectId(query.courseId);
    }
    const now = new Date();
    const running = { $nin: [LessonStatus.COMPLETED, LessonStatus.CANCELLED] };
    if (query.status === LessonStatus.COMPLETED) {
      filter.$or = [
        { status: LessonStatus.COMPLETED },
        { status: running, endAt: { $lte: now } },
      ];
    } else if (query.status === LessonStatus.SCHEDULED || query.status === LessonStatus.LIVE) {
      filter.status = running;
      filter.endAt = { $gt: now };
      filter.$and = [{ startAt: query.status === LessonStatus.LIVE ? { $lte: now } : { $gt: now } }];
    } else if (query.status) {
      filter.status = query.status;
    }

    if (query.hidePast) {
      filter.endAt = { $gt: now };
      if (!query.status) filter.status = running;
    }

    if (query.from || query.to) {
      const fromDate = query.from ? new Date(query.from) : undefined;
      const toDate = query.to ? new Date(query.to) : undefined;
      if (fromDate && toDate && fromDate > toDate) {
        throw new BadRequestException('from date must be before or equal to to date');
      }
      const range: Record<string, Date> = {};
      if (fromDate) range['$gte'] = fromDate;
      if (toDate) range['$lte'] = toDate;
      filter['startAt'] = range;
    }

    return filter;
  }

  private mapLesson(lesson: LessonDocument): LessonResponse {
    const obj = lesson.toObject();

    let courseIdVal: unknown = obj.courseId;
    let courseTitle: string | undefined;
    let teacherName: string | undefined;

    if (obj.courseId && typeof obj.courseId === 'object') {
      const popCourse = obj.courseId as Record<string, any>;
      courseTitle = popCourse.title || popCourse.code;
      if (popCourse.teacherId && typeof popCourse.teacherId === 'object') {
        teacherName = popCourse.teacherId.fullName;
      }
    }

    const startIso =
      obj.startAt instanceof Date
        ? obj.startAt.toISOString()
        : obj.startAt
          ? new Date(obj.startAt).toISOString()
          : '';
    const endIso =
      obj.endAt instanceof Date
        ? obj.endAt.toISOString()
        : obj.endAt
          ? new Date(obj.endAt).toISOString()
          : '';

    const persistedType = obj.type ?? (obj.meetUrl ? LessonType.LIVE_MEET : LessonType.WORKSHOP);
    const effectiveStatus = computeEffectiveLessonStatus(obj.status, obj.startAt, obj.endAt);
    const absentStudentIds = Array.isArray((obj as { absentStudentIds?: unknown[] }).absentStudentIds)
      ? (obj as { absentStudentIds: unknown[] }).absentStudentIds.map(toIdString).filter(Boolean)
      : [];
    const makeupForLessonId = (obj as { makeupForLessonId?: unknown }).makeupForLessonId
      ? toIdString((obj as { makeupForLessonId?: unknown }).makeupForLessonId)
      : undefined;

    return {
      id: (lesson._id as Types.ObjectId).toHexString(),
      courseId: courseIdVal,
      courseTitle,
      teacherName,
      title: obj.title,
      startAt: obj.startAt,
      endAt: obj.endAt,
      startTime: startIso,
      endTime: endIso,
      startAtVn: formatVnDateTime(obj.startAt),
      endAtVn: formatVnDateTime(obj.endAt),
      timezone: TIMEZONE_VN,
      meetUrl: obj.meetUrl,
      content: obj.content,
      description: obj.content,
      type: persistedType,
      status: effectiveStatus,
      absentStudentIds,
      attendanceUpdatedAt: obj.attendanceUpdatedAt,
      attendanceUpdatedBy: obj.attendanceUpdatedBy
        ? toIdString(obj.attendanceUpdatedBy)
        : undefined,
      cancelReason: obj.cancelReason,
      makeupForLessonId,
      isMakeup: Boolean(makeupForLessonId),
      createdAt: obj.createdAt,
      updatedAt: obj.updatedAt,
    };
  }
}

