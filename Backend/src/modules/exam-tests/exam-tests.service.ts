import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  ConflictException,
  UnprocessableEntityException,
  Optional,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  ExamTest,
  ExamTestDocument,
  ExamPart,
  QuestionGroup,
} from 'src/database/schemas/exam-test.schema';
import { ExamAttempt, ExamAttemptDocument } from 'src/database/schemas/exam-attempt.schema';
import { UserDocument } from 'src/database/schemas/user.schema';
import {
  ExamSkill,
  ExamMode,
  ExamDifficulty,
  ExamTestStatus,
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

@Injectable()
export class ExamTestsService {
  constructor(
    @InjectModel(ExamTest.name)
    private examTestModel: Model<ExamTestDocument>,
    @Optional()
    @InjectModel(ExamAttempt.name)
    private examAttemptModel?: Model<ExamAttemptDocument>,
  ) {}

  private checkTeacherOwnership(test: ExamTestDocument, actor: UserDocument) {
    if (actor.role === UserRole.ADMIN) return;
    if (actor.role !== UserRole.TEACHER) {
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
    if (actor.role === UserRole.STUDENT) {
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
      fullDurationSeconds:
        dto.fullDurationSeconds !== undefined && dto.fullDurationSeconds !== null
          ? dto.fullDurationSeconds
          : defaultDuration,
      translationEnabled: isQuizSkill ? false : Boolean(dto.translationEnabled),
      status: ExamTestStatus.DRAFT,
      version: 1,
      parts: [],
      createdBy: actor._id,
    });

    const saved = await test.save();
    return ExamTestMapper.toTeacherDetailedTest(saved);
  }

  async findAllTeacher(actor: UserDocument, query: ExamTestQueryDto) {
    if (actor.role === UserRole.STUDENT) {
      throw new ForbiddenException('Students cannot access teacher exam tests');
    }

    const conditions: Record<string, any>[] = [];
    if (actor.role === UserRole.TEACHER) {
      conditions.push({ createdBy: actor._id });
    }
    if (query.skill) {
      conditions.push({ skill: query.skill });
    }
    if (query.status) {
      conditions.push({ status: query.status });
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
    const conditions: Record<string, any>[] = [{ status: ExamTestStatus.PUBLISHED }];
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
    if (test.status !== ExamTestStatus.PUBLISHED) {
      if (actor.role === UserRole.STUDENT) {
        throw new ForbiddenException('This exam test is not available for practice');
      }
      if (
        actor.role === UserRole.TEACHER &&
        extractObjectId(test.createdBy) !== extractObjectId(actor._id)
      ) {
        throw new ForbiddenException('You do not have permission to view this draft exam test');
      }
    }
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
    if (test.status !== ExamTestStatus.PUBLISHED) {
      if (actor.role === UserRole.STUDENT) {
        throw new ForbiddenException('This exam test is not available for practice');
      }
      if (
        actor.role === UserRole.TEACHER &&
        extractObjectId(test.createdBy) !== extractObjectId(actor._id)
      ) {
        throw new ForbiddenException('You do not have permission to view this draft exam test');
      }
    }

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
    if (dto.title !== undefined) test.title = dto.title;
    if (dto.subtitle !== undefined) (test as any).subtitle = dto.subtitle;
    if (dto.description !== undefined) test.description = dto.description;
    if (dto.difficulty !== undefined) (test as any).difficulty = dto.difficulty;
    if (dto.tags !== undefined) (test as any).tags = dto.tags;
    if (dto.examPreset !== undefined) test.examPreset = dto.examPreset;
    if (dto.allowedModes !== undefined) test.allowedModes = dto.allowedModes;
    if (dto.passScore !== undefined) test.passScore = dto.passScore;
    if (dto.fullDurationSeconds !== undefined) test.fullDurationSeconds = dto.fullDurationSeconds;
    if (dto.translationEnabled !== undefined) test.translationEnabled = dto.translationEnabled;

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
    const existingPartIds = new Set<string>();
    const existingGroupIds = new Set<string>();
    for (const p of test.parts || []) {
      existingPartIds.add(extractObjectId((p as any)._id));
      for (const g of p.questionGroups || []) {
        existingGroupIds.add(extractObjectId((g as any)._id));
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
      test.version = (test.version || 1) + 1;
    }

    test.parts = nextParts as any;
    const saved = await test.save();
    return ExamTestMapper.toTeacherDetailedTest(saved);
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

    const errors: string[] = [];
    if (!test.parts || test.parts.length === 0) {
      errors.push('Đề thi cần có ít nhất 1 phần thi (Passage hoặc Section) trước khi xuất bản.');
    }

    const seenNumbers = new Set<number>();
    let totalQuestions = 0;

    const isQuizSkill =
      test.skill === ExamSkill.VOCABULARY || test.skill === ExamSkill.GRAMMAR;
    const hasMultipleParts = (test.parts || []).length > 1;

    for (const p of test.parts || []) {
      const defaultPartName =
        test.skill === ExamSkill.READING
          ? `Passage ${p.ordinal}`
          : test.skill === ExamSkill.LISTENING
            ? `Section ${p.ordinal}`
            : `Phần ${p.ordinal}`;
      const partLabel = p.title?.trim() || defaultPartName;

      if (test.skill === ExamSkill.READING && !p.contentHtml?.trim()) {
        errors.push(`${partLabel}: Vui lòng nhập nội dung bài đọc.`);
      }
      if (test.skill === ExamSkill.LISTENING && !p.audioAssetId && !p.audioPlaybackUrl) {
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

    if (totalQuestions === 0 && test.parts && test.parts.length > 0) {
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

    if (mode === ExamMode.PART && partId) {
      const part = test.parts.find((p: any) => extractObjectId(p._id) === partId);
      if (!part) {
        throw new NotFoundException('Part not found');
      }
      return ExamTestMapper.toStudentSafePart(part);
    }

    return ExamTestMapper.toStudentSafeFullTest(test);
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

    test.status = ExamTestStatus.PUBLISHED;
    if (!test.publishedAt) {
      test.publishedAt = new Date();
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

    // Deep clone parts and give them fresh IDs
    const clonedParts = (raw.parts || []).map((p: any) => {
      const partId = new Types.ObjectId();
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

    await this.examTestModel.findByIdAndDelete(testId).exec();
    return { ok: true, message: 'Đã xóa đề thi thành công', testId };
  }
}
