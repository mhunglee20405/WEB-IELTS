import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { ExamTestsService } from './exam-tests.service';
import { ExamTest } from 'src/database/schemas/exam-test.schema';
import { UserDocument } from 'src/database/schemas/user.schema';
import {
  ExamSkill,
  ExamMode,
  ExamPreset,
  ExamTestStatus,
  PartType,
  ExamQuestionType,
  UserRole,
  UserStatus,
} from 'src/database/schemas/enums';

describe('ExamTestsService', () => {
  let service: ExamTestsService;
  let examTestModel: any;

  const teacherAId = new Types.ObjectId();
  const teacherBId = new Types.ObjectId();
  const studentId = new Types.ObjectId();

  const teacherA = {
    _id: teacherAId,
    role: UserRole.TEACHER,
    status: UserStatus.ACTIVE,
  } as unknown as UserDocument;

  const teacherB = {
    _id: teacherBId,
    role: UserRole.TEACHER,
    status: UserStatus.ACTIVE,
  } as unknown as UserDocument;

  const student = {
    _id: studentId,
    role: UserRole.STUDENT,
    status: UserStatus.ACTIVE,
  } as unknown as UserDocument;

  beforeEach(async () => {
    function mockDoc(obj: any) {
      return {
        ...obj,
        _id: obj._id || new Types.ObjectId(),
        save: jest.fn().mockResolvedValue(obj),
        toObject: jest.fn().mockReturnValue(obj),
      };
    }

    examTestModel = jest.fn().mockImplementation((dto) => mockDoc(dto));
    examTestModel.findById = jest.fn();
    examTestModel.findByIdAndDelete = jest.fn();
    examTestModel.find = jest.fn();
    examTestModel.countDocuments = jest.fn();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ExamTestsService,
        {
          provide: getModelToken(ExamTest.name),
          useValue: examTestModel,
        },
      ],
    }).compile();

    service = module.get<ExamTestsService>(ExamTestsService);
  });

  describe('create', () => {
    it('creates a draft exam test for teacher', async () => {
      const res = await service.create(
        {
          title: 'IELTS Reading 01',
          skill: ExamSkill.READING,
          allowedModes: [ExamMode.PART, ExamMode.FULL],
          passScore: 70,
        },
        teacherA,
      );

      expect(res).toBeDefined();
      expect(res.title).toBe('IELTS Reading 01');
      expect(res.status).toBe(ExamTestStatus.DRAFT);
      expect(res.version).toBe(1);
    });

    it('rejects student from creating exam test with 403', async () => {
      await expect(
        service.create(
          {
            title: 'Hacked Test',
            skill: ExamSkill.READING,
          },
          student,
        ),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('ownership & DRAFT rules', () => {
    it('prevents Teacher B from modifying Teacher A test', async () => {
      const testDoc = {
        _id: new Types.ObjectId(),
        title: 'Teacher A Test',
        createdBy: teacherAId,
        status: ExamTestStatus.DRAFT,
        parts: [],
        toObject: () => testDoc,
        save: jest.fn(),
      };
      examTestModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(testDoc),
      });

      await expect(
        service.update(testDoc._id.toHexString(), { title: 'New Title' }, teacherB),
      ).rejects.toThrow(ForbiddenException);
    });

    it('saves live Listening timers without publishing draft content or bumping the version', async () => {
      const id = new Types.ObjectId();
      const test = {
        _id: new Types.ObjectId(), skill: ExamSkill.LISTENING, status: ExamTestStatus.PUBLISHED,
        title: 'Live', createdBy: teacherAId, version: 3, parts: [{ _id: id, durationSeconds: 400 }],
        draft: { title: 'Pending', parts: [{ _id: id, durationSeconds: 300 }] },
        markModified: jest.fn(), save: jest.fn(),
      };
      test.save.mockResolvedValue(test);
      examTestModel.findById.mockReturnValue({ exec: jest.fn().mockResolvedValue(test) });
      const timing = { fullDurationSeconds: 2400, retryDurationSeconds: 0, publishedPartTimings: [] };
      await expect(service.update(test._id.toHexString(), { ...timing, fullDurationSeconds: 181 * 60 }, teacherA)).rejects.toThrow();
      await expect(service.update(test._id.toHexString(), { ...timing,
        publishedPartTimings: [{ id: id.toHexString(), durationSeconds: 181 * 60 }] }, teacherA)).rejects.toThrow();
      await expect(service.update(test._id.toHexString(), { ...timing,
        publishedPartTimings: [{ id: new Types.ObjectId().toHexString(), durationSeconds: 0 }] }, teacherA))
        .rejects.toThrow('Phần nghe chưa được xuất bản.');
      expect(test.save).not.toHaveBeenCalled();
      await service.update(test._id.toHexString(), {
        fullDurationSeconds: 2400, retryDurationSeconds: 0,
        publishedPartTimings: [{ id: id.toHexString(), durationSeconds: 0 }],
      }, teacherA);
      expect(test).toMatchObject({
        title: 'Live', version: 3, fullDurationSeconds: 2400, retryDurationSeconds: 0,
        parts: [{ durationSeconds: 0 }],
        draft: { title: 'Pending', parts: [{ durationSeconds: 0 }], retryDurationSeconds: 0 },
      });
    });

    it('routes metadata update and replaceStructure on PUBLISHED tests into draft, preserving part/group IDs until publish bumps version', async () => {
      const existingPartId = new Types.ObjectId();
      const existingGroupId = new Types.ObjectId();
      const testDoc: any = {
        _id: new Types.ObjectId(),
        title: 'Published Test',
        skill: ExamSkill.READING,
        version: 1,
        createdBy: teacherAId,
        status: ExamTestStatus.PUBLISHED,
        set: jest.fn(function (this: any, key: string, val: any) {
          this[key] = val;
        }),
        markModified: jest.fn(),
        parts: [
          {
            _id: existingPartId,
            ordinal: 1,
            type: PartType.PASSAGE,
            title: 'Passage 1',
            contentHtml: '<p>Old</p>',
            questionGroups: [
              {
                _id: existingGroupId,
                type: ExamQuestionType.TRUE_FALSE_NOT_GIVEN,
                order: 1,
                questions: [
                  { number: 1, prompt: 'Q1', type: ExamQuestionType.TRUE_FALSE_NOT_GIVEN, points: 1, grading: { acceptedKeys: ['TRUE'] } },
                ],
              },
            ],
          },
        ],
        toObject() {
          return this;
        },
        save: jest.fn().mockImplementation(function (this: any) {
          return Promise.resolve(this);
        }),
      };
      examTestModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(testDoc),
      });

      const updatedMeta: any = await service.update(
        testDoc._id.toHexString(),
        { title: 'Updated Published Title' },
        teacherA,
      );
      expect(updatedMeta.title).toBe('Updated Published Title');
      expect(updatedMeta.activeVersion).toBe(1);
      expect(updatedMeta.hasDraft).toBe(true);
      expect(testDoc.title).toBe('Published Test');

      const updatedStruct: any = await service.replaceStructure(
        testDoc._id.toHexString(),
        {
          parts: [
            {
              id: existingPartId.toHexString(),
              ordinal: 1,
              type: PartType.PASSAGE,
              title: 'Passage 1 Updated',
              contentHtml: '<p>Updated reading text</p>',
              questionGroups: [
                {
                  id: existingGroupId.toHexString(),
                  type: ExamQuestionType.TRUE_FALSE_NOT_GIVEN,
                  order: 1,
                  questions: [
                    { number: 1, prompt: 'Q1 fixed', type: ExamQuestionType.TRUE_FALSE_NOT_GIVEN, points: 1, grading: { acceptedKeys: ['FALSE'] } },
                  ],
                },
              ],
            },
          ],
        },
        teacherA,
      );
      expect(updatedStruct.version).toBe(1);
      expect(updatedStruct.activeVersion).toBe(1);
      expect(updatedStruct.hasDraft).toBe(true);
      expect(updatedStruct.draftVersion).toBe(2);
      expect(updatedStruct.parts[0].id).toBe(existingPartId.toHexString());
      expect(updatedStruct.parts[0].questionGroups[0].id).toBe(existingGroupId.toHexString());
      expect(testDoc.parts[0].title).toBe('Passage 1');

      const previewWorking: any = await service.preview(testDoc._id.toHexString(), teacherA);
      expect(previewWorking.title).toBe('Updated Published Title');
      expect(previewWorking.parts[0].title).toBe('Passage 1 Updated');

      const publishedV2: any = await service.publish(testDoc._id.toHexString(), teacherA);
      expect(publishedV2.version).toBe(2);
      expect(publishedV2.hasDraft).toBe(false);
      expect(testDoc.set).toHaveBeenCalledWith('draft', undefined);
      expect(String(testDoc.parts[0]._id)).toBe(existingPartId.toHexString());
      expect(String(testDoc.parts[0].questionGroups[0]._id)).toBe(existingGroupId.toHexString());
      expect(testDoc.parts[0].title).toBe('Passage 1 Updated');
      expect(testDoc.versionSnapshots[0].version).toBe(1);
    });

    it('rejects addPart, updatePart, deletePart, addQuestionGroup, and updateQuestionGroup on PUBLISHED test', async () => {
      const pId = new Types.ObjectId();
      const gId = new Types.ObjectId();
      const testDoc = {
        _id: new Types.ObjectId(),
        title: 'Published Test',
        skill: ExamSkill.READING,
        createdBy: teacherAId,
        status: ExamTestStatus.PUBLISHED,
        parts: [
          {
            _id: pId,
            ordinal: 1,
            type: PartType.PASSAGE,
            title: 'Passage 1',
            questionGroups: [{ _id: gId, type: ExamQuestionType.TRUE_FALSE_NOT_GIVEN, questions: [] }],
          },
        ],
        toObject: () => testDoc,
        save: jest.fn(),
      };
      examTestModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(testDoc),
      });

      await expect(
        service.addPart(
          testDoc._id.toHexString(),
          { type: PartType.PASSAGE, ordinal: 2, title: 'Passage 2' },
          teacherA,
        ),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.updatePart(testDoc._id.toHexString(), pId.toHexString(), { title: 'Edited' }, teacherA),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.deletePart(testDoc._id.toHexString(), pId.toHexString(), teacherA),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.addQuestionGroup(
          testDoc._id.toHexString(),
          pId.toHexString(),
          {
            type: ExamQuestionType.TRUE_FALSE_NOT_GIVEN,
            order: 1,
            questions: [
              { number: 1, prompt: 'Q1', type: ExamQuestionType.TRUE_FALSE_NOT_GIVEN, points: 1, grading: { acceptedKeys: ['TRUE'], caseSensitive: false } },
            ],
          },
          teacherA,
        ),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.updateQuestionGroup(
          testDoc._id.toHexString(),
          gId.toHexString(),
          { title: 'Edited group' },
          teacherA,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects modification if test is ARCHIVED', async () => {
      const testDoc = {
        _id: new Types.ObjectId(),
        title: 'Archived Test',
        createdBy: teacherAId,
        status: ExamTestStatus.ARCHIVED,
        parts: [],
        toObject: () => testDoc,
        save: jest.fn(),
      };
      examTestModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(testDoc),
      });

      await expect(
        service.update(testDoc._id.toHexString(), { title: 'New Title' }, teacherA),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('addPart & validateTest', () => {
    it('rejects adding SECTION part to a READING test', async () => {
      const testDoc = {
        _id: new Types.ObjectId(),
        title: 'Reading Test',
        skill: ExamSkill.READING,
        createdBy: teacherAId,
        status: ExamTestStatus.DRAFT,
        parts: [],
        toObject: () => testDoc,
        save: jest.fn(),
      };
      examTestModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(testDoc),
      });

      await expect(
        service.addPart(
          testDoc._id.toHexString(),
          {
            type: PartType.SECTION,
            ordinal: 1,
            title: 'Section 1',
          },
          teacherA,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('validates test and flags incomplete parts and missing grading', async () => {
      const testDoc = {
        _id: new Types.ObjectId(),
        title: 'Incomplete Test',
        skill: ExamSkill.READING,
        createdBy: teacherAId,
        status: ExamTestStatus.DRAFT,
        parts: [
          {
            _id: new Types.ObjectId(),
            ordinal: 1,
            title: 'Passage 1',
            contentHtml: '<p>Reading content</p>',
            questionGroups: [
              {
                _id: new Types.ObjectId(),
                type: ExamQuestionType.TRUE_FALSE_NOT_GIVEN,
                questions: [
                  {
                    number: 1,
                    prompt: 'Q1',
                    points: 1,
                    grading: { acceptedKeys: [] }, // missing acceptedKeys
                  },
                ],
              },
            ],
          },
        ],
        toObject: () => testDoc,
        save: jest.fn(),
      };
      examTestModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(testDoc),
      });

      const validation = await service.validateTest(testDoc._id.toHexString(), teacherA);
      expect(validation.isValid).toBe(false);
      expect(validation.errors).toEqual([
        'Câu 1: Vui lòng nhập đáp án đúng cho câu hỏi.',
      ]);
      expect(validation.errors.join(' ')).not.toMatch(/contentHtml|acceptedKeys|grading/i);
    });

    it('publishes valid test and makes it immutable', async () => {
      const testDoc = {
        _id: new Types.ObjectId(),
        title: 'Complete Test',
        skill: ExamSkill.READING,
        createdBy: teacherAId,
        status: ExamTestStatus.DRAFT,
        passScore: 70,
        parts: [
          {
            _id: new Types.ObjectId(),
            ordinal: 1,
            title: 'Passage 1',
            contentHtml: '<p>Complete reading content</p>',
            questionGroups: [
              {
                _id: new Types.ObjectId(),
                type: ExamQuestionType.TRUE_FALSE_NOT_GIVEN,
                questions: [
                  {
                    number: 1,
                    prompt: 'Q1',
                    points: 1,
                    grading: { acceptedKeys: ['TRUE'] },
                  },
                ],
              },
            ],
          },
        ],
        toObject: () => testDoc,
        save: jest.fn().mockImplementation(function (this: any) {
          return Promise.resolve(this);
        }),
      };
      examTestModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(testDoc),
      });

      const published = await service.publish(testDoc._id.toHexString(), teacherA);
      expect(published).toBeDefined();
      expect(testDoc.status).toBe(ExamTestStatus.PUBLISHED);
    });
  });

  describe('preview', () => {
    it('returns student safe view without grading metadata', async () => {
      const testDoc = {
        _id: new Types.ObjectId(),
        title: 'Preview Test',
        skill: ExamSkill.READING,
        createdBy: teacherAId,
        status: ExamTestStatus.DRAFT,
        passScore: 70,
        parts: [
          {
            _id: new Types.ObjectId(),
            ordinal: 1,
            title: 'Passage 1',
            contentHtml: '<p>Content</p>',
            questionGroups: [
              {
                _id: new Types.ObjectId(),
                type: ExamQuestionType.TRUE_FALSE_NOT_GIVEN,
                questions: [
                  {
                    number: 1,
                    prompt: 'Statement 1',
                    points: 1,
                    grading: { acceptedKeys: ['TRUE'] },
                  },
                ],
              },
            ],
          },
        ],
        toObject: () => testDoc,
      };
      examTestModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(testDoc),
      });

      const preview = await service.preview(testDoc._id.toHexString(), teacherA, ExamMode.PART, testDoc.parts[0]._id.toHexString());
      expect(preview).toBeDefined();
      expect((preview as any).questionGroups[0].questions[0]).not.toHaveProperty('grading');
    });
  });

  describe('deleteTest', () => {
    it('deletes test successfully when teacher owns it', async () => {
      const testDoc = {
        _id: new Types.ObjectId(),
        title: 'Draft Test To Delete',
        createdBy: teacherAId,
        status: ExamTestStatus.DRAFT,
      };
      examTestModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(testDoc),
      });
      examTestModel.findByIdAndDelete.mockReturnValue({
        exec: jest.fn().mockResolvedValue(testDoc),
      });

      const res = await service.deleteTest(testDoc._id.toHexString(), teacherA);
      expect(res.ok).toBe(true);
      expect(examTestModel.findByIdAndDelete).toHaveBeenCalledWith(testDoc._id.toHexString());
    });

    it('rejects deletion with 403 when teacher does not own the test', async () => {
      const testDoc = {
        _id: new Types.ObjectId(),
        title: 'Teacher A Test',
        createdBy: teacherAId,
        status: ExamTestStatus.DRAFT,
      };
      examTestModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(testDoc),
      });

      await expect(
        service.deleteTest(testDoc._id.toHexString(), teacherB),
      ).rejects.toThrow(ForbiddenException);
    });

    it('throws 404 if test does not exist', async () => {
      examTestModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });

      await expect(
        service.deleteTest(new Types.ObjectId().toHexString(), teacherA),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('findAllPublished', () => {
    it('constructs correct query filters for skill, mode, difficulty, and search', async () => {
      const mockQueryChain = {
        sort: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        limit: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue([
          {
            _id: new Types.ObjectId(),
            title: 'IELTS Academic Reading Test 01',
            subtitle: 'Passage 1',
            skill: ExamSkill.READING,
            difficulty: 'TARGET_65',
            tags: ['Reading', 'Academic'],
            allowedModes: [ExamMode.PART, ExamMode.FULL],
            status: ExamTestStatus.PUBLISHED,
            parts: [],
          },
        ]),
      };
      examTestModel.find.mockReturnValue(mockQueryChain);
      examTestModel.countDocuments.mockReturnValue({
        exec: jest.fn().mockResolvedValue(1),
      });

      const res = await service.findAllPublished({
        skill: ExamSkill.READING,
        mode: ExamMode.PART,
        difficulty: 'TARGET_65',
        search: 'Reading',
        page: 1,
        limit: 20,
      });

      expect(res.items).toHaveLength(1);
      expect(res.items[0].difficulty).toBe('TARGET_65');
      expect(res.items[0].passScore).toBe(70);
      expect(res.items[0].fullDurationSeconds).toBe(3600);
      expect(res.items[0].totalDurationSeconds).toBe(3600);
      expect(res.items[0].partCount).toBe(0);
      expect(examTestModel.find).toHaveBeenCalledWith(
        expect.objectContaining({
          $and: expect.arrayContaining([
            { status: ExamTestStatus.PUBLISHED },
            { skill: ExamSkill.READING },
            { allowedModes: ExamMode.PART },
          ]),
        }),
      );
    });
  });

  describe('VOCABULARY & GRAMMAR quiz tests', () => {
    it('allows creating, validating without passage/audio, and editing even after PUBLISHED', async () => {
      const created = await service.create(
        {
          title: 'Academic Vocabulary Quiz 01',
          skill: ExamSkill.VOCABULARY,
          fullDurationSeconds: 600,
        },
        teacherA,
      );

      expect(created.skill).toBe(ExamSkill.VOCABULARY);
      expect(created.allowedModes).toEqual([ExamMode.FULL]);
      expect(created.totalDurationSeconds).toBe(600);

      const publishedQuizDoc: any = {
        _id: new Types.ObjectId(),
        title: 'Published Grammar Quiz',
        skill: ExamSkill.GRAMMAR,
        status: ExamTestStatus.PUBLISHED,
        createdBy: teacherAId,
        parts: [
          {
            _id: new Types.ObjectId(),
            ordinal: 1,
            type: PartType.QUIZ,
            title: 'Grammar Quiz',
            questionGroups: [
              {
                _id: new Types.ObjectId(),
                type: ExamQuestionType.MULTIPLE_CHOICE_SINGLE,
                order: 1,
                questions: [
                  {
                    number: 1,
                    prompt: 'Choose the right option.',
                    type: ExamQuestionType.MULTIPLE_CHOICE_SINGLE,
                    points: 1,
                    options: [
                      { key: 'A', text: 'opt A' },
                      { key: 'B', text: 'opt B' },
                    ],
                    grading: { acceptedKeys: ['A'] },
                    explanation: 'Because A is grammatically correct.',
                  },
                ],
              },
            ],
          },
        ],
        toObject() {
          return this;
        },
        save: jest.fn().mockImplementation(async function (this: any) {
          return this;
        }),
      };

      examTestModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(publishedQuizDoc),
      });

      const validation = await service.validateTest(publishedQuizDoc._id.toHexString(), teacherA);
      expect(validation.valid).toBe(true);
      expect(validation.totalQuestions).toBe(1);

      const updated = await service.update(
        publishedQuizDoc._id.toHexString(),
        { title: 'Updated Published Grammar Quiz' },
        teacherA,
      );
      expect(updated.title).toBe('Updated Published Grammar Quiz');
      expect(updated.parts[0].questionGroups[0].questions[0].explanation).toBe(
        'Because A is grammatically correct.',
      );
    });
  });

  describe('DRAFT cross-teacher isolation, maxSelections/diagramImageUrl, deleteQuestionGroup, archiveTest & replaceStructure', () => {
    it('blocks non-owner teacher from reading another teacher DRAFT test in findByIdStudent and findPartStudent', async () => {
      const partId = new Types.ObjectId();
      const draftDoc: any = {
        _id: new Types.ObjectId(),
        title: 'Private Draft Test',
        skill: ExamSkill.READING,
        status: ExamTestStatus.DRAFT,
        createdBy: teacherAId,
        parts: [{ _id: partId, ordinal: 1, type: PartType.PASSAGE, title: 'P1', questionGroups: [] }],
        toObject() {
          return this;
        },
      };
      examTestModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(draftDoc),
      });

      await expect(
        service.findByIdStudent(draftDoc._id.toHexString(), teacherB),
      ).rejects.toThrow(ForbiddenException);

      await expect(
        service.findPartStudent(draftDoc._id.toHexString(), partId.toHexString(), teacherB),
      ).rejects.toThrow(ForbiddenException);

      // Owner teacherA is still allowed
      const ownerView = await service.findByIdStudent(draftDoc._id.toHexString(), teacherA);
      expect(ownerView.id).toBe(draftDoc._id.toHexString());
    });

    it('maps maxSelections and diagramImageUrl in student-safe and teacher-detailed mappers', async () => {
      const partId = new Types.ObjectId();
      const publishedDoc: any = {
        _id: new Types.ObjectId(),
        title: 'Diagram & Multi Test',
        skill: ExamSkill.LISTENING,
        status: ExamTestStatus.PUBLISHED,
        createdBy: teacherAId,
        parts: [
          {
            _id: partId,
            ordinal: 1,
            type: PartType.SECTION,
            title: 'Section 1',
            audioPlaybackUrl: '/audio/s1.wav',
            questionGroups: [
              {
                _id: new Types.ObjectId(),
                type: ExamQuestionType.MULTIPLE_CHOICE_MULTIPLE,
                order: 1,
                diagramImageUrl: '/api/v1/media/images/stream/floorplan.png',
                questions: [
                  {
                    number: 1,
                    prompt: 'Select TWO options',
                    type: ExamQuestionType.MULTIPLE_CHOICE_MULTIPLE,
                    points: 1,
                    maxSelections: 2,
                    options: [
                      { key: 'A', text: 'A' },
                      { key: 'B', text: 'B' },
                      { key: 'C', text: 'C' },
                    ],
                    grading: { acceptedKeys: ['A', 'C'] },
                  },
                ],
              },
            ],
          },
        ],
        toObject() {
          return this;
        },
      };
      examTestModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(publishedDoc),
      });

      const studentPart = await service.findPartStudent(
        publishedDoc._id.toHexString(),
        partId.toHexString(),
        student,
      );
      expect((studentPart.questionGroups[0] as any).diagramImageUrl).toBe(
        '/api/v1/media/images/stream/floorplan.png',
      );
      expect(studentPart.questionGroups[0].questions[0].maxSelections).toBe(2);

      const teacherDetailed = await service.findByIdTeacher(
        publishedDoc._id.toHexString(),
        teacherA,
      );
      expect((teacherDetailed.parts[0].questionGroups[0] as any).diagramImageUrl).toBe(
        '/api/v1/media/images/stream/floorplan.png',
      );
    });

    it('supports deleteQuestionGroup, archiveTest, and atomic replaceStructure preserving only owned part IDs', async () => {
      const ownedPartId = new Types.ObjectId();
      const foreignPartId = new Types.ObjectId();
      const group1Id = new Types.ObjectId();
      const group2Id = new Types.ObjectId();

      const draftDoc: any = {
        _id: new Types.ObjectId(),
        title: 'Editable Draft',
        skill: ExamSkill.READING,
        status: ExamTestStatus.DRAFT,
        createdBy: teacherAId,
        parts: [
          {
            _id: ownedPartId,
            ordinal: 1,
            type: PartType.PASSAGE,
            title: 'Passage 1',
            contentHtml: '<p>Text</p>',
            questionGroups: [
              {
                _id: group1Id,
                type: ExamQuestionType.TRUE_FALSE_NOT_GIVEN,
                order: 1,
                questions: [{ number: 1, prompt: 'Q1', points: 1, grading: { acceptedKeys: ['TRUE'] } }],
              },
              {
                _id: group2Id,
                type: ExamQuestionType.SHORT_ANSWER,
                order: 2,
                questions: [{ number: 2, prompt: 'Q2', points: 1, grading: { acceptedKeys: ['ans'] } }],
              },
            ],
          },
        ],
        toObject() {
          return this;
        },
        save: jest.fn().mockImplementation(async function (this: any) {
          return this;
        }),
      };
      examTestModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(draftDoc),
      });

      // 1. deleteQuestionGroup
      const afterDeleteGroup = await (service as any).deleteQuestionGroup(
        draftDoc._id.toHexString(),
        group1Id.toHexString(),
        teacherA,
      );
      expect(afterDeleteGroup.parts[0].questionGroups).toHaveLength(1);
      expect(afterDeleteGroup.totalQuestions).toBe(1);

      // 2. replaceStructure: preserves ownedPartId, rejects reusing foreignPartId, single save()
      draftDoc.save.mockClear();
      const afterReplace = await (service as any).replaceStructure(
        draftDoc._id.toHexString(),
        {
          parts: [
            {
              id: ownedPartId.toHexString(),
              type: PartType.PASSAGE,
              ordinal: 1,
              title: 'Updated Passage 1',
              contentHtml: '<p>Updated</p>',
              questionGroups: [
                {
                  type: ExamQuestionType.MULTIPLE_CHOICE_MULTIPLE,
                  order: 1,
                  diagramImageUrl: '/api/v1/media/images/stream/chart.png',
                  questions: [
                    {
                      number: 1,
                      prompt: 'Pick 2',
                      type: ExamQuestionType.MULTIPLE_CHOICE_MULTIPLE,
                      points: 2,
                      maxSelections: 2,
                      options: [
                        { key: 'A', text: 'A' },
                        { key: 'B', text: 'B' },
                      ],
                      grading: { acceptedKeys: ['A', 'B'] },
                    },
                  ],
                },
              ],
            },
            {
              id: foreignPartId.toHexString(),
              type: PartType.PASSAGE,
              ordinal: 2,
              title: 'New Passage 2',
              contentHtml: '<p>Second</p>',
              questionGroups: [
                {
                  type: ExamQuestionType.SHORT_ANSWER,
                  order: 1,
                  questions: [
                    {
                      number: 2,
                      prompt: 'Q2',
                      type: ExamQuestionType.SHORT_ANSWER,
                      points: 1,
                      grading: { acceptedKeys: ['0'] },
                    },
                  ],
                },
              ],
            },
          ],
        },
        teacherA,
      );

      expect(draftDoc.save).toHaveBeenCalledTimes(1);
      expect(afterReplace.parts).toHaveLength(2);
      expect(afterReplace.parts[0].id).toBe(ownedPartId.toHexString());
      expect(afterReplace.parts[1].id).not.toBe(foreignPartId.toHexString());
      expect(afterReplace.totalQuestions).toBe(2);

      // 3. replaceStructure rejects blank question prompt with detailed user-friendly error
      let structureErr: unknown;
      try {
        await (service as any).replaceStructure(
          draftDoc._id.toHexString(),
          {
            parts: [
              {
                id: ownedPartId.toHexString(),
                type: PartType.PASSAGE,
                ordinal: 1,
                title: 'Updated Passage 1',
                contentHtml: '<p>Updated</p>',
                questionGroups: [
                  {
                    type: ExamQuestionType.SHORT_ANSWER,
                    order: 1,
                    questions: [
                      {
                        number: 6,
                        prompt: '   ',
                        type: ExamQuestionType.SHORT_ANSWER,
                        points: 1,
                        grading: { acceptedKeys: ['ans'] },
                      },
                    ],
                  },
                ],
              },
            ],
          },
          teacherA,
        );
      } catch (err) {
        structureErr = err;
      }
      expect(structureErr).toBeInstanceOf(BadRequestException);
      expect((structureErr as BadRequestException).getResponse()).toMatchObject({
        code: 'VALIDATION_ERROR',
        message: 'Câu 6: Vui lòng nhập nội dung câu hỏi.',
        errors: ['Câu 6: Vui lòng nhập nội dung câu hỏi.'],
      });

      // 4. archiveTest
      const archived = await (service as any).archiveTest(draftDoc._id.toHexString(), teacherA);
      expect(archived.status).toBe(ExamTestStatus.ARCHIVED);
    });

    it('enforces EXAM_LOCKED_BY_ACTIVE_ASSIGNMENT on student practice, clones/deletes PassageVocab, blocks deleteTest/replaceStructure with references, and maps blankLabel/referenceParagraph/maxWords (DOM-02, F-10, F-20, F-22)', async () => {
      const part1Id = new Types.ObjectId();
      const lockedTestId = new Types.ObjectId();
      const publishedTest: any = {
        _id: lockedTestId,
        title: 'Strict Homework Test',
        skill: ExamSkill.READING,
        status: ExamTestStatus.PUBLISHED,
        passScore: 70,
        version: 1,
        createdBy: teacherAId,
        parts: [
          {
            _id: part1Id,
            ordinal: 1,
            type: PartType.PASSAGE,
            title: 'Passage 1',
            contentHtml: '<p>Confidential exam passage</p>',
            questionGroups: [
              {
                _id: new Types.ObjectId(),
                type: ExamQuestionType.SUMMARY_COMPLETION,
                order: 1,
                questions: [
                  {
                    number: 1,
                    prompt: 'Blank 1',
                    type: ExamQuestionType.SUMMARY_COMPLETION,
                    points: 1,
                    blankLabel: '(1)',
                    referenceParagraph: 'Paragraph C',
                    grading: { acceptedKeys: ['glass'], maxWords: 2 },
                  },
                ],
              },
            ],
          },
        ],
        toObject() {
          return this;
        },
      };

      const assignmentModelMock: any = {
        find: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([
            {
              _id: new Types.ObjectId('507f1f77bcf86cd7994390a1'),
              examTestId: lockedTestId,
              status: 'published',
              strictExamMode: true,
              openAt: new Date(Date.now() - 3600_000),
              targetScorePercent: 70,
            },
          ]),
        }),
        countDocuments: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue(1) }),
      };
      const studentAssignmentModelMock: any = {
        find: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([
            {
              _id: new Types.ObjectId(),
              studentId: student._id,
              assignmentId: new Types.ObjectId('507f1f77bcf86cd7994390a1'),
              status: 'not_started',
              isTargetAchieved: false,
            },
          ]),
        }),
      };
      const passageVocabModelMock: any = {
        find: jest.fn().mockReturnValue({
          sort: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue([
              {
                _id: new Types.ObjectId(),
                passageId: part1Id.toHexString(),
                testId: lockedTestId,
                partNumber: 1,
                word: 'molten',
                normalizedWord: 'molten',
                partOfSpeech: 'adj',
                meaningVi: 'nóng chảy',
                order: 0,
              },
            ]),
          }),
        }),
        insertMany: jest.fn().mockResolvedValue([]),
        deleteMany: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue({ deletedCount: 1 }) }),
      };
      const submissionModelMock: any = {
        countDocuments: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue(1) }),
      };
      const attemptModelMock: any = {
        countDocuments: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue(0) }),
      };

      (service as any).assignmentModel = assignmentModelMock;
      (service as any).studentAssignmentModel = studentAssignmentModelMock;
      (service as any).passageVocabModel = passageVocabModelMock;
      (service as any).submissionModel = submissionModelMock;
      (service as any).examAttemptModel = attemptModelMock;

      examTestModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(publishedTest),
      });

      // 1. Student blocked from practice view / part while strictExamMode assignment is unpassed
      await expect(
        service.findByIdStudent(lockedTestId.toHexString(), student),
      ).rejects.toMatchObject({
        response: expect.objectContaining({ code: 'EXAM_LOCKED_BY_ACTIVE_ASSIGNMENT' }),
      });
      await expect(
        service.findPartStudent(lockedTestId.toHexString(), part1Id.toHexString(), student),
      ).rejects.toMatchObject({
        response: expect.objectContaining({ code: 'EXAM_LOCKED_BY_ACTIVE_ASSIGNMENT' }),
      });

      // 2. When no locking assignment exists, student sees blankLabel and NEVER referenceParagraph
      studentAssignmentModelMock.find.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue([]),
      });
      const safePart: any = await service.findPartStudent(
        lockedTestId.toHexString(),
        part1Id.toHexString(),
        student,
      );
      expect(safePart.questionGroups[0].questions[0].blankLabel).toBe('(1)');
      expect(safePart.questionGroups[0].questions[0].referenceParagraph).toBeUndefined();

      // Teacher detailed view exposes blankLabel, referenceParagraph, and maxWords
      const teacherView: any = await service.findByIdTeacher(
        lockedTestId.toHexString(),
        teacherA,
      );
      expect(teacherView.parts[0].questionGroups[0].questions[0].blankLabel).toBe('(1)');
      expect(teacherView.parts[0].questionGroups[0].questions[0].referenceParagraph).toBe(
        'Paragraph C',
      );
      expect(teacherView.parts[0].questionGroups[0].questions[0].maxWords).toBe(2);

      // 3. replaceStructure blocked when Submission (or ExamAttempt) exists
      await expect(
        service.replaceStructure(lockedTestId.toHexString(), { parts: [] }, teacherA),
      ).rejects.toThrow(BadRequestException);

      // 4. deleteTest blocked when Assignment references test
      await expect(
        service.deleteTest(lockedTestId.toHexString(), teacherA),
      ).rejects.toThrow(BadRequestException);

      // When 0 assignments & 0 attempts exist, deleteTest deletes PassageVocab docs too
      assignmentModelMock.countDocuments.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue(0),
      });
      examTestModel.findByIdAndDelete.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue(publishedTest),
      });
      await service.deleteTest(lockedTestId.toHexString(), teacherA);
      expect(passageVocabModelMock.deleteMany).toHaveBeenCalled();

      // 5. newVersion clones PassageVocab items to the new part _id
      const clonedTestId = new Types.ObjectId();
      examTestModel.mockImplementationOnce((dto: any) => ({
        ...dto,
        _id: clonedTestId,
        toObject() {
          return { ...dto, _id: clonedTestId };
        },
        save: jest.fn().mockImplementation(async function (this: any) {
          return this;
        }),
      }));
      const clonedRes: any = await service.newVersion(lockedTestId.toHexString(), teacherA);
      const newPartId = clonedRes.parts[0].id;
      expect(newPartId).not.toBe(part1Id.toHexString());
      expect(passageVocabModelMock.insertMany).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({
            passageId: newPartId,
            testId: clonedTestId,
            word: 'molten',
          }),
        ]),
      );
    });
  });

  describe('Task 7: ExamTest Purpose (MOCK_EXAM) & Draft Versioning', () => {
    it('PATCH on PUBLISHED v3 test writes to draft without mutating live student view; publish promotes to v4, archives v3 snapshot, and clears draft', async () => {
      const partId = new Types.ObjectId();
      const groupId = new Types.ObjectId();
      const testDoc: any = {
        _id: new Types.ObjectId(),
        title: 'Live Reading v3',
        subtitle: 'Old subtitle',
        skill: ExamSkill.READING,
        status: ExamTestStatus.PUBLISHED,
        purpose: 'PRACTICE',
        version: 3,
        editRevision: 5,
        passScore: 70,
        createdBy: teacherAId,
        versionSnapshots: [],
        parts: [
          {
            _id: partId,
            ordinal: 1,
            type: PartType.PASSAGE,
            title: 'Passage 1',
            contentHtml: '<p>Live v3 passage</p>',
            questionGroups: [
              {
                _id: groupId,
                type: ExamQuestionType.TRUE_FALSE_NOT_GIVEN,
                order: 1,
                questions: [
                  {
                    number: 1,
                    prompt: 'Q1',
                    type: ExamQuestionType.TRUE_FALSE_NOT_GIVEN,
                    points: 1,
                    grading: { acceptedKeys: ['TRUE'] },
                  },
                ],
              },
            ],
          },
        ],
        markModified: jest.fn(),
        toObject() {
          return { ...this };
        },
        save: jest.fn().mockImplementation(async function (this: any) {
          return this;
        }),
      };

      examTestModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(testDoc),
      });

      const teacherAfterPatch: any = await service.update(
        testDoc._id.toHexString(),
        { title: 'Working Draft v4 Title', subtitle: 'Updated draft subtitle' },
        teacherA,
      );

      // Teacher authoring view sees draft + versioning metadata
      expect(teacherAfterPatch.title).toBe('Working Draft v4 Title');
      expect(teacherAfterPatch.activeVersion).toBe(3);
      expect(teacherAfterPatch.hasDraft).toBe(true);
      expect(teacherAfterPatch.draftVersion).toBe(4);
      expect(testDoc.editRevision).toBe(6);
      expect(testDoc.version).toBe(3);
      expect(testDoc.title).toBe('Live Reading v3');
      expect(testDoc.draft).toBeDefined();

      // Student view STILL reads untouched live v3 content
      const studentBeforePublish: any = await service.findByIdStudent(
        testDoc._id.toHexString(),
        student,
      );
      expect(studentBeforePublish.title).toBe('Live Reading v3');
      expect(studentBeforePublish.version).toBe(3);

      // Publish promotes draft to live v4, archives v3 snapshot, and clears draft
      const publishedV4: any = await service.publish(testDoc._id.toHexString(), teacherA);
      expect(publishedV4.title).toBe('Working Draft v4 Title');
      expect(publishedV4.version).toBe(4);
      expect(publishedV4.activeVersion).toBe(4);
      expect(publishedV4.hasDraft).toBe(false);
      expect(publishedV4.draftVersion).toBeNull();
      expect(testDoc.draft).toBeUndefined();
      expect(testDoc.versionSnapshots).toHaveLength(1);
      expect(testDoc.versionSnapshots[0].version).toBe(3);
      expect(testDoc.versionSnapshots[0].title).toBe('Live Reading v3');

      // Student view now sees v4
      const studentAfterPublish: any = await service.findByIdStudent(
        testDoc._id.toHexString(),
        student,
      );
      expect(studentAfterPublish.title).toBe('Working Draft v4 Title');
      expect(studentAfterPublish.version).toBe(4);
    });

    it('excludes MOCK_EXAM tests from student findAllPublished free-practice queries', async () => {
      const mockQueryChain = {
        sort: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        limit: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue([]),
      };
      examTestModel.find.mockReturnValue(mockQueryChain);
      examTestModel.countDocuments.mockReturnValue({
        exec: jest.fn().mockResolvedValue(0),
      });

      await service.findAllPublished({ page: 1, limit: 20, purpose: 'MOCK_EXAM' as any });

      expect(examTestModel.find).toHaveBeenCalledWith(
        expect.objectContaining({
          $and: expect.arrayContaining([
            { status: ExamTestStatus.PUBLISHED },
            { purpose: { $ne: 'MOCK_EXAM' } },
          ]),
        }),
      );
    });

    it('fences MOCK_EXAM detail and part reads for unlinked students while allowing teacher or assigned/active-attempt students', async () => {
      const partId = new Types.ObjectId();
      const mockTestDoc: any = {
        _id: new Types.ObjectId(),
        title: 'Assigned Mock Exam',
        skill: ExamSkill.READING,
        status: ExamTestStatus.PUBLISHED,
        purpose: 'MOCK_EXAM',
        passScore: 70,
        fullDurationSeconds: 3600,
        version: 1,
        createdBy: teacherAId,
        parts: [
          { _id: partId, ordinal: 1, type: PartType.PASSAGE, title: 'P1', questionGroups: [] },
        ],
        toObject() {
          return this;
        },
      };
      examTestModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(mockTestDoc),
      });

      await expect(
        service.findByIdStudent(mockTestDoc._id.toHexString(), student),
      ).rejects.toMatchObject({
        response: expect.objectContaining({ code: 'MOCK_EXAM_REQUIRES_ASSIGNMENT' }),
      });
      await expect(
        service.findPartStudent(mockTestDoc._id.toHexString(), partId.toHexString(), student),
      ).rejects.toMatchObject({
        response: expect.objectContaining({ code: 'MOCK_EXAM_REQUIRES_ASSIGNMENT' }),
      });

      // Teacher can still inspect
      const teacherView: any = await service.findByIdStudent(
        mockTestDoc._id.toHexString(),
        teacherA,
      );
      expect(teacherView.passScore).toBe(70);
      expect(teacherView.fullDurationSeconds).toBe(3600);
      expect(teacherView.totalDurationSeconds).toBe(3600);
      expect(teacherView.partCount).toBe(1);

      // Student with active IN_PROGRESS attempt is allowed
      (service as any).examAttemptModel = {
        findOne: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({ _id: new Types.ObjectId(), status: 'IN_PROGRESS' }),
        }),
      };
      const attemptStudentView: any = await service.findByIdStudent(
        mockTestDoc._id.toHexString(),
        student,
      );
      expect(attemptStudentView.id).toBe(mockTestDoc._id.toHexString());
      expect(attemptStudentView.purpose).toBe('MOCK_EXAM');

      // Student with eligible open assignment (and no active attempt) is allowed
      (service as any).examAttemptModel = {
        findOne: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(null),
        }),
      };
      const asgId = new Types.ObjectId();
      (service as any).assignmentModel = {
        find: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([
            {
              _id: asgId,
              examTestId: mockTestDoc._id,
              status: 'published',
              openAt: new Date(Date.now() - 3600_000),
            },
          ]),
        }),
      };
      (service as any).studentAssignmentModel = {
        find: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([
            {
              _id: new Types.ObjectId(),
              studentId,
              assignmentId: asgId,
              status: 'not_started',
            },
          ]),
        }),
      };
      const assignedPartView: any = await service.findPartStudent(
        mockTestDoc._id.toHexString(),
        partId.toHexString(),
        student,
      );
      expect(assignedPartView.id).toBe(partId.toHexString());
    });
  });
});

