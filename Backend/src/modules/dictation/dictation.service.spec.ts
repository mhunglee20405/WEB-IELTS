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
import {
  AudioAsset,
  AudioAssetStatus,
} from 'src/database/schemas/audio-asset.schema';
import { DictationExercise } from 'src/database/schemas/dictation-exercise.schema';
import { DictationProgress } from 'src/database/schemas/dictation-progress.schema';
import { ExamDifficulty, ExamTestStatus, UserRole, UserStatus } from 'src/database/schemas/enums';
import { UserDocument } from 'src/database/schemas/user.schema';
import {
  SaveDictationProgressDto,
  UpdateDictationExerciseDto,
} from './dto/dictation.dto';
import { DictationService } from './dictation.service';

describe('DictationService', () => {
  let service: DictationService;
  let exerciseModel: any;
  let progressModel: any;
  let audioAssetModel: any;

  const validationPipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    transformOptions: { enableImplicitConversion: true },
  });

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

  const mockExecQuery = (value: any) => ({
    sort: jest.fn().mockReturnThis(),
    skip: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    lean: jest.fn().mockReturnThis(),
    exec: jest.fn().mockResolvedValue(value),
  });

  beforeEach(async () => {
    exerciseModel = {
      find: jest.fn(),
      findById: jest.fn(),
      findOne: jest.fn(),
      countDocuments: jest.fn(),
      create: jest.fn(),
    };

    progressModel = {
      find: jest.fn().mockReturnValue(mockExecQuery([])),
      findOne: jest.fn().mockReturnValue(mockExecQuery(null)),
      findOneAndUpdate: jest.fn(),
      deleteOne: jest.fn(),
      deleteMany: jest.fn(),
    };

    audioAssetModel = {
      find: jest.fn().mockReturnValue(mockExecQuery([])),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DictationService,
        { provide: getModelToken(DictationExercise.name), useValue: exerciseModel },
        { provide: getModelToken(DictationProgress.name), useValue: progressModel },
        { provide: getModelToken(AudioAsset.name), useValue: audioAssetModel },
      ],
    }).compile();

    service = module.get<DictationService>(DictationService);
  });

  it('creates a dictation exercise draft, strips ephemeral signed URLs (H1), and rejects invalid or half-specified timing (M2)', async () => {
    const ownAssetId = new Types.ObjectId();
    audioAssetModel.find.mockReturnValue(
      mockExecQuery([
        {
          _id: ownAssetId,
          status: AudioAssetStatus.READY,
          uploadedBy: teacher._id,
        },
      ]),
    );
    exerciseModel.create.mockImplementation(async (payload: any) => ({
      _id: new Types.ObjectId(),
      ...payload,
      createdAt: new Date(),
      updatedAt: new Date(),
    }));

    const created = await service.create(
      {
        title: '  Hotel Check-in Dictation  ',
        difficulty: ExamDifficulty.FOUNDATION,
        tags: ['Part 1', 'Part 1', 'Travel'],
        audioAssetId: ownAssetId.toHexString(),
        audioPlaybackUrl:
          'http://localhost:3001/api/v1/media/audio/stream/file.mp3?expires=123&sig=abc',
        sentences: [
          { text: '  Good   morning, welcome! ', startTime: 0, endTime: 3.5 },
          { text: 'May I see your passport?', startTime: 3.5, endTime: 7 },
        ],
      },
      teacher,
    );

    expect(created.title).toBe('Hotel Check-in Dictation');
    expect(created.status).toBe(ExamTestStatus.DRAFT);
    expect(created.audioAssetId).toBe(ownAssetId.toHexString());
    expect(created.audioPlaybackUrl).toBeUndefined();
    expect(created.tags).toEqual(['Part 1', 'Travel']);
    expect(created.sentences).toHaveLength(2);

    await expect(
      service.create(
        {
          title: 'Bad timing',
          sentences: [{ text: 'Hello world', startTime: 10, endTime: 5 }],
        },
        teacher,
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.create(
        {
          title: 'Half timing',
          sentences: [{ text: 'Hello world', startTime: 2 }],
        },
        teacher,
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects foreign or non-READY audio assets across teachers (H2)', async () => {
    const foreignAssetId = new Types.ObjectId();
    audioAssetModel.find.mockReturnValue(
      mockExecQuery([
        {
          _id: foreignAssetId,
          status: AudioAssetStatus.READY,
          uploadedBy: otherTeacher._id,
        },
      ]),
    );

    await expect(
      service.create(
        {
          title: 'Steal Audio',
          audioAssetId: foreignAssetId.toHexString(),
          sentences: [{ text: 'Hello world.' }],
        },
        teacher,
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('isolates draft edits on PUBLISHED exercises until publish() is called (H5)', async () => {
    const id = new Types.ObjectId();
    const s1Id = new Types.ObjectId();
    const storedDoc: any = {
      _id: id,
      title: 'Live Published Title',
      difficulty: ExamDifficulty.INTERMEDIATE,
      tags: [],
      status: ExamTestStatus.PUBLISHED,
      contentVersion: 1,
      createdBy: teacher._id,
      sentences: [{ _id: s1Id, order: 1, text: 'Original live sentence.' }],
      save: jest.fn().mockImplementation(async function (this: any) {
        return this;
      }),
    };

    exerciseModel.findById.mockReturnValue(mockExecQuery(storedDoc));
    exerciseModel.findOne.mockReturnValue(mockExecQuery(storedDoc));

    const draftRes = await service.update(
      id.toHexString(),
      { title: 'Work In Progress Draft Title' },
      teacher,
    );
    expect(draftRes.title).toBe('Work In Progress Draft Title');
    expect(draftRes.hasUnpublishedDraft).toBe(true);

    // Student still sees the untouched live PUBLISHED title
    const studentViewBeforePublish = await service.getForStudent(
      id.toHexString(),
      student,
    );
    expect(studentViewBeforePublish.title).toBe('Live Published Title');

    // Publishing promotes the isolated draft to live
    const published = await service.publish(id.toHexString(), teacher);
    expect(published.title).toBe('Work In Progress Draft Title');
    expect(published.hasUnpublishedDraft).toBe(false);

    const studentViewAfterPublish = await service.getForStudent(
      id.toHexString(),
      student,
    );
    expect(studentViewAfterPublish.title).toBe('Work In Progress Draft Title');
  });

  it('preserves completed sentence by _id when a new sentence is inserted before it and recalculates isCompleted (H6)', async () => {
    const id = new Types.ObjectId();
    const sA = new Types.ObjectId();
    const storedDoc: any = {
      _id: id,
      title: 'Reorder Test',
      difficulty: ExamDifficulty.FOUNDATION,
      tags: [],
      status: ExamTestStatus.PUBLISHED,
      contentVersion: 1,
      createdBy: teacher._id,
      sentences: [{ _id: sA, order: 1, text: 'Sentence A stays unchanged.' }],
      save: jest.fn().mockImplementation(async function (this: any) {
        return this;
      }),
    };
    exerciseModel.findById.mockReturnValue(mockExecQuery(storedDoc));
    exerciseModel.findOne.mockReturnValue(mockExecQuery(storedDoc));

    // Teacher inserts Sentence X before Sentence A and publishes
    await service.update(
      id.toHexString(),
      {
        sentences: [
          { text: 'Brand new intro sentence X.' },
          { id: sA.toHexString(), text: 'Sentence A stays unchanged.' },
        ],
      },
      teacher,
    );
    await service.publish(id.toHexString(), teacher);

    expect(storedDoc.sentences).toHaveLength(2);
    expect(storedDoc.sentences[1]._id.toHexString()).toBe(sA.toHexString());

    // Student previously completed sA when it was index 0
    progressModel.findOne.mockReturnValue(
      mockExecQuery({
        studentId: student._id,
        exerciseId: id,
        currentSentenceIndex: 0,
        completedSentenceIds: [sA.toHexString()],
        completedSentenceIndices: [0],
        sentenceStats: [
          {
            sentenceId: sA.toHexString(),
            sentenceIndex: 0,
            listenCount: 4,
            attempts: 1,
            hintsUsed: 0,
            completed: true,
          },
        ],
        completedAt: new Date(),
      }),
    );

    const view = await service.getForStudent(id.toHexString(), student);
    // Sentence A is now at index 1; index 0 (new sentence X) is NOT falsely marked completed!
    expect(view.progress?.completedSentenceIndices).toEqual([1]);
    expect(view.progress?.currentSentenceIndex).toBe(0);
    expect(view.progress?.isCompleted).toBe(false);
  });

  it('rejects null DTO fields via ValidationPipe (M10), ignores client completed=true with 0 sentences (M4), and blocks stale saves across resets (M3)', async () => {
    await expect(
      validationPipe.transform(
        { title: null },
        { type: 'body', metatype: UpdateDictationExerciseDto },
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      validationPipe.transform(
        {
          currentSentenceIndex: 0,
          completedSentenceIndices: [],
          sentenceStats: [
            {
              sentenceIndex: 0,
              listenCount: 51,
              attempts: 1,
              hintsUsed: 5,
              completed: false,
            },
          ],
        },
        { type: 'body', metatype: SaveDictationProgressDto },
      ),
    ).rejects.toThrow(BadRequestException);

    const id = new Types.ObjectId();
    const s1 = new Types.ObjectId();
    exerciseModel.findOne.mockReturnValue(
      mockExecQuery({
        _id: id,
        title: 'Test',
        status: ExamTestStatus.PUBLISHED,
        sentences: [{ _id: s1, order: 1, text: 'First sentence.' }],
      }),
    );

    // M4: Client sends completed: true (or string "false" transformed) with 0 completed sentences -> server returns isCompleted: false
    const transformedBody = await validationPipe.transform(
      {
        currentSentenceIndex: 0,
        completedSentenceIndices: [],
        completed: 'false',
      },
      { type: 'body', metatype: SaveDictationProgressDto },
    );
    expect(transformedBody.completed).toBe(false);

    progressModel.findOneAndUpdate.mockImplementation((_f: any, update: any) =>
      mockExecQuery({
        studentId: student._id,
        exerciseId: id,
        ...update.$set,
      }),
    );

    const savedZero = await service.saveProgress(
      id.toHexString(),
      {
        currentSentenceIndex: 0,
        completedSentenceIndices: [],
        completed: true,
      },
      student,
    );
    expect(savedZero.isCompleted).toBe(false);
    expect(savedZero.completedCount).toBe(0);

    // M3: Stale resetCount is rejected with 409 ConflictException
    progressModel.findOne.mockReturnValue(
      mockExecQuery({
        studentId: student._id,
        exerciseId: id,
        resetCount: 2,
      }),
    );
    await expect(
      service.saveProgress(
        id.toHexString(),
        {
          currentSentenceIndex: 0,
          completedSentenceIndices: [0],
          resetCount: 1,
        },
        student,
      ),
    ).rejects.toThrow(ConflictException);
  });

  it('enforces ownership when another teacher attempts to edit and returns NotFound on invalid ID', async () => {
    const id = new Types.ObjectId();
    exerciseModel.findById.mockReturnValue(
      mockExecQuery({
        _id: id,
        title: 'Owned',
        createdBy: teacher._id,
        sentences: [{ _id: new Types.ObjectId(), order: 1, text: 'Hello' }],
        status: ExamTestStatus.DRAFT,
      }),
    );

    await expect(service.publish(id.toHexString(), otherTeacher)).rejects.toThrow(
      ForbiddenException,
    );
    await expect(service.getForStudent('not-an-object-id', student)).rejects.toThrow(
      NotFoundException,
    );
  });

  describe('R1 — Multi-pass sentence ID preservation & strict ID-primary progress', () => {
    it('handles insert (start/middle/end), delete, reorder, edited target words, and duplicate-text sentences without ID theft or duplicate _id', async () => {
      const exId = new Types.ObjectId();
      const idA = new Types.ObjectId();
      const idB = new Types.ObjectId();
      const idC = new Types.ObjectId();
      const storedDoc: any = {
        _id: exId,
        title: 'Duplicate & Edit Suite',
        difficulty: ExamDifficulty.INTERMEDIATE,
        tags: [],
        status: ExamTestStatus.DRAFT,
        contentVersion: 1,
        editRevision: 1,
        createdBy: teacher._id,
        sentences: [
          { _id: idA, order: 1, text: 'Yes, of course.' },
          { _id: idB, order: 2, text: 'Could I have your surname?' },
          { _id: idC, order: 3, text: 'Yes, of course.' },
        ],
        save: jest.fn().mockImplementation(async function (this: any) {
          return this;
        }),
      };
      exerciseModel.findById.mockReturnValue(mockExecQuery(storedDoc));

      // Insert a brand-new duplicate "Yes, of course." at start, reorder C before A, insert middle, edit B's target words, append end
      const updated = await service.update(
        exId.toHexString(),
        {
          sentences: [
            { text: 'Yes, of course.' }, // brand-new duplicate at start (no id) -> must NOT steal idA or idC!
            { id: idC.toHexString(), text: 'Yes, of course.' }, // reordered C -> keeps idC
            { text: 'Middle inserted sentence.' }, // new middle
            { id: idB.toHexString(), text: 'Could I have your passport number?' }, // edited target words -> MUST get new ID
            { id: idA.toHexString(), text: 'Yes, of course!' }, // punctuation-only change -> keeps idA
            { text: 'Closing sentence at end.' }, // new end
          ],
        },
        teacher,
      );

      const outIds = updated.sentences.map((s: any) => s.id);
      expect(new Set(outIds).size).toBe(6); // Zero duplicate _ids
      expect(outIds[1]).toBe(idC.toHexString());
      expect(outIds[4]).toBe(idA.toHexString());
      // New duplicate at index 0 did NOT steal idA or idC
      expect(outIds[0]).not.toBe(idA.toHexString());
      expect(outIds[0]).not.toBe(idC.toHexString());
      // Edited target words at index 3 received a brand-new ID
      expect(outIds[3]).not.toBe(idB.toHexString());

      // Deleting idC and editing another sentence to have idC's old text must NOT reuse idC
      const afterDeleteAndRetarget = await service.update(
        exId.toHexString(),
        {
          sentences: [
            { id: outIds[3], text: 'Yes, of course.' }, // changed target words to match deleted idC
            { id: idA.toHexString(), text: 'Yes, of course!' },
          ],
        },
        teacher,
      );
      expect(afterDeleteAndRetarget.sentences[0]!.id).not.toBe(idC.toHexString());
      expect(afterDeleteAndRetarget.sentences[0]!.id).not.toBe(outIds[3]);
      expect(afterDeleteAndRetarget.sentences[1]!.id).toBe(idA.toHexString());
    });

    it('never merges completedSentenceIndices when completedSentenceIds is provided, skips deleted sentenceIds, and rejects stale contentVersion with 409', async () => {
      const exId = new Types.ObjectId();
      const idX = new Types.ObjectId();
      const idA = new Types.ObjectId();
      const idB = new Types.ObjectId();
      const idDeleted = new Types.ObjectId();

      // Published exercise after teacher inserted X before [A, B] -> [X, A, B], contentVersion = 2
      exerciseModel.findOne.mockReturnValue(
        mockExecQuery({
          _id: exId,
          title: 'Live v2',
          status: ExamTestStatus.PUBLISHED,
          contentVersion: 2,
          sentences: [
            { _id: idX, order: 1, text: 'Inserted intro X.' },
            { _id: idA, order: 2, text: 'Original sentence A.' },
            { _id: idB, order: 3, text: 'Original sentence B.' },
          ],
        }),
      );

      let storedProgress: any = null;
      progressModel.findOne.mockImplementation(() => mockExecQuery(storedProgress));
      progressModel.findOneAndUpdate.mockImplementation((_filter: any, update: any) => {
        storedProgress = {
          _id: new Types.ObjectId(),
          studentId: student._id,
          exerciseId: exId,
          resetCount: 0,
          revision: (storedProgress?.revision ?? 0) + (update.$inc?.revision ?? 1),
          ...update.$set,
        };
        return mockExecQuery(storedProgress);
      });

      // 1. Explicit stale contentVersion (1 !== 2) -> rejected with 409 ConflictException
      await expect(
        service.saveProgress(
          exId.toHexString(),
          {
            currentSentenceIndex: 1,
            completedSentenceIds: [idA.toHexString()],
            completedSentenceIndices: [0],
            contentVersion: 1,
          },
          student,
        ),
      ).rejects.toThrow(ConflictException);

      // 2. Old tab without contentVersion sends completedSentenceIds=[A] AND completedSentenceIndices=[0] + deleted stat at index 0
      const saved = await service.saveProgress(
        exId.toHexString(),
        {
          currentSentenceIndex: 0,
          completedSentenceIds: [idA.toHexString()],
          completedSentenceIndices: [0],
          sentenceStats: [
            {
              sentenceId: idDeleted.toHexString(),
              sentenceIndex: 0,
              listenCount: 9,
              attempts: 3,
              hintsUsed: 0,
              completed: true,
              userText: 'Deleted sentence text',
            },
            {
              sentenceId: idA.toHexString(),
              sentenceIndex: 0,
              listenCount: 4,
              attempts: 1,
              hintsUsed: 0,
              completed: true,
              userText: 'Original sentence A.',
            },
          ],
        },
        student,
      );

      // Sentence X (index 0) MUST NOT be marked completed or inherit deleted sentence's 9 listens!
      expect(saved.completedSentenceIndices).toEqual([1]);
      expect(saved.completedSentenceIds).toEqual([idA.toHexString()]);
      expect(saved.totalListens).toBe(4);
      expect(saved.isCompleted).toBe(false);
      expect(saved.currentSentenceIndex).toBe(0);

      // 3. Empty completedSentenceIds=[] with non-empty completedSentenceIndices=[0, 2] -> never falls back to indices!
      storedProgress = null;
      const savedEmptyIds = await service.saveProgress(
        exId.toHexString(),
        {
          currentSentenceIndex: 0,
          completedSentenceIds: [],
          completedSentenceIndices: [0, 2],
        },
        student,
      );
      expect(savedEmptyIds.completedSentenceIndices).toEqual([]);
      expect(savedEmptyIds.completedCount).toBe(0);
    });
  });

  describe('R2 — Atomic optimistic concurrency between Save, concurrent Saves, and Reset', () => {
    it('prevents an in-flight Save that read before Reset from overwriting Reset in database, and merges concurrent Saves monotonically', async () => {
      const exId = new Types.ObjectId();
      const s1 = new Types.ObjectId();
      const s2 = new Types.ObjectId();

      exerciseModel.findOne.mockReturnValue(
        mockExecQuery({
          _id: exId,
          title: 'Concurrency Exercise',
          status: ExamTestStatus.PUBLISHED,
          contentVersion: 1,
          sentences: [
            { _id: s1, order: 1, text: 'First sentence.' },
            { _id: s2, order: 2, text: 'Second sentence.' },
          ],
        }),
      );

      // Realistic stateful atomic CAS simulator matching MongoDB unique index + filter semantics
      let dbRecord: any = {
        _id: new Types.ObjectId(),
        studentId: student._id,
        exerciseId: exId,
        currentSentenceIndex: 0,
        completedSentenceIds: [],
        completedSentenceIndices: [],
        sentenceStats: [],
        totalListens: 0,
        resetCount: 0,
        revision: 0,
        contentVersion: 1,
      };

      let pauseFirstSaveBeforeWrite: (() => Promise<void>) | null = null;

      progressModel.findOne.mockImplementation(() =>
        mockExecQuery(dbRecord ? JSON.parse(JSON.stringify(dbRecord)) : null),
      );

      progressModel.findOneAndUpdate.mockImplementation(
        (filter: any, update: any, options: any) => ({
          lean: jest.fn().mockReturnThis(),
          exec: jest.fn().mockImplementation(async () => {
            if (pauseFirstSaveBeforeWrite) {
              const hook = pauseFirstSaveBeforeWrite;
              pauseFirstSaveBeforeWrite = null;
              await hook();
            }

            const matchesFilter =
              dbRecord !== null &&
              (filter.resetCount === undefined || dbRecord.resetCount === filter.resetCount) &&
              (filter.revision === undefined || dbRecord.revision === filter.revision);

            if (!matchesFilter) {
              if (options?.upsert) {
                if (dbRecord !== null) {
                  throw Object.assign(new Error('E11000 duplicate key'), { code: 11000 });
                }
                dbRecord = {
                  _id: new Types.ObjectId(),
                  studentId: filter.studentId,
                  exerciseId: filter.exerciseId,
                  resetCount: update.$setOnInsert?.resetCount ?? 0,
                  revision: 0,
                };
              } else {
                return null;
              }
            }

            dbRecord = {
              ...dbRecord,
              ...(update.$set ?? {}),
              resetCount:
                (dbRecord.resetCount ?? 0) + (update.$inc?.resetCount ?? 0),
              revision: (dbRecord.revision ?? 0) + (update.$inc?.revision ?? 0),
            };
            if (update.$unset?.completedAt) {
              delete dbRecord.completedAt;
            }
            return JSON.parse(JSON.stringify(dbRecord));
          }),
        }),
      );

      // Scenario A: Save reads resetCount=0 BEFORE Reset, then Reset commits resetCount=1, then Save tries to write
      let resolveResetDone!: () => void;
      const resetDonePromise = new Promise<void>((res) => {
        resolveResetDone = res;
      });
      let notifySaveReachedWrite!: () => void;
      const saveReachedWrite = new Promise<void>((res) => {
        notifySaveReachedWrite = res;
      });

      pauseFirstSaveBeforeWrite = async () => {
        notifySaveReachedWrite();
        await resetDonePromise;
      };

      const staleSavePromise = service.saveProgress(
        exId.toHexString(),
        {
          currentSentenceIndex: 1,
          completedSentenceIds: [s1.toHexString()],
          completedSentenceIndices: [0],
          sentenceStats: [
            {
              sentenceId: s1.toHexString(),
              sentenceIndex: 0,
              listenCount: 10,
              attempts: 2,
              hintsUsed: 1,
              completed: true,
              userText: 'First sentence.',
            },
          ],
          resetCount: 0,
        },
        student,
      );

      await saveReachedWrite;
      const resetResult = await service.resetProgress(exId.toHexString(), student);
      expect(resetResult.resetCount).toBe(1);
      expect(resetResult.totalListens).toBe(0);
      resolveResetDone();

      await expect(staleSavePromise).rejects.toThrow(ConflictException);
      // Verify ACTUAL stored DB state was NOT reverted by the late Save!
      expect(dbRecord.resetCount).toBe(1);
      expect(dbRecord.totalListens).toBe(0);
      expect(dbRecord.completedSentenceIds).toEqual([]);
      expect(dbRecord.sentenceStats).toEqual([]);

      // Reject resetCount higher than server resetCount (2 > 1)
      await expect(
        service.saveProgress(
          exId.toHexString(),
          {
            currentSentenceIndex: 0,
            completedSentenceIndices: [],
            completedSentenceIds: [],
            resetCount: 2,
          },
          student,
        ),
      ).rejects.toThrow(ConflictException);

      // Scenario B: Concurrent initial creation (11000 duplicate key race) + two tabs with stale revision
      dbRecord = null;
      const [tab1Res, tab2Res] = await Promise.all([
        service.saveProgress(
          exId.toHexString(),
          {
            currentSentenceIndex: 1,
            completedSentenceIds: [s1.toHexString()],
            completedSentenceIndices: [0],
            sentenceStats: [
              {
                sentenceId: s1.toHexString(),
                sentenceIndex: 0,
                listenCount: 5,
                attempts: 2,
                hintsUsed: 0,
                completed: true,
                userText: 'First sentence.',
              },
            ],
            resetCount: 0,
            expectedRevision: 0,
          },
          student,
        ),
        service.saveProgress(
          exId.toHexString(),
          {
            currentSentenceIndex: 1,
            completedSentenceIds: [],
            completedSentenceIndices: [],
            sentenceStats: [
              {
                sentenceId: s1.toHexString(),
                sentenceIndex: 0,
                listenCount: 2,
                attempts: 1,
                hintsUsed: 0,
                completed: false,
                userText: 'Wrong partial draft',
              },
              {
                sentenceId: s2.toHexString(),
                sentenceIndex: 1,
                listenCount: 12,
                attempts: 3,
                hintsUsed: 1,
                completed: false,
                userText: 'Second partial',
              },
            ],
            resetCount: 0,
            expectedRevision: 0,
          },
          student,
        ),
      ]);

      expect(tab1Res).toBeDefined();
      expect(tab2Res).toBeDefined();
      // Stored DB state monotonically preserves s1's completion & exact userText AND s2's 12 listens!
      expect(dbRecord.revision).toBe(2);
      expect(dbRecord.completedSentenceIds).toEqual([s1.toHexString()]);
      expect(dbRecord.totalListens).toBe(17); // max(5,2)=5 + 12 = 17
      const storedS1 = dbRecord.sentenceStats.find(
        (st: any) => st.sentenceId === s1.toHexString(),
      );
      expect(storedS1.completed).toBe(true);
      expect(storedS1.userText).toBe('First sentence.');
    });
  });

  describe('R4 & R9 — Draft lifecycle across Archive/Publish and shared-audio segment validation', () => {
    it('preserves latest edit D2 across PUBLISHED -> Draft D1 -> Archive -> Edit D2 -> Publish and increments contentVersion', async () => {
      const exId = new Types.ObjectId();
      const s1 = new Types.ObjectId();
      const storedDoc: any = {
        _id: exId,
        title: 'Live v1',
        difficulty: ExamDifficulty.INTERMEDIATE,
        tags: [],
        status: ExamTestStatus.PUBLISHED,
        contentVersion: 1,
        editRevision: 1,
        publishedAt: new Date(),
        createdBy: teacher._id,
        sentences: [{ _id: s1, order: 1, text: 'Live sentence one.' }],
        save: jest.fn().mockImplementation(async function (this: any) {
          return this;
        }),
      };
      exerciseModel.findById.mockReturnValue(mockExecQuery(storedDoc));
      exerciseModel.findOne.mockImplementation((filter: any) =>
        mockExecQuery(
          filter.status && storedDoc.status !== filter.status ? null : storedDoc,
        ),
      );

      // 1. Save draft D1 while PUBLISHED
      await service.update(
        exId.toHexString(),
        {
          title: 'Draft D1',
          sentences: [{ id: s1.toHexString(), text: 'Live sentence one.' }],
        },
        teacher,
      );
      // Student still sees Live v1
      expect((await service.getForStudent(exId.toHexString(), student)).title).toBe('Live v1');

      // 2. Archive exercise (keeps draft D1)
      await service.archive(exId.toHexString(), teacher);
      expect(storedDoc.status).toBe(ExamTestStatus.ARCHIVED);

      // 3. Edit archived exercise to D2 (including adding a 2nd sentence)
      const patchD2 = await service.update(
        exId.toHexString(),
        {
          title: 'Draft D2 Latest',
          sentences: [
            { id: s1.toHexString(), text: 'Live sentence one.' },
            { text: 'Added sentence two in D2.' },
          ],
        },
        teacher,
      );
      expect(patchD2.title).toBe('Draft D2 Latest');

      // Teacher GET returns D2 (NOT stale D1!)
      const teacherView = await service.getForTeacher(exId.toHexString(), teacher);
      expect(teacherView.title).toBe('Draft D2 Latest');
      expect(teacherView.sentences).toHaveLength(2);

      // Concurrent stale tab with outdated expectedEditRevision is rejected with 409
      await expect(
        service.update(
          exId.toHexString(),
          { title: 'Stale Tab Overwrite', expectedEditRevision: 1 },
          teacher,
        ),
      ).rejects.toThrow(ConflictException);

      // 4. Publish promotes D2, clears draft, and bumps contentVersion 1 -> 2
      const published = await service.publish(exId.toHexString(), teacher);
      expect(published.title).toBe('Draft D2 Latest');
      expect(published.sentences).toHaveLength(2);
      expect(published.hasUnpublishedDraft).toBe(false);
      expect(published.contentVersion).toBe(2);
      expect(storedDoc.draft).toBeUndefined();

      // 5. Archive WITHOUT draft -> Edit directly -> Publish also bumps contentVersion 2 -> 3
      await service.archive(exId.toHexString(), teacher);
      await service.update(
        exId.toHexString(),
        {
          sentences: [
            { id: s1.toHexString(), text: 'Live sentence one.' },
            { text: 'Edited replacement sentence in archived mode.' },
          ],
        },
        teacher,
      );
      const republished = await service.publish(exId.toHexString(), teacher);
      expect(republished.contentVersion).toBe(3);
    });

    it('requires valid startTime/endTime within duration when multiple sentences share exercise audio, while exempting per-sentence audio, 1-sentence audio, and TTS (R9)', async () => {
      const sharedAssetId = new Types.ObjectId();
      const sentenceAssetId = new Types.ObjectId();
      audioAssetModel.find.mockReturnValue(
        mockExecQuery([
          {
            _id: sharedAssetId,
            status: AudioAssetStatus.READY,
            uploadedBy: teacher._id,
            durationSeconds: 20,
          },
          {
            _id: sentenceAssetId,
            status: AudioAssetStatus.READY,
            uploadedBy: teacher._id,
            durationSeconds: 5,
          },
        ]),
      );
      exerciseModel.create.mockImplementation(async (payload: any) => ({
        _id: new Types.ObjectId(),
        ...payload,
      }));

      // 1. Multi-sentence shared audio with all timings omitted -> rejected!
      await expect(
        service.create(
          {
            title: 'Untimed Multi Shared Audio',
            audioAssetId: sharedAssetId.toHexString(),
            sentences: [{ text: 'First sentence.' }, { text: 'Second sentence.' }],
          },
          teacher,
        ),
      ).rejects.toThrow(/Câu 1/);

      // 2. endTime exceeding known asset duration (25s > 20s) -> rejected!
      await expect(
        service.create(
          {
            title: 'Over Duration Shared Audio',
            audioAssetId: sharedAssetId.toHexString(),
            sentences: [
              { text: 'First sentence.', startTime: 0, endTime: 8 },
              { text: 'Second sentence.', startTime: 8, endTime: 25 },
            ],
          },
          teacher,
        ),
      ).rejects.toThrow(/Câu 2/);

      // 3. Sentence 1 uses shared audio with timings, Sentence 2 has its own audioAssetId without timings -> allowed!
      const mixed = await service.create(
        {
          title: 'Mixed Shared + Per-Sentence Audio',
          audioAssetId: sharedAssetId.toHexString(),
          sentences: [
            { text: 'First sentence.', startTime: 0, endTime: 8 },
            { text: 'Second sentence.', audioAssetId: sentenceAssetId.toHexString() },
          ],
        },
        teacher,
      );
      expect(mixed.sentences).toHaveLength(2);

      // 4. Single-sentence exercise using entire shared audio without startTime/endTime -> allowed!
      const single = await service.create(
        {
          title: 'Single Sentence Full Audio',
          audioAssetId: sharedAssetId.toHexString(),
          sentences: [{ text: 'One full audio sentence.' }],
        },
        teacher,
      );
      expect(single.sentences).toHaveLength(1);

      // 5. Legacy untimed multi-sentence draft blocked at publish()
      const legacyId = new Types.ObjectId();
      exerciseModel.findById.mockReturnValue(
        mockExecQuery({
          _id: legacyId,
          title: 'Legacy Untimed Draft',
          status: ExamTestStatus.DRAFT,
          createdBy: teacher._id,
          audioAssetId: sharedAssetId,
          sentences: [
            { _id: new Types.ObjectId(), order: 1, text: 'Sentence one.' },
            { _id: new Types.ObjectId(), order: 2, text: 'Sentence two.' },
          ],
        }),
      );
      await expect(service.publish(legacyId.toHexString(), teacher)).rejects.toThrow(/Câu 1/);
    });

    it('allows teacher owner to publish draft with pre-attached Admin audio, supports draft-aware teacher filtering & atomic editRevision CAS, preserves sentence IDs across Unicode dashes/diacritics, and retries resetProgress on 11000 (FR-H6, FR-M5, FR-M6, FR-L2)', async () => {
      // 1. FR-H6: Teacher owner publishes a draft referencing an Admin-attached AudioAsset
      const adminAssetId = new Types.ObjectId();
      const adminUploaderId = new Types.ObjectId();
      const exId = new Types.ObjectId();
      const sCafeId = new Types.ObjectId();

      audioAssetModel.find.mockReturnValue(
        mockExecQuery([
          {
            _id: adminAssetId,
            status: AudioAssetStatus.READY,
            uploadedBy: adminUploaderId,
            durationSeconds: 30,
          },
        ]),
      );

      const docWithAdminDraftAudio: any = {
        _id: exId,
        title: 'Live Exercise',
        difficulty: ExamDifficulty.FOUNDATION,
        tags: [],
        status: ExamTestStatus.PUBLISHED,
        contentVersion: 1,
        editRevision: 2,
        createdBy: teacher._id,
        sentences: [{ _id: sCafeId, order: 1, text: 'The café opened in 1990–2000.' }],
        draft: {
          title: 'Quantum Draft with Admin Audio',
          difficulty: ExamDifficulty.TARGET_75_PLUS,
          tags: ['Quantum'],
          audioAssetId: adminAssetId,
          sentences: [{ _id: sCafeId, order: 1, text: 'The café opened in 1990–2000.' }],
          updatedAt: new Date(),
        },
        save: jest.fn().mockImplementation(async function (this: any) {
          return this;
        }),
      };
      exerciseModel.findById.mockReturnValue(mockExecQuery(docWithAdminDraftAudio));

      const publishedWithAdminAudio = await service.publish(exId.toHexString(), teacher);
      expect(publishedWithAdminAudio.audioAssetId).toBe(adminAssetId.toHexString());
      expect(publishedWithAdminAudio.title).toBe('Quantum Draft with Admin Audio');

      // 2. FR-M6: Updating "The café opened in 1990–2000." -> "The cafe opened in 1990-2000" preserves sentence _id
      docWithAdminDraftAudio.status = ExamTestStatus.DRAFT;
      const updatedUnicode = await service.update(
        exId.toHexString(),
        {
          sentences: [{ id: sCafeId.toHexString(), text: 'The cafe opened in 1990-2000' }],
        },
        teacher,
      );
      expect(updatedUnicode.sentences[0]!.id).toBe(sCafeId.toHexString());

      // 3. FR-M5: listForTeacher constructs draft-aware difficulty & search filters (without duplicate $or overwrite!)
      exerciseModel.find.mockReturnValue(mockExecQuery([]));
      exerciseModel.countDocuments.mockReturnValue(mockExecQuery(0));
      await service.listForTeacher(teacher, {
        difficulty: ExamDifficulty.TARGET_75_PLUS,
        search: 'Quantum',
      });
      const listFilter = exerciseModel.find.mock.calls[exerciseModel.find.mock.calls.length - 1][0];
      expect(JSON.stringify(listFilter)).toContain('draft.difficulty');
      expect(JSON.stringify(listFilter)).toContain('draft.title');
      expect(JSON.stringify(listFilter)).toContain('"$exists":false');

      // Atomic DB-level CAS conflict when concurrent write modifies editRevision between findById and findOneAndUpdate
      exerciseModel.findOneAndUpdate = jest.fn().mockReturnValue(mockExecQuery(null));
      await expect(
        service.update(exId.toHexString(), { title: 'Concurrent Lost Race' }, teacher),
      ).rejects.toThrow(ConflictException);
      delete exerciseModel.findOneAndUpdate;

      // 4. FR-L2: resetProgress retries cleanly on transient 11000 duplicate key during first-time upsert
      exerciseModel.findOne.mockReturnValue(
        mockExecQuery({
          ...docWithAdminDraftAudio,
          status: ExamTestStatus.PUBLISHED,
        }),
      );
      progressModel.findOneAndUpdate
        .mockReturnValueOnce({
          exec: jest.fn().mockRejectedValue(Object.assign(new Error('E11000 reset race'), { code: 11000 })),
        })
        .mockReturnValueOnce(
          mockExecQuery({
            studentId: student._id,
            exerciseId: exId,
            currentSentenceIndex: 0,
            completedSentenceIds: [],
            completedSentenceIndices: [],
            sentenceStats: [],
            totalListens: 0,
            resetCount: 1,
            revision: 1,
            contentVersion: 1,
            isCompleted: false,
          }),
        );

      const resetRes = await service.resetProgress(exId.toHexString(), student);
      expect(progressModel.findOneAndUpdate).toHaveBeenCalledTimes(2);
      expect(resetRes.resetCount).toBe(1);
    });

    it('marks sentence incomplete (completed=false, incomplete=true) on 50th listen, blocks client completed=true spoofing at 50 listens, and preserves sentences completed below 50 listens', async () => {
      const exId = new Types.ObjectId();
      const s1Id = new Types.ObjectId();
      const s2Id = new Types.ObjectId();
      const publishedDoc: any = {
        _id: exId,
        title: '50-Listen Incomplete Rule Exercise',
        difficulty: ExamDifficulty.INTERMEDIATE,
        tags: [],
        status: ExamTestStatus.PUBLISHED,
        contentVersion: 1,
        createdBy: teacher._id,
        sentences: [
          { _id: s1Id, order: 1, text: 'First target sentence.' },
          { _id: s2Id, order: 2, text: 'Second target sentence.' },
        ],
      };

      let persistedDoc: any = null;
      exerciseModel.findOne.mockReturnValue(mockExecQuery(publishedDoc));
      progressModel.findOne.mockImplementation(() => mockExecQuery(persistedDoc));
      progressModel.findOneAndUpdate.mockImplementation((_filter: any, update: any) => {
        persistedDoc = {
          ...(persistedDoc ?? update.$setOnInsert ?? {}),
          ...(update.$set ?? {}),
          revision:
            (persistedDoc?.revision ?? update.$setOnInsert?.revision ?? 0) +
            (update.$inc?.revision ?? 0),
        };
        if (update.$unset?.completedAt) {
          delete persistedDoc.completedAt;
        }
        return mockExecQuery(persistedDoc);
      });

      // 1. Sentence 1 hits 50 listens — even if client spoofs completed=true & completedSentenceIds=[s1] AND omits incompleteSentenceIds, server forces completed=false, incomplete=true & populates incompleteSentenceIds!
      const afterS1Fifty = await service.saveProgress(
        exId.toHexString(),
        {
          currentSentenceIndex: 1,
          completedSentenceIndices: [0],
          completedSentenceIds: [s1Id.toHexString()],
          sentenceStats: [
            {
              sentenceId: s1Id.toHexString(),
              sentenceIndex: 0,
              listenCount: 50,
              attempts: 4,
              hintsUsed: 5,
              completed: true,
              userText: 'First target sentence.',
            },
          ],
          contentVersion: 1,
        } as any,
        student,
      );

      expect(afterS1Fifty.completedCount).toBe(0);
      expect(afterS1Fifty.completedSentenceIds).toEqual([]);
      expect((afterS1Fifty as any).incompleteCount).toBe(1);
      expect((afterS1Fifty as any).incompleteSentenceIds).toEqual([s1Id.toHexString()]);
      expect((afterS1Fifty as any).incompleteSentenceIndices).toEqual([0]);
      expect(afterS1Fifty.sentenceStats[0]?.completed).toBe(false);
      expect((afterS1Fifty.sentenceStats[0] as any)?.incomplete).toBe(true);
      expect(afterS1Fifty.isCompleted).toBe(false);

      // 1b. Two-step spoofing attack: follow-up save sends completedSentenceIds=[s1] with empty sentenceStats=[]!
      const afterTwoStepSpoof = await service.saveProgress(
        exId.toHexString(),
        {
          currentSentenceIndex: 1,
          completedSentenceIndices: [0],
          completedSentenceIds: [s1Id.toHexString()],
          sentenceStats: [],
          contentVersion: 1,
        } as any,
        student,
      );
      expect(afterTwoStepSpoof.completedCount).toBe(0);
      expect(afterTwoStepSpoof.completedSentenceIds).toEqual([]);
      expect((afterTwoStepSpoof as any).incompleteSentenceIds).toEqual([s1Id.toHexString()]);
      expect(afterTwoStepSpoof.sentenceStats[0]?.completed).toBe(false);
      expect((afterTwoStepSpoof.sentenceStats[0] as any)?.incomplete).toBe(true);
      expect(afterTwoStepSpoof.isCompleted).toBe(false);

      // 2. Sentence 2 completed cleanly in 6 listens -> exercise has completedCount=1, incompleteCount=1, isCompleted=false
      const afterS2Done = await service.saveProgress(
        exId.toHexString(),
        {
          currentSentenceIndex: 1,
          completedSentenceIndices: [1],
          completedSentenceIds: [s2Id.toHexString()],
          incompleteSentenceIds: [s1Id.toHexString()],
          sentenceStats: [
            {
              sentenceId: s1Id.toHexString(),
              sentenceIndex: 0,
              listenCount: 50,
              attempts: 4,
              hintsUsed: 5,
              completed: false,
              incomplete: true,
            },
            {
              sentenceId: s2Id.toHexString(),
              sentenceIndex: 1,
              listenCount: 6,
              attempts: 1,
              hintsUsed: 0,
              completed: true,
              userText: 'Second target sentence.',
            },
          ],
          contentVersion: 1,
        } as any,
        student,
      );

      expect(afterS2Done.completedCount).toBe(1);
      expect((afterS2Done as any).incompleteCount).toBe(1);
      expect(afterS2Done.isCompleted).toBe(false);

      // 3. Sentence 2 (already completed at 6 listens) replayed up to 50 listens later MUST stay completed=true, incomplete=false
      const afterS2Replay50 = await service.saveProgress(
        exId.toHexString(),
        {
          currentSentenceIndex: 1,
          completedSentenceIndices: [1],
          completedSentenceIds: [s2Id.toHexString()],
          incompleteSentenceIds: [s1Id.toHexString()],
          sentenceStats: [
            {
              sentenceId: s2Id.toHexString(),
              sentenceIndex: 1,
              listenCount: 50,
              attempts: 1,
              hintsUsed: 5,
              completed: true,
              userText: 'Second target sentence.',
            },
          ],
          contentVersion: 1,
        } as any,
        student,
      );
      const s2Stat = afterS2Replay50.sentenceStats.find(
        (s: any) => s.sentenceId === s2Id.toHexString(),
      );
      expect(s2Stat?.completed).toBe(true);
      expect((s2Stat as any)?.incomplete).toBe(false);
    });

    it('H-02: validates via real ValidationPipe and rejects duplicate or colliding sentenceStats (by sentenceId and legacy sentenceIndex in any order) without letting intra-request stats forge prior completion at 50 listens', async () => {
      const pipe = new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      });
      const exId = new Types.ObjectId();
      const s1Id = new Types.ObjectId();
      const s2Id = new Types.ObjectId();
      const publishedDoc: any = {
        _id: exId,
        title: 'H-02 Duplicate Stats Guard',
        difficulty: ExamDifficulty.INTERMEDIATE,
        tags: [],
        status: ExamTestStatus.PUBLISHED,
        contentVersion: 1,
        createdBy: teacher._id,
        sentences: [
          { _id: s1Id, order: 1, text: 'Alpha sentence.' },
          { _id: s2Id, order: 2, text: 'Beta sentence.' },
        ],
      };

      let persistedDoc: any = null;
      exerciseModel.findOne.mockReturnValue(mockExecQuery(publishedDoc));
      progressModel.findOne.mockImplementation(() => mockExecQuery(persistedDoc));
      progressModel.findOneAndUpdate.mockImplementation((_filter: any, update: any) => {
        persistedDoc = {
          ...(persistedDoc ?? update.$setOnInsert ?? {}),
          ...(update.$set ?? {}),
          revision:
            (persistedDoc?.revision ?? update.$setOnInsert?.revision ?? 0) +
            (update.$inc?.revision ?? 0),
        };
        if (update.$unset?.completedAt) {
          delete persistedDoc.completedAt;
        }
        return mockExecQuery(persistedDoc);
      });

      // 1. Duplicate sentenceId: [listenCount=1 completed=true, listenCount=50 completed=false] -> 400 BadRequestException
      const dupPayloadOrderA = await pipe.transform(
        {
          currentSentenceIndex: 0,
          completedSentenceIndices: [0],
          completedSentenceIds: [s1Id.toHexString()],
          sentenceStats: [
            {
              sentenceId: s1Id.toHexString(),
              sentenceIndex: 0,
              listenCount: 1,
              attempts: 1,
              hintsUsed: 0,
              completed: true,
              userText: 'Alpha sentence.',
            },
            {
              sentenceId: s1Id.toHexString(),
              sentenceIndex: 0,
              listenCount: 50,
              attempts: 1,
              hintsUsed: 5,
              completed: false,
            },
          ],
          contentVersion: 1,
        },
        { type: 'body', metatype: SaveDictationProgressDto },
      );
      await expect(
        service.saveProgress(exId.toHexString(), dupPayloadOrderA, student),
      ).rejects.toThrow(BadRequestException);
      expect(persistedDoc).toBeNull();

      // 2. Duplicate sentenceId in reverse order: [listenCount=50 completed=false, listenCount=1 completed=true] -> 400 BadRequestException
      const dupPayloadOrderB = await pipe.transform(
        {
          currentSentenceIndex: 0,
          completedSentenceIndices: [0],
          completedSentenceIds: [s1Id.toHexString()],
          sentenceStats: [
            {
              sentenceId: s1Id.toHexString(),
              sentenceIndex: 0,
              listenCount: 50,
              attempts: 1,
              hintsUsed: 5,
              completed: false,
            },
            {
              sentenceId: s1Id.toHexString(),
              sentenceIndex: 0,
              listenCount: 1,
              attempts: 1,
              hintsUsed: 0,
              completed: true,
              userText: 'Alpha sentence.',
            },
          ],
          contentVersion: 1,
        },
        { type: 'body', metatype: SaveDictationProgressDto },
      );
      await expect(
        service.saveProgress(exId.toHexString(), dupPayloadOrderB, student),
      ).rejects.toThrow(BadRequestException);

      // 3. Mixed collision between sentenceId (s1 -> index 0) and legacy sentenceIndex (0 without sentenceId) -> 400 BadRequestException
      const mixedCollisionPayload = await pipe.transform(
        {
          currentSentenceIndex: 0,
          completedSentenceIndices: [0],
          sentenceStats: [
            {
              sentenceIndex: 0,
              listenCount: 1,
              attempts: 1,
              hintsUsed: 0,
              completed: true,
            },
            {
              sentenceId: s1Id.toHexString(),
              sentenceIndex: 0,
              listenCount: 50,
              attempts: 2,
              hintsUsed: 5,
              completed: false,
            },
          ],
          contentVersion: 1,
        },
        { type: 'body', metatype: SaveDictationProgressDto },
      );
      await expect(
        service.saveProgress(exId.toHexString(), mixedCollisionPayload, student),
      ).rejects.toThrow(BadRequestException);

      // 4. Deleted/unknown sentenceId with sentenceIndex=0 MUST NOT fall back to index 0
      const deletedIdPayload = await pipe.transform(
        {
          currentSentenceIndex: 0,
          completedSentenceIndices: [],
          completedSentenceIds: [],
          sentenceStats: [
            {
              sentenceId: new Types.ObjectId().toHexString(),
              sentenceIndex: 0,
              listenCount: 50,
              attempts: 3,
              hintsUsed: 5,
              completed: false,
              incomplete: true,
            },
          ],
          contentVersion: 1,
        },
        { type: 'body', metatype: SaveDictationProgressDto },
      );
      const afterUnknownId = await service.saveProgress(
        exId.toHexString(),
        deletedIdPayload,
        student,
      );
      expect(afterUnknownId.incompleteCount).toBe(0);
      expect(afterUnknownId.totalListens).toBe(0);

      // 5. GET after PUT returns identical completed/incomplete state
      const validPre50 = await pipe.transform(
        {
          currentSentenceIndex: 1,
          completedSentenceIndices: [0],
          completedSentenceIds: [s1Id.toHexString()],
          sentenceStats: [
            {
              sentenceId: s1Id.toHexString(),
              sentenceIndex: 0,
              listenCount: 49,
              attempts: 1,
              hintsUsed: 4,
              completed: true,
              userText: 'Alpha sentence.',
            },
          ],
          contentVersion: 1,
        },
        { type: 'body', metatype: SaveDictationProgressDto },
      );
      await service.saveProgress(exId.toHexString(), validPre50, student);
      const replayTo50 = await pipe.transform(
        {
          currentSentenceIndex: 1,
          completedSentenceIndices: [0],
          completedSentenceIds: [s1Id.toHexString()],
          sentenceStats: [
            {
              sentenceId: s1Id.toHexString(),
              sentenceIndex: 0,
              listenCount: 50,
              attempts: 1,
              hintsUsed: 4,
              completed: true,
              userText: 'Alpha sentence.',
            },
          ],
          contentVersion: 1,
        },
        { type: 'body', metatype: SaveDictationProgressDto },
      );
      const putRes = await service.saveProgress(exId.toHexString(), replayTo50, student);
      const getRes = await service.getForStudent(exId.toHexString(), student);
      expect(putRes.completedSentenceIds).toEqual([s1Id.toHexString()]);
      expect(getRes.progress?.completedSentenceIds).toEqual([s1Id.toHexString()]);
      expect(getRes.progress?.sentenceStats[0]?.listenCount).toBe(50);
      expect(getRes.progress?.sentenceStats[0]?.completed).toBe(true);
      expect((getRes.progress?.sentenceStats[0] as any)?.incomplete).toBe(false);
    });
  });

  describe('Dictation 2.0 — Listening transcript import, >25-word splitter, skip & 80% pass rule', () => {
    it('importFromListeningTest strips speaker labels & [Q1]...[/Q1] tags, extracts [mm:ss] or word-weighted timings across AudioAsset.durationSeconds (R9), and flags >25-word sentences', async () => {
      const testId = new Types.ObjectId();
      const part1Id = new Types.ObjectId();
      const part2Id = new Types.ObjectId();
      const asset1Id = new Types.ObjectId();
      const asset2Id = new Types.ObjectId();
      const longSentence =
        'While many municipal councils encourage residents to rely on regional commuter trains during busy weekday mornings, the aging bus network still handles most cross-town journeys across suburban neighborhoods.';

      const examTestDoc = {
        _id: testId,
        title: 'Cambridge 19 Test 1 Listening',
        difficulty: ExamDifficulty.TARGET_65,
        skill: 'LISTENING',
        createdBy: teacher._id,
        parts: [
          {
            _id: part1Id,
            ordinal: 1,
            title: 'Section 1 — Hotel Booking',
            audioAssetId: asset1Id,
            transcript: [
              '[00:05] Receptionist: [Q1]Good morning, welcome to the Harbour Hotel.[/Q1]',
              '[00:12] Sara: I would like to book a double room for three nights starting Friday.',
              `[00:20] Receptionist: [Q2]${longSentence}[/Q2]`,
            ].join('\n'),
          },
          {
            _id: part2Id,
            ordinal: 2,
            title: 'Section 2 — Museum Tour',
            audioAssetId: asset2Id,
            transcript: [
              'Tour guide: The gallery opens at nine every morning.',
              'Tour guide: Photography is allowed without a flash in all rooms.',
            ].join('\n'),
          },
        ],
      };

      audioAssetModel.find.mockReturnValue(
        mockExecQuery([
          {
            _id: asset1Id,
            status: AudioAssetStatus.READY,
            uploadedBy: teacher._id,
            durationSeconds: 60,
          },
          {
            _id: asset2Id,
            status: AudioAssetStatus.READY,
            uploadedBy: teacher._id,
            durationSeconds: 40,
          },
        ]),
      );
      exerciseModel.create.mockImplementation(async (payload: any) => ({
        _id: new Types.ObjectId(),
        ...payload,
        createdAt: new Date(),
        updatedAt: new Date(),
      }));

      (service as any).examTestModel = {
        findById: jest.fn().mockReturnValue(mockExecQuery(examTestDoc)),
      };

      // Single-part LISTENING_SECTION import with [mm:ss] timestamps
      const sectionImport = await (service as any).importFromListeningTest(
        { examTestId: testId.toHexString(), partId: part1Id.toHexString() },
        teacher,
      );
      expect(sectionImport.kind).toBe('LISTENING_SECTION');
      expect(sectionImport.sourceExamTestId).toBe(testId.toHexString());
      expect(sectionImport.status).toBe(ExamTestStatus.DRAFT);
      expect(sectionImport.audioAssetId).toBe(asset1Id.toHexString());
      expect(sectionImport.sentences).toHaveLength(3);
      expect(sectionImport.sentences[0].text).toBe(
        'Good morning, welcome to the Harbour Hotel.',
      );
      expect(sectionImport.sentences[0].startTime).toBe(5);
      expect(sectionImport.sentences[0].endTime).toBe(12);
      expect(sectionImport.sentences[1].text).toBe(
        'I would like to book a double room for three nights starting Friday.',
      );
      expect(sectionImport.sentences[1].startTime).toBe(12);
      expect(sectionImport.sentences[1].endTime).toBe(20);
      expect(sectionImport.sentences[2].text).not.toMatch(/Receptionist:|\[Q2\]|\[\/Q2\]/);
      expect(sectionImport.sentences[2].startTime).toBe(20);
      expect(sectionImport.sentences[2].endTime).toBeLessThanOrEqual(60);
      expect(sectionImport.longSentenceCount).toBe(1);

      // Single-part without [mm:ss] uses word-weighted proportional timings within AudioAsset.durationSeconds (40s)
      const untimedImport = await (service as any).importFromListeningTest(
        { examTestId: testId.toHexString(), partId: part2Id.toHexString() },
        teacher,
      );
      expect(untimedImport.sentences).toHaveLength(2);
      expect(untimedImport.sentences[0].text).toBe(
        'The gallery opens at nine every morning.',
      );
      expect(untimedImport.sentences[0].startTime).toBe(0);
      expect(untimedImport.sentences[0].endTime).toBeGreaterThan(0);
      expect(untimedImport.sentences[1].startTime).toBe(
        untimedImport.sentences[0].endTime,
      );
      expect(untimedImport.sentences[1].endTime).toBe(40);
      expect(untimedImport.longSentenceCount).toBe(0);

      // Multi-part FULL_TEST import retains section boundaries and per-section audio
      const fullImport = await (service as any).importFromListeningTest(
        { examTestId: testId.toHexString() },
        teacher,
      );
      expect(fullImport.kind).toBe('FULL_TEST');
      expect(fullImport.sentences).toHaveLength(5);
      expect(fullImport.sentences[0].sectionOrdinal).toBe(1);
      expect(fullImport.sentences[0].audioAssetId).toBe(asset1Id.toHexString());
      expect(fullImport.sentences[3].sectionOrdinal).toBe(2);
      expect(fullImport.sentences[3].audioAssetId).toBe(asset2Id.toHexString());
      expect(fullImport.longSentenceCount).toBe(1);
    });

    it('splitSentence splits a 30-word sentence at its clause comma into two <=20-word sentences with fresh unique _ids and proportional timings', async () => {
      const exId = new Types.ObjectId();
      const longId = new Types.ObjectId();
      const thirtyWordSentence =
        'Although the municipal council expanded three regional commuter railway lines last autumn to ease morning traffic, thousands of local students still prefer cycling across the river park toward university buildings.';
      expect(thirtyWordSentence.split(/\s+/).length).toBeGreaterThanOrEqual(29);

      const doc: any = {
        _id: exId,
        title: 'Long Sentence Exercise',
        difficulty: ExamDifficulty.INTERMEDIATE,
        tags: [],
        status: ExamTestStatus.PUBLISHED,
        kind: 'LISTENING_SECTION',
        contentVersion: 1,
        editRevision: 1,
        createdBy: teacher._id,
        sentences: [
          {
            _id: longId,
            order: 1,
            text: thirtyWordSentence,
            startTime: 10,
            endTime: 40,
          },
        ],
        save: jest.fn().mockImplementation(async function (this: any) {
          return this;
        }),
      };
      exerciseModel.findById.mockReturnValue(mockExecQuery(doc));

      const updated = await (service as any).splitSentence(
        exId.toHexString(),
        longId.toHexString(),
        teacher,
      );

      // Live published sentence stays isolated until publish()
      expect(doc.sentences).toHaveLength(1);
      expect(updated.hasUnpublishedDraft).toBe(true);
      expect(updated.sentences).toHaveLength(2);
      const [first, second] = updated.sentences;
      expect(first.id).not.toBe(longId.toHexString());
      expect(second.id).not.toBe(longId.toHexString());
      expect(first.id).not.toBe(second.id);
      expect(first.text.split(/\s+/).length).toBeLessThanOrEqual(20);
      expect(second.text.split(/\s+/).length).toBeLessThanOrEqual(20);
      expect(first.startTime).toBe(10);
      expect(first.endTime).toBeGreaterThan(10);
      expect(first.endTime).toBeLessThan(40);
      expect(second.startTime).toBe(first.endTime);
      expect(second.endTime).toBe(40);
      expect(updated.longSentenceCount).toBe(0);
    });

    it('applies 80% pass rule with Alt+Shift skip: 8/10 completed + 2 skipped -> isCompleted=true; 7/10 completed + 3 skipped -> isCompleted=false; preserves completedAt & never lets skip override completed', async () => {
      const exId = new Types.ObjectId();
      const sentences = Array.from({ length: 10 }, (_, idx) => ({
        _id: new Types.ObjectId(),
        order: idx + 1,
        text: `Sentence number ${idx + 1} for pass rule.`,
      }));
      exerciseModel.findOne.mockReturnValue(
        mockExecQuery({
          _id: exId,
          title: 'Ten Sentence Exercise',
          status: ExamTestStatus.PUBLISHED,
          contentVersion: 1,
          sentences,
        }),
      );

      let dbProgress: any = null;
      progressModel.findOne.mockImplementation(() => mockExecQuery(dbProgress));
      progressModel.findOneAndUpdate.mockImplementation((_f: any, update: any) => {
        dbProgress = {
          ...(dbProgress ?? update.$setOnInsert ?? {}),
          ...(update.$set ?? {}),
          revision: (dbProgress?.revision ?? 0) + (update.$inc?.revision ?? 0),
        };
        if (update.$unset?.completedAt) delete dbProgress.completedAt;
        return mockExecQuery(dbProgress);
      });

      const stats8of10 = sentences.map((s, idx) => ({
        sentenceId: s._id.toHexString(),
        sentenceIndex: idx,
        listenCount: 2,
        attempts: idx < 8 ? 1 : 0,
        hintsUsed: 0,
        completed: idx < 8,
        incomplete: idx >= 8,
        skipped: idx >= 8,
        ...(idx < 8 ? { userText: s.text } : {}),
      }));

      const res8 = await service.saveProgress(
        exId.toHexString(),
        {
          currentSentenceIndex: 9,
          completedSentenceIndices: [0, 1, 2, 3, 4, 5, 6, 7],
          completedSentenceIds: sentences.slice(0, 8).map((s) => s._id.toHexString()),
          incompleteSentenceIds: sentences.slice(8).map((s) => s._id.toHexString()),
          sentenceStats: stats8of10 as any,
          contentVersion: 1,
        },
        student,
      );
      expect(res8.completedCount).toBe(8);
      expect((res8 as any).skippedCount).toBe(2);
      expect(res8.isCompleted).toBe(true);
      expect(res8.sentenceStats[0]?.completedAt).toBeDefined();

      // Skipping an already-completed sentence (index 0) MUST NOT override completed=true or wipe completedAt
      const originalCompletedAt = res8.sentenceStats[0]?.completedAt;
      const attemptOverride = await service.saveProgress(
        exId.toHexString(),
        {
          currentSentenceIndex: 9,
          completedSentenceIndices: [0],
          completedSentenceIds: [sentences[0]!._id.toHexString()],
          sentenceStats: [
            {
              sentenceId: sentences[0]!._id.toHexString(),
              sentenceIndex: 0,
              listenCount: 3,
              attempts: 1,
              hintsUsed: 0,
              completed: false,
              incomplete: true,
              skipped: true,
            } as any,
          ],
          contentVersion: 1,
        },
        student,
      );
      expect(attemptOverride.sentenceStats[0]?.completed).toBe(true);
      expect((attemptOverride.sentenceStats[0] as any)?.skipped).toBeFalsy();
      expect(attemptOverride.sentenceStats[0]?.completedAt).toBe(originalCompletedAt);

      // 7/10 completed + 3/10 skipped -> isCompleted = false (70% < 80%)
      dbProgress = null;
      const stats7of10 = sentences.map((s, idx) => ({
        sentenceId: s._id.toHexString(),
        sentenceIndex: idx,
        listenCount: 2,
        attempts: idx < 7 ? 1 : 0,
        hintsUsed: 0,
        completed: idx < 7,
        incomplete: idx >= 7,
        skipped: idx >= 7,
        ...(idx < 7 ? { userText: s.text } : {}),
      }));
      const res7 = await service.saveProgress(
        exId.toHexString(),
        {
          currentSentenceIndex: 9,
          completedSentenceIndices: [0, 1, 2, 3, 4, 5, 6],
          completedSentenceIds: sentences.slice(0, 7).map((s) => s._id.toHexString()),
          incompleteSentenceIds: sentences.slice(7).map((s) => s._id.toHexString()),
          sentenceStats: stats7of10 as any,
          contentVersion: 1,
        },
        student,
      );
      expect(res7.completedCount).toBe(7);
      expect((res7 as any).skippedCount).toBe(3);
      expect(res7.isCompleted).toBe(false);
    });

    it('clamps out-of-range [mm:ss] timestamps to AudioAsset.durationSeconds, preserves editorial colon prefixes, excludes SHORT_DRILL via excludeKind, and intersects sourceExamTestId with fromCompletedTests', async () => {
      const testId = new Types.ObjectId();
      const otherTestId = new Types.ObjectId();
      const partId = new Types.ObjectId();
      const assetId = new Types.ObjectId();
      const examTestDoc = {
        _id: testId,
        title: 'Overflow Timing & Colon Test',
        difficulty: ExamDifficulty.INTERMEDIATE,
        skill: 'LISTENING',
        createdBy: teacher._id,
        parts: [
          {
            _id: partId,
            ordinal: 1,
            title: 'Section 1',
            audioAssetId: assetId,
            transcript: [
              '[00:10] Receptionist: Please bring your passport.',
              '[01:20] Note: Do not forget your student card.',
              '[01:35] For example: a library card or national ID is acceptable.',
              '[01:45] Tour guide: Meet outside the south entrance.',
            ].join('\n'),
          },
        ],
      };

      audioAssetModel.find.mockReturnValue(
        mockExecQuery([
          {
            _id: assetId,
            status: AudioAssetStatus.READY,
            uploadedBy: teacher._id,
            durationSeconds: 60,
          },
        ]),
      );
      exerciseModel.create.mockImplementation(async (payload: any) => ({
        _id: new Types.ObjectId(),
        ...payload,
      }));
      (service as any).examTestModel = {
        findById: jest.fn().mockReturnValue(mockExecQuery(examTestDoc)),
      };

      const imported = await service.importFromListeningTest(
        { examTestId: testId.toHexString(), partId: partId.toHexString() },
        teacher,
      );
      expect(imported.sentences).toHaveLength(4);
      expect(imported.sentences[0]!.text).toBe('Please bring your passport.');
      expect(imported.sentences[1]!.text).toBe('Note: Do not forget your student card.');
      expect(imported.sentences[2]!.text).toBe(
        'For example: a library card or national ID is acceptable.',
      );
      expect(imported.sentences[3]!.text).toBe('Meet outside the south entrance.');
      for (const s of imported.sentences) {
        expect(s.startTime).toBeGreaterThanOrEqual(0);
        expect(s.endTime).toBeGreaterThan(s.startTime!);
        expect(s.endTime).toBeLessThanOrEqual(60);
      }

      // listForTeacher excludeKind=SHORT_DRILL creates draft-aware exclusion filter covering legacy untyped docs
      exerciseModel.find.mockReturnValue(mockExecQuery([]));
      exerciseModel.countDocuments.mockReturnValue(mockExecQuery(0));
      await service.listForTeacher(teacher, { excludeKind: 'SHORT_DRILL' as any });
      const teacherFilter =
        exerciseModel.find.mock.calls[exerciseModel.find.mock.calls.length - 1][0];
      const serializedTeacherFilter = JSON.stringify(teacherFilter);
      expect(serializedTeacherFilter).toContain('draft.kind');
      expect(serializedTeacherFilter).toContain('"$ne":"SHORT_DRILL"');
      expect(serializedTeacherFilter).toContain('"$exists":false');

      // listForStudent intersects sourceExamTestId & fromCompletedTests=true
      (service as any).examAttemptModel = {
        find: jest.fn().mockReturnValue(mockExecQuery([{ testId }])),
      };
      // Non-matching sourceExamTestId returns empty immediately without querying exercises
      const findCallsBefore = exerciseModel.find.mock.calls.length;
      const disjoint = await service.listForStudent(student, {
        sourceExamTestId: otherTestId.toHexString(),
        fromCompletedTests: true,
      });
      expect(disjoint.items).toEqual([]);
      expect(disjoint.total).toBe(0);
      expect(exerciseModel.find.mock.calls.length).toBe(findCallsBefore);

      // Matching sourceExamTestId filters specifically to testId (not $in of unrelated tests)
      await service.listForStudent(student, {
        sourceExamTestId: testId.toHexString(),
        fromCompletedTests: true,
      });
      const studentFilter =
        exerciseModel.find.mock.calls[exerciseModel.find.mock.calls.length - 1][0];
      expect(studentFilter.sourceExamTestId.toHexString()).toBe(testId.toHexString());
    });
  });
});
