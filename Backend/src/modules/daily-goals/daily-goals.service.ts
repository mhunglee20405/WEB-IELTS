import { NotificationsService } from 'src/modules/notifications/notifications.service';
import { Assignment, AssignmentDocument } from 'src/database/schemas/assignment.schema';
import { StudentAssignment, StudentAssignmentDocument } from 'src/database/schemas/student-assignment.schema';
import { ExamSkill, ExamTestStatus, ExamTestPurpose, NotificationType, StudentAssignmentStatus } from 'src/database/schemas/enums';
import { availableGoals } from './goal-content';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { DailyGoal, DailyGoalDocument } from 'src/database/schemas/daily-goal.schema';
import { Course, CourseDocument } from 'src/database/schemas/course.schema';
import { Enrollment, EnrollmentDocument } from 'src/database/schemas/enrollment.schema';
import {
  DictationExercise,
  DictationExerciseDocument,
} from 'src/database/schemas/dictation-exercise.schema';
import {
  DictationProgress,
  DictationProgressDocument,
} from 'src/database/schemas/dictation-progress.schema';
import { ExamTest, ExamTestDocument } from 'src/database/schemas/exam-test.schema';
import {
  TranslationSubmission,
  TranslationSubmissionDocument,
} from 'src/database/schemas/translation-submission.schema';
import {
  ExtensionRequest,
  ExtensionRequestDocument,
} from 'src/database/schemas/extension-request.schema';
import { UserDocument } from 'src/database/schemas/user.schema';
import {
  DailyGoalStatus,
  DailyGoalType,
  EnrollmentStatus,
  ExtensionRequestStatus,
  UserRole,
} from 'src/database/schemas/enums';
import { formatVnDateTime, isValidCalendarDateVn } from 'src/common/utils/timezone.util';
import { hasRole, isAdminActor } from 'src/common/utils/role.util';
import { CreateDailyGoalDto, TeacherDailyGoalQueryDto, UpdateDailyGoalDto } from './dto/daily-goal.dto';

export function extractObjectId(ref: unknown): string {
  if (ref === null || ref === undefined) return '';
  if (ref instanceof Types.ObjectId) return ref.toHexString();
  if (typeof ref === 'object' && '_id' in ref) {
    const id = (ref as { _id: unknown })._id;
    return id instanceof Types.ObjectId ? id.toHexString() : String(id ?? '');
  }
  return String(ref);
}

export function diffVnDays(startDateVn: string, endDateVn: string): number {
  const [sy, sm, sd] = startDateVn.split('-').map(Number);
  const [ey, em, ed] = endDateVn.split('-').map(Number);
  const startMs = Date.UTC(sy, sm - 1, sd);
  const endMs = Date.UTC(ey, em - 1, ed);
  return Math.round((endMs - startMs) / 86_400_000);
}

export function extractPassageParagraphs(contentHtml?: string): string[] {
  if (!contentHtml || typeof contentHtml !== 'string') return [];
  const withBreaks = contentHtml
    .replace(/<\/p\s*>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/div\s*>/gi, '\n')
    .replace(/<[^>]+>/g, '');
  return withBreaks
    .split(/\n+/)
    .map((p) => p.replace(/&nbsp;/gi, ' ').trim())
    .filter(Boolean);
}

export function countParagraphsInText(text?: string): number {
  if (!text || typeof text !== 'string') return 0;
  return text
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean).length;
}

export function countCompletedDictationSentencesOnDate(
  progressDoc: any,
  dateVn: string,
): number {
  const stats: any[] = Array.isArray(progressDoc?.sentenceStats)
    ? progressDoc.sentenceStats
    : [];
  let count = 0;
  for (const st of stats) {
    if (!st?.completed || !st?.completedAt) continue;
    const completedDate = new Date(st.completedAt);
    if (Number.isNaN(completedDate.getTime())) continue;
    if (formatVnDateTime(completedDate).slice(0, 10) === dateVn) {
      count += 1;
    }
  }
  return Math.max(count, progressDoc?.correctByDate?.[dateVn]?.length ?? 0);
}

export function goalTarget(goal: Pick<DailyGoal, 'dailyTargetCount' | 'type' | 'startDateVn' | 'untilFinished'>,
  source?: { contentHtml?: string; sentenceCount?: number }, date?: string, progress?: any) {
  const size = goal.type === DailyGoalType.DICTATION ? source?.sentenceCount : extractPassageParagraphs(source?.contentHtml).length;
  const requested = Math.max(1, Number(goal.dailyTargetCount) || 1);
  if (!size || !date || !goal.untilFinished) return size ? Math.min(size, requested) : requested;
  const before = (day: string) => day >= goal.startDateVn && day < date;
  const completed = new Set<string>();
  if (goal.type === DailyGoalType.DICTATION) {
    for (const day of Object.keys(progress?.correctByDate ?? {})) {
      if (before(day)) for (const id of progress.correctByDate[day]) completed.add(id);
    }
    for (const stat of progress?.sentenceStats ?? []) {
      if (stat.completed && stat.completedAt && before(formatVnDateTime(new Date(stat.completedAt)).slice(0, 10))) {
        completed.add(stat.sentenceId || String(stat.sentenceIndex));
      }
    }
  } else {
    for (const segment of progress?.segments ?? []) {
      if (segmentDays(segment).some(before)) completed.add(segment.key);
    }
  }
  const threshold = goal.type === DailyGoalType.DICTATION ? Math.ceil(size * 0.8) : size;
  return Math.max(0, Math.min(requested, threshold - completed.size));
}

function segmentDays(segment: { submittedDatesVn?: string[]; submittedAt?: Date }): string[] {
  const days = segment.submittedDatesVn ?? [];
  return segment.submittedAt ? [...days, formatVnDateTime(new Date(segment.submittedAt)).slice(0, 10)] : days;
}

export function countCompletedRetranslationParagraphsOnDate(
  submissions: any[],
  dateVn: string,
): number {
  let count = 0;
  for (const sub of submissions || []) {
    const hasSegmentedTracking =
      Array.isArray(sub?.segments) &&
      sub.segments.some(
        (seg: any) =>
          Boolean(seg?.submittedAt) ||
          (Array.isArray(seg?.submittedDatesVn) && seg.submittedDatesVn.length > 0),
      );

    // Fix Round 1 (Critical #1): When a submission tracks per-segment submission dates/timestamps,
    // ALWAYS count strictly per segment to prevent retroactive inflation across multiple days
    // and preserve historical day credit across NEEDS_REVISION resets.
    if (hasSegmentedTracking) {
      for (const seg of sub.segments) {
        const segDates: string[] = Array.isArray(seg?.submittedDatesVn)
          ? seg.submittedDatesVn
          : [];
        const matchesSegDates = segDates.includes(dateVn);
        let matchesSegSubmittedAt = false;
        if (seg?.submittedAt) {
          const ts = new Date(seg.submittedAt);
          if (!Number.isNaN(ts.getTime()) && formatVnDateTime(ts).slice(0, 10) === dateVn) {
            matchesSegSubmittedAt = true;
          }
        }
        if (matchesSegDates || matchesSegSubmittedAt) {
          count += 1;
        }
      }
      continue;
    }

    // Legacy unsegmented submission fallback
    const status = String(sub?.status || '').toLowerCase();
    const isSubmittedOrReviewed = status === 'submitted' || status === 'reviewed';
    if (!isSubmittedOrReviewed) continue;

    // Never fall back to updatedAt (teacher grading mutates updatedAt).
    const matchesSubmittedDates =
      Array.isArray(sub?.submittedDatesVn) && sub.submittedDatesVn.includes(dateVn);

    let matchesSubmittedAt = false;
    if (sub?.submittedAt) {
      const ts = new Date(sub.submittedAt);
      if (!Number.isNaN(ts.getTime()) && formatVnDateTime(ts).slice(0, 10) === dateVn) {
        matchesSubmittedAt = true;
      }
    }

    if (matchesSubmittedDates || matchesSubmittedAt) {
      count += Math.max(1, countParagraphsInText(sub?.translatedText));
    }
  }
  return count;
}

@Injectable()
export class DailyGoalsService {
  constructor(
    @InjectModel(DailyGoal.name)
    private readonly dailyGoalModel: Model<DailyGoalDocument>,
    @InjectModel(Course.name)
    private readonly courseModel: Model<CourseDocument>,
    @InjectModel(Enrollment.name)
    private readonly enrollmentModel: Model<EnrollmentDocument>,
    @Optional()
    @InjectModel(DictationExercise.name)
    private readonly dictationExerciseModel?: Model<DictationExerciseDocument>,
    @Optional()
    @InjectModel(DictationProgress.name)
    private readonly dictationProgressModel?: Model<DictationProgressDocument>,
    @Optional()
    @InjectModel(ExamTest.name)
    private readonly examTestModel?: Model<ExamTestDocument>,
    @Optional()
    @InjectModel(TranslationSubmission.name)
    private readonly translationModel?: Model<TranslationSubmissionDocument>,
    @Optional()
    @InjectModel(ExtensionRequest.name)
    private readonly extensionModel?: Model<ExtensionRequestDocument>,
    @Optional() @InjectModel(Assignment.name) private readonly assignments?: Model<AssignmentDocument>,
    @Optional() @InjectModel(StudentAssignment.name) private readonly results?: Model<StudentAssignmentDocument>,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  private async execQuery<T>(query: any): Promise<T> {
    if (!query) return query;
    const ln = typeof query.lean === 'function' ? query.lean() : query;
    return typeof ln?.exec === 'function' ? await ln.exec() : await ln;
  }

  private assertCanManage(actor: UserDocument): void {
    if (!isAdminActor(actor) && !hasRole(actor, UserRole.TEACHER)) {
      throw new ForbiddenException('Only teachers or admins can manage daily goals');
    }
  }

  private formatGoal(doc: any) {
    const raw = typeof doc?.toObject === 'function' ? doc.toObject() : doc;
    const courseObj =
      raw.courseId && typeof raw.courseId === 'object' && raw.courseId._id
        ? raw.courseId
        : undefined;
    return {
      id: extractObjectId(raw._id),
      courseId: extractObjectId(raw.courseId),
      ...(courseObj?.title ? { courseTitle: courseObj.title } : {}),
      assignedBy: extractObjectId(raw.assignedBy),
      type: raw.type as DailyGoalType,
      title: raw.title,
      ...(raw.dictationExerciseId
        ? { dictationExerciseId: extractObjectId(raw.dictationExerciseId) }
        : {}),
      ...(raw.examTestId ? { examTestId: extractObjectId(raw.examTestId) } : {}),
      ...(raw.passageId ? { passageId: raw.passageId } : {}),
      dailyTargetCount: raw.dailyTargetCount,
      startDateVn: raw.startDateVn,
      endDateVn: raw.endDateVn,
      untilFinished: Boolean(raw.untilFinished),
      penaltyOnMiss: Boolean(raw.penaltyOnMiss),
      status: raw.status as DailyGoalStatus,
      createdAt: raw.createdAt ? new Date(raw.createdAt).toISOString() : undefined,
      updatedAt: raw.updatedAt ? new Date(raw.updatedAt).toISOString() : undefined,
    };
  }

  private async readingSources(id: string) {
    const courseId = new Types.ObjectId(id);
    if (!this.assignments || !this.results || !this.examTestModel) return [];
    const assigned = await this.assignments.find({ courseId, openAt: { $lte: new Date() } })
      .select('examTestId exerciseId requiredScope requiredPartId').lean().exec();
    const roster = await this.enrollmentModel.distinct('studentId', { courseId, status: EnrollmentStatus.ACTIVE });
    const passed = await this.results.find({
      assignmentId: { $in: assigned.map(a => a._id) }, studentId: { $in: roster },
      status: { $ne: StudentAssignmentStatus.EXCUSED },
      $or: [{ passedAt: { $ne: null } }, { status: StudentAssignmentStatus.PASSED }],
    }).select('assignmentId studentId').lean().exec();
    const tests = await this.examTestModel.find({
      _id: { $in: assigned.map(a => a.examTestId || a.exerciseId) },
      skill: ExamSkill.READING, status: ExamTestStatus.PUBLISHED,
      purpose: { $ne: ExamTestPurpose.MOCK_EXAM }, translationEnabled: { $ne: false },
    }).select('title parts._id parts.ordinal parts.contentHtml parts.sampleTranslationHtml').lean().exec();
    return tests.flatMap(test => {
      const parts = test.parts.flatMap((part: typeof test.parts[number] & { _id?: Types.ObjectId }) => {
        if (!part._id || !part.sampleTranslationHtml?.replace(/<[^>]*>/g, '').trim()) return [];
        const ids = new Set(assigned.filter(a => String(a.examTestId || a.exerciseId) === String(test._id)
          && (a.requiredScope !== 'PART' || a.requiredPartId === String(part._id))).map(a => String(a._id)));
        const students = [...new Set(passed.filter(p => ids.has(String(p.assignmentId))).map(p => String(p.studentId)))];
        const paragraphs = extractPassageParagraphs(part.contentHtml).length;
        return students.length && paragraphs ? [{ id: String(part._id), partNumber: part.ordinal, paragraphs, students }] : [];
      });
      return parts.length ? [{ id: String(test._id), title: test.title, parts }] : [];
    });
  }

  async readingOptions(courseId: string, actor: UserDocument) {
    this.assertCanManage(actor);
    if (!Types.ObjectId.isValid(courseId)) throw new BadRequestException('Invalid course');
    const course = await this.courseModel.findById(courseId).lean().exec();
    if (!course || (!isAdminActor(actor) && extractObjectId(course.teacherId) !== extractObjectId(actor._id))) {
      throw new ForbiddenException('You do not teach this course');
    }
    return (await this.readingSources(courseId)).map(test => ({
      ...test, parts: test.parts.map(({ students, ...part }) => ({ ...part, eligibleCount: students.length })),
    }));
  }

  private async checkContent(goal: DailyGoalDocument) {
    const available = await availableGoals([goal], this.dictationExerciseModel, this.examTestModel);
    const content = available.get(goal);
    if (!content) throw new BadRequestException('Chọn bài đã công bố và học viên có thể mở được.');
    if (content.passageId) {
      goal.passageId = content.passageId;
      const tests = await this.readingSources(extractObjectId(goal.courseId));
      const part = tests.find(t => t.id === String(goal.examTestId))?.parts.find(p => p.id === content.passageId);
      if (!part) throw new BadRequestException('Chọn bài Reading đã giao, có bản dịch mẫu và học viên đã đạt.');
      goal.eligibleStudentIds ??= part.students.map(id => new Types.ObjectId(id));
    }
  }

  async create(dto: CreateDailyGoalDto, actor: UserDocument) {
    this.assertCanManage(actor);

    if (!isValidCalendarDateVn(dto.startDateVn) || !isValidCalendarDateVn(dto.endDateVn)) {
      throw new BadRequestException('startDateVn and endDateVn must be valid calendar dates (YYYY-MM-DD)');
    }
    if (dto.startDateVn > dto.endDateVn) {
      throw new BadRequestException('startDateVn must be on or before endDateVn');
    }

    const course = await this.execQuery<any>(this.courseModel.findById(dto.courseId));
    if (!course) {
      throw new NotFoundException('Course not found');
    }
    if (!isAdminActor(actor) && extractObjectId(course.teacherId) !== extractObjectId(actor._id)) {
      throw new ForbiddenException('You do not teach this course');
    }

    const doc = new this.dailyGoalModel({
      courseId: new Types.ObjectId(dto.courseId),
      assignedBy: actor._id as Types.ObjectId,
      type: dto.type,
      title: dto.title.trim(),
      ...(dto.dictationExerciseId
        ? { dictationExerciseId: new Types.ObjectId(dto.dictationExerciseId) }
        : {}),
      ...(dto.examTestId ? { examTestId: new Types.ObjectId(dto.examTestId) } : {}),
      ...(dto.passageId ? { passageId: dto.passageId.trim() } : {}),
      dailyTargetCount: dto.dailyTargetCount,
      startDateVn: dto.startDateVn,
      endDateVn: dto.untilFinished && course.endAt ? formatVnDateTime(new Date(course.endAt)).slice(0, 10) : dto.endDateVn,
      untilFinished: dto.untilFinished,
      penaltyOnMiss: dto.penaltyOnMiss !== undefined ? dto.penaltyOnMiss : true,
      status: dto.status ?? DailyGoalStatus.ACTIVE,
    });

    if (doc.endDateVn < doc.startDateVn) throw new BadRequestException('Lớp kết thúc trước ngày bắt đầu mục tiêu.');
    await this.checkContent(doc);
    const recipients = doc.eligibleStudentIds ?? await this.enrollmentModel.distinct('studentId', {
      courseId: doc.courseId, status: EnrollmentStatus.ACTIVE,
    });
    const saved = await doc.save();
    if (this.notifications && saved.status === DailyGoalStatus.ACTIVE) {
      const deliveries = await Promise.allSettled(recipients.map(id => this.notifications!.create({
        userId: String(id), type: NotificationType.OTHER, title: 'Mục tiêu mỗi ngày mới',
        body: saved.title + ' · ' + saved.dailyTargetCount + (saved.type === DailyGoalType.DICTATION ? ' câu' : ' đoạn') + '/ngày từ ' + saved.startDateVn,
        payload: { dailyGoalId: String(saved._id), href: '/student/assignments' },
        idempotencyKey: 'new-goal:' + String(saved._id) + ':' + String(id),
      })));
      const failed = deliveries.filter(result => result.status === 'rejected').length;
      if (failed) Logger.warn(`Failed to notify ${failed} students for daily goal ${saved._id}`, DailyGoalsService.name);
    }
    return this.formatGoal({
      ...(typeof saved.toObject === 'function' ? saved.toObject() : saved),
      courseId: course,
    });
  }

  // Batch the two progress collections once for a whole roster or a student's calendar.
  private async completionDates(goals: DailyGoalDocument[], studentIds: Types.ObjectId[], from: string, to: string, finished?: Set<string>) {
    const dates = new Map<string, Set<string>>();
    if (!goals.length || !studentIds.length) return dates;
    const exerciseIds = goals.flatMap(g => g.dictationExerciseId ? [g.dictationExerciseId] : []);
    const tests = goals.flatMap(g => g.examTestId ? [g.examTestId] : []);
    const [content, progress, translations] = await Promise.all([
      availableGoals(goals, this.dictationExerciseModel, this.examTestModel),
      this.dictationProgressModel && exerciseIds.length ? this.dictationProgressModel.find({
        studentId: { $in: studentIds }, exerciseId: { $in: exerciseIds },
      }).select('studentId exerciseId sentenceStats.completedAt sentenceStats.completed sentenceStats.sentenceIndex sentenceStats.sentenceId correctByDate').lean().exec() : [],
      this.translationModel && tests.length ? this.translationModel.find({
        studentId: { $in: studentIds }, testId: { $in: tests },
      }).select('studentId testId passageId status segments.key segments.submittedAt segments.submittedDatesVn submittedAt submittedDatesVn translatedText').lean().exec() : [],
    ]);
    for (const goal of goals) {
      const add = (student: unknown, date: string, count: number, record: unknown) => {
        const target = goalTarget(goal, content.get(goal), date, record);
        if (!target || count < target || date < from || date > to || date < goal.startDateVn || date > goal.endDateVn) return;
        const key = extractObjectId(goal._id) + ':' + extractObjectId(student);
        if (!dates.has(key)) dates.set(key, new Set());
        dates.get(key)!.add(date);
      };
      if (goal.type === DailyGoalType.DICTATION) {
        for (const p of progress) {
          if (String(p.exerciseId) !== String(goal.dictationExerciseId)) continue;
          if (finished && !goalTarget(goal, content.get(goal), to, p)) finished.add(String(goal._id) + ':' + String(p.studentId));
          const days = new Set(Object.keys(p.correctByDate ?? {}));
          for (const s of p.sentenceStats ?? []) if (s.completedAt) days.add(formatVnDateTime(s.completedAt).slice(0, 10));
          for (const date of days) if (date >= from && date <= to) add(p.studentId, date, countCompletedDictationSentencesOnDate(p, date), p);
        }
      } else {
        for (const sub of translations) {
          if (String(sub.testId) !== String(goal.examTestId) || String(sub.passageId) !== goal.passageId) continue;
          if (finished && !goalTarget(goal, content.get(goal), to, sub)) finished.add(String(goal._id) + ':' + String(sub.studentId));
          const days = new Set<string>();
          for (const part of [sub, ...(sub.segments ?? [])]) {
            if (part.submittedAt) days.add(formatVnDateTime(part.submittedAt).slice(0, 10));
            for (const day of part.submittedDatesVn ?? []) days.add(day);
          }
          for (const date of days) if (date >= from && date <= to) add(sub.studentId, date, countCompletedRetranslationParagraphsOnDate([sub], date), sub);
        }
      }
    }
    return dates;
  }

  async completedStudyDays(studentId: Types.ObjectId, to: string, from = '') {
    const courseIds = await this.enrollmentModel.distinct('courseId', { studentId });
    const goals = await this.dailyGoalModel.find({
      courseId: { $in: courseIds }, startDateVn: { $lte: to }, endDateVn: { $gte: from },
      $or: [{ eligibleStudentIds: { $exists: false } }, { eligibleStudentIds: studentId }],
    }).exec();
    const credit = await this.completionDates(goals, [studentId], from, to);
    return new Set([...credit.values()].flatMap(days => [...days]));
  }

  async listForTeacher(actor: UserDocument, query: TeacherDailyGoalQueryDto = {}) {
    this.assertCanManage(actor);

    const filter: Record<string, any> = {};
    if (isAdminActor(actor)) {
      if (query.courseId) {
        filter.courseId = new Types.ObjectId(query.courseId);
      }
    } else {
      const teacherCourses =
        (await this.execQuery<any[]>(
          this.courseModel.find({ teacherId: actor._id }).select('_id'),
        )) || [];
      const teacherCourseIds = teacherCourses.map((c) => c._id);
      if (query.courseId) {
        if (!teacherCourseIds.some((id) => extractObjectId(id) === query.courseId)) {
          throw new ForbiddenException('You do not teach this course');
        }
        filter.courseId = new Types.ObjectId(query.courseId);
      } else {
        filter.courseId = { $in: teacherCourseIds };
      }
    }

    if (query.status) {
      filter.status = query.status;
    }

    const q = this.dailyGoalModel.find(filter);
    const populated =
      typeof (q as any)?.populate === 'function' ? (q as any).populate('courseId', 'code title') : q;
    const sorted =
      typeof (populated as any)?.sort === 'function'
        ? (populated as any).sort({ createdAt: -1 })
        : populated;
    const docs = (await this.execQuery<any[]>(sorted)) || [];

    const today = formatVnDateTime(new Date()).slice(0, 10);
    const active = docs.filter(g => g.status === DailyGoalStatus.ACTIVE && g.startDateVn <= today && g.endDateVn >= today);
    const counts = new Map<string, { completedToday: number; eligibleToday: number }>();
    if (active.length) {
      const roster = await this.enrollmentModel.find({
        courseId: { $in: active.map(g => new Types.ObjectId(extractObjectId(g.courseId))) }, status: EnrollmentStatus.ACTIVE,
      }).select('courseId studentId').lean().exec();
      const finished = new Set<string>();
      const credit = await this.completionDates(active, roster.map(e => e.studentId), today, today, finished);
      for (const goal of active) {
        const id = extractObjectId(goal._id);
        const students = roster.filter(e => !finished.has(id + ':' + String(e.studentId)) && extractObjectId(e.courseId) === extractObjectId(goal.courseId)
          && (!goal.eligibleStudentIds || goal.eligibleStudentIds.some((sid: unknown) => extractObjectId(sid) === String(e.studentId))));
        counts.set(id, {
          eligibleToday: students.length,
          completedToday: students.filter(e => credit.get(id + ':' + String(e.studentId))?.has(today)).length,
        });
      }
    }
    return {
      items: docs.map(d => ({ ...this.formatGoal(d), ...counts.get(extractObjectId(d._id)) })),
    };
  }

  async update(id: string, dto: UpdateDailyGoalDto, actor: UserDocument) {
    this.assertCanManage(actor);
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('Daily goal not found');
    }

    const existing = await this.dailyGoalModel.findById(id).exec();
    if (!existing) {
      throw new NotFoundException('Daily goal not found');
    }

    const course = await this.execQuery<any>(this.courseModel.findById(existing.courseId));
    if (!isAdminActor(actor) && extractObjectId(course?.teacherId) !== extractObjectId(actor._id)) {
      throw new ForbiddenException('You do not teach this course');
    }

    const nextStart = dto.startDateVn ?? existing.startDateVn;
    const nextEnd = dto.endDateVn ?? existing.endDateVn;
    if (!isValidCalendarDateVn(nextStart) || !isValidCalendarDateVn(nextEnd)) {
      throw new BadRequestException('startDateVn and endDateVn must be valid calendar dates (YYYY-MM-DD)');
    }
    if (nextStart > nextEnd) {
      throw new BadRequestException('startDateVn must be on or before endDateVn');
    }

    if (dto.title !== undefined) existing.title = dto.title.trim();
    if (dto.dailyTargetCount !== undefined) existing.dailyTargetCount = dto.dailyTargetCount;
    if (dto.startDateVn !== undefined) existing.startDateVn = dto.startDateVn;
    if (dto.endDateVn !== undefined) existing.endDateVn = dto.endDateVn;
    if (dto.penaltyOnMiss !== undefined) existing.penaltyOnMiss = dto.penaltyOnMiss;
    if (dto.status !== undefined) existing.status = dto.status;
    if (dto.dictationExerciseId !== undefined) {
      existing.dictationExerciseId = new Types.ObjectId(dto.dictationExerciseId);
    }
    if (dto.examTestId !== undefined) {
      existing.examTestId = new Types.ObjectId(dto.examTestId);
    }
    if (dto.passageId !== undefined) {
      existing.passageId = dto.passageId.trim();
    }

    if (existing.status === DailyGoalStatus.ACTIVE || dto.dictationExerciseId !== undefined ||
        dto.examTestId !== undefined || dto.passageId !== undefined) {
      if (dto.examTestId && dto.passageId === undefined) existing.passageId = undefined;
      if (dto.examTestId || dto.passageId) existing.eligibleStudentIds = undefined;
      await this.checkContent(existing);
    }
    const saved = await existing.save();
    return this.formatGoal(saved);
  }

  async getStudentTodayGoals(student: UserDocument, referenceDate: Date = new Date()) {
    const todayVn = formatVnDateTime(referenceDate).slice(0, 10);

    const enrollments =
      (await this.execQuery<any[]>(
        this.enrollmentModel.find({
          studentId: student._id,
          status: EnrollmentStatus.ACTIVE,
        }),
      )) || [];
    const courseIds = enrollments.map((e) => e.courseId).filter(Boolean);
    if (courseIds.length === 0) {
      return [];
    }

    const goalQuery = this.dailyGoalModel.find({
      courseId: { $in: courseIds },
      status: DailyGoalStatus.ACTIVE,
      startDateVn: { $lte: todayVn },
      endDateVn: { $gte: todayVn },
    });
    const goalPopulated =
      typeof (goalQuery as any)?.populate === 'function'
        ? (goalQuery as any).populate('courseId', 'code title')
        : goalQuery;
    const goals = ((await this.execQuery<any[]>(goalPopulated)) || []).filter(g =>
      !g.eligibleStudentIds || g.eligibleStudentIds.some((id: unknown) => extractObjectId(id) === extractObjectId(student._id)));
    if (goals.length === 0) {
      return [];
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

    const [progressDocs, available, translationDocs, approvedWaivers] = await Promise.all([
      dictationIds.length > 0 && this.dictationProgressModel
        ? this.execQuery<any[]>(
            this.dictationProgressModel.find({
              studentId: student._id,
              exerciseId: { $in: dictationIds.map((id) => new Types.ObjectId(id)) },
            }),
          )
        : Promise.resolve([]),
      availableGoals(goals, this.dictationExerciseModel, this.examTestModel),
      examTestIds.length > 0 && this.translationModel
        ? this.execQuery<any[]>(
            this.translationModel.find({
              studentId: student._id,
              testId: { $in: examTestIds.map((id) => new Types.ObjectId(id)) },
            }),
          )
        : Promise.resolve([]),
      this.extensionModel
        ? this.execQuery<any[]>(
            this.extensionModel.find({
              studentId: student._id,
              targetDateVn: todayVn,
              status: { $in: [ExtensionRequestStatus.APPROVED, ExtensionRequestStatus.PENDING] },
            }),
          )
        : Promise.resolve([]),
    ]);

    const progressByExerciseId = new Map<string, any>();
    for (const p of progressDocs || []) {
      progressByExerciseId.set(extractObjectId(p.exerciseId), p);
    }

    const translationsByTestId = new Map<string, any[]>();
    for (const sub of translationDocs || []) {
      const key = extractObjectId(sub.testId);
      const list = translationsByTestId.get(key) ?? [];
      list.push(sub);
      translationsByTestId.set(key, list);
    }

    const waivedGoalIds = new Set<string>();
    const waivedCourseIds = new Set<string>();
    for (const ext of approvedWaivers || []) {
      if (ext?.dailyGoalId) {
        waivedGoalIds.add(extractObjectId(ext.dailyGoalId));
      } else if (!ext?.studentAssignmentId && ext?.courseId && ext?.targetDateVn === todayVn) {
        waivedCourseIds.add(extractObjectId(ext.courseId));
      }
    }

    return goals.filter(goal => available.has(goal)).map((goal) => {
      const id = extractObjectId(goal._id);
      const cid = extractObjectId(goal.courseId);
      const courseTitle =
        goal.courseId && typeof goal.courseId === 'object' ? goal.courseId.title : undefined;
      const waivedToday = waivedGoalIds.has(id) || waivedCourseIds.has(cid);

      if (goal.type === DailyGoalType.DICTATION) {
        const exId = goal.dictationExerciseId
          ? extractObjectId(goal.dictationExerciseId)
          : undefined;
        const progressDoc = exId ? progressByExerciseId.get(exId) : undefined;
        const progressValue = countCompletedDictationSentencesOnDate(progressDoc, todayVn);
        const targetValue = goalTarget(goal, available.get(goal), todayVn, progressDoc);
        return {
          id,
          courseId: cid,
          ...(courseTitle ? { courseTitle } : {}),
          type: DailyGoalType.DICTATION,
          title: goal.title,
          skill: 'listening',
          completed: progressValue >= targetValue,
          waivedToday,
          targetValue,
          progressValue,
          dailyTargetCount: targetValue,
          startDateVn: goal.startDateVn,
          endDateVn: goal.endDateVn,
          penaltyOnMiss: Boolean(goal.penaltyOnMiss),
          status: goal.status as DailyGoalStatus,
          ...(exId ? { dictationExerciseId: exId } : {}),
          dateVn: todayVn,
        };
      }

      const testId = goal.examTestId ? extractObjectId(goal.examTestId) : undefined;
      const paragraphs = extractPassageParagraphs(available.get(goal)?.contentHtml);
      const totalParagraphs = Math.max(1, paragraphs.length);
      const dayIndex = Math.max(0, diffVnDays(goal.startDateVn, todayVn));

      const matchingSubs = (testId ? translationsByTestId.get(testId) ?? [] : []).filter(
        (sub) => !goal.passageId || String(sub?.passageId || '') === goal.passageId,
      );
      const progressValue = countCompletedRetranslationParagraphsOnDate(matchingSubs, todayVn);
      const remaining = paragraphs.findIndex((_, i) => !segmentDays(matchingSubs[0]?.segments?.[i] ?? {})
        .some(day => day >= goal.startDateVn && day <= todayVn));
      const activeParagraphOrdinal = goal.untilFinished && remaining >= 0 ? remaining + 1 : ((dayIndex * goal.dailyTargetCount + Math.min(progressValue, goal.dailyTargetCount - 1)) % totalParagraphs) + 1;
      const targetValue = goalTarget(goal, available.get(goal), todayVn, matchingSubs[0]);

      return {
        id,
        courseId: cid,
        ...(courseTitle ? { courseTitle } : {}),
        type: DailyGoalType.RETRANSLATION,
        title: goal.title,
        skill: 'reading',
        completed: progressValue >= targetValue,
        waivedToday,
        targetValue,
        progressValue,
        dailyTargetCount: targetValue,
        startDateVn: goal.startDateVn,
        endDateVn: goal.endDateVn,
        penaltyOnMiss: Boolean(goal.penaltyOnMiss),
        status: goal.status as DailyGoalStatus,
        ...(testId ? { examTestId: testId } : {}),
        ...(goal.passageId ? { passageId: goal.passageId } : {}),
        activeParagraphOrdinal,
        totalParagraphs,
        dateVn: todayVn,
      };
    }).filter(item => item.targetValue > 0);
  }
}
