import { AssignmentProgressService } from './assignment-progress.service';
import { ExamAttempt, ExamAttemptDocument } from 'src/database/schemas/exam-attempt.schema';
import { OPENABLE_STATUSES, canAttemptAssignment, canExtendAssignment, displayScore, isBeforeOpening, resolveAssignmentWindow } from 'src/common/utils/assignment-window';
import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  ConflictException,
  Optional,
  Logger,
  OnModuleInit,
} from '@nestjs/common';
import { InjectModel, InjectConnection } from '@nestjs/mongoose';
import { ClientSession, Model, Connection, Types } from 'mongoose';
import { Assignment, AssignmentDocument, ExerciseSnapshot, assignmentHash, deliveryKey } from 'src/database/schemas/assignment.schema';
import { Course, CourseDocument } from 'src/database/schemas/course.schema';
import { Exercise, ExerciseDocument } from 'src/database/schemas/exercise.schema';
import { ExamTest, ExamTestDocument } from 'src/database/schemas/exam-test.schema';
import { Enrollment, EnrollmentDocument } from 'src/database/schemas/enrollment.schema';
import {
  StudentAssignment,
  StudentAssignmentDocument,
} from 'src/database/schemas/student-assignment.schema';
import { Submission, SubmissionDocument } from 'src/database/schemas/submission.schema';
import {
  TranslationSubmission,
  TranslationSubmissionDocument,
} from 'src/database/schemas/translation-submission.schema';
import { UserDocument } from 'src/database/schemas/user.schema';
import {
  AssignmentStatus,
  CourseStatus,
  EnrollmentStatus,
  ExerciseStatus,
  ExamTestStatus,
  NotificationType,
  StudentAssignmentStatus,
  UserRole,
} from 'src/database/schemas/enums';
import { CreateAssignmentDto } from './dto/create-assignment.dto';
import { UpdateAssignmentDto } from './dto/update-assignment.dto';
import {
  AssignmentQueryDto,
  StudentAssignmentQueryDto,
} from './dto/assignment-query.dto';
import { getRuntimeAcademicSettings } from 'src/common/constants';
import { hasRole, isAdminActor } from 'src/common/utils/role.util';
import { formatVnDateTime, createVnDailyBounds } from 'src/common/utils/timezone.util';
import { shiftVnDate } from 'src/modules/study-sessions/study-sessions.service';
import { ExerciseMapper } from 'src/modules/exercises/mappers/exercise.mapper';
import { NotificationsService } from 'src/modules/notifications/notifications.service';
import { AuditService } from 'src/modules/audit/audit.service';

export function extractObjectId(ref: unknown): string {
  if (ref === null || ref === undefined) {
    return '';
  }
  if (ref instanceof Types.ObjectId) {
    return ref.toHexString();
  }
  if (ref && typeof ref === 'object' && '_id' in ref) {
    const id = (ref as { _id: unknown })._id;
    if (id === null || id === undefined) {
      return '';
    }
    return id instanceof Types.ObjectId ? id.toHexString() : String(id);
  }
  return String(ref);
}

/**
 * Computes assignment lifecycle status based on current time:
 * DRAFT -> SCHEDULED (now < availableAt) -> AVAILABLE (availableAt <= now < dueAt) -> EXPIRED (now >= dueAt)
 */
export function computeAssignmentLifecycleStatus(
  assignment: any,
  now: Date = new Date(),
): string {
  const status = assignment.status;
  if (status === AssignmentStatus.DRAFT || status === 'DRAFT') {
    return 'DRAFT';
  }
  if (status === AssignmentStatus.ARCHIVED || status === AssignmentStatus.CLOSED) {
    return String(status).toUpperCase();
  }
  const nowMs = now.getTime();
  const openMs = new Date(assignment.openAt).getTime();
  const deadlineMs = new Date(assignment.deadlineAt).getTime();

  if (nowMs < openMs) {
    return 'SCHEDULED';
  }
  if (nowMs >= openMs && nowMs < deadlineMs) {
    return 'AVAILABLE';
  }
  return 'EXPIRED';
}

/**
 * Computes student assignment status based on submission and deadline bounds:
 * Returns status, scheduleStatus (DRAFT, SCHEDULED, AVAILABLE, EXPIRED, COMPLETED), isAvailable and remainingSeconds.
 */
export function computeStudentAssignmentLifecycleStatus(
  assignment: any,
  studentAssignment: any,
  now: Date = new Date(),
): { status: string; scheduleStatus: string; isAvailable: boolean; remainingSeconds: number } {
  const nowMs = now.getTime();
  const openMs = new Date(assignment.openAt).getTime();
  const effectiveDeadlineMs = new Date(studentAssignment.effectiveDeadlineAt).getTime();

  const attemptsCount =
    studentAssignment.attemptsCount ?? (studentAssignment.lastSubmittedAt ? 1 : 0);
  const maxAttempts = assignment?.maxAttempts;
  const canRetakeSubmitted =
    studentAssignment.status === StudentAssignmentStatus.SUBMITTED &&
    Boolean(assignment?.allowRetake) &&
    (maxAttempts === undefined || maxAttempts === null || attemptsCount < maxAttempts);

  const isCompleted =
    Boolean(studentAssignment.isTargetAchieved) ||
    studentAssignment.status === StudentAssignmentStatus.PASSED ||
    studentAssignment.status === StudentAssignmentStatus.COMPLETED ||
    (studentAssignment.status === StudentAssignmentStatus.SUBMITTED && !canRetakeSubmitted);

  if (isCompleted) {
    return {
      status: studentAssignment.status || 'completed',
      scheduleStatus: 'COMPLETED',
      isAvailable: false,
      remainingSeconds: 0,
    };
  }

  if (assignment.status && !OPENABLE_STATUSES.includes(assignment.status)) {
    return {
      status: studentAssignment.status || StudentAssignmentStatus.NOT_STARTED,
      scheduleStatus: String(assignment.status).toUpperCase(),
      isAvailable: false,
      remainingSeconds: 0,
    };
  }

  // If current time is earlier than assignment opening time (e.g. before 06:00 AM VN)
  if (nowMs < openMs) {
    return {
      status: StudentAssignmentStatus.NOT_STARTED,
      scheduleStatus: 'SCHEDULED',
      isAvailable: false,
      remainingSeconds: Math.max(0, Math.floor((openMs - nowMs) / 1000)),
    };
  }

  if (nowMs >= effectiveDeadlineMs) {
    return {
      status: StudentAssignmentStatus.OVERDUE,
      scheduleStatus: 'EXPIRED',
      isAvailable: false,
      remainingSeconds: 0,
    };
  }

  return {
    status: studentAssignment.status || StudentAssignmentStatus.NOT_STARTED,
    scheduleStatus: 'AVAILABLE',
    isAvailable: true,
    remainingSeconds: Math.max(0, Math.floor((effectiveDeadlineMs - nowMs) / 1000)),
  };
}

type ExamScope = Pick<CreateAssignmentDto, 'requiredScope' | 'requiredPartId' | 'selectedQuestionGroupIds'>;

function scopedExamParts(test: ExamTest, scope: ExamScope) {
  const mode = scope.requiredScope ?? 'FULL';
  if (test.allowedModes?.length && !test.allowedModes.some((value) => value === mode)) {
    throw new BadRequestException('Đề thi không hỗ trợ phạm vi đã chọn');
  }
  if (mode === 'PART' && !scope.requiredPartId) {
    throw new BadRequestException('requiredPartId is required when requiredScope is PART');
  }
  const parts = (test.parts ?? []).filter(
    (part) => mode === 'FULL' || extractObjectId(part) === scope.requiredPartId,
  );
  if (mode === 'PART' && !parts.length) {
    throw new BadRequestException('requiredPartId does not exist in this exam test');
  }
  const ids = new Set(scope.selectedQuestionGroupIds);
  const selected = parts.map((part) => ({
    part,
    groups: (part.questionGroups ?? []).filter((group) => !ids.size || ids.has(extractObjectId(group))),
  }));
  if (ids.size && selected.reduce((sum, item) => sum + item.groups.length, 0) !== ids.size) {
    throw new BadRequestException('Nhóm câu hỏi không thuộc phạm vi đã chọn');
  }
  return selected;
}

function examSnapshot(test: ExamTest, scope: ExamScope): ExerciseSnapshot {
  const parts = scopedExamParts(test, scope);
  return {
    title: test.title,
    type: test.skill.toLowerCase() as ExerciseSnapshot['type'],
    passage: parts.map(({ part }) => part.contentHtml || (part as any).passage).filter(Boolean).join('\n\n'),
    questions: parts.flatMap(({ groups }) => groups.flatMap((group) => group.questions ?? [])) as unknown as ExerciseSnapshot['questions'],
    passScore: test.passScore,
    version: test.version,
  };
}

@Injectable()
export class AssignmentsService implements OnModuleInit {
  private readonly logger = new Logger(AssignmentsService.name);

  constructor(
    private readonly progress: AssignmentProgressService,
    @InjectModel(Assignment.name) private assignmentModel: Model<AssignmentDocument>,
    @InjectModel(Course.name) private courseModel: Model<CourseDocument>,
    @InjectModel(Exercise.name) private exerciseModel: Model<ExerciseDocument>,
    @InjectModel(Enrollment.name) private enrollmentModel: Model<EnrollmentDocument>,
    @InjectModel(StudentAssignment.name)
    private studentAssignmentModel: Model<StudentAssignmentDocument>,
    @InjectModel(ExamTest.name) @Optional() private examTestModel?: Model<ExamTestDocument>,
    @InjectModel(Submission.name) @Optional() private submissionModel?: Model<SubmissionDocument>,
    @InjectModel(TranslationSubmission.name) @Optional() private translationModel?: Model<TranslationSubmissionDocument>,
    @Optional() private notificationsService?: NotificationsService,
    @Optional() private auditService?: AuditService,
    @Optional() @InjectConnection() private readonly connection?: Connection,
    @Optional() @InjectModel(ExamAttempt.name) private readonly examAttempts?: Model<ExamAttemptDocument>,
  ) {}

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

  private async execQuery<T>(query: any): Promise<T> {
    if (!query) return query;
    return typeof query.exec === 'function' ? await query.exec() : await query;
  }

  private async hydrateAssignmentRefs(assignments: any[]): Promise<{
    exerciseMap: Map<string, any>;
    examTestMap: Map<string, any>;
  }> {
    const exerciseMap = new Map<string, any>();
    const examTestMap = new Map<string, any>();
    const exerciseLookupIds = new Set<string>();
    const examTestLookupIds = new Set<string>();

    for (const asg of assignments || []) {
      if (!asg) continue;
      const raw = typeof asg.toObject === 'function' ? asg.toObject() : asg;

      if (raw.exerciseId && typeof raw.exerciseId === 'object' && (raw.exerciseId.title || raw.exerciseId.type)) {
        const idStr = extractObjectId(raw.exerciseId);
        if (idStr) exerciseMap.set(idStr, raw.exerciseId);
      } else if (raw.exerciseId != null) {
        const idStr = extractObjectId(raw.exerciseId);
        if (idStr) exerciseLookupIds.add(idStr);
      }

      if (raw.examTestId && typeof raw.examTestId === 'object' && (raw.examTestId.title || raw.examTestId.skill)) {
        const idStr = extractObjectId(raw.examTestId);
        if (idStr) examTestMap.set(idStr, raw.examTestId);
      } else if (raw.examTestId != null) {
        const idStr = extractObjectId(raw.examTestId);
        if (idStr) examTestLookupIds.add(idStr);
      }
    }

    const exerciseIdsToFetch = Array.from(exerciseLookupIds).filter((id) => !exerciseMap.has(id));
    if (exerciseIdsToFetch.length > 0 && this.exerciseModel) {
      const objectIds = exerciseIdsToFetch.map((id) =>
        Types.ObjectId.isValid(id) ? new Types.ObjectId(id) : id,
      );
      if (typeof this.exerciseModel.find === 'function') {
        const q = this.exerciseModel.find({ _id: { $in: objectIds } });
        const docs = await (typeof q?.select === 'function'
          ? this.execQuery<any[]>(q.select('title type passScore'))
          : this.execQuery<any[]>(q));
        for (const ex of docs || []) {
          const exId = extractObjectId(ex._id);
          if (exId) exerciseMap.set(exId, ex);
        }
      } else if (typeof this.exerciseModel.findById === 'function') {
        for (const id of exerciseIdsToFetch) {
          const q = this.exerciseModel.findById(id);
          const ex = q
            ? await (typeof q?.select === 'function'
                ? this.execQuery<any>(q.select('title type passScore'))
                : this.execQuery<any>(q))
            : null;
          if (ex) {
            const exId = extractObjectId(ex._id);
            if (exId) exerciseMap.set(exId, ex);
          }
        }
      }
    }

    // Legacy ExamTest assignments store the ExamTest._id in exerciseId without examTestId
    for (const id of exerciseLookupIds) {
      if (!exerciseMap.has(id)) {
        examTestLookupIds.add(id);
      }
    }

    const examTestIdsToFetch = Array.from(examTestLookupIds).filter((id) => !examTestMap.has(id));
    if (examTestIdsToFetch.length > 0 && this.examTestModel) {
      const objectIds = examTestIdsToFetch.map((id) =>
        Types.ObjectId.isValid(id) ? new Types.ObjectId(id) : id,
      );
      if (typeof this.examTestModel.find === 'function') {
        const q = this.examTestModel.find({ _id: { $in: objectIds } });
        const docs = await (typeof q?.select === 'function'
          ? this.execQuery<any[]>(q.select('title skill passScore'))
          : this.execQuery<any[]>(q));
        for (const t of docs || []) {
          const tId = extractObjectId(t._id);
          if (tId) examTestMap.set(tId, t);
        }
      } else if (typeof this.examTestModel.findById === 'function') {
        for (const id of examTestIdsToFetch) {
          const q = this.examTestModel.findById(id);
          const t = q
            ? await (typeof q?.select === 'function'
                ? this.execQuery<any>(q.select('title skill passScore'))
                : this.execQuery<any>(q))
            : null;
          if (t) {
            const tId = extractObjectId(t._id);
            if (tId) examTestMap.set(tId, t);
          }
        }
      }
    }

    return { exerciseMap, examTestMap };
  }

  private resolveAssignmentMediaMeta(
    raw: any,
    refs?: { exerciseMap: Map<string, any>; examTestMap: Map<string, any> },
  ): {
    exerciseId: string;
    examTestId?: string;
    exercise?: { id: string; title: string; type: string; passScore?: number };
    exerciseType: string;
  } {
    const rawExerciseId = raw.exerciseId != null ? extractObjectId(raw.exerciseId) : '';
    const rawExamTestId = raw.examTestId != null ? extractObjectId(raw.examTestId) : '';

    const resolvedExercise =
      raw.exerciseId && typeof raw.exerciseId === 'object' && (raw.exerciseId.title || raw.exerciseId.type)
        ? raw.exerciseId
        : rawExerciseId
          ? refs?.exerciseMap?.get(rawExerciseId)
          : undefined;

    const resolvedExamTest =
      raw.examTestId && typeof raw.examTestId === 'object' && (raw.examTestId.title || raw.examTestId.skill)
        ? raw.examTestId
        : (rawExamTestId ? refs?.examTestMap?.get(rawExamTestId) : undefined) ||
          (rawExerciseId ? refs?.examTestMap?.get(rawExerciseId) : undefined);

    const effectiveExamTestId =
      rawExamTestId || (resolvedExamTest ? extractObjectId(resolvedExamTest._id || resolvedExamTest) : undefined);

    const effectiveExerciseId = rawExerciseId || effectiveExamTestId || '';

    const resolvedType =
      raw.exerciseType ||
      resolvedExercise?.type ||
      (resolvedExamTest?.skill ? String(resolvedExamTest.skill).toLowerCase() : undefined) ||
      (raw.exerciseSnapshot?.type ? String(raw.exerciseSnapshot.type).toLowerCase() : undefined) ||
      'reading';

    const exercise = resolvedExercise
      ? {
          id: extractObjectId(resolvedExercise._id),
          title: resolvedExercise.title,
          type: resolvedExercise.type,
          passScore: resolvedExercise.passScore,
        }
      : resolvedExamTest
        ? {
            id: extractObjectId(resolvedExamTest._id),
            title: resolvedExamTest.title,
            type: String(resolvedExamTest.skill || resolvedType).toLowerCase(),
            passScore: resolvedExamTest.passScore,
          }
        : undefined;

    return {
      exerciseId: effectiveExerciseId,
      examTestId: effectiveExamTestId,
      exercise,
      exerciseType: String(resolvedType).toLowerCase(),
    };
  }

  async onModuleInit() {
    try {
      // Ensure already-passed student_assignments keep isTargetAchieved = true
      await this.studentAssignmentModel.updateMany(
        {
          status: StudentAssignmentStatus.PASSED,
          isTargetAchieved: { $ne: true },
        },
        {
          $set: {
            isTargetAchieved: true,
          },
        },
      );

      // Auto-publish scheduled assignments whose openAt has arrived
      await this.assignmentModel.updateMany(
        {
          status: { $in: [AssignmentStatus.SCHEDULED, 'scheduled', 'SCHEDULED'] },
          openAt: { $lte: new Date() },
          deadlineAt: { $gt: new Date() },
        },
        { $set: { status: AssignmentStatus.PUBLISHED } },
      );
    } catch (err: any) {
      this.logger.warn(`Failed lightweight assignment startup sync: ${err.message}`);
    }
  }

  async validateAssignment(dto: CreateAssignmentDto, actor: UserDocument): Promise<{ valid: boolean; errors: string[] }> {
    const errors: string[] = [];

    if (!isAdminActor(actor) && !hasRole(actor, UserRole.TEACHER)) {
      errors.push('Students are not authorized to create or validate assignments');
      return { valid: false, errors };
    }

    let course: any = null;
    if (!dto.courseId || !Types.ObjectId.isValid(dto.courseId)) {
      errors.push('courseId is missing or invalid');
    } else {
      course = await this.courseModel.findById(dto.courseId).exec();
      if (!course) {
        errors.push('Target course does not exist');
      } else {
        if (course.status === CourseStatus.PENDING_APPROVAL) {
          errors.push('Lớp đang chờ duyệt, chưa thể giao bài.');
        }
        if (course.status === CourseStatus.ARCHIVED) {
          errors.push('Cannot assign exercises to an archived course');
        }
        if (!isAdminActor(actor)) {
          const isTeacher = extractObjectId(course.teacherId) === extractObjectId(actor._id);
          if (!isTeacher) {
            errors.push('You can only create assignments for courses you teach');
          }
        }
      }
    }

    let resolvedExamTest: any = null;
    let questionsInScope: any[] = [];

    const targetExerciseId = dto.exerciseId || dto.examTestId;
    if (!targetExerciseId || !Types.ObjectId.isValid(targetExerciseId)) {
      errors.push('exerciseId or examTestId is missing or invalid');
    } else {
      const exercise = await this.exerciseModel
        .findById(targetExerciseId)
        .select('+questions.answerSpecification +questions.explanation')
        .exec();

      if (exercise) {
        if (exercise.status !== ExerciseStatus.PUBLISHED) {
          errors.push('Selected exercise is not published (must be PUBLISHED)');
        }
        if (dto.requiredScope === 'PART') errors.push('Chỉ đề thi có phần mới hỗ trợ phạm vi PART');
        questionsInScope = exercise.questions || [];
      } else if (this.examTestModel) {
        resolvedExamTest = await this.examTestModel.findById(targetExerciseId).exec();
        if (!resolvedExamTest) {
          errors.push('Selected exercise or exam test was not found');
        } else {
          if (resolvedExamTest.status !== ExamTestStatus.PUBLISHED) {
            errors.push('Selected exam test is not published (must be PUBLISHED)');
          }

          try {
            questionsInScope = examSnapshot(resolvedExamTest, dto).questions;
          } catch (error) {
            if (!(error instanceof BadRequestException)) throw error;
            errors.push(error.message);
          }
        }
      } else {
        errors.push('Selected exercise or exam test was not found');
      }
    }

    // Custom question groups override if provided
    if (dto.customQuestionGroups && dto.customQuestionGroups.length > 0) {
      questionsInScope = [];
      const seenNumbers = new Set<number>();
      for (const group of dto.customQuestionGroups) {
        if (!group.type) {
          errors.push('Every custom question group must specify an IELTS question type');
        }
        if (!group.questions || group.questions.length === 0) {
          errors.push(`Custom question group '${group.title || group.order}' has no questions`);
        } else {
          for (const q of group.questions) {
            if (seenNumbers.has(q.number)) {
              errors.push(`Duplicate question number ${q.number} in custom question groups`);
            }
            seenNumbers.add(q.number);
            if (!q.prompt || q.prompt.trim().length === 0) {
              errors.push(`Question ${q.number} must have a non-empty prompt`);
            }
            if (!q.grading || !q.grading.acceptedKeys || q.grading.acceptedKeys.length === 0) {
              errors.push(`Question ${q.number} must provide at least one acceptedKey in grading`);
            }
            questionsInScope.push(q);
          }
        }
      }
    } else {
      const seenNumbers = new Set<number | string>();
      for (const q of questionsInScope) {
        const id = q.number !== undefined ? q.number : q.questionId;
        if (seenNumbers.has(id)) {
          errors.push(`Duplicate question identifier '${id}' within assignment scope`);
        }
        seenNumbers.add(id);
      }
    }

    if (questionsInScope.length === 0 && errors.length === 0) {
      errors.push('Assignment must contain at least 1 question in its scope');
    }

    try {
      resolveAssignmentWindow(dto);
    } catch (error) {
      if (!(error instanceof BadRequestException)) throw error;
      errors.push(error.message);
    }

    if (dto.durationSecondsOverride !== undefined && dto.durationSecondsOverride < 0) {
      errors.push('durationSecondsOverride must be greater than or equal to 0');
    }

    if (dto.targetScorePercent !== undefined) {
      if (dto.targetScorePercent < 0 || dto.targetScorePercent > 100) {
        errors.push('targetScorePercent must be between 0 and 100');
      }
    }

    return {
      valid: errors.length === 0,
      errors,
    };
  }

  async previewAssignment(dto: CreateAssignmentDto, actor: UserDocument) {
    const val = await this.validateAssignment(dto, actor);
    if (!val.valid) {
      throw new BadRequestException({
        statusCode: 400,
        error: 'BadRequest',
        code: 'ASSIGNMENT_VALIDATION_FAILED',
        message: 'Assignment configuration is invalid',
        errors: val.errors,
      });
    }

    const course = await this.courseModel.findById(dto.courseId).select('code title teacherId').exec();
    const enrolledCount = await this.enrollmentModel.countDocuments({
      courseId: course?._id,
      status: EnrollmentStatus.ACTIVE,
    });

    const bounds = resolveAssignmentWindow(dto);

    let questionsPreview: any[] = [];
    let title = dto.title || '';
    let skill = 'READING';
    let durationSeconds = dto.durationSecondsOverride || 3600;

    let previewPassage: string | undefined = undefined;
    const targetExerciseId = dto.exerciseId || dto.examTestId;
    const examTest = this.examTestModel && targetExerciseId ? await this.examTestModel.findById(targetExerciseId).exec() : null;
    if (examTest) {
      if (!title) title = examTest.title;
      skill = examTest.skill;
      if (!dto.durationSecondsOverride) {
        durationSeconds = examTest.fullDurationSeconds || 3600;
      }
      const parts = scopedExamParts(typeof examTest.toObject === 'function' ? examTest.toObject() : examTest, dto);
      previewPassage = parts.map(({ part }) => part.contentHtml || (part as any).passage)
        .filter(Boolean).join('\n\n');
      for (const { part, groups } of parts) {
        if (dto.requiredScope === 'PART' && !dto.durationSecondsOverride && part.durationSeconds) {
          durationSeconds = part.durationSeconds;
        }
        for (const group of groups) {
          for (const question of group.questions ?? []) {
            questionsPreview.push({
              ...question,
              ...(dto.requiredScope === 'PART' ? {} : { partTitle: part.title }),
              groupTitle: group.title,
              instruction: group.instruction,
              groupType: group.type,
            });
          }
        }
      }
    } else if (targetExerciseId) {
      const ex = await this.exerciseModel.findById(targetExerciseId).select('+questions.answerSpecification +questions.explanation').exec();
      if (ex) {
        if (!title) title = ex.title;
        skill = ex.type.toUpperCase();
        previewPassage = ex.passage;
        questionsPreview = ex.questions || [];
      }
    }

    if (dto.customQuestionGroups && dto.customQuestionGroups.length > 0) {
      questionsPreview = [];
      for (const g of dto.customQuestionGroups) {
        for (const q of g.questions || []) {
          questionsPreview.push({
            ...q,
            groupTitle: g.title,
            instruction: g.instruction,
            groupType: g.type,
          });
        }
      }
    }

    const totalPoints = questionsPreview.reduce((sum, q) => sum + (q.points ?? 1), 0);

    return {
      course: course ? { id: extractObjectId(course._id), code: course.code, title: course.title } : undefined,
      title,
      skill,
      scope: dto.requiredScope || 'FULL',
      requiredPartId: dto.requiredPartId || null,
      assignedDate: bounds.assignedDate,
      availableAt: bounds.availableAt,
      availableAtVn: formatVnDateTime(bounds.availableAt),
      openAt: bounds.availableAt,
      openAtVn: formatVnDateTime(bounds.availableAt),
      dueAt: bounds.dueAt,
      dueAtVn: formatVnDateTime(bounds.dueAt),
      deadlineAt: bounds.dueAt,
      deadlineAtVn: formatVnDateTime(bounds.dueAt),
      durationSeconds,
      targetScorePercent:
        dto.targetScorePercent ?? getRuntimeAcademicSettings().passScorePercent,
      questionCount: questionsPreview.length,
      totalPoints,
      enrolledStudentsCount: enrolledCount,
      passage: previewPassage,
      questions: questionsPreview,
    };
  }

  async previewById(id: string, actor: UserDocument) {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('Assignment not found');
    }
    const assignment = await this.assignmentModel
      .findById(id)
      .select('+exerciseSnapshot')
      .populate('courseId', 'code title teacherId')
      .populate('examTestId', 'title skill passScore')
      .exec();
    if (!assignment) {
      throw new NotFoundException('Assignment not found');
    }
    const course: any = assignment.courseId;
    if (!isAdminActor(actor)) {
      if (!hasRole(actor, UserRole.TEACHER)) {
        throw new ForbiddenException('Students cannot preview assignments');
      }
      const isTeacher = extractObjectId(course.teacherId) === extractObjectId(actor._id);
      if (!isTeacher) {
        throw new ForbiddenException('You do not teach this course');
      }
    }
    const enrolledCount = await this.enrollmentModel.countDocuments({
      courseId: course._id,
      status: EnrollmentStatus.ACTIVE,
    });
    const refs = await this.hydrateAssignmentRefs([assignment]);
    const meta = this.resolveAssignmentMediaMeta(
      typeof assignment.toObject === 'function' ? assignment.toObject() : assignment,
      refs,
    );
    const snapshot: any = assignment.exerciseSnapshot || {};
    const questions = snapshot.questions || [];
    const totalPoints = questions.reduce((sum: number, q: any) => sum + (q.points ?? 1), 0);

    return {
      id: extractObjectId(assignment._id),
      course: { id: extractObjectId(course._id), code: course.code, title: course.title },
      title: assignment.title,
      exerciseId: meta.exerciseId,
      ...(meta.examTestId ? { examTestId: meta.examTestId } : {}),
      exerciseType: meta.exerciseType,
      scope: assignment.requiredScope || 'FULL',
      requiredPartId: assignment.requiredPartId || null,
      assignedDate: assignment.assignedDate || formatVnDateTime(assignment.openAt).slice(0, 10),
      availableAt: assignment.openAt,
      availableAtVn: formatVnDateTime(assignment.openAt),
      dueAt: assignment.deadlineAt,
      dueAtVn: formatVnDateTime(assignment.deadlineAt),
      durationSeconds: assignment.durationSecondsOverride || 3600,
      targetScorePercent: assignment.targetScorePercent ?? 70,
      questionCount: questions.length,
      totalPoints,
      enrolledStudentsCount: enrolledCount,
      exerciseSnapshot: assignment.exerciseSnapshot,
      passage: snapshot.passage,
      questions,
    };
  }

  async create(dto: CreateAssignmentDto, actor: UserDocument) {
    if (!isAdminActor(actor) && !hasRole(actor, UserRole.TEACHER)) {
      throw new ForbiddenException('Students cannot create assignments');
    }

    const targetExerciseId = dto.exerciseId || dto.examTestId;
    if (!dto.courseId || !Types.ObjectId.isValid(dto.courseId)) {
      throw new BadRequestException('Invalid courseId');
    }
    if (!targetExerciseId || !Types.ObjectId.isValid(targetExerciseId)) {
      throw new BadRequestException('Invalid exerciseId');
    }

    const course = await this.courseModel.findById(dto.courseId).exec();
    if (!course) {
      throw new NotFoundException('Course not found');
    }
    if (course.status === CourseStatus.PENDING_APPROVAL) {
      throw new BadRequestException('Lớp đang chờ duyệt, chưa thể giao bài.');
    }
    if (course.status === CourseStatus.ARCHIVED) {
      throw new BadRequestException('Cannot assign exercises to an archived course');
    }

    if (!isAdminActor(actor)) {
      const isTeacher = extractObjectId(course.teacherId) === extractObjectId(actor._id);
      if (!isTeacher) {
        throw new ForbiddenException('You can only create assignments for courses you teach');
      }
    }

    const requestHash = assignmentHash({ ...dto, idempotencyKey: undefined });
    const replay = async (existing: AssignmentDocument) => {
      if (existing.requestHash && existing.requestHash !== requestHash) {
        throw new ConflictException('Khóa giao bài đã được dùng cho nội dung khác');
      }
      const refs = await this.hydrateAssignmentRefs([existing]);
      return this.formatAssignment(existing, false, refs);
    };
    if (dto.idempotencyKey && typeof this.assignmentModel.findOne === 'function') {
      const q = this.assignmentModel.findOne({ assignedBy: actor._id, idempotencyKey: dto.idempotencyKey });
      const existing = q?.populate
        ? await q.populate('courseId', 'code title').populate('examTestId', 'title skill passScore').exec()
        : await q;
      if (existing) return replay(existing);
    }

    const val = await this.validateAssignment(dto, actor);
    if (!val.valid) {
      throw new BadRequestException({
        statusCode: 400,
        error: 'BadRequest',
        code: 'ASSIGNMENT_VALIDATION_FAILED',
        message: 'Assignment configuration is invalid',
        errors: val.errors,
      });
    }

    let exerciseTitle = '';
    let exerciseVersion = 1;
    let exerciseSnapshot: any = null;

    const exercise = await this.exerciseModel
      .findById(targetExerciseId)
      .select('+questions.answerSpecification +questions.explanation')
      .exec();

    let examTest: any = null;
    if (exercise) {
      exerciseTitle = exercise.title;
      exerciseVersion = exercise.version;
      exerciseSnapshot = {
        title: exercise.title,
        type: exercise.type,
        passage: exercise.passage,
        audioAssets: exercise.audioAssets,
        questions: exercise.questions as any,
        passScore: exercise.passScore,
        version: exercise.version,
      };
    } else if (this.examTestModel) {
      examTest = await this.examTestModel.findById(targetExerciseId).exec();
      if (!examTest) {
        throw new NotFoundException('Exercise not found');
      }
      exerciseTitle = examTest.title;
      exerciseVersion = examTest.version;

      exerciseSnapshot = examSnapshot(examTest, dto);
    }

    // Custom question groups override if provided
    if (dto.customQuestionGroups && dto.customQuestionGroups.length > 0) {
      const customQuestions: any[] = [];
      for (const group of dto.customQuestionGroups) {
        for (const q of group.questions || []) {
          customQuestions.push(q);
        }
      }
      exerciseSnapshot = {
        title: dto.title || exerciseTitle,
        type: exerciseSnapshot?.type || 'reading',
        questions: customQuestions,
        passScore:
          dto.targetScorePercent ?? getRuntimeAcademicSettings().passScorePercent,
        version: 1,
      };
    }

    const { openAt, deadlineAt, assignedDate } = resolveAssignmentWindow(dto);

    // 5. Determine status
    const now = new Date();
    let status: AssignmentStatus;
    if (dto.action === 'draft' || dto.status === AssignmentStatus.DRAFT) {
      status = AssignmentStatus.DRAFT;
    } else if (dto.action === 'schedule' || dto.status === AssignmentStatus.SCHEDULED) {
      status = AssignmentStatus.SCHEDULED;
    } else if (dto.action === 'publish' || dto.status === AssignmentStatus.PUBLISHED) {
      status = AssignmentStatus.PUBLISHED;
    } else if (dto.assignedDate && now.getTime() < openAt.getTime()) {
      status = AssignmentStatus.SCHEDULED;
    } else if (now.getTime() < openAt.getTime() && !dto.targetDate) {
      status = AssignmentStatus.SCHEDULED;
    } else {
      status = AssignmentStatus.PUBLISHED;
    }

    if (OPENABLE_STATUSES.includes(status) && deadlineAt <= now) {
      throw new BadRequestException('Không thể giao bài đã hết hạn');
    }
    const assignment = new this.assignmentModel({
      courseId: course._id,
      exerciseId: new Types.ObjectId(targetExerciseId),
      ...(examTest ? { examTestId: examTest._id } : {}),
      exerciseVersion,
      exerciseSnapshot,
      assignedBy: actor._id,
      title: dto.title || exerciseTitle,
      openAt,
      deadlineAt,
      assignedDate,
      selectedQuestionGroupIds: dto.selectedQuestionGroupIds || [],
      ...(dto.customQuestionGroups && dto.customQuestionGroups.length > 0
        ? { customQuestionGroups: dto.customQuestionGroups }
        : {}),
      targetScorePercent:
        dto.targetScorePercent ?? getRuntimeAcademicSettings().passScorePercent,
      idempotencyKey: dto.idempotencyKey,
      requestHash,
      allowRetake:
        dto.allowRetake !== undefined
          ? dto.allowRetake
          : dto.maxAttempts !== undefined && dto.maxAttempts !== null
            ? dto.maxAttempts > 1
            : true,
      strictExamMode: Boolean(dto.strictExamMode),
      maxAttempts: dto.maxAttempts,
      requiredScope: dto.requiredScope || 'FULL',
      requiredPartId: dto.requiredScope === 'PART' ? dto.requiredPartId : undefined,
      allowedModes: dto.allowedModes || ['PART', 'FULL'],
      durationSecondsOverride: dto.durationSecondsOverride,
      status,
    });

    const key = deliveryKey(assignment);
    if (key && typeof this.assignmentModel.find === 'function') {
      const candidates = await this.assignmentModel.find({
        courseId: course._id, exerciseId: assignment.exerciseId, openAt, deadlineAt,
        status: { $nin: [AssignmentStatus.ARCHIVED, AssignmentStatus.CLOSED] },
        $or: [{ deliveryKey: key }, { deliveryKey: { $exists: false } }],
      }).exec();
      // Compare legacy array values directly instead of casting empty arrays to $in.
      const duplicate = candidates.find(item => item && (item.deliveryKey ?? deliveryKey(item)) === key);
      if (duplicate) {
        const refs = await this.hydrateAssignmentRefs([duplicate]);
        return this.formatAssignment(duplicate, false, refs);
      }
    }
    let dispatchedEnrollments: any[] = [];
    try {
      await this.runInTransaction(async (session) => {
        await assignment.save(session ? { session } : undefined);

        // If published or scheduled, dispatch student assignments for all actively enrolled students
        if (status !== AssignmentStatus.DRAFT) {
          dispatchedEnrollments = await this.dispatchStudentAssignmentsInternal(assignment, session);
        }
      });
    } catch (err: any) {
      if (err?.code === 11000 && dto.idempotencyKey && typeof this.assignmentModel.findOne === 'function') {
        const q = this.assignmentModel.findOne({
          assignedBy: actor._id,
          idempotencyKey: dto.idempotencyKey,
        });
        const existing = q?.populate
          ? await q
              .populate('courseId', 'code title')
              .populate('examTestId', 'title skill passScore')
              .exec()
          : await q;
        if (existing) return replay(existing);
      }
      if (err?.code === 11000 && key) {
        const duplicate = await this.assignmentModel.findOne({ deliveryKey: key }).exec();
        if (duplicate) {
          const refs = await this.hydrateAssignmentRefs([duplicate]);
          return this.formatAssignment(duplicate, false, refs);
        }
      }
      throw err;
    }

    if (this.auditService) {
      this.auditService
        .log({
          action: 'ASSIGNMENT_CREATED',
          entityType: 'Assignment',
          entityId: assignment._id,
          actorId: actor._id,
          metadata: { title: assignment.title, status: assignment.status },
        })
        .catch((err) => this.logger.warn(`Failed to audit assignment: ${err.message}`));
    }

    if (dispatchedEnrollments.length > 0) {
      this.notifyDispatchedStudents(assignment, dispatchedEnrollments);
    }

    const exerciseMap = new Map<string, any>();
    const examTestMap = new Map<string, any>();
    if (exercise) {
      exerciseMap.set(extractObjectId(exercise._id), exercise);
    }
    if (examTest) {
      examTestMap.set(extractObjectId(examTest._id), examTest);
    }

    return this.formatAssignment(assignment, true, { exerciseMap, examTestMap });
  }

  async findAll(actor: UserDocument, query: AssignmentQueryDto) {
    const page = Math.max(1, query.page || 1);
    const limit = Math.min(100, Math.max(1, query.limit || 20));

    const filter: Record<string, any> = {};

    if (isAdminActor(actor)) {
      if (query.courseId) {
        if (!Types.ObjectId.isValid(query.courseId)) {
          throw new BadRequestException('Invalid courseId');
        }
        filter.courseId = new Types.ObjectId(query.courseId);
      }
    } else if (hasRole(actor, UserRole.TEACHER)) {
      const teacherCourses = await this.courseModel
        .find({ teacherId: actor._id })
        .select('_id')
        .exec();
      const teacherCourseIds = teacherCourses.map((c) => c._id);

      if (query.courseId) {
        if (!Types.ObjectId.isValid(query.courseId)) {
          throw new BadRequestException('Invalid courseId');
        }
        const hasAccess = teacherCourseIds.some((id) => id.toHexString() === query.courseId);
        if (!hasAccess) {
          if (hasRole(actor, UserRole.STUDENT)) {
            return this.findMine(actor, query);
          }
          throw new ForbiddenException('You do not teach this course');
        }
        filter.courseId = new Types.ObjectId(query.courseId);
      } else {
        filter.courseId = { $in: teacherCourseIds };
      }
    } else if (hasRole(actor, UserRole.STUDENT)) {
      return this.findMine(actor, query);
    } else {
      throw new ForbiddenException('Students must view their assignments via /assignments/mine');
    }

    if (query.status) {
      filter.status = query.status;
    }

    if (query.assignedDate) {
      const trimmedDate = query.assignedDate.trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(trimmedDate)) {
        const bounds = createVnDailyBounds(trimmedDate);
        filter.$or = [
          { assignedDate: trimmedDate },
          {
            assignedDate: { $in: [null, ''] },
            openAt: { $gte: bounds.openAt, $lte: bounds.deadlineAt },
          },
        ];
      } else {
        filter.assignedDate = trimmedDate;
      }
    }

    if (query.from || query.to) {
      if (query.from) {
        filter.openAt = { ...(filter.openAt || {}), $gte: new Date(query.from) };
      }
      if (query.to) {
        filter.deadlineAt = { ...(filter.deadlineAt || {}), $lte: new Date(query.to) };
      }
    }

    const [docs, total] = await Promise.all([
      this.assignmentModel
        .find(filter)
        .populate('courseId', 'code title')
        .skip((page - 1) * limit)
        .limit(limit)
        .sort({ createdAt: -1 })
        .exec(),
      this.assignmentModel.countDocuments(filter).exec(),
    ]);

    const refs = await this.hydrateAssignmentRefs(docs);

    return {
      items: docs.map((d) => this.formatAssignment(d, false, refs)),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async findMine(student: UserDocument, query: AssignmentQueryDto | StudentAssignmentQueryDto) {
    if (!hasRole(student, UserRole.STUDENT)) {
      throw new ForbiddenException('Only students can view their personal assignments list');
    }

    const page = Math.max(1, query.page || 1);
    const limit = Math.min(100, Math.max(1, query.limit || 20));

    const saFilter: Record<string, any> = {
      studentId: student._id,
    };

    const studentAssignments = await this.studentAssignmentModel
      .find(saFilter)
      .populate({
        path: 'assignmentId',
        select: '-exerciseSnapshot',
        populate: [
          { path: 'courseId', select: 'code title' },
          { path: 'examTestId', select: 'title skill passScore' },
        ],
      })
      .sort({ createdAt: -1, _id: -1 })
      .exec();

    const requestedStatus = String(query.status || '').toLowerCase();
    const includeExcused = requestedStatus === StudentAssignmentStatus.EXCUSED;

    // Filter out drafts, nulls, and EXCUSED records (unless explicitly querying excused)
    let filtered = studentAssignments.filter(
      (sa) =>
        sa.assignmentId != null &&
        (sa.assignmentId as any).status !== AssignmentStatus.DRAFT &&
        (includeExcused || sa.status !== StudentAssignmentStatus.EXCUSED),
    );

    if (
      filtered.length > 0 &&
      this.enrollmentModel &&
      typeof (this.enrollmentModel as any).distinct === 'function'
    ) {
      const activeCourseIds = await this.execQuery<any[]>(
        (this.enrollmentModel as any).distinct('courseId', {
          studentId: student._id,
          status: EnrollmentStatus.ACTIVE,
        }),
      );
      if (Array.isArray(activeCourseIds)) {
        const activeCourseSet = new Set(activeCourseIds.map((id) => extractObjectId(id)));
        filtered = filtered.filter((sa: any) =>
          activeCourseSet.has(
            extractObjectId(sa.assignmentId.courseId?._id || sa.assignmentId.courseId),
          ),
        );
      }
    }

    if (query.courseId) {
      filtered = filtered.filter(
        (sa: any) =>
          extractObjectId(sa.assignmentId.courseId?._id || sa.assignmentId.courseId) ===
          query.courseId,
      );
    }

    if (query.assignedDate) {
      filtered = filtered.filter((sa: any) => {
        const asgDate =
          sa.assignmentId.assignedDate ||
          (sa.assignmentId.openAt ? formatVnDateTime(sa.assignmentId.openAt).slice(0, 10) : '');
        return asgDate === query.assignedDate;
      });
    }

    if (query.status) {
      const qStatus = String(query.status).toLowerCase();
      filtered = filtered.filter((sa: any) => {
        const studentLifecycle = computeStudentAssignmentLifecycleStatus(sa.assignmentId, sa, new Date());
        return (
          sa.status === query.status ||
          sa.assignmentId.status === query.status ||
          studentLifecycle.scheduleStatus.toLowerCase() === qStatus ||
          studentLifecycle.status.toLowerCase() === qStatus
        );
      });
    }

    const now = new Date();
    const tab = 'tab' in query ? query.tab : undefined;
    const pageSlice = (rows: typeof filtered) => rows.slice((page - 1) * limit, page * limit);
    const saIds = (tab ? filtered : pageSlice(filtered)).map((sa) => sa._id);
    const attemptsCountMap: Record<string, number> = {};
    if (this.submissionModel && saIds.length > 0) {
      try {
        const counts = await this.submissionModel.aggregate([
          { $match: { studentAssignmentId: { $in: saIds } } },
          { $group: { _id: '$studentAssignmentId', count: { $sum: 1 } } },
        ]);
        for (const item of counts) {
          attemptsCountMap[extractObjectId(item._id)] = item.count;
        }
      } catch (err: any) {
        this.logger.warn(`Failed to aggregate submission counts in findMine: ${err?.message}`);
      }
    }

    const targetDefault = getRuntimeAcademicSettings().passScorePercent;
    const getProgress = (sa: any) => {
      const assignment = sa.assignmentId;
      const actualAttempts = Math.max(
        attemptsCountMap[extractObjectId(sa._id)] ?? 0, sa.attemptsCount ?? 0, sa.lastSubmittedAt ? 1 : 0,
      );
      const targetScore = assignment.targetScorePercent ?? targetDefault;
      const isPassed = Boolean(sa.isTargetAchieved || sa.status === StudentAssignmentStatus.PASSED ||
        (sa.bestScore != null && sa.bestScore >= targetScore));
      const deadline = sa.effectiveDeadlineAt ?? assignment.deadlineAt;
      const canAttempt = canAttemptAssignment(assignment, sa.status, actualAttempts, deadline, now.getTime());
      return { actualAttempts, targetScore, isPassed, canAttempt };
    };

    const counts = { all: filtered.length, today: 0, open: 0, upcoming: 0, passed: 0, failed: 0, overdue: 0 };
    if (tab) {
      const today = formatVnDateTime(now).slice(0, 10);
      filtered = filtered.filter((sa: any) => {
        const assignment = sa.assignmentId;
        const { actualAttempts, isPassed, canAttempt } = getProgress(sa);
        const due = sa.effectiveDeadlineAt ?? assignment.deadlineAt;
        const matches = {
          all: true,
          today: (assignment.assignedDate || formatVnDateTime(assignment.openAt).slice(0, 10)) === today,
          upcoming: isBeforeOpening(assignment, now.getTime()),
          passed: isPassed,
          open: !isPassed && canAttempt,
          failed: !isPassed && canAttempt && actualAttempts > 0,
          overdue: !isPassed && (sa.status === StudentAssignmentStatus.OVERDUE || now >= new Date(due)),
        };
        for (const key of Object.keys(matches) as (keyof typeof matches)[]) {
          if (key !== 'all' && matches[key]) counts[key]++;
        }
        return matches[tab];
      });
    }
    const total = filtered.length;
    const paginated = pageSlice(filtered);
    const refs = await this.hydrateAssignmentRefs(paginated.map((sa: any) => sa.assignmentId));

    const items = paginated.map((sa: any) => {
      const assignment = sa.assignmentId;
      const asgIdStr = extractObjectId(assignment._id);
      const saIdStr = extractObjectId(sa._id);
      const { actualAttempts, targetScore, isPassed, canAttempt } = getProgress(sa);
      const studentLifecycle = computeStudentAssignmentLifecycleStatus(assignment, {
        ...(typeof sa.toObject === 'function' ? sa.toObject() : sa),
        attemptsCount: actualAttempts,
      }, now);
      const meta = this.resolveAssignmentMediaMeta(
        typeof assignment.toObject === 'function' ? assignment.toObject() : assignment,
        refs,
      );
      const exType = meta.exerciseType;
      const isReadingEx = String(exType).toLowerCase() === 'reading';
      const isUnopened = isBeforeOpening(assignment, now.getTime());
      const redactedExercise =
        isUnopened && meta.exercise
          ? { ...meta.exercise, id: undefined }
          : meta.exercise;

      return {
        id: asgIdStr,
        _id: asgIdStr,
        studentAssignmentId: saIdStr,
        assignmentId: asgIdStr,
        examTestId: isUnopened ? undefined : meta.examTestId,
        exerciseId: isUnopened ? undefined : meta.exerciseId,
        requiredScope: assignment.requiredScope,
        requiredPartId: isUnopened ? undefined : assignment.requiredPartId,
        ...(isUnopened || !assignment.selectedQuestionGroupIds
          ? {}
          : { selectedQuestionGroupIds: assignment.selectedQuestionGroupIds }),
        durationSecondsOverride: assignment.durationSecondsOverride,
        title: assignment.title,
        course: assignment.courseId
          ? {
              id: extractObjectId(assignment.courseId._id || assignment.courseId),
              code: assignment.courseId.code,
              title: assignment.courseId.title,
            }
          : undefined,
        exercise: redactedExercise,
        assignedDate: assignment.assignedDate || formatVnDateTime(assignment.openAt).slice(0, 10),
        targetScorePercent: targetScore,
        passThreshold: targetScore,
        openAt: assignment.openAt,
        openAtVn: formatVnDateTime(assignment.openAt),
        availableAt: assignment.openAt,
        availableAtVn: formatVnDateTime(assignment.openAt),
        deadlineAt: assignment.deadlineAt,
        deadlineAtVn: formatVnDateTime(assignment.deadlineAt),
        dueAt: assignment.deadlineAt,
        dueAtVn: formatVnDateTime(assignment.deadlineAt),
        effectiveDeadlineAt: sa.effectiveDeadlineAt,
        effectiveDeadlineAtVn: formatVnDateTime(sa.effectiveDeadlineAt),
        courseId: assignment.courseId ? extractObjectId(assignment.courseId._id || assignment.courseId) : '',
        courseTitle: assignment.courseId?.title || '',
        exerciseType: exType,
        effectiveDueAt: sa.effectiveDeadlineAt || assignment.deadlineAt,
        passed: isPassed,
        attemptsCount: actualAttempts,
        canAttempt,
        canExtend: canExtendAssignment(assignment, sa.status, actualAttempts, isPassed),
        answerReviewUnlocked: isPassed,
        translationAvailable: Boolean(isPassed && isReadingEx),
        translationStatus: sa.translationStatus || 'not_started',
        penaltyApplied: Boolean(sa.penaltyAppliedAt),
        status: isPassed ? StudentAssignmentStatus.PASSED : sa.status,
        scheduleStatus: studentLifecycle.scheduleStatus,
        isAvailable: studentLifecycle.isAvailable,
        remainingSeconds: studentLifecycle.remainingSeconds,
        bestScore: displayScore(sa.bestScore),
        isTargetAchieved: isPassed,
        passedAt: sa.passedAt,
        lastSubmittedAt: sa.lastSubmittedAt,
        allowRetake: assignment.allowRetake,
        strictExamMode: Boolean(assignment.strictExamMode),
        maxAttempts: assignment.maxAttempts,
      };
    });

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      ...(tab ? { counts } : {}),
    };
  }

  async findById(id: string, actor: UserDocument) {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('Assignment not found');
    }

    const assignment = await this.assignmentModel
      .findById(id)
      .select('+exerciseSnapshot')
      .populate('courseId', 'code title teacherId status')
      .populate('examTestId', 'title skill passScore')
      .exec();

    if (!assignment) {
      throw new NotFoundException('Assignment not found');
    }

    const course: any = assignment.courseId;

    if (isAdminActor(actor)) {
      const refs = await this.hydrateAssignmentRefs([assignment]);
      return this.formatAssignment(assignment, true, refs);
    }

    if (hasRole(actor, UserRole.TEACHER)) {
      const isTeacher = extractObjectId(course?.teacherId) === extractObjectId(actor._id);
      if (isTeacher) {
        const refs = await this.hydrateAssignmentRefs([assignment]);
        return this.formatAssignment(assignment, true, refs);
      }
      if (!hasRole(actor, UserRole.STUDENT)) {
        throw new ForbiddenException('You do not teach this course');
      }
    }

    // Role is STUDENT:
    if (assignment.status === AssignmentStatus.DRAFT) {
      throw new NotFoundException('Assignment not found');
    }

    const studentAssignment = await this.studentAssignmentModel
      .findOne({
        assignmentId: assignment._id,
        studentId: actor._id,
      })
      .exec();

    if (!studentAssignment) {
      throw new ForbiddenException('You are not assigned to this assignment');
    }

    if (studentAssignment.status === StudentAssignmentStatus.EXCUSED) {
      throw new ForbiddenException('You have been excused from this assignment');
    }

    const rawCourseId = course?._id || assignment.courseId;
    if (
      rawCourseId &&
      this.enrollmentModel &&
      typeof (this.enrollmentModel as any).findOne === 'function'
    ) {
      const enrQuery = (this.enrollmentModel as any).findOne({
        courseId: rawCourseId,
        studentId: actor._id,
      });
      const enrollment = enrQuery ? await this.execQuery<any>(enrQuery) : undefined;
      if (enrollment !== undefined && (!enrollment || enrollment.status !== EnrollmentStatus.ACTIVE)) {
        throw new ForbiddenException('Active course enrollment is required');
      }
    }

    const refs = await this.hydrateAssignmentRefs([assignment]);
    return this.formatAssignmentForStudent(assignment, studentAssignment, refs);
  }

  async listByStudentForTeacher(studentId: string, actor: UserDocument) {
    if (!isAdminActor(actor) && !hasRole(actor, UserRole.TEACHER)) {
      throw new ForbiddenException(
        'Only teachers or admins can view student assignment progress',
      );
    }
    if (!Types.ObjectId.isValid(studentId)) {
      throw new NotFoundException('Student not found');
    }

    const studentAssignments =
      (await this.execQuery<any[]>(
        this.studentAssignmentModel
          .find({ studentId: new Types.ObjectId(studentId) })
          .populate({
            path: 'assignmentId',
            select: '-exerciseSnapshot',
            populate: [
              { path: 'courseId', select: 'code title teacherId' },
              { path: 'examTestId', select: 'title skill passScore' },
            ],
          })
          .sort({ createdAt: -1 }),
      )) || [];

    let scoped = studentAssignments.filter(
      (sa: any) =>
        sa?.assignmentId != null && sa.assignmentId.status !== AssignmentStatus.DRAFT,
    );

    if (!isAdminActor(actor)) {
      const actorIdStr = extractObjectId(actor._id);
      let teacherCourseSet: Set<string> | null = null;
      const needsCourseLookup = scoped.some(
        (sa: any) => !sa.assignmentId.courseId?.teacherId,
      );
      if (needsCourseLookup && this.courseModel && typeof this.courseModel.find === 'function') {
        const teacherCourses =
          (await this.execQuery<any[]>(this.courseModel.find({ teacherId: actor._id }))) || [];
        teacherCourseSet = new Set(teacherCourses.map((c: any) => extractObjectId(c._id)));
      }
      scoped = scoped.filter((sa: any) => {
        const cRef = sa.assignmentId.courseId;
        if (cRef && typeof cRef === 'object' && cRef.teacherId) {
          return extractObjectId(cRef.teacherId) === actorIdStr;
        }
        return teacherCourseSet
          ? teacherCourseSet.has(extractObjectId(cRef?._id || cRef))
          : false;
      });
    }

    if (scoped.length === 0) {
      return { items: [] };
    }

    const saIds = scoped.map((sa: any) => sa._id);
    const asgIds = scoped.map((sa: any) => sa.assignmentId._id);

    const attemptsCountMap: Record<string, number> = {};
    if (this.submissionModel && typeof this.submissionModel.aggregate === 'function') {
      try {
        const counts = await this.submissionModel.aggregate([
          { $match: { studentAssignmentId: { $in: saIds } } },
          { $group: { _id: '$studentAssignmentId', count: { $sum: 1 } } },
        ]);
        for (const item of counts || []) {
          attemptsCountMap[extractObjectId(item._id)] = item.count;
        }
      } catch (err: any) {
        this.logger.warn(
          `Failed to aggregate submission counts in listByStudentForTeacher: ${err?.message}`,
        );
      }
    }

    const translationStatusMap: Record<string, string> = {};
    if (this.translationModel && typeof this.translationModel.find === 'function') {
      try {
        const trQuery = this.translationModel.find({
          studentId: new Types.ObjectId(studentId),
          $or: [{ studentAssignmentId: { $in: saIds } }, { assignmentId: { $in: asgIds } }],
        });
        const translations =
          (await (typeof trQuery?.select === 'function'
            ? this.execQuery<any[]>(trQuery.select('studentAssignmentId assignmentId status'))
            : this.execQuery<any[]>(trQuery))) || [];
        for (const tr of translations) {
          const saKey = tr.studentAssignmentId ? extractObjectId(tr.studentAssignmentId) : '';
          const asgKey = tr.assignmentId ? extractObjectId(tr.assignmentId) : '';
          const st = tr.status || 'not_started';
          if (saKey) translationStatusMap[saKey] = st;
          if (asgKey && !translationStatusMap[asgKey]) translationStatusMap[asgKey] = st;
        }
      } catch (err: any) {
        this.logger.warn(
          `Failed to query translations in listByStudentForTeacher: ${err?.message}`,
        );
      }
    }

    const refs = await this.hydrateAssignmentRefs(scoped.map((sa: any) => sa.assignmentId));
    const now = new Date();

    const items = scoped.map((sa: any) => {
      const assignment = sa.assignmentId;
      const asgIdStr = extractObjectId(assignment._id);
      const saIdStr = extractObjectId(sa._id);
      const actualAttempts =
        attemptsCountMap[saIdStr] ?? sa.attemptsCount ?? (sa.lastSubmittedAt ? 1 : 0);
      const rawSa = typeof sa.toObject === 'function' ? sa.toObject() : sa;
      const lifecycle = computeStudentAssignmentLifecycleStatus(
        assignment,
        { ...rawSa, attemptsCount: actualAttempts },
        now,
      );
      const targetScore =
        assignment.targetScorePercent ?? getRuntimeAcademicSettings().passScorePercent;
      const isPassed = Boolean(
        sa.isTargetAchieved ||
          sa.status === StudentAssignmentStatus.PASSED ||
          (sa.bestScore !== undefined && sa.bestScore !== null && sa.bestScore >= targetScore),
      );
      const meta = this.resolveAssignmentMediaMeta(
        typeof assignment.toObject === 'function' ? assignment.toObject() : assignment,
        refs,
      );
      const courseIdStr = assignment.courseId
        ? extractObjectId(assignment.courseId._id || assignment.courseId)
        : '';
      const trStatus =
        translationStatusMap[saIdStr] ||
        translationStatusMap[asgIdStr] ||
        sa.translationStatus ||
        'not_started';

      return {
        id: saIdStr,
        _id: saIdStr,
        studentAssignmentId: saIdStr,
        assignmentId: asgIdStr,
        studentId: extractObjectId(sa.studentId?._id || sa.studentId),
        examTestId: meta.examTestId,
        exerciseId: meta.exerciseId,
        courseId: courseIdStr,
        courseTitle: assignment.courseId?.title || '',
        course:
          assignment.courseId && typeof assignment.courseId === 'object'
            ? {
                id: courseIdStr,
                code: assignment.courseId.code,
                title: assignment.courseId.title,
              }
            : undefined,
        title: assignment.title,
        exerciseType: meta.exerciseType,
        assignedDate:
          assignment.assignedDate ||
          (assignment.openAt ? formatVnDateTime(assignment.openAt).slice(0, 10) : ''),
        openAt: assignment.openAt,
        openAtVn: formatVnDateTime(assignment.openAt),
        availableAt: assignment.openAt,
        availableAtVn: formatVnDateTime(assignment.openAt),
        deadlineAt: assignment.deadlineAt,
        deadlineAtVn: formatVnDateTime(assignment.deadlineAt),
        dueAt: assignment.deadlineAt,
        dueAtVn: formatVnDateTime(assignment.deadlineAt),
        originalDeadlineAt: sa.originalDeadlineAt,
        effectiveDeadlineAt: sa.effectiveDeadlineAt,
        effectiveDeadlineAtVn: formatVnDateTime(sa.effectiveDeadlineAt),
        effectiveDueAt: sa.effectiveDeadlineAt || assignment.deadlineAt,
        status: isPassed ? StudentAssignmentStatus.PASSED : sa.status,
        scheduleStatus: lifecycle.scheduleStatus,
        isAvailable: lifecycle.isAvailable,
        remainingSeconds: lifecycle.remainingSeconds,
        attemptsCount: actualAttempts,
        bestScore: displayScore(sa.bestScore),
        targetScorePercent: targetScore,
        passThreshold: targetScore,
        passed: isPassed,
        isTargetAchieved: isPassed,
        answerReviewUnlocked: isPassed,
        translationAvailable: Boolean(String(meta.exerciseType).toLowerCase() === 'reading'),
        translationStatus: trStatus,
        penaltyApplied: Boolean(sa.penaltyAppliedAt),
        passedAt: sa.passedAt,
        lastSubmittedAt: sa.lastSubmittedAt,
        allowRetake: assignment.allowRetake,
        strictExamMode: Boolean(assignment.strictExamMode),
        maxAttempts: assignment.maxAttempts,
        createdAt: sa.createdAt,
        updatedAt: sa.updatedAt,
      };
    });

    return { items };
  }

  async getScheduleHealth(actor: UserDocument, referenceDate: Date = new Date()) {
    if (!isAdminActor(actor) && !hasRole(actor, UserRole.TEACHER)) {
      throw new ForbiddenException('Only teachers or admins can view schedule health');
    }

    const todayVn = formatVnDateTime(referenceDate).slice(0, 10);
    const [ty, tm, td] = todayVn.split('-').map(Number);
    const todayUtcDay = new Date(Date.UTC(ty, tm - 1, td)).getUTCDay();
    const daysUntilNextMonday = todayUtcDay === 0 ? 1 : 8 - todayUtcDay;
    const nextWeekStartVn = shiftVnDate(todayVn, daysUntilNextMonday);
    const nextWeekEndVn = shiftVnDate(nextWeekStartVn, 6);
    const fmtShort = (key: string) => `${key.slice(8, 10)}/${key.slice(5, 7)}`;
    const weekLabel = `${fmtShort(nextWeekStartVn)} - ${fmtShort(nextWeekEndVn)}`;

    const courseFilter: Record<string, any> = {
      status: { $in: [CourseStatus.ACTIVE, CourseStatus.UPCOMING] },
    };
    if (!isAdminActor(actor)) {
      courseFilter.teacherId = actor._id;
    }

    const rawCourses: any[] =
      (await this.execQuery<any[]>(
        this.courseModel.find(courseFilter).select('_id code title status startAt'),
      )) || [];

    const eligibleCourses = rawCourses.filter((c) => {
      if (!c?._id) return false;
      if (c.startAt) {
        const startVn = formatVnDateTime(new Date(c.startAt)).slice(0, 10);
        if (startVn > nextWeekEndVn) return false;
      }
      return true;
    });

    if (eligibleCourses.length === 0) {
      return {
        nextWeekStartVn,
        nextWeekEndVn,
        weekLabel,
        courses: [],
        unscheduledCourses: [],
      };
    }

    const courseIds = eligibleCourses.map((c) => c._id);
    const assignments: any[] =
      (await this.execQuery<any[]>(
        this.assignmentModel
          .find({
            courseId: { $in: courseIds },
            status: { $in: OPENABLE_STATUSES },
          })
          .select('courseId assignedDate openAt status'),
      )) || [];

    const countsByCourseId = new Map<string, number>();
    for (const asg of assignments) {
      const cid = extractObjectId(asg.courseId);
      const dateKey =
        typeof asg?.assignedDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(asg.assignedDate)
          ? asg.assignedDate
          : asg?.openAt
            ? formatVnDateTime(new Date(asg.openAt)).slice(0, 10)
            : '';
      if (cid && dateKey >= nextWeekStartVn && dateKey <= nextWeekEndVn) {
        countsByCourseId.set(cid, (countsByCourseId.get(cid) ?? 0) + 1);
      }
    }

    const courses = eligibleCourses.map((c) => {
      const courseId = extractObjectId(c._id);
      const nextWeekAssignmentsCount = countsByCourseId.get(courseId) ?? 0;
      return {
        courseId,
        courseTitle: c.title || '',
        ...(c.code ? { code: c.code } : {}),
        status: c.status,
        nextWeekAssignmentsCount,
        weekLabel,
      };
    });

    const unscheduledCourses = courses
      .filter((c) => c.nextWeekAssignmentsCount === 0)
      .map(({ courseId, courseTitle, code, status }) => ({
        courseId,
        courseTitle,
        ...(code ? { code } : {}),
        status,
        weekLabel,
      }));

    return {
      nextWeekStartVn,
      nextWeekEndVn,
      weekLabel,
      courses,
      unscheduledCourses,
    };
  }

  private async updateExamScope(assignment: AssignmentDocument, dto: UpdateAssignmentDto) {
    const requiredScope = dto.requiredScope ?? assignment.requiredScope ?? 'FULL';
    const requiredPartId = requiredScope === 'PART'
      ? (dto.requiredPartId ?? assignment.requiredPartId)
      : undefined;
    if (requiredScope !== 'PART' && dto.requiredPartId) {
      throw new BadRequestException('Chỉ chọn mã phần thi khi giao một phần thi');
    }
    const changed = requiredScope !== (assignment.requiredScope ?? 'FULL') ||
      requiredPartId !== assignment.requiredPartId;
    const selectedQuestionGroupIds = dto.selectedQuestionGroupIds ??
      (changed ? [] : assignment.selectedQuestionGroupIds ?? []);
    if (!changed && JSON.stringify(selectedQuestionGroupIds) === JSON.stringify(assignment.selectedQuestionGroupIds ?? [])) return;
    if (assignment.customQuestionGroups?.length) {
      throw new BadRequestException('Không thể thay đổi phạm vi đề có nhóm câu hỏi tùy chỉnh');
    }
    const test = await this.examTestModel?.findById(assignment.examTestId ?? assignment.exerciseId).exec();
    if (!test) throw new BadRequestException('Không tìm thấy đề thi để đổi phạm vi');
    const snapshot = examSnapshot(test, { requiredScope, requiredPartId, selectedQuestionGroupIds });
    if (!snapshot.questions.length) throw new BadRequestException('Phạm vi đã chọn không có câu hỏi');

    const filter = { assignmentId: assignment._id };
    if (await this.examAttempts?.exists(filter) || await this.submissionModel?.exists(filter)) {
      throw new ConflictException('Không thể đổi phạm vi sau khi học viên đã bắt đầu làm bài');
    }
    assignment.requiredScope = requiredScope;
    assignment.requiredPartId = requiredPartId;
    assignment.selectedQuestionGroupIds = selectedQuestionGroupIds;
    assignment.allowedModes = [requiredScope];
    assignment.exerciseSnapshot = snapshot;
    assignment.exerciseVersion = test.version;
  }

  async update(id: string, dto: UpdateAssignmentDto, actor: UserDocument) {
    if (!isAdminActor(actor) && !hasRole(actor, UserRole.TEACHER)) {
      throw new ForbiddenException('Students cannot update assignments');
    }

    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('Assignment not found');
    }

    const { assignment, dispatched } = await this.runInTransaction(
      (session) => this.applyEdit(id, dto, actor, session),
    );
    if (dispatched.length) this.notifyDispatchedStudents(assignment, dispatched);
    const refs = await this.hydrateAssignmentRefs([assignment]);
    return this.formatAssignment(assignment, true, refs);
  }

  private async applyEdit(id: string, dto: UpdateAssignmentDto, actor: UserDocument, session: ClientSession) {
    const assignment = await this.execWithOptionalSession<AssignmentDocument | null>(
      this.assignmentModel.findById(id), session,
    );
    if (!assignment) {
      throw new NotFoundException('Assignment not found');
    }

    const course = await this.courseModel.findById(assignment.courseId).exec();
    if (!course) {
      throw new NotFoundException('Course not found');
    }

    if (!isAdminActor(actor)) {
      const isTeacher = extractObjectId(course.teacherId) === extractObjectId(actor._id);
      if (!isTeacher) {
        throw new ForbiddenException('You do not teach this course');
      }
    }

    const previous = {
      deadlineAt: assignment.deadlineAt,
      status: assignment.status,
      targetScorePercent: assignment.targetScorePercent,
    };
    if (dto.title !== undefined) {
      assignment.title = dto.title;
    }
    if (dto.allowRetake !== undefined) {
      assignment.allowRetake = dto.allowRetake;
    }
    if (dto.strictExamMode !== undefined) {
      assignment.strictExamMode = dto.strictExamMode;
    }
    if (dto.maxAttempts !== undefined) {
      assignment.maxAttempts = dto.maxAttempts;
    }
    if (dto.targetScorePercent !== undefined) {
      assignment.targetScorePercent = dto.targetScorePercent;
    }
    await this.updateExamScope(assignment, dto);
    if (dto.durationSecondsOverride !== undefined) {
      assignment.durationSecondsOverride = dto.durationSecondsOverride;
    }

    if (dto.assignedDate != null || dto.openAt || dto.deadlineAt || dto.dueAt) {
      const bounds = resolveAssignmentWindow(dto, assignment);
      assignment.assignedDate = bounds.assignedDate;
      assignment.openAt = bounds.openAt;
      assignment.deadlineAt = bounds.deadlineAt;
    }

    let targetStatus = dto.status;
    if (dto.action === 'publish') {
      targetStatus = AssignmentStatus.PUBLISHED;
    } else if (dto.action === 'schedule') {
      targetStatus = AssignmentStatus.SCHEDULED;
    } else if (dto.action === 'draft') {
      targetStatus = AssignmentStatus.DRAFT;
    }

    if (targetStatus) assignment.status = targetStatus;
    const now = new Date();
    const publish = OPENABLE_STATUSES.includes(assignment.status) && !OPENABLE_STATUSES.includes(previous.status);
    if (publish && assignment.deadlineAt <= now) {
      throw new BadRequestException('Không thể giao bài đã hết hạn');
    }
    const reopened = OPENABLE_STATUSES.includes(assignment.status) &&
      previous.deadlineAt <= now && assignment.deadlineAt > now;
    try {
      await assignment.save({ session });
    } catch (error: any) {
      if (error?.code === 11000 && (error.keyPattern?.deliveryKey || error.keyValue?.deliveryKey)) {
        throw new ConflictException('Bài tập này đã được giao cho lớp trong cùng khoảng thời gian.');
      }
      throw error;
    }
    await this.progress.synchronize(assignment, previous, actor._id as Types.ObjectId, session);
    const dispatched = publish || reopened ? await this.dispatchStudentAssignmentsInternal(assignment, session, true) : [];
    return { assignment, dispatched };
  }

  async getStudents(assignmentId: string, actor: UserDocument, page = 1, limit = 20) {
    if (!isAdminActor(actor) && !hasRole(actor, UserRole.TEACHER)) {
      throw new ForbiddenException('Students cannot view assignment rosters');
    }

    if (!Types.ObjectId.isValid(assignmentId)) {
      throw new NotFoundException('Assignment not found');
    }

    const assignment = await this.assignmentModel.findById(assignmentId).exec();
    if (!assignment) {
      throw new NotFoundException('Assignment not found');
    }

    const course = await this.courseModel.findById(assignment.courseId).exec();
    if (!isAdminActor(actor)) {
      const isTeacher = extractObjectId(course?.teacherId) === extractObjectId(actor._id);
      if (!isTeacher) {
        throw new ForbiddenException('You do not teach this course');
      }
    }

    const pageNum = Math.max(1, page);
    const limitNum = Math.min(100, Math.max(1, limit));

    const [docs, total] = await Promise.all([
      this.studentAssignmentModel
        .find({ assignmentId: assignment._id })
        .populate('studentId', 'fullName name email avatar status')
        .skip((pageNum - 1) * limitNum)
        .limit(limitNum)
        .sort({ createdAt: -1 })
        .exec(),
      this.studentAssignmentModel.countDocuments({ assignmentId: assignment._id }).exec(),
    ]);

    const saIds = docs.map((d: any) => d._id);

    const attemptsCountMap: Record<string, number> = {};
    if (this.submissionModel && saIds.length > 0) {
      try {
        const counts = await this.submissionModel.aggregate([
          { $match: { studentAssignmentId: { $in: saIds } } },
          { $group: { _id: '$studentAssignmentId', count: { $sum: 1 } } },
        ]);
        for (const item of counts) {
          attemptsCountMap[extractObjectId(item._id)] = item.count;
        }
      } catch (err: any) {
        this.logger.warn(`Failed to aggregate submission counts: ${err?.message}`);
      }
    }

    const translationStatusMap: Record<string, string> = {};
    if (this.translationModel && saIds.length > 0) {
      try {
        const translations = await this.translationModel
          .find({
            $or: [
              { studentAssignmentId: { $in: saIds } },
              { assignmentId: assignment._id },
            ],
          })
          .select('studentId studentAssignmentId status')
          .exec();
        for (const tr of translations) {
          const sId = tr.studentId ? extractObjectId(tr.studentId) : '';
          const saId = tr.studentAssignmentId ? extractObjectId(tr.studentAssignmentId) : '';
          const trStatus = tr.status || 'not_started';
          if (saId) translationStatusMap[saId] = trStatus;
          if (sId) translationStatusMap[sId] = trStatus;
        }
      } catch (err: any) {
        this.logger.warn(`Failed to query translations: ${err?.message}`);
      }
    }

    const refs = await this.hydrateAssignmentRefs([assignment]);
    const asg = assignment as any;
    const rawAsg = typeof asg.toObject === 'function' ? asg.toObject() : asg;
    const mediaMeta = this.resolveAssignmentMediaMeta(rawAsg, refs);
    const passThreshold = asg.targetScorePercent ?? asg.passScore ?? 70;

    const items = docs.map((doc: any) => {
      const saIdStr = extractObjectId(doc._id);
      const studentUser = doc.studentId;
      const studentIdStr = studentUser ? extractObjectId(studentUser._id || studentUser) : '';
      const studentName = studentUser?.fullName || studentUser?.name || 'Học viên';
      const studentEmail = studentUser?.email || '';

      const attemptsCount =
        attemptsCountMap[saIdStr] ??
        doc.attemptsCount ??
        (doc.lastSubmittedAt ? 1 : 0);

      const effectiveDueAt = doc.effectiveDeadlineAt || doc.originalDeadlineAt || asg.deadlineAt;
      const isPassed = Boolean(
        doc.isTargetAchieved ||
        doc.status === StudentAssignmentStatus.PASSED ||
        (doc.bestScore !== undefined && doc.bestScore !== null && doc.bestScore >= passThreshold),
      );

      const trStatus =
        translationStatusMap[saIdStr] ||
        translationStatusMap[studentIdStr] ||
        doc.translationStatus ||
        'not_started';

      return {
        id: saIdStr,
        _id: saIdStr,
        studentAssignmentId: saIdStr,
        assignmentId: extractObjectId(asg._id),
        examTestId: mediaMeta.examTestId,
        exerciseId: mediaMeta.exerciseId,
        courseId: extractObjectId(asg.courseId),
        courseTitle: course?.title || '',
        studentId: studentIdStr,
        studentName,
        studentEmail,
        student: studentUser
          ? {
              id: studentIdStr,
              name: studentName,
              fullName: studentName,
              email: studentEmail,
              avatar: studentUser.avatar,
              status: studentUser.status,
            }
          : undefined,
        title: asg.title,
        exerciseType: mediaMeta.exerciseType,
        assignedDate: asg.assignedDate || (asg.openAt ? formatVnDateTime(asg.openAt).slice(0, 10) : ''),
        openAt: asg.openAt,
        dueAt: asg.deadlineAt,
        originalDeadlineAt: doc.originalDeadlineAt,
        originalDeadlineAtVn: doc.originalDeadlineAt ? formatVnDateTime(doc.originalDeadlineAt) : undefined,
        effectiveDeadlineAt: doc.effectiveDeadlineAt,
        effectiveDeadlineAtVn: formatVnDateTime(doc.effectiveDeadlineAt),
        effectiveDueAt,
        timezone: asg.timezone || 'Asia/Ho_Chi_Minh',
        status: doc.status,
        attemptsCount,
        bestScore: displayScore(doc.bestScore),
        passed: isPassed,
        answerReviewUnlocked: isPassed,
        translationAvailable: Boolean(mediaMeta.exerciseType === 'reading'),
        translationStatus: trStatus,
        penaltyApplied: Boolean(doc.penaltyAppliedAt),
        passedAt: doc.passedAt,
        lastSubmittedAt: doc.lastSubmittedAt,
        createdAt: doc.createdAt,
        updatedAt: doc.updatedAt,
      };
    });

    return {
      items,
      total,
      page: pageNum,
      limit: limitNum,
      totalPages: Math.ceil(total / limitNum) || 1,
    };
  }

  async backfillStudents(assignmentId: string, actor: UserDocument) {
    if (!isAdminActor(actor) && !hasRole(actor, UserRole.TEACHER)) {
      throw new ForbiddenException('Students cannot trigger assignment backfill');
    }

    if (!Types.ObjectId.isValid(assignmentId)) {
      throw new NotFoundException('Assignment not found');
    }

    const assignment = await this.assignmentModel.findById(assignmentId).exec();
    if (!assignment) {
      throw new NotFoundException('Assignment not found');
    }

    const course = await this.courseModel.findById(assignment.courseId).exec();
    if (!isAdminActor(actor)) {
      const isTeacher = extractObjectId(course?.teacherId) === extractObjectId(actor._id);
      if (!isTeacher) {
        throw new ForbiddenException('You do not teach this course');
      }
    }

    if (course?.status === CourseStatus.PENDING_APPROVAL) {
      throw new BadRequestException('Lớp đang chờ duyệt, chưa thể giao bài.');
    }
    if (!OPENABLE_STATUSES.includes(assignment.status) || assignment.deadlineAt <= new Date()) {
      throw new BadRequestException('Bài tập chưa được giao hoặc đã hết hạn');
    }
    const activeEnrollments = await this.enrollmentModel
      .find({
        courseId: assignment.courseId,
        status: EnrollmentStatus.ACTIVE,
      })
      .exec();

    const existingRecords = await this.studentAssignmentModel
      .find({ assignmentId: assignment._id })
      .select('studentId')
      .exec();

    const existingStudentIds = new Set(
      existingRecords.map((r) => extractObjectId(r.studentId)),
    );

    const missingEnrollments = activeEnrollments.filter(
      (e) => (!e.joinedAt || e.joinedAt < assignment.deadlineAt) && !existingStudentIds.has(extractObjectId(e.studentId)),
    );

    if (missingEnrollments.length > 0) {
      const toInsert = missingEnrollments.map((enr) => ({
        assignmentId: assignment._id,
        studentId: enr.studentId,
        originalDeadlineAt: assignment.deadlineAt,
        effectiveDeadlineAt: assignment.deadlineAt,
        status: StudentAssignmentStatus.NOT_STARTED,
      }));
      await this.studentAssignmentModel.insertMany(toInsert, { ordered: false });
    }

    return {
      assignmentId: extractObjectId(assignment._id),
      backfilledCount: missingEnrollments.length,
      totalStudents: existingStudentIds.size + missingEnrollments.length,
    };
  }

  private async dispatchStudentAssignmentsInternal(
    assignment: AssignmentDocument,
    session?: any,
    skipExisting = false,
  ): Promise<any[]> {
    const rawCourseId = assignment.courseId;
    const courseIdObj =
      typeof rawCourseId === 'string'
        ? new Types.ObjectId(rawCourseId)
        : (rawCourseId as Types.ObjectId);
    const enrollmentQuery = this.enrollmentModel.find({
      courseId: { $in: [courseIdObj, courseIdObj.toHexString()] },
      status: EnrollmentStatus.ACTIVE,
    });
    let activeEnrollments = await this.execWithOptionalSession<any[]>(enrollmentQuery, session);
    if (skipExisting) {
      const assigned = await this.studentAssignmentModel.distinct('studentId', { assignmentId: assignment._id })
        .session(session);
      const existing = new Set(assigned.map(String));
      activeEnrollments = activeEnrollments.filter((e) =>
        (!e.joinedAt || e.joinedAt < assignment.deadlineAt) && !existing.has(String(e.studentId)),
      );
    }

    if (!activeEnrollments || activeEnrollments.length === 0) return [];

    const toInsert = activeEnrollments.map((enr) => ({
      assignmentId: assignment._id,
      studentId: enr.studentId,
      originalDeadlineAt: assignment.deadlineAt,
      effectiveDeadlineAt: assignment.deadlineAt,
      status: StudentAssignmentStatus.NOT_STARTED,
    }));

    const insertOptions = session ? { ordered: false, session } : { ordered: false };

    try {
      await this.studentAssignmentModel.insertMany(toInsert, insertOptions);
      return activeEnrollments;
    } catch (err: any) {
      // Ignore duplicate key error (code 11000) for idempotency
      if (err.code === 11000 || (err.writeErrors && err.writeErrors.length > 0)) {
        return [];
      }
      throw err;
    }
  }

  private notifyDispatchedStudents(assignment: AssignmentDocument, activeEnrollments: any[]): void {
    if (!this.notificationsService) return;
    for (const enr of activeEnrollments) {
      this.notificationsService
        .create({
          userId: enr.studentId.toString(),
          type: NotificationType.NEW_ASSIGNMENT,
          title: `Bài tập mới: ${assignment.title}`,
          body: `Bạn có bài tập mới cần hoàn thành trước ${formatVnDateTime(assignment.deadlineAt)}.`,
          payload: {
            assignmentId: assignment._id.toString(),
            courseId: assignment.courseId.toString(),
            title: assignment.title,
            deadlineAt: assignment.deadlineAt.toISOString(),
            deadlineAtVn: formatVnDateTime(assignment.deadlineAt),
          },
          sendEmail: true,
          emailTemplateKey: 'assignment-published',
        })
        .catch((err) => this.logger.warn(`Failed to notify student ${enr.studentId}: ${err.message}`));
    }
  }

  private formatAssignment(
    assignment: any,
    includeSnapshot = false,
    refs?: { exerciseMap: Map<string, any>; examTestMap: Map<string, any> },
  ) {
    const raw = typeof assignment.toObject === 'function' ? assignment.toObject() : assignment;
    const courseObj =
      raw.courseId && typeof raw.courseId === 'object' && raw.courseId._id
        ? {
            id: extractObjectId(raw.courseId._id),
            code: raw.courseId.code,
            title: raw.courseId.title,
          }
        : undefined;
    const courseIdStr = courseObj ? courseObj.id : extractObjectId(raw.courseId);

    const meta = this.resolveAssignmentMediaMeta(raw, refs);
    const exerciseObj = meta.exercise
      ? {
          id: meta.exercise.id,
          title: meta.exercise.title,
          type: meta.exercise.type,
        }
      : undefined;

    const now = new Date();
    const lifecycleStatus = computeAssignmentLifecycleStatus(raw, now);
    const idStr = extractObjectId(raw._id || raw.id);

    const res: any = {
      id: idStr,
      _id: idStr,
      courseId: courseIdStr,
      course: courseObj,
      courseTitle: raw.courseTitle || courseObj?.title || '',
      exerciseId: meta.exerciseId,
      ...(meta.examTestId ? { examTestId: meta.examTestId } : {}),
      exercise: exerciseObj,
      exerciseTitle: raw.exerciseTitle || exerciseObj?.title || raw.title || '',
      exerciseType: meta.exerciseType,
      exerciseVersion: raw.exerciseVersion,
      assignedBy: extractObjectId(raw.assignedBy),
      title: raw.title,
      requiredScope: raw.requiredScope || 'FULL',
      requiredPartId: raw.requiredPartId || null,
      allowedModes: raw.allowedModes || ['PART', 'FULL'],
      durationSecondsOverride: raw.durationSecondsOverride || null,
      assignedDate: raw.assignedDate || formatVnDateTime(raw.openAt).slice(0, 10),
      selectedQuestionGroupIds: raw.selectedQuestionGroupIds || [],
      targetScorePercent: raw.targetScorePercent ?? raw.passThreshold ?? 70,
      passThreshold: raw.passThreshold ?? raw.targetScorePercent ?? 70,
      openAt: raw.openAt,
      openAtVn: formatVnDateTime(raw.openAt),
      availableAt: raw.openAt,
      availableAtVn: formatVnDateTime(raw.openAt),
      deadlineAt: raw.deadlineAt,
      deadlineAtVn: formatVnDateTime(raw.deadlineAt),
      dueAt: raw.deadlineAt,
      dueAtVn: formatVnDateTime(raw.deadlineAt),
      allowRetake: raw.allowRetake,
      strictExamMode: Boolean(raw.strictExamMode),
      maxAttempts: raw.maxAttempts,
      status: lifecycleStatus.toLowerCase(),
      rawStatus: raw.status,
      scheduleStatus: lifecycleStatus,
      createdAt: raw.createdAt,
      updatedAt: raw.updatedAt,
    };

    if (includeSnapshot && raw.exerciseSnapshot) {
      res.exerciseSnapshot = raw.exerciseSnapshot;
    }

    return res;
  }

  private formatAssignmentForStudent(
    assignment: any,
    studentAssignment: any,
    refs?: { exerciseMap: Map<string, any>; examTestMap: Map<string, any> },
  ) {
    const raw = typeof assignment.toObject === 'function' ? assignment.toObject() : assignment;
    const rawSa =
      typeof studentAssignment.toObject === 'function'
        ? studentAssignment.toObject()
        : studentAssignment;

    const now = new Date();
    const studentLifecycle = computeStudentAssignmentLifecycleStatus(raw, rawSa, now);

    let sanitizedExercise: any = undefined;
    // CRITICAL: Students must NOT access protected questions/passages before availableAt!
    const isLocked =
      studentLifecycle.scheduleStatus === 'SCHEDULED' ||
      now.getTime() < new Date(raw.openAt).getTime();

    if (!isLocked && raw.exerciseSnapshot) {
      sanitizedExercise = ExerciseMapper.toSanitized(raw.exerciseSnapshot);
    } else if (raw.exerciseSnapshot) {
      sanitizedExercise = {
        title: raw.exerciseSnapshot.title,
        type: raw.exerciseSnapshot.type,
        passScore: raw.exerciseSnapshot.passScore,
        questionCount: raw.exerciseSnapshot.questions?.length || 0,
      };
    }

    const idStr = extractObjectId(raw._id || raw.id);
    const saIdStr = extractObjectId(rawSa._id || rawSa.id);
    const courseObj =
      raw.courseId && typeof raw.courseId === 'object' && raw.courseId._id
        ? {
            id: extractObjectId(raw.courseId._id),
            code: raw.courseId.code,
            title: raw.courseId.title,
          }
        : undefined;
    const courseIdStr = courseObj ? courseObj.id : extractObjectId(raw.courseId);

    const meta = this.resolveAssignmentMediaMeta(raw, refs);

    return {
      id: idStr,
      _id: idStr,
      assignmentId: idStr,
      studentAssignmentId: saIdStr,
      courseId: courseIdStr,
      course: courseObj,
      courseTitle: raw.courseTitle || courseObj?.title || '',
      exerciseId: meta.exerciseId,
      ...(meta.examTestId ? { examTestId: meta.examTestId } : {}),
      exercise: sanitizedExercise,
      exerciseTitle: raw.exerciseTitle || meta.exercise?.title || raw.title || '',
      exerciseType: meta.exerciseType,
      exerciseVersion: raw.exerciseVersion,
      title: raw.title,
      requiredScope: raw.requiredScope || 'FULL',
      requiredPartId: raw.requiredPartId || null,
      allowedModes: raw.allowedModes || ['PART', 'FULL'],
      durationSecondsOverride: raw.durationSecondsOverride || null,
      assignedDate: raw.assignedDate || formatVnDateTime(raw.openAt).slice(0, 10),
      targetScorePercent: raw.targetScorePercent ?? raw.passThreshold ?? 70,
      passThreshold: raw.passThreshold ?? raw.targetScorePercent ?? 70,
      openAt: raw.openAt,
      openAtVn: formatVnDateTime(raw.openAt),
      availableAt: raw.openAt,
      availableAtVn: formatVnDateTime(raw.openAt),
      deadlineAt: raw.deadlineAt,
      deadlineAtVn: formatVnDateTime(raw.deadlineAt),
      dueAt: raw.deadlineAt,
      dueAtVn: formatVnDateTime(raw.deadlineAt),
      effectiveDeadlineAt: rawSa.effectiveDeadlineAt,
      effectiveDeadlineAtVn: formatVnDateTime(rawSa.effectiveDeadlineAt),
      allowRetake: raw.allowRetake,
      strictExamMode: Boolean(raw.strictExamMode),
      maxAttempts: raw.maxAttempts,
      assignmentStatus: raw.status,
      myStatus: rawSa.status,
      status: studentLifecycle.scheduleStatus,
      scheduleStatus: studentLifecycle.scheduleStatus,
      isAvailable: studentLifecycle.isAvailable,
      remainingSeconds: studentLifecycle.remainingSeconds,
      bestScore: displayScore(rawSa.bestScore),
      isTargetAchieved: rawSa.isTargetAchieved ?? false,
      passedAt: rawSa.passedAt,
      lastSubmittedAt: rawSa.lastSubmittedAt,
      createdAt: raw.createdAt,
      updatedAt: raw.updatedAt,
    };
  }
}

