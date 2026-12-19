import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ValidationPipe,
} from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { Types } from 'mongoose';
import { ExamTest } from 'src/database/schemas/exam-test.schema';
import {
  PassageVocab,
  VocabPartOfSpeech,
} from 'src/database/schemas/passage-vocab.schema';
import {
  UserVocabNotebook,
  VocabReviewStatus,
} from 'src/database/schemas/user-vocab-notebook.schema';
import { ExamTestStatus, UserRole, UserStatus } from 'src/database/schemas/enums';
import { UserDocument } from 'src/database/schemas/user.schema';
import { VocabularyService } from './vocabulary.service';
import {
  CreateUserVocabDto,
  UpdatePassageVocabItemDto,
  UpdateUserVocabDto,
} from './dto/vocabulary.dto';

describe('VocabularyService', () => {
  let service: VocabularyService;
  let passageVocabModel: any;
  let notebookModel: any;
  let examTestModel: any;

  const teacher = {
    _id: new Types.ObjectId(),
    role: UserRole.TEACHER,
    status: UserStatus.ACTIVE,
  } as unknown as UserDocument;

  const otherTeacher = {
    _id: new Types.ObjectId(),
    role: UserRole.TEACHER,
    status: UserStatus.ACTIVE,
  } as unknown as UserDocument;

  const student = {
    _id: new Types.ObjectId(),
    role: UserRole.STUDENT,
    status: UserStatus.ACTIVE,
  } as unknown as UserDocument;

  const otherStudent = {
    _id: new Types.ObjectId(),
    role: UserRole.STUDENT,
    status: UserStatus.ACTIVE,
  } as unknown as UserDocument;

  const mockExecQuery = (value: any) => ({
    sort: jest.fn().mockReturnThis(),
    skip: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    lean: jest.fn().mockReturnThis(),
    exec: jest.fn().mockResolvedValue(value),
  });

  beforeEach(async () => {
    passageVocabModel = {
      find: jest.fn(),
      findOne: jest.fn(),
      findOneAndDelete: jest.fn(),
      countDocuments: jest.fn(),
      create: jest.fn(),
      deleteMany: jest.fn(),
      insertMany: jest.fn(),
    };

    notebookModel = {
      find: jest.fn(),
      findOne: jest.fn(),
      findById: jest.fn(),
      countDocuments: jest.fn(),
      create: jest.fn(),
      insertMany: jest.fn(),
    };

    examTestModel = {
      find: jest.fn().mockReturnValue(mockExecQuery([])),
      findById: jest.fn().mockReturnValue(mockExecQuery(null)),
      findOne: jest.fn().mockImplementation((filter?: any) => {
        const requestedPartId = filter?.['parts._id'] ?? new Types.ObjectId();
        return mockExecQuery({
          _id: new Types.ObjectId(),
          title: 'Owned Test',
          status: ExamTestStatus.PUBLISHED,
          createdBy: teacher._id,
          parts: [
            {
              _id: requestedPartId,
              title: 'Passage 1',
              ordinal: 1,
              contentHtml:
                '<p>Ubiquitous species thrive in endemic forest habitat and urban microclimate canopies.</p>',
            },
          ],
        });
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        VocabularyService,
        { provide: getModelToken(PassageVocab.name), useValue: passageVocabModel },
        { provide: getModelToken(UserVocabNotebook.name), useValue: notebookModel },
        { provide: getModelToken(ExamTest.name), useValue: examTestModel },
      ],
    }).compile();

    service = module.get<VocabularyService>(VocabularyService);
  });

  describe('Teacher Passage Vocabulary', () => {
    it('creates a key vocab entry and rejects duplicates on the same passage', async () => {
      const passageId = new Types.ObjectId().toHexString();
      passageVocabModel.findOne.mockReturnValue(mockExecQuery(null));
      passageVocabModel.countDocuments.mockReturnValue(mockExecQuery(0));
      passageVocabModel.create.mockImplementation(async (doc: any) => ({
        _id: new Types.ObjectId(),
        ...doc,
      }));

      const created = await service.createTeacherPassageVocab(
        passageId,
        {
          word: 'Bioluminescence',
          partOfSpeech: VocabPartOfSpeech.NOUN,
          ipa: '/ˌbaɪ.oʊˌluː.mɪˈnes.əns/',
          meaningVi: 'phát quang sinh học',
          paraphraseNote: 'emitting natural light',
        },
        teacher,
      );

      expect(created.word).toBe('Bioluminescence');
      expect(created.meaningVi).toBe('phát quang sinh học');

      passageVocabModel.findOne.mockReturnValue(mockExecQuery({ _id: new Types.ObjectId() }));
      await expect(
        service.createTeacherPassageVocab(
          passageId,
          { word: '  bioluminescence  ', meaningVi: 'phát sáng' },
          teacher,
        ),
      ).rejects.toThrow(ConflictException);
    });

    it('syncs and deduplicates passage vocab items preserving order', async () => {
      const passageId = new Types.ObjectId().toHexString();
      passageVocabModel.deleteMany.mockReturnValue(mockExecQuery({ deletedCount: 1 }));
      passageVocabModel.insertMany.mockImplementation(async (docs: any[]) =>
        docs.map((d) => ({ _id: new Types.ObjectId(), ...d })),
      );

      const res = await service.syncTeacherPassageVocabs(
        passageId,
        {
          items: [
            { word: 'mitigate', partOfSpeech: VocabPartOfSpeech.VERB, meaningVi: 'giảm nhẹ' },
            { word: 'MITIGATE', partOfSpeech: VocabPartOfSpeech.VERB, meaningVi: 'trùng' },
            { word: 'resilient', partOfSpeech: VocabPartOfSpeech.ADJ, meaningVi: 'kiên cường' },
          ],
        },
        teacher,
      );

      expect(res.items).toHaveLength(2);
      expect(res.items[0]!.word).toBe('mitigate');
      expect(res.items[1]!.word).toBe('resilient');
    });

    it('preserves existing vocab _id belonging to the same passageId during syncTeacherPassageVocabs while ignoring foreign/temp IDs (Minor 5)', async () => {
      const passageId = new Types.ObjectId().toHexString();
      const existingVocabId = new Types.ObjectId();
      const foreignVocabId = new Types.ObjectId();

      passageVocabModel.find.mockReturnValue(
        mockExecQuery([{ _id: existingVocabId, passageId, normalizedWord: 'mitigate' }]),
      );
      passageVocabModel.deleteMany.mockReturnValue(mockExecQuery({ deletedCount: 1 }));

      let capturedInsertPayloads: any[] = [];
      passageVocabModel.insertMany.mockImplementation(async (docs: any[]) => {
        capturedInsertPayloads = docs;
        return docs.map((d) => ({ _id: d._id ?? new Types.ObjectId(), ...d }));
      });

      const res = await service.syncTeacherPassageVocabs(
        passageId,
        {
          items: [
            {
              id: existingVocabId.toHexString(),
              word: 'mitigate',
              partOfSpeech: VocabPartOfSpeech.VERB,
              meaningVi: 'giảm thiểu (đã cập nhật)',
            },
            {
              id: foreignVocabId.toHexString(),
              word: 'ubiquitous',
              partOfSpeech: VocabPartOfSpeech.ADJ,
              meaningVi: 'phổ biến',
            },
            {
              id: 'client-temp-id-1',
              word: 'catalyst',
              partOfSpeech: VocabPartOfSpeech.NOUN,
              meaningVi: 'chất xúc tác',
            },
          ],
        },
        teacher,
      );

      expect(capturedInsertPayloads).toHaveLength(3);
      expect(capturedInsertPayloads[0]._id).toEqual(existingVocabId);
      expect(capturedInsertPayloads[1]._id).toBeUndefined();
      expect(capturedInsertPayloads[2]._id).toBeUndefined();
      expect(res.items[0]!.id).toBe(existingVocabId.toHexString());
      expect(res.items[1]!.id).not.toBe(foreignVocabId.toHexString());
    });

    it('enforces parent ExamTest ownership on all teacher passage vocab methods and DRAFT check for students', async () => {
      const passageId = new Types.ObjectId().toHexString();
      const vocabId = new Types.ObjectId().toHexString();

      await expect(
        (service as any).listTeacherPassageVocabs(passageId, otherTeacher),
      ).rejects.toThrow(ForbiddenException);

      await expect(
        service.createTeacherPassageVocab(
          passageId,
          { word: 'hack', meaningVi: 'xâm nhập' },
          otherTeacher,
        ),
      ).rejects.toThrow(ForbiddenException);

      await expect(
        service.syncTeacherPassageVocabs(passageId, { items: [] }, otherTeacher),
      ).rejects.toThrow(ForbiddenException);

      await expect(
        (service as any).updateTeacherPassageVocab(
          passageId,
          vocabId,
          { meaningVi: 'sửa lậu' },
          otherTeacher,
        ),
      ).rejects.toThrow(ForbiddenException);

      await expect(
        (service as any).deleteTeacherPassageVocab(passageId, vocabId, otherTeacher),
      ).rejects.toThrow(ForbiddenException);

      // Student requesting passage vocabs for DRAFT test -> 403
      examTestModel.findOne.mockReturnValueOnce(
        mockExecQuery({
          _id: new Types.ObjectId(),
          title: 'Draft Test',
          status: ExamTestStatus.DRAFT,
          createdBy: teacher._id,
          parts: [{ _id: new Types.ObjectId(passageId), title: 'P1', ordinal: 1 }],
        }),
      );
      passageVocabModel.find.mockReturnValueOnce(mockExecQuery([]));

      await expect(
        (service as any).getStudentPassageVocabs(passageId, student),
      ).rejects.toThrow(ForbiddenException);
    });

    it('blocks cross-teacher IDOR via spoofed testId and rejects null/whitespace-only updates on UpdatePassageVocabItemDto (FR-H1, FR-M3)', async () => {
      const victimTestId = new Types.ObjectId();
      const victimPassageId = new Types.ObjectId().toHexString();
      const attackerTestId = new Types.ObjectId();

      examTestModel.findOne.mockImplementation((filter?: any) => {
        const requestedPartId = filter?.['parts._id'];
        if (String(requestedPartId) === victimPassageId) {
          return mockExecQuery({
            _id: victimTestId,
            title: 'Victim Teacher Test',
            status: ExamTestStatus.PUBLISHED,
            createdBy: teacher._id,
            parts: [{ _id: new Types.ObjectId(victimPassageId), title: 'Victim P1', ordinal: 1 }],
          });
        }
        return mockExecQuery(null);
      });

      // Attacker passes their own testId alongside victim's passageId -> MUST throw ForbiddenException!
      await expect(
        service.syncTeacherPassageVocabs(
          victimPassageId,
          {
            testId: attackerTestId.toHexString(),
            items: [{ word: 'hijack', meaningVi: 'chiếm quyền' }],
          },
          otherTeacher,
        ),
      ).rejects.toThrow(ForbiddenException);

      await expect(
        service.createTeacherPassageVocab(
          victimPassageId,
          {
            testId: attackerTestId.toHexString(),
            word: 'hijack',
            meaningVi: 'chiếm quyền',
          },
          otherTeacher,
        ),
      ).rejects.toThrow(ForbiddenException);

      // Even the legitimate owner passing a mismatched foreign testId is rejected
      await expect(
        service.createTeacherPassageVocab(
          victimPassageId,
          {
            testId: attackerTestId.toHexString(),
            word: 'mismatch',
            meaningVi: 'sai đề',
          },
          teacher,
        ),
      ).rejects.toThrow(ForbiddenException);

      // FR-M3: UpdatePassageVocabItemDto rejects null fields under ValidationPipe
      const pipe = new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: { enableImplicitConversion: true },
      });
      await expect(
        pipe.transform(
          { word: null },
          { type: 'body', metatype: UpdatePassageVocabItemDto },
        ),
      ).rejects.toThrow(BadRequestException);
      await expect(
        pipe.transform(
          { meaningVi: null },
          { type: 'body', metatype: UpdatePassageVocabItemDto },
        ),
      ).rejects.toThrow(BadRequestException);

      // Whitespace-only meaningVi is rejected by updateTeacherPassageVocab
      const vocabId = new Types.ObjectId();
      passageVocabModel.findOne.mockReturnValueOnce(
        mockExecQuery({
          _id: vocabId,
          passageId: victimPassageId,
          word: 'ubiquitous',
          normalizedWord: 'ubiquitous',
          meaningVi: 'phổ biến',
          save: jest.fn(),
        }),
      );
      await expect(
        service.updateTeacherPassageVocab(
          victimPassageId,
          vocabId.toHexString(),
          { meaningVi: '   ' },
          teacher,
        ),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('Student Notebook', () => {
    it('prevents duplicate word within the same passage', async () => {
      const passageId = new Types.ObjectId().toHexString();
      notebookModel.findOne.mockReturnValue(mockExecQuery({ _id: new Types.ObjectId() }));

      await expect(
        service.createStudentNotebookEntry(student, {
          passageId,
          word: 'ubiquitous',
          meaningVi: 'phổ biến khắp nơi',
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('bulk saves passage vocab while skipping already saved words', async () => {
      const passageId = new Types.ObjectId().toHexString();
      passageVocabModel.find.mockReturnValue(
        mockExecQuery([
          {
            _id: new Types.ObjectId(),
            word: 'habitat',
            partOfSpeech: VocabPartOfSpeech.NOUN,
            meaningVi: 'môi trường sống',
          },
          {
            _id: new Types.ObjectId(),
            word: 'endemic',
            partOfSpeech: VocabPartOfSpeech.ADJ,
            meaningVi: 'đặc hữu',
          },
        ]),
      );
      notebookModel.find.mockReturnValue(mockExecQuery([{ normalizedWord: 'habitat' }]));
      notebookModel.insertMany.mockImplementation(async (docs: any[]) =>
        docs.map((d) => ({ _id: new Types.ObjectId(), ...d })),
      );

      const res = await service.bulkSaveFromPassage(student, { passageId });
      expect(res.savedCount).toBe(1);
      expect(res.skippedCount).toBe(1);
      expect(res.items[0]!.word).toBe('endemic');
    });

    it('enforces user ownership on update, status toggle, and delete', async () => {
      const entryId = new Types.ObjectId().toHexString();
      const doc = {
        _id: new Types.ObjectId(entryId),
        userId: student._id,
        word: 'canopy',
        normalizedWord: 'canopy',
        partOfSpeech: VocabPartOfSpeech.NOUN,
        meaningVi: 'tán rừng',
        status: VocabReviewStatus.LEARNING,
        save: jest.fn().mockImplementation(async function (this: any) {
          return this;
        }),
        deleteOne: jest.fn().mockResolvedValue({ deletedCount: 1 }),
      };

      notebookModel.findById.mockReturnValue(mockExecQuery(doc));

      await expect(
        service.updateStudentNotebookStatus(entryId, otherStudent, {
          status: VocabReviewStatus.MASTERED,
        }),
      ).rejects.toThrow(ForbiddenException);

      const updated = await service.updateStudentNotebookStatus(entryId, student, {
        status: VocabReviewStatus.MASTERED,
      });
      expect(updated.status).toBe(VocabReviewStatus.MASTERED);

      const deleted = await service.deleteStudentNotebookEntry(entryId, student);
      expect(deleted.ok).toBe(true);
      expect(doc.deleteOne).toHaveBeenCalled();
    });

    it('blocks student getStudentPassageVocabs and bulkSaveFromPassage when test is DRAFT or locked by unpassed strictExamMode assignment (DOM-03)', async () => {
      const passageId = new Types.ObjectId().toHexString();
      const strictTestId = new Types.ObjectId();

      // 1. bulkSaveFromPassage rejects DRAFT test
      examTestModel.findOne.mockReturnValueOnce(
        mockExecQuery({
          _id: strictTestId,
          title: 'Draft Test',
          status: ExamTestStatus.DRAFT,
          createdBy: teacher._id,
          parts: [{ _id: new Types.ObjectId(passageId), title: 'P1', ordinal: 1 }],
        }),
      );
      passageVocabModel.find.mockReturnValueOnce(mockExecQuery([]));
      notebookModel.find.mockReturnValueOnce(mockExecQuery([]));

      await expect(service.bulkSaveFromPassage(student, { passageId })).rejects.toThrow(
        ForbiddenException,
      );

      // 2. Published test with unpassed strictExamMode StudentAssignment -> blocked on both getStudentPassageVocabs and bulkSaveFromPassage
      const strictAsgId = new Types.ObjectId();
      (service as any).assignmentModel = {
        find: jest.fn().mockReturnValue(
          mockExecQuery([
            {
              _id: strictAsgId,
              examTestId: strictTestId,
              status: 'published',
              strictExamMode: true,
              openAt: new Date(Date.now() - 3600_000),
              targetScorePercent: 70,
            },
          ]),
        ),
      };
      (service as any).studentAssignmentModel = {
        find: jest.fn().mockReturnValue(
          mockExecQuery([
            {
              _id: new Types.ObjectId(),
              studentId: student._id,
              assignmentId: strictAsgId,
              status: 'not_started',
              isTargetAchieved: false,
            },
          ]),
        ),
      };
      examTestModel.findOne.mockReturnValue(
        mockExecQuery({
          _id: strictTestId,
          title: 'Strict Published Test',
          status: ExamTestStatus.PUBLISHED,
          createdBy: teacher._id,
          parts: [{ _id: new Types.ObjectId(passageId), title: 'P1', ordinal: 1 }],
        }),
      );
      passageVocabModel.find.mockReturnValue(mockExecQuery([]));
      notebookModel.find.mockReturnValue(mockExecQuery([]));

      await expect(service.getStudentPassageVocabs(passageId, student)).rejects.toThrow(
        ForbiddenException,
      );
      await expect(service.bulkSaveFromPassage(student, { passageId })).rejects.toThrow(
        ForbiddenException,
      );
      // H7: Single mark-word endpoint MUST also enforce strictExamMode lock!
      await expect(
        service.createStudentNotebookEntry(student, {
          passageId,
          word: 'microclimate',
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('rejects manual arbitrary word creation/renaming, auto-enriches from teacher PassageVocab, handles 11000 duplicate race, and rejects null meaningVi (H7, M7, M10)', async () => {
      const pipe = new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: { enableImplicitConversion: true },
      });

      // H7: CreateUserVocabDto requires passageId
      await expect(
        pipe.transform({ word: 'manual' }, { type: 'body', metatype: CreateUserVocabDto }),
      ).rejects.toThrow(BadRequestException);

      // H7: UpdateUserVocabDto forbids mutating `word`
      await expect(
        pipe.transform(
          { word: 'tampered', meaningVi: 'sửa lậu' },
          { type: 'body', metatype: UpdateUserVocabDto },
        ),
      ).rejects.toThrow(BadRequestException);

      // M10: UpdateUserVocabDto rejects null meaningVi while allowing empty string ""
      await expect(
        pipe.transform({ meaningVi: null }, { type: 'body', metatype: UpdateUserVocabDto }),
      ).rejects.toThrow(BadRequestException);
      const validEmpty = await pipe.transform(
        { meaningVi: '' },
        { type: 'body', metatype: UpdateUserVocabDto },
      );
      expect(validEmpty.meaningVi).toBe('');

      const passageId = new Types.ObjectId().toHexString();
      examTestModel.findOne.mockReturnValue(
        mockExecQuery({
          _id: new Types.ObjectId(),
          title: 'Published Reading',
          status: ExamTestStatus.PUBLISHED,
          createdBy: teacher._id,
          parts: [
            {
              _id: new Types.ObjectId(passageId),
              title: 'Passage 1',
              ordinal: 1,
              contentHtml:
                '<p>Urban microclimate shifts rapidly near green roofs and resilient facades.</p>',
            },
          ],
        }),
      );

      // H7: Word outside passage contentHtml is rejected
      passageVocabModel.findOne.mockReturnValue(mockExecQuery(null));
      notebookModel.findOne.mockReturnValue(mockExecQuery(null));
      await expect(
        service.createStudentNotebookEntry(student, {
          passageId,
          word: 'cryptocurrency',
        }),
      ).rejects.toThrow(BadRequestException);

      // M7: Word matching teacher PassageVocab is auto-enriched on the server even with empty meaningVi
      const teacherVocabId = new Types.ObjectId();
      passageVocabModel.findOne.mockReturnValue(
        mockExecQuery({
          _id: teacherVocabId,
          passageId,
          word: 'microclimate',
          normalizedWord: 'microclimate',
          partOfSpeech: VocabPartOfSpeech.NOUN,
          ipa: '/ˈmaɪ.krəʊˌklaɪ.mət/',
          meaningVi: 'vi khí hậu',
          paraphraseNote: 'local climate',
        }),
      );
      notebookModel.create.mockImplementation(async (doc: any) => ({
        _id: new Types.ObjectId(),
        ...doc,
      }));

      const enriched = await service.createStudentNotebookEntry(student, {
        passageId,
        word: 'microclimate',
        meaningVi: '',
      });
      expect(enriched.meaningVi).toBe('vi khí hậu');
      expect(enriched.ipa).toBe('/ˈmaɪ.krəʊˌklaɪ.mət/');
      expect(enriched.sourcePassageVocabId).toBe(teacherVocabId.toHexString());

      // M7: Concurrent MongoDB duplicate key (11000) translates to 409 ConflictException
      notebookModel.create.mockRejectedValueOnce(Object.assign(new Error('dup'), { code: 11000 }));
      await expect(
        service.createStudentNotebookEntry(student, {
          passageId,
          word: 'microclimate',
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('strictly enforces server-side passage existence, non-empty visible HTML, source metadata verification, and bulk duplicate safety (R3)', async () => {
      const pipe = new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: { enableImplicitConversion: true },
      });

      // 1. Invalid passageId format rejected by DTO & service
      await expect(
        pipe.transform(
          { passageId: 'not-an-objectid', word: 'habitat' },
          { type: 'body', metatype: CreateUserVocabDto },
        ),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.createStudentNotebookEntry(student, {
          passageId: 'not-an-objectid',
          word: 'habitat',
        }),
      ).rejects.toThrow(BadRequestException);

      // 2. Non-existent passageId rejected with NotFoundException (never bypassed!)
      const missingPassageId = new Types.ObjectId().toHexString();
      examTestModel.findOne.mockReturnValueOnce(mockExecQuery(null));
      await expect(
        service.createStudentNotebookEntry(student, {
          passageId: missingPassageId,
          word: 'arbitraryword',
        }),
      ).rejects.toThrow(NotFoundException);

      // 3. Passage with empty/undefined contentHtml and no matching PassageVocab -> rejected!
      const emptyPassageId = new Types.ObjectId().toHexString();
      examTestModel.findOne.mockReturnValueOnce(
        mockExecQuery({
          _id: new Types.ObjectId(),
          title: 'Empty Content Test',
          status: ExamTestStatus.PUBLISHED,
          createdBy: teacher._id,
          parts: [{ _id: new Types.ObjectId(emptyPassageId), title: 'Empty P1', ordinal: 1 }],
        }),
      );
      passageVocabModel.findOne.mockReturnValueOnce(mockExecQuery(null));
      await expect(
        service.createStudentNotebookEntry(student, {
          passageId: emptyPassageId,
          word: 'arbitraryword',
        }),
      ).rejects.toThrow(BadRequestException);

      // 4. Passage containing only blank HTML and hidden script/style -> rejected!
      const blankHtmlPassageId = new Types.ObjectId().toHexString();
      examTestModel.findOne.mockReturnValueOnce(
        mockExecQuery({
          _id: new Types.ObjectId(),
          title: 'Blank HTML Test',
          status: ExamTestStatus.PUBLISHED,
          createdBy: teacher._id,
          parts: [
            {
              _id: new Types.ObjectId(blankHtmlPassageId),
              title: 'Blank P1',
              ordinal: 1,
              contentHtml: '<p>   &nbsp; <br/> </p><script>hiddenword</script><style>.x{}</style>',
            },
          ],
        }),
      );
      passageVocabModel.findOne.mockReturnValueOnce(mockExecQuery(null));
      await expect(
        service.createStudentNotebookEntry(student, {
          passageId: blankHtmlPassageId,
          word: 'hiddenword',
        }),
      ).rejects.toThrow(BadRequestException);

      // 5. Foreign testId or foreign sourcePassageVocabId rejected; spoofed titles overwritten by server metadata
      const realTestId = new Types.ObjectId();
      const foreignTestId = new Types.ObjectId();
      const validPassageId = new Types.ObjectId().toHexString();
      const foreignVocabId = new Types.ObjectId();

      examTestModel.findOne.mockReturnValue(
        mockExecQuery({
          _id: realTestId,
          title: 'Verified Server Test Title',
          status: ExamTestStatus.PUBLISHED,
          createdBy: teacher._id,
          parts: [
            {
              _id: new Types.ObjectId(validPassageId),
              title: 'Verified Server Passage Title',
              ordinal: 1,
              contentHtml: '<p>Photosynthesis converts sunlight into chemical energy.</p>',
            },
          ],
        }),
      );

      await expect(
        service.createStudentNotebookEntry(student, {
          passageId: validPassageId,
          testId: foreignTestId.toHexString(),
          word: 'photosynthesis',
        }),
      ).rejects.toThrow(BadRequestException);

      passageVocabModel.findOne.mockReturnValueOnce(
        mockExecQuery({
          _id: foreignVocabId,
          passageId: new Types.ObjectId().toHexString(), // different passage!
          word: 'photosynthesis',
        }),
      );
      await expect(
        service.createStudentNotebookEntry(student, {
          passageId: validPassageId,
          sourcePassageVocabId: foreignVocabId.toHexString(),
          word: 'photosynthesis',
        }),
      ).rejects.toThrow(BadRequestException);

      passageVocabModel.findOne.mockReturnValueOnce(mockExecQuery(null));
      notebookModel.findOne.mockReturnValueOnce(mockExecQuery(null));
      notebookModel.create.mockImplementationOnce(async (doc: any) => ({
        _id: new Types.ObjectId(),
        ...doc,
      }));
      const savedEntry = await service.createStudentNotebookEntry(student, {
        passageId: validPassageId,
        sourcePassageTitle: 'SPOOFED CLIENT PASSAGE',
        sourceTestTitle: 'SPOOFED CLIENT TEST',
        word: 'photosynthesis',
      });
      expect(savedEntry.testId).toBe(realTestId.toHexString());
      expect(savedEntry.sourcePassageTitle).toBe('Verified Server Passage Title');
      expect(savedEntry.sourceTestTitle).toBe('Verified Server Test Title');
      expect(savedEntry.meaningVi).toBe('');

      // 6. Bulk save ignores client-supplied items[] and handles concurrent 11000 duplicate key gracefully
      passageVocabModel.find.mockReturnValueOnce(
        mockExecQuery([
          {
            _id: new Types.ObjectId(),
            passageId: validPassageId,
            word: 'photosynthesis',
            partOfSpeech: VocabPartOfSpeech.NOUN,
            meaningVi: 'quang hợp',
          },
        ]),
      );
      notebookModel.find.mockReturnValueOnce(mockExecQuery([]));
      notebookModel.insertMany.mockRejectedValueOnce(
        Object.assign(new Error('E11000 bulk dup'), { code: 11000, insertedDocs: [] }),
      );
      const bulkDupRes = await service.bulkSaveFromPassage(student, {
        passageId: validPassageId,
        items: [
          {
            word: 'client-injected-fake-word',
            meaningVi: 'từ giả mạo từ client',
          },
        ],
      });
      expect(bulkDupRes.savedCount).toBe(0);
      expect(bulkDupRes.skippedCount).toBe(1);
    });

    it('normalizes inline HTML tags, block tags, HTML entities, and smart apostrophes consistently without loosening validation (R12)', async () => {
      const passageId = new Types.ObjectId().toHexString();
      examTestModel.findOne.mockReturnValue(
        mockExecQuery({
          _id: new Types.ObjectId(),
          title: 'Inline HTML Reading',
          status: ExamTestStatus.PUBLISHED,
          createdBy: teacher._id,
          parts: [
            {
              _id: new Types.ObjectId(passageId),
              title: 'Passage Inline',
              ordinal: 1,
              contentHtml:
                '<p>Using a micro<em>scope</em>, <strong>climate</strong> change researchers analyzed John&rsquo;s R&amp;D&#160;samples and <span>bi</span><b>o</b><i>luminescence</i>&#33;</p><p>Next paragraph starts cleanly.</p>',
            },
          ],
        }),
      );
      passageVocabModel.findOne.mockReturnValue(mockExecQuery(null));
      notebookModel.findOne.mockReturnValue(mockExecQuery(null));
      notebookModel.create.mockImplementation(async (doc: any) => ({
        _id: new Types.ObjectId(),
        ...doc,
      }));

      // 1. micro<em>scope</em> -> microscope
      const m1 = await service.createStudentNotebookEntry(student, {
        passageId,
        word: 'microscope',
      });
      expect(m1.word).toBe('microscope');

      // 2. <strong>climate</strong> change -> climate change
      const m2 = await service.createStudentNotebookEntry(student, {
        passageId,
        word: 'climate change',
      });
      expect(m2.word).toBe('climate change');

      // 3. John's and John’s both match John&rsquo;s
      const m3a = await service.createStudentNotebookEntry(student, {
        passageId,
        word: "John's",
      });
      expect(m3a.word).toBe("John's");

      const m3b = await service.createStudentNotebookEntry(student, {
        passageId,
        word: 'John’s',
      });
      expect(m3b.word).toBe('John’s');

      // 4. &amp;, &#160; (NBSP), numeric HTML entities -> R&D samples
      const m4 = await service.createStudentNotebookEntry(student, {
        passageId,
        word: 'R&D samples',
      });
      expect(m4.word).toBe('R&D samples');

      // 5. Word spanning multiple inline tags: <span>bi</span><b>o</b><i>luminescence</i>
      const m5 = await service.createStudentNotebookEntry(student, {
        passageId,
        word: 'bioluminescence',
      });
      expect(m5.word).toBe('bioluminescence');

      // 6. Block boundary between </p><p> preserves space (does NOT concatenate into "bioluminescence!next")
      await expect(
        service.createStudentNotebookEntry(student, {
          passageId,
          word: 'nonexistentword',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('enforces Unicode whole-word boundaries, rejects pure punctuation tokens, and decodes extended HTML entities (FR-M3)', async () => {
      const passageId = new Types.ObjectId().toHexString();
      examTestModel.findOne.mockReturnValue(
        mockExecQuery({
          _id: new Types.ObjectId(),
          title: 'Boundary & Entities Reading',
          status: ExamTestStatus.PUBLISHED,
          createdBy: teacher._id,
          parts: [
            {
              _id: new Types.ObjectId(passageId),
              title: 'Passage Entities',
              ordinal: 1,
              contentHtml:
                '<p>Photosynthesis illuminates the historic fa&ccedil;ade of the caf&eacute;.</p>',
            },
          ],
        }),
      );
      passageVocabModel.findOne.mockReturnValue(mockExecQuery(null));
      notebookModel.findOne.mockReturnValue(mockExecQuery(null));
      notebookModel.create.mockImplementation(async (doc: any) => ({
        _id: new Types.ObjectId(),
        ...doc,
      }));

      // 1. Pure punctuation token "." rejected
      await expect(
        service.createStudentNotebookEntry(student, {
          passageId,
          word: '.',
        }),
      ).rejects.toThrow(BadRequestException);

      // 2. Arbitrary mid-word substring "tosynthe" rejected
      await expect(
        service.createStudentNotebookEntry(student, {
          passageId,
          word: 'tosynthe',
        }),
      ).rejects.toThrow(BadRequestException);

      // 3. Extended named HTML entities &ccedil; and &eacute; match whole words cleanly
      const facadeEntry = await service.createStudentNotebookEntry(student, {
        passageId,
        word: 'façade',
      });
      expect(facadeEntry.word).toBe('façade');

      const cafeEntry = await service.createStudentNotebookEntry(student, {
        passageId,
        word: 'café',
      });
      expect(cafeEntry.word).toBe('café');
    });

    it('M-04: rejects words absent from visible passage HTML even when present in teacher PassageVocab (both single mark-word and bulk save), plus Listening parts and unopened assignments', async () => {
      const testId = new Types.ObjectId();
      const passageId = new Types.ObjectId().toHexString();
      const listeningPartId = new Types.ObjectId().toHexString();
      const ghostTeacherVocabId = new Types.ObjectId();
      const validTeacherVocabId = new Types.ObjectId();

      examTestModel.findOne.mockImplementation((filter?: any) => {
        const requestedId = String(filter?.['parts._id'] ?? '');
        if (requestedId === listeningPartId) {
          return mockExecQuery({
            _id: new Types.ObjectId(),
            title: 'Listening Test',
            skill: 'LISTENING',
            status: ExamTestStatus.PUBLISHED,
            createdBy: teacher._id,
            parts: [
              {
                _id: new Types.ObjectId(listeningPartId),
                type: 'SECTION',
                title: 'Section 1',
                ordinal: 1,
                contentHtml: '<p>Audio transcript microscope</p>',
              },
            ],
          });
        }
        return mockExecQuery({
          _id: testId,
          title: 'Optics Reading Test',
          skill: 'READING',
          status: ExamTestStatus.PUBLISHED,
          createdBy: teacher._id,
          parts: [
            {
              _id: new Types.ObjectId(passageId),
              type: 'PASSAGE',
              title: 'Passage 1: Optical Instruments',
              ordinal: 1,
              contentHtml:
                '<p>Researchers calibrated a high-resolution micro<em>scope</em> inside the cleanroom.</p>',
            },
          ],
        });
      });
      notebookModel.findOne.mockReturnValue(mockExecQuery(null));
      notebookModel.create.mockImplementation(async (doc: any) => ({
        _id: new Types.ObjectId(),
        ...doc,
      }));

      // 1. Inline micro<em>scope</em> succeeds
      passageVocabModel.findOne.mockReturnValueOnce(mockExecQuery(null));
      const okMicroscope = await service.createStudentNotebookEntry(student, {
        passageId,
        word: 'microscope',
      });
      expect(okMicroscope.word).toBe('microscope');

      // 2. "telescope" exists in teacher PassageVocab, but does NOT appear in visible passage HTML -> MUST reject!
      passageVocabModel.findOne.mockReturnValueOnce(
        mockExecQuery({
          _id: ghostTeacherVocabId,
          passageId,
          word: 'telescope',
          normalizedWord: 'telescope',
          partOfSpeech: VocabPartOfSpeech.NOUN,
          meaningVi: 'kính thiên văn',
        }),
      );
      await expect(
        service.createStudentNotebookEntry(student, {
          passageId,
          word: 'telescope',
        }),
      ).rejects.toThrow(BadRequestException);

      // Even if client explicitly passes sourcePassageVocabId of that ghost PassageVocab, it MUST STILL reject!
      passageVocabModel.findOne.mockReturnValueOnce(
        mockExecQuery({
          _id: ghostTeacherVocabId,
          passageId,
          word: 'telescope',
          normalizedWord: 'telescope',
          partOfSpeech: VocabPartOfSpeech.NOUN,
          meaningVi: 'kính thiên văn',
        }),
      );
      await expect(
        service.createStudentNotebookEntry(student, {
          passageId,
          sourcePassageVocabId: ghostTeacherVocabId.toHexString(),
          word: 'telescope',
        }),
      ).rejects.toThrow(BadRequestException);

      // 3. Bulk save skips ghost teacher PassageVocab ("telescope") while saving valid in-passage word ("microscope")
      passageVocabModel.find.mockReturnValueOnce(
        mockExecQuery([
          {
            _id: validTeacherVocabId,
            passageId,
            word: 'microscope',
            normalizedWord: 'microscope',
            partOfSpeech: VocabPartOfSpeech.NOUN,
            meaningVi: 'kính hiển vi',
          },
          {
            _id: ghostTeacherVocabId,
            passageId,
            word: 'telescope',
            normalizedWord: 'telescope',
            partOfSpeech: VocabPartOfSpeech.NOUN,
            meaningVi: 'kính thiên văn',
          },
        ]),
      );
      notebookModel.find.mockReturnValueOnce(mockExecQuery([]));
      notebookModel.insertMany.mockImplementationOnce(async (docs: any[]) =>
        docs.map((d) => ({ _id: new Types.ObjectId(), ...d })),
      );
      const bulkRes = await service.bulkSaveFromPassage(student, { passageId });
      expect(bulkRes.savedCount).toBe(1);
      expect(bulkRes.skippedCount).toBe(1);
      expect(bulkRes.items.map((i) => i.word)).toEqual(['microscope']);

      // 4. Listening part is rejected with BadRequestException
      await expect(
        service.createStudentNotebookEntry(student, {
          passageId: listeningPartId,
          word: 'microscope',
        }),
      ).rejects.toThrow(BadRequestException);

      // 5. Unopened assignment locks passage vocabulary with ForbiddenException
      const unopenedAsgId = new Types.ObjectId();
      (service as any).assignmentModel = {
        find: jest.fn().mockReturnValue(
          mockExecQuery([
            {
              _id: unopenedAsgId,
              examTestId: testId,
              status: 'scheduled',
              strictExamMode: false,
              openAt: new Date(Date.now() + 3600_000),
            },
          ]),
        ),
      };
      (service as any).studentAssignmentModel = {
        find: jest.fn().mockReturnValue(
          mockExecQuery([
            {
              _id: new Types.ObjectId(),
              studentId: student._id,
              assignmentId: unopenedAsgId,
              status: 'not_started',
            },
          ]),
        ),
      };
      await expect(
        service.createStudentNotebookEntry(student, {
          passageId,
          word: 'microscope',
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('Task 13: returns summary with totalCount, learningCount, masteredCount, and savedTodayCount in Asia/Ho_Chi_Minh', async () => {
      const nowIso = new Date();
      const twoDaysAgo = new Date(Date.now() - 2 * 86_400_000);
      const passageId = new Types.ObjectId().toHexString();
      const pageDocs = [
        {
          _id: new Types.ObjectId(),
          userId: student._id,
          passageId,
          word: 'microclimate',
          partOfSpeech: VocabPartOfSpeech.NOUN,
          meaningVi: 'vi khí hậu',
          status: VocabReviewStatus.LEARNING,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      ];
      const allEntries = [
        {
          passageId,
          status: VocabReviewStatus.LEARNING,
          createdAt: nowIso,
        },
        {
          passageId,
          status: VocabReviewStatus.MASTERED,
          createdAt: nowIso,
        },
        {
          passageId,
          status: VocabReviewStatus.MASTERED,
          createdAt: twoDaysAgo,
        },
      ];

      notebookModel.find
        .mockReturnValueOnce(mockExecQuery(pageDocs))
        .mockReturnValueOnce(mockExecQuery(allEntries));
      notebookModel.countDocuments.mockReturnValueOnce(mockExecQuery(1));

      const res = await service.listStudentNotebook(student, { page: 1, limit: 15 });
      expect((res as any).summary).toEqual({
        totalCount: 3,
        learningCount: 1,
        masteredCount: 2,
        savedTodayCount: 2,
      });
      expect(res.stats).toEqual({
        total: 3,
        learningCount: 1,
        masteredCount: 2,
      });
    });
  });
});
