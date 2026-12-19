import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  Optional,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  TranslationSubmission,
  TranslationSubmissionDocument,
} from 'src/database/schemas/translation-submission.schema';
import { Assignment, AssignmentDocument } from 'src/database/schemas/assignment.schema';
import { Course, CourseDocument } from 'src/database/schemas/course.schema';
import {
  StudentAssignment,
  StudentAssignmentDocument,
} from 'src/database/schemas/student-assignment.schema';
import { ExamTest, ExamTestDocument } from 'src/database/schemas/exam-test.schema';
import { Enrollment, EnrollmentDocument } from 'src/database/schemas/enrollment.schema';
import { User, UserDocument } from 'src/database/schemas/user.schema';
import {
  AssignmentStatus,
  EnrollmentStatus,
  ExerciseType,
  StudentAssignmentStatus,
  TranslationSubmissionStatus,
  TranslationVerdict,
  UserRole,
} from 'src/database/schemas/enums';
import { getRuntimeAcademicSettings } from 'src/common/constants';
import { formatVnDateTime } from 'src/common/utils/timezone.util';
import {
  appendSubmittedDateVn,
  buildTranslationSegments,
  joinSegmentsText,
  syncSegmentsFromTranslatedText,
  toPlainSegmentRecord,
} from 'src/common/utils/translation-segments.util';
import { hasRole, isAdminActor } from 'src/common/utils/role.util';
import { SubmitTranslationDto } from './dto/submit-translation.dto';
import { ReviewTranslationDto } from './dto/review-translation.dto';
import {
  TranslationQueryDto,
  TranslationTeacherQueueQueryDto,
} from './dto/translation-query.dto';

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

@Injectable()
export class TranslationsService {
  constructor(
    @InjectModel(TranslationSubmission.name)
    private translationModel: Model<TranslationSubmissionDocument>,
    @InjectModel(Assignment.name) private assignmentModel: Model<AssignmentDocument>,
    @InjectModel(Course.name) private courseModel: Model<CourseDocument>,
    @InjectModel(StudentAssignment.name)
    private studentAssignmentModel: Model<StudentAssignmentDocument>,
    @Optional()
    @InjectModel(ExamTest.name)
    private examTestModel?: Model<ExamTestDocument>,
    @Optional()
    @InjectModel(Enrollment.name)
    private enrollmentModel?: Model<EnrollmentDocument>,
    @Optional()
    @InjectModel(User.name)
    private userModel?: Model<UserDocument>,
  ) {}

  private async runBatchedQuery<T = any>(
    rawQuery: any,
    selectFields?: string,
  ): Promise<T[]> {
    if (!rawQuery) return [];
    let q = rawQuery;
    if (selectFields && typeof q.select === 'function') {
      q = q.select(selectFields);
    }
    if (typeof q?.lean === 'function') {
      q = q.lean();
    }
    const result = typeof q?.exec === 'function' ? await q.exec() : await q;
    return Array.isArray(result) ? result : [];
  }

  private computeEffectiveTranslationStatus(sub: any): string {
    const rawStatus = String(sub?.status || 'draft').toLowerCase();
    if (rawStatus === 'needs_revision') return 'needs_revision';
    if (rawStatus === 'approved') return 'approved';
    if (rawStatus === 'reviewed') return 'reviewed';
    if (rawStatus === 'submitted') return 'submitted';
    if (
      rawStatus === 'draft' &&
      Boolean(sub?.reviewedAt || sub?.reviewedBy || sub?.teacherComment)
    ) {
      return 'needs_revision';
    }
    return rawStatus;
  }

  async getTeacherQueue(
    query: TranslationTeacherQueueQueryDto = {},
    actor: UserDocument,
  ) {
    const isAdmin = isAdminActor(actor);
    const isTeacher = hasRole(actor, UserRole.TEACHER);

    if (!isAdmin && !isTeacher) {
      throw new ForbiddenException('Students cannot access teacher translation queue');
    }

    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(200, Math.max(1, Number(query.limit) || 50));
    const emptyResult = {
      items: [],
      total: 0,
      page,
      limit,
      totalPages: 0,
    };

    if (query.courseId && !Types.ObjectId.isValid(query.courseId)) {
      return emptyResult;
    }
    if (query.assignmentId && !Types.ObjectId.isValid(query.assignmentId)) {
      return emptyResult;
    }

    // 1. Load courses accessible to actor
    const courseFilter: Record<string, any> = isAdmin
      ? query.courseId
        ? { _id: new Types.ObjectId(query.courseId) }
        : {}
      : {
          teacherId: actor._id,
          ...(query.courseId ? { _id: new Types.ObjectId(query.courseId) } : {}),
        };

    const courses = await this.runBatchedQuery<any>(
      this.courseModel.find(courseFilter),
      '_id code title teacherId',
    );
    if (courses.length === 0) {
      return emptyResult;
    }

    const courseMap = new Map<string, any>();
    const courseIds: Types.ObjectId[] = [];
    for (const c of courses) {
      const idStr = extractObjectId(c._id);
      courseMap.set(idStr, c);
      if (Types.ObjectId.isValid(idStr)) {
        courseIds.push(new Types.ObjectId(idStr));
      }
    }

    // 2. Load Assignments for those courseIds + load ExamTests in a single $in query
    const assignmentFilter: Record<string, any> = {
      courseId: { $in: courseIds },
      status: { $ne: AssignmentStatus.DRAFT },
      ...(query.assignmentId ? { _id: new Types.ObjectId(query.assignmentId) } : {}),
    };
    const assignments = await this.runBatchedQuery<any>(
      this.assignmentModel.find(assignmentFilter),
      '+exerciseSnapshot',
    );
    if (assignments.length === 0) {
      return emptyResult;
    }

    const examTestIdSet = new Set<string>();
    for (const a of assignments) {
      const explicitExamId = a.examTestId ? extractObjectId(a.examTestId) : '';
      const exId = a.exerciseId ? extractObjectId(a.exerciseId) : '';
      if (explicitExamId && Types.ObjectId.isValid(explicitExamId)) {
        examTestIdSet.add(explicitExamId);
      } else if (!a.exerciseSnapshot && exId && Types.ObjectId.isValid(exId)) {
        examTestIdSet.add(exId);
      }
    }

    const examTestMap = new Map<string, any>();
    if (this.examTestModel && typeof this.examTestModel.find === 'function' && examTestIdSet.size > 0) {
      const examTestObjectIds = Array.from(examTestIdSet).map((id) => new Types.ObjectId(id));
      const examTests = await this.runBatchedQuery<any>(
        this.examTestModel.find({ _id: { $in: examTestObjectIds } }),
        '_id title skill passScore parts',
      );
      for (const et of examTests) {
        examTestMap.set(extractObjectId(et._id), et);
      }
    }

    const readingAssignmentMap = new Map<string, any>();
    const readingAssignmentIds: Types.ObjectId[] = [];
    for (const a of assignments) {
      const snapshotType = a.exerciseSnapshot?.type
        ? String(a.exerciseSnapshot.type).toLowerCase()
        : '';
      const candidateTestId = a.examTestId
        ? extractObjectId(a.examTestId)
        : a.exerciseId
          ? extractObjectId(a.exerciseId)
          : '';
      const examTest = candidateTestId ? examTestMap.get(candidateTestId) : undefined;
      const testSkill = examTest?.skill ? String(examTest.skill).toLowerCase() : '';

      const effectiveType = snapshotType || testSkill || 'reading';
      if (effectiveType !== 'reading') {
        continue;
      }

      const asgIdStr = extractObjectId(a._id);
      readingAssignmentMap.set(asgIdStr, { assignment: a, examTest });
      if (Types.ObjectId.isValid(asgIdStr)) {
        readingAssignmentIds.push(new Types.ObjectId(asgIdStr));
      }
    }

    if (readingAssignmentIds.length === 0) {
      return emptyResult;
    }

    // 3. Load TranslationSubmissions + batched StudentAssignments + Users
    const normalizedQueryTab = query.queueTab ? query.queueTab.trim().toLowerCase() : '';
    const normalizedQueryStatus = query.status ? query.status.trim().toLowerCase() : '';
    const hasStatusFilter = Boolean(normalizedQueryStatus && normalizedQueryStatus !== 'all');

    const subFilter: Record<string, any> = {
      assignmentId: { $in: readingAssignmentIds },
    };
    if (normalizedQueryTab === 'pending') {
      subFilter.status = TranslationSubmissionStatus.SUBMITTED;
    } else if (normalizedQueryTab === 'reviewed') {
      subFilter.status = { $ne: TranslationSubmissionStatus.SUBMITTED };
      subFilter.$or = [
        { status: { $in: [TranslationSubmissionStatus.REVIEWED, 'approved'] } },
        { verdict: { $in: [TranslationVerdict.APPROVED, TranslationVerdict.NEEDS_REVISION] } },
        { reviewedAt: { $exists: true, $ne: null } },
      ];
    } else if (hasStatusFilter) {
      if (normalizedQueryStatus === 'submitted') {
        subFilter.status = TranslationSubmissionStatus.SUBMITTED;
      } else if (normalizedQueryStatus === 'draft' || normalizedQueryStatus === 'needs_revision') {
        subFilter.status = { $in: [TranslationSubmissionStatus.DRAFT, 'needs_revision'] };
      } else if (normalizedQueryStatus === 'reviewed' || normalizedQueryStatus === 'approved') {
        subFilter.status = { $in: [TranslationSubmissionStatus.REVIEWED, 'approved'] };
      } else {
        subFilter.status = normalizedQueryStatus;
      }
    }

    const rawSubmissions = await this.runBatchedQuery<any>(this.translationModel.find(subFilter));
    const matchedSubmissions = rawSubmissions.filter((sub) => {
      if (normalizedQueryTab === 'pending') {
        return this.computeEffectiveTranslationStatus(sub) === 'submitted';
      }
      if (normalizedQueryTab === 'reviewed') {
        const eff = this.computeEffectiveTranslationStatus(sub);
        if (eff === 'submitted') {
          return false;
        }
        return (
          eff === 'reviewed' ||
          eff === 'approved' ||
          eff === 'needs_revision' ||
          Boolean(sub?.verdict) ||
          Boolean(sub?.reviewedAt)
        );
      }
      if (!hasStatusFilter) return true;
      const eff = this.computeEffectiveTranslationStatus(sub);
      if (normalizedQueryStatus === 'reviewed' || normalizedQueryStatus === 'approved') {
        return eff === 'reviewed' || eff === 'approved';
      }
      return eff === normalizedQueryStatus;
    });

    if (matchedSubmissions.length === 0) {
      return emptyResult;
    }

    const saIdSet = new Set<string>();
    const studentIdSet = new Set<string>();
    let hasMissingSaId = false;

    for (const sub of matchedSubmissions) {
      const saId = sub.studentAssignmentId ? extractObjectId(sub.studentAssignmentId) : '';
      if (saId && Types.ObjectId.isValid(saId)) {
        saIdSet.add(saId);
      } else {
        hasMissingSaId = true;
      }

      if (sub.studentId && typeof sub.studentId !== 'object') {
        const sId = extractObjectId(sub.studentId);
        if (sId && Types.ObjectId.isValid(sId)) {
          studentIdSet.add(sId);
        }
      } else if (sub.studentId instanceof Types.ObjectId) {
        studentIdSet.add(sub.studentId.toHexString());
      } else if (sub.studentId && typeof sub.studentId === 'object' && !sub.studentId.email) {
        const sId = extractObjectId(sub.studentId);
        if (sId && Types.ObjectId.isValid(sId)) {
          studentIdSet.add(sId);
        }
      }
    }

    const studentObjectIds = Array.from(studentIdSet).map((id) => new Types.ObjectId(id));
    const saFilter: Record<string, any> =
      !hasMissingSaId || studentObjectIds.length === 0
        ? { _id: { $in: Array.from(saIdSet).map((id) => new Types.ObjectId(id)) } }
        : saIdSet.size > 0
          ? {
              $or: [
                { _id: { $in: Array.from(saIdSet).map((id) => new Types.ObjectId(id)) } },
                {
                  assignmentId: { $in: readingAssignmentIds },
                  studentId: { $in: studentObjectIds },
                },
              ],
            }
          : {
              assignmentId: { $in: readingAssignmentIds },
              studentId: { $in: studentObjectIds },
            };

    const [saDocs, userDocs] = await Promise.all([
      saIdSet.size > 0 || hasMissingSaId
        ? this.runBatchedQuery<any>(this.studentAssignmentModel.find(saFilter))
        : Promise.resolve([]),
      this.userModel && typeof this.userModel.find === 'function' && studentObjectIds.length > 0
        ? this.runBatchedQuery<any>(
            this.userModel.find({ _id: { $in: studentObjectIds } }),
            'fullName name email',
          )
        : Promise.resolve([]),
    ]);

    const saByIdMap = new Map<string, any>();
    const saByPairMap = new Map<string, any>();
    for (const sa of saDocs) {
      const idStr = extractObjectId(sa._id);
      saByIdMap.set(idStr, sa);
      const pairKey = `${extractObjectId(sa.assignmentId)}:${extractObjectId(sa.studentId)}`;
      saByPairMap.set(pairKey, sa);
    }

    const userMap = new Map<string, any>();
    for (const u of userDocs) {
      userMap.set(extractObjectId(u._id), u);
    }

    // 4. Map each entry into { summary, workspace }
    const defaultPassPercent = getRuntimeAcademicSettings().passScorePercent;
    const entries = matchedSubmissions
      .map((sub) => {
        const asgIdStr = sub.assignmentId ? extractObjectId(sub.assignmentId) : '';
        const ctx = readingAssignmentMap.get(asgIdStr);
        if (!ctx) return null;

        const { assignment, examTest } = ctx;
        const snapshot = assignment.exerciseSnapshot;
        const courseIdStr = extractObjectId(assignment.courseId);
        const course = courseMap.get(courseIdStr);

        const populatedStudent =
          sub.studentId &&
          typeof sub.studentId === 'object' &&
          !(sub.studentId instanceof Types.ObjectId) &&
          (sub.studentId.fullName || sub.studentId.name || sub.studentId.email)
            ? sub.studentId
            : undefined;
        const studentIdStr = extractObjectId(sub.studentId);
        const user = populatedStudent || userMap.get(studentIdStr);

        const rawSaId = sub.studentAssignmentId ? extractObjectId(sub.studentAssignmentId) : '';
        const sa =
          (rawSaId ? saByIdMap.get(rawSaId) : undefined) ||
          saByPairMap.get(`${asgIdStr}:${studentIdStr}`);
        const studentAssignmentId = sa
          ? extractObjectId(sa._id)
          : rawSaId || extractObjectId(sub._id);

        const targetScorePercent =
          assignment.targetScorePercent ??
          examTest?.passScore ??
          snapshot?.passScore ??
          defaultPassPercent;
        const isTargetAchieved = sa
          ? this.isStudentAssignmentPassed(sa, assignment)
          : true;
        const saStatus = sa
          ? isTargetAchieved
            ? StudentAssignmentStatus.PASSED
            : sa.status
          : StudentAssignmentStatus.PASSED;
        const attemptCount =
          sa?.attemptsCount ??
          sa?.attemptCount ??
          (sa?.lastSubmittedAt ? 1 : 0);

        const effectiveStatus = this.computeEffectiveTranslationStatus(sub);
        const examTestIdStr = assignment.examTestId
          ? extractObjectId(assignment.examTestId)
          : examTest
            ? extractObjectId(examTest._id)
            : undefined;
        const exerciseIdStr =
          examTestIdStr ||
          (assignment.exerciseId ? extractObjectId(assignment.exerciseId) : asgIdStr);

        // Resolve passage details from ExamTest parts or ExerciseSnapshot
        const parts: any[] = Array.isArray(examTest?.parts) ? examTest.parts : [];
        const scopedParts = parts.filter((p: any) => {
          if (assignment.requiredScope === 'PART' && assignment.requiredPartId) {
            return extractObjectId(p._id) === String(assignment.requiredPartId);
          }
          return true;
        });
        const matchedPart = sub.passageId
          ? scopedParts.find(
              (p: any) =>
                extractObjectId(p._id) === String(sub.passageId) ||
                String(p.ordinal) === String(sub.passageId),
            ) ||
            parts.find(
              (p: any) =>
                extractObjectId(p._id) === String(sub.passageId) ||
                String(p.ordinal) === String(sub.passageId),
            )
          : scopedParts[0] || parts[0];

        const passageId =
          (sub.passageId ? String(sub.passageId) : '') ||
          (matchedPart?._id ? extractObjectId(matchedPart._id) : '') ||
          assignment.requiredPartId ||
          exerciseIdStr;
        const passageTitle =
          matchedPart?.title ||
          snapshot?.title ||
          assignment.title ||
          examTest?.title ||
          'Reading Passage';
        const htmlFromParagraphs = Array.isArray(matchedPart?.paragraphs)
          ? matchedPart.paragraphs
              .map((pr: any) => `<p><strong>${pr.label}.</strong> ${pr.text}</p>`)
              .join('')
          : '';
        const passageHtml =
          matchedPart?.contentHtml ||
          htmlFromParagraphs ||
          snapshot?.passage ||
          '';
        const sampleTranslationHtml =
          matchedPart?.sampleTranslationHtml ||
          (snapshot as any)?.sampleTranslationHtml ||
          null;

        const assignedDate =
          assignment.assignedDate ||
          (assignment.openAt ? formatVnDateTime(assignment.openAt).slice(0, 10) : '');
        const availableAt = assignment.openAt
          ? new Date(assignment.openAt).toISOString()
          : undefined;
        const deadlineAt = assignment.deadlineAt
          ? new Date(assignment.deadlineAt).toISOString()
          : undefined;
        const effectiveDeadlineRaw = sa?.effectiveDeadlineAt || assignment.deadlineAt;
        const effectiveDeadlineAt = effectiveDeadlineRaw
          ? new Date(effectiveDeadlineRaw).toISOString()
          : undefined;

        const submittedAtIso = sub.submittedAt
          ? new Date(sub.submittedAt).toISOString()
          : undefined;
        const reviewedAtIso = sub.reviewedAt
          ? new Date(sub.reviewedAt).toISOString()
          : undefined;
        const translatedText = sub.translatedText || '';
        const segments = buildTranslationSegments({
          sourceHtml: passageHtml,
          sourceParagraphs: matchedPart?.paragraphs,
          sampleTranslationHtml,
          translatedText,
          storedSegments: sub.segments,
          isCompleted:
            effectiveStatus === 'submitted' ||
            effectiveStatus === 'reviewed' ||
            effectiveStatus === 'approved',
          includeAllSamples: true,
        });
        const resolvedVerdict =
          sub.verdict ||
          (effectiveStatus === 'needs_revision'
            ? TranslationVerdict.NEEDS_REVISION
            : effectiveStatus === 'reviewed' || effectiveStatus === 'approved'
              ? TranslationVerdict.APPROVED
              : undefined);

        const resolvedTitle =
          assignment.title || snapshot?.title || examTest?.title || 'Reading Assignment';

        return {
          _sortTimeMs: sub.submittedAt
            ? new Date(sub.submittedAt).getTime()
            : sub.updatedAt
              ? new Date(sub.updatedAt).getTime()
              : sub.createdAt
                ? new Date(sub.createdAt).getTime()
                : 0,
          summary: {
            studentAssignmentId,
            assignmentId: asgIdStr,
            title: resolvedTitle,
            assignmentTitle: resolvedTitle,
            courseId: courseIdStr,
            courseTitle: course?.title || course?.code || '',
            studentId: studentIdStr,
            studentName: user?.fullName || user?.name || 'Học viên',
            studentEmail: user?.email || '',
            exerciseId: exerciseIdStr,
            exerciseType: 'reading' as const,
            assignedDate,
            openAt: availableAt || '',
            availableAt,
            dueAt: deadlineAt || '',
            deadlineAt,
            effectiveDueAt: effectiveDeadlineAt || deadlineAt || '',
            effectiveDeadlineAt,
            timezone: 'Asia/Ho_Chi_Minh' as const,
            status: saStatus,
            bestScore: sa?.bestScore ?? null,
            passThreshold: targetScorePercent,
            targetScorePercent,
            attemptsCount: attemptCount,
            attemptCount,
            passed: isTargetAchieved,
            isTargetAchieved,
            answerReviewUnlocked: isTargetAchieved,
            penaltyApplied: Boolean(sa?.isOverduePenaltyApplied || sa?.penaltyApplied),
            translationAvailable: true,
            translationStatus: effectiveStatus,
          },
          workspace: {
            translationId: extractObjectId(sub._id),
            studentAssignmentId,
            assignmentId: asgIdStr,
            passageId,
            passageTitle,
            passageHtml,
            sampleTranslationHtml,
            sampleTranslationUnlocked: true,
            segments,
            status: effectiveStatus,
            ...(resolvedVerdict ? { verdict: resolvedVerdict } : {}),
            draftText: translatedText,
            submittedText:
              sub.submittedAt || effectiveStatus !== 'draft' ? translatedText : undefined,
            submittedAt: submittedAtIso,
            teacherFeedback: sub.teacherComment || undefined,
            reviewedAt: reviewedAtIso,
          },
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    // 5. Sort by review priority (submitted -> needs_revision -> draft -> reviewed/approved), then newest first
    const priorityRank: Record<string, number> = {
      submitted: 0,
      needs_revision: 1,
      draft: 2,
      reviewed: 3,
      approved: 3,
    };
    entries.sort((a, b) => {
      const rankA = priorityRank[a.workspace.status] ?? 4;
      const rankB = priorityRank[b.workspace.status] ?? 4;
      if (rankA !== rankB) return rankA - rankB;
      return b._sortTimeMs - a._sortTimeMs;
    });

    const total = entries.length;
    const totalPages = total === 0 ? 0 : Math.ceil(total / limit);
    const items = entries
      .slice((page - 1) * limit, page * limit)
      .map(({ summary, workspace }) => ({ summary, workspace }));

    return {
      items,
      total,
      page,
      limit,
      totalPages,
    };
  }

  private isStudentAssignmentPassed(sa: any, assignment: any): boolean {
    const targetScore =
      assignment?.targetScorePercent ?? getRuntimeAcademicSettings().passScorePercent;
    return Boolean(
      sa?.isTargetAchieved ||
        sa?.status === StudentAssignmentStatus.PASSED ||
        (sa?.bestScore !== undefined && sa?.bestScore !== null && sa.bestScore >= targetScore),
    );
  }

  async submit(assignmentId: string, dto: SubmitTranslationDto, student: UserDocument) {
    if (!hasRole(student, UserRole.STUDENT)) {
      throw new ForbiddenException('Only students can submit translation exercises');
    }

    if (!Types.ObjectId.isValid(assignmentId)) {
      throw new NotFoundException('Assignment not found');
    }

    const assignment = await this.assignmentModel
      .findById(assignmentId)
      .select('+exerciseSnapshot')
      .exec();

    if (!assignment) {
      throw new NotFoundException('Assignment not found');
    }

    const nowMs = Date.now();
    const isOpenTimeArrived =
      !assignment.openAt || nowMs >= new Date(assignment.openAt).getTime();
    const isAllowedStatus =
      assignment.status === AssignmentStatus.PUBLISHED ||
      assignment.status === AssignmentStatus.AVAILABLE ||
      assignment.status === AssignmentStatus.SCHEDULED ||
      String(assignment.status).toLowerCase() === 'published' ||
      String(assignment.status).toLowerCase() === 'available' ||
      String(assignment.status).toLowerCase() === 'scheduled';

    if (!isAllowedStatus || !isOpenTimeArrived) {
      throw new BadRequestException('This assignment is not active');
    }

    const snapshot = assignment.exerciseSnapshot;
    if (snapshot && snapshot.type !== ExerciseType.READING) {
      throw new BadRequestException('Translation exercises are only available for Reading assignments');
    }

    const studentAssignment = await this.studentAssignmentModel
      .findOne({
        assignmentId: assignment._id,
        studentId: student._id,
      })
      .exec();

    if (!studentAssignment) {
      throw new ForbiddenException('You are not assigned to this assignment');
    }

    if (!this.isStudentAssignmentPassed(studentAssignment, assignment)) {
      const targetScore =
        assignment.targetScorePercent ?? getRuntimeAcademicSettings().passScorePercent;
      throw new ForbiddenException(
        `Translation is locked until you achieve a PASS score (>= ${targetScore}%)`,
      );
    }

    const existing = await this.translationModel
      .findOne({ studentAssignmentId: studentAssignment._id })
      .exec();

    const status = dto.status || TranslationSubmissionStatus.SUBMITTED;
    const isSubmitted = status === TranslationSubmissionStatus.SUBMITTED;
    const minTranslationWords =
      typeof (snapshot as any)?.minTranslationWords === 'number' &&
      (snapshot as any).minTranslationWords >= 1
        ? (snapshot as any).minTranslationWords
        : 30;

    if (existing) {
      const normalizedStatus = String(existing.status || '').toLowerCase();
      if (
        existing.verdict !== TranslationVerdict.NEEDS_REVISION &&
        (normalizedStatus === TranslationSubmissionStatus.SUBMITTED ||
          normalizedStatus === TranslationSubmissionStatus.REVIEWED)
      ) {
        throw new BadRequestException('Cannot edit a submitted or reviewed translation');
      }

      const submittedAt = isSubmitted ? new Date() : undefined;
      const submittedDateVn = submittedAt ? formatVnDateTime(submittedAt).slice(0, 10) : undefined;
      let nextTranslatedText = dto.translatedText;
      let nextSegments: any[] | undefined;

      if (Array.isArray(existing.segments) && existing.segments.length > 0) {
        const hadSubmitted = existing.segments.some((s) => s?.status === 'SUBMITTED');
        const synced = syncSegmentsFromTranslatedText({
          segments: existing.segments,
          translatedText: dto.translatedText,
          markSubmitted: isSubmitted,
          submittedAt,
          submittedDateVn,
        });
        nextSegments = synced;
        if (hadSubmitted) {
          nextTranslatedText = joinSegmentsText(synced);
        }
      }

      if (isSubmitted) {
        const wordCount = String(nextTranslatedText || '')
          .trim()
          .split(/\s+/)
          .filter(Boolean).length;
        if (wordCount < minTranslationWords) {
          throw new BadRequestException(
            `Bài dịch cần tối thiểu ${minTranslationWords} từ để hoàn thành và mở bài dịch mẫu (hiện có ${wordCount} từ).`,
          );
        }
      }

      existing.translatedText = nextTranslatedText;
      existing.status = status;
      if (nextSegments) {
        existing.segments = nextSegments;
        existing.markModified?.('segments');
      }
      if (isSubmitted && submittedAt && submittedDateVn) {
        appendSubmittedDateVn(existing, submittedDateVn);
        existing.submittedAt = submittedAt;
        existing.verdict = undefined;
      }
      await existing.save();
      return this.formatTranslation(
        existing,
        snapshot?.passage,
        (snapshot as any)?.sampleTranslationHtml ?? null,
      );
    }

    if (isSubmitted) {
      const wordCount = String(dto.translatedText || '')
        .trim()
        .split(/\s+/)
        .filter(Boolean).length;
      if (wordCount < minTranslationWords) {
        throw new BadRequestException(
          `Bài dịch cần tối thiểu ${minTranslationWords} từ để hoàn thành và mở bài dịch mẫu (hiện có ${wordCount} từ).`,
        );
      }
    }

    const submittedAt = isSubmitted ? new Date() : undefined;
    const submittedDatesVn = submittedAt
      ? [formatVnDateTime(submittedAt).slice(0, 10)]
      : [];
    const created = new this.translationModel({
      studentAssignmentId: studentAssignment._id,
      assignmentId: assignment._id,
      studentId: student._id,
      translatedText: dto.translatedText,
      status,
      submittedAt,
      submittedDatesVn,
    });

    await created.save();
    return this.formatTranslation(
      created,
      snapshot?.passage,
      (snapshot as any)?.sampleTranslationHtml ?? null,
    );
  }

  async findMine(assignmentId: string, student: UserDocument) {
    if (!Types.ObjectId.isValid(assignmentId)) {
      throw new NotFoundException('Assignment not found');
    }

    const assignment = await this.assignmentModel
      .findById(assignmentId)
      .select('+exerciseSnapshot')
      .exec();

    if (!assignment) {
      throw new NotFoundException('Assignment not found');
    }

    const studentAssignment = await this.studentAssignmentModel
      .findOne({
        assignmentId: assignment._id,
        studentId: student._id,
      })
      .exec();

    if (!studentAssignment) {
      throw new ForbiddenException('You are not assigned to this assignment');
    }

    const submission = await this.translationModel
      .findOne({ studentAssignmentId: studentAssignment._id })
      .populate('reviewedBy', 'fullName email')
      .exec();

    const isBeforeOpen =
      Boolean(assignment.openAt) && Date.now() < new Date(assignment.openAt).getTime();
    const passage = isBeforeOpen ? undefined : assignment.exerciseSnapshot?.passage;
    const sampleTranslationHtml = isBeforeOpen
      ? null
      : ((assignment.exerciseSnapshot as any)?.sampleTranslationHtml ?? null);

    if (!submission) {
      return {
        assignmentId,
        passage,
        translation: null,
      };
    }

    return this.formatTranslation(submission, passage, sampleTranslationHtml);
  }

  async findAllForAssignment(
    assignmentId: string,
    query: TranslationQueryDto,
    actor: UserDocument,
  ) {
    if (!Types.ObjectId.isValid(assignmentId)) {
      throw new NotFoundException('Assignment not found');
    }

    const assignment = await this.assignmentModel
      .findById(assignmentId)
      .select('+exerciseSnapshot')
      .exec();

    if (!assignment) {
      throw new NotFoundException('Assignment not found');
    }

    const course = await this.courseModel.findById(assignment.courseId).exec();

    if (!isAdminActor(actor)) {
      if (!hasRole(actor, UserRole.TEACHER)) {
        throw new ForbiddenException('Students cannot view all translation submissions');
      }
      const isTeacher = extractObjectId(course?.teacherId) === extractObjectId(actor._id);
      if (!isTeacher) {
        throw new ForbiddenException('You do not teach this course');
      }
    }

    const page = Math.max(1, query.page || 1);
    const limit = Math.min(100, Math.max(1, query.limit || 20));

    const filter: Record<string, any> = { assignmentId: assignment._id };
    if (query.status) {
      filter.status = query.status;
    }

    const [docs, total] = await Promise.all([
      this.translationModel
        .find(filter)
        .populate('studentId', 'name fullName email avatar')
        .populate('reviewedBy', 'fullName email')
        .skip((page - 1) * limit)
        .limit(limit)
        .sort({ submittedAt: -1 })
        .exec(),
      this.translationModel.countDocuments(filter).exec(),
    ]);

    return {
      items: docs.map((d) => this.formatTranslation(d, assignment.exerciseSnapshot?.passage)),
      total,
      page,
      limit,
    };
  }

  async review(id: string, dto: ReviewTranslationDto, actor: UserDocument) {
    if (!isAdminActor(actor) && !hasRole(actor, UserRole.TEACHER)) {
      throw new ForbiddenException('Students cannot review translations');
    }

    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('Translation submission not found');
    }

    const submission = await this.translationModel.findById(id).exec();
    if (!submission) {
      throw new NotFoundException('Translation submission not found');
    }

    if (!isAdminActor(actor)) {
      let authorized = false;

      if (submission.assignmentId) {
        const assignment = await this.assignmentModel.findById(submission.assignmentId).exec();
        if (assignment?.courseId) {
          const course = await this.courseModel.findById(assignment.courseId).exec();
          if (course && extractObjectId(course.teacherId) === extractObjectId(actor._id)) {
            authorized = true;
          }
        }
      }

      if (!authorized && submission.testId && this.examTestModel) {
        const examTest = await this.examTestModel.findById(submission.testId).exec();
        if (examTest && extractObjectId(examTest.createdBy) === extractObjectId(actor._id)) {
          authorized = true;
        }
      }

      if (!authorized && submission.studentId && this.enrollmentModel) {
        const coursesQuery = this.courseModel.find({ teacherId: actor._id });
        const selectedCoursesQuery =
          typeof (coursesQuery as any)?.select === 'function'
            ? (coursesQuery as any).select('_id')
            : coursesQuery;
        const teacherCourses =
          typeof (selectedCoursesQuery as any)?.exec === 'function'
            ? await (selectedCoursesQuery as any).exec()
            : await selectedCoursesQuery;
        const teacherCourseIds = (teacherCourses || []).map((c: any) => c._id);
        if (teacherCourseIds.length > 0) {
          const activeEnrollment = await this.enrollmentModel
            .findOne({
              courseId: { $in: teacherCourseIds },
              studentId: submission.studentId,
              status: EnrollmentStatus.ACTIVE,
            })
            .exec();
          if (activeEnrollment) {
            authorized = true;
          }
        }
      }

      if (!authorized) {
        throw new ForbiddenException('You do not teach this course');
      }
    }

    const comment = dto.teacherComment || dto.feedback || '';
    submission.teacherComment = comment;
    submission.reviewedBy = actor._id as Types.ObjectId;
    submission.reviewedAt = new Date();

    const isNeedsRevision =
      dto.verdict === TranslationVerdict.NEEDS_REVISION ||
      dto.decision === 'needs_revision' ||
      dto.decision === 'NEEDS_REVISION';

    submission.verdict = isNeedsRevision
      ? TranslationVerdict.NEEDS_REVISION
      : TranslationVerdict.APPROVED;

    if (isNeedsRevision) {
      submission.status = TranslationSubmissionStatus.DRAFT;
      if (Array.isArray(submission.segments) && submission.segments.length > 0) {
        submission.segments = submission.segments.map((seg) => ({
          ...toPlainSegmentRecord(seg),
          status: 'DRAFT' as const,
        }));
        submission.markModified?.('segments');
      }
    } else {
      submission.status = TranslationSubmissionStatus.REVIEWED;
    }

    await submission.save();

    return this.formatTranslation(submission);
  }

  private formatTranslation(
    doc: TranslationSubmissionDocument,
    originalPassage?: string,
    sampleTranslationHtml?: string | null,
  ) {
    const raw = typeof doc.toObject === 'function' ? doc.toObject() : doc;
    const normalizedStatus = String(raw.status || '').toLowerCase();
    const isNeedsRevision =
      raw.verdict === TranslationVerdict.NEEDS_REVISION ||
      normalizedStatus === 'needs_revision' ||
      (normalizedStatus === TranslationSubmissionStatus.DRAFT &&
        Boolean(raw.reviewedAt || raw.teacherComment));
    const isPreviouslySubmittedFull =
      Boolean(raw.submittedAt) &&
      Array.isArray(raw.segments) &&
      raw.segments.length > 0 &&
      raw.segments.every((s: any) => Boolean(s?.submittedAt));
    const isCompleted =
      normalizedStatus === TranslationSubmissionStatus.SUBMITTED ||
      normalizedStatus === TranslationSubmissionStatus.REVIEWED ||
      normalizedStatus === 'approved' ||
      isNeedsRevision ||
      isPreviouslySubmittedFull;
    const segments = originalPassage
      ? buildTranslationSegments({
          sourceHtml: originalPassage,
          sampleTranslationHtml: sampleTranslationHtml ?? null,
          translatedText: raw.translatedText,
          storedSegments: raw.segments,
          isCompleted,
        })
      : [];

    const res: any = {
      id: extractObjectId(raw._id),
      studentAssignmentId: extractObjectId(raw.studentAssignmentId),
      assignmentId: extractObjectId(raw.assignmentId),
      studentId: extractObjectId(raw.studentId),
      student: raw.studentId && typeof raw.studentId === 'object' ? raw.studentId : undefined,
      translatedText: raw.translatedText,
      status: raw.status,
      ...(raw.verdict ? { verdict: raw.verdict } : {}),
      sampleTranslationUnlocked: isCompleted,
      sampleTranslationHtml: isCompleted ? (sampleTranslationHtml ?? null) : null,
      segments,
      submittedAt: raw.submittedAt,
      reviewedBy: raw.reviewedBy ? extractObjectId(raw.reviewedBy) : undefined,
      teacherComment: raw.teacherComment,
      reviewedAt: raw.reviewedAt,
      createdAt: raw.createdAt,
      updatedAt: raw.updatedAt,
    };

    if (originalPassage) {
      res.originalPassage = originalPassage;
    }

    return res;
  }
}

