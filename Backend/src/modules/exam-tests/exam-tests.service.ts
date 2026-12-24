import { isBeforeOpening, OPENABLE_STATUSES } from 'src/common/utils/assignment-window';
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
import {
  ExamTest,
  ExamTestDocument,
  ExamTestDraftSnapshot,
  ExamTestVersionSnapshot,
  ExamPart,
} from 'src/database/schemas/exam-test.schema';
import { ExamAttempt, ExamAttemptDocument } from 'src/database/schemas/exam-attempt.schema';
import { Assignment, AssignmentDocument } from 'src/database/schemas/assignment.schema';
import {
  StudentAssignment,
  StudentAssignmentDocument,
} from 'src/database/schemas/student-assignment.schema';
import { Submission, SubmissionDocument } from 'src/database/schemas/submission.schema';
import {
  PassageVocab,
  PassageVocabDocument,
} from 'src/database/schemas/passage-vocab.schema';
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
  AssignmentStatus,
  ExamSkill,
  ExamMode,
  ExamDifficulty,
  ExamTestPurpose,
  ExamTestStatus,
  StudentAssignmentStatus,
  ExamQuestionType,
  UserRole,
  PartType,
} from 'src/database/schemas/enums';
import {
  CreateExamTestDto,
  UpdateExamTestDto,
  CreateExamPartDto,
  UpdateExamPartDto,
  CreateQuestionGroupDto,
  UpdateQuestionGroupDto,
  ReplaceExamStructureDto,
  ExamTestQueryDto,
} from './dto/exam-test.dto';
import { ExamTestMapper, extractObjectId } from './mappers/exam-test.mapper';
import { getRuntimeAcademicSettings } from 'src/common/constants';
import { hasRole, isAdminActor } from 'src/common/utils/role.util';

@Injectable()
export class ExamTestsService {
  constructor(
    @InjectModel(ExamTest.name)
    private examTestModel: Model<ExamTestDocument>,
    @Optional()
    @InjectModel(ExamAttempt.name)
    private examAttemptModel?: Model<ExamAttemptDocument>,
    @Optional()
    @InjectModel(Assignment.name)
    private assignmentModel?: Model<AssignmentDocument>,
    @Optional()
    @InjectModel(StudentAssignment.name)
    private studentAssignmentModel?: Model<StudentAssignmentDocument>,
    @Optional()
    @InjectModel(Submission.name)
    private submissionModel?: Model<SubmissionDocument>,
    @Optional()
    @InjectModel(PassageVocab.name)
    private passageVocabModel?: Model<PassageVocabDocument>,
    @Optional()
    @InjectModel(MockExamSession.name)
    private mockExamSessionModel?: Model<MockExamSessionDocument>,
    @Optional()
    @InjectModel(MockExamParticipation.name)
    private mockExamParticipationModel?: Model<MockExamParticipationDocument>,
  ) {}

  private async execOptionalQuery<T>(query: any): Promise<T> {
    if (!query) return query;
    return typeof query.exec === 'function' ? await query.exec() : await query;
  }

  private async assertStudentCanViewMockExam(
    test: ExamTestDocument,
    actor: UserDocument,
  ): Promise<void> {
    if (test.purpose !== ExamTestPurpose.MOCK_EXAM) {
      return;
    }
    if (isAdminActor(actor) || hasRole(actor, UserRole.TEACHER)) {
      return;
    }
    if (
      actor?._id &&
      this.examAttemptModel &&
      typeof this.examAttemptModel.findOne === 'function'
    ) {
      const activeAttempt = await this.execOptionalQuery<any>(
        this.examAttemptModel.findOne({
          studentId: actor._id,
          testId: test._id,
          status: 'IN_PROGRESS',
        }),
      );
      if (activeAttempt) {
        return;
      }
    }
    if (
      actor?._id &&
      this.mockExamSessionModel &&
      this.mockExamParticipationModel &&
      typeof this.mockExamSessionModel.find === 'function' &&
      typeof this.mockExamParticipationModel.findOne === 'function'
    ) {
      const mockSessions: any[] =
        (await this.execOptionalQuery(
          this.mockExamSessionModel.find({
            $or: [{ listeningTestId: test._id }, { readingTestId: test._id }],
          }),
        )) || [];
      const sessionIds = mockSessions
        .map((s) => extractObjectId(s?._id))
        .filter((id) => Types.ObjectId.isValid(id))
        .map((id) => new Types.ObjectId(id));
      if (sessionIds.length > 0) {
        const participation = await this.execOptionalQuery<any>(
          this.mockExamParticipationModel.findOne({
            sessionId: { $in: sessionIds },
            studentId: actor._id,
          }),
        );
        if (participation) {
          return;
        }
      }
    }
    if (
      actor?._id &&
      this.assignmentModel &&
      this.studentAssignmentModel &&
      typeof this.assignmentModel.find === 'function' &&
      typeof this.studentAssignmentModel.find === 'function'
    ) {
      const asgDocs: any[] =
        (await this.execOptionalQuery(
          this.assignmentModel.find({
            $or: [{ examTestId: test._id }, { exerciseId: test._id }],
          }),
        )) || [];
      const nowMs = Date.now();
      const openAsgIds: Types.ObjectId[] = [];
      for (const a of asgDocs) {
        if (!a) continue;
        const st = String(a.status || '').toLowerCase();
        if (!OPENABLE_STATUSES.includes(st as AssignmentStatus) || isBeforeOpening(a, nowMs)) {
          continue;
        }
        const aid = extractObjectId(a._id);
        if (Types.ObjectId.isValid(aid)) {
          openAsgIds.push(new Types.ObjectId(aid));
        }
      }
      if (openAsgIds.length > 0) {
        const saDocs: any[] =
          (await this.execOptionalQuery(
            this.studentAssignmentModel.find({
              studentId: actor._id,
              assignmentId: { $in: openAsgIds },
              status: { $ne: StudentAssignmentStatus.EXCUSED },
            }),
          )) || [];
        if (saDocs.some((sa) => sa && sa.status !== StudentAssignmentStatus.EXCUSED)) {
          return;
        }
      }
    }
    throw new ForbiddenException({
      statusCode: 403,
      error: 'Forbidden',
      code: 'MOCK_EXAM_REQUIRES_ASSIGNMENT',
      message: 'Đề thi thử (MOCK_EXAM) chỉ có thể xem khi được giáo viên giao bài.',
    });
  }

  private async assertStudentPracticeNotLocked(
    test: ExamTestDocument,
    actor: UserDocument,
  ): Promise<void> {
    if (
      isAdminActor(actor) ||
      (hasRole(actor, UserRole.TEACHER) &&
        test.createdBy &&
        extractObjectId(test.createdBy) === extractObjectId(actor._id))
    ) {
      return;
    }
    if (
      !actor?._id ||
      !this.assignmentModel ||
      !this.studentAssignmentModel ||
      typeof this.assignmentModel.find !== 'function' ||
      typeof this.studentAssignmentModel.find !== 'function'
    ) {
      return;
    }

    const asgQuery = this.assignmentModel.find({
      $or: [{ examTestId: test._id }, { exerciseId: test._id }],
    });
    const asgDocs: any[] = (await this.execOptionalQuery(asgQuery)) || [];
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

    const saQuery = this.studentAssignmentModel.find({
      studentId: actor._id,
      assignmentId: { $in: candidateAsgIds },
      status: { $ne: StudentAssignmentStatus.EXCUSED },
    });
    const saDocs: any[] = (await this.execOptionalQuery(saQuery)) || [];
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

  private checkTeacherOwnership(test: ExamTestDocument, actor: UserDocument) {
    if (isAdminActor(actor)) return;
    if (!hasRole(actor, UserRole.TEACHER)) {
      throw new ForbiddenException('Only teachers or admins can manage exam tests');
    }
    if (extractObjectId(test.createdBy) !== extractObjectId(actor._id)) {
      throw new ForbiddenException('You do not have permission to manage this exam test');
    }
  }

  private checkDraftStatus(test: ExamTestDocument) {
    if (test.status === ExamTestStatus.ARCHIVED) {
      throw new BadRequestException('Archived tests cannot be modified.');
    }
    const isQuizSkill =
      test.skill === ExamSkill.VOCABULARY || test.skill === ExamSkill.GRAMMAR;
    if (test.status !== ExamTestStatus.DRAFT && !isQuizSkill) {
      throw new BadRequestException(
        'Only DRAFT tests can be modified directly. Create a new version instead.',
      );
    }
  }

  async create(dto: CreateExamTestDto, actor: UserDocument) {
    if (!isAdminActor(actor) && !hasRole(actor, UserRole.TEACHER)) {
      throw new ForbiddenException('Students cannot create exam tests');
    }

    const isQuizSkill =
      dto.skill === ExamSkill.VOCABULARY || dto.skill === ExamSkill.GRAMMAR;
    const defaultDuration =
      dto.skill === ExamSkill.READING
        ? 3600
        : dto.skill === ExamSkill.LISTENING
          ? 1800
          : 900;

    const test = new this.examTestModel({
      title: dto.title,
      subtitle: dto.subtitle,
      skill: dto.skill,
      description: dto.description,
      difficulty: dto.difficulty || ExamDifficulty.TARGET_65,
      tags: dto.tags || [],
      examPreset: dto.examPreset,
      allowedModes:
        dto.allowedModes || (isQuizSkill ? [ExamMode.FULL] : [ExamMode.PART, ExamMode.FULL]),
      passScore: dto.passScore ?? getRuntimeAcademicSettings().passScorePercent,
      retryDurationSeconds: dto.retryDurationSeconds,
      fullDurationSeconds:
        dto.fullDurationSeconds !== undefined && dto.fullDurationSeconds !== null
          ? dto.fullDurationSeconds
          : defaultDuration,
      translationEnabled: isQuizSkill ? false : Boolean(dto.translationEnabled),
      status: ExamTestStatus.DRAFT,
      purpose: dto.purpose ?? ExamTestPurpose.PRACTICE,
      forecastQuarter: dto.forecastQuarter,
      forecastImageUrls: dto.forecastImageUrls || [],
      version: 1,
      editRevision: 1,
      parts: [],
      createdBy: actor._id,
    });

    const saved = await test.save();
    return ExamTestMapper.toTeacherDetailedTest(saved);
  }

  async findAllTeacher(actor: UserDocument, query: ExamTestQueryDto) {
    if (!isAdminActor(actor) && !hasRole(actor, UserRole.TEACHER)) {
      throw new ForbiddenException('Students cannot access teacher exam tests');
    }

    const conditions: Record<string, any>[] = [];
    if (!isAdminActor(actor)) {
      conditions.push({ createdBy: actor._id });
    }
    if (query.skill) {
      conditions.push({ skill: query.skill });
    }
    if (query.status) {
      conditions.push({ status: query.status });
    }
    if (query.purpose) {
      conditions.push({ purpose: query.purpose });
    }
    if (query.mode) {
      conditions.push({ allowedModes: query.mode });
    }
    if (query.difficulty) {
      conditions.push({ difficulty: query.difficulty });
    }
    if (query.search && query.search.trim()) {
      const term = query.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(term, 'i');
      conditions.push({
        $or: [
          { title: regex },
          { subtitle: regex },
          { description: regex },
          { tags: regex },
        ],
      });
    }

    const filter =
      conditions.length === 0
        ? {}
        : conditions.length === 1
        ? conditions[0]
        : { $and: conditions };

    const page = Math.max(1, query.page || 1);
    const limit = Math.min(100, Math.max(1, query.limit || 20));

    const [docs, total] = await Promise.all([
      this.examTestModel
        .find(filter)
        .sort({ updatedAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .exec(),
      this.examTestModel.countDocuments(filter).exec(),
    ]);

    return {
      items: docs.map((d) => ExamTestMapper.toTeacherDetailedTest(d)),
      total,
      page,
      limit,
    };
  }

  async findAllPublished(query: ExamTestQueryDto) {
    const conditions: Record<string, any>[] = [
      { status: ExamTestStatus.PUBLISHED },
      { purpose: { $ne: ExamTestPurpose.MOCK_EXAM } },
    ];
    if (query.purpose && query.purpose !== ExamTestPurpose.MOCK_EXAM) {
      conditions.push({ purpose: query.purpose });
    }
    if (query.skill) {
      conditions.push({ skill: query.skill });
    }
    if (query.mode) {
      conditions.push({ allowedModes: query.mode });
    }
    if (query.difficulty) {
      if (query.difficulty === 'TARGET_65') {
        conditions.push({
          $or: [
            { difficulty: 'TARGET_65' },
            { difficulty: { $exists: false } },
            { difficulty: null },
          ],
        });
      } else {
        conditions.push({ difficulty: query.difficulty });
      }
    }
    if (query.search && query.search.trim()) {
      const term = query.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(term, 'i');
      conditions.push({
        $or: [
          { title: regex },
          { subtitle: regex },
          { description: regex },
          { tags: regex },
        ],
      });
    }

    const filter = conditions.length === 1 ? conditions[0] : { $and: conditions };

    const page = Math.max(1, query.page || 1);
    const limit = Math.min(100, Math.max(1, query.limit || 20));

    const [docs, total] = await Promise.all([
      this.examTestModel
        .find(filter)
        .sort({ publishedAt: -1, createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .exec(),
      this.examTestModel.countDocuments(filter).exec(),
    ]);

    return {
      items: docs.map((d) => ExamTestMapper.toStudentSafeTest(d)),
      total,
      page,
      limit,
    };
  }

  async findByIdTeacher(testId: string, actor: UserDocument) {
    if (!Types.ObjectId.isValid(testId)) {
      throw new NotFoundException('Exam test not found');
    }
    const test = await this.examTestModel.findById(testId).exec();
    if (!test) {
      throw new NotFoundException('Exam test not found');
    }
    this.checkTeacherOwnership(test, actor);
    return ExamTestMapper.toTeacherDetailedTest(test);
  }

  async findByIdStudent(testId: string, actor: UserDocument) {
    if (!Types.ObjectId.isValid(testId)) {
      throw new NotFoundException('Exam test not found');
    }
    const test = await this.examTestModel.findById(testId).exec();
    if (!test) {
      throw new NotFoundException('Exam test not found');
    }
    if (test.status !== ExamTestStatus.PUBLISHED && !isAdminActor(actor)) {
      if (!hasRole(actor, UserRole.TEACHER)) {
        throw new ForbiddenException('This exam test is not available for practice');
      }
      if (extractObjectId(test.createdBy) !== extractObjectId(actor._id)) {
        throw new ForbiddenException('You do not have permission to view this draft exam test');
      }
    }
    await this.assertStudentCanViewMockExam(test, actor);
    await this.assertStudentPracticeNotLocked(test, actor);
    return ExamTestMapper.toStudentSafeTest(test);
  }

  async findPartStudent(testId: string, partId: string, actor: UserDocument) {
    if (!Types.ObjectId.isValid(testId)) {
      throw new NotFoundException('Exam test not found');
    }
    const test = await this.examTestModel.findById(testId).exec();
    if (!test) {
      throw new NotFoundException('Exam test not found');
    }
    if (test.status !== ExamTestStatus.PUBLISHED && !isAdminActor(actor)) {
      if (!hasRole(actor, UserRole.TEACHER)) {
        throw new ForbiddenException('This exam test is not available for practice');
      }
      if (extractObjectId(test.createdBy) !== extractObjectId(actor._id)) {
        throw new ForbiddenException('You do not have permission to view this draft exam test');
      }
    }

    await this.assertStudentCanViewMockExam(test, actor);
    await this.assertStudentPracticeNotLocked(test, actor);

    const part = test.parts.find((p: any) => extractObjectId(p._id) === partId);
    if (!part) {
      throw new NotFoundException('Part not found in this exam test');
    }

    return ExamTestMapper.toStudentSafePart(part);
  }

  async update(testId: string, dto: UpdateExamTestDto, actor: UserDocument) {
    if (!Types.ObjectId.isValid(testId)) {
      throw new NotFoundException('Exam test not found');
    }
    const test = await this.examTestModel.findById(testId).exec();
    if (!test) {
      throw new NotFoundException('Exam test not found');
    }
    this.checkTeacherOwnership(test, actor);
    if (test.status === ExamTestStatus.ARCHIVED) {
      throw new BadRequestException('Archived tests cannot be modified.');
    }

    if (test.status === ExamTestStatus.PUBLISHED) {
      // Explicit timing-only save. Keep the live version so prior correct answers remain valid.
      if (dto.publishedPartTimings) {
        if (test.skill !== ExamSkill.LISTENING ||
            !Number.isInteger(dto.fullDurationSeconds) || dto.fullDurationSeconds! > 10800 || dto.fullDurationSeconds! < 0 ||
            dto.retryDurationSeconds == null ||
            Object.keys(dto).some(key => (dto as any)[key] !== undefined &&
              !['publishedPartTimings', 'fullDurationSeconds', 'retryDurationSeconds'].includes(key))) {
          throw new BadRequestException('Invalid Listening timing update');
        }
        for (const timing of dto.publishedPartTimings) {
          if (!Number.isInteger(timing.durationSeconds) || timing.durationSeconds < 0 || timing.durationSeconds > 10800) {
            throw new BadRequestException('Thời gian mỗi phần phải từ 0 đến 180 phút.');
          }
          const part = test.parts.find(p => extractObjectId(p) === timing.id);
          if (!part) throw new BadRequestException('Phần nghe chưa được xuất bản.');
          part.durationSeconds = timing.durationSeconds;
          const draftPart = test.draft?.parts?.find(p => extractObjectId(p) === timing.id);
          if (draftPart) draftPart.durationSeconds = timing.durationSeconds;
        }
        const timing = { fullDurationSeconds: dto.fullDurationSeconds, retryDurationSeconds: dto.retryDurationSeconds };
        Object.assign(test, timing);
        if (test.draft) {
          Object.assign(test.draft, timing);
          test.markModified('draft');
        }
        test.editRevision = (test.editRevision || 1) + 1;
        return ExamTestMapper.toTeacherDetailedTest(await test.save());
      }
      const existingDraft: ExamTestDraftSnapshot =
        test.draft && typeof test.draft === 'object' ? { ...test.draft } : {};
      if (dto.title !== undefined) existingDraft.title = dto.title;
      if (dto.subtitle !== undefined) existingDraft.subtitle = dto.subtitle;
      if (dto.description !== undefined) existingDraft.description = dto.description;
      if (dto.difficulty !== undefined) existingDraft.difficulty = dto.difficulty;
      if (dto.tags !== undefined) existingDraft.tags = dto.tags;
      if (dto.examPreset !== undefined) existingDraft.examPreset = dto.examPreset;
      if (dto.allowedModes !== undefined) existingDraft.allowedModes = dto.allowedModes;
      if (dto.passScore !== undefined) existingDraft.passScore = dto.passScore;
      if (dto.retryDurationSeconds !== undefined) existingDraft.retryDurationSeconds = dto.retryDurationSeconds;
      if (dto.fullDurationSeconds !== undefined) {
        existingDraft.fullDurationSeconds = dto.fullDurationSeconds;
      }
      if (dto.translationEnabled !== undefined) {
        existingDraft.translationEnabled = dto.translationEnabled;
      }
      if (dto.purpose !== undefined) existingDraft.purpose = dto.purpose;
      if (dto.forecastQuarter !== undefined) {
        existingDraft.forecastQuarter = dto.forecastQuarter;
      }
      if (dto.forecastImageUrls !== undefined) {
        existingDraft.forecastImageUrls = dto.forecastImageUrls;
      }
      existingDraft.draftVersion = (test.version || 1) + 1;
      existingDraft.updatedAt = new Date();
      test.draft = existingDraft;
      test.editRevision = (test.editRevision || 1) + 1;
      if (typeof (test as any).markModified === 'function') {
        (test as any).markModified('draft');
      }
      const savedDraft = await test.save();
      return ExamTestMapper.toTeacherDetailedTest(savedDraft);
    }

    if (this.examAttemptModel && typeof this.examAttemptModel.countDocuments === 'function') {
      const attemptCount = await this.execOptionalQuery<number>(
        this.examAttemptModel.countDocuments({ testId: test._id }),
      );
      if (attemptCount > 0) {
        throw new BadRequestException(
          'Không thể thay đổi cấu trúc đề thi đã có học viên làm bài. Vui lòng tạo phiên bản mới.',
        );
      }
    }

    if (
      this.submissionModel &&
      typeof this.submissionModel.countDocuments === 'function' &&
      this.assignmentModel &&
      typeof this.assignmentModel.find === 'function'
    ) {
      const linkedAssignments: any[] =
        (await this.execOptionalQuery(
          this.assignmentModel.find({
            $or: [{ examTestId: test._id }, { exerciseId: test._id }],
          }),
        )) || [];
      if (linkedAssignments.length > 0) {
        const asgIds = linkedAssignments.map((a) => a._id);
        const subCount = await this.execOptionalQuery<number>(
          this.submissionModel.countDocuments({ assignmentId: { $in: asgIds } }),
        );
        if (subCount > 0) {
          throw new BadRequestException(
            'Không thể thay đổi cấu trúc đề thi đã có bài nộp từ học viên. Vui lòng tạo phiên bản mới.',
          );
        }
      }
    }
    if (dto.title !== undefined) test.title = dto.title;
    if (dto.subtitle !== undefined) (test as any).subtitle = dto.subtitle;
    if (dto.description !== undefined) test.description = dto.description;
    if (dto.difficulty !== undefined) (test as any).difficulty = dto.difficulty;
    if (dto.tags !== undefined) (test as any).tags = dto.tags;
    if (dto.examPreset !== undefined) test.examPreset = dto.examPreset;
    if (dto.allowedModes !== undefined) test.allowedModes = dto.allowedModes;
    if (dto.passScore !== undefined) test.passScore = dto.passScore;
    if (dto.retryDurationSeconds !== undefined) test.retryDurationSeconds = dto.retryDurationSeconds;
    if (dto.fullDurationSeconds !== undefined) test.fullDurationSeconds = dto.fullDurationSeconds;
    if (dto.translationEnabled !== undefined) test.translationEnabled = dto.translationEnabled;
    if (dto.purpose !== undefined) test.purpose = dto.purpose;
    if (dto.forecastQuarter !== undefined) test.forecastQuarter = dto.forecastQuarter;
    if (dto.forecastImageUrls !== undefined) test.forecastImageUrls = dto.forecastImageUrls;
    test.editRevision = (test.editRevision || 1) + 1;

    const saved = await test.save();
    return ExamTestMapper.toTeacherDetailedTest(saved);
  }

  async addPart(testId: string, dto: CreateExamPartDto, actor: UserDocument) {
    if (!Types.ObjectId.isValid(testId)) {
      throw new NotFoundException('Exam test not found');
    }
    const test = await this.examTestModel.findById(testId).exec();
    if (!test) {
      throw new NotFoundException('Exam test not found');
    }
    this.checkTeacherOwnership(test, actor);
    this.checkDraftStatus(test);

    // Validate part type matches skill
    if (test.skill === ExamSkill.READING && dto.type !== PartType.PASSAGE) {
      throw new BadRequestException('Reading tests only accept PASSAGE parts');
    }
    if (test.skill === ExamSkill.LISTENING && dto.type !== PartType.SECTION) {
      throw new BadRequestException('Listening tests only accept SECTION parts');
    }

    const resolvedAudioAssetId =
      dto.audioAssetId && Types.ObjectId.isValid(dto.audioAssetId)
        ? new Types.ObjectId(dto.audioAssetId)
        : undefined;
    const resolvedPlaybackUrl =
      dto.audioPlaybackUrl ||
      (dto.audioAssetId && !Types.ObjectId.isValid(dto.audioAssetId)
        ? dto.audioAssetId
        : undefined);

    const newPart: any = {
      _id: dto.id && Types.ObjectId.isValid(dto.id) ? new Types.ObjectId(dto.id) : new Types.ObjectId(),
      type: dto.type,
      ordinal: dto.ordinal,
      title: dto.title,
      contentHtml: dto.contentHtml,
      sampleTranslationHtml: dto.sampleTranslationHtml,
      minTranslationWords: dto.minTranslationWords ?? 30,
      audioAssetId: resolvedAudioAssetId,
      audioPlaybackUrl: resolvedPlaybackUrl,
      transcript: dto.transcript,
      audioAllowPause: dto.audioAllowPause ?? true,
      audioAllowSeek: dto.audioAllowSeek ?? true,
      audioMaxPlayCount: dto.audioMaxPlayCount ?? null,
      durationSeconds: dto.durationSeconds,
      questionGroups: [],
    };

    test.parts.push(newPart);
    const saved = await test.save();
    return ExamTestMapper.toTeacherDetailedTest(saved);
  }

  async updatePart(testId: string, partId: string, dto: UpdateExamPartDto, actor: UserDocument) {
    if (!Types.ObjectId.isValid(testId)) {
      throw new NotFoundException('Exam test not found');
    }
    const test = await this.examTestModel.findById(testId).exec();
    if (!test) {
      throw new NotFoundException('Exam test not found');
    }
    this.checkTeacherOwnership(test, actor);
    this.checkDraftStatus(test);

    const part = test.parts.find((p: any) => extractObjectId(p._id) === partId);
    if (!part) {
      throw new NotFoundException('Part not found');
    }

    if (dto.title !== undefined) part.title = dto.title;
    if (dto.ordinal !== undefined) part.ordinal = dto.ordinal;
    if (dto.contentHtml !== undefined) part.contentHtml = dto.contentHtml;
    if (dto.sampleTranslationHtml !== undefined) {
      part.sampleTranslationHtml = dto.sampleTranslationHtml;
    }
    if (dto.minTranslationWords !== undefined) {
      part.minTranslationWords = dto.minTranslationWords;
    }
    if (dto.audioAssetId !== undefined) {
      if (dto.audioAssetId && Types.ObjectId.isValid(dto.audioAssetId)) {
        part.audioAssetId = new Types.ObjectId(dto.audioAssetId);
      } else if (dto.audioAssetId && !dto.audioPlaybackUrl) {
        part.audioAssetId = undefined;
        part.audioPlaybackUrl = dto.audioAssetId;
      } else {
        part.audioAssetId = undefined;
      }
    }
    if (dto.audioPlaybackUrl !== undefined) part.audioPlaybackUrl = dto.audioPlaybackUrl;
    if (dto.transcript !== undefined) part.transcript = dto.transcript;
    if (dto.audioAllowPause !== undefined) part.audioAllowPause = dto.audioAllowPause;
    if (dto.audioAllowSeek !== undefined) part.audioAllowSeek = dto.audioAllowSeek;
    if (dto.audioMaxPlayCount !== undefined) part.audioMaxPlayCount = dto.audioMaxPlayCount;
    if (dto.durationSeconds !== undefined) part.durationSeconds = dto.durationSeconds;

    const saved = await test.save();
    return ExamTestMapper.toTeacherDetailedTest(saved);
  }

  async deletePart(testId: string, partId: string, actor: UserDocument) {
    if (!Types.ObjectId.isValid(testId)) {
      throw new NotFoundException('Exam test not found');
    }
    const test = await this.examTestModel.findById(testId).exec();
    if (!test) {
      throw new NotFoundException('Exam test not found');
    }
    this.checkTeacherOwnership(test, actor);
    this.checkDraftStatus(test);

    const partIndex = test.parts.findIndex((p: any) => extractObjectId(p._id) === partId);
    if (partIndex === -1) {
      throw new NotFoundException('Part not found');
    }

    test.parts.splice(partIndex, 1);
    const saved = await test.save();
    return ExamTestMapper.toTeacherDetailedTest(saved);
  }

  private mapQuestionInput(q: any, fallbackType: ExamQuestionType) {
    return {
      number: q.number,
      prompt: typeof q.prompt === 'string' ? q.prompt.trim() : '',
      type: q.type || fallbackType,
      points: q.points ?? 1,
      options: q.options,
      maxSelections: q.maxSelections,
      blankLabel: q.blankLabel?.trim() || undefined,
      referenceParagraph: q.referenceParagraph?.trim() || undefined,
      grading: q.grading,
      explanation: q.explanation?.trim() || undefined,
    };
  }

  private assertGroupQuestionsValid(
    questions: Array<{ number?: number; prompt?: string }>,
    partLabel?: string,
    groupOrder?: number,
    includeLocationPrefix = false,
  ): void {
    const issues: string[] = [];
    questions.forEach((q, idx) => {
      const qNum = q.number ?? idx + 1;
      if (!q.prompt || !q.prompt.trim()) {
        const prefix =
          includeLocationPrefix && partLabel && groupOrder
            ? `${partLabel} · Nhóm ${groupOrder} · Câu ${qNum}`
            : `Câu ${qNum}`;
        issues.push(`${prefix}: Vui lòng nhập nội dung câu hỏi.`);
      }
    });
    if (issues.length > 0) {
      throw new BadRequestException({
        statusCode: 400,
        error: 'Bad Request',
        code: 'VALIDATION_ERROR',
        message:
          issues.length === 1
            ? issues[0]
            : `Chưa thể lưu vì còn ${issues.length} mục bắt buộc chưa nhập.`,
        errors: issues,
      });
    }
  }

  private assertStructurePartsValid(
    skill: ExamSkill,
    parts: Array<{
      ordinal?: number;
      title?: string;
      questionGroups?: Array<{
        order?: number;
        questions?: Array<{ number?: number; prompt?: string }>;
      }>;
    }>,
  ): void {
    const issues: string[] = [];
    const includeLocationPrefix =
      parts.length > 1 || parts.some((p) => (p.questionGroups || []).length > 1);

    parts.forEach((p, pIdx) => {
      const ordinal = p.ordinal ?? pIdx + 1;
      const defaultName =
        skill === ExamSkill.READING
          ? `Passage ${ordinal}`
          : skill === ExamSkill.LISTENING
            ? `Section ${ordinal}`
            : `Phần ${ordinal}`;
      const partLabel = p.title?.trim() || defaultName;
      if (!p.title || !p.title.trim()) {
        issues.push(`${defaultName}: Vui lòng nhập tiêu đề phần thi.`);
      }
      (p.questionGroups || []).forEach((g, gIdx) => {
        const groupOrder = g.order ?? gIdx + 1;
        (g.questions || []).forEach((q, qIdx) => {
          const qNum = q.number ?? qIdx + 1;
          if (!q.prompt || !q.prompt.trim()) {
            const prefix = includeLocationPrefix
              ? `${partLabel} · Nhóm ${groupOrder} · Câu ${qNum}`
              : `Câu ${qNum}`;
            issues.push(`${prefix}: Vui lòng nhập nội dung câu hỏi.`);
          }
        });
      });
    });

    if (issues.length > 0) {
      throw new BadRequestException({
        statusCode: 400,
        error: 'Bad Request',
        code: 'VALIDATION_ERROR',
        message:
          issues.length === 1
            ? issues[0]
            : `Chưa thể lưu đề thi vì còn ${issues.length} mục bắt buộc chưa nhập.`,
        errors: issues,
      });
    }
  }

  async addQuestionGroup(
    testId: string,
    partId: string,
    dto: CreateQuestionGroupDto,
    actor: UserDocument,
  ) {
    if (!Types.ObjectId.isValid(testId)) {
      throw new NotFoundException('Exam test not found');
    }
    const test = await this.examTestModel.findById(testId).exec();
    if (!test) {
      throw new NotFoundException('Exam test not found');
    }
    this.checkTeacherOwnership(test, actor);
    this.checkDraftStatus(test);

    const part = test.parts.find((p: any) => extractObjectId(p._id) === partId);
    if (!part) {
      throw new NotFoundException('Part not found in this test');
    }

    const mappedQuestions = dto.questions.map((q) => this.mapQuestionInput(q, dto.type));
    this.assertGroupQuestionsValid(
      mappedQuestions,
      part.title?.trim(),
      dto.order,
      Boolean(test.parts.length > 1 || (part.questionGroups || []).length > 0),
    );

    const newGroup: any = {
      _id: new Types.ObjectId(),
      type: dto.type,
      title: dto.title,
      instruction: dto.instruction,
      order: dto.order,
      sharedOptions: dto.sharedOptions,
      maxWords: dto.maxWords,
      maxSelections: dto.maxSelections,
      diagramImageUrl: dto.diagramImageUrl,
      summaryTemplateHtml: dto.summaryTemplateHtml,
      questions: mappedQuestions,
    };

    part.questionGroups.push(newGroup);
    const saved = await test.save();
    return ExamTestMapper.toTeacherDetailedTest(saved);
  }

  async updateQuestionGroup(
    testId: string,
    groupId: string,
    dto: UpdateQuestionGroupDto,
    actor: UserDocument,
  ) {
    if (!Types.ObjectId.isValid(testId)) {
      throw new NotFoundException('Exam test not found');
    }
    const test = await this.examTestModel.findById(testId).exec();
    if (!test) {
      throw new NotFoundException('Exam test not found');
    }
    this.checkTeacherOwnership(test, actor);
    this.checkDraftStatus(test);

    let targetGroup: any = null;
    for (const p of test.parts) {
      const g = (p.questionGroups || []).find((gr: any) => extractObjectId(gr._id) === groupId);
      if (g) {
        targetGroup = g;
        break;
      }
    }

    if (!targetGroup) {
      throw new NotFoundException('Question group not found');
    }

    if (dto.title !== undefined) targetGroup.title = dto.title;
    if (dto.instruction !== undefined) targetGroup.instruction = dto.instruction;
    if (dto.type !== undefined) targetGroup.type = dto.type;
    if (dto.order !== undefined) targetGroup.order = dto.order;
    if (dto.sharedOptions !== undefined) targetGroup.sharedOptions = dto.sharedOptions;
    if (dto.maxWords !== undefined) targetGroup.maxWords = dto.maxWords;
    if (dto.maxSelections !== undefined) targetGroup.maxSelections = dto.maxSelections;
    if (dto.diagramImageUrl !== undefined) targetGroup.diagramImageUrl = dto.diagramImageUrl;
    if (dto.summaryTemplateHtml !== undefined) targetGroup.summaryTemplateHtml = dto.summaryTemplateHtml;
    if (dto.questions !== undefined) {
      const mappedQuestions = dto.questions.map((q) =>
        this.mapQuestionInput(q, targetGroup.type),
      );
      this.assertGroupQuestionsValid(mappedQuestions);
      targetGroup.questions = mappedQuestions;
    }

    const saved = await test.save();
    return ExamTestMapper.toTeacherDetailedTest(saved);
  }

  async deleteQuestionGroup(testId: string, groupId: string, actor: UserDocument) {
    if (!Types.ObjectId.isValid(testId)) {
      throw new NotFoundException('Exam test not found');
    }
    const test = await this.examTestModel.findById(testId).exec();
    if (!test) {
      throw new NotFoundException('Exam test not found');
    }
    this.checkTeacherOwnership(test, actor);
    this.checkDraftStatus(test);

    let removed = false;
    for (const part of test.parts || []) {
      const idx = (part.questionGroups || []).findIndex(
        (gr: any) => extractObjectId(gr._id) === groupId,
      );
      if (idx !== -1) {
        part.questionGroups.splice(idx, 1);
        removed = true;
        break;
      }
    }

    if (!removed) {
      throw new NotFoundException('Question group not found');
    }

    const saved = await test.save();
    return ExamTestMapper.toTeacherDetailedTest(saved);
  }

  async replaceStructure(
    testId: string,
    dto: ReplaceExamStructureDto,
    actor: UserDocument,
  ) {
    if (!Types.ObjectId.isValid(testId)) {
      throw new NotFoundException('Exam test not found');
    }
    const test = await this.examTestModel.findById(testId).exec();
    if (!test) {
      throw new NotFoundException('Exam test not found');
    }
    this.checkTeacherOwnership(test, actor);
    if (test.status === ExamTestStatus.ARCHIVED) {
      throw new BadRequestException('Archived tests cannot be modified.');
    }

    if (this.examAttemptModel && typeof this.examAttemptModel.countDocuments === 'function') {
      const attemptCount = await this.execOptionalQuery<number>(
        this.examAttemptModel.countDocuments({ testId: test._id }),
      );
      if (attemptCount > 0) {
        throw new BadRequestException(
          'Không thể thay đổi cấu trúc đề thi đã có học viên làm bài. Vui lòng tạo phiên bản mới.',
        );
      }
    }

    if (
      this.submissionModel &&
      typeof this.submissionModel.countDocuments === 'function' &&
      this.assignmentModel &&
      typeof this.assignmentModel.find === 'function'
    ) {
      const linkedAssignments: any[] =
        (await this.execOptionalQuery(
          this.assignmentModel.find({
            $or: [{ examTestId: test._id }, { exerciseId: test._id }],
          }),
        )) || [];
      if (linkedAssignments.length > 0) {
        const asgIds = linkedAssignments.map((a) => a._id);
        const subCount = await this.execOptionalQuery<number>(
          this.submissionModel.countDocuments({ assignmentId: { $in: asgIds } }),
        );
        if (subCount > 0) {
          throw new BadRequestException(
            'Không thể thay đổi cấu trúc đề thi đã có bài nộp từ học viên. Vui lòng tạo phiên bản mới.',
          );
        }
      }
    }
    const existingPartIds = new Set<string>();
    const existingGroupIds = new Set<string>();
    for (const sourceParts of [test.parts || [], test.draft?.parts || []]) {
      for (const p of sourceParts) {
        existingPartIds.add(extractObjectId((p as any)._id));
        for (const g of p.questionGroups || []) {
          existingGroupIds.add(extractObjectId((g as any)._id));
        }
      }
    }

    const usedPartIds = new Set<string>();
    const usedGroupIds = new Set<string>();

    const nextParts = (dto.parts || []).map((pDto, pIdx) => {
      if (test.skill === ExamSkill.READING && pDto.type !== PartType.PASSAGE) {
        throw new BadRequestException('Reading tests only accept PASSAGE parts');
      }
      if (test.skill === ExamSkill.LISTENING && pDto.type !== PartType.SECTION) {
        throw new BadRequestException('Listening tests only accept SECTION parts');
      }

      const canPreservePartId =
        Boolean(pDto.id) &&
        Types.ObjectId.isValid(pDto.id!) &&
        existingPartIds.has(pDto.id!) &&
        !usedPartIds.has(pDto.id!);
      if (canPreservePartId) {
        usedPartIds.add(pDto.id!);
      }
      const partObjectId = canPreservePartId
        ? new Types.ObjectId(pDto.id!)
        : new Types.ObjectId();

      const resolvedAudioAssetId =
        pDto.audioAssetId && Types.ObjectId.isValid(pDto.audioAssetId)
          ? new Types.ObjectId(pDto.audioAssetId)
          : undefined;
      const resolvedPlaybackUrl =
        pDto.audioPlaybackUrl ||
        (pDto.audioAssetId && !Types.ObjectId.isValid(pDto.audioAssetId)
          ? pDto.audioAssetId
          : undefined);

      const questionGroups = (pDto.questionGroups || []).map((gDto, gIdx) => {
        const canPreserveGroupId =
          Boolean(gDto.id) &&
          Types.ObjectId.isValid(gDto.id!) &&
          existingGroupIds.has(gDto.id!) &&
          !usedGroupIds.has(gDto.id!);
        if (canPreserveGroupId) {
          usedGroupIds.add(gDto.id!);
        }
        const groupObjectId = canPreserveGroupId
          ? new Types.ObjectId(gDto.id!)
          : new Types.ObjectId();

        return {
          _id: groupObjectId,
          type: gDto.type,
          title: gDto.title,
          instruction: gDto.instruction,
          order: gDto.order ?? gIdx + 1,
          sharedOptions: gDto.sharedOptions,
          maxWords: gDto.maxWords,
          maxSelections: gDto.maxSelections,
          diagramImageUrl: gDto.diagramImageUrl,
          summaryTemplateHtml: gDto.summaryTemplateHtml,
          questions: (gDto.questions || []).map((q) =>
            this.mapQuestionInput(q, gDto.type),
          ),
        };
      });

      return {
        _id: partObjectId,
        type: pDto.type,
        ordinal: pDto.ordinal ?? pIdx + 1,
        title: pDto.title,
        contentHtml: pDto.contentHtml,
        sampleTranslationHtml: pDto.sampleTranslationHtml,
        minTranslationWords: pDto.minTranslationWords ?? 30,
        audioAssetId: resolvedAudioAssetId,
        audioPlaybackUrl: resolvedPlaybackUrl,
        transcript: pDto.transcript,
        audioAllowPause: pDto.audioAllowPause ?? true,
        audioAllowSeek: pDto.audioAllowSeek ?? true,
        audioMaxPlayCount: pDto.audioMaxPlayCount ?? null,
        durationSeconds: pDto.durationSeconds,
        questionGroups,
      };
    });

    this.assertStructurePartsValid(test.skill, nextParts);

    if (test.status === ExamTestStatus.PUBLISHED) {
      const totalReplacementQuestions = nextParts.reduce(
        (sum, p) =>
          sum +
          (p.questionGroups || []).reduce(
            (gSum, g) => gSum + (g.questions || []).length,
            0,
          ),
        0,
      );
      if (nextParts.length === 0 || totalReplacementQuestions === 0) {
        throw new BadRequestException(
          'Published exam structure must retain at least one part and one question.',
        );
      }
      const existingDraft: ExamTestDraftSnapshot =
        test.draft && typeof test.draft === 'object' ? { ...test.draft } : {};
      existingDraft.parts = nextParts as any;
      existingDraft.draftVersion = (test.version || 1) + 1;
      existingDraft.updatedAt = new Date();
      test.draft = existingDraft;
      test.editRevision = (test.editRevision || 1) + 1;
      if (typeof (test as any).markModified === 'function') {
        (test as any).markModified('draft');
      }
      const savedDraft = await test.save();
      return ExamTestMapper.toTeacherDetailedTest(savedDraft);
    }

    test.parts = nextParts as any;
    test.editRevision = (test.editRevision || 1) + 1;
    const saved = await test.save();
    return ExamTestMapper.toTeacherDetailedTest(saved);
  }

  private clonePartsSnapshot(parts: any[]): ExamPart[] {
    return (parts || []).map((p: any) => {
      const rawP = typeof p?.toObject === 'function' ? p.toObject() : p;
      return {
        ...rawP,
        questionGroups: (rawP.questionGroups || []).map((g: any) => {
          const rawG = typeof g?.toObject === 'function' ? g.toObject() : g;
          return {
            ...rawG,
            sharedOptions: Array.isArray(rawG.sharedOptions)
              ? rawG.sharedOptions.map((o: any) => ({ ...(typeof o?.toObject === 'function' ? o.toObject() : o) }))
              : rawG.sharedOptions,
            questions: (rawG.questions || []).map((q: any) => {
              const rawQ = typeof q?.toObject === 'function' ? q.toObject() : q;
              return {
                ...rawQ,
                options: Array.isArray(rawQ.options)
                  ? rawQ.options.map((o: any) => ({ ...(typeof o?.toObject === 'function' ? o.toObject() : o) }))
                  : rawQ.options,
                grading: rawQ.grading
                  ? {
                      ...rawQ.grading,
                      acceptedKeys: Array.isArray(rawQ.grading.acceptedKeys)
                        ? [...rawQ.grading.acceptedKeys]
                        : [],
                    }
                  : rawQ.grading,
              };
            }),
          };
        }),
      };
    });
  }

  private buildVersionSnapshot(test: ExamTestDocument): ExamTestVersionSnapshot {
    return {
      version: test.version || 1,
      title: test.title,
      subtitle: test.subtitle,
      description: test.description,
      difficulty: test.difficulty,
      tags: Array.isArray(test.tags) ? [...test.tags] : [],
      examPreset: test.examPreset,
      allowedModes: Array.isArray(test.allowedModes) ? [...test.allowedModes] : [],
      passScore: test.passScore,
      retryDurationSeconds: test.retryDurationSeconds,
      fullDurationSeconds: test.fullDurationSeconds,
      translationEnabled: test.translationEnabled,
      purpose: test.purpose ?? ExamTestPurpose.PRACTICE,
      forecastQuarter: test.forecastQuarter,
      forecastImageUrls: Array.isArray(test.forecastImageUrls) ? [...test.forecastImageUrls] : [],
      parts: this.clonePartsSnapshot(test.parts || []),
      archivedAt: new Date(),
    };
  }

  private mergeDraftView(test: ExamTestDocument): any {
    if (!test.draft || typeof test.draft !== 'object') {
      return test;
    }
    const raw = typeof (test as any).toObject === 'function' ? (test as any).toObject() : test;
    return {
      ...raw,
      ...test.draft,
      _id: test._id,
      version: test.version,
      status: test.status,
      parts: test.draft.parts ?? raw.parts,
    };
  }

  async archiveTest(testId: string, actor: UserDocument) {
    if (!Types.ObjectId.isValid(testId)) {
      throw new NotFoundException('Exam test not found');
    }
    const test = await this.examTestModel.findById(testId).exec();
    if (!test) {
      throw new NotFoundException('Exam test not found');
    }
    this.checkTeacherOwnership(test, actor);

    test.status = ExamTestStatus.ARCHIVED;
    const saved = await test.save();
    return ExamTestMapper.toTeacherDetailedTest(saved);
  }

  async validateTest(testId: string, actor: UserDocument) {
    if (!Types.ObjectId.isValid(testId)) {
      throw new NotFoundException('Exam test not found');
    }
    const test = await this.examTestModel.findById(testId).exec();
    if (!test) {
      throw new NotFoundException('Exam test not found');
    }
    this.checkTeacherOwnership(test, actor);

    const effectiveTest = this.mergeDraftView(test);
    const errors: string[] = [];
    if (!effectiveTest.parts || effectiveTest.parts.length === 0) {
      errors.push('Đề thi cần có ít nhất 1 phần thi (Passage hoặc Section) trước khi xuất bản.');
    }

    const seenNumbers = new Set<number>();
    let totalQuestions = 0;

    const isQuizSkill =
      effectiveTest.skill === ExamSkill.VOCABULARY || effectiveTest.skill === ExamSkill.GRAMMAR;
    const hasMultipleParts = (effectiveTest.parts || []).length > 1;

    for (const p of effectiveTest.parts || []) {
      const defaultPartName =
        effectiveTest.skill === ExamSkill.READING
          ? `Passage ${p.ordinal}`
          : effectiveTest.skill === ExamSkill.LISTENING
            ? `Section ${p.ordinal}`
            : `Phần ${p.ordinal}`;
      const partLabel = p.title?.trim() || defaultPartName;

      if (effectiveTest.skill === ExamSkill.READING && !p.contentHtml?.trim()) {
        errors.push(`${partLabel}: Vui lòng nhập nội dung bài đọc.`);
      }
      if (effectiveTest.skill === ExamSkill.LISTENING && !p.audioAssetId && !p.audioPlaybackUrl) {
        errors.push(`${partLabel}: Vui lòng tải lên hoặc gắn tệp âm thanh (Audio) cho phần nghe.`);
      }

      let partQuestions = 0;
      for (const g of p.questionGroups || []) {
        for (const q of g.questions || []) {
          totalQuestions++;
          partQuestions++;
          const qLabel = hasMultipleParts
            ? `${partLabel} · Câu ${q.number}`
            : `Câu ${q.number}`;

          if (seenNumbers.has(q.number)) {
            errors.push(`${qLabel}: Số thứ tự câu hỏi đang bị trùng lặp trong đề.`);
          }
          seenNumbers.add(q.number);

          if (isQuizSkill) {
            if (!q.prompt || !q.prompt.trim()) {
              errors.push(`${qLabel}: Vui lòng nhập nội dung câu hỏi.`);
            }
            const validOptions = (q.options || []).filter((o: any) => o?.text?.trim());
            if (validOptions.length < 2) {
              errors.push(`${qLabel}: Cần nhập ít nhất 2 lựa chọn đáp án.`);
            }
          }

          if (!q.grading || !q.grading.acceptedKeys || q.grading.acceptedKeys.length === 0) {
            errors.push(
              isQuizSkill
                ? `${qLabel}: Vui lòng chọn đáp án đúng cho câu hỏi.`
                : `${qLabel}: Vui lòng nhập đáp án đúng cho câu hỏi.`,
            );
          }
          if (q.points === undefined || q.points <= 0) {
            errors.push(`${qLabel}: Điểm số của câu hỏi phải lớn hơn 0.`);
          }
        }
      }

      if (partQuestions === 0) {
        errors.push(`${partLabel}: Phần thi này chưa có câu hỏi nào.`);
      }
    }

    if (totalQuestions === 0 && effectiveTest.parts && effectiveTest.parts.length > 0) {
      errors.push('Đề thi hiện chưa có câu hỏi nào. Vui lòng thêm ít nhất 1 câu hỏi.');
    }

    return {
      testId,
      isValid: errors.length === 0,
      valid: errors.length === 0,
      totalQuestions,
      errors,
    };
  }

  async preview(testId: string, actor: UserDocument, mode?: ExamMode, partId?: string) {
    if (!Types.ObjectId.isValid(testId)) {
      throw new NotFoundException('Exam test not found');
    }
    const test = await this.examTestModel.findById(testId).exec();
    if (!test) {
      throw new NotFoundException('Exam test not found');
    }
    this.checkTeacherOwnership(test, actor);

    const effectiveTest = this.mergeDraftView(test);

    if (mode === ExamMode.PART && partId) {
      const part = (effectiveTest.parts || []).find((p: any) => extractObjectId(p._id) === partId);
      if (!part) {
        throw new NotFoundException('Part not found');
      }
      return ExamTestMapper.toStudentSafePart(part);
    }

    return ExamTestMapper.toStudentSafeFullTest(effectiveTest);
  }

  async publish(testId: string, actor: UserDocument) {
    if (!Types.ObjectId.isValid(testId)) {
      throw new NotFoundException('Exam test not found');
    }
    const test = await this.examTestModel.findById(testId).exec();
    if (!test) {
      throw new NotFoundException('Exam test not found');
    }
    this.checkTeacherOwnership(test, actor);

    const validation = await this.validateTest(testId, actor);
    if (!validation.isValid) {
      throw new UnprocessableEntityException({
        statusCode: 422,
        error: 'Unprocessable Entity',
        code: 'EXAM_PUBLISH_VALIDATION_FAILED',
        message:
          validation.errors.length > 0
            ? `Chưa thể xuất bản đề thi vì còn ${validation.errors.length} mục cần hoàn thiện.`
            : 'Đề thi chưa đủ điều kiện xuất bản.',
        errors: validation.errors,
      });
    }

    if (test.status === ExamTestStatus.PUBLISHED) {
      if (test.draft && typeof test.draft === 'object') {
        const snapshot = this.buildVersionSnapshot(test);
        const existingSnapshots = Array.isArray(test.versionSnapshots) ? test.versionSnapshots : [];
        test.versionSnapshots = [
          ...existingSnapshots.filter((s: any) => s?.version !== snapshot.version),
          snapshot,
        ];

        const d = test.draft;
        if (d.title !== undefined) test.title = d.title;
        if (d.subtitle !== undefined) test.subtitle = d.subtitle;
        if (d.description !== undefined) test.description = d.description;
        if (d.difficulty !== undefined) test.difficulty = d.difficulty;
        if (d.tags !== undefined) test.tags = d.tags;
        if (d.examPreset !== undefined) test.examPreset = d.examPreset;
        if (d.allowedModes !== undefined) test.allowedModes = d.allowedModes;
        if (d.passScore !== undefined) test.passScore = d.passScore;
        if (d.retryDurationSeconds !== undefined) test.retryDurationSeconds = d.retryDurationSeconds;
        if (d.fullDurationSeconds !== undefined) test.fullDurationSeconds = d.fullDurationSeconds;
        if (d.translationEnabled !== undefined) test.translationEnabled = d.translationEnabled;
        if (d.purpose !== undefined) test.purpose = d.purpose;
        if (d.forecastQuarter !== undefined) test.forecastQuarter = d.forecastQuarter;
        if (d.forecastImageUrls !== undefined) test.forecastImageUrls = d.forecastImageUrls;
        if (d.parts !== undefined) test.parts = d.parts as any;

        test.version = (test.version || 1) + 1;
        test.editRevision = (test.editRevision || 1) + 1;
        test.draft = undefined;
        if (typeof (test as any).set === 'function') {
          (test as any).set('draft', undefined);
        }
        if (typeof (test as any).markModified === 'function') {
          (test as any).markModified('versionSnapshots');
          (test as any).markModified('draft');
        }
      }
      if (!test.publishedAt) {
        test.publishedAt = new Date();
      }
      const saved = await test.save();
      return ExamTestMapper.toTeacherDetailedTest(saved);
    }

    test.publishedAt = new Date();
    test.status = ExamTestStatus.PUBLISHED;
    test.draft = undefined;
    if (typeof (test as any).set === 'function') {
      (test as any).set('draft', undefined);
    }
    if (typeof (test as any).markModified === 'function') {
      (test as any).markModified('draft');
    }
    const saved = await test.save();
    return ExamTestMapper.toTeacherDetailedTest(saved);
  }

  async newVersion(testId: string, actor: UserDocument) {
    if (!Types.ObjectId.isValid(testId)) {
      throw new NotFoundException('Exam test not found');
    }
    const original = await this.examTestModel.findById(testId).exec();
    if (!original) {
      throw new NotFoundException('Exam test not found');
    }
    this.checkTeacherOwnership(original, actor);

    const raw: any = original.toObject();
    delete raw._id;
    delete raw.createdAt;
    delete raw.updatedAt;

    // Deep clone parts and give them fresh IDs, recording oldPartId -> newPartId mapping
    const partIdMap = new Map<string, string>();
    const clonedParts = (raw.parts || []).map((p: any) => {
      const oldPartId = p?._id ? extractObjectId(p._id) : '';
      const partId = new Types.ObjectId();
      if (oldPartId) {
        partIdMap.set(oldPartId, partId.toHexString());
      }
      const questionGroups = (p.questionGroups || []).map((g: any) => ({
        ...g,
        _id: new Types.ObjectId(),
        questions: (g.questions || []).map((q: any) => ({ ...q })),
      }));
      return {
        ...p,
        _id: partId,
        questionGroups,
      };
    });

    const newDraft = new this.examTestModel({
      ...raw,
      title: `${original.title} (v${original.version + 1})`,
      version: original.version + 1,
      status: ExamTestStatus.DRAFT,
      parts: clonedParts,
      createdBy: actor._id,
      publishedAt: undefined,
    });

    const saved = await newDraft.save();

    if (
      this.passageVocabModel &&
      partIdMap.size > 0 &&
      typeof this.passageVocabModel.find === 'function' &&
      typeof this.passageVocabModel.insertMany === 'function'
    ) {
      const findQuery = this.passageVocabModel.find({
        passageId: { $in: Array.from(partIdMap.keys()) },
      });
      const sortedQuery =
        typeof (findQuery as any)?.sort === 'function'
          ? (findQuery as any).sort({ order: 1, createdAt: 1 })
          : findQuery;
      const existingVocabs: any[] = (await this.execOptionalQuery(sortedQuery)) || [];
      if (existingVocabs.length > 0) {
        const clonedVocabs = existingVocabs
          .map((v) => {
            const rawV = typeof v.toObject === 'function' ? v.toObject() : v;
            const newPassageId = partIdMap.get(String(rawV.passageId));
            if (!newPassageId) return null;
            return {
              passageId: newPassageId,
              testId: saved._id,
              partNumber: rawV.partNumber,
              word: rawV.word,
              normalizedWord: rawV.normalizedWord || String(rawV.word || '').trim().toLowerCase(),
              partOfSpeech: rawV.partOfSpeech,
              ipa: rawV.ipa,
              meaningVi: rawV.meaningVi,
              paraphraseNote: rawV.paraphraseNote,
              contextSentence: rawV.contextSentence,
              order: rawV.order ?? 0,
              createdBy: actor._id,
            };
          })
          .filter(Boolean);
        if (clonedVocabs.length > 0) {
          await this.passageVocabModel.insertMany(clonedVocabs);
        }
      }
    }

    return ExamTestMapper.toTeacherDetailedTest(saved);
  }

  async deleteTest(testId: string, actor: UserDocument) {
    if (!Types.ObjectId.isValid(testId)) {
      throw new NotFoundException('Exam test not found');
    }
    const test = await this.examTestModel.findById(testId).exec();
    if (!test) {
      throw new NotFoundException('Exam test not found');
    }
    this.checkTeacherOwnership(test, actor);

    if (this.assignmentModel && typeof this.assignmentModel.countDocuments === 'function') {
      const assignmentCount = await this.execOptionalQuery<number>(
        this.assignmentModel.countDocuments({
          $or: [{ examTestId: test._id }, { exerciseId: test._id }],
        }),
      );
      if (assignmentCount > 0) {
        throw new BadRequestException(
          'Không thể xóa đề thi đã được giao trong bài tập. Bạn có thể lưu trữ đề này thay vì xóa.',
        );
      }
    }

    if (this.examAttemptModel) {
      const attemptCount = await this.examAttemptModel
        .countDocuments({ testId: test._id })
        .exec();
      if (attemptCount > 0) {
        throw new BadRequestException(
          'Không thể xóa đề thi đã có học viên làm bài. Bạn có thể lưu trữ đề này thay vì xóa.',
        );
      }
    }

    const partIds = (test.parts || []).map((p: any) => extractObjectId(p._id)).filter(Boolean);
    await this.examTestModel.findByIdAndDelete(testId).exec();

    if (this.passageVocabModel && typeof this.passageVocabModel.deleteMany === 'function') {
      const delQuery = this.passageVocabModel.deleteMany({
        $or: [
          { testId: test._id },
          ...(partIds.length > 0 ? [{ passageId: { $in: partIds } }] : []),
        ],
      });
      await this.execOptionalQuery(delQuery);
    }

    return { ok: true, message: 'Đã xóa đề thi thành công', testId };
  }
}
