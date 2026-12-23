import { hasPlacementAnswer, placementResults } from 'src/modules/mock-exams/placement-results';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  MockExamSession,
  MockExamSessionDocument,
} from 'src/database/schemas/mock-exam-session.schema';
import {
  MockExamParticipation,
  MockExamParticipationDocument,
} from 'src/database/schemas/mock-exam-participation.schema';
import { ExamTest, ExamTestDocument } from 'src/database/schemas/exam-test.schema';
import { ExamAttempt, ExamAttemptDocument } from 'src/database/schemas/exam-attempt.schema';
import { Course, CourseDocument } from 'src/database/schemas/course.schema';
import { Enrollment, EnrollmentDocument } from 'src/database/schemas/enrollment.schema';
import { User, UserDocument } from 'src/database/schemas/user.schema';
import {
  AttemptStatus,
  EnrollmentStatus,
  ExamSkill,
  ExamTestStatus,
  MockExamMilestoneType,
  MockExamPhase,
  MockExamSessionStatus,
  UserRole,
} from 'src/database/schemas/enums';
import { extractObjectId } from 'src/modules/exam-tests/mappers/exam-test.mapper';
import { ExamAttemptsService } from 'src/modules/exam-attempts/exam-attempts.service';
import { hasRole, isAdminActor } from 'src/common/utils/role.util';
import { estimateBandFromPercent } from 'src/common/utils/estimate-band';
import { CreateMockExamSessionDto, TeacherMockExamsQueryDto } from './dto/mock-exam.dto';

export function computeEffectiveMockExamStatus(
  persisted: MockExamSessionStatus | string,
  opensAt: Date | string | null | undefined,
  closesAt: Date | string | null | undefined,
  nowMs: number = Date.now(),
): MockExamSessionStatus {
  if (persisted === MockExamSessionStatus.ARCHIVED) {
    return MockExamSessionStatus.ARCHIVED;
  }
  const openMs = opensAt ? new Date(opensAt).getTime() : null;
  const closeMs = closesAt ? new Date(closesAt).getTime() : null;
  if (closeMs !== null && !Number.isNaN(closeMs) && nowMs >= closeMs) {
    return MockExamSessionStatus.CLOSED;
  }
  if (openMs !== null && !Number.isNaN(openMs) && nowMs < openMs) {
    return MockExamSessionStatus.SCHEDULED;
  }
  return MockExamSessionStatus.LIVE;
}

function roundToHalfBand(value: number): number {
  return Math.round(value * 2) / 2;
}

function toIsoOrNull(val: Date | string | null | undefined): string | null {
  if (!val) return null;
  const d = val instanceof Date ? val : new Date(val);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

@Injectable()
export class MockExamsService {
  constructor(
    @InjectModel(MockExamSession.name)
    private readonly sessionModel: Model<MockExamSessionDocument>,
    @InjectModel(MockExamParticipation.name)
    private readonly participationModel: Model<MockExamParticipationDocument>,
    @InjectModel(ExamTest.name)
    private readonly examTestModel: Model<ExamTestDocument>,
    @InjectModel(ExamAttempt.name)
    private readonly examAttemptModel: Model<ExamAttemptDocument>,
    @InjectModel(Course.name)
    private readonly courseModel: Model<CourseDocument>,
    @InjectModel(Enrollment.name)
    private readonly enrollmentModel: Model<EnrollmentDocument>,
    @InjectModel(User.name)
    private readonly userModel: Model<UserDocument>,
    private readonly examAttemptsService: ExamAttemptsService,
  ) {}

  private async execQuery<T>(query: any): Promise<T> {
    if (!query) return query;
    return typeof query.exec === 'function' ? await query.exec() : await query;
  }

  private async assertTeacherManagesCourse(
    courseId: string,
    actor: UserDocument,
  ): Promise<CourseDocument> {
    if (!Types.ObjectId.isValid(courseId)) {
      throw new BadRequestException('Invalid courseId');
    }
    const course = await this.execQuery<CourseDocument | null>(
      this.courseModel.findById(new Types.ObjectId(courseId)),
    );
    if (!course) {
      throw new NotFoundException('Course not found');
    }
    if (!isAdminActor(actor)) {
      if (!hasRole(actor, UserRole.TEACHER)) {
        throw new ForbiddenException('Only teachers or admins can manage mock exams');
      }
      if (extractObjectId(course.teacherId) !== extractObjectId(actor._id)) {
        throw new ForbiddenException('You do not own this course');
      }
    }
    return course;
  }

  private async assertTeacherManagesSession(
    session: MockExamSessionDocument,
    actor: UserDocument,
  ): Promise<void> {
    if (isAdminActor(actor)) return;
    if (!hasRole(actor, UserRole.TEACHER)) {
      throw new ForbiddenException('Only teachers or admins can view mock exam monitor');
    }
    if (extractObjectId(session.createdBy) === extractObjectId(actor._id)) {
      return;
    }
    if (session.courseId) {
      await this.assertTeacherManagesCourse(extractObjectId(session.courseId), actor);
      return;
    }
    throw new ForbiddenException('You do not have permission to monitor this mock exam session');
  }

  private async verifyPlacementBands(sessions: MockExamSessionDocument[], rows: MockExamParticipationDocument[]) {
    const ids = new Set(sessions.filter(s => s.milestoneType === MockExamMilestoneType.PLACEMENT)
      .map(s => String(s._id)));
    const placements = rows.filter(p => ids.has(String(p.sessionId)));
    if (!placements.length) return;
    const results = await placementResults(this.participationModel.db, placements.map(p => p.studentId));
    for (const p of placements) p.overallBand = results.byParticipation.get(String(p._id));
  }

  private serializeParticipation(p: any) {
    if (!p) return null;
    return {
      id: extractObjectId(p._id),
      sessionId: extractObjectId(p.sessionId),
      studentId: extractObjectId(p.studentId),
      phase: p.phase,
      listeningAttemptId: p.listeningAttemptId ? extractObjectId(p.listeningAttemptId) : null,
      readingAttemptId: p.readingAttemptId ? extractObjectId(p.readingAttemptId) : null,
      startedAt: toIsoOrNull(p.startedAt) ?? new Date().toISOString(),
      completedAt: toIsoOrNull(p.completedAt),
      listeningCorrectCount: p.listeningCorrectCount ?? null,
      readingCorrectCount: p.readingCorrectCount ?? null,
      listeningTotalQuestions: p.listeningTotalQuestions ?? null,
      readingTotalQuestions: p.readingTotalQuestions ?? null,
      listeningBand: p.listeningBand ?? null,
      readingBand: p.readingBand ?? null,
      overallBand: p.overallBand ?? null,
    };
  }

  private async findBlockingPlacementSession(
    session: MockExamSessionDocument,
    studentId: Types.ObjectId,
  ): Promise<MockExamSessionDocument | null> {
    if (!session.requiresPlacement) {
      return null;
    }
    if (session.milestoneType === MockExamMilestoneType.PLACEMENT) {
      return null;
    }
    const filter: Record<string, any> = {
      milestoneType: MockExamMilestoneType.PLACEMENT,
      status: { $ne: MockExamSessionStatus.ARCHIVED },
      $or: session.courseId
        ? [{ courseId: session.courseId }, { courseId: null }]
        : [{ courseId: null }],
    };
    const placements =
      (await this.execQuery<MockExamSessionDocument[]>(this.sessionModel.find(filter))) || [];
    const candidates = placements
      .filter((p) => extractObjectId(p._id) !== extractObjectId(session._id))
      .sort((a, b) => (a.milestoneOrder ?? 0) - (b.milestoneOrder ?? 0));

    if (candidates.length === 0) {
      return null;
    }

    const candidateIds = candidates.map((c) => c._id);
    const completedParticipations =
      (await this.execQuery<MockExamParticipationDocument[]>(
        this.participationModel.find({
          studentId,
          sessionId: { $in: candidateIds },
          phase: MockExamPhase.SUBMITTED,
        }),
      )) || [];
    const completedSet = new Set(completedParticipations.map((cp) => extractObjectId(cp.sessionId)));

    for (const candidate of candidates) {
      if (!completedSet.has(extractObjectId(candidate._id))) {
        return candidate;
      }
    }
    return null;
  }

  async createSession(dto: CreateMockExamSessionDto, actor: UserDocument) {
    if (!isAdminActor(actor) && !hasRole(actor, UserRole.TEACHER)) {
      throw new ForbiddenException('Only teachers or admins can create mock exam sessions');
    }

    let courseObjectId: Types.ObjectId | null = null;
    let courseTitle: string | null = null;
    if (dto.courseId) {
      const course = await this.assertTeacherManagesCourse(dto.courseId, actor);
      courseObjectId = course._id as Types.ObjectId;
      courseTitle = course.title;
    }

    const [listeningTest, readingTest] = await Promise.all([
      this.execQuery<ExamTestDocument | null>(
        this.examTestModel.findById(new Types.ObjectId(dto.listeningTestId)),
      ),
      this.execQuery<ExamTestDocument | null>(
        this.examTestModel.findById(new Types.ObjectId(dto.readingTestId)),
      ),
    ]);

    if (!listeningTest) {
      throw new NotFoundException('Listening exam test not found');
    }
    if (!readingTest) {
      throw new NotFoundException('Reading exam test not found');
    }
    if (listeningTest.skill !== ExamSkill.LISTENING) {
      throw new BadRequestException('listeningTestId must reference a LISTENING ExamTest');
    }
    if (readingTest.skill !== ExamSkill.READING) {
      throw new BadRequestException('readingTestId must reference a READING ExamTest');
    }
    if (listeningTest.status !== ExamTestStatus.PUBLISHED) {
      throw new BadRequestException('listeningTestId must reference a PUBLISHED ExamTest');
    }
    if (readingTest.status !== ExamTestStatus.PUBLISHED) {
      throw new BadRequestException('readingTestId must reference a PUBLISHED ExamTest');
    }

    const opensAt = dto.opensAt ? new Date(dto.opensAt) : null;
    const closesAt = dto.closesAt ? new Date(dto.closesAt) : null;
    const answersUnlockAt = dto.answersUnlockAt ? new Date(dto.answersUnlockAt) : null;

    if (opensAt && Number.isNaN(opensAt.getTime())) {
      throw new BadRequestException('Invalid opensAt timestamp');
    }
    if (closesAt && Number.isNaN(closesAt.getTime())) {
      throw new BadRequestException('Invalid closesAt timestamp');
    }
    if (answersUnlockAt && Number.isNaN(answersUnlockAt.getTime())) {
      throw new BadRequestException('Invalid answersUnlockAt timestamp');
    }
    if (opensAt && closesAt && opensAt >= closesAt) {
      throw new BadRequestException('opensAt must be strictly before closesAt');
    }

    const requiresPlacement =
      dto.requiresPlacement !== undefined
        ? dto.requiresPlacement
        : dto.milestoneType !== MockExamMilestoneType.PLACEMENT;
    const initialStatus = computeEffectiveMockExamStatus(
      MockExamSessionStatus.SCHEDULED,
      opensAt,
      closesAt,
    );

    const doc = new this.sessionModel({
      title: dto.title.trim(),
      courseId: courseObjectId,
      createdBy: actor._id,
      milestoneType: dto.milestoneType,
      milestoneOrder: dto.milestoneOrder ?? (dto.milestoneType === MockExamMilestoneType.PLACEMENT ? 0 : 1),
      listeningTestId: listeningTest._id,
      readingTestId: readingTest._id,
      listeningDurationSeconds: dto.listeningDurationSeconds ?? 1800,
      readingDurationSeconds: dto.readingDurationSeconds ?? 3600,
      opensAt,
      closesAt,
      answersUnlockAt,
      requiresPlacement,
      status: initialStatus,
    });

    const saved = await doc.save();
    return {
      id: extractObjectId(saved._id),
      title: saved.title,
      courseId: saved.courseId ? extractObjectId(saved.courseId) : null,
      courseTitle,
      milestoneType: saved.milestoneType,
      milestoneOrder: saved.milestoneOrder,
      listeningTestId: extractObjectId(saved.listeningTestId),
      listeningTestTitle: listeningTest.title,
      readingTestId: extractObjectId(saved.readingTestId),
      readingTestTitle: readingTest.title,
      listeningDurationSeconds: saved.listeningDurationSeconds,
      readingDurationSeconds: saved.readingDurationSeconds,
      opensAt: toIsoOrNull(saved.opensAt),
      closesAt: toIsoOrNull(saved.closesAt),
      answersUnlockAt: toIsoOrNull(saved.answersUnlockAt),
      requiresPlacement: saved.requiresPlacement,
      status: saved.status,
      effectiveStatus: computeEffectiveMockExamStatus(saved.status, saved.opensAt, saved.closesAt),
      answersUnlocked: !saved.answersUnlockAt || Date.now() >= new Date(saved.answersUnlockAt).getTime(),
    };
  }

  async listForStudent(student: UserDocument) {
    const nowMs = Date.now();
    const enrollments =
      (await this.execQuery<EnrollmentDocument[]>(
        this.enrollmentModel.find({
          studentId: student._id,
          status: EnrollmentStatus.ACTIVE,
        }),
      )) || [];
    const enrolledCourseIds = enrollments
      .map((e) => extractObjectId(e.courseId))
      .filter((id) => Types.ObjectId.isValid(id))
      .map((id) => new Types.ObjectId(id));

    const sessionFilter: Record<string, any> = {
      status: { $ne: MockExamSessionStatus.ARCHIVED },
      $or:
        enrolledCourseIds.length > 0
          ? [{ courseId: { $in: enrolledCourseIds } }, { courseId: null }]
          : [{ courseId: null }],
    };

    const sessions =
      (await this.execQuery<MockExamSessionDocument[]>(this.sessionModel.find(sessionFilter))) || [];
    if (sessions.length === 0) {
      return { items: [] };
    }

    const sessionIds = sessions.map((s) => s._id);
    const courseIds = Array.from(
      new Set(
        sessions
          .map((s) => (s.courseId ? extractObjectId(s.courseId) : ''))
          .filter((id) => Types.ObjectId.isValid(id)),
      ),
    ).map((id) => new Types.ObjectId(id));
    const testIds = Array.from(
      new Set(
        sessions.flatMap((s) => [
          extractObjectId(s.listeningTestId),
          extractObjectId(s.readingTestId),
        ]),
      ),
    )
      .filter((id) => Types.ObjectId.isValid(id))
      .map((id) => new Types.ObjectId(id));

    const [participations, courses, tests] = await Promise.all([
      this.execQuery<MockExamParticipationDocument[]>(
        this.participationModel.find({
          studentId: student._id,
          sessionId: { $in: sessionIds },
        }),
      ),
      courseIds.length > 0
        ? this.execQuery<CourseDocument[]>(this.courseModel.find({ _id: { $in: courseIds } }))
        : Promise.resolve([]),
      testIds.length > 0
        ? this.execQuery<ExamTestDocument[]>(this.examTestModel.find({ _id: { $in: testIds } }))
        : Promise.resolve([]),
    ]);

    await this.verifyPlacementBands(sessions, participations || []);
    const partBySession = new Map<string, MockExamParticipationDocument>();
    for (const p of participations || []) {
      partBySession.set(extractObjectId(p.sessionId), p);
    }
    const courseTitleById = new Map<string, string>();
    for (const c of courses || []) {
      courseTitleById.set(extractObjectId(c._id), c.title);
    }
    const testTitleById = new Map<string, string>();
    for (const t of tests || []) {
      testTitleById.set(extractObjectId(t._id), t.title);
    }

    const sortedSessions = [...sessions].sort(
      (a, b) => (a.milestoneOrder ?? 0) - (b.milestoneOrder ?? 0),
    );

    const items = await Promise.all(
      sortedSessions.map(async (session) => {
        const sid = extractObjectId(session._id);
        const participation = partBySession.get(sid) ?? null;
        const blockingPlacement =
          participation?.phase === MockExamPhase.SUBMITTED
            ? null
            : await this.findBlockingPlacementSession(session, student._id as Types.ObjectId);
        const unlockMs = session.answersUnlockAt ? new Date(session.answersUnlockAt).getTime() : null;
        return {
          id: sid,
          title: session.title,
          courseId: session.courseId ? extractObjectId(session.courseId) : null,
          courseTitle: session.courseId
            ? courseTitleById.get(extractObjectId(session.courseId)) ?? null
            : null,
          milestoneType: session.milestoneType,
          milestoneOrder: session.milestoneOrder,
          listeningTestId: extractObjectId(session.listeningTestId),
          listeningTestTitle: testTitleById.get(extractObjectId(session.listeningTestId)) ?? 'Listening Test',
          readingTestId: extractObjectId(session.readingTestId),
          readingTestTitle: testTitleById.get(extractObjectId(session.readingTestId)) ?? 'Reading Test',
          listeningDurationSeconds: session.listeningDurationSeconds,
          readingDurationSeconds: session.readingDurationSeconds,
          opensAt: toIsoOrNull(session.opensAt),
          closesAt: toIsoOrNull(session.closesAt),
          answersUnlockAt: toIsoOrNull(session.answersUnlockAt),
          requiresPlacement: Boolean(session.requiresPlacement),
          status: session.status,
          effectiveStatus: computeEffectiveMockExamStatus(
            session.status,
            session.opensAt,
            session.closesAt,
            nowMs,
          ),
          answersUnlocked: unlockMs === null || nowMs >= unlockMs,
          placementRequired: Boolean(blockingPlacement),
          placementSessionId: blockingPlacement ? extractObjectId(blockingPlacement._id) : null,
          placementSessionTitle: blockingPlacement ? blockingPlacement.title : null,
          participation: this.serializeParticipation(participation),
        };
      }),
    );

    return { items };
  }

  private async retryBlankPlacement(
    session: MockExamSessionDocument, participation: MockExamParticipationDocument,
    leg: ExamAttemptDocument, student: UserDocument,
  ) {
    const now = new Date();
    if (session.milestoneType !== MockExamMilestoneType.PLACEMENT || leg.submittedAt ||
        !leg.expiresAt || leg.expiresAt > now || hasPlacementAnswer(leg) ||
        ![AttemptStatus.EXPIRED, AttemptStatus.IN_PROGRESS].includes(leg.status)) return null;
    const reading = participation.phase === MockExamPhase.READING;
    const field = reading ? 'readingAttemptId' : 'listeningAttemptId';
    const testId = reading ? session.readingTestId : session.listeningTestId;
    if (String(leg.studentId) !== String(student._id) || String(leg.testId) !== String(testId) ||
        String(leg.mockExamSessionId) !== String(session._id)) throw new ConflictException('Lượt thi không khớp.');
    if ((session.opensAt && now < session.opensAt) || (session.closesAt && now >= session.closesAt)) {
      throw new ForbiddenException('Kỳ thi hiện không mở.');
    }
    const test = await this.execQuery<ExamTestDocument | null>(this.examTestModel.findById(testId));
    if (!test) throw new NotFoundException('Exam test not found');
    if (leg.status === AttemptStatus.IN_PROGRESS) {
      const expired = await this.execQuery(this.examAttemptModel.findOneAndUpdate(
        { _id: leg._id, status: AttemptStatus.IN_PROGRESS, expiresAt: leg.expiresAt,
          answersRevision: leg.answersRevision, submittedAt: null },
        { $set: { status: AttemptStatus.EXPIRED } },
      ));
      if (!expired) throw new ConflictException('Lượt thi đã thay đổi. Vui lòng tải lại trang.');
    }
    const attempt = await this.examAttemptsService.createMockExamLegAttempt({
      sessionId: session._id as Types.ObjectId, student, test, now,
      durationSeconds: reading ? session.readingDurationSeconds ?? 3600 : session.listeningDurationSeconds ?? 1800,
    });
    const updated = await this.execQuery(this.participationModel.findOneAndUpdate(
      { _id: participation._id, phase: participation.phase, [field]: leg._id },
      { $set: { [field]: new Types.ObjectId(attempt.attemptId) } }, { new: true },
    ));
    if (!updated) throw new ConflictException('Lượt thi đã thay đổi. Vui lòng tải lại trang.');
    return { sessionId: String(session._id), participation: this.serializeParticipation(updated), attempt };
  }

  async startSession(sessionId: string, student: UserDocument) {
    if (!Types.ObjectId.isValid(sessionId)) {
      throw new NotFoundException('Mock exam session not found');
    }
    const session = await this.execQuery<MockExamSessionDocument | null>(
      this.sessionModel.findById(new Types.ObjectId(sessionId)),
    );
    if (!session || session.status === MockExamSessionStatus.ARCHIVED) {
      throw new NotFoundException('Mock exam session not found');
    }

    if (session.courseId && !isAdminActor(student)) {
      const enrollment = await this.execQuery<EnrollmentDocument | null>(
        this.enrollmentModel.findOne({
          courseId: session.courseId,
          studentId: student._id,
          status: EnrollmentStatus.ACTIVE,
        }),
      );
      if (!enrollment) {
        throw new ForbiddenException('You are not actively enrolled in this course');
      }
    }

    const existing = await this.execQuery<MockExamParticipationDocument | null>(
      this.participationModel.findOne({
        sessionId: session._id,
        studentId: student._id,
      }),
    );

    if (existing) {
      if (existing.phase === MockExamPhase.SUBMITTED) {
        throw new ConflictException({
          code: 'MOCK_EXAM_ALREADY_SUBMITTED',
          message: 'Bạn đã hoàn thành kỳ thi thử này.',
        });
      }
      if (existing.phase === MockExamPhase.LISTENING && existing.listeningAttemptId) {
        const listeningAtt = await this.execQuery<ExamAttemptDocument | null>(
          this.examAttemptModel.findById(existing.listeningAttemptId),
        );
        const retry = listeningAtt && await this.retryBlankPlacement(session, existing, listeningAtt, student);
        if (retry) return retry;
        if (
          listeningAtt &&
          (listeningAtt.status === AttemptStatus.SUBMITTED ||
            listeningAtt.status === AttemptStatus.AUTO_SUBMITTED)
        ) {
          return this.advanceToReading(sessionId, student);
        }
        const attempt = await this.examAttemptsService.getAttempt(
          extractObjectId(existing.listeningAttemptId),
          student,
        );
        return {
          sessionId: extractObjectId(session._id),
          participation: this.serializeParticipation(existing),
          attempt,
        };
      }
      if (existing.phase === MockExamPhase.READING && existing.readingAttemptId) {
        const readingAtt = await this.execQuery<ExamAttemptDocument | null>(
          this.examAttemptModel.findById(existing.readingAttemptId),
        );
        const retry = readingAtt && await this.retryBlankPlacement(session, existing, readingAtt, student);
        if (retry) return retry;
        if (
          readingAtt &&
          (readingAtt.status === AttemptStatus.SUBMITTED ||
            readingAtt.status === AttemptStatus.AUTO_SUBMITTED)
        ) {
          throw new ConflictException({
            code: 'MOCK_EXAM_ALREADY_SUBMITTED',
            message: 'Bạn đã hoàn thành kỳ thi thử này.',
          });
        }
        const attempt = await this.examAttemptsService.getAttempt(
          extractObjectId(existing.readingAttemptId),
          student,
        );
        return {
          sessionId: extractObjectId(session._id),
          participation: this.serializeParticipation(existing),
          attempt,
        };
      }
    }

    // Window gate (only enforced when starting a brand new participation)
    const now = new Date();
    const nowMs = now.getTime();
    if (session.opensAt && nowMs < new Date(session.opensAt).getTime()) {
      throw new ForbiddenException({
        code: 'MOCK_EXAM_NOT_OPEN',
        message: 'Kỳ thi thử chưa đến giờ mở.',
        opensAt: new Date(session.opensAt).toISOString(),
      });
    }
    if (session.closesAt && nowMs >= new Date(session.closesAt).getTime()) {
      throw new ForbiddenException({
        code: 'MOCK_EXAM_CLOSED',
        message: 'Kỳ thi thử đã đóng.',
        closesAt: new Date(session.closesAt).toISOString(),
      });
    }

    // Placement Gate
    const blockingPlacement = await this.findBlockingPlacementSession(
      session,
      student._id as Types.ObjectId,
    );
    if (blockingPlacement) {
      throw new ForbiddenException({
        code: 'PLACEMENT_REQUIRED',
        message: 'Bạn cần hoàn thành bài Test đầu vào trước khi tham gia kỳ thi thử này.',
        placementSessionId: extractObjectId(blockingPlacement._id),
      });
    }

    const listeningTest = await this.execQuery<ExamTestDocument | null>(
      this.examTestModel.findById(session.listeningTestId),
    );
    if (!listeningTest) {
      throw new NotFoundException('Listening exam test not found');
    }

    const listeningAttempt = await this.examAttemptsService.createMockExamLegAttempt({
      sessionId: session._id as Types.ObjectId,
      student,
      test: listeningTest,
      durationSeconds: session.listeningDurationSeconds ?? 1800,
      now,
    });

    const participationDoc = new this.participationModel({
      sessionId: session._id,
      studentId: student._id,
      listeningAttemptId: new Types.ObjectId(listeningAttempt.attemptId),
      readingAttemptId: null,
      phase: MockExamPhase.LISTENING,
      startedAt: now,
      completedAt: null,
    });

    try {
      const savedParticipation = await participationDoc.save();
      return {
        sessionId: extractObjectId(session._id),
        participation: this.serializeParticipation(savedParticipation),
        attempt: listeningAttempt,
      };
    } catch (err: any) {
      if (err?.code === 11000) {
        const winner = await this.execQuery<MockExamParticipationDocument | null>(
          this.participationModel.findOne({
            sessionId: session._id,
            studentId: student._id,
          }),
        );
        if (winner) {
          if (winner.phase === MockExamPhase.SUBMITTED) {
            throw new ConflictException({
              code: 'MOCK_EXAM_ALREADY_SUBMITTED',
              message: 'Bạn đã hoàn thành kỳ thi thử này.',
            });
          }
          if (winner.phase === MockExamPhase.READING && winner.readingAttemptId) {
            const attempt = await this.examAttemptsService.getAttempt(
              extractObjectId(winner.readingAttemptId),
              student,
            );
            return {
              sessionId: extractObjectId(session._id),
              participation: this.serializeParticipation(winner),
              attempt,
            };
          }
          if (winner.listeningAttemptId) {
            const attempt = await this.examAttemptsService.getAttempt(
              extractObjectId(winner.listeningAttemptId),
              student,
            );
            return {
              sessionId: extractObjectId(session._id),
              participation: this.serializeParticipation(winner),
              attempt,
            };
          }
        }
        throw new ConflictException({
          code: 'MOCK_EXAM_ALREADY_STARTED',
          message: 'Phiên thi thử đã được khởi tạo trước đó. Vui lòng tải lại trang.',
        });
      }
      throw err;
    }
  }

  async advanceToReading(sessionId: string, student: UserDocument) {
    if (!Types.ObjectId.isValid(sessionId)) {
      throw new NotFoundException('Mock exam session not found');
    }
    const session = await this.execQuery<MockExamSessionDocument | null>(
      this.sessionModel.findById(new Types.ObjectId(sessionId)),
    );
    if (!session || session.status === MockExamSessionStatus.ARCHIVED) {
      throw new NotFoundException('Mock exam session not found');
    }

    const participation = await this.execQuery<MockExamParticipationDocument | null>(
      this.participationModel.findOne({
        sessionId: session._id,
        studentId: student._id,
      }),
    );
    if (!participation) {
      throw new NotFoundException('Mock exam participation not found');
    }

    if (participation.phase === MockExamPhase.SUBMITTED) {
      throw new ConflictException({
        code: 'MOCK_EXAM_ALREADY_SUBMITTED',
        message: 'Bạn đã hoàn thành kỳ thi thử này.',
      });
    }

    if (participation.phase === MockExamPhase.READING && participation.readingAttemptId) {
      const attempt = await this.examAttemptsService.getAttempt(
        extractObjectId(participation.readingAttemptId),
        student,
      );
      return {
        sessionId: extractObjectId(session._id),
        participation: this.serializeParticipation(participation),
        attempt,
      };
    }

    if (!participation.listeningAttemptId) {
      throw new BadRequestException('Listening attempt has not been started');
    }

    const now = new Date();
    const listeningAtt = await this.execQuery<ExamAttemptDocument | null>(
      this.examAttemptModel.findById(participation.listeningAttemptId),
    );
    if (!listeningAtt) {
      throw new BadRequestException({
        code: 'LISTENING_NOT_SUBMITTED',
        message: 'Bạn cần nộp phần Listening trước khi chuyển sang phần Reading.',
      });
    }

    if (listeningAtt.status === AttemptStatus.IN_PROGRESS) {
      const listeningExpired = Boolean(
        listeningAtt.expiresAt && now.getTime() >= new Date(listeningAtt.expiresAt).getTime(),
      );
      if (!listeningExpired) {
        throw new BadRequestException({
          code: 'LISTENING_NOT_SUBMITTED',
          message: 'Bạn cần nộp phần Listening trước khi chuyển sang phần Reading.',
        });
      }
      const listeningTest = await this.execQuery<ExamTestDocument | null>(
        this.examTestModel.findById(session.listeningTestId),
      );
      if (!listeningTest) {
        throw new NotFoundException('Listening exam test not found');
      }
      await this.examAttemptsService.autoFinalizeExpiredMockAttempt(
        listeningAtt,
        listeningTest,
        now,
      );
    } else if (
      listeningAtt.status !== AttemptStatus.SUBMITTED &&
      listeningAtt.status !== AttemptStatus.AUTO_SUBMITTED
    ) {
      throw new BadRequestException({
        code: 'LISTENING_NOT_SUBMITTED',
        message: 'Bạn cần nộp phần Listening trước khi chuyển sang phần Reading.',
      });
    }

    if (session.milestoneType === MockExamMilestoneType.PLACEMENT && !hasPlacementAnswer(listeningAtt)) {
      throw new BadRequestException('Phần Listening chưa có câu trả lời.');
    }
    const readingTest = await this.execQuery<ExamTestDocument | null>(
      this.examTestModel.findById(session.readingTestId),
    );
    if (!readingTest) {
      throw new NotFoundException('Reading exam test not found');
    }

    const readingAttempt = await this.examAttemptsService.createMockExamLegAttempt({
      sessionId: session._id as Types.ObjectId,
      student,
      test: readingTest,
      durationSeconds: session.readingDurationSeconds ?? 3600,
      now,
    });

    const updateSet: Record<string, any> = {
      phase: MockExamPhase.READING,
      readingAttemptId: new Types.ObjectId(readingAttempt.attemptId),
    };
    if (
      typeof participation.listeningBand !== 'number' &&
      typeof listeningAtt.scorePercent === 'number'
    ) {
      updateSet.listeningBand = estimateBandFromPercent(listeningAtt.scorePercent);
    }

    const updated = await this.execQuery<MockExamParticipationDocument | null>(
      this.participationModel.findOneAndUpdate(
        { _id: participation._id },
        { $set: updateSet },
        { new: true },
      ),
    );

    return {
      sessionId: extractObjectId(session._id),
      participation: this.serializeParticipation(updated || participation),
      attempt: readingAttempt,
    };
  }

  async listForTeacher(actor: UserDocument, query: TeacherMockExamsQueryDto) {
    if (!isAdminActor(actor) && !hasRole(actor, UserRole.TEACHER)) {
      throw new ForbiddenException('Only teachers or admins can view teacher mock exams');
    }

    const filter: Record<string, any> = {
      status: { $ne: MockExamSessionStatus.ARCHIVED },
    };

    if (query.courseId) {
      await this.assertTeacherManagesCourse(query.courseId, actor);
      filter.courseId = new Types.ObjectId(query.courseId);
    } else if (!isAdminActor(actor)) {
      const teacherCourses =
        (await this.execQuery<CourseDocument[]>(
          this.courseModel.find({ teacherId: actor._id }),
        )) || [];
      const courseIds = teacherCourses.map((c) => c._id);
      filter.$or =
        courseIds.length > 0
          ? [{ createdBy: actor._id }, { courseId: { $in: courseIds } }]
          : [{ createdBy: actor._id }];
    }

    const sessions =
      (await this.execQuery<MockExamSessionDocument[]>(this.sessionModel.find(filter))) || [];
    if (sessions.length === 0) {
      return { items: [] };
    }

    const nowMs = Date.now();
    const courseIds = Array.from(
      new Set(
        sessions
          .map((s) => (s.courseId ? extractObjectId(s.courseId) : ''))
          .filter((id) => Types.ObjectId.isValid(id)),
      ),
    ).map((id) => new Types.ObjectId(id));
    const testIds = Array.from(
      new Set(
        sessions.flatMap((s) => [
          extractObjectId(s.listeningTestId),
          extractObjectId(s.readingTestId),
        ]),
      ),
    )
      .filter((id) => Types.ObjectId.isValid(id))
      .map((id) => new Types.ObjectId(id));
    const sessionIds = sessions.map((s) => s._id);

    const [courses, tests, enrollments, participations] = await Promise.all([
      courseIds.length > 0
        ? this.execQuery<CourseDocument[]>(this.courseModel.find({ _id: { $in: courseIds } }))
        : Promise.resolve([]),
      testIds.length > 0
        ? this.execQuery<ExamTestDocument[]>(this.examTestModel.find({ _id: { $in: testIds } }))
        : Promise.resolve([]),
      courseIds.length > 0
        ? this.execQuery<EnrollmentDocument[]>(
            this.enrollmentModel.find({
              courseId: { $in: courseIds },
              status: EnrollmentStatus.ACTIVE,
            }),
          )
        : Promise.resolve([]),
      this.execQuery<MockExamParticipationDocument[]>(
        this.participationModel.find({ sessionId: { $in: sessionIds } }),
      ),
    ]);

    const courseTitleById = new Map<string, string>();
    for (const c of courses || []) courseTitleById.set(extractObjectId(c._id), c.title);
    const testTitleById = new Map<string, string>();
    for (const t of tests || []) testTitleById.set(extractObjectId(t._id), t.title);

    const enrolledByCourse = new Map<string, Set<string>>();
    for (const enr of enrollments || []) {
      const cid = extractObjectId(enr.courseId);
      const sid = extractObjectId(enr.studentId);
      if (!cid || !sid) continue;
      if (!enrolledByCourse.has(cid)) enrolledByCourse.set(cid, new Set());
      enrolledByCourse.get(cid)!.add(sid);
    }

    await this.verifyPlacementBands(sessions, participations || []);
    const partsBySession = new Map<string, MockExamParticipationDocument[]>();
    for (const p of participations || []) {
      const sessId = extractObjectId(p.sessionId);
      if (!partsBySession.has(sessId)) partsBySession.set(sessId, []);
      partsBySession.get(sessId)!.push(p);
    }

    const sorted = [...sessions].sort(
      (a, b) => (a.milestoneOrder ?? 0) - (b.milestoneOrder ?? 0),
    );

    const items = sorted.map((session) => {
      const sessId = extractObjectId(session._id);
      const cid = session.courseId ? extractObjectId(session.courseId) : null;
      const sessParts = partsBySession.get(sessId) ?? [];
      const studentSet = new Set<string>(cid ? enrolledByCourse.get(cid) ?? [] : []);
      for (const p of sessParts) studentSet.add(extractObjectId(p.studentId));

      let submittedCount = 0;
      let inProgressCount = 0;
      const overallBands: number[] = [];
      for (const p of sessParts) {
        if (p.phase === MockExamPhase.SUBMITTED) {
          submittedCount += 1;
          if (typeof p.overallBand === 'number') overallBands.push(p.overallBand);
        } else {
          inProgressCount += 1;
        }
      }
      const enrolledCount = studentSet.size;
      const notStartedCount = Math.max(0, enrolledCount - submittedCount - inProgressCount);
      const averageOverallBand =
        overallBands.length > 0
          ? roundToHalfBand(overallBands.reduce((acc, b) => acc + b, 0) / overallBands.length)
          : null;
      const unlockMs = session.answersUnlockAt ? new Date(session.answersUnlockAt).getTime() : null;

      return {
        id: sessId,
        title: session.title,
        courseId: cid,
        courseTitle: cid ? courseTitleById.get(cid) ?? null : null,
        milestoneType: session.milestoneType,
        milestoneOrder: session.milestoneOrder,
        listeningTestId: extractObjectId(session.listeningTestId),
        listeningTestTitle: testTitleById.get(extractObjectId(session.listeningTestId)) ?? 'Listening Test',
        readingTestId: extractObjectId(session.readingTestId),
        readingTestTitle: testTitleById.get(extractObjectId(session.readingTestId)) ?? 'Reading Test',
        listeningDurationSeconds: session.listeningDurationSeconds,
        readingDurationSeconds: session.readingDurationSeconds,
        opensAt: toIsoOrNull(session.opensAt),
        closesAt: toIsoOrNull(session.closesAt),
        answersUnlockAt: toIsoOrNull(session.answersUnlockAt),
        requiresPlacement: Boolean(session.requiresPlacement),
        status: session.status,
        effectiveStatus: computeEffectiveMockExamStatus(
          session.status,
          session.opensAt,
          session.closesAt,
          nowMs,
        ),
        answersUnlocked: unlockMs === null || nowMs >= unlockMs,
        enrolledCount,
        submittedCount,
        inProgressCount,
        notStartedCount,
        averageOverallBand,
      };
    });

    return { items };
  }

  async getMonitor(sessionId: string, actor: UserDocument) {
    if (!Types.ObjectId.isValid(sessionId)) {
      throw new NotFoundException('Mock exam session not found');
    }
    const session = await this.execQuery<MockExamSessionDocument | null>(
      this.sessionModel.findById(new Types.ObjectId(sessionId)),
    );
    if (!session || session.status === MockExamSessionStatus.ARCHIVED) {
      throw new NotFoundException('Mock exam session not found');
    }

    await this.assertTeacherManagesSession(session, actor);

    const [enrollments, participations] = await Promise.all([
      session.courseId
        ? this.execQuery<EnrollmentDocument[]>(
            this.enrollmentModel.find({
              courseId: session.courseId,
              status: EnrollmentStatus.ACTIVE,
            }),
          )
        : Promise.resolve([]),
      this.execQuery<MockExamParticipationDocument[]>(
        this.participationModel.find({ sessionId: session._id }),
      ),
    ]);

    await this.verifyPlacementBands([session], participations || []);
    const partByStudent = new Map<string, MockExamParticipationDocument>();
    const allStudentIds = new Set<string>();
    for (const enr of enrollments || []) {
      const sid = extractObjectId(enr.studentId);
      if (sid) allStudentIds.add(sid);
    }
    for (const p of participations || []) {
      const sid = extractObjectId(p.studentId);
      if (sid) {
        allStudentIds.add(sid);
        partByStudent.set(sid, p);
      }
    }

    const studentObjectIds = Array.from(allStudentIds)
      .filter((id) => Types.ObjectId.isValid(id))
      .map((id) => new Types.ObjectId(id));
    const users =
      studentObjectIds.length > 0
        ? (await this.execQuery<UserDocument[]>(
            this.userModel.find({ _id: { $in: studentObjectIds } }),
          )) || []
        : [];
    const userMap = new Map<string, { fullName: string; email: string }>();
    for (const u of users) {
      userMap.set(extractObjectId(u._id), {
        fullName: u.fullName || u.email || 'Học viên',
        email: u.email || '',
      });
    }

    let submittedCount = 0;
    let inProgressCount = 0;
    let notStartedCount = 0;
    const overallBands: number[] = [];

    const students = Array.from(allStudentIds).map((sid) => {
      const p = partByStudent.get(sid);
      const u = userMap.get(sid);
      if (!p) {
        notStartedCount += 1;
        return {
          studentId: sid,
          fullName: u?.fullName ?? 'Học viên',
          email: u?.email ?? '',
          phase: 'NOT_STARTED' as const,
          startedAt: null,
          completedAt: null,
          listeningCorrectCount: null,
          readingCorrectCount: null,
          listeningTotalQuestions: null,
          readingTotalQuestions: null,
          listeningBand: null,
          readingBand: null,
          overallBand: null,
          listeningAttemptId: null,
          readingAttemptId: null,
        };
      }
      if (p.phase === MockExamPhase.SUBMITTED) {
        submittedCount += 1;
        if (typeof p.overallBand === 'number') overallBands.push(p.overallBand);
      } else {
        inProgressCount += 1;
      }
      return {
        studentId: sid,
        fullName: u?.fullName ?? 'Học viên',
        email: u?.email ?? '',
        phase: p.phase,
        startedAt: toIsoOrNull(p.startedAt),
        completedAt: toIsoOrNull(p.completedAt),
        listeningCorrectCount: p.listeningCorrectCount ?? null,
        readingCorrectCount: p.readingCorrectCount ?? null,
        listeningTotalQuestions: p.listeningTotalQuestions ?? null,
        readingTotalQuestions: p.readingTotalQuestions ?? null,
        listeningBand: p.listeningBand ?? null,
        readingBand: p.readingBand ?? null,
        overallBand: p.overallBand ?? null,
        listeningAttemptId: p.listeningAttemptId ? extractObjectId(p.listeningAttemptId) : null,
        readingAttemptId: p.readingAttemptId ? extractObjectId(p.readingAttemptId) : null,
      };
    });

    const phaseOrder: Record<string, number> = {
      LISTENING: 0,
      READING: 1,
      SUBMITTED: 2,
      NOT_STARTED: 3,
    };
    students.sort((a, b) => {
      const po = (phaseOrder[a.phase] ?? 9) - (phaseOrder[b.phase] ?? 9);
      if (po !== 0) return po;
      return a.fullName.localeCompare(b.fullName, 'vi');
    });

    const averageOverallBand =
      overallBands.length > 0
        ? roundToHalfBand(overallBands.reduce((acc, b) => acc + b, 0) / overallBands.length)
        : null;

    return {
      sessionId: extractObjectId(session._id),
      title: session.title,
      courseId: session.courseId ? extractObjectId(session.courseId) : null,
      milestoneType: session.milestoneType,
      milestoneOrder: session.milestoneOrder,
      effectiveStatus: computeEffectiveMockExamStatus(
        session.status,
        session.opensAt,
        session.closesAt,
      ),
      opensAt: toIsoOrNull(session.opensAt),
      closesAt: toIsoOrNull(session.closesAt),
      answersUnlockAt: toIsoOrNull(session.answersUnlockAt),
      enrolledCount: students.length,
      submittedCount,
      inProgressCount,
      notStartedCount,
      averageOverallBand,
      students,
    };
  }
}
