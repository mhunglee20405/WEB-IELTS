import {
  BadRequestException,
  ForbiddenException,
  Injectable,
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
  return count;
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
      penaltyOnMiss: Boolean(raw.penaltyOnMiss),
      status: raw.status as DailyGoalStatus,
      createdAt: raw.createdAt ? new Date(raw.createdAt).toISOString() : undefined,
      updatedAt: raw.updatedAt ? new Date(raw.updatedAt).toISOString() : undefined,
    };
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

    let resolvedPassageId = dto.passageId?.trim() || undefined;
    if (dto.type === DailyGoalType.DICTATION) {
      if (!dto.dictationExerciseId) {
        throw new BadRequestException('dictationExerciseId is required for DICTATION daily goals');
      }
      if (this.dictationExerciseModel && typeof this.dictationExerciseModel.findById === 'function') {
        const ex = await this.execQuery<any>(
          this.dictationExerciseModel.findById(dto.dictationExerciseId),
        );
        if (!ex) {
          throw new NotFoundException('Dictation exercise not found');
        }
      }
    } else if (dto.type === DailyGoalType.RETRANSLATION) {
      if (!dto.examTestId) {
        throw new BadRequestException('examTestId is required for RETRANSLATION daily goals');
      }
      if (this.examTestModel && typeof this.examTestModel.findById === 'function') {
        const test = await this.execQuery<any>(this.examTestModel.findById(dto.examTestId));
        if (!test) {
          throw new NotFoundException('Exam test not found');
        }
        if (!resolvedPassageId && Array.isArray(test.parts) && test.parts.length > 0) {
          resolvedPassageId = extractObjectId(test.parts[0]._id);
        }
      }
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
      ...(resolvedPassageId ? { passageId: resolvedPassageId } : {}),
      dailyTargetCount: dto.dailyTargetCount,
      startDateVn: dto.startDateVn,
      endDateVn: dto.endDateVn,
      penaltyOnMiss: dto.penaltyOnMiss !== undefined ? dto.penaltyOnMiss : true,
      status: dto.status ?? DailyGoalStatus.ACTIVE,
    });

    const saved = await doc.save();
    return this.formatGoal({
      ...(typeof saved.toObject === 'function' ? saved.toObject() : saved),
      courseId: course,
    });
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

    return {
      items: docs.map((d) => this.formatGoal(d)),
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
    const goals = (await this.execQuery<any[]>(goalPopulated)) || [];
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

    const [progressDocs, examTests, translationDocs, approvedWaivers] = await Promise.all([
      dictationIds.length > 0 && this.dictationProgressModel
        ? this.execQuery<any[]>(
            this.dictationProgressModel.find({
              studentId: student._id,
              exerciseId: { $in: dictationIds.map((id) => new Types.ObjectId(id)) },
            }),
          )
        : Promise.resolve([]),
      examTestIds.length > 0 && this.examTestModel
        ? this.execQuery<any[]>(
            this.examTestModel.find({
              _id: { $in: examTestIds.map((id) => new Types.ObjectId(id)) },
            }),
          )
        : Promise.resolve([]),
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
              status: ExtensionRequestStatus.APPROVED,
            }),
          )
        : Promise.resolve([]),
    ]);

    const progressByExerciseId = new Map<string, any>();
    for (const p of progressDocs || []) {
      progressByExerciseId.set(extractObjectId(p.exerciseId), p);
    }

    const examTestById = new Map<string, any>();
    for (const t of examTests || []) {
      examTestById.set(extractObjectId(t._id), t);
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

    return goals.map((goal) => {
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
        const targetValue = Number(goal.dailyTargetCount) || 1;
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
      const test = testId ? examTestById.get(testId) : undefined;
      const parts: any[] = Array.isArray(test?.parts) ? test.parts : [];
      const targetPart = goal.passageId
        ? parts.find((p) => String(p?._id) === goal.passageId || String(p?.ordinal) === goal.passageId) ?? parts[0]
        : parts[0];
      const paragraphs = extractPassageParagraphs(targetPart?.contentHtml);
      const totalParagraphs = Math.max(1, paragraphs.length);
      const dayIndex = Math.max(0, diffVnDays(goal.startDateVn, todayVn));
      const activeParagraphOrdinal = (dayIndex % totalParagraphs) + 1;

      const matchingSubs = (testId ? translationsByTestId.get(testId) ?? [] : []).filter(
        (sub) => !goal.passageId || String(sub?.passageId || '') === goal.passageId,
      );
      const progressValue = countCompletedRetranslationParagraphsOnDate(matchingSubs, todayVn);
      const targetValue = Number(goal.dailyTargetCount) || 1;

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
    });
  }
}
