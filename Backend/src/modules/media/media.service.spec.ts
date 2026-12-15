import { Test, TestingModule } from '@nestjs/testing';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Types } from 'mongoose';
import { EventEmitter } from 'events';
import { PassThrough } from 'stream';
import * as crypto from 'crypto';
import { MediaService } from './media.service';
import { MediaController, MediaImagesController } from './media.controller';
import {
  AudioAsset,
  AudioAssetStatus,
  AudioStorageDriver,
} from 'src/database/schemas/audio-asset.schema';
import {
  ImageAsset,
  ImageAssetStatus,
  ImageStorageDriver,
} from 'src/database/schemas/image-asset.schema';
import { DictationExercise } from 'src/database/schemas/dictation-exercise.schema';
import { Assignment } from 'src/database/schemas/assignment.schema';
import { ExamAttempt } from 'src/database/schemas/exam-attempt.schema';
import { ExamTest } from 'src/database/schemas/exam-test.schema';
import { Exercise } from 'src/database/schemas/exercise.schema';
import { StudentAssignment } from 'src/database/schemas/student-assignment.schema';
import { UserDocument } from 'src/database/schemas/user.schema';
import {
  AssignmentStatus,
  ExamTestStatus,
  ExerciseStatus,
  StudentAssignmentStatus,
  UserRole,
  UserStatus,
} from 'src/database/schemas/enums';
import * as fs from 'fs';

const TEST_SIGNING_SECRET = 'unit-test-jwt-access-secret-at-least-32-chars';

function computeTestSig(
  resource: 'audio' | 'images',
  assetId: string,
  objectKey: string,
  expires: number,
  secret = TEST_SIGNING_SECRET,
): string {
  return crypto
    .createHmac('sha256', secret)
    .update(`${resource}:${assetId}:${objectKey}:${expires}`)
    .digest('hex');
}

describe('MediaService & MediaController Security', () => {
  let service: MediaService;
  let controller: MediaController;
  let imgController: MediaImagesController;
  let audioAssetModel: any;
  let imageAssetModel: any;
  let configValues: Record<string, any>;
  let configServiceMock: any;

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

  const admin = {
    _id: new Types.ObjectId(),
    role: UserRole.ADMIN,
    status: UserStatus.ACTIVE,
  } as unknown as UserDocument;

  beforeEach(async () => {
    audioAssetModel = {
      create: jest.fn(),
      findOne: jest.fn(),
      findById: jest.fn(),
    };
    imageAssetModel = {
      create: jest.fn(),
      findOne: jest.fn(),
      findById: jest.fn(),
    };
    configValues = {
      'jwt.accessSecret': TEST_SIGNING_SECRET,
      apiPrefix: 'api/v1',
      publicApiUrl: '',
    };
    configServiceMock = {
      get: jest.fn((key: string) => configValues[key]),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [MediaController, MediaImagesController],
      providers: [
        MediaService,
        {
          provide: getModelToken(AudioAsset.name),
          useValue: audioAssetModel,
        },
        {
          provide: getModelToken(ImageAsset.name),
          useValue: imageAssetModel,
        },
        {
          provide: getConnectionToken(),
          useValue: { db: null },
        },
        {
          provide: ConfigService,
          useValue: configServiceMock,
        },
      ],
    }).compile();

    service = module.get<MediaService>(MediaService);
    controller = module.get<MediaController>(MediaController);
    imgController = module.get<MediaImagesController>(MediaImagesController);
  });

  describe('createUploadIntent', () => {
    it('persists a PENDING AudioAsset record and returns HMAC-signed uploadUrl', async () => {
      audioAssetModel.create.mockImplementation(async (doc: any) => doc);

      const res = await service.createUploadIntent(
        {
          filename: 'section 1.mp3',
          mimeType: 'audio/mpeg',
          fileSize: 2048,
        },
        teacher,
        'http://localhost:3001',
      );

      expect(Types.ObjectId.isValid(res.assetId)).toBe(true);
      expect(res.objectKey).toBe(`${res.assetId}-section_1.mp3`);
      const expires = new Date(res.expiresAt).getTime();
      const expectedSig = computeTestSig('audio', res.assetId, res.objectKey, expires);
      expect(res.uploadUrl).toBe(
        `http://localhost:3001/api/v1/media/audio/upload/${encodeURIComponent(res.objectKey)}?expires=${expires}&sig=${expectedSig}`,
      );
      expect(audioAssetModel.create).toHaveBeenCalledWith(
        expect.objectContaining({
          objectKey: res.objectKey,
          filename: 'section 1.mp3',
          mimeType: 'audio/mpeg',
          fileSize: 2048,
          status: AudioAssetStatus.PENDING,
          uploadedBy: teacher._id,
        }),
      );
    });

    it('rejects files over 50MB', async () => {
      await expect(
        service.createUploadIntent(
          {
            filename: 'huge.wav',
            mimeType: 'audio/wav',
            fileSize: 51 * 1024 * 1024,
          },
          teacher,
        ),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('handleBinaryUpload (HMAC, overwrite lock, magic bytes & disk fallback)', () => {
    it('stores valid WAV binary stream when HMAC signature is valid', async () => {
      const assetId = new Types.ObjectId();
      const objectKey = `${assetId.toHexString()}-test_audio.wav`;
      const expiresAt = new Date(Date.now() + 60_000);
      const expires = expiresAt.getTime();
      const sig = computeTestSig('audio', assetId.toHexString(), objectKey, expires);

      const assetDoc: any = {
        _id: assetId,
        objectKey,
        filename: 'test_audio.wav',
        mimeType: 'audio/wav',
        fileSize: 16,
        status: AudioAssetStatus.PENDING,
        expiresAt,
        uploadedBy: teacher._id,
        save: jest.fn().mockResolvedValue(undefined),
      };
      audioAssetModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(assetDoc),
      });

      const reqStream: any = new PassThrough();
      reqStream.query = { expires: String(expires), sig };
      reqStream.end(Buffer.from('RIFF....WAVEfmt '));

      const result = await service.handleBinaryUpload(
        objectKey,
        reqStream,
        'http://localhost:3001',
      );

      expect(result.ok).toBe(true);
      expect(result.sizeBytes).toBe(16);
      expect(result.streamUrl).toContain(
        `http://localhost:3001/api/v1/media/audio/stream/${encodeURIComponent(objectKey)}?expires=`,
      );
      expect(result.streamUrl).toContain('&sig=');
      expect(assetDoc.status).toBe(AudioAssetStatus.READY);
      expect(assetDoc.storageDriver).toBe(AudioStorageDriver.DISK);
      expect(assetDoc.actualSize).toBe(16);
      expect(assetDoc.save).toHaveBeenCalled();

      const createdFile = `${process.cwd()}/uploads/audio/${objectKey}`;
      if (fs.existsSync(createdFile)) {
        fs.unlinkSync(createdFile);
      }
    });

    it('throws ForbiddenException when expires or sig query params are missing, tampered, or expired', async () => {
      const assetId = new Types.ObjectId();
      const objectKey = `${assetId.toHexString()}-test_audio.mp3`;
      const assetDoc: any = {
        _id: assetId,
        objectKey,
        filename: 'test_audio.mp3',
        mimeType: 'audio/mpeg',
        fileSize: 16,
        status: AudioAssetStatus.PENDING,
        expiresAt: new Date(Date.now() + 60_000),
        uploadedBy: teacher._id,
        save: jest.fn(),
      };
      audioAssetModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(assetDoc),
      });

      // Missing query params
      const reqMissing: any = new PassThrough();
      reqMissing.end(Buffer.from('ID3\x04\x00\x00\x00\x00\x00\x00'));
      await expect(service.handleBinaryUpload(objectKey, reqMissing)).rejects.toThrow(
        ForbiddenException,
      );

      // Tampered signature
      const futureExpires = Date.now() + 60_000;
      const reqBadSig: any = new PassThrough();
      reqBadSig.query = { expires: String(futureExpires), sig: 'deadbeef'.repeat(8) };
      reqBadSig.end(Buffer.from('ID3\x04\x00\x00\x00\x00\x00\x00'));
      await expect(service.handleBinaryUpload(objectKey, reqBadSig)).rejects.toThrow(
        ForbiddenException,
      );

      // Expired signature
      const pastExpires = Date.now() - 5_000;
      const expiredSig = computeTestSig('audio', assetId.toHexString(), objectKey, pastExpires);
      const reqExpired: any = new PassThrough();
      reqExpired.query = { expires: String(pastExpires), sig: expiredSig };
      reqExpired.end(Buffer.from('ID3\x04\x00\x00\x00\x00\x00\x00'));
      await expect(service.handleBinaryUpload(objectKey, reqExpired)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('throws ConflictException if AudioAsset is already READY (prevents overwrite)', async () => {
      const assetId = new Types.ObjectId();
      const objectKey = `${assetId.toHexString()}-ready.mp3`;
      const expires = Date.now() + 60_000;
      const sig = computeTestSig('audio', assetId.toHexString(), objectKey, expires);

      audioAssetModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: assetId,
          objectKey,
          filename: 'ready.mp3',
          mimeType: 'audio/mpeg',
          fileSize: 16,
          status: AudioAssetStatus.READY,
          expiresAt: new Date(expires),
          uploadedBy: teacher._id,
        }),
      });

      const reqStream: any = new PassThrough();
      reqStream.query = { expires: String(expires), sig };
      reqStream.end(Buffer.from('ID3\x04\x00\x00\x00\x00\x00\x00'));

      await expect(service.handleBinaryUpload(objectKey, reqStream)).rejects.toThrow(
        ConflictException,
      );
    });

    it('rejects invalid audio magic bytes with BadRequestException', async () => {
      const assetId = new Types.ObjectId();
      const objectKey = `${assetId.toHexString()}-evil.mp3`;
      const expires = Date.now() + 60_000;
      const sig = computeTestSig('audio', assetId.toHexString(), objectKey, expires);

      audioAssetModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: assetId,
          objectKey,
          filename: 'evil.mp3',
          mimeType: 'audio/mpeg',
          fileSize: 32,
          status: AudioAssetStatus.PENDING,
          expiresAt: new Date(expires),
          uploadedBy: teacher._id,
          save: jest.fn(),
        }),
      });

      const reqStream: any = new PassThrough();
      reqStream.query = { expires: String(expires), sig };
      reqStream.end(Buffer.from('<html><script>alert(1)</script></html>'));

      await expect(service.handleBinaryUpload(objectKey, reqStream)).rejects.toThrow(
        new BadRequestException('Invalid audio file signature'),
      );
    });
  });

  describe('completeUpload ownership check', () => {
    it('throws ForbiddenException when another teacher tries to complete upload', async () => {
      const assetId = new Types.ObjectId();
      audioAssetModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: assetId,
          status: AudioAssetStatus.READY,
          uploadedBy: teacher._id,
          save: jest.fn(),
        }),
      });

      await expect(
        service.completeUpload({ assetId: assetId.toHexString(), durationSeconds: 120 }, otherTeacher),
      ).rejects.toThrow(ForbiddenException);

      // Admin is allowed
      const adminRes = await service.completeUpload(
        { assetId: assetId.toHexString(), durationSeconds: 120 },
        admin,
      );
      expect(adminRes.ok).toBe(true);
    });
  });

  describe('getPlaybackUrl', () => {
    it('returns stored streamUrl for READY AudioAsset in database', async () => {
      const assetId = new Types.ObjectId();
      const objectKey = `${assetId.toHexString()}-listening.mp3`;
      audioAssetModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: assetId,
          objectKey,
          filename: 'listening.mp3',
          mimeType: 'audio/mpeg',
          durationSeconds: 245,
          status: AudioAssetStatus.READY,
          uploadedBy: teacher._id,
        }),
      });

      const playback = await service.getPlaybackUrl(
        assetId.toHexString(),
        teacher,
        'http://localhost:3001',
      );

      expect(playback.assetId).toBe(assetId.toHexString());
      expect(playback.streamUrl).toContain(
        `http://localhost:3001/api/v1/media/audio/stream/${encodeURIComponent(objectKey)}?expires=`,
      );
      expect(playback.streamUrl).toContain('&sig=');
      expect(playback.mimeType).toBe('audio/mpeg');
      expect(playback.durationSeconds).toBe(245);
    });

    it('throws NotFoundException for unknown asset ObjectId', async () => {
      audioAssetModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });

      await expect(
        service.getPlaybackUrl(new Types.ObjectId().toHexString(), teacher),
      ).rejects.toThrow(NotFoundException);
    });

    it('enforces strict AudioAsset playback authorization for Admin, owner teacher, published/assigned learners, and denies unauthorized draft/unattached access (R6)', async () => {
      const student = {
        _id: new Types.ObjectId(),
        role: UserRole.STUDENT,
        status: UserStatus.ACTIVE,
      } as unknown as UserDocument;

      const dictationModelMock = { findOne: jest.fn() };
      const examTestModelMock = { find: jest.fn() };
      const examAttemptModelMock = { findOne: jest.fn() };

      const scopedModule: TestingModule = await Test.createTestingModule({
        providers: [
          MediaService,
          { provide: getModelToken(AudioAsset.name), useValue: audioAssetModel },
          { provide: getModelToken(ImageAsset.name), useValue: imageAssetModel },
          { provide: getModelToken(DictationExercise.name), useValue: dictationModelMock },
          { provide: getModelToken(ExamTest.name), useValue: examTestModelMock },
          { provide: getModelToken(ExamAttempt.name), useValue: examAttemptModelMock },
          { provide: getConnectionToken(), useValue: { db: null } },
          { provide: ConfigService, useValue: configServiceMock },
        ],
      }).compile();
      const scopedService = scopedModule.get<MediaService>(MediaService);

      const assetId = new Types.ObjectId();
      const objectKey = `${assetId.toHexString()}-private-draft.mp3`;

      // 1. Non-READY asset -> BadRequestException
      audioAssetModel.findOne.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({
          _id: assetId,
          objectKey,
          filename: 'private-draft.mp3',
          mimeType: 'audio/mpeg',
          status: AudioAssetStatus.PENDING,
          uploadedBy: teacher._id,
        }),
      });
      await expect(
        scopedService.getPlaybackUrl(assetId.toHexString(), teacher),
      ).rejects.toThrow(BadRequestException);

      // Ready asset owned by `teacher`
      audioAssetModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: assetId,
          objectKey,
          filename: 'private-draft.mp3',
          mimeType: 'audio/mpeg',
          durationSeconds: 90,
          status: AudioAssetStatus.READY,
          uploadedBy: teacher._id,
        }),
      });
      dictationModelMock.findOne.mockReturnValue({
        lean: () => ({ exec: jest.fn().mockResolvedValue(null) }),
      });
      examTestModelMock.find.mockReturnValue({
        select: () => ({ lean: () => ({ exec: jest.fn().mockResolvedValue([]) }) }),
      });
      examAttemptModelMock.findOne.mockReturnValue({
        lean: () => ({ exec: jest.fn().mockResolvedValue(null) }),
      });

      // 2. Unauthenticated caller -> ForbiddenException
      await expect(
        scopedService.getPlaybackUrl(assetId.toHexString(), undefined as any),
      ).rejects.toThrow(ForbiddenException);

      // 3. Owner teacher & Admin -> allowed even while unattached / in DRAFT
      const ownerRes = await scopedService.getPlaybackUrl(assetId.toHexString(), teacher);
      expect(ownerRes.assetId).toBe(assetId.toHexString());
      const adminRes = await scopedService.getPlaybackUrl(assetId.toHexString(), admin);
      expect(adminRes.assetId).toBe(assetId.toHexString());

      // 4. Other teacher & Student -> denied (403) when asset is unattached or in unpublished draft!
      await expect(
        scopedService.getPlaybackUrl(assetId.toHexString(), otherTeacher),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        scopedService.getPlaybackUrl(assetId.toHexString(), student),
      ).rejects.toThrow(ForbiddenException);

      // 5. Once attached to a PUBLISHED DictationExercise -> Student is allowed!
      dictationModelMock.findOne.mockReturnValueOnce({
        lean: () => ({
          exec: jest.fn().mockResolvedValue({
            _id: new Types.ObjectId(),
            status: ExamTestStatus.PUBLISHED,
            audioAssetId: assetId,
          }),
        }),
      });
      const studentDictRes = await scopedService.getPlaybackUrl(assetId.toHexString(), student);
      expect(studentDictRes.streamUrl).toContain(encodeURIComponent(objectKey));

      // 6. Attached to a DRAFT ExamTest -> Student without attempt denied, Student with active ExamAttempt allowed
      const draftListeningTestId = new Types.ObjectId();
      examTestModelMock.find.mockReturnValue({
        select: () => ({
          lean: () => ({
            exec: jest.fn().mockResolvedValue([
              {
                _id: draftListeningTestId,
                status: ExamTestStatus.DRAFT,
                createdBy: teacher._id,
              },
            ]),
          }),
        }),
      });
      await expect(
        scopedService.getPlaybackUrl(assetId.toHexString(), student),
      ).rejects.toThrow(ForbiddenException);

      examAttemptModelMock.findOne.mockReturnValueOnce({
        lean: () => ({
          exec: jest.fn().mockResolvedValue({
            _id: new Types.ObjectId(),
            studentId: student._id,
            testId: draftListeningTestId,
          }),
        }),
      });
      const studentAttemptRes = await scopedService.getPlaybackUrl(
        assetId.toHexString(),
        student,
      );
      expect(studentAttemptRes.assetId).toBe(assetId.toHexString());
    });

    it('blocks unassigned students from teacher-bank Exercise audio, locks unopened scheduled ExamTest audio, prioritizes DB assets over section1 aliases, and rejects arbitrary URLs (FR-H2, FR-L3)', async () => {
      const student = {
        _id: new Types.ObjectId(),
        role: UserRole.STUDENT,
        status: UserStatus.ACTIVE,
      } as unknown as UserDocument;

      const mockQ = (val: any) => ({
        select: jest.fn().mockReturnThis(),
        lean: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue(val),
      });

      const dictationModelMock = {
        findOne: jest.fn().mockReturnValue(mockQ(null)),
      };
      const examTestModelMock = {
        find: jest.fn().mockReturnValue(mockQ([])),
      };
      const examAttemptModelMock = {
        findOne: jest.fn().mockReturnValue(mockQ(null)),
      };
      const exerciseModelMock = {
        findOne: jest.fn(),
      };
      const assignmentModelMock = {
        find: jest.fn(),
      };
      const studentAssignmentModelMock = {
        findOne: jest.fn(),
      };

      const scopedModule: TestingModule = await Test.createTestingModule({
        providers: [
          MediaService,
          { provide: getModelToken(AudioAsset.name), useValue: audioAssetModel },
          { provide: getModelToken(ImageAsset.name), useValue: imageAssetModel },
          { provide: getModelToken(DictationExercise.name), useValue: dictationModelMock },
          { provide: getModelToken(ExamTest.name), useValue: examTestModelMock },
          { provide: getModelToken(ExamAttempt.name), useValue: examAttemptModelMock },
          { provide: getModelToken(Exercise.name), useValue: exerciseModelMock },
          { provide: getModelToken(Assignment.name), useValue: assignmentModelMock },
          { provide: getModelToken(StudentAssignment.name), useValue: studentAssignmentModelMock },
          { provide: getConnectionToken(), useValue: { db: null } },
          { provide: ConfigService, useValue: configServiceMock },
        ],
      }).compile();
      const scopedService = scopedModule.get<MediaService>(MediaService);

      const assetId = new Types.ObjectId();
      // FR-L3: Filename contains "section1" — MUST still resolve & authorize the real DB AudioAsset!
      const objectKey = `${assetId.toHexString()}-private_section1_master.mp3`;
      const publishedExerciseId = new Types.ObjectId();

      audioAssetModel.findOne.mockReturnValue(
        mockQ({
          _id: assetId,
          objectKey,
          filename: 'private_section1_master.mp3',
          mimeType: 'audio/mpeg',
          durationSeconds: 180,
          status: AudioAssetStatus.READY,
          uploadedBy: teacher._id,
        }),
      );

      exerciseModelMock.findOne.mockReturnValue(
        mockQ({
          _id: publishedExerciseId,
          status: ExerciseStatus.PUBLISHED,
          createdBy: teacher._id,
        }),
      );
      assignmentModelMock.find.mockReturnValue(mockQ([]));

      // 1. Unassigned student is DENIED direct access to teacher-bank PUBLISHED Exercise audio (and NOT bypassed via section1 alias!)
      await expect(
        scopedService.getPlaybackUrl(objectKey, student),
      ).rejects.toThrow(ForbiddenException);

      // 2. Fellow teacher IS allowed on teacher-bank PUBLISHED Exercise and gets the signed DB URL (not static /audio/ielts-listening-section1.wav)
      const teacherBankRes = await scopedService.getPlaybackUrl(objectKey, otherTeacher);
      expect(teacherBankRes.assetId).toBe(assetId.toHexString());
      expect(teacherBankRes.streamUrl).toContain(encodeURIComponent(objectKey));

      // 3. Assigned student with an opened Assignment (`assignedBy`) + non-excused StudentAssignment IS allowed
      const openedAsgId = new Types.ObjectId();
      assignmentModelMock.find.mockReturnValueOnce(
        mockQ([
          {
            _id: openedAsgId,
            status: AssignmentStatus.PUBLISHED,
            openAt: new Date(Date.now() - 60_000),
            assignedBy: otherTeacher._id,
          },
        ]),
      );
      studentAssignmentModelMock.findOne.mockReturnValueOnce(
        mockQ({
          _id: new Types.ObjectId(),
          studentId: student._id,
          assignmentId: openedAsgId,
          status: StudentAssignmentStatus.NOT_STARTED,
        }),
      );
      const assignedStudentRes = await scopedService.getPlaybackUrl(objectKey, student);
      expect(assignedStudentRes.assetId).toBe(assetId.toHexString());

      // 4. Student locked out of a PUBLISHED ExamTest when scheduled Assignment has NOT opened yet
      exerciseModelMock.findOne.mockReturnValue(mockQ(null));
      const scheduledTestId = new Types.ObjectId();
      const unopenedAsgId = new Types.ObjectId();
      examTestModelMock.find.mockReturnValue(
        mockQ([
          {
            _id: scheduledTestId,
            status: ExamTestStatus.PUBLISHED,
            createdBy: teacher._id,
          },
        ]),
      );
      assignmentModelMock.find.mockReturnValueOnce(
        mockQ([
          {
            _id: unopenedAsgId,
            examTestId: scheduledTestId,
            status: AssignmentStatus.PUBLISHED,
            openAt: new Date(Date.now() + 3600_000),
          },
        ]),
      );
      studentAssignmentModelMock.findOne.mockReturnValueOnce(
        mockQ({
          _id: new Types.ObjectId(),
          studentId: student._id,
          assignmentId: unopenedAsgId,
          status: StudentAssignmentStatus.NOT_STARTED,
        }),
      );
      await expect(
        scopedService.getPlaybackUrl(assetId.toHexString(), student),
      ).rejects.toThrow(ForbiddenException);

      // 5. FR-L3: Arbitrary external http/https URLs are never reflected back
      audioAssetModel.findOne.mockReturnValueOnce(mockQ(null));
      await expect(
        scopedService.getPlaybackUrl('https://evil.example/malicious.mp3', teacher),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('Image upload intent & binary storage', () => {
    it('creates PENDING ImageAsset and returns HMAC-signed uploadUrl and plain streamUrl', async () => {
      imageAssetModel.create.mockImplementation(async (doc: any) => doc);

      const res = await service.createImageUploadIntent(
        {
          filename: 'campus map.png',
          mimeType: 'image/png',
          fileSize: 4096,
        },
        teacher,
        'http://localhost:3001',
      );

      expect(Types.ObjectId.isValid(res.assetId)).toBe(true);
      expect(res.objectKey).toBe(`${res.assetId}-campus_map.png`);
      const expires = new Date(res.expiresAt).getTime();
      const expectedSig = computeTestSig('images', res.assetId, res.objectKey, expires);
      expect(res.uploadUrl).toBe(
        `http://localhost:3001/api/v1/media/images/upload/${encodeURIComponent(res.objectKey)}?expires=${expires}&sig=${expectedSig}`,
      );
      expect(res.streamUrl).toBe(
        `http://localhost:3001/api/v1/media/images/stream/${encodeURIComponent(res.objectKey)}`,
      );
      expect(imageAssetModel.create).toHaveBeenCalledWith(
        expect.objectContaining({
          objectKey: res.objectKey,
          filename: 'campus map.png',
          mimeType: 'image/png',
          fileSize: 4096,
          status: ImageAssetStatus.PENDING,
          uploadedBy: teacher._id,
        }),
      );
    });

    it('rejects images larger than 10MB', async () => {
      await expect(
        service.createImageUploadIntent(
          {
            filename: 'oversize.jpg',
            mimeType: 'image/jpeg',
            fileSize: 11 * 1024 * 1024,
          },
          teacher,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('stores valid PNG binary image stream with valid HMAC, marks READY, and blocks overwrite', async () => {
      const assetId = new Types.ObjectId();
      const objectKey = `${assetId.toHexString()}-map.png`;
      const expires = Date.now() + 60_000;
      const sig = computeTestSig('images', assetId.toHexString(), objectKey, expires);
      const pngBytes = Buffer.from([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
      ]);

      const assetDoc: any = {
        _id: assetId,
        objectKey,
        filename: 'map.png',
        mimeType: 'image/png',
        fileSize: pngBytes.length,
        status: ImageAssetStatus.PENDING,
        expiresAt: new Date(expires),
        uploadedBy: teacher._id,
        save: jest.fn().mockResolvedValue(undefined),
      };
      imageAssetModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(assetDoc),
      });

      const reqStream: any = new PassThrough();
      reqStream.query = { expires: String(expires), sig };
      reqStream.end(pngBytes);

      const result = await service.handleImageBinaryUpload(
        objectKey,
        reqStream,
        'http://localhost:3001',
      );

      expect(result.ok).toBe(true);
      expect(result.sizeBytes).toBe(pngBytes.length);
      expect(result.streamUrl).toBe(
        `http://localhost:3001/api/v1/media/images/stream/${encodeURIComponent(objectKey)}`,
      );
      expect(assetDoc.status).toBe(ImageAssetStatus.READY);
      expect(assetDoc.storageDriver).toBe(ImageStorageDriver.DISK);
      expect(assetDoc.actualSize).toBe(pngBytes.length);
      expect(assetDoc.save).toHaveBeenCalled();

      // Second upload attempt on READY asset must throw ConflictException
      const overwriteStream: any = new PassThrough();
      overwriteStream.query = { expires: String(expires), sig };
      overwriteStream.end(pngBytes);
      await expect(service.handleImageBinaryUpload(objectKey, overwriteStream)).rejects.toThrow(
        ConflictException,
      );

      const createdFile = `${process.cwd()}/uploads/images/${objectKey}`;
      if (fs.existsSync(createdFile)) {
        fs.unlinkSync(createdFile);
      }
    });

    it('rejects invalid image magic bytes with BadRequestException', async () => {
      const assetId = new Types.ObjectId();
      const objectKey = `${assetId.toHexString()}-fake.png`;
      const expires = Date.now() + 60_000;
      const sig = computeTestSig('images', assetId.toHexString(), objectKey, expires);

      imageAssetModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: assetId,
          objectKey,
          filename: 'fake.png',
          mimeType: 'image/png',
          fileSize: 16,
          status: ImageAssetStatus.PENDING,
          expiresAt: new Date(expires),
          uploadedBy: teacher._id,
          save: jest.fn(),
        }),
      });

      const reqStream: any = new PassThrough();
      reqStream.query = { expires: String(expires), sig };
      reqStream.end(Buffer.from('<svg onload=alert(1)>'));

      await expect(service.handleImageBinaryUpload(objectKey, reqStream)).rejects.toThrow(
        new BadRequestException('Invalid image file signature'),
      );
    });

    it('accumulates 12-byte magic-byte header across fragmented tiny TCP chunks for WebP and M4A without false rejection (Minor 3)', async () => {
      const assetId = new Types.ObjectId();
      const objectKey = `${assetId.toHexString()}-diagram.webp`;
      const expires = Date.now() + 60_000;
      const sig = computeTestSig('images', assetId.toHexString(), objectKey, expires);

      const assetDoc: any = {
        _id: assetId,
        objectKey,
        filename: 'diagram.webp',
        mimeType: 'image/webp',
        fileSize: 15,
        status: ImageAssetStatus.PENDING,
        expiresAt: new Date(expires),
        uploadedBy: teacher._id,
        save: jest.fn().mockResolvedValue(undefined),
      };
      imageAssetModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(assetDoc),
      });

      const reqStream: any = new PassThrough();
      reqStream.query = { expires: String(expires), sig };

      const uploadPromise = service.handleImageBinaryUpload(
        objectKey,
        reqStream,
        'http://localhost:3001',
      );

      const webpChunks = [
        Buffer.from('RI'),
        Buffer.from('FF'),
        Buffer.from([0, 0, 0, 0]),
        Buffer.from('WEBP'),
        Buffer.from([1, 2, 3]),
      ];
      for (const ch of webpChunks) {
        reqStream.write(ch);
      }
      reqStream.end();

      const result = await uploadPromise;
      expect(result.ok).toBe(true);
      expect(result.sizeBytes).toBe(15);
      expect(assetDoc.status).toBe(ImageAssetStatus.READY);

      const createdFile = `${process.cwd()}/uploads/images/${objectKey}`;
      if (fs.existsSync(createdFile)) {
        fs.unlinkSync(createdFile);
      }
    });
  });

  describe('Host header safety & stream cleanup', () => {
    it('prefers publicApiUrl over x-forwarded-host in MediaController & MediaImagesController', async () => {
      configValues.publicApiUrl = 'https://api.ielts-official.edu';
      const mediaSpy = jest
        .spyOn(service, 'createUploadIntent')
        .mockResolvedValue({ assetId: '1', objectKey: 'k', uploadUrl: 'u', expiresAt: '' });
      const imageSpy = jest
        .spyOn(service, 'createImageUploadIntent')
        .mockResolvedValue({
          assetId: '1',
          objectKey: 'k',
          uploadUrl: 'u',
          streamUrl: 's',
          expiresAt: '',
        });

      const poisonedReq = {
        headers: {
          'x-forwarded-host': 'evil.attacker.com',
          'x-forwarded-proto': 'https',
          host: 'evil.attacker.com',
        },
      };

      await controller.createUploadIntent(
        { filename: 'a.mp3', mimeType: 'audio/mpeg', fileSize: 100 },
        teacher,
        poisonedReq,
      );
      expect(mediaSpy).toHaveBeenCalledWith(
        expect.anything(),
        teacher,
        'https://api.ielts-official.edu',
      );

      await imgController.createImageUploadIntent(
        { filename: 'a.png', mimeType: 'image/png', fileSize: 100 },
        teacher,
        poisonedReq,
      );
      expect(imageSpy).toHaveBeenCalledWith(
        expect.anything(),
        teacher,
        'https://api.ielts-official.edu',
      );

      // When publicApiUrl is unset, NEVER trust x-forwarded-host or internal container hostnames (AUTH-03)
      configValues.publicApiUrl = '';
      await controller.createUploadIntent(
        { filename: 'b.mp3', mimeType: 'audio/mpeg', fileSize: 100 },
        teacher,
        poisonedReq,
      );
      expect(mediaSpy).toHaveBeenLastCalledWith(expect.anything(), teacher, '');

      await controller.createUploadIntent(
        { filename: 'c.mp3', mimeType: 'audio/mpeg', fileSize: 100 },
        teacher,
        { protocol: 'http', get: () => 'backend-api:3001', headers: { host: 'backend-api:3001' } },
      );
      expect(mediaSpy).toHaveBeenLastCalledWith(expect.anything(), teacher, '');
    });

    it('destroys GridFS downloadStreams when client closes connection during streamAudio and streamImage', async () => {
      const assetId = new Types.ObjectId();
      const gridFsFileId = new Types.ObjectId();
      const audioDownloadStream: any = Object.assign(new PassThrough(), {
        destroy: jest.fn(),
      });
      const imageDownloadStream: any = Object.assign(new PassThrough(), {
        destroy: jest.fn(),
      });

      const mockBucket = {
        find: jest.fn().mockReturnValue({
          next: jest.fn().mockResolvedValue({ length: 1000 }),
        }),
        openDownloadStream: jest
          .fn()
          .mockReturnValueOnce(audioDownloadStream)
          .mockReturnValueOnce(imageDownloadStream),
      };
      jest.spyOn(service as any, 'getGridFsBucket').mockReturnValue(mockBucket);

      audioAssetModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: assetId,
          objectKey: 'audio.mp3',
          filename: 'audio.mp3',
          mimeType: 'audio/mpeg',
          gridFsFileId,
        }),
      });
      imageAssetModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: assetId,
          objectKey: 'img.png',
          filename: 'img.png',
          mimeType: 'image/png',
          gridFsFileId,
        }),
      });

      const makeMockRes = () => {
        const emitter = new EventEmitter();
        const stream = new PassThrough();
        return Object.assign(stream, {
          status: jest.fn().mockReturnThis(),
          set: jest.fn().mockReturnThis(),
          on: emitter.on.bind(emitter),
          emitClose: () => emitter.emit('close'),
        });
      };

      const audioRes = makeMockRes();
      const streamExpires = Date.now() + 60_000;
      const streamSig = crypto
        .createHmac('sha256', TEST_SIGNING_SECRET)
        .update(`stream:audio:audio.mp3:${streamExpires}`)
        .digest('hex');
      await service.streamAudio(
        'audio.mp3',
        {
          headers: { range: 'bytes=0-99' },
          query: { expires: String(streamExpires), sig: streamSig },
        },
        audioRes,
      );
      audioRes.emitClose();
      expect(audioDownloadStream.destroy).toHaveBeenCalled();

      // Rejects unsigned streamAudio request on DB AudioAsset
      await expect(
        service.streamAudio('audio.mp3', { headers: {}, query: {} }, makeMockRes()),
      ).rejects.toThrow(ForbiddenException);

      const imgRes = makeMockRes();
      await service.streamImage('img.png', imgRes);
      imgRes.emitClose();
      expect(imageDownloadStream.destroy).toHaveBeenCalled();
    });

    it('supports full S3/Cloudflare R2 lifecycle for audio & images including magic-byte validation on completion', async () => {
      const s3Mock = {
        isEnabled: jest.fn().mockReturnValue(true),
        createPresignedPutUrl: jest
          .fn()
          .mockImplementation(
            async ({ key }: { key: string }) =>
              `https://r2.example.com/${key}?X-Amz-Signature=put`,
          ),
        createPresignedGetUrl: jest
          .fn()
          .mockImplementation(
            async ({ key }: { key: string }) =>
              `https://r2.example.com/${key}?X-Amz-Signature=get`,
          ),
        inspectObjectHeader: jest.fn(),
        promoteObject: jest.fn().mockResolvedValue(undefined),
        deleteObject: jest.fn().mockResolvedValue(undefined),
        buildPublicObjectUrl: jest.fn().mockReturnValue(null),
      };
      (service as any).s3StorageService = s3Mock;

      audioAssetModel.create.mockImplementation(async (doc: any) => doc);
      const audioIntent = await service.createUploadIntent(
        { filename: 'part4.mp3', mimeType: 'audio/mpeg', fileSize: 1024 },
        teacher,
      );
      expect(audioIntent.uploadUrl).toBe(
        `https://r2.example.com/staging/audio/${audioIntent.objectKey}?X-Amz-Signature=put`,
      );
      expect(audioAssetModel.create).toHaveBeenCalledWith(
        expect.objectContaining({ storageDriver: 's3' }),
      );

      const pendingAudioDoc: any = {
        _id: new Types.ObjectId(audioIntent.assetId),
        objectKey: audioIntent.objectKey,
        filename: 'part4.mp3',
        mimeType: 'audio/mpeg',
        fileSize: 1024,
        status: AudioAssetStatus.PENDING,
        storageDriver: 's3',
        uploadedBy: teacher._id,
        save: jest.fn().mockResolvedValue(undefined),
      };
      audioAssetModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(pendingAudioDoc),
      });
      s3Mock.inspectObjectHeader.mockResolvedValueOnce({
        contentLength: 42,
        contentType: 'text/html',
        headerBuffer: Buffer.from('<html>not-an-mp3</html>'),
      });
      await expect(
        service.completeUpload({ assetId: audioIntent.assetId, durationSeconds: 300 }, teacher),
      ).rejects.toThrow(BadRequestException);
      expect(s3Mock.deleteObject).toHaveBeenCalledWith(
        `staging/audio/${audioIntent.objectKey}`,
      );

      s3Mock.inspectObjectHeader.mockResolvedValueOnce({
        contentLength: 1024,
        contentType: 'audio/mpeg',
        headerBuffer: Buffer.from('ID3\x04\x00\x00\x00\x00\x00\x00\x00\x00'),
      });
      const completed = await service.completeUpload(
        { assetId: audioIntent.assetId, durationSeconds: 300 },
        teacher,
      );
      expect(completed.ok).toBe(true);
      expect(s3Mock.promoteObject).toHaveBeenCalledWith(
        `staging/audio/${audioIntent.objectKey}`,
        `audio/${audioIntent.objectKey}`,
      );
      expect(pendingAudioDoc.status).toBe(AudioAssetStatus.READY);
      expect(pendingAudioDoc.actualSize).toBe(1024);

      audioAssetModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(pendingAudioDoc),
      });
      const playback = await service.getPlaybackUrl(audioIntent.assetId, teacher);
      expect(playback.streamUrl).toBe(
        `https://r2.example.com/audio/${audioIntent.objectKey}?X-Amz-Signature=get`,
      );

      imageAssetModel.create.mockImplementation(async (doc: any) => doc);
      const imgIntent = await service.createImageUploadIntent(
        { filename: 'chart.png', mimeType: 'image/png', fileSize: 512 },
        teacher,
        'https://api.rise-ielts.edu.vn',
      );
      expect(imgIntent.uploadUrl).toBe(
        `https://r2.example.com/staging/images/${imgIntent.objectKey}?X-Amz-Signature=put`,
      );

      const pendingImgDoc: any = {
        _id: new Types.ObjectId(imgIntent.assetId),
        objectKey: imgIntent.objectKey,
        filename: 'chart.png',
        mimeType: 'image/png',
        fileSize: 512,
        status: ImageAssetStatus.PENDING,
        storageDriver: 's3',
        uploadedBy: teacher._id,
        save: jest.fn().mockResolvedValue(undefined),
      };
      imageAssetModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(pendingImgDoc),
      });
      s3Mock.inspectObjectHeader.mockResolvedValueOnce({
        contentLength: 512,
        contentType: 'image/png',
        headerBuffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]),
      });
      const imgCompleted = await (service as any).completeImageUpload(
        { assetId: imgIntent.assetId },
        teacher,
      );
      expect(imgCompleted.ok).toBe(true);
      expect(pendingImgDoc.status).toBe(ImageAssetStatus.READY);

      imageAssetModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(pendingImgDoc),
      });
      const redirectRes = {
        set: jest.fn().mockReturnThis(),
        redirect: jest.fn(),
      };
      await service.streamImage(imgIntent.objectKey, redirectRes);
      expect(redirectRes.redirect).toHaveBeenCalledWith(
        302,
        `https://r2.example.com/images/${imgIntent.objectKey}?X-Amz-Signature=get`,
      );
    });

    it('enforces verifyPlaybackSignature unconditionally before disk fallback in streamAudio, signs disk getPlaybackUrl, validates DTO Max/MaxLength, and matches req.path in main.ts size middleware (MED-01)', async () => {
      // 1. streamAudio blocks unsigned request EVEN when asset is not in DB (disk fallback)
      audioAssetModel.findOne.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue(null),
      });
      await expect(
        service.streamAudio('legacy-disk-file.mp3', { headers: {}, query: {} }, {}),
      ).rejects.toThrow(ForbiddenException);

      // 2. DTO validation: @Max(50MB) and @MaxLength(255)
      const { plainToInstance } = await import('class-transformer');
      const { validate } = await import('class-validator');
      const { AudioUploadIntentDto, ImageUploadIntentDto } = await import('./dto/media.dto');

      const oversizeAudioDto = plainToInstance(AudioUploadIntentDto, {
        filename: 'a'.repeat(256) + '.mp3',
        mimeType: 'audio/mpeg',
        fileSize: 51 * 1024 * 1024,
      });
      const audioErrors = await validate(oversizeAudioDto);
      expect(audioErrors.map((e) => e.property)).toEqual(
        expect.arrayContaining(['filename', 'fileSize']),
      );

      const longImgDto = plainToInstance(ImageUploadIntentDto, {
        filename: 'b'.repeat(260) + '.png',
        mimeType: 'image/png',
        fileSize: 1024,
      });
      const imgErrors = await validate(longImgDto);
      expect(imgErrors.map((e) => e.property)).toContain('filename');

      // 3. main.ts configureApp size middleware checks req.path, NOT query string in req.originalUrl
      const { configureApp } = await import('src/main');
      const middlewares: any[] = [];
      const fakeApp: any = {
        get: jest.fn().mockReturnValue({
          get: jest.fn((k: string, def?: any) => (k === 'nodeEnv' ? 'production' : def)),
        }),
        getHttpAdapter: () => ({ getInstance: () => ({ set: jest.fn() }) }),
        use: jest.fn((fn: any) => middlewares.push(fn)),
        enableCors: jest.fn(),
        setGlobalPrefix: jest.fn(),
        useGlobalPipes: jest.fn(),
        useGlobalFilters: jest.fn(),
        useGlobalInterceptors: jest.fn(),
      };
      configureApp(fakeApp);
      const sizeMiddleware = middlewares[0];

      const jsonSpy = jest.fn();
      const statusSpy = jest.fn().mockReturnValue({ json: jsonSpy });
      const nextSpy = jest.fn();
      sizeMiddleware(
        {
          path: '/api/v1/auth/login',
          originalUrl: '/api/v1/auth/login?bypass=/media/audio/upload',
          headers: { 'content-length': String(12 * 1024 * 1024) },
        },
        { status: statusSpy },
        nextSpy,
      );
      expect(statusSpy).toHaveBeenCalledWith(413);
      expect(nextSpy).not.toHaveBeenCalled();
    });
  });
});
