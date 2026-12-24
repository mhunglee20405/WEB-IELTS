import { StudentProfile, StudentProfileDocument } from 'src/database/schemas/student-profile.schema';
import { hasPlacementAnswer, placementResults } from 'src/modules/mock-exams/placement-results';
import { isBeforeOpening, OPENABLE_STATUSES } from 'src/common/utils/assignment-window';
import { estimateBandFromPercent } from 'src/common/utils/estimate-band';
import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  ConflictException,
  Optional,
} from '@nestjs/common';
import { InjectModel, InjectConnection } from '@nestjs/mongoose';
import { Model, Connection, Types, ClientSession } from 'mongoose';
import {
  ExamAttempt,
  ExamAttemptDocument,
} from 'src/database/schemas/exam-attempt.schema';
import {
  ExamTest,
  ExamTestDocument,
} from 'src/database/schemas/exam-test.schema';
import {
  Assignment,
  AssignmentDocument,
} from 'src/database/schemas/assignment.schema';
import {
  StudentAssignment,
  StudentAssignmentDocument,
} from 'src/database/schemas/student-assignment.schema';
import {
  Submission,
  SubmissionDocument,
} from 'src/database/schemas/submission.schema';
import { Course, CourseDocument } from 'src/database/schemas/course.schema';
import { Enrollment, EnrollmentDocument } from 'src/database/schemas/enrollment.schema';
import {
  MockExamSession,
  MockExamSessionDocument,
} from 'src/database/schemas/mock-exam-session.schema';
import {
  MockExamParticipation,
  MockExamParticipationDocument,
} from 'src/database/schemas/mock-exam-participation.schema';
import { UserDocument } from 'src/database/schemas/user.schema';
import {
  ExamMode,
  ExamSkill,
  AttemptStatus,
  ExamTestPurpose,
  ExamTestStatus,
  UserRole,
  StudentAssignmentStatus,
  EnrollmentStatus,
  ExamQuestionType,
  AssignmentStatus,
  MockExamPhase,
  MockExamMilestoneType,
} from 'src/database/schemas/enums';
import {
  CreateExamAttemptDto,
  SaveAnswersDto,
  SubmitAttemptDto,
} from './dto/exam-attempt.dto';
import { extractObjectId } from 'src/modules/exam-tests/mappers/exam-test.mapper';
import { gradeQuestion } from 'src/common/utils/exam-grading.util';
import { getRuntimeAcademicSettings } from 'src/common/constants';
import { formatVnDateTime } from 'src/common/utils/timezone.util';
import { hasRole, isAdminActor } from 'src/common/utils/role.util';

@Injectable()
export class ExamAttemptsService {
  constructor(
    @InjectModel(ExamAttempt.name)
    private examAttemptModel: Model<ExamAttemptDocument>,
    @InjectModel(ExamTest.name)
    private examTestModel: Model<ExamTestDocument>,
    @InjectModel(Assignment.name)
    private assignmentModel: Model<AssignmentDocument>,
    @InjectModel(StudentAssignment.name)
    private studentAssignmentModel: Model<StudentAssignmentDocument>,
    @InjectModel(Submission.name)
    private submissionModel: Model<SubmissionDocument>,
    @InjectConnection() private connection: Connection,
    @Optional()
    @InjectModel(Course.name)
    private courseModel?: Model<CourseDocument>,
    @Optional()
    @InjectModel(Enrollment.name)
    private enrollmentModel?: Model<EnrollmentDocument>,
    @Optional()
    @InjectModel(MockExamSession.name)
    private mockExamSessionModel?: Model<MockExamSessionDocument>,
    @Optional()
    @InjectModel(MockExamParticipation.name)
    private mockExamParticipationModel?: Model<MockExamParticipationDocument>,
    @Optional() @InjectModel(StudentProfile.name)
    private studentProfileModel?: Model<StudentProfileDocument>,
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

  private async assertActorCanAccessAttempt(
    attempt: ExamAttemptDocument,
    test: ExamTestDocument | null,
    actor: UserDocument,
    studentForbiddenMessage: string,
  ): Promise<UserRole> {
    if (isAdminActor(actor)) {
      return UserRole.ADMIN;
    }

    if (hasRole(actor, UserRole.TEACHER)) {
      const resolvedTest =
        test ?? (await this.examTestModel.findById(attempt.testId).exec());
      if (
        resolvedTest?.createdBy &&
        extractObjectId(resolvedTest.createdBy) === extractObjectId(actor._id)
      ) {
        return UserRole.TEACHER;
      }

      if (attempt.assignmentId && this.courseModel) {
        const assignment = await this.assignmentModel.findById(attempt.assignmentId).exec();
        if (assignment?.courseId) {
          const course = await this.courseModel.findById(assignment.courseId).exec();
          if (course && extractObjectId(course.teacherId) === extractObjectId(actor._id)) {
            return UserRole.TEACHER;
          }
        }
      }

      if (this.courseModel && this.enrollmentModel) {
        const teacherCourses = await this.courseModel.find({ teacherId: actor._id }).exec();
        const teacherCourseIds = teacherCourses.map((c) => c._id);
        if (teacherCourseIds.length > 0) {
          const activeEnrollment = await this.enrollmentModel
            .findOne({
              courseId: { $in: teacherCourseIds },
              studentId: attempt.studentId,
              status: EnrollmentStatus.ACTIVE,
            })
            .exec();
          if (
            activeEnrollment &&
            extractObjectId(attempt.studentId) !== extractObjectId(actor._id)
          ) {
            return UserRole.TEACHER;
          }
        }
      }

      if (!hasRole(actor, UserRole.STUDENT)) {
        throw new ForbiddenException('You do not have permission to access this exam attempt');
      }
    }

    if (hasRole(actor, UserRole.STUDENT)) {
      if (extractObjectId(attempt.studentId) !== extractObjectId(actor._id)) {
        throw new ForbiddenException(studentForbiddenMessage);
      }
      return UserRole.STUDENT;
    }

    throw new ForbiddenException('Access denied');
  }

  private async resolveLinkedAssignment(
    attempt: ExamAttemptDocument,
    session?: any,
  ): Promise<AssignmentDocument | null> {
    if (attempt.assignmentId) {
      return this.execWithOptionalSession<AssignmentDocument | null>(
        this.assignmentModel.findById(attempt.assignmentId),
        session,
      );
    }
    if (attempt.studentAssignmentId) {
      const sa = await this.execWithOptionalSession<StudentAssignmentDocument | null>(
        this.studentAssignmentModel.findById(attempt.studentAssignmentId),
        session,
      );
      if (sa?.assignmentId) {
        return this.execWithOptionalSession<AssignmentDocument | null>(
          this.assignmentModel.findById(sa.assignmentId),
          session,
        );
      }
    }
    return null;
  }

  private assertOpenAssignment(assignment: AssignmentDocument) {
    if (!OPENABLE_STATUSES.includes(assignment.status)) {
      throw new ForbiddenException({
        code: 'ASSIGNMENT_NOT_AVAILABLE',
        message: 'Bài tập đã đóng hoặc không còn được giao.',
      });
    }
  }

  private resolveVersionedTest(
    test: ExamTestDocument | null | undefined,
    exerciseVersion?: number,
  ): any {
    if (
      !test ||
      exerciseVersion == null ||
      test.version === exerciseVersion ||
      !Array.isArray((test as any).versionSnapshots)
    ) {
      return test;
    }
    const snapshot = (test as any).versionSnapshots.find(
      (s: any) => s?.version === exerciseVersion,
    );
    if (!snapshot) {
      return test;
    }
    const raw = typeof (test as any).toObject === 'function' ? (test as any).toObject() : test;
    return {
      ...raw,
      ...snapshot,
      _id: test._id,
      version: snapshot.version,
      parts: snapshot.parts ?? raw.parts,
    };
  }

  private async resolvePriorScopedAttempts(
    studentId: Types.ObjectId,
    testId: Types.ObjectId,
    mode: ExamMode,
    partId: string | null,
    studentAssignmentId?: Types.ObjectId | null,
  ): Promise<any[]> {
    if (typeof this.examAttemptModel?.find !== 'function') {
      return [];
    }
    const historyFilter: Record<string, any> = {
      studentId,
      status: { $in: [AttemptStatus.SUBMITTED, AttemptStatus.AUTO_SUBMITTED] },
      ...(studentAssignmentId
        ? { studentAssignmentId }
        : {
          studentAssignmentId: null,
          mockExamSessionId: null,
          testId,
          mode,
          partId: mode === ExamMode.PART ? partId : null,
        }),
    };
    const rawQuery = this.examAttemptModel.find(historyFilter);
    if (!rawQuery) {
      return [];
    }
    const sortedQuery =
      typeof rawQuery.sort === 'function'
        ? rawQuery.sort({ submittedAt: -1, startedAt: -1, _id: -1 })
        : rawQuery;
    const rawDocs = await (typeof sortedQuery?.exec === 'function'
      ? sortedQuery.exec()
      : sortedQuery);
    if (!Array.isArray(rawDocs) || rawDocs.length === 0) {
      return [];
    }
    const targetSaId = studentAssignmentId ? extractObjectId(studentAssignmentId) : null;
    const scopedDocs = targetSaId
      ? rawDocs.filter((d) => d?.studentAssignmentId && extractObjectId(d.studentAssignmentId) === targetSaId)
      : rawDocs.filter((d) => !d?.studentAssignmentId);
    return scopedDocs.sort((a, b) => {
      const aTime = new Date(a?.submittedAt || a?.startedAt || 0).getTime();
      const bTime = new Date(b?.submittedAt || b?.startedAt || 0).getTime();
      if (aTime !== bTime) return bTime - aTime;
      return extractObjectId(b?._id).localeCompare(extractObjectId(a?._id));
    });
  }

  // Recheck the live assignment even for attempts started before a teacher edit.
  private async isExpired(attempt: ExamAttemptDocument, now: Date) {
    if (attempt.assignmentId || attempt.studentAssignmentId) {
      const assignment = await this.resolveLinkedAssignment(attempt);
      if (!assignment) throw new NotFoundException('Assignment not found');
      this.assertOpenAssignment(assignment);
      if (isBeforeOpening(assignment, now.getTime())) {
        throw new ForbiddenException('Assignment is not yet available');
      }
      const sa = attempt.studentAssignmentId
        ? await this.studentAssignmentModel.findById(attempt.studentAssignmentId).exec()
        : null;
      if (attempt.studentAssignmentId && (!sa || sa.status === StudentAssignmentStatus.EXCUSED)) {
        throw new ForbiddenException('You are not assigned to this homework');
      }
      if (assignment.courseId && this.enrollmentModel) {
        const enrollment = await this.enrollmentModel.findOne({
          courseId: assignment.courseId, studentId: attempt.studentId,
        }).exec();
        if (enrollment?.status !== EnrollmentStatus.ACTIVE) {
          throw new ForbiddenException('Your enrollment in this course is not active');
        }
      }
      // Cách A: only clamp on-time attempts to deadline; late attempts use their full timer.
      if (!attempt.isLateAttempt) {
        const deadline = sa?.effectiveDeadlineAt ?? assignment.deadlineAt;
        if (deadline && now >= new Date(deadline)) return true;
      }
    }
    return Boolean(attempt.expiresAt && now >= new Date(attempt.expiresAt));
  }

  private async assertStandalonePracticeNotLocked(
    test: ExamTestDocument,
    student: UserDocument,
  ): Promise<void> {
    if (
      isAdminActor(student) ||
      (hasRole(student, UserRole.TEACHER) &&
        test.createdBy &&
        extractObjectId(test.createdBy) === extractObjectId(student._id))
    ) {
      return;
    }
    if (
      !student?._id ||
      typeof this.assignmentModel?.find !== 'function' ||
      typeof this.studentAssignmentModel?.find !== 'function'
    ) {
      return;
    }

    const asgDocs: any[] =
      (await this.execWithOptionalSession<any[]>(
        this.assignmentModel.find({
          $or: [{ examTestId: test._id }, { exerciseId: test._id }],
        }),
      )) || [];
    if (asgDocs.length === 0) {
      return;
    }

    const nowMs = Date.now();
    const candidateAsgMap = new Map<string, any>();
    const candidateAsgIds: Types.ObjectId[] = [];
    for (const a of asgDocs) {
      if (!a) continue;
      const st = String(a.status || '').toLowerCase();
      if (st === AssignmentStatus.DRAFT) continue;
      const isUnopened = isBeforeOpening(a, nowMs);
      const isStrictActive =
        OPENABLE_STATUSES.includes(st as AssignmentStatus) &&
        Boolean(a.strictExamMode);
      if (isUnopened || isStrictActive) {
        const aid = extractObjectId(a._id);
        candidateAsgMap.set(aid, a);
        if (Types.ObjectId.isValid(aid)) {
          candidateAsgIds.push(new Types.ObjectId(aid));
        }
      }
    }

    if (candidateAsgIds.length === 0) {
      return;
    }

    const saDocs: any[] =
      (await this.execWithOptionalSession<any[]>(
        this.studentAssignmentModel.find({
          studentId: student._id,
          assignmentId: { $in: candidateAsgIds },
          status: { $ne: StudentAssignmentStatus.EXCUSED },
        }),
      )) || [];
    const defaultPass = test.passScore ?? getRuntimeAcademicSettings().passScorePercent;

    for (const sa of saDocs) {
      if (!sa || sa.status === StudentAssignmentStatus.EXCUSED) continue;
      const a = candidateAsgMap.get(extractObjectId(sa.assignmentId));
      if (!a) continue;
      const isUnopened = isBeforeOpening(a, nowMs);
      if (isUnopened) {
        throw new ForbiddenException({
          statusCode: 403,
          error: 'Forbidden',
          code: 'EXAM_LOCKED_BY_ACTIVE_ASSIGNMENT',
          message: 'Đề thi này đang thuộc một bài tập đã lên lịch chưa đến giờ mở.',
        });
      }
      const threshold = a.targetScorePercent ?? defaultPass;
      const passed = Boolean(
        sa.isTargetAchieved ||
        sa.status === StudentAssignmentStatus.PASSED ||
        (sa.bestScore !== undefined && sa.bestScore !== null && sa.bestScore >= threshold),
      );
      if (Boolean(a.strictExamMode) && !passed) {
        throw new ForbiddenException({
          statusCode: 403,
          error: 'Forbidden',
          code: 'EXAM_LOCKED_BY_ACTIVE_ASSIGNMENT',
          message:
            'Đề thi này đang thuộc bài tập chế độ thi nghiêm ngặt chưa hoàn thành.',
        });
      }
    }
  }

  public buildPlayableStructure(
    test: ExamTestDocument | any | null | undefined,
    mode: ExamMode | string,
    partId?: string | null,
    linkedAssignment?: AssignmentDocument | any | null,
  ): any[] {
    if (!test || !Array.isArray(test.parts)) {
      return [];
    }

    const targetPartId = partId ? extractObjectId(partId) : null;
    const filteredParts = test.parts.filter((p: any) => {
      if (mode === ExamMode.PART && targetPartId) {
        return extractObjectId(p._id) === targetPartId;
      }
      return true;
    });

    const customGroups =
      Array.isArray(linkedAssignment?.customQuestionGroups) &&
        linkedAssignment.customQuestionGroups.length > 0
        ? linkedAssignment.customQuestionGroups
        : null;
    const selectedGroupSet =
      !customGroups &&
        Array.isArray(linkedAssignment?.selectedQuestionGroupIds) &&
        linkedAssignment.selectedQuestionGroupIds.length > 0
        ? new Set(
          linkedAssignment.selectedQuestionGroupIds.map((id: any) => extractObjectId(id)),
        )
        : null;

    return filteredParts.map((part: any, pIdx: number) => {
      const rawPart = typeof part?.toObject === 'function' ? part.toObject() : part;
      let questionGroups = rawPart?.questionGroups || [];

      if (customGroups) {
        if (mode === ExamMode.PART || pIdx === 0) {
          questionGroups = customGroups.map((g: any, gIdx: number) => ({
            ...g,
            _id: g._id || `custom-grp-${gIdx + 1}`,
          }));
        } else {
          questionGroups = [];
        }
      } else if (selectedGroupSet) {
        questionGroups = questionGroups.filter((g: any) =>
          selectedGroupSet.has(extractObjectId(g._id)),
        );
      }

      return {
        ...rawPart,
        questionGroups,
      };
    });
  }

  public collectTargetQuestions(
    test: ExamTestDocument | any | null | undefined,
    mode: ExamMode | string,
    partId?: string | null,
    linkedAssignment?: AssignmentDocument | any | null,
  ): {
    scopeQuestionIds: string[];
    questionMap: Map<string, any>;
    partOrdinalMap: Map<string, number>;
    playableParts: any[];
  } {
    const playableParts = this.buildPlayableStructure(test, mode, partId, linkedAssignment);
    const scopeQuestionIds: string[] = [];
    const questionMap = new Map<string, any>();
    const partOrdinalMap = new Map<string, number>();

    for (const part of playableParts) {
      const pid = extractObjectId(part._id);
      partOrdinalMap.set(pid, part.ordinal ?? 1);
      for (const group of part.questionGroups || []) {
        for (const q of group.questions || []) {
          const qKey = q.number.toString();
          scopeQuestionIds.push(qKey);
          questionMap.set(qKey, {
            ...q,
            number: q.number,
            prompt: q.prompt,
            type: q.type || group.type,
            groupType: group.type,
            points: q.points ?? 1,
            options:
              Array.isArray(q.options) && q.options.length > 0
                ? q.options
                : group.sharedOptions,
            grading: q.grading,
            explanation: q.explanation,
            blankLabel: q.blankLabel,
            referenceParagraph: q.referenceParagraph,
            partId: pid,
          });
        }
      }
    }

    return { scopeQuestionIds, questionMap, partOrdinalMap, playableParts };
  }

  private resolveConfiguredDurationSeconds(
    test?: ExamTestDocument | any | null,
    mode?: ExamMode | string,
    partId?: string | null,
    linkedAssignment?: AssignmentDocument | any | null,
  ): number | undefined {
    if (
      linkedAssignment?.durationSecondsOverride !== undefined &&
      linkedAssignment?.durationSecondsOverride !== null
    ) {
      return linkedAssignment.durationSecondsOverride;
    }
    if (mode === ExamMode.PART && test?.parts && partId) {
      const targetPartId = extractObjectId(partId);
      const selectedPart = test.parts.find(
        (p: any) => extractObjectId(p._id) === targetPartId,
      );
      if (
        selectedPart?.durationSeconds !== undefined &&
        selectedPart?.durationSeconds !== null
      ) {
        return selectedPart.durationSeconds;
      }
    }
    if (test?.fullDurationSeconds !== undefined && test?.fullDurationSeconds !== null) {
      return test.fullDurationSeconds;
    }
    return undefined;
  }

  private expiry(start: Date, duration: number, deadline?: Date) {
    if (duration === 0) return deadline;
    const end = new Date(start.getTime() + duration * 1000);
    return deadline && deadline < end ? deadline : end;
  }

  // Older untimed attempts had an artificial one-day expiration. Upgrade only
  // that exact legacy window, never reset a submitted attempt or a shorter cap.
  private async restoreUntimedWindow(attempt: ExamAttemptDocument, test?: ExamTestDocument | null) {
    if (attempt.status !== AttemptStatus.IN_PROGRESS || attempt.durationSeconds != null ||
      !attempt.expiresAt || !attempt.startedAt ||
      new Date(attempt.expiresAt).getTime() - new Date(attempt.startedAt).getTime() !== 86400000) return;
    const assignment = await this.resolveLinkedAssignment(attempt);
    const exam = test ?? await this.examTestModel.findById(attempt.testId).exec();
    if (this.resolveConfiguredDurationSeconds(exam, attempt.mode, attempt.partId?.toString(), assignment) !== 0) return;
    const sa = attempt.studentAssignmentId
      ? await this.studentAssignmentModel.findById(attempt.studentAssignmentId).exec() : null;
    const deadline = sa?.effectiveDeadlineAt ?? assignment?.deadlineAt;
    const updated = await this.examAttemptModel.findOneAndUpdate(
      { _id: attempt._id, status: AttemptStatus.IN_PROGRESS, expiresAt: attempt.expiresAt, durationSeconds: null },
      deadline ? { $set: { durationSeconds: 0, expiresAt: deadline } }
        : { $set: { durationSeconds: 0 }, $unset: { expiresAt: 1 } },
      { new: true },
    ).exec();
    if (!updated) throw new ConflictException('Thời hạn làm bài đã thay đổi. Vui lòng tải lại bài.');
    attempt.expiresAt = updated.expiresAt;
    attempt.durationSeconds = 0;
  }

  async syncDeadlines(
    assignment: AssignmentDocument,
    deadlines: Map<string, Date>,
    session: ClientSession,
  ) {
    if (!deadlines.size) return;
    const active = await this.examAttemptModel.find({
      studentAssignmentId: { $in: Array.from(deadlines.keys(), id => new Types.ObjectId(id)) },
      status: AttemptStatus.IN_PROGRESS,
    }).session(session);
    for (const attempt of active) {
      if (attempt.isLateAttempt) continue;
      const deadline = deadlines.get(String(attempt.studentAssignmentId));
      if (!deadline) continue;
      if (attempt.durationSeconds == null) {
        const test = await this.examTestModel.findById(attempt.testId).session(session);
        attempt.durationSeconds = this.resolveConfiguredDurationSeconds(
          test, attempt.mode, attempt.partId?.toString(), assignment,
        );
      }
      // If the original timer is unavailable, never extend a possibly shorter timer.
      const duration = attempt.durationSeconds;
      attempt.expiresAt = duration != null
        ? this.expiry(attempt.startedAt, duration, deadline)
        : attempt.expiresAt && attempt.expiresAt < deadline ? attempt.expiresAt : deadline;
      await attempt.save({ session });
    }
  }

  async finalizeDueAttempts(studentAssignmentId: Types.ObjectId) {
    const now = new Date();
    const active = await this.examAttemptModel.find({
      studentAssignmentId, status: AttemptStatus.IN_PROGRESS, expiresAt: { $lte: now },
    }).exec();
    for (const attempt of active) {
      const test = await this.examTestModel.findById(attempt.testId).exec();
      if (!test) throw new NotFoundException('Exam test not found');
      await this.finalizeAttemptSubmission({
        attempt, test, now,
        trigger: 'DEADLINE_WORKER',
        expectedStatus: AttemptStatus.IN_PROGRESS,
        finalStatus: AttemptStatus.AUTO_SUBMITTED,
      });
    }
  }

  private async resolveLinkedMockSession(
    attempt: ExamAttemptDocument,
    session?: ClientSession,
  ): Promise<MockExamSessionDocument | null> {
    if (
      !attempt.mockExamSessionId ||
      !this.mockExamSessionModel ||
      typeof this.mockExamSessionModel.findById !== 'function'
    ) {
      return null;
    }
    return this.execWithOptionalSession<MockExamSessionDocument | null>(
      this.mockExamSessionModel.findById(attempt.mockExamSessionId), session,
    );
  }

  private async syncMockParticipationOnSubmit(
    attempt: ExamAttemptDocument,
    correctCount: number,
    totalQuestions: number,
    scorePercent: number,
    now: Date,
    session?: ClientSession,
  ): Promise<void> {
    if (
      !this.mockExamParticipationModel ||
      typeof this.mockExamParticipationModel.findOne !== 'function'
    ) {
      return;
    }
    const queryFilter = attempt.mockExamSessionId
      ? { sessionId: attempt.mockExamSessionId, studentId: attempt.studentId }
      : { $or: [{ listeningAttemptId: attempt._id }, { readingAttemptId: attempt._id }] };

    const participation = await this.execWithOptionalSession<MockExamParticipationDocument | null>(
      this.mockExamParticipationModel.findOne(queryFilter), session,
    );
    if (!participation) {
      return;
    }

    const linkedId = attempt.skill === ExamSkill.READING ? participation.readingAttemptId : participation.listeningAttemptId;
    if (linkedId && String(linkedId) !== String(attempt._id)) return;
    const band = estimateBandFromPercent(scorePercent);
    const updateSet: Record<string, any> = {};
    let placement = false;

    if (attempt.skill === ExamSkill.LISTENING) {
      updateSet.listeningCorrectCount = correctCount;
      updateSet.listeningTotalQuestions = totalQuestions;
      updateSet.listeningBand = band;
      if (!participation.listeningAttemptId) {
        updateSet.listeningAttemptId = attempt._id;
      }
    } else if (attempt.skill === ExamSkill.READING) {
      updateSet.readingCorrectCount = correctCount;
      updateSet.readingTotalQuestions = totalQuestions;
      updateSet.readingBand = band;
      if (!participation.readingAttemptId) {
        updateSet.readingAttemptId = attempt._id;
      }
      const listeningBand =
        typeof participation.listeningBand === 'number' ? participation.listeningBand : null;
      const exam = await this.resolveLinkedMockSession(attempt, session);
      placement = exam?.milestoneType === MockExamMilestoneType.PLACEMENT;
      updateSet.overallBand = listeningBand === null ? null : Math.round(listeningBand + band) / 2;
      updateSet.phase = MockExamPhase.SUBMITTED;
      updateSet.completedAt = now;
    }

    if (Object.keys(updateSet).length === 0) {
      return;
    }

    if (typeof this.mockExamParticipationModel.findOneAndUpdate === 'function') {
      await this.execWithOptionalSession(
        this.mockExamParticipationModel.findOneAndUpdate(
          { _id: participation._id },
          { $set: updateSet },
          { new: true },
        ), session,
      );
    } else if (typeof (participation as any).save === 'function') {
      Object.assign(participation, updateSet);
      await (participation as any).save({ session });
    }
    if (placement && this.studentProfileModel) {
      const results = await placementResults(this.connection, [attempt.studentId], session);
      const entryBand = results.byParticipation.get(String(participation._id));
      if (entryBand !== undefined && results.latestParticipation.get(String(attempt.studentId)) === String(participation._id)) {
        await this.studentProfileModel.updateOne(
          { userId: attempt.studentId },
          { $set: { entryBand, entryBandSessionId: participation.sessionId } },
          { session, upsert: true, runValidators: true },
        ).exec();
      }
    }
  }

  /**
   * Creates or returns an active ExamAttempt for a 90-minute combined Mock Exam leg (Listening or Reading).
   * Bypasses standalone MOCK_EXAM blocking because authorization is enforced by MockExamsService.
   * Never hijacks an unrelated standalone or other-session IN_PROGRESS attempt.
   */
  async createMockExamLegAttempt(params: {
    sessionId: Types.ObjectId;
    student: UserDocument;
    test: ExamTestDocument;
    durationSeconds: number;
    now?: Date;
  }) {
    const { sessionId, student, test, durationSeconds, now = new Date() } = params;
    const targetSessionId = extractObjectId(sessionId);
    const existingActive = await this.examAttemptModel
      .findOne({
        studentId: student._id,
        testId: test._id,
        mode: ExamMode.FULL,
        partId: null,
        status: AttemptStatus.IN_PROGRESS,
      })
      .exec();

    if (existingActive) {
      const isExpired = Boolean(
        existingActive.expiresAt && now.getTime() >= new Date(existingActive.expiresAt).getTime(),
      );
      if (isExpired) {
        await this.finalizeAttemptSubmission({
          attempt: existingActive,
          trigger: 'RESUME',
          test,
          expectedStatus: AttemptStatus.IN_PROGRESS,
          finalStatus: AttemptStatus.AUTO_SUBMITTED,
          now,
        });
      } else {
        const existingSessionId = existingActive.mockExamSessionId
          ? extractObjectId(existingActive.mockExamSessionId)
          : null;
        if (existingSessionId && existingSessionId === targetSessionId) {
          return this.formatAttemptResponse(existingActive, test, null);
        }
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          code: 'ATTEMPT_ALREADY_IN_PROGRESS',
          message:
            'Bạn đang có một lượt thi khác chưa nộp cho đề này. Vui lòng hoàn tất hoặc nộp bài trước khi bắt đầu kỳ thi thử.',
          attemptId: extractObjectId(existingActive._id),
        });
      }
    }

    const { scopeQuestionIds } = this.collectTargetQuestions(test, ExamMode.FULL, null, null);
    const safeDuration = Math.max(60, Math.floor(durationSeconds));
    const expiresAt = new Date(now.getTime() + safeDuration * 1000);

    const attempt = new this.examAttemptModel({
      studentId: student._id,
      testId: test._id,
      exerciseVersion: test.version ?? 1,
      mockExamSessionId: sessionId,
      skill: test.skill,
      mode: ExamMode.FULL,
      partId: null,
      status: AttemptStatus.IN_PROGRESS,
      startedAt: now,
      expiresAt,
      durationSeconds: safeDuration,
      answersRevision: 0,
      scopeQuestionIds,
      lockedCorrectQuestionIds: [],
      retryFromAttemptId: null,
      attemptOrdinal: 1,
      isLateAttempt: false,
      savedAnswers: new Map<string, unknown>(),
    });

    const saved = await attempt.save();
    return this.formatAttemptResponse(saved, test, null);
  }

  /**
   * Finalizes an expired IN_PROGRESS mock exam leg attempt (e.g. Listening timed out before advancing).
   */
  async autoFinalizeExpiredMockAttempt(
    attempt: ExamAttemptDocument,
    test: ExamTestDocument,
    now: Date = new Date(),
  ) {
    return this.finalizeAttemptSubmission({
      attempt,
      test,
      trigger: 'ADVANCE',
      expectedStatus: AttemptStatus.IN_PROGRESS,
      finalStatus: AttemptStatus.AUTO_SUBMITTED,
      now,
    });
  }

  async startAttempt(dto: CreateExamAttemptDto, student: UserDocument) {
    return this.createAttempt(dto, student);
  }

  async createAttempt(dto: CreateExamAttemptDto, student: UserDocument) {
    let resolvedTestId = dto.testId;
    let linkedAssignment: AssignmentDocument | null = null;
    let linkedStudentAssignment: StudentAssignmentDocument | null = null;

    if (dto.studentAssignmentId || dto.assignmentId) {
      if (dto.studentAssignmentId) {
        if (!Types.ObjectId.isValid(dto.studentAssignmentId)) {
          throw new BadRequestException('Invalid studentAssignmentId');
        }
        linkedStudentAssignment = await this.studentAssignmentModel
          .findById(dto.studentAssignmentId)
          .exec();

        if (!linkedStudentAssignment) {
          throw new NotFoundException('Student assignment not found');
        }
        if (extractObjectId(linkedStudentAssignment.studentId) !== extractObjectId(student._id)) {
          throw new ForbiddenException('You do not own this student assignment');
        }
        if (
          dto.assignmentId &&
          extractObjectId(linkedStudentAssignment.assignmentId) !== dto.assignmentId
        ) {
          throw new BadRequestException('assignmentId does not match studentAssignmentId');
        }

        linkedAssignment = await this.assignmentModel
          .findById(linkedStudentAssignment.assignmentId)
          .exec();
        if (!linkedAssignment) {
          throw new NotFoundException('Assignment not found');
        }
      } else if (dto.assignmentId) {
        if (!Types.ObjectId.isValid(dto.assignmentId)) {
          throw new BadRequestException('Invalid assignmentId');
        }
        linkedAssignment = await this.assignmentModel.findById(dto.assignmentId).exec();
        if (!linkedAssignment) {
          throw new NotFoundException('Assignment not found');
        }
        linkedStudentAssignment = await this.studentAssignmentModel
          .findOne({
            assignmentId: linkedAssignment._id,
            studentId: student._id,
          })
          .exec();
        if (!linkedStudentAssignment) {
          throw new ForbiddenException('You are not assigned to this homework');
        }
      }

      if (linkedStudentAssignment?.status === StudentAssignmentStatus.EXCUSED) {
        throw new ForbiddenException('You have been excused from this assignment');
      }

      if (
        this.enrollmentModel &&
        typeof this.enrollmentModel.findOne === 'function' &&
        linkedAssignment?.courseId
      ) {
        const enrQuery = this.enrollmentModel.findOne({
          courseId: linkedAssignment.courseId,
          studentId: student._id,
        });
        const enrollment = enrQuery
          ? await (typeof (enrQuery as any).exec === 'function'
            ? (enrQuery as any).exec()
            : enrQuery)
          : undefined;
        if (enrollment !== undefined && (!enrollment || enrollment.status !== EnrollmentStatus.ACTIVE)) {
          throw new ForbiddenException('Your enrollment in this course is not active');
        }
      }

      if (linkedAssignment) this.assertOpenAssignment(linkedAssignment);
      if (linkedStudentAssignment?.status === StudentAssignmentStatus.COMPLETED) {
        throw new ForbiddenException('This assignment is no longer available');
      }
      const rawAssignedTestId = linkedAssignment?.examTestId || linkedAssignment?.exerciseId;
      const expectedTestId = rawAssignedTestId ? extractObjectId(rawAssignedTestId) : '';
      if (!expectedTestId || !Types.ObjectId.isValid(expectedTestId)) {
        throw new NotFoundException('Exam test not found');
      }
      if (dto.testId && dto.testId !== expectedTestId) {
        throw new BadRequestException({
          code: 'MISMATCHED_ASSIGNMENT_TEST',
          message: 'Provided testId does not match the assigned exam test',
        });
      }
      resolvedTestId = expectedTestId;
    }

    if (!resolvedTestId || !Types.ObjectId.isValid(resolvedTestId)) {
      throw new NotFoundException('Exam test not found');
    }

    // Check idempotency scoped strictly to the requesting student (prevents cross-student IDOR)
    if (dto.idempotencyKey) {
      const existingKeyAttempt = await this.examAttemptModel
        .findOne({ idempotencyKey: dto.idempotencyKey, studentId: student._id })
        .exec();
      if (existingKeyAttempt) {
        const [existingTest, linkedAsn] = await Promise.all([
          this.examTestModel.findById(existingKeyAttempt.testId).exec(),
          this.resolveLinkedAssignment(existingKeyAttempt),
        ]);
        return this.formatAttemptResponse(existingKeyAttempt, existingTest, linkedAsn);
      }
    }

    const test = await this.examTestModel.findById(resolvedTestId).exec();
    if (!test) {
      throw new NotFoundException('Exam test not found');
    }

    if (
      test.status !== ExamTestStatus.PUBLISHED &&
      !isAdminActor(student) &&
      !(
        hasRole(student, UserRole.TEACHER) &&
        test.createdBy &&
        extractObjectId(test.createdBy) === extractObjectId(student._id)
      )
    ) {
      throw new ForbiddenException('This exam test is not available for practice');
    }

    if (!linkedAssignment) {
      if (
        test.purpose === ExamTestPurpose.MOCK_EXAM &&
        !isAdminActor(student) &&
        !(
          hasRole(student, UserRole.TEACHER) &&
          test.createdBy &&
          extractObjectId(test.createdBy) === extractObjectId(student._id)
        )
      ) {
        throw new ForbiddenException({
          code: 'MOCK_EXAM_REQUIRES_ASSIGNMENT',
          message: 'Đề thi thử (MOCK_EXAM) chỉ có thể làm khi được giáo viên giao bài.',
        });
      }
      await this.assertStandalonePracticeNotLocked(test, student);
    }

    // Verify mode
    if (test.allowedModes && !test.allowedModes.includes(dto.mode)) {
      throw new BadRequestException({
        code: 'INVALID_EXAM_SCOPE',
        message: `Mode ${dto.mode} is not allowed for this test`,
      });
    }

    // Verify scope: PART vs FULL
    let selectedPart: any = null;
    if (dto.mode === ExamMode.PART) {
      if (!dto.partId) {
        throw new BadRequestException({
          code: 'INVALID_EXAM_SCOPE',
          message: 'partId is required when mode is PART',
        });
      }
      selectedPart = test.parts.find((p: any) => extractObjectId(p._id) === dto.partId);
      if (!selectedPart) {
        throw new BadRequestException({
          code: 'INVALID_EXAM_SCOPE',
          message: 'partId does not exist in this test',
        });
      }
    } else if (dto.mode === ExamMode.FULL) {
      if (dto.partId) {
        throw new BadRequestException({
          code: 'INVALID_EXAM_SCOPE',
          message: 'partId must be null or omitted when mode is FULL',
        });
      }
    }

    const now = new Date();
    let isLateAttempt = false;
    if (linkedAssignment) {
      if (
        linkedAssignment.openAt &&
        now.getTime() < new Date(linkedAssignment.openAt).getTime()
      ) {
        throw new ForbiddenException({
          statusCode: 403,
          error: 'Forbidden',
          code: 'ASSIGNMENT_NOT_YET_AVAILABLE',
          message: `Assignment is scheduled and not yet available until ${formatVnDateTime(linkedAssignment.openAt)}`,
          availableAt: linkedAssignment.openAt,
          availableAtVn: formatVnDateTime(linkedAssignment.openAt),
        });
      }
      const effectiveDeadline = linkedStudentAssignment?.effectiveDeadlineAt || linkedAssignment.deadlineAt;
      const isDeadlinePassed = Boolean(
        effectiveDeadline && now.getTime() >= new Date(effectiveDeadline).getTime(),
      );
      isLateAttempt = Boolean(
        isDeadlinePassed || linkedStudentAssignment?.status === StudentAssignmentStatus.OVERDUE,
      );

      if (linkedAssignment.requiredScope && linkedAssignment.requiredScope !== dto.mode) {
        throw new ForbiddenException({
          code: 'ASSIGNMENT_SCOPE_LOCKED',
          message: `This assignment requires ${linkedAssignment.requiredScope} mode`,
        });
      }
      if (
        dto.mode === ExamMode.PART &&
        linkedAssignment.requiredPartId &&
        dto.partId !== linkedAssignment.requiredPartId
      ) {
        throw new ForbiddenException({
          code: 'ASSIGNMENT_SCOPE_LOCKED',
          message: `This assignment requires part ${linkedAssignment.requiredPartId}`,
        });
      }

      if (linkedStudentAssignment) {
        const attemptsCount = linkedStudentAssignment.attemptsCount ?? 0;
        if (
          !linkedAssignment.allowRetake &&
          (attemptsCount >= 1 ||
            linkedStudentAssignment.status === StudentAssignmentStatus.SUBMITTED ||
            linkedStudentAssignment.status === StudentAssignmentStatus.PASSED)
        ) {
          throw new BadRequestException('Retakes are not allowed for this assignment');
        }
        if (linkedAssignment.maxAttempts && attemptsCount >= linkedAssignment.maxAttempts) {
          throw new BadRequestException('Maximum attempts reached for this assignment');
        }
      }
    }

    // Check concurrency: if student already has an IN_PROGRESS attempt for this exact scope
    const activeFilter: Record<string, any> = {
      studentId: student._id,
      testId: test._id,
      mode: dto.mode,
      partId: dto.mode === ExamMode.PART ? dto.partId : null,
      status: AttemptStatus.IN_PROGRESS,
    };

    const matchesHomework = (attempt: ExamAttemptDocument) =>
      Boolean(linkedStudentAssignment && attempt.studentAssignmentId &&
        extractObjectId(attempt.studentAssignmentId) === extractObjectId(linkedStudentAssignment._id));
    const existingActive = await this.examAttemptModel.findOne(activeFilter).exec();
    if (existingActive) {
      await this.restoreUntimedWindow(existingActive, test);
      // If expiresAt has passed, finalize (auto-submit) it so saved work isn't dropped
      if (existingActive.expiresAt && Date.now() >= new Date(existingActive.expiresAt).getTime()) {
        await this.finalizeAttemptSubmission({
          attempt: existingActive,
          test,
          trigger: 'RESUME',
          expectedStatus: AttemptStatus.IN_PROGRESS,
          finalStatus: AttemptStatus.AUTO_SUBMITTED,
          now: new Date(),
        });
        if (linkedAssignment && linkedStudentAssignment) {
          const refreshedSa = await this.studentAssignmentModel
            .findById(linkedStudentAssignment._id)
            .exec();
          const refreshedCount =
            refreshedSa?.attemptsCount ?? linkedStudentAssignment.attemptsCount ?? 0;
          if (
            !linkedAssignment.allowRetake &&
            (refreshedCount >= 1 ||
              refreshedSa?.status === StudentAssignmentStatus.SUBMITTED ||
              refreshedSa?.status === StudentAssignmentStatus.PASSED)
          ) {
            throw new BadRequestException('Retakes are not allowed for this assignment');
          }
          if (linkedAssignment.maxAttempts && refreshedCount >= linkedAssignment.maxAttempts) {
            throw new BadRequestException('Maximum attempts reached for this assignment');
          }
        }
      } else if (matchesHomework(existingActive)) {
        return this.formatAttemptResponse(existingActive, test, linkedAssignment);
      } else {
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          code: 'ATTEMPT_ALREADY_IN_PROGRESS',
          message: 'An active exam attempt is already in progress. Please resume or submit it.',
          attemptId: extractObjectId(existingActive._id),
        });
      }
    }

    // Determine scope question numbers applying assignment group filters/overrides
    const { scopeQuestionIds, questionMap } = this.collectTargetQuestions(
      test,
      dto.mode,
      dto.partId,
      linkedAssignment,
    );

    // Compute attemptOrdinal & resolve optional wrong-only retry locked answers (isolated by scope & version)
    const priorScopedAttempts = await this.resolvePriorScopedAttempts(
      student._id,
      test._id,
      dto.mode,
      dto.mode === ExamMode.PART ? dto.partId ?? null : null,
      linkedStudentAssignment?._id ?? null,
    );
    const attemptOrdinal =
      Math.max(priorScopedAttempts.length, linkedStudentAssignment?.attemptsCount ?? 0) + 1;

    const lockedCorrectQuestionIds: string[] = [];
    const initialSavedAnswers = new Map<string, unknown>();
    let retryFromAttemptId: string | null = null;

    const listeningRetry =
      test.skill === ExamSkill.LISTENING &&
      priorScopedAttempts.length > 0 &&
      priorScopedAttempts[0].exerciseVersion === test.version;
    if (dto.retryWrongOnly || listeningRetry) {
      const latestPrior = priorScopedAttempts[0];
      let priorFailed = false;
      if (latestPrior) {
        if (typeof latestPrior.passed === 'boolean') {
          priorFailed = latestPrior.passed === false;
        } else {
          const priorCorrect = this.countAttemptCorrectAnswers(latestPrior, questionMap);
          const passThreshold =
            linkedAssignment?.targetScorePercent ??
            test.passScore ??
            getRuntimeAcademicSettings().passScorePercent;
          const totalQ = Math.max(1, scopeQuestionIds.length);
          priorFailed = (priorCorrect / totalQ) * 100 < passThreshold;
        }
      }
      if (latestPrior && priorFailed && latestPrior.exerciseVersion === test.version) {
        const priorMap =
          latestPrior.savedAnswers instanceof Map
            ? latestPrior.savedAnswers
            : new Map(Object.entries(latestPrior.savedAnswers || {}));
        for (const qNum of scopeQuestionIds) {
          const q = questionMap.get(qNum);
          if (!q) continue;
          const val = priorMap.get(qNum);
          const gradeRes = gradeQuestion(q.type || q.groupType, val, q.grading, q.points ?? 1);
          if (gradeRes.isCorrect) {
            lockedCorrectQuestionIds.push(qNum);
            initialSavedAnswers.set(qNum, Array.isArray(val) ? [...val] : val);
          }
        }
        if (lockedCorrectQuestionIds.length > 0) {
          retryFromAttemptId = extractObjectId(latestPrior._id);
        }
      }
    }

    // Calculate duration (0 = unlimited / untimed quiz)
    const allowUntimedToggle = Boolean(
      dto.untimed && (!linkedAssignment ||
        (test.skill !== ExamSkill.LISTENING && !linkedAssignment.strictExamMode)),
    );
    const configuredDuration = this.resolveConfiguredDurationSeconds(
      test,
      dto.mode,
      dto.partId,
      linkedAssignment,
    );
    let durationSeconds = 3600;
    if (listeningRetry && !allowUntimedToggle) {
      // Replay can take longer than the recording. The assignment deadline still applies.
      durationSeconds = test.retryDurationSeconds ?? 0;
    } else if (allowUntimedToggle) {
      durationSeconds = 0;
    } else if (configuredDuration !== undefined) {
      durationSeconds = configuredDuration;
    } else if (dto.mode === ExamMode.PART) {
      durationSeconds =
        test.skill === ExamSkill.READING
          ? 1200
          : test.skill === ExamSkill.LISTENING
            ? 600
            : 900;
    } else {
      durationSeconds =
        test.skill === ExamSkill.READING
          ? 3600
          : test.skill === ExamSkill.LISTENING
            ? 1800
            : 900;
    }

    const startedAt = new Date();
    const effectiveDeadline = linkedStudentAssignment?.effectiveDeadlineAt || linkedAssignment?.deadlineAt;
    const expiresAt = this.expiry(
      startedAt,
      durationSeconds,
      isLateAttempt || allowUntimedToggle
        ? undefined
        : effectiveDeadline,
    );

    const attempt = new this.examAttemptModel({
      studentId: student._id,
      testId: test._id,
      exerciseVersion: test.version,
      assignmentId: linkedAssignment?._id,
      studentAssignmentId: linkedStudentAssignment?._id,
      skill: test.skill,
      mode: dto.mode,
      partId: dto.mode === ExamMode.PART ? dto.partId : null,
      status: AttemptStatus.IN_PROGRESS,
      startedAt,
      expiresAt,
      durationSeconds,
      answersRevision: 0,
      scopeQuestionIds,
      lockedCorrectQuestionIds,
      retryFromAttemptId,
      attemptOrdinal,
      isLateAttempt,
      savedAnswers: initialSavedAnswers,
      idempotencyKey: dto.idempotencyKey,
    });

    try {
      const saved = await attempt.save();
      return this.formatAttemptResponse(saved, test, linkedAssignment);
    } catch (err: any) {
      if (err?.code === 11000) {
        if (dto.idempotencyKey) {
          const existingByKey = await this.examAttemptModel
            .findOne({ idempotencyKey: dto.idempotencyKey, studentId: student._id })
            .exec();
          if (existingByKey) {
            return this.formatAttemptResponse(existingByKey, test, linkedAssignment);
          }
          const isKeyCollision =
            Boolean(err?.keyPattern?.idempotencyKey) ||
            String(err?.message || '').includes('idempotencyKey');
          if (isKeyCollision) {
            throw new ConflictException('Idempotency key conflict');
          }
        }
        const duplicateActive = await this.examAttemptModel.findOne(activeFilter).exec();
        if (duplicateActive && (linkedStudentAssignment
          ? matchesHomework(duplicateActive)
          : !duplicateActive.studentAssignmentId && !duplicateActive.mockExamSessionId)) {
          return this.formatAttemptResponse(duplicateActive, test, linkedAssignment);
        }
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          code: 'ATTEMPT_ALREADY_IN_PROGRESS',
          message: 'An active exam attempt is already in progress. Please resume or submit it.',
        });
      }
      throw err;
    }
  }

  private blankPlacementExpired() {
    return new BadRequestException({
      code: 'PLACEMENT_BLANK_EXPIRED',
      message: 'Phần thi đã hết giờ và chưa có câu trả lời. Vào Luyện tập để làm lại phần này.',
    });
  }

  private async assertMockEnrollment(attempt: ExamAttemptDocument) {
    if (!attempt.mockExamSessionId || attempt.status !== AttemptStatus.IN_PROGRESS) return;
    const exam = await this.resolveLinkedMockSession(attempt);
    if (!exam) throw new NotFoundException('Mock exam session not found');
    if (!exam.courseId) return;
    const enrollment = await this.enrollmentModel?.findOne({
      courseId: exam.courseId,
      studentId: attempt.studentId,
      status: EnrollmentStatus.ACTIVE,
    }).exec();
    if (enrollment?.status !== EnrollmentStatus.ACTIVE) {
      throw new ForbiddenException('Bạn không còn tham gia lớp học này.');
    }
  }

  private async checkExpiredPlacement(attempt: ExamAttemptDocument) {
    if (attempt.status === AttemptStatus.EXPIRED && attempt.mockExamSessionId &&
        !hasPlacementAnswer(attempt) &&
        (await this.resolveLinkedMockSession(attempt))?.milestoneType === MockExamMilestoneType.PLACEMENT) {
      throw this.blankPlacementExpired();
    }
  }

  async getAttempt(attemptId: string, actor: UserDocument) {
    if (!Types.ObjectId.isValid(attemptId)) {
      throw new NotFoundException('Exam attempt not found');
    }
    const attempt = await this.examAttemptModel.findById(attemptId).exec();
    if (!attempt) {
      throw new NotFoundException('Exam attempt not found');
    }

    const [test, linkedAsn] = await Promise.all([
      this.examTestModel.findById(attempt.testId).exec(),
      this.resolveLinkedAssignment(attempt),
    ]);
    await this.assertActorCanAccessAttempt(
      attempt,
      test,
      actor,
      'You cannot access another student’s attempt',
    );

    if (extractObjectId(actor._id) === extractObjectId(attempt.studentId)) {
      await this.assertMockEnrollment(attempt);
    }
    await this.checkExpiredPlacement(attempt);
    await this.restoreUntimedWindow(attempt, test);
    return this.formatAttemptResponse(attempt, test, linkedAsn);
  }

  async saveAnswers(attemptId: string, dto: SaveAnswersDto, actor: UserDocument) {
    if (!Types.ObjectId.isValid(attemptId)) {
      throw new NotFoundException('Exam attempt not found');
    }
    const attempt = await this.examAttemptModel.findById(attemptId).exec();
    if (!attempt) {
      throw new NotFoundException('Exam attempt not found');
    }

    if (extractObjectId(attempt.studentId) !== extractObjectId(actor._id)) {
      throw new ForbiddenException('You cannot modify another student’s attempt');
    }
    await this.assertMockEnrollment(attempt);

    if (attempt.status !== AttemptStatus.IN_PROGRESS) {
      throw new ConflictException({
        statusCode: 409,
        error: 'Conflict',
        code: 'ATTEMPT_ALREADY_SUBMITTED',
        message: 'This attempt is no longer in progress',
      });
    }

    const now = new Date();

    await this.restoreUntimedWindow(attempt);
    // Check expiry: auto-submit and grade existing savedAnswers so student work is never dropped
    if (await this.isExpired(attempt, now)) {
      const test = await this.examTestModel.findById(attempt.testId).exec();
      if (test) {
        await this.finalizeAttemptSubmission({
          attempt,
          test,
          trigger: 'LATE_SAVE',
          expectedStatus: AttemptStatus.IN_PROGRESS,
          finalStatus: AttemptStatus.AUTO_SUBMITTED,
          now,
        });
      } else {
        await this.examAttemptModel
          .findOneAndUpdate(
            { _id: attempt._id, status: AttemptStatus.IN_PROGRESS },
            { $set: { status: AttemptStatus.AUTO_SUBMITTED, submittedAt: now, submissionTrigger: 'LATE_SAVE' } },
            { new: true },
          )
          .exec();
      }
      throw new BadRequestException({
        statusCode: 400,
        error: 'Bad Request',
        code: 'ATTEMPT_EXPIRED',
        message: 'Exam time has expired',
      });
    }

    // Optimistic concurrency check
    if (dto.baseRevision !== attempt.answersRevision) {
      throw new ConflictException({
        statusCode: 409,
        error: 'Conflict',
        code: 'ANSWERS_REVISION_CONFLICT',
        message: 'Answers revision conflict. Please refetch and merge.',
        currentRevision: attempt.answersRevision,
      });
    }

    // Merge answers into a fresh Map copy (only accept question numbers in scope and not locked from prior retry)
    const validScope = new Set(attempt.scopeQuestionIds || []);
    const lockedSet = new Set(attempt.lockedCorrectQuestionIds || []);
    const currentMap =
      attempt.savedAnswers instanceof Map
        ? new Map(attempt.savedAnswers)
        : new Map(Object.entries(attempt.savedAnswers || {}));

    const answersList: { questionId: string; value: any }[] = Array.isArray(dto.answers)
      ? dto.answers
      : Object.entries(dto.answers || {}).map(([questionId, value]) => ({ questionId, value }));

    for (const ans of answersList) {
      const qKey = ans?.questionId?.toString();
      if (qKey && validScope.has(qKey) && !lockedSet.has(qKey)) {
        currentMap.set(qKey, ans.value);
      }
    }

    const updateSet: Record<string, any> = {
      savedAnswers: currentMap,
      lastSavedAt: now,
    };
    if (Array.isArray(dto.flaggedQuestionIds)) {
      updateSet.flaggedQuestionIds = dto.flaggedQuestionIds;
    }

    const updated = await this.examAttemptModel
      .findOneAndUpdate(
        {
          _id: attempt._id,
          status: AttemptStatus.IN_PROGRESS,
          answersRevision: dto.baseRevision,
          ...(attempt.expiresAt ? { expiresAt: { $gt: now } } : {}),
        },
        {
          $set: updateSet,
          $inc: { answersRevision: 1 },
        },
        { new: true },
      )
      .exec();

    if (!updated) {
      const latest = await this.examAttemptModel.findById(attemptId).exec();
      if (latest && latest.status !== AttemptStatus.IN_PROGRESS) {
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          code: 'ATTEMPT_ALREADY_SUBMITTED',
          message: 'This attempt is no longer in progress',
        });
      }
      throw new ConflictException({
        statusCode: 409,
        error: 'Conflict',
        code: 'ANSWERS_REVISION_CONFLICT',
        message: 'Answers revision conflict. Please refetch and merge.',
        currentRevision: latest?.answersRevision ?? attempt.answersRevision,
      });
    }

    const savedMap =
      updated.savedAnswers instanceof Map
        ? updated.savedAnswers
        : new Map(Object.entries(updated.savedAnswers || {}));

    const remainingSeconds = updated.expiresAt
      ? Math.max(0, Math.ceil((new Date(updated.expiresAt).getTime() - Date.now()) / 1000))
      : 0;
    const answeredCount = Array.from(savedMap.values()).filter((v) =>
      Array.isArray(v) ? v.length > 0 : String(v ?? '').trim().length > 0,
    ).length;

    return {
      attemptId: extractObjectId(updated._id),
      answersRevision: updated.answersRevision,
      revision: updated.answersRevision,
      savedQuestionIds: Array.from(savedMap.keys()),
      lastSavedAt: updated.lastSavedAt,
      savedAt: updated.lastSavedAt ? updated.lastSavedAt.toISOString() : now.toISOString(),
      serverTime: new Date().toISOString(),
      remainingSeconds,
      answeredCount,
    };
  }

  private async finalizeAttemptSubmission(options: {
    trigger: NonNullable<ExamAttempt['submissionTrigger']>;
    attempt: ExamAttemptDocument;
    test: ExamTestDocument;
    expectedStatus: AttemptStatus;
    finalStatus: AttemptStatus;
    mergeAnswers?: any;
    mergeFlaggedQuestionIds?: string[];
    now?: Date;
  }) {
    const {
      attempt,
      test,
      expectedStatus,
      finalStatus,
      mergeAnswers,
      mergeFlaggedQuestionIds,
      now = new Date(),
    } = options;

    const scopeIds = attempt.scopeQuestionIds || [];
    const validScope = new Set(scopeIds);
    const lockedSet = new Set(attempt.lockedCorrectQuestionIds || []);
    const workingAnswers =
      attempt.savedAnswers instanceof Map
        ? new Map(attempt.savedAnswers)
        : new Map(Object.entries(attempt.savedAnswers || {}));

    if (mergeAnswers) {
      const answersList = Array.isArray(mergeAnswers)
        ? mergeAnswers
        : Object.entries(mergeAnswers || {}).map(([questionId, value]) => ({ questionId, value }));

      for (const ans of answersList) {
        if (ans && ans.questionId !== undefined) {
          const qKey = ans.questionId.toString();
          if ((validScope.size === 0 || validScope.has(qKey)) && !lockedSet.has(qKey)) {
            workingAnswers.set(qKey, ans.value);
          }
        }
      }
    }

    if (attempt.mockExamSessionId &&
        !hasPlacementAnswer({ scopeQuestionIds: scopeIds, savedAnswers: workingAnswers }) &&
        (await this.resolveLinkedMockSession(attempt))?.milestoneType === MockExamMilestoneType.PLACEMENT) {
      if (finalStatus === AttemptStatus.AUTO_SUBMITTED) {
        await this.examAttemptModel.findOneAndUpdate(
          { _id: attempt._id, status: expectedStatus, expiresAt: attempt.expiresAt,
            answersRevision: attempt.answersRevision, submittedAt: null },
          { $set: { status: AttemptStatus.EXPIRED } },
        ).exec();
        throw this.blankPlacementExpired();
      }
      throw new BadRequestException({
        code: 'PLACEMENT_BLANK',
        message: 'Bạn cần trả lời ít nhất một câu trước khi nộp phần thi đầu vào này.',
      });
    }

    const gradingTest = this.resolveVersionedTest(test, attempt.exerciseVersion);
    const linkedAsn = await this.resolveLinkedAssignment(attempt);

    // Collect questions in attempt scope (respecting assignment customQuestionGroups / selectedQuestionGroupIds)
    const { questionMap } = this.collectTargetQuestions(
      gradingTest,
      attempt.mode,
      attempt.partId ? extractObjectId(attempt.partId) : null,
      linkedAsn,
    );

    let earnedPoints = 0;
    let totalPoints = 0;
    let correctCount = 0;
    const questionCount = scopeIds.length;
    const gradedAnswers: any[] = [];

    for (const qNum of scopeIds) {
      const q = questionMap.get(qNum);
      const qPoints = q?.points ?? 1;
      totalPoints += qPoints;

      const studentVal = workingAnswers.get(qNum);
      const gradeRes = gradeQuestion(q?.type || q?.groupType, studentVal, q?.grading, qPoints);

      if (gradeRes.isCorrect) {
        correctCount++;
        earnedPoints += gradeRes.awardedPoints;
      }

      gradedAnswers.push({
        questionId: qNum,
        value:
          studentVal !== null && typeof studentVal === 'object'
            ? JSON.stringify(studentVal)
            : String(studentVal ?? ''),
        awardedPoints: gradeRes.awardedPoints,
        isCorrect: gradeRes.isCorrect,
      });
    }

    const rawScore = totalPoints > 0 ? (earnedPoints / totalPoints) * 100 : 0;
    const passScore =
      linkedAsn?.targetScorePercent ??
      gradingTest?.passScore ??
      test.passScore ??
      getRuntimeAcademicSettings().passScorePercent;
    const isPassed = rawScore >= passScore;
    const scorePercent = Math.round(rawScore * 100) / 100;

    const { updatedAttempt, submissionDoc, lostRace } = await this.runInTransaction<{
      updatedAttempt: ExamAttemptDocument | null;
      submissionDoc: SubmissionDocument | null;
      lostRace: boolean;
    }>(async (session) => {
      const attemptFilter: Record<string, any> = {
        _id: attempt._id,
        status: expectedStatus,
      };
      if (expectedStatus === AttemptStatus.IN_PROGRESS && attempt.answersRevision != null) {
        attemptFilter.answersRevision = attempt.answersRevision;
      }
      if (finalStatus === AttemptStatus.SUBMITTED && attempt.expiresAt) {
        attemptFilter.expiresAt = { $gt: now };
      }
      if (expectedStatus === AttemptStatus.IN_PROGRESS && finalStatus === AttemptStatus.AUTO_SUBMITTED && attempt.expiresAt) {
        attemptFilter.expiresAt = attempt.expiresAt;
      }
      if (expectedStatus === AttemptStatus.AUTO_SUBMITTED) {
        attemptFilter.$or = [{ submittedAt: null }, { submittedAt: { $exists: false } }];
      }

      const updateSet: Record<string, any> = {
        status: finalStatus,
        submissionTrigger: options.trigger,
        submittedAt: now,
        savedAnswers: workingAnswers,
        scorePercent,
        rawScorePercent: rawScore,
        passed: isPassed,
      };
      if (Array.isArray(mergeFlaggedQuestionIds)) {
        updateSet.flaggedQuestionIds = mergeFlaggedQuestionIds;
      }

      const updated = await this.execWithOptionalSession<ExamAttemptDocument | null>(
        this.examAttemptModel.findOneAndUpdate(
          attemptFilter,
          { $set: updateSet },
          session ? { new: true, session } : { new: true },
        ),
        session,
      );

      if (!updated) {
        return { updatedAttempt: null, submissionDoc: null, lostRace: true };
      }

      let createdSubmission: SubmissionDocument | null = null;
      if (attempt.studentAssignmentId) {
        const sa = await this.execWithOptionalSession<StudentAssignmentDocument | null>(
          this.studentAssignmentModel.findById(attempt.studentAssignmentId),
          session,
        );

        if (sa?.status === StudentAssignmentStatus.EXCUSED) {
          throw new ForbiddenException('You are not assigned to this homework');
        }
        if (sa) {
          const countQuery = this.submissionModel.countDocuments({
            studentAssignmentId: sa._id,
          });
          const existingCount = await this.execWithOptionalSession<number>(countQuery, session);

          createdSubmission = new this.submissionModel({
            studentAssignmentId: sa._id,
            assignmentId: attempt.assignmentId || sa.assignmentId,
            studentId: attempt.studentId,
            attemptNo: existingCount + 1,
            answers: gradedAnswers,
            scorePercent,
            rawScorePercent: rawScore,
            correctCount,
            totalQuestions: questionCount,
            isPassed,
            submittedAt: now,
            exerciseVersion: attempt.exerciseVersion,
            examAttemptId: attempt._id,
            mode: attempt.mode,
            partId: attempt.partId,
            scopeQuestionIds: attempt.scopeQuestionIds,
            earnedPoints,
            totalPoints,
          });

          await createdSubmission.save(session ? { session } : undefined);

          const isTargetAchieved = rawScore >= passScore;
          const nextTargetAchieved = Boolean(sa.isTargetAchieved) || isTargetAchieved;

          sa.lastSubmittedAt = now;
          sa.attemptsCount = (sa.attemptsCount || 0) + 1;
          sa.bestScore = Math.max(sa.bestScore || 0, rawScore);
          sa.isTargetAchieved = nextTargetAchieved;

          if (sa.status === StudentAssignmentStatus.PASSED || isPassed || nextTargetAchieved) {
            // A saved pre-deadline attempt can be auto-graded later by the worker.
            if (!sa.passedAt && sa.status !== StudentAssignmentStatus.OVERDUE &&
                attempt.startedAt >= sa.effectiveDeadlineAt && now > sa.effectiveDeadlineAt) {
              sa.latePassPending = true;
            }
            sa.status = StudentAssignmentStatus.PASSED;
            if (!sa.passedAt) sa.passedAt = now;
          } else if (sa.status !== StudentAssignmentStatus.OVERDUE) {
            sa.status = StudentAssignmentStatus.SUBMITTED;
          }

          await sa.save(session ? { session } : undefined);
        }
      }

      if (updated.mockExamSessionId) {
        await this.syncMockParticipationOnSubmit(updated, correctCount, questionCount, scorePercent, now, session);
      }
      return { updatedAttempt: updated, submissionDoc: createdSubmission, lostRace: false };
    });

    if (lostRace) {
      const latestAttempt = await this.examAttemptModel.findById(attempt._id).exec();
      if (!latestAttempt) {
        throw new NotFoundException('Exam attempt not found');
      }
      if (latestAttempt.status === AttemptStatus.IN_PROGRESS) {
        throw new ConflictException('Thời hạn làm bài đã thay đổi. Vui lòng tải lại bài.');
      }
      if (latestAttempt.status === AttemptStatus.EXPIRED) {
        throw new BadRequestException('Attempt has expired and cannot be submitted');
      }
      let existingSubmissionId: string | undefined;
      if (latestAttempt.studentAssignmentId && typeof this.submissionModel.findOne === 'function') {
        const subQuery = this.submissionModel.findOne({ examAttemptId: latestAttempt._id });
        const existingSub = await this.execWithOptionalSession<SubmissionDocument | null>(subQuery);
        if (existingSub) {
          existingSubmissionId = extractObjectId(existingSub._id);
        }
      }
      return this.buildResultPayload(latestAttempt, test, existingSubmissionId);
    }

    // Keep caller's local attempt reference in sync
    attempt.status = finalStatus;
    attempt.submissionTrigger = options.trigger;
    attempt.submittedAt = now;
    attempt.savedAnswers = workingAnswers;
    attempt.scorePercent = scorePercent;
    attempt.passed = isPassed;
    if (Array.isArray(mergeFlaggedQuestionIds)) {
      attempt.flaggedQuestionIds = mergeFlaggedQuestionIds;
    }

    return this.buildResultPayload(
      updatedAttempt || attempt,
      test,
      submissionDoc ? extractObjectId(submissionDoc._id) : undefined,
      {
        earnedPoints,
        totalPoints,
        scorePercent,
        correctCount,
        questionCount,
        isPassed,
        passScore,
        submittedAt: now,
      },
    );
  }

  expireAttempt(attemptId: string, actor: UserDocument) {
    return this.finishAttempt(attemptId, null, actor);
  }

  submitAttempt(attemptId: string, dto: SubmitAttemptDto, actor: UserDocument) {
    return this.finishAttempt(attemptId, dto, actor);
  }

  // The timer endpoint cannot supply answers or authorize an early submission.
  private async finishAttempt(attemptId: string, dto: SubmitAttemptDto | null, actor: UserDocument) {
    if (!Types.ObjectId.isValid(attemptId)) {
      throw new NotFoundException('Exam attempt not found');
    }
    const attempt = await this.examAttemptModel.findById(attemptId).exec();
    if (!attempt) {
      throw new NotFoundException('Exam attempt not found');
    }

    if (extractObjectId(attempt.studentId) !== extractObjectId(actor._id)) {
      throw new ForbiddenException('You cannot submit another student’s attempt');
    }
    await this.assertMockEnrollment(attempt);

    const test = await this.examTestModel.findById(attempt.testId).exec();
    if (!test) {
      throw new NotFoundException('Associated exam test not found');
    }

    if (attempt.status === AttemptStatus.EXPIRED) {
      await this.checkExpiredPlacement(attempt);
      throw new BadRequestException('Attempt has expired and cannot be submitted');
    }

    // Return idempotently ONLY if the submission was already finalized
    if (attempt.status === AttemptStatus.SUBMITTED || attempt.status === AttemptStatus.AUTO_SUBMITTED) {
      let existingSubmission: SubmissionDocument | null = null;
      if (attempt.studentAssignmentId && typeof this.submissionModel.findOne === 'function') {
        existingSubmission = await this.execWithOptionalSession<SubmissionDocument | null>(
          this.submissionModel.findOne({ examAttemptId: attempt._id }),
        );
      }
      const isFinalized =
        !attempt.studentAssignmentId ||
        Boolean(existingSubmission) ||
        attempt.submittedAt != null ||
        attempt.scorePercent !== undefined;

      if (isFinalized) {
        return this.buildResultPayload(
          attempt,
          test,
          existingSubmission ? extractObjectId(existingSubmission._id) : undefined,
        );
      }

      // Recover an unfinalized AUTO_SUBMITTED attempt without accepting late dto.answers
      return this.finalizeAttemptSubmission({
        attempt,
        test,
        trigger: 'RECOVERY',
        expectedStatus: AttemptStatus.AUTO_SUBMITTED,
        finalStatus: AttemptStatus.AUTO_SUBMITTED,
      });
    }

    const now = new Date();
    await this.restoreUntimedWindow(attempt, test);
    const isExpired = await this.isExpired(attempt, now);
    if (!isExpired && dto?.expectedRevision != null &&
        dto.expectedRevision !== (attempt.answersRevision ?? 0)) {
      throw new ConflictException({
        code: 'ANSWERS_REVISION_CONFLICT',
        message: 'Đáp án đã thay đổi ở tab khác. Hãy tải lại và kiểm tra trước khi nộp.',
        currentRevision: attempt.answersRevision ?? 0,
      });
    }
    if (!dto && !isExpired) {
      throw new ConflictException({
        code: 'ATTEMPT_STILL_ACTIVE',
        message: 'Bài làm vẫn còn thời gian. Hãy tiếp tục làm bài.',
      });
    }

    return this.finalizeAttemptSubmission({
      attempt,
      test,
      trigger: !dto ? 'TIMER' : isExpired ? 'LATE_SUBMIT' : 'MANUAL',
      expectedStatus: AttemptStatus.IN_PROGRESS,
      finalStatus: isExpired ? AttemptStatus.AUTO_SUBMITTED : AttemptStatus.SUBMITTED,
      mergeAnswers: isExpired ? undefined : dto?.answers,
      mergeFlaggedQuestionIds: isExpired ? undefined : dto?.flaggedQuestionIds,
      now,
    });
  }

  async getResult(attemptId: string, actor: UserDocument) {
    if (!Types.ObjectId.isValid(attemptId)) {
      throw new NotFoundException('Exam attempt not found');
    }
    const attempt = await this.examAttemptModel.findById(attemptId).exec();
    if (!attempt) {
      throw new NotFoundException('Exam attempt not found');
    }

    const test = await this.examTestModel.findById(attempt.testId).exec();
    const accessRole = await this.assertActorCanAccessAttempt(
      attempt,
      test,
      actor,
      'You cannot access another student’s result',
    );

    if (attempt.status === AttemptStatus.EXPIRED) {
      throw new BadRequestException('Attempt expired without a submission');
    }
    if (attempt.status === AttemptStatus.IN_PROGRESS) {
      throw new BadRequestException('Result is not available while attempt is in progress');
    }

    if (!test) {
      throw new NotFoundException('Associated exam test not found');
    }

    let existingSubmissionId: string | undefined;
    if (attempt.studentAssignmentId && typeof this.submissionModel.findOne === 'function') {
      const existingSub = await this.execWithOptionalSession<SubmissionDocument | null>(
        this.submissionModel.findOne({ examAttemptId: attempt._id }),
      );
      if (existingSub) {
        existingSubmissionId = extractObjectId(existingSub._id);
      }
    }

    return this.buildResultPayload(attempt, test, existingSubmissionId, undefined, accessRole);
  }

  async getReview(attemptId: string, actor: UserDocument) {
    if (!Types.ObjectId.isValid(attemptId)) {
      throw new NotFoundException('Exam attempt not found');
    }
    const attempt = await this.examAttemptModel.findById(attemptId).exec();
    if (!attempt) {
      throw new NotFoundException('Exam attempt not found');
    }

    const test = await this.examTestModel.findById(attempt.testId).exec();
    const accessRole = await this.assertActorCanAccessAttempt(
      attempt,
      test,
      actor,
      'You cannot access another student’s review',
    );

    if (!test) {
      throw new NotFoundException('Associated exam test not found');
    }

    if (attempt.status === AttemptStatus.EXPIRED) {
      throw new BadRequestException('Attempt expired without a submission');
    }
    // Prevent viewing review if attempt is still in progress
    if (accessRole === UserRole.STUDENT && attempt.status === AttemptStatus.IN_PROGRESS) {
      throw new ForbiddenException({
        statusCode: 403,
        error: 'Forbidden',
        code: 'ATTEMPT_IN_PROGRESS',
        message: 'Bạn cần nộp bài thi trước khi xem đáp án chi tiết.',
      });
    }

    // Grade and check answer review availability (universal answersUnlockAt fence for mock exams)
    const result = await this.buildResultPayload(attempt, test, undefined, undefined, accessRole);
    if (accessRole === UserRole.STUDENT && !result.answerReviewAvailable) {
      throw new ForbiddenException({
        statusCode: 403,
        error: 'Forbidden',
        code: 'ANSWER_LOCKED',
        message:
          result.answerReviewLockedReason ||
          'Bạn cần đạt điểm chuẩn của bài thi để mở khóa đáp án chi tiết và transcript.',
      });
    }

    // Assemble review questions scoped strictly to attempt mode/partId & linked assignment
    const versionedTest = this.resolveVersionedTest(test, attempt.exerciseVersion);
    const linkedAsn = await this.resolveLinkedAssignment(attempt);
    const { questionMap, partOrdinalMap, playableParts } = this.collectTargetQuestions(
      versionedTest,
      attempt.mode,
      attempt.partId ? extractObjectId(attempt.partId) : null,
      linkedAsn,
    );

    const studentAnswers = attempt.savedAnswers instanceof Map
      ? attempt.savedAnswers
      : new Map(Object.entries(attempt.savedAnswers || {}));

    const reviewQuestions = attempt.scopeQuestionIds.map((qNum) => {
      const q = questionMap.get(qNum);
      const studentVal = studentAnswers.get(qNum);
      const gradeRes = gradeQuestion(q?.type, studentVal, q?.grading, q?.points ?? 1);
      const resolvedNum = q?.number ?? parseInt(qNum, 10);
      const acceptedAnswers = q?.grading?.acceptedKeys || [];

      return {
        questionId: qNum,
        number: resolvedNum,
        questionNumber: resolvedNum,
        prompt: q?.prompt,
        type: q?.type,
        questionType: q?.type,
        options: q?.options,
        ...(q?.blankLabel ? { blankLabel: q.blankLabel } : {}),
        ...(q?.referenceParagraph ? { referenceParagraph: q.referenceParagraph } : {}),
        partId: q?.partId,
        partNumber: partOrdinalMap.get(q?.partId) ?? 1,
        studentAnswer: studentVal ?? null,
        correctAnswer: acceptedAnswers,
        acceptedAnswers,
        explanation:
          q?.explanation ||
          (attempt.skill === ExamSkill.VOCABULARY || attempt.skill === ExamSkill.GRAMMAR
            ? undefined
            : 'Đáp án chính xác theo quy chuẩn chấm điểm IELTS.'),
        isCorrect: gradeRes.isCorrect,
        points: q?.points ?? 1,
        awardedPoints: gradeRes.awardedPoints,
      };
    });

    return {
      attemptId: extractObjectId(attempt._id),
      testId: extractObjectId(test._id),
      testTitle: test.title,
      skill: attempt.skill,
      mode: attempt.mode,
      partId: attempt.partId,
      scorePercent: result.scorePercent,
      passed: result.passed,
      answerReviewAvailable: true,
      questions: reviewQuestions,
      items: reviewQuestions,
      parts: playableParts.map((p: any) => ({
        id: extractObjectId(p._id),
        partNumber: p.ordinal,
        title: p.title,
        passageTitle: p.title,
        passageHtml: p.contentHtml || '',
        transcript: p.transcript || undefined,
        audioAsset: (p.audioAssetId || p.audioPlaybackUrl) ? {
          assetId: p.audioAssetId ? extractObjectId(p.audioAssetId) : `audio-${p.ordinal}`,
          playbackUrl: p.audioPlaybackUrl || undefined,
          durationSeconds: p.durationSeconds,
          mimeType: 'audio/wav',
        } : undefined,
      })),
    };
  }

  private isBlankAttemptAnswer(val: unknown): boolean {
    if (val === null || val === undefined) return true;
    if (Array.isArray(val)) {
      return !val.some((item) => String(item ?? '').trim().length > 0);
    }
    return String(val).trim().length === 0;
  }

  private countAttemptCorrectAnswers(
    targetAttempt: any,
    questionMap: Map<string, any>,
  ): number {
    const ansMap =
      targetAttempt?.savedAnswers instanceof Map
        ? targetAttempt.savedAnswers
        : new Map(Object.entries(targetAttempt?.savedAnswers || {}));
    let count = 0;
    for (const qNum of targetAttempt?.scopeQuestionIds || []) {
      const q = questionMap.get(qNum);
      if (!q) continue;
      const val = ansMap.get(qNum);
      const gradeRes = gradeQuestion(
        q.type || q.groupType,
        val,
        q.grading,
        q.points ?? 1,
      );
      if (gradeRes.isCorrect) {
        count++;
      }
    }
    return count;
  }

  private async resolveAttemptHistoryStats(
    attempt: ExamAttemptDocument,
    questionMap: Map<string, any>,
  ): Promise<{ attemptNumber: number; previousCorrectCount: number | null }> {
    if (typeof this.examAttemptModel?.find !== 'function') {
      return { attemptNumber: 1, previousCorrectCount: null };
    }

    const historyFilter: Record<string, any> = {
      studentId: attempt.studentId,
      status: { $in: [AttemptStatus.SUBMITTED, AttemptStatus.AUTO_SUBMITTED] },
      ...(attempt.studentAssignmentId
        ? { studentAssignmentId: attempt.studentAssignmentId }
        : {
          studentAssignmentId: null,
          testId: attempt.testId,
          mode: attempt.mode,
          partId: attempt.mode === ExamMode.PART ? attempt.partId : null,
        }),
    };

    const rawQuery = this.examAttemptModel.find(historyFilter);
    if (!rawQuery) {
      return { attemptNumber: 1, previousCorrectCount: null };
    }
    const sortedQuery =
      typeof rawQuery.sort === 'function'
        ? rawQuery.sort({ submittedAt: 1, startedAt: 1, _id: 1 })
        : rawQuery;
    const rawDocs = await (typeof sortedQuery?.exec === 'function'
      ? sortedQuery.exec()
      : sortedQuery);
    if (!Array.isArray(rawDocs) || rawDocs.length === 0) {
      return { attemptNumber: 1, previousCorrectCount: null };
    }

    const scopedDocs = attempt.studentAssignmentId
      ? rawDocs
      : rawDocs.filter((doc) => !doc?.studentAssignmentId);
    if (scopedDocs.length === 0) {
      return { attemptNumber: 1, previousCorrectCount: null };
    }

    const ordered = [...scopedDocs].sort((a, b) => {
      const aTime = new Date(a?.submittedAt || a?.startedAt || 0).getTime();
      const bTime = new Date(b?.submittedAt || b?.startedAt || 0).getTime();
      if (aTime !== bTime) return aTime - bTime;
      return extractObjectId(a?._id).localeCompare(extractObjectId(b?._id));
    });

    const currentId = extractObjectId(attempt._id);
    const idx = ordered.findIndex((doc) => extractObjectId(doc?._id) === currentId);
    const attemptNumber = idx >= 0 ? idx + 1 : ordered.length + 1;
    const prevDoc =
      idx > 0
        ? ordered[idx - 1]
        : idx < 0
          ? ordered[ordered.length - 1]
          : null;

    return {
      attemptNumber,
      previousCorrectCount: prevDoc
        ? this.countAttemptCorrectAnswers(prevDoc, questionMap)
        : null,
    };
  }

  private async buildResultPayload(
    attempt: ExamAttemptDocument,
    test: ExamTestDocument,
    submissionId?: string,
    preCalculated?: any,
    actorRole: UserRole = UserRole.STUDENT,
  ) {
    let earnedPoints = preCalculated?.earnedPoints;
    let totalPoints = preCalculated?.totalPoints;
    let correctCount = preCalculated?.correctCount;
    let isPassed = preCalculated?.isPassed;
    let scorePercent = preCalculated?.scorePercent;
    let passScore = preCalculated?.passScore;
    let linkedSa: StudentAssignmentDocument | null = null;
    if (
      attempt.studentAssignmentId &&
      typeof this.studentAssignmentModel?.findById === 'function'
    ) {
      linkedSa = await this.execWithOptionalSession<StudentAssignmentDocument | null>(
        this.studentAssignmentModel.findById(attempt.studentAssignmentId),
      );
    }
    let linkedAsn: AssignmentDocument | null = null;
    if (attempt.assignmentId && typeof this.assignmentModel?.findById === 'function') {
      linkedAsn = await this.execWithOptionalSession<AssignmentDocument | null>(
        this.assignmentModel.findById(attempt.assignmentId),
      );
    } else if (linkedSa?.assignmentId && typeof this.assignmentModel?.findById === 'function') {
      linkedAsn = await this.execWithOptionalSession<AssignmentDocument | null>(
        this.assignmentModel.findById(linkedSa.assignmentId),
      );
    }
    const versionedTest = this.resolveVersionedTest(test, attempt.exerciseVersion);
    if (passScore === undefined) {
      passScore =
        linkedAsn?.targetScorePercent ??
        versionedTest?.passScore ??
        test.passScore ??
        getRuntimeAcademicSettings().passScorePercent;
    }

    const { questionMap, partOrdinalMap, playableParts } = this.collectTargetQuestions(
      versionedTest,
      attempt.mode,
      attempt.partId ? extractObjectId(attempt.partId) : null,
      linkedAsn,
    );

    if (earnedPoints === undefined) {
      const studentAnswers = attempt.savedAnswers instanceof Map
        ? attempt.savedAnswers
        : new Map(Object.entries(attempt.savedAnswers || {}));

      earnedPoints = 0;
      totalPoints = 0;
      correctCount = 0;

      for (const qNum of attempt.scopeQuestionIds || []) {
        const q = questionMap.get(qNum);
        const qPoints = q?.points ?? 1;
        totalPoints += qPoints;

        const val = studentAnswers.get(qNum);
        const gradeRes = gradeQuestion(q?.type, val, q?.grading, qPoints);
        if (gradeRes.isCorrect) {
          correctCount++;
          earnedPoints += gradeRes.awardedPoints;
        }
      }

      const rawScore = totalPoints > 0 ? (earnedPoints / totalPoints) * 100 : 0;
      isPassed = attempt.passed ?? rawScore >= passScore;
      scorePercent = attempt.scorePercent ?? Math.round(rawScore * 100) / 100;
    }

    // Universal answersUnlockAt fence for MockExamSession-linked attempts (Review Focus #5)
    const mockSession = await this.resolveLinkedMockSession(attempt);
    const mockExamSessionId = mockSession
      ? extractObjectId(mockSession._id)
      : attempt.mockExamSessionId
        ? extractObjectId(attempt.mockExamSessionId)
        : null;
    const mockAnswersUnlockAtDate = mockSession?.answersUnlockAt
      ? new Date(mockSession.answersUnlockAt)
      : null;
    const isMockBeforeUnlock = Boolean(
      mockSession &&
        mockAnswersUnlockAtDate &&
        Date.now() < mockAnswersUnlockAtDate.getTime(),
    );

    let answerReviewAvailable: boolean;
    let answerReviewLockedReason: string | null = null;
    if (actorRole !== UserRole.STUDENT) {
      answerReviewAvailable = true;
    } else if (mockSession) {
      // For mock exams, ONLY answersUnlockAt governs answer visibility (ignores passed/band!)
      answerReviewAvailable = !isMockBeforeUnlock;
      if (!answerReviewAvailable && mockAnswersUnlockAtDate) {
        answerReviewLockedReason = `Đáp án và giải thích của kỳ thi thử sẽ mở khóa vào lúc ${formatVnDateTime(mockAnswersUnlockAtDate)}.`;
      }
    } else {
      answerReviewAvailable = Boolean(isPassed);
      if (!answerReviewAvailable) {
        answerReviewLockedReason =
          'Bạn cần đạt điểm chuẩn của bài thi để mở khóa đáp án chi tiết và transcript.';
      }
    }

    // Translation unlock rules
    let unlockedPassageIds: string[] = [];
    const isReading = attempt.skill === ExamSkill.READING;
    const translationEligible =
      isReading && test.translationEnabled !== false &&
      (mockSession ? !isMockBeforeUnlock && Boolean(isPassed) : Boolean(isPassed));

    if (translationEligible) {
      if (attempt.mode === ExamMode.PART && attempt.partId) {
        unlockedPassageIds = [attempt.partId];
      } else if (attempt.mode === ExamMode.FULL) {
        unlockedPassageIds = (test.parts || []).map((p: any) => extractObjectId((p as any)._id));
      }
    }

    // Compute partBreakdown and questionTypeBreakdown
    const partStatsMap = new Map<
      string,
      {
        partId: string;
        partNumber: number;
        title: string;
        correctCount: number;
        totalCount: number;
        qMin: number;
        qMax: number;
      }
    >();
    const typeStatsMap = new Map<string, { correctCount: number; totalCount: number }>();

    for (const part of playableParts) {
      const partId = extractObjectId((part as any)._id);
      partStatsMap.set(partId, {
        partId,
        partNumber: part.ordinal || 1,
        title: part.title,
        correctCount: 0,
        totalCount: 0,
        qMin: Number.POSITIVE_INFINITY,
        qMax: 0,
      });
    }

    const studentAnswersMap = attempt.savedAnswers instanceof Map
      ? attempt.savedAnswers
      : new Map(Object.entries(attempt.savedAnswers || {}));

    for (const part of playableParts) {
      const partId = extractObjectId((part as any)._id);
      const partEntry = partStatsMap.get(partId);
      for (const group of part.questionGroups || []) {
        for (const q of group.questions || []) {
          const qNum = q.number.toString();
          if (attempt.scopeQuestionIds.includes(qNum)) {
            const qType = q.type || group.type || ExamQuestionType.MULTIPLE_CHOICE_SINGLE;
            if (!typeStatsMap.has(qType)) {
              typeStatsMap.set(qType, { correctCount: 0, totalCount: 0 });
            }
            const typeEntry = typeStatsMap.get(qType)!;
            typeEntry.totalCount++;
            if (partEntry) {
              partEntry.totalCount++;
              const numericNo = Number(q.number);
              if (Number.isFinite(numericNo)) {
                if (numericNo < partEntry.qMin) partEntry.qMin = numericNo;
                if (numericNo > partEntry.qMax) partEntry.qMax = numericNo;
              }
            }

            const val = studentAnswersMap.get(qNum);
            const gradeRes = gradeQuestion(qType, val, q.grading, q.points ?? 1);
            if (gradeRes.isCorrect) {
              typeEntry.correctCount++;
              if (partEntry) partEntry.correctCount++;
            }
          }
        }
      }
    }

    const allPartStats = Array.from(partStatsMap.values());
    const nonEmptyPartStats = allPartStats.filter((p) => p.totalCount > 0);
    const activePartStats =
      nonEmptyPartStats.length > 0 ? nonEmptyPartStats : allPartStats;

    const partBreakdown = activePartStats.map((p) => ({
      partId: p.partId,
      partNumber: p.partNumber,
      title: p.title,
      correctCount: p.correctCount,
      totalCount: p.totalCount,
      percentage: p.totalCount > 0 ? Math.round((p.correctCount / p.totalCount) * 100) : 0,
      questionNumberRange:
        p.qMin <= p.qMax && Number.isFinite(p.qMin)
          ? { start: p.qMin, end: p.qMax }
          : { start: 1, end: Math.max(1, p.totalCount) },
    }));

    const questionCells = (attempt.scopeQuestionIds || []).map((qNum, idx) => {
      const q = questionMap.get(qNum);
      const parsedNum = Number.parseInt(qNum, 10);
      const resolvedNum =
        typeof q?.number === 'number' && Number.isFinite(q.number)
          ? q.number
          : Number.isFinite(parsedNum)
            ? parsedNum
            : idx + 1;
      const qType = q?.type || q?.groupType || ExamQuestionType.MULTIPLE_CHOICE_SINGLE;
      const val = studentAnswersMap.get(qNum);
      const gradeRes = gradeQuestion(qType, val, q?.grading, q?.points ?? 1);
      const status: 'correct' | 'wrong' | 'blank' = gradeRes.isCorrect
        ? 'correct'
        : this.isBlankAttemptAnswer(val)
          ? 'blank'
          : 'wrong';
      const resolvedPartId =
        q?.partId || (attempt.partId ? extractObjectId(attempt.partId) : '');
      return {
        questionId: qNum,
        questionNumber: resolvedNum,
        partId: resolvedPartId,
        partNumber: (resolvedPartId ? partOrdinalMap.get(resolvedPartId) : undefined) ?? 1,
        questionType: qType,
        status,
      };
    });

    const { attemptNumber, previousCorrectCount } = await this.resolveAttemptHistoryStats(
      attempt,
      questionMap,
    );

    let assignmentInfo: {
      assignmentId: string;
      studentAssignmentId: string;
      effectiveDeadlineAt: string | null;
      allowRetake: boolean;
      maxAttempts: number | null;
      attemptsCount: number;
      canRetake: boolean;
    } | null = null;

    if (attempt.studentAssignmentId && linkedAsn) {
      const nowMs = Date.now();
      const rawDeadline = linkedSa?.effectiveDeadlineAt ?? linkedAsn.deadlineAt ?? null;
      const effectiveDeadlineAt = rawDeadline ? new Date(rawDeadline).toISOString() : null;
      const allowRetake = Boolean(linkedAsn.allowRetake);
      const maxAttempts =
        typeof linkedAsn.maxAttempts === 'number' &&
          Number.isFinite(linkedAsn.maxAttempts) &&
          linkedAsn.maxAttempts >= 1
          ? Math.floor(linkedAsn.maxAttempts)
          : null;
      const attemptsCount =
        typeof linkedSa?.attemptsCount === 'number'
          ? linkedSa.attemptsCount
          : attemptNumber;
      const isOpenStatus = OPENABLE_STATUSES.includes(
        String(linkedAsn.status || '').toLowerCase() as AssignmentStatus,
      );
      const isOpened = !isBeforeOpening(linkedAsn, nowMs);
      const notBlockedSa =
        linkedSa?.status !== StudentAssignmentStatus.EXCUSED &&
        linkedSa?.status !== StudentAssignmentStatus.COMPLETED;
      const hasQuota =
        allowRetake && (maxAttempts === null || attemptsCount < maxAttempts);

      assignmentInfo = {
        assignmentId: extractObjectId(linkedAsn._id),
        studentAssignmentId: extractObjectId(attempt.studentAssignmentId),
        effectiveDeadlineAt,
        allowRetake,
        maxAttempts,
        attemptsCount,
        canRetake: Boolean(
          isOpenStatus && isOpened && notBlockedSa && hasQuota,
        ),
      };
    }

    const questionTypeBreakdown = Array.from(typeStatsMap.entries()).map(([qType, stats]) => ({
      questionType: qType,
      label: qType,
      correctCount: stats.correctCount,
      totalCount: stats.totalCount,
    }));

    const ieltsBandEstimate = estimateBandFromPercent(scorePercent);

    const attemptId = extractObjectId(attempt._id);
    const testId = extractObjectId(test._id);

    const submittedAtDate = attempt.submittedAt || new Date();
    const startedAtDate = attempt.startedAt || new Date();
    const finishedAtMs = attempt.expiresAt
      ? Math.min(submittedAtDate.getTime(), new Date(attempt.expiresAt).getTime())
      : submittedAtDate.getTime();
    const timeSpentSeconds = Math.max(
      0,
      Math.round((finishedAtMs - startedAtDate.getTime()) / 1000),
    );

    return {
      attemptId,
      id: attemptId,
      testId,
      testTitle: versionedTest?.title || test.title || 'IELTS Exam Test',
      submissionId: submissionId || null,
      studentAssignmentId: attempt.studentAssignmentId ? extractObjectId(attempt.studentAssignmentId) : null,
      mockExamSessionId,
      mockAnswersUnlockAt: mockAnswersUnlockAtDate ? mockAnswersUnlockAtDate.toISOString() : null,
      strictExamMode: Boolean(linkedAsn?.strictExamMode),
      status: attempt.status === AttemptStatus.AUTO_SUBMITTED ? 'SUBMITTED' : attempt.status,
      submissionTrigger: attempt.submissionTrigger ?? null,
      skill: attempt.skill,
      mode: attempt.mode,
      partId: attempt.partId ? extractObjectId(attempt.partId) : null,
      earnedPoints,
      totalPoints,
      scorePercent,
      passScore,
      passThresholdPercent: passScore,
      passed: Boolean(isPassed),
      correctCount,
      questionCount: attempt.scopeQuestionIds.length,
      totalQuestions: attempt.scopeQuestionIds.length,
      ieltsBandEstimate,
      answerReviewAvailable,
      canViewAnswers: answerReviewAvailable,
      answerReviewLockedReason,
      translationEnabled: test.translationEnabled,
      translationEligible,
      translationEligibilityHint: translationEligible ? 'Đã mở khóa dịch bài đọc tiếng Việt' : null,
      translation: {
        available: translationEligible,
        unlockedPassageIds,
      },
      partBreakdown,
      questionTypeBreakdown,
      questionCells,
      attemptNumber,
      previousCorrectCount,
      assignmentInfo,
      timeSpentSeconds,
      submittedAt: submittedAtDate.toISOString(),
    };
  }

  async findAllForStudent(
    student: UserDocument,
    query: { testId?: string; status?: string; page?: number; limit?: number },
  ) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 10));

    const filter: Record<string, any> = {
      studentId: student._id,
    };
    if (query.testId && Types.ObjectId.isValid(query.testId)) {
      filter['testId'] = new Types.ObjectId(query.testId);
    }
    if (query.status) {
      filter['status'] = query.status;
    }

    const [docs, total] = await Promise.all([
      this.examAttemptModel
        .find(filter)
        .sort({ startedAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .populate('testId', 'title skill allowedModes parts')
        .exec(),
      this.examAttemptModel.countDocuments(filter).exec(),
    ]);

    const items = docs.map((att: any) => {
      const test = att.testId;
      const id = extractObjectId(att._id);
      return {
        id,
        attemptId: id,
        testId: test ? extractObjectId(test._id || test) : '',
        testTitle: test?.title || 'IELTS Exam Test',
        skill: att.skill,
        mode: att.mode,
        partId: att.partId ? extractObjectId(att.partId) : null,
        partTitle: null,
        status: att.status,
        mockExamSessionId: att.mockExamSessionId ? extractObjectId(att.mockExamSessionId) : null,
        scorePercent: att.scorePercent ?? null,
        passed: att.passed ?? null,
        startedAt: att.startedAt ? att.startedAt.toISOString() : null,
        submittedAt: att.submittedAt ? att.submittedAt.toISOString() : null,
        expiresAt: att.expiresAt ? att.expiresAt.toISOString() : null,
      };
    });

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
    };
  }

  private stripPartForStudent(part: any) {
    const partId = extractObjectId(part._id);
    let qMin = 999999;
    let qMax = 0;
    let totalPartQuestions = 0;

    const questionGroups = (part.questionGroups || []).map((g: any, gIdx: number) => {
      const gQuestions = (g.questions || []).map((q: any) => {
        const qNum = Number(q.number);
        if (qNum < qMin) qMin = qNum;
        if (qNum > qMax) qMax = qNum;
        totalPartQuestions++;
        const isMulti =
          String(q.type || g.type).toUpperCase().includes('MULTIPLE_CHOICE_MULTIPLE') ||
          String(q.type || g.type).toUpperCase() === 'MCQ_MULTI';
        const computedMaxSelections =
          q.maxSelections ??
          g.maxSelections ??
          (isMulti ? Math.max(2, q.grading?.acceptedKeys?.length || 2) : 1);
        return {
          id: q.number.toString(),
          groupId: extractObjectId(g._id || `grp-${gIdx}`),
          questionNumber: q.number,
          prompt: q.prompt,
          questionType: q.type || g.type,
          options: q.options || [],
          ...(q.blankLabel ? { blankLabel: q.blankLabel } : {}),
          maxSelections: computedMaxSelections,
          maxWords: q.grading?.maxWords || g.maxWords || undefined,
        };
      });

      return {
        id: extractObjectId(g._id || `grp-${gIdx}`),
        partId,
        groupNumber: g.order || gIdx + 1,
        title: g.title,
        instructionHtml: g.instruction || '',
        instruction: g.instruction || '',
        questionType: g.type,
        questionNumberStart: gQuestions.length > 0 ? gQuestions[0].questionNumber : 1,
        questionNumberEnd: gQuestions.length > 0 ? gQuestions[gQuestions.length - 1].questionNumber : 1,
        sharedOptions: g.sharedOptions || [],
        summaryTemplateHtml: g.summaryTemplateHtml || undefined,
        diagramImageUrl: g.diagramImageUrl,
        maxSelections: g.maxSelections,
        maxWords: g.maxWords,
        questions: gQuestions,
      };
    });

    if (qMin > qMax) {
      qMin = 1;
      qMax = Math.max(1, totalPartQuestions);
    }

    return {
      id: partId,
      partNumber: part.ordinal,
      ordinal: part.ordinal,
      partType: (part.type || 'PASSAGE').toUpperCase(),
      type: part.type,
      title: part.title,
      passageTitle: part.title,
      passageHtml: part.contentHtml || '',
      contentHtml: part.contentHtml || null,
      audioAsset: (part.audioAssetId || part.audioPlaybackUrl)
        ? {
          assetId: part.audioAssetId ? extractObjectId(part.audioAssetId) : `audio-part-${part.ordinal}`,
          playbackUrl: part.audioPlaybackUrl || undefined,
          durationSeconds: part.durationSeconds || undefined,
          allowPause: part.audioAllowPause ?? true,
          allowSeek: part.audioAllowSeek ?? true,
          maxPlayCount: part.audioMaxPlayCount ?? null,
          mimeType: 'audio/wav',
        }
        : undefined,
      audio: (part.audioAssetId || part.audioPlaybackUrl)
        ? {
          assetId: part.audioAssetId ? extractObjectId(part.audioAssetId) : `audio-part-${part.ordinal}`,
          playbackUrl: part.audioPlaybackUrl,
        }
        : null,
      durationSeconds: part.durationSeconds || undefined,
      questionCount: totalPartQuestions,
      questionNumberRange: { start: qMin, end: qMax },
      questionGroups,
    };
  }

  private formatAttemptResponse(
    attempt: ExamAttemptDocument,
    test?: ExamTestDocument | null,
    linkedAssignment?: AssignmentDocument | null,
  ) {
    if (attempt.status === AttemptStatus.EXPIRED) {
      throw new BadRequestException('Attempt has expired and cannot be resumed');
    }
    if (attempt.status === AttemptStatus.IN_PROGRESS && linkedAssignment) {
      this.assertOpenAssignment(linkedAssignment);
    }
    const raw = typeof attempt.toObject === 'function' ? attempt.toObject() : attempt;

    const remainingSeconds = attempt.expiresAt
      ? Math.max(0, Math.ceil((new Date(attempt.expiresAt).getTime() - Date.now()) / 1000))
      : 0;

    let partsSummary: any[] = [];
    let publicParts: any[] = [];

    const versionedTest = this.resolveVersionedTest(test, raw.exerciseVersion);
    if (versionedTest && versionedTest.parts) {
      const filteredParts = this.buildPlayableStructure(
        versionedTest,
        attempt.mode,
        attempt.partId ? extractObjectId(attempt.partId) : null,
        linkedAssignment,
      );

      partsSummary = filteredParts.map((p: any) => {
        let partQCount = 0;
        (p.questionGroups || []).forEach((g: any) => {
          partQCount += (g.questions || []).length;
        });
        return {
          id: extractObjectId(p._id),
          ordinal: p.ordinal,
          title: p.title,
          questionCount: partQCount,
        };
      });

      publicParts = filteredParts.map((p: any) => this.stripPartForStudent(p));
    }

    const savedAnswersObj: Record<string, any> = {};
    if (raw.savedAnswers instanceof Map) {
      raw.savedAnswers.forEach((v: any, k: string) => {
        savedAnswersObj[k] = v;
      });
    } else if (raw.savedAnswers && typeof raw.savedAnswers === 'object') {
      Object.assign(savedAnswersObj, raw.savedAnswers);
    }

    const totalQuestions = (raw.scopeQuestionIds || []).length;
    const answeredCount = Object.values(savedAnswersObj).filter((v) =>
      Array.isArray(v) ? v.length > 0 : String(v ?? '').trim().length > 0,
    ).length;

    const configuredDuration = raw.durationSeconds ?? this.resolveConfiguredDurationSeconds(
      test,
      raw.mode,
      raw.partId ? extractObjectId(raw.partId) : null,
      linkedAssignment,
    );
    const isUntimed = configuredDuration === 0;
    const durationSeconds = raw.durationSeconds ?? (isUntimed
      ? 0
      : raw.expiresAt && raw.startedAt
        ? Math.max(0, Math.floor((new Date(raw.expiresAt).getTime() - new Date(raw.startedAt).getTime()) / 1000))
        : 3600);
    const resolvedRemainingSeconds = isUntimed && raw.skill !== ExamSkill.LISTENING ? 0 : remainingSeconds;

    const id = extractObjectId(raw._id);
    const testId = extractObjectId(raw.testId);

    return {
      id,
      attemptId: id,
      testId,
      testTitle: test?.title || 'IELTS Exam Test',
      exerciseVersion: raw.exerciseVersion,
      skill: raw.skill,
      mode: raw.mode,
      partId: raw.partId ? extractObjectId(raw.partId) : null,
      studentAssignmentId: raw.studentAssignmentId ? extractObjectId(raw.studentAssignmentId) : null,
      mockExamSessionId: raw.mockExamSessionId ? extractObjectId(raw.mockExamSessionId) : null,
      strictExamMode: Boolean(linkedAssignment?.strictExamMode),
      status: raw.status,
      startedAt: raw.startedAt instanceof Date ? raw.startedAt.toISOString() : new Date(raw.startedAt).toISOString(),
      expiresAt: raw.expiresAt ? new Date(raw.expiresAt).toISOString() : null,
      serverTime: new Date().toISOString(),
      remainingSeconds: resolvedRemainingSeconds,
      durationSeconds,
      revision: raw.answersRevision ?? 0,
      answersRevision: raw.answersRevision ?? 0,
      answers: savedAnswersObj,
      savedAnswers: savedAnswersObj,
      flaggedQuestionIds: raw.flaggedQuestionIds || [],
      scopeQuestionIds: raw.scopeQuestionIds || [],
      lockedCorrectQuestionIds: Array.isArray(raw.lockedCorrectQuestionIds)
        ? raw.lockedCorrectQuestionIds
        : [],
      retryFromAttemptId: raw.retryFromAttemptId ?? null,
      attemptOrdinal: raw.attemptOrdinal ?? 1,
      isLateAttempt: Boolean(raw.isLateAttempt),
      totalQuestions,
      answeredCount,
      submittedAt: raw.submittedAt
        ? raw.submittedAt instanceof Date
          ? raw.submittedAt.toISOString()
          : new Date(raw.submittedAt).toISOString()
        : null,
      parts: publicParts.length > 0 ? publicParts : partsSummary,
    };
  }
}
