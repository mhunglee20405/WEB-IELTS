import { isBeforeOpening, OPENABLE_STATUSES } from 'src/common/utils/assignment-window';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  PassageVocab,
  PassageVocabDocument,
  VocabPartOfSpeech,
} from 'src/database/schemas/passage-vocab.schema';
import {
  UserVocabNotebook,
  UserVocabNotebookDocument,
  VocabReviewStatus,
} from 'src/database/schemas/user-vocab-notebook.schema';
import { ExamTest, ExamTestDocument } from 'src/database/schemas/exam-test.schema';
import { Assignment, AssignmentDocument } from 'src/database/schemas/assignment.schema';
import {
  StudentAssignment,
  StudentAssignmentDocument,
} from 'src/database/schemas/student-assignment.schema';
import {
  AssignmentStatus,
  ExamSkill,
  ExamTestStatus,
  PartType,
  StudentAssignmentStatus,
  UserRole,
} from 'src/database/schemas/enums';
import { getRuntimeAcademicSettings } from 'src/common/constants';
import { UserDocument } from 'src/database/schemas/user.schema';
import { hasRole, isAdminActor } from 'src/common/utils/role.util';
import { formatVnDateTime } from 'src/common/utils/timezone.util';
import { extractObjectId } from 'src/modules/exam-tests/mappers/exam-test.mapper';
import {
  BulkSaveUserVocabDto,
  CreatePassageVocabItemDto,
  CreateUserVocabDto,
  SyncPassageVocabDto,
  UpdatePassageVocabItemDto,
  UpdateUserVocabDto,
  UpdateUserVocabStatusDto,
  UserVocabQueryDto,
} from './dto/vocabulary.dto';

const NAMED_HTML_ENTITIES: Record<string, string> = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  lsquo: "'",
  rsquo: "'",
  sbquo: "'",
  ldquo: '"',
  rdquo: '"',
  bdquo: '"',
  ndash: '-',
  mdash: '-',
  minus: '-',
  hellip: '...',
  shy: '',
  eacute: 'é',
  egrave: 'è',
  ecirc: 'ê',
  euml: 'ë',
  aacute: 'á',
  agrave: 'à',
  acirc: 'â',
  auml: 'ä',
  iacute: 'í',
  icirc: 'î',
  iuml: 'ï',
  oacute: 'ó',
  ocirc: 'ô',
  ouml: 'ö',
  uacute: 'ú',
  ucirc: 'û',
  uuml: 'ü',
  ccedil: 'ç',
  ntilde: 'ñ',
  pound: '£',
  euro: '€',
  yen: '¥',
  cent: '¢',
  copy: '©',
  reg: '®',
  deg: '°',
  times: '×',
  divide: '÷',
};

const BLOCK_OR_BREAK_TAG_REGEX =
  /<\/?(?:address|article|aside|blockquote|br|caption|dd|div|dl|dt|figcaption|figure|footer|form|h[1-6]|header|hr|li|main|nav|ol|p|pre|section|table|tbody|td|tfoot|th|thead|tr|ul)\b(?:"[^"]*"|'[^']*'|[^'">])*>/gi;

function decodeHtmlEntities(raw: string): string {
  return raw.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]*);/g, (full, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const code = Number.parseInt(entity.slice(2), 16);
      if (Number.isInteger(code) && code > 0 && code <= 0x10ffff) {
        try {
          return String.fromCodePoint(code);
        } catch {
          return full;
        }
      }
      return full;
    }
    if (entity.startsWith('#')) {
      const code = Number.parseInt(entity.slice(1), 10);
      if (Number.isInteger(code) && code > 0 && code <= 0x10ffff) {
        try {
          return String.fromCodePoint(code);
        } catch {
          return full;
        }
      }
      return full;
    }
    const mapped = NAMED_HTML_ENTITIES[entity.toLowerCase()];
    return mapped !== undefined ? mapped : full;
  });
}

function normalizeVisibleTypography(raw: string): string {
  return raw
    .normalize('NFC')
    .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '')
    .replace(/[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g, ' ')
    .replace(/[’‘`ʼʹ]/g, "'")
    .replace(/[“”„«»]/g, '"')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function normalizeWordValue(raw: string): string {
  return normalizeVisibleTypography(raw);
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * R12: Extracts normalized visible text from passage HTML without inserting artificial
 * spaces across inline tags (so `micro<em>scope</em>` -> `microscope`) while preserving
 * block boundaries, decoding named & numeric HTML entities, stripping non-visible elements
 * (`script`, `style`, comments), and normalizing Unicode/apostrophes/whitespace.
 */
export function extractVisiblePassageText(html: string): string {
  if (!html || typeof html !== 'string') return '';
  const withoutHidden = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|noscript|template|svg)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ');
  const withBlockSpaces = withoutHidden.replace(BLOCK_OR_BREAK_TAG_REGEX, ' ');
  // Remove inline HTML tags WITHOUT inserting spaces between adjacent character spans (quote-aware for `>` inside attributes)
  const withoutInlineTags = withBlockSpaces.replace(
    /<\/?[a-zA-Z](?:"[^"]*"|'[^']*'|[^'">])*>/g,
    '',
  );
  const decoded = decodeHtmlEntities(withoutInlineTags);
  return normalizeVisibleTypography(decoded);
}

function passageContainsWholeWordOrPhrase(
  normalizedPassage: string,
  normalizedTarget: string,
): boolean {
  if (!normalizedPassage || !normalizedTarget) return false;
  const boundaryPattern = new RegExp(
    `(^|[^\\p{L}\\p{N}])${escapeRegex(normalizedTarget)}(?=$|[^\\p{L}\\p{N}])`,
    'u',
  );
  return boundaryPattern.test(normalizedPassage);
}

export interface ResolvedPassageInfo {
  passageId: string;
  found?: boolean;
  testId?: string;
  testTitle?: string;
  testSkill?: string;
  testStatus?: string;
  createdBy?: string;
  passageTitle?: string;
  partType?: string;
  partNumber?: number;
  passageContentHtml?: string;
}

@Injectable()
export class VocabularyService {
  constructor(
    @InjectModel(PassageVocab.name)
    private readonly passageVocabModel: Model<PassageVocabDocument>,
    @InjectModel(UserVocabNotebook.name)
    private readonly notebookModel: Model<UserVocabNotebookDocument>,
    @Optional()
    @InjectModel(ExamTest.name)
    private readonly examTestModel?: Model<ExamTestDocument>,
    @Optional()
    @InjectModel(Assignment.name)
    private readonly assignmentModel?: Model<AssignmentDocument>,
    @Optional()
    @InjectModel(StudentAssignment.name)
    private readonly studentAssignmentModel?: Model<StudentAssignmentDocument>,
  ) {}

  private async execOptionalQuery<T>(query: any): Promise<T> {
    if (!query) return query;
    return typeof query.exec === 'function' ? await query.exec() : await query;
  }

  private async assertStudentPassageVocabAccessible(
    meta: ResolvedPassageInfo,
    docs: any[],
    actor?: UserDocument,
    fallbackTestId?: string,
  ): Promise<void> {
    const isPrivileged =
      Boolean(actor) &&
      (isAdminActor(actor) ||
        (hasRole(actor, UserRole.TEACHER) &&
          Boolean(meta.createdBy) &&
          meta.createdBy === extractObjectId(actor!._id)));

    if (isPrivileged) {
      return;
    }

    if (meta.testStatus && meta.testStatus !== ExamTestStatus.PUBLISHED) {
      throw new ForbiddenException('This exam test is not published');
    }

    const candidateTestId =
      meta.testId ||
      (docs[0]?.testId ? extractObjectId(docs[0].testId) : undefined) ||
      fallbackTestId;

    if (
      !meta.testStatus &&
      candidateTestId &&
      Types.ObjectId.isValid(candidateTestId) &&
      this.examTestModel &&
      typeof this.examTestModel.findById === 'function'
    ) {
      const q = this.examTestModel.findById(candidateTestId);
      const sel = typeof (q as any)?.select === 'function' ? (q as any).select('status') : q;
      const ln = typeof (sel as any)?.lean === 'function' ? (sel as any).lean() : sel;
      const parentTest: any = await this.execOptionalQuery(ln);
      if (parentTest && parentTest.status !== ExamTestStatus.PUBLISHED) {
        throw new ForbiddenException('This exam test is not published');
      }
    }

    if (
      actor?._id &&
      candidateTestId &&
      Types.ObjectId.isValid(candidateTestId) &&
      this.assignmentModel &&
      this.studentAssignmentModel &&
      typeof this.assignmentModel.find === 'function' &&
      typeof this.studentAssignmentModel.find === 'function'
    ) {
      const testObjId = new Types.ObjectId(candidateTestId);
      const asgQuery = this.assignmentModel.find({
        $or: [{ examTestId: testObjId }, { exerciseId: testObjId }],
      });
      const asgDocs: any[] = (await this.execOptionalQuery(asgQuery)) || [];
      const nowMs = Date.now();
      const lockingAsgMap = new Map<string, any>();
      const lockingAsgIds: Types.ObjectId[] = [];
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
          lockingAsgMap.set(aid, a);
          if (Types.ObjectId.isValid(aid)) {
            lockingAsgIds.push(new Types.ObjectId(aid));
          }
        }
      }

      if (lockingAsgIds.length > 0) {
        const saQuery = this.studentAssignmentModel.find({
          studentId: actor._id,
          assignmentId: { $in: lockingAsgIds },
          status: { $ne: StudentAssignmentStatus.EXCUSED },
        });
        const saDocs: any[] = (await this.execOptionalQuery(saQuery)) || [];
        const defaultPass = getRuntimeAcademicSettings().passScorePercent;
        for (const sa of saDocs) {
          if (!sa || sa.status === StudentAssignmentStatus.EXCUSED) continue;
          const a = lockingAsgMap.get(extractObjectId(sa.assignmentId));
          if (!a) continue;
          const isUnopened = isBeforeOpening(a, nowMs);
          if (isUnopened) {
            throw new ForbiddenException({
              statusCode: 403,
              error: 'Forbidden',
              code: 'EXAM_LOCKED_BY_ACTIVE_ASSIGNMENT',
              message: 'Vocabulary for this passage is locked until the assignment opens.',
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
              message: 'Vocabulary for this passage is locked during strict exam mode until you pass.',
            });
          }
        }
      }
    }
  }

  private mapPassageVocab(doc: any) {
    return {
      id: extractObjectId(doc._id),
      passageId: doc.passageId,
      testId: doc.testId ? extractObjectId(doc.testId) : undefined,
      partNumber: doc.partNumber,
      word: doc.word,
      partOfSpeech: doc.partOfSpeech ?? VocabPartOfSpeech.NOUN,
      ipa: doc.ipa || undefined,
      meaningVi: doc.meaningVi ?? '',
      paraphraseNote: doc.paraphraseNote || undefined,
      contextSentence: doc.contextSentence || undefined,
      order: doc.order ?? 0,
      createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : undefined,
      updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : undefined,
    };
  }

  private mapNotebookItem(doc: any, passageMetaMap?: Map<string, ResolvedPassageInfo>) {
    const pid = doc.passageId || undefined;
    const meta = pid ? passageMetaMap?.get(pid) : undefined;
    return {
      id: extractObjectId(doc._id),
      userId: extractObjectId(doc.userId),
      passageId: pid,
      testId: doc.testId ? extractObjectId(doc.testId) : meta?.testId,
      sourcePassageTitle: doc.sourcePassageTitle || meta?.passageTitle || undefined,
      sourceTestTitle: doc.sourceTestTitle || meta?.testTitle || undefined,
      sourcePassageVocabId: doc.sourcePassageVocabId
        ? extractObjectId(doc.sourcePassageVocabId)
        : undefined,
      word: doc.word,
      partOfSpeech: doc.partOfSpeech ?? VocabPartOfSpeech.NOUN,
      ipa: doc.ipa || undefined,
      meaningVi: doc.meaningVi ?? '',
      contextSentence: doc.contextSentence || undefined,
      personalNote: doc.personalNote || undefined,
      paraphraseNote: doc.paraphraseNote || undefined,
      status: doc.status ?? VocabReviewStatus.LEARNING,
      createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : new Date().toISOString(),
      updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : new Date().toISOString(),
    };
  }

  private async resolvePassageMetadata(passageId: string): Promise<ResolvedPassageInfo> {
    const cleanId = passageId.trim();
    if (!this.examTestModel || !Types.ObjectId.isValid(cleanId)) {
      return { passageId: cleanId, found: false };
    }

    const test = await this.examTestModel
      .findOne({ 'parts._id': new Types.ObjectId(cleanId) })
      .select(
        'title skill status createdBy parts._id parts.type parts.title parts.ordinal parts.contentHtml',
      )
      .lean()
      .exec();

    if (!test) {
      return { passageId: cleanId, found: false };
    }

    const part = (test.parts || []).find((p: any) => extractObjectId(p._id) === cleanId);
    if (!part) {
      return { passageId: cleanId, found: false };
    }

    return {
      passageId: cleanId,
      found: true,
      testId: extractObjectId(test._id),
      testTitle: test.title,
      testSkill: (test as any).skill,
      testStatus: test.status,
      createdBy: test.createdBy ? extractObjectId(test.createdBy) : undefined,
      passageTitle: part.title,
      partType: (part as any).type,
      partNumber: part.ordinal,
      passageContentHtml: (part as any).contentHtml,
    };
  }

  private assertValidReadingPassageSource(meta: ResolvedPassageInfo): void {
    if (!meta.found || !meta.testId) {
      throw new NotFoundException('Không tìm thấy bài đọc Reading hợp lệ cho passageId này.');
    }
    if (meta.testSkill && meta.testSkill !== ExamSkill.READING) {
      throw new BadRequestException('Nguồn đã chọn không phải là bài thi IELTS Reading hợp lệ.');
    }
    if (meta.partType && meta.partType !== PartType.PASSAGE) {
      throw new BadRequestException('Phần nội dung đã chọn không phải là đoạn văn Reading.');
    }
  }

  private async assertTeacherOwnsPassage(
    passageId: string,
    actor?: UserDocument,
    explicitTestId?: string,
  ): Promise<void> {
    const cleanId = passageId.trim();
    if (!Types.ObjectId.isValid(cleanId)) {
      throw new BadRequestException('passageId không đúng định dạng ObjectId.');
    }

    if (isAdminActor(actor)) {
      if (this.examTestModel && explicitTestId && explicitTestId.trim()) {
        if (!Types.ObjectId.isValid(explicitTestId.trim())) {
          throw new BadRequestException('testId không đúng định dạng ObjectId.');
        }
        const q = this.examTestModel.findOne({ 'parts._id': new Types.ObjectId(cleanId) });
        const sel = typeof (q as any)?.select === 'function' ? (q as any).select('_id parts._id') : q;
        const ln = typeof (sel as any)?.lean === 'function' ? (sel as any).lean() : sel;
        const parentTest: any = typeof (ln as any)?.exec === 'function' ? await (ln as any).exec() : await ln;
        if (parentTest && extractObjectId(parentTest._id) !== explicitTestId.trim()) {
          throw new ForbiddenException('testId does not match the parent test of this passage');
        }
      }
      return;
    }

    if (!actor || !hasRole(actor, UserRole.TEACHER)) {
      throw new ForbiddenException('Only teachers or admins can manage passage vocabulary');
    }
    if (!this.examTestModel) {
      throw new ForbiddenException('Cannot verify passage ownership');
    }

    // FR-H1: Always resolve parent ExamTest strictly by `parts._id === cleanId` so a teacher
    // can NEVER pass their own `explicitTestId` to overwrite another teacher's `passageId`!
    const q = this.examTestModel.findOne({ 'parts._id': new Types.ObjectId(cleanId) });
    const sel =
      typeof (q as any)?.select === 'function'
        ? (q as any).select('_id createdBy status parts._id')
        : q;
    const ln = typeof (sel as any)?.lean === 'function' ? (sel as any).lean() : sel;
    const test: any =
      typeof (ln as any)?.exec === 'function' ? await (ln as any).exec() : await ln;

    const containsPart =
      Boolean(test) &&
      Array.isArray(test.parts) &&
      test.parts.some((p: any) => extractObjectId(p._id) === cleanId);

    if (
      !test ||
      !containsPart ||
      extractObjectId(test.createdBy) !== extractObjectId(actor._id)
    ) {
      throw new ForbiddenException('You do not have permission to manage vocabulary for this passage');
    }

    if (explicitTestId && explicitTestId.trim()) {
      if (
        !Types.ObjectId.isValid(explicitTestId.trim()) ||
        extractObjectId(test._id) !== explicitTestId.trim()
      ) {
        throw new ForbiddenException('testId does not match the parent test of this passage');
      }
    }
  }

  private async resolveManyPassageMetadata(
    passageIds: string[],
  ): Promise<Map<string, ResolvedPassageInfo>> {
    const map = new Map<string, ResolvedPassageInfo>();
    if (!this.examTestModel || passageIds.length === 0) {
      return map;
    }

    const objectIds = passageIds
      .filter((id) => Types.ObjectId.isValid(id))
      .map((id) => new Types.ObjectId(id));
    if (objectIds.length === 0) {
      return map;
    }

    const tests = await this.examTestModel
      .find({ 'parts._id': { $in: objectIds } })
      .select('title parts._id parts.title parts.ordinal')
      .lean()
      .exec();

    const targetSet = new Set(passageIds);
    for (const test of tests) {
      const tId = extractObjectId(test._id);
      for (const part of test.parts || []) {
        const pId = extractObjectId((part as any)._id);
        if (targetSet.has(pId)) {
          map.set(pId, {
            passageId: pId,
            testId: tId,
            testTitle: test.title,
            passageTitle: part.title,
            partNumber: part.ordinal,
          });
        }
      }
    }
    return map;
  }

  // ─── Teacher: Passage Vocabulary Management ───────────────────────────────

  async listTeacherPassageVocabs(passageId: string, actor?: UserDocument) {
    const cleanPassageId = passageId.trim();
    if (actor) {
      await this.assertTeacherOwnsPassage(cleanPassageId, actor);
    }
    const docs = await this.passageVocabModel
      .find({ passageId: cleanPassageId })
      .sort({ order: 1, createdAt: 1 })
      .exec();
    return {
      passageId: cleanPassageId,
      items: docs.map((d) => this.mapPassageVocab(d)),
    };
  }

  async addTeacherPassageVocab(
    passageId: string,
    dto: CreatePassageVocabItemDto,
    actor: UserDocument,
  ) {
    return this.createTeacherPassageVocab(passageId, dto, actor);
  }

  async createTeacherPassageVocab(
    passageId: string,
    dto: CreatePassageVocabItemDto,
    actor: UserDocument,
  ) {
    const cleanPassageId = passageId.trim();
    await this.assertTeacherOwnsPassage(cleanPassageId, actor, dto.testId);
    const cleanWord = dto.word
      .normalize('NFC')
      .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '')
      .trim()
      .replace(/\s+/g, ' ');
    const normalizedWord = normalizeWordValue(cleanWord);
    const cleanMeaning = dto.meaningVi.trim();
    if (!cleanWord || !normalizedWord || !cleanMeaning) {
      throw new BadRequestException('Từ vựng và nghĩa tiếng Việt không được để trống.');
    }

    const existing = await this.passageVocabModel
      .findOne({ passageId: cleanPassageId, normalizedWord })
      .exec();
    if (existing) {
      throw new ConflictException(`Từ "${cleanWord}" đã tồn tại trong danh sách bài đọc này.`);
    }

    const meta = await this.resolvePassageMetadata(cleanPassageId);
    const resolvedTestId = meta.testId ? new Types.ObjectId(meta.testId) : undefined;

    const currentCount = await this.passageVocabModel
      .countDocuments({ passageId: cleanPassageId })
      .exec();

    const created = await this.passageVocabModel.create({
      passageId: cleanPassageId,
      testId: resolvedTestId,
      partNumber: dto.partNumber ?? meta.partNumber,
      word: cleanWord,
      normalizedWord,
      partOfSpeech: dto.partOfSpeech ?? VocabPartOfSpeech.NOUN,
      ipa: dto.ipa?.trim() || undefined,
      meaningVi: cleanMeaning,
      paraphraseNote: dto.paraphraseNote?.trim() || undefined,
      contextSentence: dto.contextSentence?.trim() || undefined,
      order: currentCount,
      createdBy: actor._id,
    });

    return this.mapPassageVocab(created);
  }

  async syncTeacherPassageVocabs(
    passageId: string,
    dto: SyncPassageVocabDto,
    actor: UserDocument,
  ) {
    const cleanPassageId = passageId.trim();
    await this.assertTeacherOwnsPassage(cleanPassageId, actor, dto.testId);
    const meta = await this.resolvePassageMetadata(cleanPassageId);
    const resolvedTestId = meta.testId ? new Types.ObjectId(meta.testId) : undefined;
    const partNumber = dto.partNumber ?? meta.partNumber;

    const existingIds = new Set<string>();
    if (typeof this.passageVocabModel.find === 'function') {
      const existingQuery = this.passageVocabModel.find({ passageId: cleanPassageId });
      if (existingQuery) {
        const selQuery =
          typeof (existingQuery as any)?.select === 'function'
            ? (existingQuery as any).select('_id')
            : existingQuery;
        const leanQuery =
          typeof (selQuery as any)?.lean === 'function' ? (selQuery as any).lean() : selQuery;
        const existingDocs =
          typeof (leanQuery as any)?.exec === 'function'
            ? await (leanQuery as any).exec()
            : await leanQuery;
        for (const doc of existingDocs || []) {
          if (doc?._id) {
            existingIds.add(extractObjectId(doc._id));
          }
        }
      }
    }

    const seen = new Set<string>();
    const usedIds = new Set<string>();
    const payloads: Record<string, any>[] = [];

    for (let idx = 0; idx < (dto.items || []).length; idx++) {
      const rawItem = dto.items[idx]!;
      const cleanWord = rawItem.word
        .normalize('NFC')
        .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '')
        .trim()
        .replace(/\s+/g, ' ');
      const normalized = normalizeWordValue(cleanWord);
      const cleanMeaning = rawItem.meaningVi.trim();
      if (!cleanWord || !normalized || !cleanMeaning || seen.has(normalized)) {
        continue;
      }
      seen.add(normalized);

      const candidateId = rawItem.id?.trim();
      const shouldPreserveId =
        Boolean(candidateId) &&
        Types.ObjectId.isValid(candidateId!) &&
        existingIds.has(candidateId!) &&
        !usedIds.has(candidateId!);
      if (shouldPreserveId) {
        usedIds.add(candidateId!);
      }

      payloads.push({
        ...(shouldPreserveId ? { _id: new Types.ObjectId(candidateId!) } : {}),
        passageId: cleanPassageId,
        testId: resolvedTestId,
        partNumber,
        word: cleanWord,
        normalizedWord: normalized,
        partOfSpeech: rawItem.partOfSpeech ?? VocabPartOfSpeech.NOUN,
        ipa: rawItem.ipa?.trim() || undefined,
        meaningVi: cleanMeaning,
        paraphraseNote: rawItem.paraphraseNote?.trim() || undefined,
        contextSentence: rawItem.contextSentence?.trim() || undefined,
        order: payloads.length,
        createdBy: actor._id,
      });
    }

    await this.passageVocabModel.deleteMany({ passageId: cleanPassageId }).exec();
    const inserted =
      payloads.length > 0 ? await this.passageVocabModel.insertMany(payloads) : [];

    return {
      passageId: cleanPassageId,
      items: inserted.map((d) => this.mapPassageVocab(d)),
    };
  }

  async updateTeacherPassageVocab(
    passageId: string,
    vocabId: string,
    dto: UpdatePassageVocabItemDto,
    actor?: UserDocument,
  ) {
    if (actor) {
      await this.assertTeacherOwnsPassage(passageId, actor);
    }
    if (!Types.ObjectId.isValid(vocabId)) {
      throw new NotFoundException('Không tìm thấy từ vựng bài đọc.');
    }

    const doc = await this.passageVocabModel
      .findOne({ _id: new Types.ObjectId(vocabId), passageId: passageId.trim() })
      .exec();
    if (!doc) {
      throw new NotFoundException('Không tìm thấy từ vựng bài đọc.');
    }

    if (
      dto.word === null ||
      dto.partOfSpeech === null ||
      dto.ipa === null ||
      dto.meaningVi === null ||
      dto.paraphraseNote === null ||
      dto.contextSentence === null
    ) {
      throw new BadRequestException('Dữ liệu cập nhật từ vựng bài đọc không được là null.');
    }

    if (dto.word !== undefined) {
      const cleanWord = dto.word
        .normalize('NFC')
        .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '')
        .trim()
        .replace(/\s+/g, ' ');
      const nextNormalized = normalizeWordValue(cleanWord);
      if (!cleanWord || !nextNormalized) {
        throw new BadRequestException('Từ vựng không được để trống.');
      }
      if (nextNormalized !== doc.normalizedWord) {
        const dup = await this.passageVocabModel
          .findOne({
            passageId: doc.passageId,
            normalizedWord: nextNormalized,
            _id: { $ne: doc._id },
          })
          .exec();
        if (dup) {
          throw new ConflictException(`Từ "${cleanWord}" đã tồn tại trong bài đọc này.`);
        }
      }
      doc.word = cleanWord;
      doc.normalizedWord = nextNormalized;
    }

    if (dto.partOfSpeech !== undefined) doc.partOfSpeech = dto.partOfSpeech;
    if (dto.ipa !== undefined) doc.ipa = dto.ipa.trim() || undefined;
    if (dto.meaningVi !== undefined) {
      const cleanMeaning = dto.meaningVi.trim();
      if (!cleanMeaning) {
        throw new BadRequestException('Nghĩa tiếng Việt không được để trống.');
      }
      doc.meaningVi = cleanMeaning;
    }
    if (dto.paraphraseNote !== undefined) doc.paraphraseNote = dto.paraphraseNote.trim() || undefined;
    if (dto.contextSentence !== undefined) {
      doc.contextSentence = dto.contextSentence.trim() || undefined;
    }

    const saved = await doc.save();
    return this.mapPassageVocab(saved);
  }

  async deleteTeacherPassageVocab(
    passageId: string,
    vocabId: string,
    actor?: UserDocument,
  ) {
    if (actor) {
      await this.assertTeacherOwnsPassage(passageId, actor);
    }
    if (!Types.ObjectId.isValid(vocabId)) {
      throw new NotFoundException('Không tìm thấy từ vựng bài đọc.');
    }
    const deleted = await this.passageVocabModel
      .findOneAndDelete({
        _id: new Types.ObjectId(vocabId),
        passageId: passageId.trim(),
      })
      .exec();
    if (!deleted) {
      throw new NotFoundException('Không tìm thấy từ vựng bài đọc.');
    }
    return { ok: true, id: vocabId };
  }

  // ─── Student: Passage Recommended Vocab & Personal Notebook ───────────────

  async listPassageVocabsForStudent(passageId: string, actor?: UserDocument) {
    return this.getStudentPassageVocabs(passageId, actor);
  }

  async getStudentPassageVocabs(passageId: string, actor?: UserDocument) {
    const cleanPassageId = passageId.trim();
    const [docs, meta] = await Promise.all([
      this.passageVocabModel
        .find({ passageId: cleanPassageId })
        .sort({ order: 1, createdAt: 1 })
        .exec(),
      this.resolvePassageMetadata(cleanPassageId),
    ]);

    await this.assertStudentPassageVocabAccessible(meta, docs, actor);

    return {
      passageId: cleanPassageId,
      testId: meta.testId,
      testTitle: meta.testTitle,
      passageTitle: meta.passageTitle,
      partNumber: meta.partNumber,
      items: docs.map((d) => this.mapPassageVocab(d)),
    };
  }

  async listStudentNotebook(actor: UserDocument, query: UserVocabQueryDto) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));

    const baseFilter: Record<string, any> = { userId: actor._id };
    const filter: Record<string, any> = { ...baseFilter };

    if (query.status) {
      filter.status = query.status;
    }
    if (query.passageId && query.passageId.trim()) {
      filter.passageId = query.passageId.trim();
    }
    if (query.search && query.search.trim()) {
      const regex = new RegExp(escapeRegex(query.search.trim()), 'i');
      filter.$or = [
        { word: regex },
        { meaningVi: regex },
        { contextSentence: regex },
        { personalNote: regex },
        { paraphraseNote: regex },
      ];
    }

    const [docs, total, allUserEntries] = await Promise.all([
      this.notebookModel
        .find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .exec(),
      this.notebookModel.countDocuments(filter).exec(),
      this.notebookModel
        .find(baseFilter)
        .select('passageId testId sourcePassageTitle sourceTestTitle status createdAt')
        .lean()
        .exec(),
    ]);

    const allPassageIds = Array.from(
      new Set(
        allUserEntries
          .map((e: any) => e.passageId)
          .filter((id): id is string => typeof id === 'string' && id.trim().length > 0),
      ),
    );
    const metaMap = await this.resolveManyPassageMetadata(allPassageIds);

    const todayDateVn = formatVnDateTime(new Date()).slice(0, 10);
    let learningCount = 0;
    let masteredCount = 0;
    let savedTodayCount = 0;
    const sourceCounter = new Map<
      string,
      {
        passageId: string;
        passageTitle: string;
        testId?: string;
        testTitle?: string;
        count: number;
      }
    >();

    for (const entry of allUserEntries as any[]) {
      if (entry.status === VocabReviewStatus.MASTERED) {
        masteredCount++;
      } else {
        learningCount++;
      }

      if (entry.createdAt) {
        const createdTs = new Date(entry.createdAt);
        if (!Number.isNaN(createdTs.getTime()) && formatVnDateTime(createdTs).slice(0, 10) === todayDateVn) {
          savedTodayCount++;
        }
      }

      if (entry.passageId) {
        const meta = metaMap.get(entry.passageId);
        const existing = sourceCounter.get(entry.passageId);
        if (existing) {
          existing.count++;
        } else {
          sourceCounter.set(entry.passageId, {
            passageId: entry.passageId,
            passageTitle:
              entry.sourcePassageTitle || meta?.passageTitle || 'Bài đọc IELTS Reading',
            testId: entry.testId ? extractObjectId(entry.testId) : meta?.testId,
            testTitle: entry.sourceTestTitle || meta?.testTitle,
            count: 1,
          });
        }
      }
    }

    return {
      items: docs.map((d) => this.mapNotebookItem(d, metaMap)),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      stats: {
        total: allUserEntries.length,
        learningCount,
        masteredCount,
      },
      summary: {
        totalCount: allUserEntries.length,
        learningCount,
        masteredCount,
        savedTodayCount,
      },
      sources: Array.from(sourceCounter.values()),
    };
  }

  async createStudentNotebookEntry(actor: UserDocument, dto: CreateUserVocabDto) {
    if (typeof dto.word !== 'string') {
      throw new BadRequestException('Từ vựng không hợp lệ.');
    }
    if (dto.meaningVi === null) {
      throw new BadRequestException('Nghĩa tiếng Việt không hợp lệ.');
    }

    const cleanWord = dto.word
      .normalize('NFC')
      .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '')
      .trim()
      .replace(/\s+/g, ' ');
    if (!cleanWord) {
      throw new BadRequestException('Từ vựng không được để trống.');
    }

    const cleanPassageId = typeof dto.passageId === 'string' ? dto.passageId.trim() : '';
    if (!cleanPassageId) {
      throw new BadRequestException(
        'Chỉ được đánh dấu từ vựng trực tiếp từ bài đọc Reading (thiếu passageId).',
      );
    }
    if (!Types.ObjectId.isValid(cleanPassageId)) {
      throw new BadRequestException('passageId không đúng định dạng ObjectId.');
    }

    const normalizedWord = normalizeWordValue(cleanWord);
    if (!normalizedWord || !/[\p{L}\p{N}]/u.test(normalizedWord)) {
      throw new BadRequestException('Từ vựng phải chứa ít nhất một chữ cái hoặc chữ số hợp lệ.');
    }

    // R3: Passage MUST exist and resolve to a real Reading passage on the server
    const meta = await this.resolvePassageMetadata(cleanPassageId);
    this.assertValidReadingPassageSource(meta);

    if (dto.testId !== undefined && dto.testId !== null && String(dto.testId).trim() !== '') {
      const providedTestId = String(dto.testId).trim();
      if (!Types.ObjectId.isValid(providedTestId) || providedTestId !== meta.testId) {
        throw new BadRequestException('testId không thuộc bài đọc Reading đã chọn.');
      }
    }

    await this.assertStudentPassageVocabAccessible(meta, [], actor);

    let matchedTeacherVocab: any = null;
    if (
      dto.sourcePassageVocabId !== undefined &&
      dto.sourcePassageVocabId !== null &&
      String(dto.sourcePassageVocabId).trim() !== ''
    ) {
      const providedVocabId = String(dto.sourcePassageVocabId).trim();
      if (!Types.ObjectId.isValid(providedVocabId)) {
        throw new BadRequestException('sourcePassageVocabId không đúng định dạng ObjectId.');
      }
      const vocabById: any =
        this.passageVocabModel && typeof this.passageVocabModel.findOne === 'function'
          ? await this.execOptionalQuery(
              this.passageVocabModel.findOne({
                _id: new Types.ObjectId(providedVocabId),
              }),
            )
          : null;
      if (
        !vocabById ||
        String(vocabById.passageId) !== cleanPassageId ||
        normalizeWordValue(String(vocabById.word || '')) !== normalizedWord
      ) {
        throw new BadRequestException(
          'sourcePassageVocabId không thuộc bài đọc hoặc từ vựng đã chọn.',
        );
      }
      matchedTeacherVocab = vocabById;
    }

    if (
      !matchedTeacherVocab &&
      this.passageVocabModel &&
      typeof this.passageVocabModel.findOne === 'function'
    ) {
      matchedTeacherVocab = await this.execOptionalQuery(
        this.passageVocabModel.findOne({
          passageId: cleanPassageId,
          normalizedWord,
        }),
      );
    }

    // R3, R12 & M-04: ALWAYS verify the word/phrase actually appears in visible passage text,
    // EVEN WHEN matchedTeacherVocab exists in PassageVocab! Never skip validation when contentHtml is empty.
    const plainPassage = extractVisiblePassageText(meta.passageContentHtml ?? '');
    if (!plainPassage) {
      throw new BadRequestException(
        'Bài đọc không có nội dung văn bản hợp lệ để đối chiếu từ vựng.',
      );
    }
    if (!passageContainsWholeWordOrPhrase(plainPassage, normalizedWord)) {
      throw new BadRequestException(
        'Từ hoặc cụm từ được chọn không nằm trong nội dung bài đọc này.',
      );
    }

    const dupFilter: Record<string, any> = {
      userId: actor._id,
      normalizedWord,
      passageId: cleanPassageId,
    };

    const existing = await this.notebookModel.findOne(dupFilter).exec();
    if (existing) {
      throw new ConflictException(`Từ "${cleanWord}" đã được lưu trong bài đọc này.`);
    }

    // R3: Derive source metadata strictly from verified server records, never trusting client titles/IDs
    const resolvedTestId =
      meta.testId && Types.ObjectId.isValid(meta.testId)
        ? new Types.ObjectId(meta.testId)
        : undefined;

    const cleanMeaning =
      typeof dto.meaningVi === 'string' && dto.meaningVi.trim()
        ? dto.meaningVi.trim()
        : matchedTeacherVocab?.meaningVi ?? '';

    const resolvedSourceVocabId = matchedTeacherVocab?._id
      ? new Types.ObjectId(extractObjectId(matchedTeacherVocab._id))
      : undefined;

    try {
      const created = await this.notebookModel.create({
        userId: actor._id,
        passageId: cleanPassageId,
        testId: resolvedTestId,
        sourcePassageTitle: meta.passageTitle || undefined,
        sourceTestTitle: meta.testTitle || undefined,
        sourcePassageVocabId: resolvedSourceVocabId,
        word: matchedTeacherVocab?.word ?? cleanWord,
        normalizedWord,
        partOfSpeech:
          dto.partOfSpeech ??
          matchedTeacherVocab?.partOfSpeech ??
          (cleanWord.includes(' ') ? VocabPartOfSpeech.PHRASE : VocabPartOfSpeech.NOUN),
        ipa: dto.ipa?.trim() || matchedTeacherVocab?.ipa || undefined,
        meaningVi: cleanMeaning,
        contextSentence:
          dto.contextSentence?.trim() || matchedTeacherVocab?.contextSentence || undefined,
        personalNote: dto.personalNote?.trim() || undefined,
        paraphraseNote:
          dto.paraphraseNote?.trim() || matchedTeacherVocab?.paraphraseNote || undefined,
        status: dto.status ?? VocabReviewStatus.LEARNING,
      });

      return this.mapNotebookItem(created);
    } catch (err: any) {
      if (err?.code === 11000) {
        throw new ConflictException(`Từ "${cleanWord}" đã được lưu trong bài đọc này.`);
      }
      throw err;
    }
  }

  async bulkSaveFromPassage(actor: UserDocument, dto: BulkSaveUserVocabDto) {
    const cleanPassageId = typeof dto.passageId === 'string' ? dto.passageId.trim() : '';
    if (!cleanPassageId) {
      throw new BadRequestException('Thiếu mã bài đọc (passageId).');
    }
    if (!Types.ObjectId.isValid(cleanPassageId)) {
      throw new BadRequestException('passageId không đúng định dạng ObjectId.');
    }

    const [teacherVocabs, meta, existingDocs] = await Promise.all([
      this.passageVocabModel
        .find({ passageId: cleanPassageId })
        .sort({ order: 1, createdAt: 1 })
        .exec(),
      this.resolvePassageMetadata(cleanPassageId),
      this.notebookModel
        .find({ userId: actor._id, passageId: cleanPassageId })
        .select('normalizedWord')
        .lean()
        .exec(),
    ]);

    this.assertValidReadingPassageSource(meta);

    if (dto.testId !== undefined && dto.testId !== null && String(dto.testId).trim() !== '') {
      const providedTestId = String(dto.testId).trim();
      if (!Types.ObjectId.isValid(providedTestId) || providedTestId !== meta.testId) {
        throw new BadRequestException('testId không thuộc bài đọc Reading đã chọn.');
      }
    }

    await this.assertStudentPassageVocabAccessible(meta, teacherVocabs, actor);

    // M-04: Bulk save must also require non-empty visible passage text and only accept words appearing in the passage!
    const plainPassage = extractVisiblePassageText(meta.passageContentHtml ?? '');
    if (!plainPassage) {
      throw new BadRequestException(
        'Bài đọc không có nội dung văn bản hợp lệ để đối chiếu từ vựng.',
      );
    }

    // Strictly save only from server-authored PassageVocab list (H7 & R3)
    const sourceList: Array<{
      id?: Types.ObjectId;
      word: string;
      partOfSpeech?: VocabPartOfSpeech;
      ipa?: string;
      meaningVi: string;
      paraphraseNote?: string;
      contextSentence?: string;
    }> = teacherVocabs.map((v) => ({
      id: v._id as Types.ObjectId,
      word: v.word,
      partOfSpeech: v.partOfSpeech,
      ipa: v.ipa,
      meaningVi: v.meaningVi,
      paraphraseNote: v.paraphraseNote,
      contextSentence: v.contextSentence,
    }));

    const existingWords = new Set(existingDocs.map((d: any) => String(d.normalizedWord || '')));
    const resolvedTestId =
      meta.testId && Types.ObjectId.isValid(meta.testId)
        ? new Types.ObjectId(meta.testId)
        : undefined;

    const toInsert: Record<string, any>[] = [];
    let skippedCount = 0;

    for (const item of sourceList) {
      const cleanWord = item.word.trim().replace(/\s+/g, ' ');
      const normalizedWord = normalizeWordValue(cleanWord);
      const cleanMeaning = item.meaningVi.trim();
      if (!cleanWord || !cleanMeaning) continue;

      if (!passageContainsWholeWordOrPhrase(plainPassage, normalizedWord)) {
        skippedCount++;
        continue;
      }

      if (existingWords.has(normalizedWord)) {
        skippedCount++;
        continue;
      }

      existingWords.add(normalizedWord);
      toInsert.push({
        userId: actor._id,
        passageId: cleanPassageId,
        testId: resolvedTestId,
        sourcePassageTitle: meta.passageTitle || undefined,
        sourceTestTitle: meta.testTitle || undefined,
        sourcePassageVocabId: item.id,
        word: cleanWord,
        normalizedWord,
        partOfSpeech: item.partOfSpeech ?? VocabPartOfSpeech.NOUN,
        ipa: item.ipa?.trim() || undefined,
        meaningVi: cleanMeaning,
        paraphraseNote: item.paraphraseNote?.trim() || undefined,
        contextSentence: item.contextSentence?.trim() || undefined,
        status: VocabReviewStatus.LEARNING,
      });
    }

    let inserted: any[] = [];
    if (toInsert.length > 0) {
      try {
        inserted = await this.notebookModel.insertMany(toInsert, { ordered: false });
      } catch (err: any) {
        if (err?.code === 11000 || err?.name === 'MongoBulkWriteError') {
          if (Array.isArray(err?.insertedDocs)) {
            inserted = err.insertedDocs;
            skippedCount += Math.max(0, toInsert.length - inserted.length);
          } else if (typeof this.notebookModel.create === 'function') {
            for (const docToSave of toInsert) {
              try {
                const one = await this.notebookModel.create(docToSave);
                inserted.push(one);
              } catch (innerErr: any) {
                if (innerErr?.code === 11000) {
                  skippedCount++;
                } else {
                  throw innerErr;
                }
              }
            }
          } else {
            skippedCount += toInsert.length;
          }
        } else {
          throw err;
        }
      }
    }

    return {
      savedCount: inserted.length,
      skippedCount,
      items: inserted.map((d) => this.mapNotebookItem(d)),
    };
  }

  async updateStudentNotebookEntry(
    entryId: string,
    actor: UserDocument,
    dto: UpdateUserVocabDto,
  ) {
    if (!Types.ObjectId.isValid(entryId)) {
      throw new NotFoundException('Không tìm thấy mục từ vựng.');
    }

    const doc = await this.notebookModel.findById(entryId).exec();
    if (!doc) {
      throw new NotFoundException('Không tìm thấy mục từ vựng.');
    }
    if (extractObjectId(doc.userId) !== extractObjectId(actor._id)) {
      throw new ForbiddenException('Bạn không có quyền chỉnh sửa từ vựng này.');
    }

    if ((dto as any).word !== undefined) {
      throw new BadRequestException('Không thể thay đổi từ gốc đã đánh dấu từ bài đọc.');
    }
    if (
      dto.partOfSpeech === null ||
      dto.ipa === null ||
      dto.meaningVi === null ||
      dto.contextSentence === null ||
      dto.personalNote === null ||
      dto.paraphraseNote === null ||
      dto.status === null
    ) {
      throw new BadRequestException('Dữ liệu cập nhật từ vựng không được nhận giá trị null.');
    }

    if (dto.partOfSpeech !== undefined) doc.partOfSpeech = dto.partOfSpeech;
    if (dto.ipa !== undefined) doc.ipa = dto.ipa.trim() || undefined;
    if (dto.meaningVi !== undefined) {
      doc.meaningVi = dto.meaningVi.trim();
    }
    if (dto.contextSentence !== undefined) {
      doc.contextSentence = dto.contextSentence.trim() || undefined;
    }
    if (dto.personalNote !== undefined) {
      doc.personalNote = dto.personalNote.trim() || undefined;
    }
    if (dto.paraphraseNote !== undefined) {
      doc.paraphraseNote = dto.paraphraseNote.trim() || undefined;
    }
    if (dto.status !== undefined) doc.status = dto.status;

    const saved = await doc.save();
    return this.mapNotebookItem(saved);
  }

  async updateStudentNotebookStatus(
    entryId: string,
    actor: UserDocument,
    dto: UpdateUserVocabStatusDto,
  ) {
    if (!Types.ObjectId.isValid(entryId)) {
      throw new NotFoundException('Không tìm thấy mục từ vựng.');
    }

    const doc = await this.notebookModel.findById(entryId).exec();
    if (!doc) {
      throw new NotFoundException('Không tìm thấy mục từ vựng.');
    }
    if (extractObjectId(doc.userId) !== extractObjectId(actor._id)) {
      throw new ForbiddenException('Bạn không có quyền cập nhật từ vựng này.');
    }

    doc.status = dto.status;
    const saved = await doc.save();
    return this.mapNotebookItem(saved);
  }

  async deleteStudentNotebookEntry(entryId: string, actor: UserDocument) {
    if (!Types.ObjectId.isValid(entryId)) {
      throw new NotFoundException('Không tìm thấy mục từ vựng.');
    }

    const doc = await this.notebookModel.findById(entryId).exec();
    if (!doc) {
      throw new NotFoundException('Không tìm thấy mục từ vựng.');
    }
    if (extractObjectId(doc.userId) !== extractObjectId(actor._id)) {
      throw new ForbiddenException('Bạn không có quyền xóa từ vựng này.');
    }

    await doc.deleteOne();
    return { ok: true, id: entryId };
  }
}
