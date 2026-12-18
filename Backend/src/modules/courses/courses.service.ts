import { courseStatusFilter, courseStatusForStart, effectiveCourseStatus } from 'src/common/utils/course-status';
import { createVnDailyBounds } from 'src/common/utils/timezone.util';
import {
  Injectable,
  ConflictException,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  UnprocessableEntityException,
  Optional,
} from '@nestjs/common';
import { InjectModel, InjectConnection } from '@nestjs/mongoose';
import { Model, Connection, Types } from 'mongoose';
import { Course, CourseDocument } from 'src/database/schemas/course.schema';
import { Enrollment, EnrollmentDocument } from 'src/database/schemas/enrollment.schema';
import { User, UserDocument } from 'src/database/schemas/user.schema';
import { Assignment, AssignmentDocument } from 'src/database/schemas/assignment.schema';
import { Lesson, LessonDocument } from 'src/database/schemas/lesson.schema';
import {
  StudentProfile,
  StudentProfileDocument,
} from 'src/database/schemas/student-profile.schema';
import {
  CourseStatus,
  CourseType,
  EnrollmentStatus,
  LessonStatus,
  LessonType,
  NotificationType,
  UserRole,
  UserStatus,
} from 'src/database/schemas/enums';
import { NotificationsService } from '../notifications/notifications.service';
import { leanIfAvailable } from 'src/common/utils/mongoose.util';
import { hasRole, isAdminActor } from 'src/common/utils/role.util';
import { CreateCourseDto, WeeklyScheduleSlotDto } from './dto/create-course.dto';
import { UpdateCourseDto } from './dto/update-course.dto';
import { CourseQueryDto } from './dto/course-query.dto';

export interface PaginatedCourses {
  items: CourseDocument[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

/** Validate IELTS band: 0–9 in 0.5 steps */
function validateBand(value: number, fieldName: string): void {
  if (value < 0 || value > 9) {
    throw new BadRequestException(`${fieldName} must be between 0 and 9`);
  }
  if (Math.abs(value * 2 - Math.round(value * 2)) >= 1e-9) {
    throw new BadRequestException(`${fieldName} must be a multiple of 0.5`);
  }
}

/** Extract hex ObjectId safely whether field is populated or raw ObjectId */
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

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

@Injectable()
export class CoursesService {
  constructor(
    @InjectModel(Course.name) private courseModel: Model<CourseDocument>,
    @InjectModel(Enrollment.name) private enrollmentModel: Model<EnrollmentDocument>,
    @InjectModel(User.name) private userModel: Model<UserDocument>,
    @InjectModel(Assignment.name) private assignmentModel: Model<AssignmentDocument>,
    @InjectModel(Lesson.name) private lessonModel: Model<LessonDocument>,
    @Optional() @InjectConnection() private readonly connection?: Connection,
    @Optional()
    @InjectModel(StudentProfile.name)
    private studentProfileModel?: Model<StudentProfileDocument>,
    @Optional()
    private readonly notificationsService?: NotificationsService,
  ) { }

  private async runInTransaction<T>(work: (session?: any) => Promise<T>): Promise<T> {
    if (typeof this.connection?.startSession !== 'function') {
      return await work(undefined);
    }

    const session = await this.connection.startSession();
    try {
      if (typeof session?.withTransaction === 'function') {
        let result!: T;
        await session.withTransaction(async () => {
          result = await work(session);
        });
        return result;
      }
      return await work(session);
    } finally {
      if (typeof session?.endSession === 'function') {
        await session.endSession();
      }
    }
  }

  private async execWithOptionalSession<T>(query: any, session?: any): Promise<T> {
    if (!query) return query;
    const bound = session && typeof query.session === 'function' ? query.session(session) : query;
    return typeof bound?.exec === 'function' ? await bound.exec() : await bound;
  }

  private validateWeeklySchedule(slots?: WeeklyScheduleSlotDto[]): void {
    if (!slots || slots.length === 0) return;
    for (const slot of slots) {
      if (
        !Number.isInteger(slot.dayOfWeek) ||
        slot.dayOfWeek < 0 ||
        slot.dayOfWeek > 6
      ) {
        throw new BadRequestException('dayOfWeek must be an integer between 0 and 6');
      }
      if (
        !/^\d{2}:\d{2}$/.test(slot.startTimeHm) ||
        !/^\d{2}:\d{2}$/.test(slot.endTimeHm) ||
        slot.startTimeHm >= slot.endTimeHm
      ) {
        throw new BadRequestException(
          'Giờ kết thúc của ca học trong tuần phải sau giờ bắt đầu (định dạng HH:mm)',
        );
      }
    }
  }

  async create(
    dto: CreateCourseDto,
    actorOrId: UserDocument | string,
  ): Promise<CourseDocument> {
    validateBand(dto.startBand, 'startBand');
    validateBand(dto.targetBand, 'targetBand');
    this.validateWeeklySchedule(dto.weeklySchedule);

    const isActorObj =
      typeof actorOrId === 'object' && actorOrId !== null && '_id' in actorOrId;
    const isAdmin = isActorObj ? isAdminActor(actorOrId) : true;
    if (isActorObj && !isAdmin && !hasRole(actorOrId, UserRole.TEACHER)) {
      throw new ForbiddenException('Students cannot create courses');
    }
    const actorIdStr = isActorObj
      ? extractObjectId(actorOrId._id)
      : String(actorOrId);

    const effectiveTeacherId =
      !isAdmin
        ? actorIdStr
        : dto.teacherId || actorIdStr;

    if (!effectiveTeacherId || !Types.ObjectId.isValid(effectiveTeacherId)) {
      throw new BadRequestException('Invalid teacherId');
    }

    const [teacher, existing] = await Promise.all([
      leanIfAvailable(
        this.userModel.findOne({
          _id: new Types.ObjectId(effectiveTeacherId),
          $or: [
            { role: { $in: [UserRole.TEACHER, UserRole.ADMIN] } },
            { roles: { $in: [UserRole.TEACHER, UserRole.ADMIN] } },
          ],
          status: UserStatus.ACTIVE,
        }),
      ).exec(),
      leanIfAvailable(
        this.courseModel.findOne({ code: dto.code.toUpperCase() }),
      ).exec(),
    ]);

    if (!teacher) {
      throw new UnprocessableEntityException(
        'Giảng viên phụ trách không tồn tại hoặc tài khoản chưa kích hoạt',
      );
    }

    if (existing) {
      throw new ConflictException(`Course code "${dto.code}" already exists`);
    }

    let courseType = dto.type;
    const rawType = dto.courseType || dto.type;
    if (
      rawType === '1:1' ||
      rawType === 'one_to_one' ||
      rawType === CourseType.ONE_TO_ONE
    ) {
      courseType = CourseType.ONE_TO_ONE;
    } else {
      courseType = CourseType.GROUP;
    }

    const normalizeCreateDate = (val: unknown): string | undefined => {
      if (val === undefined || val === null) return undefined;
      if (typeof val !== 'string') {
        throw new BadRequestException('Invalid date format');
      }
      const trimmed = val.trim();
      return trimmed === '' ? undefined : trimmed;
    };
    const parseCreateDate = (raw: string | undefined, label: string): Date | undefined => {
      if (!raw) return undefined;
      const parsed = new Date(raw);
      if (Number.isNaN(parsed.getTime())) {
        throw new BadRequestException(`Invalid ${label} date`);
      }
      return parsed;
    };
    const normCreateStartAt = normalizeCreateDate(dto.startAt);
    const normCreateStartDate = normalizeCreateDate(dto.startDate);
    if (
      normCreateStartAt &&
      normCreateStartDate &&
      new Date(normCreateStartAt.length === 10 ? `${normCreateStartAt}T00:00:00Z` : normCreateStartAt)
        .getTime() !==
        new Date(
          normCreateStartDate.length === 10
            ? `${normCreateStartDate}T00:00:00Z`
            : normCreateStartDate,
        ).getTime()
    ) {
      const k1 = new Date(parseCreateDate(normCreateStartAt, 'startAt')!.getTime() + 7 * 3600_000)
        .toISOString()
        .slice(0, 10);
      const k2 = new Date(
        parseCreateDate(normCreateStartDate, 'startDate')!.getTime() + 7 * 3600_000,
      )
        .toISOString()
        .slice(0, 10);
      if (k1 !== k2) {
        throw new BadRequestException('Conflicting startAt and startDate values');
      }
    }
    const normCreateEndAt = normalizeCreateDate(dto.endAt);
    const normCreateEndDate = normalizeCreateDate(dto.endDate);
    if (normCreateEndAt && normCreateEndDate) {
      const k1 = new Date(parseCreateDate(normCreateEndAt, 'endAt')!.getTime() + 7 * 3600_000)
        .toISOString()
        .slice(0, 10);
      const k2 = new Date(parseCreateDate(normCreateEndDate, 'endDate')!.getTime() + 7 * 3600_000)
        .toISOString()
        .slice(0, 10);
      if (k1 !== k2) {
        throw new BadRequestException('Conflicting endAt and endDate values');
      }
    }
    const rawStart = normCreateStartAt ?? normCreateStartDate;
    const startAtDate = parseCreateDate(rawStart, 'startAt');
    const rawEnd = normCreateEndAt ?? normCreateEndDate;
    let endAtDate = parseCreateDate(rawEnd, 'endAt');
    if (startAtDate && !endAtDate) {
      endAtDate = new Date(startAtDate.getTime() + 84 * 24 * 60 * 60 * 1000);
    }

    if (startAtDate && endAtDate && startAtDate > endAtDate) {
      throw new BadRequestException('startAt must be before or equal to endAt');
    }

    let courseStatus = dto.status;
    if (!isAdmin) {
      courseStatus = CourseStatus.PENDING_APPROVAL;
    } else if (!courseStatus || (startAtDate && [CourseStatus.ACTIVE, CourseStatus.UPCOMING].includes(courseStatus))) {
      courseStatus = courseStatusForStart(startAtDate);
    }

    const course = new this.courseModel({
      ...dto,
      type: courseType,
      code: dto.code.toUpperCase(),
      teacherId: new Types.ObjectId(effectiveTeacherId),
      createdBy: new Types.ObjectId(actorIdStr),
      startAt: startAtDate,
      endAt: endAtDate,
      defaultMeetUrl: dto.defaultMeetUrl?.trim() || undefined,
      weeklySchedule: dto.weeklySchedule ?? [],
      deletedScheduleSlotKeys: [],
      status: courseStatus,
    });

    let saved: CourseDocument;
    try {
      saved = await course.save();
    } catch (error: unknown) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        (error as { code?: number }).code === 11000
      ) {
        throw new ConflictException(`Course code "${dto.code}" already exists`);
      }
      throw error;
    }

    if (saved.weeklySchedule && saved.weeklySchedule.length > 0) {
      await this.syncCourseWeeklyLessons(saved, { replaceUntouchedFuture: false });
    }

    return saved;
  }

  async approve(id: string, actor: UserDocument): Promise<CourseDocument> {
    if (!isAdminActor(actor)) {
      throw new ForbiddenException('Only Admin can approve courses');
    }
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('Course not found');
    }

    const course = await this.courseModel.findById(id).exec();
    if (!course) {
      throw new NotFoundException('Course not found');
    }

    if (course.status !== CourseStatus.PENDING_APPROVAL) {
      throw new ConflictException('Chỉ có thể duyệt khóa học đang chờ phê duyệt');
    }

    const nextStatus = courseStatusForStart(course.startAt);
    const updated = await this.courseModel
      .findOneAndUpdate(
        { _id: id, status: CourseStatus.PENDING_APPROVAL },
        { $set: { status: nextStatus } },
        { new: true },
      )
      .populate('teacherId', 'fullName email')
      .exec();
    if (!updated) throw new ConflictException('Khóa học không còn chờ phê duyệt');

    if (updated?.weeklySchedule?.length) {
      await this.syncCourseWeeklyLessons(updated, { replaceUntouchedFuture: false });
    }

    if (this.notificationsService && course.teacherId) {
      this.notificationsService
        .create({
          userId: extractObjectId(course.teacherId),
          type: NotificationType.OTHER,
          title: 'Khóa học đã được Quản trị viên phê duyệt',
          body: `Khóa học "${course.title}" (${course.code}) đã được phê duyệt và ${nextStatus === CourseStatus.UPCOMING ? 'sắp mở' : 'đang hoạt động'}.`,
          payload: {
            courseId: extractObjectId(course._id),
            targetUrl: `/teacher/courses/${extractObjectId(course._id)}`,
          },
        })
        .catch(() => undefined);
    }

    return updated;
  }

  private async getActiveStudentCountsByCourseIds(
    courseIds: Types.ObjectId[],
  ): Promise<Map<string, number>> {
    const map = new Map<string, number>();
    if (courseIds.length === 0) return map;

    if (typeof (this.enrollmentModel as any).aggregate === 'function') {
      const aggQuery = (this.enrollmentModel as any).aggregate([
        {
          $match: {
            courseId: { $in: courseIds },
            status: EnrollmentStatus.ACTIVE,
          },
        },
        {
          $group: {
            _id: '$courseId',
            count: { $sum: 1 },
          },
        },
      ]);
      const rows =
        typeof aggQuery?.exec === 'function'
          ? await aggQuery.exec()
          : await aggQuery;
      for (const row of rows || []) {
        if (row?._id != null) {
          map.set(extractObjectId(row._id), Number(row.count ?? 0));
        }
      }
      return map;
    }

    return map;
  }

  private async formatCourseListWithCounts(items: any[]): Promise<any[]> {
    const courseObjectIds = items
      .map((c: any) => {
        const rawId = c?._id ?? c?.id;
        const hex = rawId ? extractObjectId(rawId) : '';
        return Types.ObjectId.isValid(hex) ? new Types.ObjectId(hex) : null;
      })
      .filter((id): id is Types.ObjectId => id !== null);

    const studentCountsMap =
      await this.getActiveStudentCountsByCourseIds(courseObjectIds);

    const endOfToday = createVnDailyBounds().deadlineAt;
    return items.map((c: any) => {
      const raw = typeof c.toObject === 'function' ? c.toObject() : c;
      const courseIdStr = (raw._id || raw.id)?.toString() || '';
      const teacher = raw.teacherId;
      const teacherIdStr =
        teacher && typeof teacher === 'object'
          ? (teacher._id || teacher.id)?.toString()
          : teacher?.toString() || '';
      const teacherNameStr =
        teacher && typeof teacher === 'object' ? teacher.fullName : undefined;
      const displayStatus = effectiveCourseStatus(raw, endOfToday);
      return {
        ...raw,
        id: courseIdStr,
        teacherId: teacherIdStr,
        teacherName: teacherNameStr,
        studentCount: studentCountsMap.get(courseIdStr) ?? 0,
        status: displayStatus,
      };
    });
  }

  private appendCourseQueryConditions(
    conditions: Record<string, unknown>[],
    query: CourseQueryDto,
  ): void {
    if (query.status) {
      if (query.status === CourseStatus.UPCOMING || query.status === CourseStatus.ACTIVE) {
        conditions.push(courseStatusFilter(query.status));
      } else {
        conditions.push({ status: query.status });
      }
    } else {
      conditions.push({ status: { $ne: CourseStatus.ARCHIVED } });
    }
    if (query.type) conditions.push({ type: query.type });
    if (query.search) {
      const regex = new RegExp(escapeRegex(query.search.trim()), 'i');
      conditions.push({ $or: [{ code: regex }, { title: regex }] });
    }
  }

  async findAll(actor: UserDocument, query: CourseQueryDto): Promise<PaginatedCourses> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const conditions: Record<string, unknown>[] = [];

    if (!isAdminActor(actor)) {
      if (hasRole(actor, UserRole.TEACHER)) {
        conditions.push({ teacherId: actor._id });
      } else if (hasRole(actor, UserRole.STUDENT)) {
        return this.findMine(actor, query);
      } else {
        throw new ForbiddenException('Insufficient permissions');
      }
    }

    this.appendCourseQueryConditions(conditions, query);

    const filter: Record<string, unknown> =
      conditions.length === 0 ? {} : conditions.length === 1 ? conditions[0] : { $and: conditions };

    const [items, total] = await Promise.all([
      leanIfAvailable(
        this.courseModel
          .find(filter)
          .populate('teacherId', 'fullName email')
          .skip((page - 1) * limit)
          .limit(limit)
          .sort({ createdAt: -1 }),
      ).exec(),
      this.courseModel.countDocuments(filter).exec(),
    ]);

    const formattedItems = await this.formatCourseListWithCounts(items);

    return {
      items: formattedItems as any,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / Math.max(1, limit)),
    };
  }

  async findMine(student: UserDocument, query: CourseQueryDto): Promise<PaginatedCourses> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;

    const enrollments = await leanIfAvailable(
      this.enrollmentModel
        .find({ studentId: student._id, status: EnrollmentStatus.ACTIVE })
        .select('courseId'),
    ).exec();

    const courseIds = enrollments.map((e) => e.courseId);
    const conditions: Record<string, unknown>[] = [{ _id: { $in: courseIds } }];

    this.appendCourseQueryConditions(conditions, query);

    const filter: Record<string, unknown> =
      conditions.length === 1 ? conditions[0] : { $and: conditions };

    const [items, total] = await Promise.all([
      leanIfAvailable(
        this.courseModel
          .find(filter)
          .populate('teacherId', 'fullName email')
          .skip((page - 1) * limit)
          .limit(limit)
          .sort({ createdAt: -1 }),
      ).exec(),
      this.courseModel.countDocuments(filter).exec(),
    ]);

    const formattedItems = await this.formatCourseListWithCounts(items);

    return {
      items: formattedItems as any,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / Math.max(1, limit)),
    };
  }

  async findById(id: string, actor: UserDocument): Promise<Course & { _id: Types.ObjectId; studentCount: number }> {
    if (!Types.ObjectId.isValid(id)) throw new NotFoundException('Course not found');

    const course = await this.courseModel
      .findById(id)
      .populate('teacherId', 'fullName email')
      .exec();

    if (!course) throw new NotFoundException('Course not found');

    if (!isAdminActor(actor)) {
      const actorHex = extractObjectId(actor._id);
      if (hasRole(actor, UserRole.TEACHER)) {
        if (extractObjectId(course.teacherId) !== actorHex) {
          if (hasRole(actor, UserRole.STUDENT)) {
            await this.assertStudentEnrolled(id, actorHex);
          } else {
            this.assertTeacherOwns(course, actorHex);
          }
        }
      } else {
        await this.assertStudentEnrolled(id, actorHex);
      }
    }

    let studentCount = 0;
    if (typeof (this.enrollmentModel as any).countDocuments === 'function') {
      const cntQuery = this.enrollmentModel.countDocuments({
        courseId: new Types.ObjectId(id),
        status: EnrollmentStatus.ACTIVE,
      });
      studentCount =
        typeof (cntQuery as any)?.exec === 'function'
          ? await (cntQuery as any).exec()
          : await (cntQuery as any);
    }

    const raw = typeof course.toObject === 'function' ? course.toObject() : course;
    return { ...raw, studentCount, status: effectiveCourseStatus(raw) };
  }

  async update(id: string, dto: UpdateCourseDto, actor: UserDocument): Promise<CourseDocument> {
    if (!Types.ObjectId.isValid(id)) throw new NotFoundException('Course not found');

    const course = await this.courseModel.findById(id).exec();
    if (!course) throw new NotFoundException('Course not found');

    if (!isAdminActor(actor)) {
      if (!hasRole(actor, UserRole.TEACHER)) {
        throw new ForbiddenException('Students cannot update courses');
      }
      const actorHex = extractObjectId(actor._id);
      this.assertTeacherOwns(course, actorHex);
      if (dto.teacherId && dto.teacherId !== actorHex) {
        throw new ForbiddenException('Teachers cannot reassign course ownership');
      }
      if (dto.status === CourseStatus.ARCHIVED || dto.status === CourseStatus.DRAFT) {
        throw new ForbiddenException('Trạng thái khóa học này không được phép thiết lập bởi giảng viên');
      }
      if (
        course.status === CourseStatus.PENDING_APPROVAL &&
        dto.status &&
        dto.status !== CourseStatus.PENDING_APPROVAL
      ) {
        throw new ForbiddenException(
          'Khóa học đang chờ Quản trị viên phê duyệt, giảng viên không thể tự kích hoạt',
        );
      }
      if (
        course.status !== CourseStatus.PENDING_APPROVAL &&
        dto.status === CourseStatus.PENDING_APPROVAL
      ) {
        throw new ForbiddenException(
          'Khóa học đã được phê duyệt, không thể chuyển ngược về chờ phê duyệt',
        );
      }
    }

    this.validateWeeklySchedule(dto.weeklySchedule);

    if (dto.teacherId) {
      const teacher = await leanIfAvailable(
        this.userModel.findOne({
          _id: new Types.ObjectId(dto.teacherId),
          $or: [
            { role: { $in: [UserRole.TEACHER, UserRole.ADMIN] } },
            { roles: { $in: [UserRole.TEACHER, UserRole.ADMIN] } },
          ],
          status: UserStatus.ACTIVE,
        }),
      ).exec();
      if (!teacher) {
        throw new UnprocessableEntityException('Giảng viên phụ trách không tồn tại hoặc tài khoản chưa kích hoạt');
      }
    }

    const rawType = dto.courseType || dto.type;
    let effectiveType = dto.type;
    if (rawType) {
      effectiveType =
        rawType === '1:1' || rawType === 'one_to_one' || rawType === CourseType.ONE_TO_ONE
          ? CourseType.ONE_TO_ONE
          : CourseType.GROUP;
    }

    const isSwitchingToOneToOne =
      effectiveType === CourseType.ONE_TO_ONE && course.type !== CourseType.ONE_TO_ONE;
    const isSwitchingToGroup =
      effectiveType === CourseType.GROUP && course.type === CourseType.ONE_TO_ONE;

    if (dto.startBand !== undefined) validateBand(dto.startBand, 'startBand');
    if (dto.targetBand !== undefined) validateBand(dto.targetBand, 'targetBand');

    const normalizePatchDate = (val: unknown): string | null | undefined => {
      if (val === undefined) return undefined;
      if (val === null) return null;
      if (typeof val !== 'string') {
        throw new BadRequestException('Invalid date format');
      }
      const trimmed = val.trim();
      return trimmed === '' ? null : trimmed;
    };
    const parsePatchDate = (raw: string, label: string): Date => {
      const parsed = new Date(raw);
      if (Number.isNaN(parsed.getTime())) {
        throw new BadRequestException(`Invalid ${label} date`);
      }
      return parsed;
    };
    const toVnDateKeyLocal = (d: Date): string =>
      new Date(d.getTime() + 7 * 3600_000).toISOString().slice(0, 10);

    const normStartAt = normalizePatchDate(dto.startAt);
    const normStartDate = normalizePatchDate(dto.startDate);
    if (normStartAt !== undefined && normStartDate !== undefined) {
      if ((normStartAt === null) !== (normStartDate === null)) {
        throw new BadRequestException('Conflicting startAt and startDate values');
      }
      if (
        normStartAt &&
        normStartDate &&
        toVnDateKeyLocal(parsePatchDate(normStartAt, 'startAt')) !==
          toVnDateKeyLocal(parsePatchDate(normStartDate, 'startDate'))
      ) {
        throw new BadRequestException('Conflicting startAt and startDate values');
      }
    }

    const normEndAt = normalizePatchDate(dto.endAt);
    const normEndDate = normalizePatchDate(dto.endDate);
    if (normEndAt !== undefined && normEndDate !== undefined) {
      if ((normEndAt === null) !== (normEndDate === null)) {
        throw new BadRequestException('Conflicting endAt and endDate values');
      }
      if (
        normEndAt &&
        normEndDate &&
        toVnDateKeyLocal(parsePatchDate(normEndAt, 'endAt')) !==
          toVnDateKeyLocal(parsePatchDate(normEndDate, 'endDate'))
      ) {
        throw new BadRequestException('Conflicting endAt and endDate values');
      }
    }

    const isClearingStart = normStartAt === null || normStartDate === null;
    const isClearingEnd = normEndAt === null || normEndDate === null;
    const isClearingMeetUrl =
      dto.defaultMeetUrl === null ||
      (typeof dto.defaultMeetUrl === 'string' && dto.defaultMeetUrl.trim() === '');

    const rawUpdateStart = !isClearingStart ? (normStartAt ?? normStartDate) : undefined;
    const startAt = isClearingStart
      ? undefined
      : rawUpdateStart
        ? parsePatchDate(rawUpdateStart, 'startAt')
        : course.startAt;
    const rawUpdateEnd = !isClearingEnd ? (normEndAt ?? normEndDate) : undefined;
    const default12WeekEnd =
      startAt && !Number.isNaN(new Date(startAt).getTime())
        ? new Date(new Date(startAt).getTime() + 84 * 24 * 60 * 60 * 1000)
        : undefined;
    const isAddingStartToUndatedCourse =
      !course.startAt && !course.endAt && Boolean(rawUpdateStart);
    const endAt = rawUpdateEnd
      ? parsePatchDate(rawUpdateEnd, 'endAt')
      : isClearingEnd
        ? default12WeekEnd
        : isAddingStartToUndatedCourse
          ? default12WeekEnd
          : course.endAt;
    if (startAt && endAt && startAt > endAt) {
      throw new BadRequestException('startAt must be before or equal to endAt');
    }

    const prevStartKey = course.startAt ? toVnDateKeyLocal(new Date(course.startAt)) : undefined;
    const nextStartKey = startAt ? toVnDateKeyLocal(new Date(startAt)) : undefined;
    const prevEndKey = course.endAt ? toVnDateKeyLocal(new Date(course.endAt)) : undefined;
    const nextEndKey = endAt ? toVnDateKeyLocal(new Date(endAt)) : undefined;
    const prevMeetUrl = course.defaultMeetUrl || undefined;
    const nextMeetUrl =
      dto.defaultMeetUrl !== undefined
        ? typeof dto.defaultMeetUrl === 'string' && !isClearingMeetUrl
          ? dto.defaultMeetUrl.trim()
          : undefined
        : prevMeetUrl;

    const shouldSyncSchedule =
      dto.weeklySchedule !== undefined ||
      nextMeetUrl !== prevMeetUrl ||
      nextStartKey !== prevStartKey ||
      nextEndKey !== prevEndKey;

    const updatePayload: Record<string, unknown> = { ...dto };
    const requestedStatus = dto.status ?? course.status;
    if (
      (nextStartKey !== prevStartKey || isClearingStart || dto.status) &&
      (requestedStatus === CourseStatus.ACTIVE || requestedStatus === CourseStatus.UPCOMING) &&
      (startAt || isClearingStart)
    ) {
      updatePayload.status = courseStatusForStart(startAt);
    }
    const unsetPayload: Record<string, string> = {};
    if (effectiveType) updatePayload['type'] = effectiveType;
    delete updatePayload['courseType'];
    delete updatePayload['startAt'];
    delete updatePayload['startDate'];
    delete updatePayload['endAt'];
    delete updatePayload['endDate'];
    delete updatePayload['defaultMeetUrl'];
    delete updatePayload['timezone'];
    if (dto.teacherId) updatePayload['teacherId'] = new Types.ObjectId(dto.teacherId);
    if (isClearingStart) {
      unsetPayload['startAt'] = '';
    } else if (rawUpdateStart && startAt) {
      updatePayload['startAt'] = startAt;
    }
    if (
      endAt &&
      (Boolean(rawUpdateEnd) || isClearingEnd || isAddingStartToUndatedCourse)
    ) {
      updatePayload['endAt'] = endAt;
    } else if (isClearingEnd) {
      unsetPayload['endAt'] = '';
    }
    if (dto.defaultMeetUrl !== undefined) {
      if (isClearingMeetUrl) {
        unsetPayload['defaultMeetUrl'] = '';
      } else if (typeof dto.defaultMeetUrl === 'string') {
        updatePayload['defaultMeetUrl'] = dto.defaultMeetUrl.trim();
      }
    }

    const mongoUpdate: Record<string, unknown> = { $set: updatePayload };
    if (Object.keys(unsetPayload).length > 0) {
      mongoUpdate['$unset'] = unsetPayload;
    }

    if (!isSwitchingToOneToOne && !isSwitchingToGroup) {
      const updated = await this.courseModel
        .findByIdAndUpdate(id, mongoUpdate, { new: true })
        .populate('teacherId', 'fullName email')
        .exec();

      if (updated && shouldSyncSchedule) {
        await this.syncCourseWeeklyLessons(updated, { replaceUntouchedFuture: true });
      }

      return updated!;
    }

    const courseObjectId = new Types.ObjectId(id);

    let updated: CourseDocument;
    try {
      updated = await this.runInTransaction(async (session) => {
        if (isSwitchingToOneToOne) {
          const activeCount = await this.execWithOptionalSession<number>(
            this.enrollmentModel.countDocuments({
              courseId: courseObjectId,
              status: EnrollmentStatus.ACTIVE,
            }),
            session,
          );
          if (activeCount > 1) {
            throw new ConflictException(
              'Cannot switch course to ONE_TO_ONE while multiple students are actively enrolled',
            );
          }

          const syncPromise = session
            ? this.enrollmentModel.updateMany(
              { courseId: courseObjectId, status: EnrollmentStatus.ACTIVE },
              { $set: { isOneToOneActive: true } },
              { session },
            )
            : this.enrollmentModel.updateMany(
              { courseId: courseObjectId, status: EnrollmentStatus.ACTIVE },
              { $set: { isOneToOneActive: true } },
            );
          if (typeof (syncPromise as any)?.exec === 'function') {
            await (syncPromise as any).exec();
          } else {
            await syncPromise;
          }
        } else if (isSwitchingToGroup) {
          const unsetPromise = session
            ? this.enrollmentModel.updateMany(
              { courseId: courseObjectId },
              { $unset: { isOneToOneActive: '' } },
              { session },
            )
            : this.enrollmentModel.updateMany(
              { courseId: courseObjectId },
              { $unset: { isOneToOneActive: '' } },
            );
          if (typeof (unsetPromise as any)?.exec === 'function') {
            await (unsetPromise as any).exec();
          } else {
            await unsetPromise;
          }
        }

        const txUpdated = await this.courseModel
          .findByIdAndUpdate(
            id,
            mongoUpdate,
            session ? { new: true, session } : { new: true },
          )
          .populate('teacherId', 'fullName email')
          .exec();

        return txUpdated!;
      });
    } catch (err: any) {
      if (err?.code === 11000) {
        throw new ConflictException(
          'Cannot switch course to ONE_TO_ONE while multiple students are actively enrolled',
        );
      }
      throw err;
    }

    if (updated && shouldSyncSchedule) {
      await this.syncCourseWeeklyLessons(updated, { replaceUntouchedFuture: true });
    }

    return updated;
  }

  /**
   * Archive or safely delete a course (Admin only).
   * - Never hard-deletes courses with active enrollments or assignment/enrollment/lesson history.
   * - Rejects deletion/archiving if active enrollments exist.
   */
  async remove(
    id: string,
  ): Promise<{ archived?: boolean; deleted?: boolean; message: string; course?: CourseDocument }> {
    if (!Types.ObjectId.isValid(id)) throw new NotFoundException('Course not found');

    const courseObjectId = new Types.ObjectId(id);
    const course = await this.courseModel.findById(courseObjectId).exec();
    if (!course) throw new NotFoundException('Course not found');

    const [activeEnrollments, totalEnrollments, assignmentCount, lessonCount] = await Promise.all([
      this.enrollmentModel
        .countDocuments({ courseId: courseObjectId, status: EnrollmentStatus.ACTIVE })
        .exec(),
      this.enrollmentModel.countDocuments({ courseId: courseObjectId }).exec(),
      this.assignmentModel.countDocuments({ courseId: courseObjectId }).exec(),
      this.lessonModel.countDocuments({ courseId: courseObjectId }).exec(),
    ]);

    if (activeEnrollments > 0) {
      throw new ConflictException(
        'Cannot delete or archive a course with active enrollments. Remove active students first.',
      );
    }

    const hasHistory =
      totalEnrollments > 0 ||
      assignmentCount > 0 ||
      lessonCount > 0 ||
      course.status !== CourseStatus.DRAFT;

    if (hasHistory) {
      const archivedCourse = await this.courseModel
        .findByIdAndUpdate(
          courseObjectId,
          { $set: { status: CourseStatus.ARCHIVED } },
          { new: true },
        )
        .populate('teacherId', 'fullName email')
        .exec();

      return {
        archived: true,
        message: 'Course archived to preserve history',
        course: archivedCourse!,
      };
    }

    await this.courseModel.deleteOne({ _id: courseObjectId }).exec();
    return {
      deleted: true,
      message: 'Unused draft course deleted',
    };
  }

  async getStudents(
    courseId: string,
    actor: UserDocument,
    page: number,
    limit: number,
    status?: EnrollmentStatus,
  ): Promise<{ items: unknown[]; total: number; page: number; limit: number; totalPages: number }> {
    if (!Types.ObjectId.isValid(courseId)) throw new NotFoundException('Course not found');

    const course = await leanIfAvailable(this.courseModel.findById(courseId)).exec();
    if (!course) throw new NotFoundException('Course not found');

    if (!isAdminActor(actor)) {
      if (!hasRole(actor, UserRole.TEACHER)) {
        throw new ForbiddenException('Students cannot view course student roster');
      }
      this.assertTeacherOwns(course, extractObjectId(actor._id));
    }

    const filter: Record<string, unknown> = { courseId: new Types.ObjectId(courseId) };
    if (status) {
      filter['status'] = status;
    }

    const [enrollments, total] = await Promise.all([
      leanIfAvailable(
        this.enrollmentModel
          .find(filter)
          .populate('studentId', 'fullName email phone status')
          .skip((page - 1) * limit)
          .limit(limit)
          .sort({ joinedAt: 1 }),
      ).exec(),
      this.enrollmentModel.countDocuments(filter).exec(),
    ]);

    const studentObjectIds: Types.ObjectId[] = [];
    for (const e of enrollments) {
      const raw = typeof e.toObject === 'function' ? e.toObject() : e;
      const stu = raw.studentId as any;
      const idStr =
        stu && typeof stu === 'object'
          ? (stu._id || stu.id)?.toString()
          : stu
            ? String(stu)
            : '';
      if (idStr && Types.ObjectId.isValid(idStr)) {
        studentObjectIds.push(new Types.ObjectId(idStr));
      }
    }

    const profileMap = new Map<string, Partial<StudentProfile>>();
    if (this.studentProfileModel && studentObjectIds.length > 0) {
      const profiles = await leanIfAvailable(
        this.studentProfileModel.find({ userId: { $in: studentObjectIds } }),
      ).exec();
      for (const p of profiles) {
        if (p?.userId) {
          profileMap.set(p.userId.toString(), p);
        }
      }
    }

    const items = enrollments.map((e) => {
      const raw = typeof e.toObject === 'function' ? e.toObject() : e;
      const stu = raw.studentId as any;
      const studentIdStr =
        stu && typeof stu === 'object'
          ? (stu._id || stu.id)?.toString()
          : stu
            ? String(stu)
            : '';
      const fullName = stu && typeof stu === 'object' ? stu.fullName || '' : '';
      const email = stu && typeof stu === 'object' ? stu.email || '' : '';
      const phone = stu && typeof stu === 'object' ? stu.phone || '' : '';
      const userStatus = stu && typeof stu === 'object' ? stu.status : undefined;
      const profile = profileMap.get(studentIdStr);

      return {
        enrollmentId: extractObjectId(e._id),
        studentId: studentIdStr,
        student: e.studentId,
        fullName,
        email,
        phone,
        userStatus,
        currentBand: profile?.currentBand ?? null,
        targetBand: profile?.targetBand ?? null,
        totalStudySeconds: profile?.totalStudySeconds ?? 0,
        lastActiveAt: profile?.lastStudyHeartbeatAt
          ? new Date(profile.lastStudyHeartbeatAt).toISOString()
          : null,
        penaltyPoints: profile?.penaltyPointsCache ?? 0,
        enrolledAt: e.joinedAt,
        joinedAt: e.joinedAt,
        leftAt: e.leftAt,
        status: e.status,
        history: e.history,
      };
    });

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / Math.max(1, limit)),
    };
  }

  // ── Helpers ──────────────────────────────────────────────────────────────

  assertTeacherOwns(course: CourseDocument, teacherId: string): void {
    if (extractObjectId(course.teacherId) !== teacherId) {
      throw new ForbiddenException('You do not have access to this course');
    }
  }

  async assertStudentEnrolled(courseId: string, studentId: string): Promise<void> {
    const enrollment = await leanIfAvailable(
      this.enrollmentModel.findOne({
        courseId: new Types.ObjectId(courseId),
        studentId: new Types.ObjectId(studentId),
        status: EnrollmentStatus.ACTIVE,
      }),
    ).exec();

    if (!enrollment) {
      throw new ForbiddenException('You are not enrolled in this course');
    }
  }

  async verifyCourseAccess(courseId: string, actor: UserDocument) {
    return this.findById(courseId, actor);
  }

  /**
   * Synchronize recurring weekly teaching slots into Lesson documents in Asia/Ho_Chi_Minh (+07:00).
   * - Respects `deletedScheduleSlotKeys` so lessons deleted by the teacher never reappear.
   * - Respects `isManuallyEdited: true` lessons so manual tweaks on the calendar are preserved.
   * - Automatically rolls 6 weeks ahead (or up to `endAt` / `horizonDate`) when `endAt` is omitted.
   */
  async syncCourseWeeklyLessons(
    course: any,
    options?: {
      replaceUntouchedFuture?: boolean;
      referenceNow?: Date;
      horizonDate?: Date;
    },
  ): Promise<number> {
    if (!course || !course._id || course.status === CourseStatus.ARCHIVED) {
      return 0;
    }

    const now = options?.referenceNow ?? new Date();
    const courseObjectId =
      course._id instanceof Types.ObjectId
        ? course._id
        : new Types.ObjectId(extractObjectId(course._id));

    const slots: WeeklyScheduleSlotDto[] = Array.isArray(course.weeklySchedule)
      ? course.weeklySchedule
      : [];

    const toVnDateKey = (d: Date): string =>
      new Date(d.getTime() + 7 * 3600_000).toISOString().slice(0, 10);
    const addDaysKey = (dateKey: string, days: number): string =>
      new Date(Date.parse(`${dateKey}T00:00:00Z`) + days * 86_400_000)
        .toISOString()
        .slice(0, 10);
    const dayOfWeekKey = (dateKey: string): number =>
      new Date(`${dateKey}T00:00:00Z`).getUTCDay();

    const todayVnKey = toVnDateKey(now);
    const startVnKey = course.startAt
      ? toVnDateKey(new Date(course.startAt))
      : todayVnKey;
    const fromKey = startVnKey > todayVnKey ? startVnKey : todayVnKey;
    const maxCapKey = addDaysKey(fromKey, 120);
    const rollingDefaultKey = addDaysKey(fromKey, 56); // 8 weeks rolling window

    let toKey = rollingDefaultKey;
    if (options?.horizonDate && !Number.isNaN(options.horizonDate.getTime())) {
      const horizonKey = toVnDateKey(options.horizonDate);
      if (horizonKey > toKey) {
        toKey = horizonKey < maxCapKey ? horizonKey : maxCapKey;
      }
    }
    if (course.endAt) {
      const endVnKey = toVnDateKey(new Date(course.endAt));
      toKey = endVnKey < maxCapKey ? endVnKey : maxCapKey;
    }

    const skipSlotKeys = new Set<string>(
      Array.isArray(course.deletedScheduleSlotKeys)
        ? course.deletedScheduleSlotKeys
        : [],
    );
    const untouchedFutureBackup: Record<string, unknown>[] = [];

    if (typeof (this.lessonModel as any).find === 'function') {
      let existingQuery = (this.lessonModel as any).find({
        courseId: courseObjectId,
        scheduleSlotKey: { $exists: true, $ne: null },
      });
      if (typeof existingQuery?.select === 'function') {
        existingQuery = existingQuery.select(
          'courseId title startAt endAt meetUrl type status isAutoGenerated isManuallyEdited scheduleSlotKey',
        );
      }
      if (typeof existingQuery?.lean === 'function') {
        existingQuery = existingQuery.lean();
      }
      const existingDocs =
        typeof existingQuery?.exec === 'function'
          ? await existingQuery.exec()
          : await existingQuery;
      for (const item of existingDocs || []) {
        const isReplaceableUntouchedFuture =
          Boolean(options?.replaceUntouchedFuture) &&
          item?.isAutoGenerated === true &&
          item?.isManuallyEdited !== true &&
          Boolean(item?.startAt) &&
          new Date(item.startAt) > now;
        if (isReplaceableUntouchedFuture) {
          const backupCopy: Record<string, unknown> = { ...item };
          delete backupCopy['_id'];
          delete backupCopy['__v'];
          untouchedFutureBackup.push(backupCopy);
          continue;
        }
        if (item?.scheduleSlotKey) {
          skipSlotKeys.add(String(item.scheduleSlotKey));
        }
      }
    }

    const dayLabels = [
      'Chủ nhật',
      'Thứ 2',
      'Thứ 3',
      'Thứ 4',
      'Thứ 5',
      'Thứ 6',
      'Thứ 7',
    ];
    const docsToInsert: Record<string, unknown>[] = [];

    if (slots.length > 0 && fromKey <= toKey) {
      let curKey = fromKey;
      while (curKey <= toKey) {
        const dow = dayOfWeekKey(curKey);
        for (const slot of slots) {
          if (Number(slot.dayOfWeek) !== dow) continue;
          const startHm = slot.startTimeHm ?? (slot as unknown as { startTime?: string }).startTime;
          const endHm = slot.endTimeHm ?? (slot as unknown as { endTime?: string }).endTime;
          if (!startHm || !endHm) continue;
          const slotKey = `${curKey}|${slot.dayOfWeek}|${startHm}`;
          if (skipSlotKeys.has(slotKey)) continue;

          const startAt = new Date(`${curKey}T${startHm}:00+07:00`);
          const endAt = new Date(`${curKey}T${endHm}:00+07:00`);
          if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime()) || startAt >= endAt) {
            continue;
          }

          const resolvedMeetUrl =
            slot.meetUrl?.trim() || course.defaultMeetUrl?.trim() || undefined;
          const dayLabel = dayLabels[dow] ?? 'Buổi học';
          const lessonTitle = slot.title?.trim()
            ? `${slot.title.trim()} (${course.code})`
            : `Buổi học ${dayLabel} — ${course.title}`;

          docsToInsert.push({
            courseId: courseObjectId,
            title: lessonTitle,
            startAt,
            endAt,
            meetUrl: resolvedMeetUrl,
            type: resolvedMeetUrl ? LessonType.LIVE_MEET : LessonType.WORKSHOP,
            status: LessonStatus.SCHEDULED,
            isAutoGenerated: true,
            isManuallyEdited: false,
            scheduleSlotKey: slotKey,
          });
          skipSlotKeys.add(slotKey);
        }
        curKey = addDaysKey(curKey, 1);
      }
    }

    // C-01: Validate target generation window & computed lessons BEFORE deleting untouched future lessons
    const shouldDeleteUntouchedFuture =
      Boolean(options?.replaceUntouchedFuture) &&
      typeof (this.lessonModel as any).deleteMany === 'function' &&
      (slots.length === 0 || Boolean(course.endAt) || docsToInsert.length > 0);

    if (shouldDeleteUntouchedFuture) {
      const delQuery = (this.lessonModel as any).deleteMany({
        courseId: courseObjectId,
        isAutoGenerated: true,
        isManuallyEdited: { $ne: true },
        startAt: { $gt: now },
      });
      if (typeof delQuery?.exec === 'function') {
        await delQuery.exec();
      } else {
        await delQuery;
      }
    }

    if (slots.length === 0 || fromKey > toKey) {
      return 0;
    }

    if (docsToInsert.length > 0) {
      if (typeof (this.lessonModel as any).insertMany === 'function') {
        try {
          const inserted = await (this.lessonModel as any).insertMany(docsToInsert, {
            ordered: false,
          });
          return Array.isArray(inserted) ? inserted.length : docsToInsert.length;
        } catch (err: any) {
          const isAllDuplicateKey =
            err?.code === 11000 ||
            (Array.isArray(err?.writeErrors) &&
              err.writeErrors.length > 0 &&
              err.writeErrors.every((we: any) => we?.code === 11000));
          if (isAllDuplicateKey) {
            return Array.isArray(err?.insertedDocs) ? err.insertedDocs.length : 0;
          }
          if (untouchedFutureBackup.length > 0) {
            try {
              await (this.lessonModel as any).insertMany(untouchedFutureBackup, {
                ordered: false,
              });
            } catch {
              // Best-effort rollback of untouched future auto-generated lessons
            }
          }
          throw err;
        }
      } else {
        for (const doc of docsToInsert) {
          const instance = new (this.lessonModel as any)(doc);
          if (typeof instance?.save === 'function') {
            await instance.save();
          }
        }
      }
    }

    return docsToInsert.length;
  }

  async ensureRollingLessonsForCourses(
    courseIds: Types.ObjectId[] | null,
    horizonDate?: Date,
    referenceNow?: Date,
  ): Promise<number> {
    if (courseIds !== null && courseIds.length === 0) {
      return 0;
    }
    if (typeof (this.courseModel as any).find !== 'function') {
      return 0;
    }
    const filter: Record<string, unknown> = {
      status: { $ne: CourseStatus.ARCHIVED },
      'weeklySchedule.0': { $exists: true },
    };
    if (courseIds !== null) {
      filter['_id'] = { $in: courseIds };
    }
    const q = (this.courseModel as any).find(filter);
    const courses = typeof q?.exec === 'function' ? await q.exec() : await q;
    if (!Array.isArray(courses)) return 0;

    let totalInserted = 0;
    for (const c of courses) {
      if (Array.isArray(c?.weeklySchedule) && c.weeklySchedule.length > 0) {
        totalInserted += await this.syncCourseWeeklyLessons(c, {
          replaceUntouchedFuture: false,
          referenceNow,
          horizonDate,
        });
      }
    }
    return totalInserted;
  }

  async syncAllActiveCourseWeeklyLessons(referenceNow: Date = new Date()): Promise<number> {
    const horizonDate = new Date(referenceNow.getTime() + 56 * 86_400_000);
    return this.ensureRollingLessonsForCourses(null, horizonDate, referenceNow);
  }
}
